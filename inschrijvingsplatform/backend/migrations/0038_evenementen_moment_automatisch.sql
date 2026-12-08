-- Gekopieerd uit src/modules/evenementen/migraties/moment_automatisch.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Eén moment per doelgroep: als een doelgroep na het filteren precies één moment overhoudt, wordt dat vanzelf gekozen
-- en niet meer gevraagd. Standaard uit (0), zodat bestaande evenementen niets merken.
alter table evenementen add column moment_automatisch integer not null default 0 check (moment_automatisch in (0, 1));
