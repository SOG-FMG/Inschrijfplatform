import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { ZoekKies } from './ZoekKies';

const opties = [
  { waarde: 'andere', label: 'Niet in de lijst', vast: true },
  { waarde: '1', label: 'BS Désiré Van Monckhovenschool (Gent)' },
  { waarde: '2', label: 'De Boomhut (Nazareth-De Pinte)' },
  { waarde: '3', label: 'De Boomgaard (Gent)' },
];
const lijst = () => screen.queryAllByRole('option').map((o) => o.textContent);

test('typen maakt de lijst korter (woorddelen, zonder accenten), Enter kiest', () => {
  const onKies = vi.fn();
  render(<ZoekKies label="School" waarde="" leeg="Kies…" opties={opties} onKies={onKies} />);
  const veld = screen.getByRole('combobox');
  fireEvent.focus(veld);
  expect(lijst()).toHaveLength(5);
  fireEvent.change(veld, { target: { value: 'boom' } });
  expect(lijst()).toEqual(['De Boomhut (Nazareth-De Pinte)', 'De Boomgaard (Gent)', 'Niet in de lijst']);
  fireEvent.change(veld, { target: { value: 'gent desir' } });
  expect(lijst()).toEqual(['BS Désiré Van Monckhovenschool (Gent)', 'Niet in de lijst']);
  fireEvent.keyDown(veld, { key: 'Enter' });
  expect(onKies).toHaveBeenCalledWith('1');
  expect(lijst()).toEqual([]);
});
