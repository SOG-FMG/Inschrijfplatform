-- Gekopieerd uit src/modules/evenementen/migraties/doelgroepen_na_elkaar.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Doelgroepen na elkaar bevragen: het formulier loopt alle doelgroepen van het evenement af als één inschrijving,
-- elk met de eigen momenten en lesjes (zie registratie.ts). 0 = de deelnemer kiest één doelgroep (zoals voordien).
-- Het aantal doelgroepen (minstens twee) controleert de instellingenpagina; de registratie leest het opnieuw na.
alter table evenementen add column doelgroepen_na_elkaar integer not null default 0 check (doelgroepen_na_elkaar in (0, 1));
