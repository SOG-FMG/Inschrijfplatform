// Verzonnen gegevens in het formaat van een Microsoft Forms-export; nooit echte inschrijvingen in tests.
import { describe, expect, test } from 'vitest';
import type { School } from '../../types';
import { decodeer, herkenDatumvorm, kapotteWoorden, koppelSchool, leesCsv, leesDatum, schoon, stelKoppelingVoor } from './importlogica';

const CSV = [
  'ID;Begintijd;Tijd van voltooien;E-mail;Naam;Tijd van laatste wijziging;Naam + Voornaam kind;Informatie gewenst voor�;Huidige school;Huidige klas;Mailadres�;Telefoonnummer�;Specifieke vragen of opmerkingen?',
  '1;13/3/25 13:26:06;13/3/25 13:27:09;anonymous;;;Janssens Proef;Schooljaar 2026 - 2027;Leefschool De Boomhut (De Pinte);6de leerjaar�;ouder@example.org;0400000000;"Vraag; met puntkomma"',
  '2;14/3/25 19:21:54;14/3/25 19:22:40;anonymous;;;Peeters Test;Schooljaar 2026 - 2027;sint paulus;6de leerjaar�;andere@example.org;;Nee',
  ';;;;;;;;;;;;',
  ';;;;;;;;;;;;',
].join('\r\n');

describe('CSV', () => {
  test('lege rijen weg, onzichtbare tekens weg, aanhalingstekens met scheidingsteken', () => {
    const { kolommen, rijen } = leesCsv(CSV);
    expect(rijen).toHaveLength(2);
    expect(kolommen[10]).toBe('Mailadres');
    expect(rijen[0][9]).toBe('6de leerjaar');
    expect(rijen[0][12]).toBe('Vraag; met puntkomma');
    expect(schoon(' a ​b ')).toBe('a b');
  });

  test('koppeling: Mailadres (met adressen) in plaats van E-mail (anonymous)', () => {
    const { kolommen, rijen } = leesCsv(CSV);
    const k = stelKoppelingVoor(kolommen, rijen);
    expect(kolommen[k.email!]).toBe('Mailadres');
    expect(kolommen[k.kindNaam!]).toBe('Naam + Voornaam kind');
    expect(kolommen[k.school!]).toBe('Huidige school');
    expect(kolommen[k.klas!]).toBe('Huidige klas');
    expect(kolommen[k.schooljaar!]).toBe('Informatie gewenst voor');
    expect(kolommen[k.telefoon!]).toBe('Telefoonnummer');
    expect(kolommen[k.opmerkingen!]).toBe('Specifieke vragen of opmerkingen?');
    expect(kolommen[k.ingediendOp!]).toBe('Tijd van voltooien');
    expect([k.ouderVoornaam, k.ouderNaam]).toEqual([null, null]);
  });

  test('koppeling: formulier met voornaam en naam van de ouder (Naam2), zonder schooljaar', () => {
    const { kolommen, rijen } = leesCsv([
      'ID;Begintijd;Tijd van voltooien;E-mail;Naam;Tijd van laatste wijziging;Email;Telefoonnummer;Naam2;Voornaam;Naam en voornaam kind;Huidig leerjaar van het kind;Huidige school van het kind',
      '1;3/18/26 20:08:50;3/18/26 20:09:54;anonymous;;;ouder@example.org;0400000000;Proef;Kim;Proef Robin;5de leerjaar;De Boomhut',
    ].join('\r\n'));
    const k = stelKoppelingVoor(kolommen, rijen);
    const kolom = (v: keyof typeof k) => (k[v] === null ? null : kolommen[k[v]!]);
    expect([kolom('email'), kolom('kindNaam'), kolom('kindVoornaam'), kolom('ouderVoornaam'), kolom('ouderNaam')])
      .toEqual(['Email', 'Naam en voornaam kind', null, 'Voornaam', 'Naam2']);
    expect([kolom('school'), kolom('klas'), kolom('telefoon'), kolom('schooljaar'), kolom('ingediendOp')])
      .toEqual(['Huidige school van het kind', 'Huidig leerjaar van het kind', 'Telefoonnummer', null, 'Tijd van voltooien']);
  });
});

describe('tekenset', () => {
  test('UTF-8 (met BOM) en Windows-1252 geven dezelfde tekst', () => {
    const utf8 = new TextEncoder().encode('\uFEFFZoë;Coupé');
    const ansi = new Uint8Array([0x5a, 0x6f, 0xeb, 0x3b, 0x43, 0x6f, 0x75, 0x70, 0xe9]);
    expect(decodeer(utf8.buffer as ArrayBuffer)).toBe('Zoë;Coupé');
    expect(decodeer(ansi.buffer as ArrayBuffer)).toBe('Zoë;Coupé');
    expect(kapotteWoorden('Zoë;Coupé')).toEqual([]);
  });
  test('verloren letters worden gemeld, elk woord één keer', () => {
    expect(kapotteWoorden('Coup\uFFFD;Rosa\r\nZo\uFFFD;Lo\uFFFDc Test;Zo\uFFFD')).toEqual(['Coup\uFFFD', 'Zo\uFFFD', 'Lo\uFFFDc']);
  });
});

describe('datums', () => {
  test('vorm herkennen, of null als het niet blijkt', () => {
    expect(herkenDatumvorm(['11/3/25 13:26:06', '13/3/25 10:00:00'])).toBe('DMJ');
    expect(herkenDatumvorm(['3/13/25 10:00:00'])).toBe('MDJ');
    expect(herkenDatumvorm(['11/3/25 13:26:06'])).toBeNull();
  });
  test('lezen', () => {
    expect(leesDatum('11/3/25 13:26:06', 'DMJ')).toBe('2025-03-11T13:26:06');
    expect(leesDatum('11/3/25 13:26:06', 'MDJ')).toBe('2025-11-03T13:26:06');
    expect(leesDatum('2025-03-11T13:26:06', 'DMJ')).toBe('2025-03-11T13:26:06');
    expect(leesDatum('31/13/25', 'DMJ')).toBeNull();
    expect(leesDatum('geen', 'DMJ')).toBeNull();
  });
});

describe('scholen koppelen', () => {
  const scholen: School[] = [
    { id: '1', naam: 'Leefschool De Boomhut', gemeente: 'Nazareth-De Pinte' },
    { id: '2', naam: "Gemeentelijke Basisschool 'De Blije School'", gemeente: 'Nazareth-De Pinte' },
    { id: '3', naam: 'Sint-Paulusschool', gemeente: 'Deinze' },
    { id: '4', naam: 'Vrije Basisschool Sint-Paulus', gemeente: 'Gent' },
    { id: '5', naam: 'Gemeentelijke Basisschool', gemeente: 'Lochristi' },
    { id: '6', naam: 'De Kleurdoos', gemeente: 'Gent' },
  ];

  test('zeker: naam en gemeente (ook een deel van een fusiegemeente)', () => {
    const r = koppelSchool('Leefschool De Boomhut (De Pinte)', scholen);
    expect(r.zekerheid).toBe('zeker');
    expect(r.suggesties[0].school.id).toBe('1');
    expect(koppelSchool('De Kleurdoos Ledeberg', scholen).suggesties[0].school.id).toBe('6');
  });

  test('twijfel: meerdere scholen met dezelfde naam, of een algemene naam', () => {
    const r = koppelSchool('Sint Paulus', scholen);
    expect(r.zekerheid).toBe('twijfel');
    expect(r.suggesties.map((s) => s.school.id).sort()).toEqual(['3', '4']);
    expect(koppelSchool('gemeentelijke basisschool lochristi', scholen).zekerheid).toBe('twijfel');
    const deinze = koppelSchool('St.-Paulus Deinze', scholen);
    expect(deinze.zekerheid).toBe('zeker');
    expect(deinze.suggesties[0].school.id).toBe('3');
  });

  test('geen: onbekende school of leeg', () => {
    expect(koppelSchool('Atheneum Brugge', scholen).zekerheid).toBe('geen');
    expect(koppelSchool('', scholen).zekerheid).toBe('geen');
  });
});

describe('school vooraf kiezen', () => {
  test('zeker en twijfel: het beste voorstel staat gekozen; niet gevonden: niet in de lijst', async () => {
    const { maakSchoolKeuzes } = await import('./Koppelen');
    const scholen = [
      { id: 'a', naam: 'Sint-Paulus', gemeente: 'Gent' },
      { id: 'b', naam: 'Sint-Paulus', gemeente: 'Deinze' },
      { id: 'c', naam: 'Leefschool De Boomhut', gemeente: 'De Pinte' },
    ] as School[];
    const k = maakSchoolKeuzes(['Leefschool De Boomhut (De Pinte)', 'Sint Paulus', 'Atheneum Brugge'], scholen);
    expect(k.map((x) => [x.zekerheid, x.keuze])).toEqual([['zeker', 'c'], ['twijfel', k[1].suggesties[0].school.id], ['geen', 'andere']]);
    expect(k[1].keuze).not.toBe('');
  });
});
