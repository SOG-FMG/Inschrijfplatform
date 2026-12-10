import { describe, expect, test } from 'vitest';
import { IEDEREEN, lijstCsv, overzichtCsv, overzichtRaster, overzichtXlsx, programmaUit } from './programmaExport';

const sessie = (id: string, titel: string, extra: Record<string, unknown> = {}) => ({
  sessie_id: id, titel, lesgever: `Leerkracht ${titel}`, locatie_id: 'l1', capaciteit: 12, kleur: '#2e7d32', status: 'open', zichtbaar: 1, doelgroep_id: null, ...extra,
});
const blok = (id: string, naam: string, van: string, tot: string, type: string, sessies: unknown[] = []) => ({
  tijdsblok_id: id, naam, start_uur: van, eind_uur: tot, type, zichtbaar: 1, sessies,
});

/** Zoals de Infomomenten 2027: Ouders op beide avonden, Kinderen enkel op 17/2. */
const DATA = {
  evenement: { titel: 'Infomomenten 2027', slug: 'infomomenten' },
  locaties: [{ locatie_id: 'l1', naam: 'Blok C', lokaal: 'C.1.10' }],
  doelgroepen: [
    { doelgroep_id: 'o', naam: 'Ouders', momenten_modus: 'eigen', volgt_doelgroep_id: null },
    { doelgroep_id: 'k', naam: 'Kinderen', momenten_modus: 'eigen', volgt_doelgroep_id: null },
  ],
  doelgroepMomenten: {
    o: { dagdelen: ['d1', 'd2'], tijdsblokken: ['o1', 'i1', 'o2', 'bar', 'i2'] },
    k: { dagdelen: ['d1', 'd2'], tijdsblokken: ['k1', 'm1'] },
  },
  dagen: [
    { naam: 'Infoavond 17 februari', datum: '2027-02-17', status: 'actief', dagdelen: [{ dagdeel_id: 'd1', naam: 'Avond', start_uur: '17:00', eind_uur: '21:00', status: 'actief', tijdsblokken: [
      blok('o1', 'Onthaal', '17:00', '17:35', 'programma'),
      blok('i1', 'Infosessie 1', '17:45', '18:10', 'keuze', [sessie('s1', 'STEM'), sessie('s2', 'Latijn')]),
      blok('k1', 'Onthaal', '17:00', '17:30', 'programma'),
      blok('m1', 'Mini-lesjes 1', '17:40', '18:00', 'keuze', [sessie('s3', 'Robotica'), sessie('s4', 'Weg', { status: 'geannuleerd' })]),
    ] }] },
    { naam: 'Infoavond 26 februari', datum: '2027-02-26', status: 'actief', dagdelen: [{ dagdeel_id: 'd2', naam: 'Avond', start_uur: '18:00', eind_uur: '21:00', status: 'actief', tijdsblokken: [
      blok('o2', 'Onthaal', '18:00', '18:35', 'programma'),
      blok('bar', 'Bar', '18:00', '21:00', 'programma'),
      blok('i2', 'Infosessie 1', '18:45', '19:10', 'keuze', [sessie('s5', 'STEM')]),
    ] }] },
  ],
};

describe('programma-export', () => {
  test('per doelgroep enkel de eigen tijdsblokken, zonder geannuleerde sessies', () => {
    const p = programmaUit(DATA);
    expect(p.kolommen.map((k) => `Dag ${k.dagNr} ${k.dagdeel}`)).toEqual(['Dag 1 Avond', 'Dag 2 Avond']);
    const [ouders, kinderen] = p.groepen;
    expect(ouders.perKolom[0].map((b) => b.naam)).toEqual(['Onthaal', 'Infosessie 1']);
    expect(ouders.perKolom[1].map((b) => b.naam)).toEqual(['Onthaal', 'Bar', 'Infosessie 1']);
    expect(kinderen.perKolom[0].map((b) => b.naam)).toEqual(['Onthaal', 'Mini-lesjes 1']);
    expect(kinderen.perKolom[0][1].sessies.map((s) => s.titel)).toEqual(['Robotica']);
    expect(kinderen.perKolom[1]).toEqual([]); // geen programma op 26/2
    expect(ouders.perKolom[0][1].sessies[0]).toMatchObject({ leerkracht: 'Leerkracht STEM', lokaal: 'Blok C – C.1.10', max: 12 });
  });

  test('overzicht: zelfde tijdsblok op dezelfde rij, "Geen programma" waar een doelgroep niets heeft', () => {
    const csv = overzichtCsv(programmaUit(DATA));
    const rijen = csv.replace('﻿', '').trim().split('\r\n').map((r) => r.split(';'));
    const zoek = (tekst: string) => rijen.findIndex((r) => r.some((c) => c.includes(tekst)));
    expect(rijen[zoek('Dag 1')]).toContain('Dag 2');
    // Infosessie 1 staat op beide dagen op dezelfde rij; de Bar krijgt een eigen rij.
    const info = rijen[zoek('17:45–18:10 Infosessie 1')];
    expect(info).toContain('18:45–19:10 Infosessie 1');
    expect(rijen[zoek('Bar')][0]).toBe('');
    expect(rijen[zoek('17:00–17:35 Onthaal')]).toContain(IEDEREEN);
    expect(rijen[zoek('Geen programma voor Kinderen')]).toBeTruthy();
    expect(rijen[zoek('KINDEREN')]).toBeTruthy();
  });

  test('raster: kleuren en samengevoegde cellen', () => {
    const r = overzichtRaster(programmaUit(DATA));
    expect(r.kopRijen).toBe(6);
    expect(r.samenvoegen).toContain('A3:E3'); // "Dag 1" over de vijf kolommen
    expect(r.samenvoegen).toContain('G3:K3'); // "Dag 2"
    const dag2 = r.rijen[2][6] as { stijl: { vul: string } };
    expect(dag2.stijl.vul).toBe('2E7D32');
  });

  test('lijst: één rij per sessie, met kop', () => {
    const rijen = lijstCsv(programmaUit(DATA)).replace('﻿', '').trim().split('\r\n');
    expect(rijen[0]).toBe('Dag;Datum;Moment;Van;Tot;Doelgroep;Tijdsblok;Type;Sessie;Leerkracht;Lokaal;Max. deelnemers;Kleur');
    expect(rijen).toContain('Dag 1;17/02/2027;Avond;17:45;18:10;Ouders;Infosessie 1;Keuze;STEM;Leerkracht STEM;Blok C – C.1.10;12;#2e7d32');
    expect(rijen).toContain(`Dag 2;26/02/2027;Avond;18:00;21:00;Ouders;Bar;Programma;${IEDEREEN};;;;`);
    expect(rijen.filter((r) => r.includes(';Kinderen;'))).toHaveLength(2);
  });

  test('zonder doelgroepen: één blok, zonder balk', () => {
    const p = programmaUit({ ...DATA, doelgroepen: [], doelgroepMomenten: {} });
    expect(p.groepen).toHaveLength(1);
    expect(p.groepen[0].naam).toBeNull();
    expect(p.groepen[0].perKolom[0]).toHaveLength(4);
  });

  test('Excel-bestand wordt gemaakt', async () => {
    const blob = overzichtXlsx(programmaUit(DATA));
    expect(blob.size).toBeGreaterThan(1000);
    // jsdom kent Blob.arrayBuffer niet; FileReader wel. De ZIP is niet gecomprimeerd, dus de XML staat er leesbaar in.
    const tekst = await new Promise<string>((ok) => {
      const lezer = new FileReader();
      lezer.onload = () => ok(String(lezer.result));
      lezer.readAsText(blob);
    });
    expect(tekst).toContain('<mergeCell ref="A3:E3"/>');
    expect(tekst).toContain('_xlnm.Print_Titles');
    expect(tekst).toContain('<name val="Arial"/>');
  });
});
