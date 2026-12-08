-- Instellingen van de installatie die beheerders zelf aanpassen (Dashboard → Organisatie), in tegenstelling tot
-- het profiel in wrangler.toml (aanmelddomeinen: beveiliging, enkel via een deploy). Sleutel → JSON.
-- 'voettekst': gegevens van de school onderaan de publieke pagina's (naam, adres, contact, link naar de privacyverklaring).
create table installatie_instellingen (
  sleutel text primary key,
  waarde  text not null check (json_valid(waarde))
);
