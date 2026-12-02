import type { LijstInschrijving, LijstVoorinschrijving } from '../../services/beheerApi';
import { zoekvorm } from '../../components/zoeken';

/** Voorstellen om een voorinschrijving te koppelen aan een inschrijving die niet vanzelf herkend werd. */

const woorden = (t: string) => zoekvorm(t).split(/[^a-z0-9]+/).filter(Boolean);

function afstand(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let vorige = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, vorige + (a[i - 1] === b[j - 1] ? 0 : 1));
      vorige = tmp;
    }
  }
  return d[b.length];
}
const gelijkenis = (a: string, b: string) => 1 - afstand(a, b) / Math.max(a.length, b.length, 1);

/**
 * Hoe goed twee namen overeenkomen, van 0 tot 100. Woord per woord (volgorde, hoofdletters en accenten tellen niet,
 * tikfouten tellen gedeeltelijk), gewogen naar lengte. Ook aaneengeschreven: "Vandevondele" = "Van de Vondele".
 */
export function naamProcent(a: [voornaam: string, naam: string], b: [voornaam: string, naam: string]): number {
  const [wa, wb] = [woorden(a.join(' ')), woorden(b.join(' '))];
  if (!wa.length || !wb.length) return 0;
  const paren = wa.flatMap((x, i) => wb.map((y, j) => ({ i, j, s: gelijkenis(x, y) }))).filter((p) => p.s >= 0.6).sort((p, q) => q.s - p.s);
  const [ga, gb] = [new Set<number>(), new Set<number>()];
  let som = 0;
  for (const { i, j, s } of paren) {
    if (ga.has(i) || gb.has(j)) continue;
    ga.add(i);
    gb.add(j);
    som += s * (wa[i].length + wb[j].length);
  }
  const perWoord = som / [...wa, ...wb].join('').length;
  const aan = wa.join('');
  const aaneen = Math.max(...[b, [b[1], b[0]]].map((n) => gelijkenis(aan, woorden(n.join(' ')).join(''))));
  // Aaneengeschreven telt enkel als het bijna hetzelfde is: letters van losse woorden lijken anders te snel.
  return Math.round(100 * Math.max(perWoord, aaneen >= 0.85 ? aaneen : 0));
}

const telefoon = (t: string | null) => (t ?? '').replace(/\D/g, '').slice(-8);

export interface Kandidaat { d: LijstInschrijving; procent: number; zelfdeAdres: boolean; zelfdeTelefoon: boolean; zelfdeSchool: boolean; zelfdeKlas: boolean }
export interface Voorstel { v: LijstVoorinschrijving; kandidaten: Kandidaat[]; /** Vooraf aangeduid: zo goed als zeker. */ zeker: boolean }

/** Vanaf hier is een gelijkende naam (met een ander e-mailadres) het bekijken waard. */
const MIN_PROCENT = 50;
const MAX_KANDIDATEN = 5;

/**
 * Per kind zonder inschrijving de mogelijke inschrijvingen: eerst zelfde e-mailadres, dan de naam die het best past.
 * Inschrijvingen die al bij een ander kind van de lijst horen, en afgewezen voorstellen, vallen weg.
 */
export function maakVoorstellen(voor: LijstVoorinschrijving[], ins: LijstInschrijving[], afgewezen: { id: string; deelnemerId: string }[]): Voorstel[] {
  const bezet = new Set(voor.map((v) => v.deelnemerId).filter(Boolean));
  const nee = new Set(afgewezen.map((a) => `${a.id} ${a.deelnemerId}`));
  // Hetzelfde kind kan meer dan één keer in het bestand staan: de laatste rij telt.
  const perKind = new Map(voor.filter((v) => !v.deelnemerId).map((v) => [v.persoonId ?? v.id, v]));
  const vrij = ins.filter((d) => !bezet.has(d.id));
  const uit = [...perKind.values()].map((v): Voorstel => {
    const kandidaten = vrij
      .filter((d) => !nee.has(`${v.id} ${d.id}`))
      .map((d): Kandidaat => ({
        d,
        procent: naamProcent([v.voornaam, v.familienaam], [d.voornaam, d.familienaam]),
        zelfdeAdres: v.zelfdeAdres.includes(d.id),
        zelfdeTelefoon: telefoon(v.telefoon).length === 8 && telefoon(v.telefoon) === telefoon(d.telefoon),
        zelfdeSchool: !!v.schoolId && v.schoolId === d.schoolId,
        zelfdeKlas: !!v.klas && zoekvorm(v.klas) === zoekvorm(d.klas ?? ''),
      }))
      .filter((k) => k.zelfdeAdres || k.zelfdeTelefoon || k.procent >= MIN_PROCENT)
      .sort((a, b) => Number(b.zelfdeAdres) - Number(a.zelfdeAdres) || b.procent - a.procent
        || Number(b.zelfdeTelefoon) - Number(a.zelfdeTelefoon) || Number(b.zelfdeSchool) - Number(a.zelfdeSchool))
      .slice(0, MAX_KANDIDATEN);
    const [k, ...andere] = kandidaten;
    const zeker = !!k && (k.zelfdeAdres ? k.procent >= 80 : k.procent >= 90 && (k.zelfdeTelefoon || k.zelfdeSchool))
      && !andere.some((x) => x.procent >= k.procent - 5);
    return { v, kandidaten, zeker };
  });
  // Willen twee kinderen dezelfde inschrijving, dan is geen van beide zeker.
  const tel = new Map<string, number>();
  for (const u of uit) if (u.zeker) tel.set(u.kandidaten[0].d.id, (tel.get(u.kandidaten[0].d.id) ?? 0) + 1);
  for (const u of uit) if (u.zeker && tel.get(u.kandidaten[0].d.id)! > 1) u.zeker = false;
  const rang = (u: Voorstel) => (u.kandidaten[0]?.zelfdeAdres ? 1000 : 0) + (u.kandidaten[0]?.procent ?? -1);
  return uit.sort((a, b) => rang(b) - rang(a));
}
