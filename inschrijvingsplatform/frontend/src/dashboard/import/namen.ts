import { zoekvorm } from '../../components/zoeken';

export interface Naam { voornaam: string; naam: string }

const delen = (s: string) => s.split(/\s+/).filter(Boolean);
/** Het woord zoals het werd toen de letters met een accent wegvielen: "Zoë" → "zo". */
const verminkt = (s: string) => s.normalize('NFC').replace(/[^\x00-\x7F]/g, '').toLowerCase();

function afstand(a: string, b: string): number {
  let rij = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const n = [i];
    for (let j = 1; j <= b.length; j++) n[j] = Math.min(rij[j] + 1, n[j - 1] + 1, rij[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    rij = n;
  }
  return rij[b.length];
}

/**
 * Voorstel voor de naam uit het bestand: met de spelling van het bestand, maar verdeeld over voornaam en naam zoals
 * bij het bestaande kind (ouders wisselen die vaak om). Past dat niet woord per woord, dan de verdeling van het bestand.
 * accentVerloren: het enige verschil is dat bij het bestaande kind letters met een accent ontbreken.
 */
export function stelNaamVoor(bestaand: Naam, bestand: Naam): { voorstel: Naam; accentVerloren: boolean } {
  const over = delen(`${bestand.voornaam} ${bestand.naam}`);
  const woorden = delen(`${bestaand.voornaam} ${bestaand.naam}`);
  if (over.length !== woorden.length) return { voorstel: bestand, accentVerloren: false };
  const uit: (string | undefined)[] = woorden.map(() => undefined);
  let accentVerloren = false;
  const maten: [(a: string, b: string) => boolean, boolean][] = [
    [(a, b) => zoekvorm(a) === zoekvorm(b), false],
    [(a, b) => a.toLowerCase() === verminkt(b), true],
    [(a, b) => afstand(zoekvorm(a), zoekvorm(b)) <= 2, false],
  ];
  maten.forEach(([past, accent], m) => woorden.forEach((w, i) => {
    if (uit[i] !== undefined) return;
    const j = over.findIndex((x) => past(w, x));
    if (j < 0) return;
    [uit[i]] = over.splice(j, 1);
    if (accent) accentVerloren = true;
    if (m === 2) accentVerloren = false;
  }));
  if (over.length) return { voorstel: bestand, accentVerloren: false };
  const n = delen(bestaand.voornaam).length;
  return { voorstel: { voornaam: uit.slice(0, n).join(' '), naam: uit.slice(n).join(' ') }, accentVerloren };
}
