-- Gekopieerd uit src/modules/evenementen/migraties/doelgroepen_per_inschrijving.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Elke inschrijving (moment of lesje) weet bij welke doelgroep ze hoort. Nodig voor doelgroepen na elkaar:
-- één deelnemer schrijft zich dan in voor meerdere doelgroepen, elk met eigen momenten en lesjes, en de
-- wijzigpagina moet per doelgroep kunnen laten zien wat er gekozen is.
-- Bestaande inschrijvingen krijgen de doelgroep van hun deelnemer.
alter table inschrijvingen add column doelgroep_id text references doelgroepen(doelgroep_id) on delete set null;
update inschrijvingen set doelgroep_id = (select d.doelgroep_id from deelnemers d where d.deelnemer_id = inschrijvingen.deelnemer_id);

-- Mag een moment of lesje bij twee doelgroepen van dezelfde deelnemer gekozen worden? Standaard niet: het formulier
-- maakt een moment dat al gekozen is grijs. Aan = ja, dan telt de deelnemer bij beide mee (ook in de capaciteit).
alter table evenementen add column doelgroepen_dubbel integer not null default 0 check (doelgroepen_dubbel in (0, 1));

-- De unieke indexen (één inschrijving per moment, één lesje per tijdsblok) gelden voortaan per doelgroep.
-- Dat dezelfde keuze niet bij twee doelgroepen kan, bewaakt de registratie zelf (registratie.ts), tenzij het evenement dat toelaat.
drop index inschrijvingen_dagdeel_uniek;
drop index inschrijvingen_tijdsblok_uniek;
create unique index inschrijvingen_dagdeel_uniek
  on inschrijvingen (deelnemer_id, dagdeel_id, coalesce(doelgroep_id, '')) where sessie_id is null and status <> 'geannuleerd';
create unique index inschrijvingen_tijdsblok_uniek
  on inschrijvingen (deelnemer_id, tijdsblok_id, coalesce(doelgroep_id, '')) where sessie_id is not null and status <> 'geannuleerd';
