import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { expect, test, vi } from 'vitest';
import type { School } from '../types';

const REGIO: School[] = [
  { id: '1', naam: 'Freinetschool De Boomgaard', korteNaam: 'FS De Boomgaard', gemeente: 'Gent', postcode: '9000', straat: 'Kerkstraat' },
  { id: '2', naam: 'GO! Basisschool De Tovertuin', korteNaam: 'GO! BS De Tovertuin', gemeente: 'Gent', postcode: '9000', straat: 'Molenstraat' },
  { id: '3', naam: 'Vrije Basisschool Sint-Paulus', korteNaam: 'VBS Sint-Paulus', gemeente: 'Oudenaarde', postcode: '9700', straat: 'Markt' },
  { id: '4', naam: 'Basisschool Kombooms', korteNaam: 'BS Kombooms', gemeente: 'Gent', postcode: '9000', straat: 'Dorp' },
  { id: '5', naam: 'Vrije Basisschool Sint-Paulus', korteNaam: 'VBS Sint-Paulus', gemeente: 'Oudenaarde', postcode: '9700', straat: 'Kerkplein' },
];
const VLAANDEREN: School[] = [...REGIO, { id: '6', naam: 'Basisschool Boomstraat', gemeente: 'Leuven', postcode: '3000', straat: 'Boomstraat' }];

vi.mock('../services/api', () => ({
  api: {
    haalScholenRegio: vi.fn(async () => ({ regio: 'Oost-Vlaanderen', scholen: REGIO })),
    haalScholen: vi.fn(async () => VLAANDEREN),
  },
}));

const { SchoolKiezer, schoolLabels } = await import('./SchoolKiezer');

const lijst = () => screen.queryAllByRole('option').map((o) => o.textContent);

function Opstelling({ onWijzig }: { onWijzig: (t: string, id: string | undefined) => void }) {
  const [tekst, setTekst] = useState('');
  return <SchoolKiezer tekst={tekst} onWijzig={(t, id) => { setTekst(t); onWijzig(t, id); }} />;
}

test('labels: straat erbij als naam en gemeente dubbel zijn', () => {
  expect(schoolLabels(REGIO)).toEqual([
    'Freinetschool De Boomgaard (Gent)',
    'GO! Basisschool De Tovertuin (Gent)',
    'Vrije Basisschool Sint-Paulus – Markt (Oudenaarde)',
    'Basisschool Kombooms (Gent)',
    'Vrije Basisschool Sint-Paulus – Kerkplein (Oudenaarde)',
  ]);
});

test('zoeken midden in woorden, op meerdere woorden, zonder leestekens; op postcode, begin van een woord eerst; vinkje voor heel Vlaanderen', async () => {
  const onWijzig = vi.fn();
  render(<Opstelling onWijzig={onWijzig} />);
  await screen.findByText(/Zoek in Oost-Vlaanderen/);
  const veld = screen.getByRole('combobox');
  fireEvent.focus(veld);

  fireEvent.change(veld, { target: { value: 'boom' } });
  // Boomgaard begint met "boom", Kombooms heeft "boom" in het midden.
  expect(lijst()).toEqual(['Freinetschool De Boomgaard (Gent)', 'Basisschool Kombooms (Gent)']);

  fireEvent.change(veld, { target: { value: 'boom gent' } });
  expect(lijst()).toEqual(['Freinetschool De Boomgaard (Gent)', 'Basisschool Kombooms (Gent)']);

  fireEvent.change(veld, { target: { value: 'sint paulus kerk' } });
  expect(lijst()).toEqual(['Vrije Basisschool Sint-Paulus – Kerkplein (Oudenaarde)']);

  fireEvent.change(veld, { target: { value: 'go tovertuin' } });
  expect(lijst()).toEqual(['GO! Basisschool De Tovertuin (Gent)']);

  fireEvent.change(veld, { target: { value: '9700' } });
  expect(lijst()).toHaveLength(2);

  // Op postcode: Gent (9000) vóór Oudenaarde (9700), ook als de naam later in het alfabet komt.
  fireEvent.change(veld, { target: { value: 'basisschool' } });
  expect(lijst()).toEqual([
    'GO! Basisschool De Tovertuin (Gent)',
    'Basisschool Kombooms (Gent)',
    'Vrije Basisschool Sint-Paulus – Markt (Oudenaarde)',
    'Vrije Basisschool Sint-Paulus – Kerkplein (Oudenaarde)',
  ]);

  fireEvent.change(veld, { target: { value: 'boom' } });
  fireEvent.click(screen.getByRole('checkbox', { name: 'Zoeken in heel Vlaanderen' }));
  // Buiten de regio komt na de regio, ook met een lagere postcode.
  await waitFor(() => expect(lijst()).toEqual(['Freinetschool De Boomgaard (Gent)', 'Basisschool Kombooms (Gent)', 'Basisschool Boomstraat (Leuven)']));
  expect(screen.getByText(/Zoek in heel Vlaanderen/)).toBeTruthy();

  fireEvent.click(screen.getByText('Basisschool Boomstraat (Leuven)'));
  expect(onWijzig).toHaveBeenLastCalledWith('Basisschool Boomstraat (Leuven)', '6');
});
