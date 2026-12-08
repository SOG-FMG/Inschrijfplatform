/** Provincies (en Brussel) met hun postcodes. Een vestigingsplaats hoort bij de provincie van haar postcode. */
export const PROVINCIE_IDS = ['antwerpen', 'limburg', 'oost-vlaanderen', 'vlaams-brabant', 'west-vlaanderen', 'brussel'] as const;
export type ProvincieId = (typeof PROVINCIE_IDS)[number];

export const PROVINCIES: { id: ProvincieId; naam: string; postcodes: [number, number][] }[] = [
  { id: 'antwerpen', naam: 'Antwerpen', postcodes: [[2000, 2999]] },
  { id: 'limburg', naam: 'Limburg', postcodes: [[3500, 3999]] },
  { id: 'oost-vlaanderen', naam: 'Oost-Vlaanderen', postcodes: [[9000, 9999]] },
  { id: 'vlaams-brabant', naam: 'Vlaams-Brabant', postcodes: [[1500, 1999], [3000, 3499]] },
  { id: 'west-vlaanderen', naam: 'West-Vlaanderen', postcodes: [[8000, 8999]] },
  { id: 'brussel', naam: 'Brussel', postcodes: [[1000, 1299]] },
];

export const isProvincie = (p: unknown): p is ProvincieId => (PROVINCIE_IDS as readonly unknown[]).includes(p);

/** "Oost-Vlaanderen", "Antwerpen en Limburg", "Antwerpen, Limburg en Brussel". */
export function regioNaam(ids: ProvincieId[]): string {
  const namen = PROVINCIES.filter((p) => ids.includes(p.id)).map((p) => p.naam);
  return namen.length <= 1 ? (namen[0] ?? '') : `${namen.slice(0, -1).join(', ')} en ${namen[namen.length - 1]}`;
}

/** SQL-voorwaarde op de kolom postcode (tekst van 4 cijfers) met de bijhorende waarden. */
export function postcodeVoorwaarde(ids: ProvincieId[]): { sql: string; waarden: string[] } {
  const bereiken = PROVINCIES.filter((p) => ids.includes(p.id)).flatMap((p) => p.postcodes);
  return {
    sql: bereiken.length ? `(${bereiken.map(() => 'postcode between ? and ?').join(' or ')})` : '1 = 1',
    waarden: bereiken.flatMap(([van, tot]) => [String(van), String(tot)]),
  };
}

/** Zoekvorm: kleine letters, zonder accenten, leestekens worden een spatie ("GO! Sint-Jozef" = "go sint jozef"). */
export const zoektekst = (...delen: (string | null | undefined)[]) =>
  delen
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
