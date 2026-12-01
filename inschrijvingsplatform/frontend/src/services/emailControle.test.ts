import { describe, expect, test } from 'vitest';
import { emailVoorstel, naamInAdres } from './emailControle';

describe('tikfout in het domein van een e-mailadres', () => {
  test('bekende domeinen met een tikfout krijgen een voorstel', () => {
    expect(emailVoorstel('jan@gmial.com')).toBe('jan@gmail.com');
    expect(emailVoorstel('jan@gmail.co')).toBe('jan@gmail.com');
    expect(emailVoorstel('Jan@Hotmial.com')).toBe('jan@hotmail.com');
    expect(emailVoorstel('an@telenet.bee')).toBe('an@telenet.be');
    expect(emailVoorstel('an@telnet.be')).toBe('an@telenet.be');
    expect(emailVoorstel('an@outlok.be')).toBe('an@outlook.be');
  });
  test('topleveldomein: .con wordt .com', () => {
    expect(emailVoorstel('info@mijnbedrijf.con')).toBe('info@mijnbedrijf.com');
  });
  test('juiste of onbekende domeinen: geen voorstel', () => {
    expect(emailVoorstel('jan@gmail.com')).toBeNull();
    expect(emailVoorstel('jan@telenet.be')).toBeNull();
    expect(emailVoorstel('jan@vanhove-architecten.be')).toBeNull();
    expect(emailVoorstel('geen adres')).toBeNull();
    expect(emailVoorstel('')).toBeNull();
  });
});

describe('naam bijna (maar niet juist) in het adres', () => {
  test('een letter te veel of te weinig in de naam wordt gemeld', () => {
    expect(naamInAdres('jan.verlett@telenet.be', ['Jan', 'Verlet'])).toEqual({ naam: 'verlet', inAdres: 'verlett' });
    // Aan elkaar geschreven: een ontbrekende of verwisselde letter (een extra letter op het einde valt daar niet op te merken).
    expect(naamInAdres('janverelt@gmail.com', ['Jan', 'Verlet'])?.naam).toBe('verlet');
    expect(naamInAdres('an.jansens@gmail.com', ['An', 'Janssens'])).toEqual({ naam: 'janssens', inAdres: 'jansens' });
  });
  test('juist geschreven, ander adres of korte namen: niets', () => {
    expect(naamInAdres('jan.verlet@telenet.be', ['Jan', 'Verlet'])).toBeNull();
    expect(naamInAdres('fam.peeters123@gmail.com', ['Lotte', 'Verlet'])).toBeNull();
    expect(naamInAdres('jo.li@gmail.com', ['Jo', 'Lie'])).toBeNull();
    expect(naamInAdres('Van.Hove@skynet.be', ['Van Hövé'])).toBeNull();
  });
});
