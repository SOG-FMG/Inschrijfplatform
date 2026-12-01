/**
 * Tikfouten in het domein van een e-mailadres herkennen, in de browser (er gaat niets naar buiten).
 * "jan@gmial.com" → voorstel "jan@gmail.com". Enkel een voorstel: het formulier blokkeert niet.
 * Zie Plan_Email_Controle.md, stap 2.
 */

/** Domeinen die ouders het meest gebruiken (België). */
export const BEKENDE_DOMEINEN = [
  'gmail.com', 'hotmail.com', 'hotmail.be', 'outlook.com', 'outlook.be', 'live.be', 'live.com', 'msn.com',
  'telenet.be', 'skynet.be', 'proximus.be', 'scarlet.be', 'icloud.com', 'me.com', 'yahoo.com', 'yahoo.fr',
  'onderwijs.gent.be', 'gent.be',
];

/** Veelgemaakte fouten in het topleveldomein. */
const TLD_FOUTEN: Record<string, string> = { con: 'com', cm: 'com', om: 'com', comm: 'com', bee: 'be', bw: 'be', ne: 'be' };

/** Levenshtein-afstand (aantal tekens toevoegen, weglaten of vervangen), met wissel van twee buren als 1. */
export function afstand(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

/** Een verbeterd adres als het domein op een tikfout lijkt, anders null. */
export function emailVoorstel(email: string): string | null {
  const m = /^([^@\s]+)@([^@\s]+)$/.exec(email.trim().toLowerCase());
  if (!m) return null;
  const [, lokaal, domein] = m;
  if (BEKENDE_DOMEINEN.includes(domein)) return null;

  // Dichtstbijzijnde bekende domein: afstand 1, of 2 bij een langer domein.
  let beste: string | null = null;
  let min = Infinity;
  for (const b of BEKENDE_DOMEINEN) {
    const x = afstand(domein, b);
    if (x < min) [min, beste] = [x, b];
  }
  if (beste && (min === 1 || (min === 2 && domein.length >= 8))) return `${lokaal}@${beste}`;

  // Anders: enkel het topleveldomein (bv. "school.con" → "school.com").
  const punt = domein.lastIndexOf('.');
  if (punt > 0) {
    const tld = TLD_FOUTEN[domein.slice(punt + 1)];
    if (tld) return `${lokaal}@${domein.slice(0, punt + 1)}${tld}`;
  }
  return null;
}

/** Kleine letters, zonder accenten en zonder tekens die geen letter zijn: "Van Hövé-Smet" → "vanhovesmet". */
const plat = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/**
 * Staat een naam bijna (maar niet juist) in het adres? Bv. naam "Verlet" en adres "jan.verlett@telenet.be".
 * Geeft de naam en het stuk uit het adres dat erop lijkt, of null. Korte namen (< 4 letters) tellen niet mee:
 * die geven te veel valse meldingen. Staat de naam er juist in, of helemaal niet, dan is er niets te melden.
 */
export function naamInAdres(email: string, namen: (string | null | undefined)[]): { naam: string; inAdres: string } | null {
  const lokaal = email.trim().toLowerCase().split('@')[0] ?? '';
  if (!lokaal) return null;
  const stukken = lokaal.split(/[^a-z]+/).filter(Boolean);
  const samen = plat(lokaal);
  // Namen ook per woord ("Van Hove" → "vanhove", "hove"), zonder dubbels.
  const kandidaten = [...new Set(namen.flatMap((n) => (n ? [plat(n), ...n.split(/[\s-]+/).map(plat)] : [])).filter((n) => n.length >= 4))];
  for (const n of kandidaten) {
    if (stukken.includes(n)) continue; // juist geschreven, als apart stuk
    const max = n.length >= 7 ? 2 : 1;
    // Eerst per stuk tussen punten, streepjes en cijfers ("jan.verlett"), ook als de naam er net in zit.
    const stuk = stukken.find((s) => s.length >= 3 && afstand(s, n) <= max);
    if (stuk) return { naam: n, inAdres: stuk };
    if (samen.includes(n)) continue; // juist geschreven, aan elkaar ("janverlet")
    // Dan aan elkaar geschreven ("janverlett"): een venster van ongeveer de lengte van de naam.
    for (let lengte = n.length - 1; lengte <= n.length + 1; lengte++) {
      for (let i = 0; i + lengte <= samen.length; i++) {
        const venster = samen.slice(i, i + lengte);
        if (afstand(venster, n) === 1) return { naam: n, inAdres: venster };
      }
    }
  }
  return null;
}
