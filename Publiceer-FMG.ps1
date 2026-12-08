# Publiceert de installatie van FMG: code controleren, aanmelden bij het Cloudflare-account van FMG,
# migraties en API, daarna pushen (Cloudflare bouwt dan de frontend). Zie publiceer.ps1.
& (Join-Path $PSScriptRoot 'publiceer.ps1') fmg
