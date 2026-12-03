// Verzonnen gegevens.
import { expect, test } from 'vitest';
import type { LijstInschrijving, LijstVoorinschrijving } from '../../services/beheerApi';
import { maakVoorstellen, naamProcent } from './koppelVoorstel';

const v = (id: string, voornaam: string, familienaam: string, w: Partial<LijstVoorinschrijving> = {}): LijstVoorinschrijving => ({
  id, persoonId: `p${id}`, contactId: null, voornaam, familienaam, email: null, telefoon: null, ouder: null, opmerkingen: null, ingediendOp: null, school: '', schoolId: null,
  schoolAndere: null, klas: null, schooljaar: null, deelnemerId: null, handmatig: false, zelfdeAdres: [], ...w,
});
const d = (id: string, voornaam: string, familienaam: string, w: Partial<LijstInschrijving> = {}): LijstInschrijving => ({
  id, persoonId: null, voornaam, familienaam, email: null, telefoon: null, ouder: null, school: '', schoolId: null, klas: null, ingeschrevenOp: '2026-11-01', ...w,
});

test('naamProcent: volgorde, accenten, aaneen en tikfouten', () => {
  expect(naamProcent(['Zoë', 'Van Damme'], ['van damme', 'ZOE'])).toBe(100);
  expect(naamProcent(['Fien', 'Vandevondele'], ['Fien', 'Van de Vondele'])).toBe(100);
  expect(naamProcent(['', 'Vandevondele Fien'], ['Fien', 'Van de Vondele'])).toBe(100);
  expect(naamProcent(['Robbin', 'Proef'], ['Robin', 'Proef'])).toBeGreaterThan(85);
  expect(naamProcent(['Jan', 'Peeters'], ['Lotte', 'Peeters'])).toBeLessThan(80);
  expect(naamProcent(['Jan', 'Peeters'], ['Emma', 'Claes'])).toBeLessThan(50);
});

test('voorstellen: zelfde adres eerst, broer of zus niet zeker, herkende en afgewezen vallen weg', () => {
  const uit = maakVoorstellen(
    [
      v('1', 'Robbin', 'Proef', { zelfdeAdres: ['a'] }),
      v('2', 'Lotte', 'Peeters', { zelfdeAdres: ['b'] }),
      v('3', 'Fien', 'Vandevondele', { schoolId: 's' }),
      v('4', 'Noor', 'Claes', { deelnemerId: 'e' }),
      v('5', 'Noor', 'Claes'),
      v('6', 'Mila', 'Maes'),
    ],
    [d('a', 'Robin', 'Proef'), d('b', 'Jan', 'Peeters'), d('c', 'Fien', 'Van de Vondele', { schoolId: 's' }), d('e', 'Noor', 'Claes'), d('f', 'Mila', 'Maes')],
    [{ id: '6', deelnemerId: 'f' }],
  );
  expect(uit.map((u) => [u.v.id, u.kandidaten.map((k) => k.d.id), u.zeker])).toEqual([
    ['1', ['a'], true], ['2', ['b'], false], ['3', ['c'], true], ['5', [], false], ['6', [], false],
  ]);
});

test('twee kinderen met dezelfde beste inschrijving: geen van beide vooraf aangeduid', () => {
  const uit = maakVoorstellen([v('1', 'Lou', 'Maes', { schoolId: 's' }), v('2', 'Lou', 'Maes', { schoolId: 's' })], [d('a', 'Lou', 'Maes', { schoolId: 's' })], []);
  expect(uit.map((u) => u.zeker)).toEqual([false, false]);
});
