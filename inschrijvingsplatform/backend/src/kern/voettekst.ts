import type { Env } from '../types';
import { DbFout } from './fouten';

/**
 * Voettekst onderaan de publieke pagina's (formulier, voorinschrijven, eigen inschrijving): de gegevens van de
 * school en een link naar de privacyverklaring. In te stellen bij Dashboard → Organisatie. Lege velden = niet tonen.
 */
export interface Voettekst {
  naam: string;
  adres: string;
  telefoon: string;
  email: string;
  website: string;
  privacyUrl: string;
  extra: string;
}

const VELDEN: Record<keyof Voettekst, number> = { naam: 120, adres: 200, telefoon: 40, email: 254, website: 300, privacyUrl: 300, extra: 500 };
export const LEGE_VOETTEKST: Voettekst = { naam: '', adres: '', telefoon: '', email: '', website: '', privacyUrl: '', extra: '' };

export async function leesVoettekst(env: Env): Promise<Voettekst> {
  try {
    const r = await env.DB.prepare(`select waarde from installatie_instellingen where sleutel = 'voettekst'`).first<{ waarde: string }>();
    return r ? { ...LEGE_VOETTEKST, ...(JSON.parse(r.waarde) as Partial<Voettekst>) } : LEGE_VOETTEKST;
  } catch {
    return LEGE_VOETTEKST; // geen databank of nog niet gemigreerd: de pagina werkt, zonder voettekst
  }
}

const isUrl = (u: string) => {
  try {
    return new URL(u).protocol === 'https:';
  } catch {
    return false;
  }
};

/** Controleert en bewaart; geeft de foute velden terug als ONGELDIGE_GEGEVENS. */
export async function bewaarVoettekst(env: Env, body: unknown): Promise<Voettekst> {
  const b = (body ?? {}) as Record<string, unknown>;
  const v = { ...LEGE_VOETTEKST };
  const fout: string[] = [];
  for (const [k, max] of Object.entries(VELDEN) as [keyof Voettekst, number][]) {
    const w = b[k] ?? '';
    if (typeof w !== 'string' || w.length > max) fout.push(k);
    else v[k] = w.trim();
  }
  if (v.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v.email)) fout.push('email');
  // Enkel https-links: een javascript:-link in de voettekst zou op elke publieke pagina staan.
  for (const k of ['website', 'privacyUrl'] as const) if (v[k] && !isUrl(v[k])) fout.push(k);
  if (fout.length) throw new DbFout('ONGELDIGE_GEGEVENS', fout.join(','));
  await env.DB.prepare(
    `insert into installatie_instellingen (sleutel, waarde) values ('voettekst', ?) on conflict (sleutel) do update set waarde = excluded.waarde`,
  )
    .bind(JSON.stringify(v))
    .run();
  return v;
}
