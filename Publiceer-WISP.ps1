# Publiceert de installatie van WISP (Wispelberg): code controleren, aanmelden bij het Cloudflare-account
# van Wispelberg, Time Travel-punt noteren, migraties, backend en frontend deployen. Zie publiceer.ps1.
# Met --backup ook een volledige export van de databank vooraf:  .\Publiceer-WISP.ps1 --backup
param([switch]$Backup, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
& (Join-Path $PSScriptRoot 'publiceer.ps1') wisp -Backup:$Backup @Rest
