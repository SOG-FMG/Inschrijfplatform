-- Gekopieerd uit src/modules/voorinschrijvingen/migraties/koppelingen.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Beslissing van een medewerker in het scherm "Niet gekoppeld": deze voorinschrijving en deze inschrijving zijn
-- hetzelfde kind (ook met een ander e-mailadres), of juist niet (dan komt het voorstel niet meer terug).
-- Enkel een verwijzing: beide houden hun eigen contact en persoon, zodat een koppeling ongedaan kan.
create table voorinschrijvingen_koppelingen (
  voorinschrijving_id text not null references voorinschrijvingen(id) on delete cascade,
  deelnemer_id        text not null references deelnemers(deelnemer_id) on delete cascade,
  soort               text not null check (soort in ('zelfde', 'ander')),
  created_by          text references gebruikers(gebruiker_id),
  created_at          text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  primary key (voorinschrijving_id, deelnemer_id)
);
create index voorinschrijvingen_koppelingen_deelnemer_idx on voorinschrijvingen_koppelingen (deelnemer_id);
