-- Gekopieerd uit src/modules/mailsjablonen/migraties/afzender.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Bij "Opmaak van alle mails": naam en adres van de afzender, voor de vaste regel onderaan elke mail
-- ("Deze mail werd verstuurd door <naam>, <adres> via …") en de velden {{organisatie}} en {{adres}} in de voettekst.
-- Leeg = de naam van de installatie (ORGANISATIE_NAAM in wrangler.toml), zonder adres.
-- privacy_url: link naar de privacyverklaring onderaan elke mail (https); leeg = geen link.
alter table mailopmaak add column afzender_naam text;
alter table mailopmaak add column afzender_adres text;
alter table mailopmaak add column privacy_url text;
