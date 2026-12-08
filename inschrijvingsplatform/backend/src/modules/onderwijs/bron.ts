/**
 * De officiële lijst van Onderwijs Vlaanderen (open data, Modellicentie gratis hergebruik;
 * bron: Vlaams Ministerie van Onderwijs en Vorming). Twee CSV-bestanden, puntkomma als scheidingsteken:
 *  - instelling: één rij per school (instellingsnummer) met de volledige naam, het type en het net;
 *  - instellingslocatie: één rij per vestigingsplaats met het adres.
 * Zie https://onderwijs-api-portaal.vlaanderen.be/documentatie/instellingsgegevens
 */
export const BRON_INSTELLINGEN = 'https://data-onderwijs.vlaanderen.be/onderwijsaanbod/API/instelling';
export const BRON_LOCATIES = 'https://data-onderwijs.vlaanderen.be/onderwijsaanbod/API/instellingslocatie';

/**
 * De browser van de platformbeheerder leest de bestanden (frontend/src/dashboard/scholen/bron.ts) en kiest de
 * scholen: gewoon en buitengewoon basisonderwijs en buitengewoon secundair onderwijs. Hij stuurt per vestigingsplaats
 * één BronSchool; de API controleert elke rij (db.ts).
 */
export interface BronSchool {
  instellingsnummer: number;
  vestigingsnummer: number;
  naam: string;
  korteNaam: string;
  schooltype: string;
  onderwijsnet: string;
  postcode: string;
  gemeente: string;
  straat: string;
  huisnummer: string;
}
