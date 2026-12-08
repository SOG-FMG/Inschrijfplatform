# Publiceert de installatie van FMG: code controleren, aanmelden bij het Cloudflare-account van FMG,
# Time Travel-punt noteren, migraties en API, daarna pushen (Cloudflare bouwt dan de frontend). Zie publiceer.ps1.
# Met --backup ook een volledige export van de databank vooraf:  .\Publiceer-FMG.ps1 --backup
param([switch]$Backup, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
& (Join-Path $PSScriptRoot 'publiceer.ps1') fmg -Backup:$Backup @Rest
