# Publiceert een installatie in een keer: controleert de code, meldt je aan bij het juiste
# Cloudflare-account, voert de migraties uit en deployt. Gebruik de snelkoppelingen:
#     .\Publiceer-FMG.ps1
#     .\Publiceer-WISP.ps1
# of rechtstreeks: .\publiceer.ps1 <naam>   (naam zoals in .\installaties.ps1 lijst)
#
# Volgorde voor FMG: eerst migraties en API (installaties.ps1), daarna git push. De push laat Cloudflare
# de frontend van FMG bouwen; zo draait er nooit nieuwe code op een databank zonder de nieuwe kolommen.
# Andere installaties (WISP) worden volledig lokaal gebouwd en gedeployd; de push is daar enkel om GitHub bij te houden.
#
# Opmerking: dit bestand bevat bewust geen accenten, zodat het in elke PowerShell werkt.

param([Parameter(Mandatory = $true, Position = 0)][string]$Naam)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$Backend = Join-Path $PSScriptRoot 'inschrijvingsplatform\backend'

function Toon-Kop($tekst) { Write-Host ''; Write-Host "== $tekst ==" -ForegroundColor Cyan }
function Toon-Ok($tekst) { Write-Host "OK  $tekst" -ForegroundColor Green }
function Toon-Let-Op($tekst) { Write-Host "!   $tekst" -ForegroundColor Yellow }
function Stop-Hier($tekst) { Write-Host "X   $tekst" -ForegroundColor Red; exit 1 }
function Vraag-JaNee($vraag) {
    $a = ([string](Read-Host "$vraag [j/N]")).Trim().ToLower()
    return $a -in @('j', 'ja', 'y', 'yes')
}

# Het Cloudflare-account van een installatie = HOOFDADMIN_EMAIL in haar blok van wrangler.toml.
function Verwacht-Account($naam) {
    $toml = (Get-Content -LiteralPath (Join-Path $Backend 'wrangler.toml') | Where-Object { $_ -notmatch '^\s*#' }) -join "`n"
    $blok = if ($naam -eq 'fmg') { ($toml -split "\n\[env\.", 2)[0] } else { (($toml -split "\[env\.$naam\]", 2)[1] -split "\n\[env\.(?!$naam[.\]])", 2)[0] }
    if ($blok -match 'HOOFDADMIN_EMAIL\s*=\s*"([^"]+)"') { return $Matches[1] }
    return $null
}

function Aangemeld-Email {
    Push-Location -LiteralPath $Backend
    try { $uit = & cmd.exe /c "npx wrangler whoami 2>&1" | Out-String } finally { Pop-Location }
    if ($uit -match 'associated with the email (\S+)') { return $Matches[1].TrimEnd('.') }
    return $null
}

$Naam = $Naam.ToLower()
Toon-Kop "Publiceren: $($Naam.ToUpper())"

# 1. Code: op main, alles gecommit.
$tak = (& git.exe rev-parse --abbrev-ref HEAD).Trim()
if ($tak -ne 'main') { Stop-Hier "Je staat op tak '$tak'. Publiceer vanaf main." }
$open = @(& git.exe status --porcelain -- inschrijvingsplatform)
if ($open.Count -gt 0) {
    Toon-Let-Op 'Er zijn wijzigingen die nog niet gecommit zijn:'
    $open | ForEach-Object { Write-Host "    $_" }
    Stop-Hier 'Commit eerst (bv. met .\commit.ps1) en start dit script opnieuw.'
}
& git.exe fetch -q origin main
$achter = [int](& git.exe rev-list --count HEAD..origin/main)
if ($achter -gt 0) { Stop-Hier "GitHub heeft $achter commit(s) die je lokaal nog niet hebt. Doe eerst: git pull" }
$voor = [int](& git.exe rev-list --count origin/main..HEAD)
Toon-Ok "Code is gecommit ($voor commit(s) nog niet op GitHub)."
# Welke versie gaat online: commitnummer, datum en tijd van de commit, en de titel.
$Commit = (& git.exe log -1 --date=format-local:'%d/%m/%Y %H:%M' --format='%h|%ad|%s').Trim().Split('|', 3)
Write-Host "    Commit  $($Commit[0])  van $($Commit[1])" -ForegroundColor White
Write-Host "    $($Commit[2])" -ForegroundColor DarkGray

# 2. Juiste Cloudflare-account (elke installatie heeft haar eigen account).
$verwacht = Verwacht-Account $Naam
# Een API-token in de omgeving gaat voor op de browser-login: wrangler toont dan geen e-mailadres en weigert
# af- of aan te melden. Enkel voor dit terminalvenster weghalen; de token zelf blijft ongewijzigd.
if ($env:CLOUDFLARE_API_TOKEN) {
    Toon-Let-Op 'In dit terminalvenster staat CLOUDFLARE_API_TOKEN. Daarmee is niet te zien bij welk account je aangemeld bent.'
    if (Vraag-JaNee 'Token weghalen (enkel voor dit venster) en aanmelden via de browser?') {
        Remove-Item Env:CLOUDFLARE_API_TOKEN
        Remove-Item Env:CLOUDFLARE_ACCOUNT_ID -ErrorAction SilentlyContinue
    }
    elseif (Vraag-JaNee "Zeker dat deze token bij het account van $($Naam.ToUpper()) ($verwacht) hoort? Doorgaan met de token?") {
        $verwacht = $null # niet te controleren: we vertrouwen op je antwoord
    }
    else { exit 0 }
}
$huidig = Aangemeld-Email
if ($verwacht -and (-not $huidig -or $huidig.ToLower() -ne $verwacht.ToLower())) {
    Toon-Let-Op "Aangemeld als '$huidig', maar $($Naam.ToUpper()) hoort bij '$verwacht'."
    if (-not (Vraag-JaNee "Afmelden en opnieuw aanmelden als $verwacht (de browser opent)?")) { exit 0 }
    Push-Location -LiteralPath $Backend
    try {
        & cmd.exe /c 'npx wrangler logout'
        & cmd.exe /c 'npx wrangler login'
    }
    finally { Pop-Location }
    $huidig = Aangemeld-Email
    if (-not $huidig -or $huidig.ToLower() -ne $verwacht.ToLower()) { Stop-Hier "Nog steeds aangemeld als '$huidig'. Meld je in de browser aan met $verwacht en probeer opnieuw." }
}
Toon-Ok $(if ($huidig) { "Aangemeld als $huidig." } else { 'Aangemeld met de API-token.' })

# 3. Migraties en deploy (installaties.ps1 doet de controle, de migraties en de build).
& (Join-Path $PSScriptRoot 'installaties.ps1') deploy $Naam
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { Stop-Hier 'Deploy mislukt; er is niet gepusht.' }

# Nooit pushen zolang er migraties openstaan (ook niet als je hierboven "nee" antwoordde).
$vlag = if ($Naam -eq 'fmg') { '' } else { " --env $Naam" }
Push-Location -LiteralPath $Backend
try { $lijst = & cmd.exe /c "npx wrangler d1 migrations list DB --remote$vlag 2>&1" | Out-String } finally { Pop-Location }
if ($lijst -notmatch 'No migrations to apply') { Stop-Hier 'Er staan nog migraties open (of de controle lukte niet); er is niet gepusht.' }
Toon-Ok 'Databank is bij.'

# 4. Pushen (voor FMG start dit de build van de frontend).
if ($voor -gt 0) {
    Toon-Kop 'Pushen naar GitHub'
    & git.exe push origin main
    if ($LASTEXITCODE -ne 0) { Stop-Hier 'Push mislukt.' }
    Toon-Ok 'Gepusht.'
    if ($Naam -eq 'fmg') { Toon-Let-Op 'De frontend van FMG wordt nu door Cloudflare gebouwd (enkele minuten).' }
}
elseif ($Naam -eq 'fmg') {
    Toon-Let-Op 'Niets nieuws te pushen. Is de frontend van FMG nog niet bijgewerkt? Cloudflare-dashboard > Workers > Deployments > Retry.'
}

Toon-Ok "$($Naam.ToUpper()) is gepubliceerd: commit $($Commit[0]) van $($Commit[1]), online gezet op $(Get-Date -Format 'dd/MM/yyyy HH:mm')."
