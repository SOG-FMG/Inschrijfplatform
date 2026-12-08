/**
 * Teksten op het formulier die je per evenement mag vervangen: [kolom, label, standaardtekst zoals het formulier ze toont].
 * De standaard zelf staat in de frontend (InschrijfPagina, MomentKiezer, SessieKiezer); hier enkel voor de uitleg in het beheerscherm.
 */
export const TEKSTEN: [string, string, string][] = [
  ['tekst_gegevens_titel', 'Titel stap gegevens', '“Over jou en je kind” (leerlingen) of “Je gegevens” (volwassenen)'],
  ['tekst_doelgroep_vraag', 'Vraag naar de doelgroep', '“Ik wil info en proeflesjes voor” (leerlingen) of “Ik schrijf me in als” (volwassenen)'],
  ['tekst_moment_titel', 'Titel stap moment', '“Kies je moment”'],
  ['tekst_moment_vraag', 'Vraag naar het moment', '“Kies de datum en het dagdeel dat jou past” (bij meer momenten: “Kies je moment(en) – maximaal …”)'],
  ['tekst_keuzes_titel', 'Titel stap keuzes', '“Stel je programma samen”'],
  ['tekst_keuzes_info', 'Uitleg bij de keuzes', '“Een gekozen lesje kan je maar één keer volgen. Volzette onderdelen kan je niet meer kiezen.”'],
  ['tekst_geen_keuze', 'Uitleg bij “geen keuze”', '“Ik kom liever gewoon eens kijken” (bij een tijdsblok waar kiezen niet verplicht is)'],
  ['tekst_bevestiging', 'Titel na inschrijven', '“Je inschrijving is gelukt!”'],
  ['tekst_privacy_akkoord', 'Vinkje privacy', '“Ik heb gelezen hoe mijn gegevens verwerkt worden en ga hiermee akkoord.”'],
];
