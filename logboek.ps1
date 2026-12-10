# Logboek van een publicatie of deploy: alles wat in de terminal verschijnt, ook in een bestand.
# Wordt ingeladen door publiceer.ps1 en installaties.ps1 (". .\logboek.ps1").
#
# Waar:  %USERPROFILE%\Backups\Inschrijvingsplatform\<naam>\logs\<soort>-<datum>_<tijd>.log
#        (buiten OneDrive en buiten git: er staan e-mailadressen en namen van databanken in)
#
# Hoe:
#   - Start-Transcript neemt de meldingen van het script op, de vragen en je antwoorden.
#   - Uitvoer van git, node, tsc en vite loopt via PowerShell (Voer-Met-Log), zodat het transcript ze ziet.
#   - wrangler schrijft rechtstreeks naar het venster: zo blijven zijn vragen ("Ok to proceed?") werken. Wat het toont,
#     schrijft het ook in zijn eigen log (WRANGLER_LOG_PATH, standaard geschoond: zonder tokens of API-antwoorden).
#     Die regels komen op het einde in hetzelfde logboek, per wrangler-opdracht met het uur erbij.
#
# Opmerking: dit bestand bevat bewust geen accenten, zodat het in elke PowerShell werkt.

function Start-Logboek($naam, $soort) {
    # Al gestart door het script dat dit oproept (publiceer.ps1 roept installaties.ps1 op): niet opnieuw.
    if ($env:INSCHRIJVING_LOGBOEK) { return $null }
    $map = Join-Path $env:USERPROFILE "Backups\Inschrijvingsplatform\$naam\logs"
    New-Item -ItemType Directory -Force -Path $map | Out-Null
    $stempel = Get-Date -Format 'yyyy-MM-dd_HHmmss'
    $log = [pscustomobject]@{
        Bestand          = Join-Path $map "$soort-$stempel.log"
        WranglerMap      = Join-Path $map "wrangler-$stempel"
        VorigeWranglerLog = $env:WRANGLER_LOG_PATH
    }
    New-Item -ItemType Directory -Force -Path $log.WranglerMap | Out-Null
    $env:WRANGLER_LOG_PATH = $log.WranglerMap
    $env:INSCHRIJVING_LOGBOEK = $log.Bestand
    Start-Transcript -LiteralPath $log.Bestand -Append | Out-Null
    Write-Host "Logboek: $($log.Bestand)" -ForegroundColor DarkGray
    return $log
}

function Stop-Logboek($log) {
    if (-not $log) { return }
    try { Stop-Transcript | Out-Null } catch { }
    $regels = New-Object System.Collections.Generic.List[string]
    $regels.Add('')
    $regels.Add('==================== Uitvoer van wrangler ====================')
    $bestanden = @(Get-ChildItem -LiteralPath $log.WranglerMap -Filter '*.log' -ErrorAction SilentlyContinue | Sort-Object Name)
    if ($bestanden.Count -eq 0) { $regels.Add('(geen wrangler-opdrachten)') }
    foreach ($f in $bestanden) {
        $regels.Add('')
        # De naam bevat het startuur in UTC (wrangler-2026-12-08_22-10-09_077.log); toon het in lokale tijd, zoals het transcript.
        $uur = $f.Name
        if ($f.Name -match '(\d{4})-(\d\d)-(\d\d)_(\d\d)-(\d\d)-(\d\d)') {
            $utc = New-Object DateTime ([int]$Matches[1]), ([int]$Matches[2]), ([int]$Matches[3]), ([int]$Matches[4]), ([int]$Matches[5]), ([int]$Matches[6]), ([DateTimeKind]::Utc)
            $uur = $utc.ToLocalTime().ToString('dd/MM/yyyy HH:mm:ss')
        }
        $regels.Add("---------- wrangler, gestart om $uur ----------")
        # Een logregel van wrangler: "--- <tijd> <niveau>", de tekst, en "---". Enkel wat in het venster stond (geen debug).
        $niveau = $null
        foreach ($r in [System.IO.File]::ReadAllLines($f.FullName)) {
            if ($r -match '^--- \S+ (\w+)\s*$') { $niveau = $Matches[1]; continue }
            if ($r -match '^---\s*$') { $niveau = $null; continue }
            if ($niveau -and $niveau -ne 'debug') { $regels.Add($r) }
        }
    }
    [System.IO.File]::AppendAllLines($log.Bestand, $regels, (New-Object System.Text.UTF8Encoding($false)))
    Remove-Item -LiteralPath $log.WranglerMap -Recurse -Force -ErrorAction SilentlyContinue
    if ($log.VorigeWranglerLog) { $env:WRANGLER_LOG_PATH = $log.VorigeWranglerLog } else { Remove-Item Env:WRANGLER_LOG_PATH -ErrorAction SilentlyContinue }
    Remove-Item Env:INSCHRIJVING_LOGBOEK -ErrorAction SilentlyContinue
    Write-Host "Logboek bewaard: $($log.Bestand)" -ForegroundColor DarkGray
}

# Een opdracht die niets vraagt (git, node, tsc, vite): uitvoer via PowerShell, zodat ze in het logboek komt.
# Foutuitvoer gaat mee (2>&1 binnen cmd, zodat PowerShell ze niet als fout opvat). $LASTEXITCODE blijft die van de opdracht.
function Voer-Met-Log($commando) {
    & cmd.exe /c "$commando 2>&1" | Out-Host
}
