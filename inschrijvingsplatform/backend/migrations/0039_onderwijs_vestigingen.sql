-- Gekopieerd uit src/modules/onderwijs/migraties/vestigingen.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Scholenlijst per vestigingsplaats, bij te werken uit de open data van Onderwijs Vlaanderen (zie src/modules/onderwijs).
-- Eén school (instellingsnummer) kan meerdere vestigingsplaatsen hebben; de oude unieke sleutel op instellingsnummer
-- moet dus weg. SQLite kan dat enkel door de tabel opnieuw op te bouwen. Andere tabellen verwijzen naar school_id
-- (zonder cascade); defer_foreign_keys laat die controle wachten tot de nieuwe tabel onder dezelfde naam staat.
-- Bestaande rijen houden hun school_id: bij de eerste update krijgen ze hun vestigingsnummer.
pragma defer_foreign_keys = true;

create table scholen_nieuw (
  school_id         text primary key,
  instellingsnummer integer,                  -- officieel schoolnummer
  vestigingsnummer  integer,                  -- vestigingsplaats binnen die school (null = nog niet gekoppeld)
  naam              text not null,            -- volledige naam, bv. 'Gemeentelijke Basisschool De Kouter'
  korte_naam        text,                     -- naam van de vestiging in de bron, bv. 'GBS De Kouter'
  schooltype        text,                     -- 'Basisschool', 'Buitengewoon secundair onderwijs', …
  onderwijsnet      text,
  postcode          text,
  gemeente          text,
  straat            text,
  huisnummer        text,
  zoektekst         text not null default '', -- kleine letters, zonder accenten en leestekens
  actief            integer not null default 1 check (actief in (0, 1)),
  aangemaakt_op     text not null default (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  bijgewerkt_op     text,
  unique (instellingsnummer, vestigingsnummer)
);

insert into scholen_nieuw (school_id, instellingsnummer, naam, onderwijsnet, postcode, gemeente, actief, zoektekst)
select school_id, instellingsnummer, naam, onderwijsnet, postcode, gemeente, actief,
       lower(trim(naam || ' ' || coalesce(gemeente, '') || ' ' || coalesce(postcode, '')))
from scholen;

drop table scholen;
alter table scholen_nieuw rename to scholen;

create index scholen_postcode on scholen (actief, postcode);

-- Instellingen van de module per installatie: de regio van het formulier en de laatste update van de lijst.
create table onderwijs_instellingen (
  sleutel text primary key,
  waarde  text not null check (json_valid(waarde))
);
insert into onderwijs_instellingen (sleutel, waarde) values ('regio', '["oost-vlaanderen"]');
