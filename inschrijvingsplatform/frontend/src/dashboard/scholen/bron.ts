/**
 * Leest de officiële lijst van Onderwijs Vlaanderen in de browser (Dashboard → Scholen). De API geeft de bestanden
 * enkel door (backend/src/modules/onderwijs): ze verwerken kost te veel rekentijd voor een Worker op het gratis plan.
 * De lijst van Onderwijs Vlaanderen (open data, Modellicentie gratis hergebruik;
 * bron: Vlaams Ministerie van Onderwijs en Vorming). Twee CSV-bestanden, puntkomma als scheidingsteken:
 *  - instelling: één rij per school (instellingsnummer) met de volledige naam, het type en het net;
 *  - instellingslocatie: één rij per vestigingsplaats met het adres.
 * Zie https://onderwijs-api-portaal.vlaanderen.be/documentatie/instellingsgegevens
 */

/**
 * Welke scholen: gewoon en buitengewoon basisonderwijs (zonder autonome kleuterscholen: wie zich inschrijft,
 * komt uit de lagere school) en buitengewoon secundair onderwijs (BuSO). Code = type_code in de bron.
 */
export const SCHOOLTYPES: Record<string, string> = {
  '112': 'Basisschool',
  '115': 'Lagere school',
  '113': 'Buitengewoon basisonderwijs',
  '116': 'Buitengewoon lager onderwijs',
  '126': 'Buitengewoon secundair onderwijs',
};

/** Eén vestigingsplaats zoals de API ze verwacht (zie BronSchool in backend/src/modules/onderwijs/bron.ts). */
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

/**
 * Kleine CSV-lezer: puntkomma, velden eventueel tussen dubbele aanhalingstekens ("" = één "), BOM vooraan.
 * Geeft per rij een functie die een kolom op naam teruggeeft. Een paar MB in minder dan 0,1 s.
 */
export function* leesCsv(tekst: string): Generator<(kolom: string) => string> {
  let i = tekst.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = tekst.length;
  const rij = (): string[] | null => {
    if (i >= n) return null;
    const velden: string[] = [];
    for (;;) {
      let veld: string;
      if (tekst.charCodeAt(i) === 34) {
        // tussen aanhalingstekens
        let j = i + 1;
        let stuk = '';
        for (;;) {
          const q = tekst.indexOf('"', j);
          if (q < 0) { stuk += tekst.slice(j); j = n; break; }
          stuk += tekst.slice(j, q);
          if (tekst.charCodeAt(q + 1) === 34) { stuk += '"'; j = q + 2; continue; }
          j = q + 1;
          break;
        }
        veld = stuk;
        i = j;
      } else {
        let j = i;
        while (j < n) {
          const c = tekst.charCodeAt(j);
          if (c === 59 || c === 10 || c === 13) break;
          j++;
        }
        veld = tekst.slice(i, j);
        i = j;
      }
      velden.push(veld);
      const c = tekst.charCodeAt(i);
      if (c === 59) { i++; continue; }
      // einde van de rij (\n, \r\n of einde bestand)
      if (c === 13) i++;
      if (tekst.charCodeAt(i) === 10) i++;
      return velden;
    }
  };
  const kop = rij();
  if (!kop) return;
  const index = new Map(kop.map((k, x) => [k.trim(), x]));
  for (let r = rij(); r; r = rij()) {
    if (r.length < 2) continue;
    const velden = r;
    yield (kolom) => {
      const x = index.get(kolom);
      return x === undefined ? '' : (velden[x] ?? '').trim();
    };
  }
}

/** Ontbrekende kolommen = het formaat van de bron is veranderd: dan liever stoppen dan alles verkeerd inlezen. */
function controleerKolommen(tekst: string, nodig: string[], bestand: string) {
  const eersteRij = tekst.slice(0, tekst.indexOf('\n'));
  const ontbreekt = nodig.filter((k) => !eersteRij.includes(k));
  if (ontbreekt.length) throw new Error(`Bron ${bestand}: kolom(men) ontbreken: ${ontbreekt.join(', ')}`);
}

const voorbij = (einddatum: string, vandaag: string) => einddatum !== '' && einddatum.slice(0, 10) <= vandaag;

/** Combineert de twee bestanden tot de lijst van vestigingsplaatsen die we bijhouden. */
export function selecteerScholen(instellingenCsv: string, locatiesCsv: string, vandaag = new Date().toISOString().slice(0, 10)): BronSchool[] {
  controleerKolommen(instellingenCsv, ['nummer', 'naam_volledig', 'type_code', 'net_omschrijving', 'einddatum'], 'instelling');
  controleerKolommen(locatiesCsv, ['nummer', 'vestigingsnummer', 'naam', 'postcode', 'gemeente', 'straatnaam', 'huisnummer', 'soort_code', 'einddatum'], 'instellingslocatie');

  const instellingen = new Map<string, { naam: string; schooltype: string; net: string }>();
  for (const k of leesCsv(instellingenCsv)) {
    const type = SCHOOLTYPES[k('type_code')];
    if (!type || voorbij(k('einddatum'), vandaag)) continue;
    instellingen.set(k('nummer'), { naam: k('naam_volledig') || k('naam'), schooltype: type, net: k('net_omschrijving') });
  }

  const uit: BronSchool[] = [];
  const gezien = new Set<string>();
  for (const k of leesCsv(locatiesCsv)) {
    const inst = instellingen.get(k('nummer'));
    if (!inst || k('soort_code') !== 'VESTIGING' || voorbij(k('einddatum'), vandaag)) continue;
    const instellingsnummer = Number(k('nummer'));
    const vestigingsnummer = Number(k('vestigingsnummer'));
    if (!Number.isInteger(instellingsnummer) || !Number.isInteger(vestigingsnummer)) continue;
    const sleutel = `${instellingsnummer}/${vestigingsnummer}`;
    if (gezien.has(sleutel)) continue;
    gezien.add(sleutel);
    const bus = k('busnummer');
    uit.push({
      instellingsnummer,
      vestigingsnummer,
      naam: inst.naam,
      korteNaam: k('naam'),
      schooltype: inst.schooltype,
      onderwijsnet: inst.net,
      postcode: k('postcode'),
      gemeente: k('gemeente'),
      straat: k('straatnaam'),
      huisnummer: [k('huisnummer'), bus && `bus ${bus}`].filter(Boolean).join(' '),
    });
  }
  return uit;
}
