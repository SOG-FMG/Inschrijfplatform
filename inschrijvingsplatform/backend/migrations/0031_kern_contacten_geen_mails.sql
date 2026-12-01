-- Opt-out per e-mailadres (kern, contacten): dit adres krijgt geen uitnodigingen, herinneringen, QR-mails of
-- bevestigingen-opnieuw meer, voor geen enkel evenement. Een mail als gevolg van een eigen actie (zelf inschrijven,
-- wijzigen, annuleren) vertrekt wel. Gezet in het dashboard bij "Gegevens aanpassen" (Overzicht, Aanwezigheid).
alter table contacten add column geen_mails_op text;
