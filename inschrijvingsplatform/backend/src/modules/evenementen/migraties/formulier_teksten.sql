-- Eigen teksten op het inschrijfformulier, per evenement. Leeg (null) = de standaardtekst van het formulier.
alter table evenementen add column tekst_gegevens_titel text;
alter table evenementen add column tekst_doelgroep_vraag text;
alter table evenementen add column tekst_moment_titel text;
alter table evenementen add column tekst_moment_vraag text;
alter table evenementen add column tekst_keuzes_titel text;
alter table evenementen add column tekst_keuzes_info text;
alter table evenementen add column tekst_geen_keuze text;
alter table evenementen add column tekst_bevestiging text;
alter table evenementen add column tekst_privacy_akkoord text;
