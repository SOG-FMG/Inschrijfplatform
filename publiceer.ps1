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
# Voor de migraties noteert het script altijd het Time Travel-punt van de databank (terugzetten tot 7 dagen,
# 30 op Workers Paid). Met --backup (of -Backup) maakt het daarnaast een volledige export naar een .sql-bestand:
#     .\Publiceer-FMG.ps1 --backup
# Beide komen in %USERPROFILE%\Backups\Inschrijvingsplatform\<naam>, buiten OneDrive en buiten git.
# Alles wat in de terminal verschijnt, komt ook in een logboek in ...\<naam>\logs (zie logboek.ps1).
#
# Opmerking: dit bestand bevat bewust geen accenten, zodat het in elke PowerShell werkt.

param(
    [Parameter(Mandatory = $true, Position = 0)][string]$Naam,
    [switch]$Backup,
    [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest
)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$Backend = Join-Path $PSScriptRoot 'inschrijvingsplatform\backend'
# PowerShell kent geen --backup; dat komt in $Rest terecht. Zonder extra opties is $Rest leeg of $null.
$Rest = @($Rest | Where-Object { $_ })
if ($Rest | Where-Object { $_ -in @('--backup', '/backup') }) { $Backup = $true }
$Onbekend = @($Rest | Where-Object { $_ -notin @('--backup', '/backup') })
if ($Onbekend.Count -gt 0) { Write-Host "X   Onbekende optie: $($Onbekend -join ' '). Gebruik: .\publiceer.ps1 <naam> [--backup]" -ForegroundColor Red; exit 1 }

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

# De D1-naam van een installatie (database_name in haar blok van wrangler.toml).
function Databank-Naam($naam) {
    $toml = (Get-Content -LiteralPath (Join-Path $Backend 'wrangler.toml') | Where-Object { $_ -notmatch '^\s*#' }) -join "`n"
    $blok = if ($naam -eq 'fmg') { ($toml -split "\n\[env\.", 2)[0] } else { (($toml -split "\[env\.$naam\]", 2)[1] -split "\n\[env\.(?!$naam[.\]])", 2)[0] }
    if ($blok -match 'database_name\s*=\s*"([^"]+)"') { return $Matches[1] }
    return $null
}

function Aangemeld-Email {
    Push-Location -LiteralPath $Backend
    try { $uit = & cmd.exe /c "npx wrangler whoami 2>&1" | Out-String } finally { Pop-Location }
    if ($uit -match 'associated with the email (\S+)') { return $Matches[1].TrimEnd('.') }
    return $null
}

$Naam = $Naam.ToLower()

# Alles wat hieronder in de terminal verschijnt, komt ook in een logboek (zie logboek.ps1).
. (Join-Path $PSScriptRoot 'logboek.ps1')
$PublicatieLog = Start-Logboek $Naam 'publiceer'
try {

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

# 3. Vangnet voor de migraties: Time Travel-punt noteren, en met --backup ook een export.
$vlag = if ($Naam -eq 'fmg') { '' } else { " --env $Naam" }
$Stempel = Get-Date -Format 'yyyy-MM-dd_HHmm'
$BackupMap = Join-Path $env:USERPROFILE "Backups\Inschrijvingsplatform\$Naam"
New-Item -ItemType Directory -Force -Path $BackupMap | Out-Null
$Logboek = Join-Path $BackupMap 'timetravel.log'

Toon-Kop 'Time Travel-punt'
Push-Location -LiteralPath $Backend
try { $tt = & cmd.exe /c "npx wrangler d1 time-travel info DB --json$vlag 2>&1" | Out-String } finally { Pop-Location }
$bookmark = $null
if ($tt -match '(?s)(\{.*\})') { try { $bookmark = ($Matches[1] | ConvertFrom-Json).bookmark } catch { } }
if ($bookmark) {
    "$Stempel  commit $($Commit[0])  bookmark $bookmark" | Add-Content -LiteralPath $Logboek
    Toon-Ok "Bookmark $bookmark (bewaard in $Logboek)"
    Write-Host '    Terugzetten (vervangt de VOLLEDIGE databank):' -ForegroundColor DarkGray
    Write-Host "    cd inschrijvingsplatform\backend ; npx wrangler d1 time-travel restore DB$vlag --bookmark=$bookmark" -ForegroundColor DarkGray
}
else {
    Write-Host $tt
    Toon-Let-Op 'Het Time Travel-punt kon niet opgehaald worden.'
    if (-not (Vraag-JaNee 'Toch doorgaan zonder Time Travel-punt?')) { exit 0 }
}

if ($Backup) {
    Toon-Kop 'Back-up (export)'
    $db = Databank-Naam $Naam
    if (-not $db) { Stop-Hier "Geen database_name gevonden voor '$Naam' in wrangler.toml." }
    $Bestand = Join-Path $BackupMap "$Naam-$Stempel.sql"
    Push-Location -LiteralPath $Backend
    try { & cmd.exe /c "npx wrangler d1 export $db --remote --skip-confirmation --output `"$Bestand`"$vlag" } finally { Pop-Location }
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $Bestand) -or (Get-Item -LiteralPath $Bestand).Length -eq 0) {
        Stop-Hier 'Back-up mislukt; er is niets gemigreerd of gedeployd.'
    }
    Toon-Ok "Back-up: $Bestand ($([math]::Round((Get-Item -LiteralPath $Bestand).Length / 1KB)) KB)"
    Toon-Let-Op 'Het bestand bevat (versleutelde) persoonsgegevens: niet delen, en wissen als het niet meer nodig is.'
}

# 4. Migraties en deploy (installaties.ps1 doet de controle, de migraties en de build).
& (Join-Path $PSScriptRoot 'installaties.ps1') deploy $Naam
if ($LASTEXITCODE -and $LASTEXITCODE -ne 0) { Stop-Hier 'Deploy mislukt; er is niet gepusht.' }

# Nooit pushen zolang er migraties openstaan (ook niet als je hierboven "nee" antwoordde).
Push-Location -LiteralPath $Backend
try { $lijst = & cmd.exe /c "npx wrangler d1 migrations list DB --remote$vlag 2>&1" | Out-String } finally { Pop-Location }
if ($lijst -notmatch 'No migrations to apply') { Stop-Hier 'Er staan nog migraties open (of de controle lukte niet); er is niet gepusht.' }
Toon-Ok 'Databank is bij.'

# 5. Pushen (voor FMG start dit de build van de frontend).
if ($voor -gt 0) {
    Toon-Kop 'Pushen naar GitHub'
    Voer-Met-Log 'git push origin main'
    if ($LASTEXITCODE -ne 0) { Stop-Hier 'Push mislukt.' }
    Toon-Ok 'Gepusht.'
    if ($Naam -eq 'fmg') { Toon-Let-Op 'De frontend van FMG wordt nu door Cloudflare gebouwd (enkele minuten).' }
}
elseif ($Naam -eq 'fmg') {
    Toon-Let-Op 'Niets nieuws te pushen. Is de frontend van FMG nog niet bijgewerkt? Cloudflare-dashboard > Workers > Deployments > Retry.'
}

Toon-Ok "$($Naam.ToUpper()) is gepubliceerd: commit $($Commit[0]) van $($Commit[1]), online gezet op $(Get-Date -Format 'dd/MM/yyyy HH:mm')."

}
finally {
    # Ook na een fout of een "nee" (exit): het logboek afsluiten en de uitvoer van wrangler eraan toevoegen.
    Stop-Logboek $PublicatieLog
}
