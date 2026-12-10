import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { Dagdeel, Sessie, Tijdsblok } from '../types';
import { SessieKiezer } from './SessieKiezer';

const sessie = (id: string, titel: string, doelgroepId: string | null = null): Sessie => ({
  id, code: null, titel, beschrijving: null, soort: null, doelgroepId, locatie: null, kleur: null,
  capaciteit: null, vrij: null, volzet: false, wachtlijst: false, uniek: false,
});
const blok = (id: string, naam: string, doelgroepen: string[] | null, sessies: Sessie[]): Tijdsblok => ({
  id, naam, omschrijving: null, startUur: '17:00', eindUur: '17:30', type: 'keuze', verplicht: true, doelgroepen, sessies,
});
const avond: Dagdeel = {
  id: 'dd', naam: 'Avond', startUur: '17:00', eindUur: '21:00', capaciteit: null, vrij: null, doelgroepen: null,
  tijdsblokken: [
    blok('t1', 'Infosessie 1', ['ouders'], [sessie('s1', 'Moderne'), sessie('s2', 'Latijn')]),
    blok('t2', 'mini-lesjes 1', ['kinderen'], [sessie('s3', 'Economie', 'kinderen'), sessie('s4', 'Aardrijkskunde')]),
    blok('t3', 'Rondleiding', null, [sessie('s5', 'Ateliers')]),
  ],
};
afterEach(cleanup);

const toon = (doelgroepId: string) =>
  render(<SessieKiezer dagNaam="17 feb" dagdeel={avond} doelgroepId={doelgroepId} sessiekeuze keuzes={{}} onKies={() => {}} fouten={{}} />);

test('sessiekiezer: een doelgroep ziet enkel haar eigen tijdsblokken en die voor iedereen', () => {
  toon('ouders');
  expect(screen.getByText(/Infosessie 1/)).toBeTruthy();
  expect(screen.getByText(/Rondleiding/)).toBeTruthy();
  expect(screen.queryByText(/mini-lesjes/)).toBeNull();
  expect(screen.queryByText('Economie')).toBeNull();
});

test('sessiekiezer: de andere doelgroep ziet de omgekeerde tijdsblokken', () => {
  toon('kinderen');
  expect(screen.getByText(/mini-lesjes 1/)).toBeTruthy();
  expect(screen.getByText('Economie')).toBeTruthy();
  expect(screen.queryByText(/Infosessie/)).toBeNull();
});
