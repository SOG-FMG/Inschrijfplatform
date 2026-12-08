import { instellingenApi } from '../../services/beheerApi';
import type { Rij } from './velden';

/**
 * Het programma van een doelgroep: welke momenten en tijdsblokken ze effectief ziet. Gelezen door het rooster
 * (Programma's) én door de kolom Doelgroepen in de tabellen met tijdsblokken, zodat die twee altijd hetzelfde tonen.
 *
 * Zelfde regels als de backend (backend/src/modules/evenementen/doelgroepmomenten.ts):
 * alle / eigen (lege keuze = alles) / volgt (één stap diep).
 */

export type Selectie = { dagdelen: string[]; tijdsblokken: string[] };
export type Programma = { momenten: Set<string>; blokken: Set<string> };

export const blokkenVan = (dd: Rij) => ((dd.tijdsblokken as Rij[]) ?? []);
export const momentenVan = (dagen: Rij[]) => dagen.flatMap((d) => ((d.dagdelen as Rij[]) ?? []).map((dd) => ({ dag: d, dd })));

export function programmas(doelgroepen: Rij[], dagen: Rij[], selecties: Record<string, Selectie>): Record<string, Programma> {
  const momenten = momentenVan(dagen);
  const perId = new Map(doelgroepen.map((g) => [String(g.doelgroep_id), g]));
  const bron = (g: Rij): Rij | null => {
    if (g.momenten_modus === 'eigen') return g;
    if (g.momenten_modus === 'volgt') {
      const doel = perId.get(String(g.volgt_doelgroep_id ?? ''));
      return doel?.momenten_modus === 'eigen' ? doel : null;
    }
    return null;
  };
  const uit: Record<string, Programma> = {};
  for (const g of doelgroepen) {
    const b = bron(g);
    const sel = (b && selecties[String(b.doelgroep_id)]) || { dagdelen: [], tijdsblokken: [] };
    const m = new Set<string>();
    const t = new Set<string>();
    for (const { dd } of momenten) {
      const id = String(dd.dagdeel_id);
      if (sel.dagdelen.length && !sel.dagdelen.includes(id)) continue;
      m.add(id);
      for (const tb of blokkenVan(dd)) {
        if (!sel.tijdsblokken.length || sel.tijdsblokken.includes(String(tb.tijdsblok_id))) t.add(String(tb.tijdsblok_id));
      }
    }
    uit[String(g.doelgroep_id)] = { momenten: m, blokken: t };
  }
  return uit;
}

/**
 * Een lege keuze leest in de backend als "alles". Een programma dat zo zou worden, mag dus niet bewaard worden:
 * geeft de reden terug, of null als het in orde is.
 */
export function probleemMet(naam: string, p: Programma, dagen: Rij[]): string | null {
  if (p.momenten.size === 0) return `${naam} heeft geen enkel moment meer. Vink minstens één moment aan.`;
  const heeftBlokken = momentenVan(dagen).some(({ dd }) => p.momenten.has(String(dd.dagdeel_id)) && blokkenVan(dd).length > 0);
  if (heeftBlokken && p.blokken.size === 0) return `${naam} heeft geen enkel tijdsblok meer. Vink minstens één tijdsblok aan.`;
  return null;
}

/** Bewaart het programma als "Een eigen keuze" van de doelgroep. */
export async function bewaarProgramma(doelgroepId: string, p: Programma) {
  await instellingenApi.wijzig('doelgroep', doelgroepId, { momenten_modus: 'eigen', volgt_doelgroep_id: null });
  await instellingenApi.doelgroepMomenten(doelgroepId, [...p.momenten], [...p.blokken]);
}
