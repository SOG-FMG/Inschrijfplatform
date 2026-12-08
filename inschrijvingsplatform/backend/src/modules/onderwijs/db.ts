import { audit } from '../../kern/audit';
import { DbFout } from '../../kern/fouten';
import type { Gebruiker } from '../../kern/toegang';
import type { Env } from '../../types';
import type { BronSchool } from './bron';
import { isProvincie, postcodeVoorwaarde, regioNaam, zoektekst, type ProvincieId } from './regio';

/**
 * De scholenlijst in D1. Bijwerken gebeurt vanuit de browser van een platformbeheerder (Dashboard → Scholen):
 * de Worker geeft de bestanden van Onderwijs Vlaanderen enkel door, de browser leest ze (bron.ts) en stuurt de
 * vestigingsplaatsen in stukken naar bewaarStuk; afronden zet daarna wat niet meer in de bron staat op inactief.
 * Zo blijft elke aanvraag ruim onder de CPU-limiet van het gratis plan van Workers.
 */

/** Hoogstens zoveel rijen per stuk. */
export const MAX_PER_STUK = 500;
/** Minder dan dit deel van de huidige lijst in de bron = er liep iets mis: niets op inactief zetten. */
const MIN_AANDEEL = 0.8;

const nu = () => new Date().toISOString();

async function leesInstelling<T>(env: Env, sleutel: string, standaard: T): Promise<T> {
  const r = await env.DB.prepare(`select waarde from onderwijs_instellingen where sleutel = ?`).bind(sleutel).first<{ waarde: string }>();
  return r ? (JSON.parse(r.waarde) as T) : standaard;
}

const zetInstelling = (env: Env, sleutel: string, waarde: unknown) =>
  env.DB.prepare(`insert into onderwijs_instellingen (sleutel, waarde) values (?, ?) on conflict (sleutel) do update set waarde = excluded.waarde`)
    .bind(sleutel, JSON.stringify(waarde));

export async function leesRegio(env: Env): Promise<ProvincieId[]> {
  const r = await leesInstelling<unknown>(env, 'regio', []);
  return Array.isArray(r) ? r.filter(isProvincie) : [];
}

export async function zetRegio(env: Env, g: Gebruiker, body: unknown, ip: string | null) {
  const p = (body as { provincies?: unknown })?.provincies;
  if (!Array.isArray(p) || !p.every(isProvincie)) throw new DbFout('ONGELDIGE_GEGEVENS');
  const ids = [...new Set(p)];
  await env.DB.batch([zetInstelling(env, 'regio', ids), audit(env, g, 'onderwijs_instellingen', 'regio', 'UPDATE', ids, ip)]);
  return { provincies: ids, naam: regioNaam(ids) };
}

/** Actieve scholen, eventueel enkel die van de regio. Voor het formulier en het dashboard. */
export async function scholen(env: Env, regio?: ProvincieId[]) {
  const v = regio?.length ? postcodeVoorwaarde(regio) : { sql: '1 = 1', waarden: [] };
  const { results } = await env.DB.prepare(
    `select school_id as id, naam, korte_naam as korteNaam, gemeente, postcode, straat
     from scholen where actief = 1 and ${v.sql} order by naam collate nocase, gemeente collate nocase`,
  )
    .bind(...v.waarden)
    .all();
  return results;
}

/** De scholen van de regio voor het formulier, met de naam van de regio voor "Zoek in Oost-Vlaanderen". */
export async function scholenRegio(env: Env) {
  const regio = await leesRegio(env);
  return { regio: regioNaam(regio), scholen: await scholen(env, regio) };
}

interface LaatsteUpdate {
  datum: string;
  aantal: number;
  nieuw: number;
  gewijzigd: number;
  inactief: number;
}

export async function status(env: Env) {
  const regio = await leesRegio(env);
  const v = postcodeVoorwaarde(regio);
  const [tellingen, laatste] = await Promise.all([
    env.DB.prepare(
      `select sum(actief = 1) as actief, sum(actief = 0) as inactief, sum(actief = 1 and ${v.sql}) as inRegio from scholen`,
    )
      .bind(...v.waarden)
      .first<{ actief: number | null; inactief: number | null; inRegio: number | null }>(),
    leesInstelling<LaatsteUpdate | null>(env, 'laatste_update', null),
  ]);
  return {
    regio,
    regioNaam: regioNaam(regio),
    actief: tellingen?.actief ?? 0,
    inactief: tellingen?.inactief ?? 0,
    inRegio: tellingen?.inRegio ?? 0,
    laatsteUpdate: laatste,
  };
}

// ---- bijwerken ----

const tekst = (v: unknown, max: number) => (typeof v === 'string' && v.length <= max ? v.trim() : null);
const geheel = (v: unknown) => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 1e9 ? (v as number) : null);

/** Controleert één rij zoals de browser ze stuurt (zie BronSchool). */
function geldigeRij(r: unknown): BronSchool | null {
  const x = r as Record<string, unknown>;
  const rij = {
    instellingsnummer: geheel(x?.instellingsnummer),
    vestigingsnummer: geheel(x?.vestigingsnummer),
    naam: tekst(x?.naam, 200),
    korteNaam: tekst(x?.korteNaam, 200),
    schooltype: tekst(x?.schooltype, 100),
    onderwijsnet: tekst(x?.onderwijsnet, 100),
    postcode: tekst(x?.postcode, 10),
    gemeente: tekst(x?.gemeente, 100),
    straat: tekst(x?.straat, 200),
    huisnummer: tekst(x?.huisnummer, 40),
  };
  if (Object.values(rij).some((w) => w === null) || !rij.naam || !/^\d{4}$/.test(rij.postcode!)) return null;
  return rij as BronSchool;
}

type Bestaand = {
  school_id: string;
  instellingsnummer: number;
  vestigingsnummer: number | null;
  naam: string;
  korte_naam: string | null;
  schooltype: string | null;
  onderwijsnet: string | null;
  postcode: string | null;
  gemeente: string | null;
  straat: string | null;
  huisnummer: string | null;
  zoektekst: string;
  actief: number;
};

const zoekVoor = (s: BronSchool) => zoektekst(s.naam, s.korteNaam, s.gemeente, s.postcode, s.straat);

const zelfde = (b: Bestaand, s: BronSchool) =>
  b.vestigingsnummer === s.vestigingsnummer &&
  b.naam === s.naam &&
  b.korte_naam === s.korteNaam &&
  b.schooltype === s.schooltype &&
  b.onderwijsnet === s.onderwijsnet &&
  b.postcode === s.postcode &&
  b.gemeente === s.gemeente &&
  b.straat === s.straat &&
  b.huisnummer === s.huisnummer &&
  b.zoektekst === zoekVoor(s) &&
  b.actief === 1;

/**
 * Bewaart een stuk vestigingsplaatsen: nieuwe toevoegen, gewijzigde bijwerken, ongewijzigde niet aanraken
 * (D1 rekent per geschreven rij). Een oude rij zonder vestigingsnummer (van vóór de vestigingsplaatsen) wordt
 * de eerste vestiging van haar school: zo blijven bestaande inschrijvingen aan dezelfde school hangen.
 * De browser stuurt de rijen gesorteerd op instellingsnummer en vestigingsnummer.
 */
export async function bewaarStuk(env: Env, body: unknown) {
  const ruw = (body as { rijen?: unknown })?.rijen;
  if (!Array.isArray(ruw) || ruw.length === 0 || ruw.length > MAX_PER_STUK) throw new DbFout('ONGELDIGE_GEGEVENS');
  const rijen = ruw.map(geldigeRij);
  if (rijen.some((r) => !r)) throw new DbFout('ONGELDIGE_GEGEVENS');

  const nummers = [...new Set((rijen as BronSchool[]).map((r) => r.instellingsnummer))];
  const { results } = await env.DB.prepare(
    `select school_id, instellingsnummer, vestigingsnummer, naam, korte_naam, schooltype, onderwijsnet, postcode, gemeente,
            straat, huisnummer, zoektekst, actief
     from scholen where instellingsnummer in (select value from json_each(?))`,
  )
    .bind(JSON.stringify(nummers))
    .all<Bestaand>();
  const perSleutel = new Map(results.filter((b) => b.vestigingsnummer !== null).map((b) => [`${b.instellingsnummer}/${b.vestigingsnummer}`, b]));
  const vrij = new Map<number, Bestaand[]>();
  for (const b of results.filter((b) => b.vestigingsnummer === null)) vrij.set(b.instellingsnummer, [...(vrij.get(b.instellingsnummer) ?? []), b]);

  const tijd = nu();
  const stmts: D1PreparedStatement[] = [];
  let nieuw = 0;
  let gewijzigd = 0;
  for (const s of rijen as BronSchool[]) {
    const b = perSleutel.get(`${s.instellingsnummer}/${s.vestigingsnummer}`) ?? vrij.get(s.instellingsnummer)?.shift();
    const waarden = [s.instellingsnummer, s.vestigingsnummer, s.naam, s.korteNaam, s.schooltype, s.onderwijsnet, s.postcode, s.gemeente, s.straat, s.huisnummer, zoekVoor(s), tijd];
    if (!b) {
      stmts.push(
        env.DB.prepare(
          `insert into scholen (school_id, instellingsnummer, vestigingsnummer, naam, korte_naam, schooltype, onderwijsnet, postcode,
                                gemeente, straat, huisnummer, zoektekst, bijgewerkt_op, actief)
           values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
        ).bind(crypto.randomUUID(), ...waarden),
      );
      nieuw++;
    } else if (!zelfde(b, s)) {
      stmts.push(
        env.DB.prepare(
          `update scholen set instellingsnummer = ?, vestigingsnummer = ?, naam = ?, korte_naam = ?, schooltype = ?, onderwijsnet = ?,
                              postcode = ?, gemeente = ?, straat = ?, huisnummer = ?, zoektekst = ?, bijgewerkt_op = ?, actief = 1
           where school_id = ?`,
        ).bind(...waarden, b.school_id),
      );
      gewijzigd++;
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  return { nieuw, gewijzigd };
}

/**
 * Na het laatste stuk: wat niet meer in de bron staat, wordt inactief (nooit verwijderd: oude inschrijvingen
 * verwijzen ernaar). Scholen zonder instellingsnummer (zelf toegevoegd) blijven ongemoeid.
 * Bevat de bron veel minder scholen dan nu, dan stopt het hier: liever een oude lijst dan een lege.
 */
export async function rondAf(env: Env, g: Gebruiker, body: unknown, ip: string | null) {
  const b = body as { sleutels?: unknown; nieuw?: unknown; gewijzigd?: unknown };
  const sleutels = b?.sleutels;
  if (!Array.isArray(sleutels) || sleutels.length === 0 || sleutels.length > 20000 || !sleutels.every((s) => typeof s === 'string' && /^\d{1,9}\/\d{1,9}$/.test(s))) {
    throw new DbFout('ONGELDIGE_GEGEVENS');
  }
  const huidig = await env.DB.prepare(`select count(*) as n from scholen where actief = 1 and instellingsnummer is not null`).first<{ n: number }>();
  if (sleutels.length < (huidig?.n ?? 0) * MIN_AANDEEL) throw new DbFout('SCHOLENLIJST_ONVOLLEDIG');

  const tijd = nu();
  const [inactief] = await env.DB.batch([
    env.DB.prepare(
      `update scholen set actief = 0, bijgewerkt_op = ?
       where actief = 1 and instellingsnummer is not null
         and instellingsnummer || '/' || coalesce(vestigingsnummer, '') not in (select value from json_each(?))`,
    ).bind(tijd, JSON.stringify(sleutels)),
  ]);
  const laatste: LaatsteUpdate = {
    datum: tijd,
    aantal: sleutels.length,
    nieuw: Number(b.nieuw) || 0,
    gewijzigd: Number(b.gewijzigd) || 0,
    inactief: inactief.meta.changes ?? 0,
  };
  await env.DB.batch([zetInstelling(env, 'laatste_update', laatste), audit(env, g, 'scholen', '*', 'BIJWERKEN', laatste, ip)]);
  console.log(JSON.stringify({ taak: 'scholenlijst bijwerken', ...laatste }));
  return laatste;
}
