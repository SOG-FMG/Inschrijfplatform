import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { LEGE_VOETTEKST } from '../services/installatie';
import { Voettekst } from './Voettekst';

test('voettekst: enkel ingevulde velden, link naar de privacyverklaring; leeg = niets', () => {
  const { container, rerender } = render(<Voettekst gegevens={LEGE_VOETTEKST} />);
  expect(container.innerHTML).toBe('');
  rerender(<Voettekst gegevens={{ ...LEGE_VOETTEKST, naam: 'Wispelberg', email: 'info@example.org', privacyUrl: 'https://example.org/privacy' }} />);
  expect(screen.getByText('Wispelberg')).toBeTruthy();
  expect(screen.getByRole('link', { name: 'info@example.org' }).getAttribute('href')).toBe('mailto:info@example.org');
  expect(screen.getByRole('link', { name: 'Privacyverklaring' }).getAttribute('href')).toBe('https://example.org/privacy');
  expect(screen.queryByRole('link', { name: /^https?:/ })).toBeNull();
});
