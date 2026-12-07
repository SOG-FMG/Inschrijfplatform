-- Gekopieerd uit src/modules/evenementen/migraties/personen_per_doelgroep.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Extra personen per doelgroep. Wie zich inschrijft, kan er per doelgroep voor kiezen:
--   'geen'   (standaard) niets extra
--   'aantal' een aantal opgeven: met hoeveel extra personen kom je (ouders, broers, zussen), zonder namen
--   'extra'  extra personen inschrijven, elk met eigen gegevens, moment en lesjes (elk een eigen deelnemer en bevestiging)
-- personen_max is het hoogste aantal extra personen; personen_hulp is een eigen hulptekst bij het aantalveld (leeg = standaardtekst).
alter table doelgroepen add column personen_modus text not null default 'geen' check (personen_modus in ('geen', 'aantal', 'extra'));
alter table doelgroepen add column personen_max integer not null default 3 check (personen_max between 1 and 10);
alter table doelgroepen add column personen_hulp text;
alter table doelgroepen add column personen_noemer text;

-- Het opgegeven aantal extra personen hoort bij de inschrijving (moment en lesje) en telt mee voor de plaatsen.
alter table inschrijvingen add column aantal_extra integer not null default 0 check (aantal_extra >= 0);
