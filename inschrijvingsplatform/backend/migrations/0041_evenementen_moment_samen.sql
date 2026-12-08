-- Gekopieerd uit src/modules/evenementen/migraties/moment_samen.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Eén moment voor alle doelgroepen, bij doelgroepen na elkaar (zie registratie.ts).
-- Aan: het formulier vraagt het moment één keer, vóór de doelgroepen, en dat moment geldt voor elke doelgroep. Daarna kiest
-- elke doelgroep enkel nog haar eigen programma: de tijdsblokken die bij haar horen binnen dat moment (doelgroepmomenten.ts).
-- Standaard uit (0): bestaande evenementen werken zoals voordien. Enkel toevoegen, niets omzetten.
alter table evenementen add column moment_samen integer not null default 0 check (moment_samen in (0, 1));
