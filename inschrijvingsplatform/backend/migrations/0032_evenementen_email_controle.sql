-- Gekopieerd uit src/modules/evenementen/migraties/email_controle.sql door tools/migraties.mjs. Wijzig de bron, niet deze kopie.
-- Werkt het e-mailadres van een inschrijving? (Plan_Email_Controle.md, stap 4)
-- email_bevestigd_op:   de ouder opende de persoonlijke link uit een mail (?m=1) of de mail laadde de QR-code.
-- email_teruggekomen_op: een mail naar dit adres kwam terug (melding van de Power Automate-flow).
-- Een ander adres (Gegevens aanpassen) zet beide terug op leeg.
alter table deelnemers add column email_bevestigd_op text;
alter table deelnemers add column email_teruggekomen_op text;
