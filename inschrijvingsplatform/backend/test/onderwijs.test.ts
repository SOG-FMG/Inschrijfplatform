// Regio en zoektekst van de scholenlijst (geen D1 nodig).
import { describe, expect, test } from 'vitest';
import { postcodeVoorwaarde, regioNaam, zoektekst } from '../src/modules/onderwijs/regio';

describe('zoeken en regio', () => {
  test('zoektekst: kleine letters, zonder accenten en leestekens', () => {
    expect(zoektekst('GO! Basisschool Sint-Jozef', "'t Kasteeltje", 'Désiré', null, '9000')).toBe('go basisschool sint jozef t kasteeltje desire 9000');
  });

  test('regio', () => {
    expect(regioNaam(['oost-vlaanderen'])).toBe('Oost-Vlaanderen');
    expect(regioNaam(['antwerpen', 'limburg', 'brussel'])).toBe('Antwerpen, Limburg en Brussel');
    expect(postcodeVoorwaarde(['vlaams-brabant'])).toEqual({ sql: '(postcode between ? and ? or postcode between ? and ?)', waarden: ['1500', '1999', '3000', '3499'] });
    expect(postcodeVoorwaarde([]).sql).toBe('1 = 1');
  });
});
