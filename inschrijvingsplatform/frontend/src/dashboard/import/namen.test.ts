import { expect, test } from 'vitest';
import { stelNaamVoor } from './namen';

test('verloren accent: spelling van het bestand, verdeling van het bestaande kind', () => {
  expect(stelNaamVoor({ voornaam: 'Rosa', naam: 'Coup' }, { voornaam: 'Coupé', naam: 'Rosa' }))
    .toEqual({ voorstel: { voornaam: 'Rosa', naam: 'Coupé' }, accentVerloren: true });
  expect(stelNaamVoor({ voornaam: 'Zo', naam: 'Van den Bergh' }, { voornaam: 'Bergh', naam: 'Zoë Van den' }))
    .toEqual({ voorstel: { voornaam: 'Zoë', naam: 'Van den Bergh' }, accentVerloren: true });
});
test('tikfout: wel een voorstel, niet vanzelf', () => {
  expect(stelNaamVoor({ voornaam: 'Kato', naam: 'Proefheuvel' }, { voornaam: 'kato', naam: 'proefhuevel' }))
    .toEqual({ voorstel: { voornaam: 'kato', naam: 'proefhuevel' }, accentVerloren: false });
});
test('ander aantal woorden: de verdeling van het bestand', () => {
  expect(stelNaamVoor({ voornaam: 'Mo', naam: 'Mo Test' }, { voornaam: 'Mo', naam: 'Test' }).voorstel).toEqual({ voornaam: 'Mo', naam: 'Test' });
});
