import { ontsleutel, versleutel } from '../../crypto/versleuteling';
import { audit } from '../../kern/audit';
import { emailSleutel, koppelAanContact, naamSleutel, personenVan, werkContactBij } from '../../kern/contacten';
import { controleerEmailDomein } from '../../kern/emaildomein';
import { DbFout } from '../../kern/fouten';
import { controleerToegang, type Gebruiker } from '../../kern/toegang';
import type { Env } from '../../types';
import { isUuid, ValidatieFout } from '../../validatie';
import { gezinshistoriek, leesbareEvenementen } from '../historiek/overzicht';

/**
 * De voorinschrijvingen van één import met naam en gegevens: de lijst, gegevens aanpassen, en koppelen aan een
 * inschrijving die niet vanzelf herkend werd (ander e-mailadres of te verschillende naam).
 * Het vergelijken van namen gebeurt in de frontend (dashboard/import/koppelVoorstel.ts).
 */

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const tekst = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

/** SQL: zijn voorinschrijving v en actieve inschrijving d hetzelfde kind? Vanzelf herkend, of gekoppeld door een medewerker. */
export const ZELFDE_KIND = `(d.persoon_id = v.persoon_id or exists (
  select 1 from voorinschrijvingen_koppelingen k join voorinschrijvingen w on w.id = k.voorinschrijving_id
  where k.deelnemer_id = d.deelnemer_id and k.soort = 'zelfde' and (w.id = v.id or w.persoon_id = v.persoon_id)))`;

async function importVan(env: Env, importId: string) {
  const r = await env.DB.prepare(
    `select i.geanonimiseerd_op, coalesce(i.evenement_id, f.evenement_id) as evenement_id
     from voorinschrijvingen_importen i left join voorinschrijvingen_formulieren f on f.import_id = i.import_id where i.import_id = ?`,
  )
    .bind(importId)
    .first<{ geanonimiseerd_op: string | null; evenement_id: string | null }>();
  if (!r) throw new DbFout('IMPORT_NIET_GEVONDEN');
  return r;
}

/** Het evenement van de import, of null als deze medewerker het niet mag lezen. */
async function leesbaarEvenement(env: Env, g: Gebruiker, evenementId: string | null) {
  if (!evenementId) return null;
  try {
    await controleerToegang(env, g, evenementId);
    return evenementId;
  } catch (e) {
    if (e instanceof DbFout) return null;
    throw e;
  }
}

export async function lijst(env: Env, g: Gebruiker, importId: string, ip: string | null) {
  const imp = await importVan(env, importId);
  const evenementId = await leesbaarEvenement(env, g, imp.evenement_id);
  const db = env.DB;
  const [voor, ins, koppelingen] = await db.batch<any>([
    db.prepare(
      `select v.id, v.persoon_id, v.contact_id, v.kind_naam_enc, v.opmerkingen_enc, v.ingediend_op, v.klas, v.schooljaar, v.school_id, v.school_andere,
              v.email_hash, coalesce(s.naam || coalesce(' (' || s.gemeente || ')', ''), v.school_andere, '') as school, c.email_enc, c.telefoon_enc, c.voornaam_enc as ouder_voornaam_enc, c.naam_enc as ouder_naam_enc,
              p.voornaam_enc, p.naam_enc,
              case when ?2 is null then null else (select d.deelnemer_id from deelnemers d where d.evenement_id = ?2 and d.status = 'actief' and ${ZELFDE_KIND} limit 1) end as deelnemer_id
       from voorinschrijvingen v left join scholen s on s.school_id = v.school_id
       left join contacten c on c.contact_id = v.contact_id left join personen p on p.persoon_id = v.persoon_id
       where v.import_id = ?1 order by v.ingediend_op`,
    ).bind(importId, evenementId),
    // Enkel met een evenement: de inschrijvingen om mee te vergelijken.
    db.prepare(
      `select d.deelnemer_id, d.persoon_id, d.contact_id, d.voornaam_enc, d.naam_enc, d.email_enc, d.email_hash, d.telefoon_enc, d.contact_voornaam_enc, d.contact_naam_enc,
              d.school_id, d.leerjaar, d.created_at, d.school_andere_enc, coalesce(s.naam || coalesce(' (' || s.gemeente || ')', ''), '') as school
       from deelnemers d left join scholen s on s.school_id = d.school_id
       where d.evenement_id = ? and d.status = 'actief' and d.geanonimiseerd_op is null`,
    ).bind(evenementId),
    db.prepare(
      `select k.voorinschrijving_id, k.deelnemer_id, k.soort from voorinschrijvingen_koppelingen k
       join voorinschrijvingen v on v.id = k.voorinschrijving_id join deelnemers d on d.deelnemer_id = k.deelnemer_id
       where v.import_id = ? and d.evenement_id = ?`,
    ).bind(importId, evenementId),
  ]);

  const lees = (x: string | null) => ontsleutel(env, x).catch(() => null);
  const gekoppeld = new Set((koppelingen.results as any[]).filter((k) => k.soort === 'zelfde').map((k) => `${k.voorinschrijving_id} ${k.deelnemer_id}`));
  const voorinschrijvingen = await Promise.all((voor.results as any[]).map(async (v) => {
    const [voornaam, naam] = v.persoon_id ? [await lees(v.voornaam_enc), await lees(v.naam_enc)] : [null, await lees(v.kind_naam_enc)];
    return {
      id: v.id as string,
      persoonId: v.persoon_id as string | null,
      contactId: v.contact_id as string | null,
      voornaam: voornaam ?? '',
      familienaam: naam ?? '',
      email: await lees(v.email_enc),
      telefoon: await lees(v.telefoon_enc),
      ouder: [await lees(v.ouder_voornaam_enc), await lees(v.ouder_naam_enc)].filter(Boolean).join(' ') || null,
      opmerkingen: await lees(v.opmerkingen_enc),
      ingediendOp: v.ingediend_op as string | null,
      school: v.school as string,
      schoolId: v.school_id as string | null,
      schoolAndere: v.school_andere as string | null,
      klas: v.klas as string | null,
      schooljaar: v.schooljaar as string | null,
      /** De inschrijving van dit kind voor het evenement van de import. */
      deelnemerId: v.deelnemer_id as string | null,
      /** Door een medewerker gekoppeld (kan ongedaan). */
      handmatig: !!v.deelnemer_id && gekoppeld.has(`${v.id} ${v.deelnemer_id}`),
      /** Zelfde e-mailadres als deze inschrijvingen. */
      zelfdeAdres: (ins.results as any[])
        .filter((d) => (v.email_hash && d.email_hash === v.email_hash) || (v.contact_id && d.contact_id === v.contact_id))
        .map((d) => d.deelnemer_id as string),
    };
  }));
  const inschrijvingen = await Promise.all((ins.results as any[]).map(async (d) => ({
    id: d.deelnemer_id as string,
    persoonId: d.persoon_id as string | null,
    voornaam: (await lees(d.voornaam_enc)) ?? '',
    familienaam: (await lees(d.naam_enc)) ?? '',
    email: await lees(d.email_enc),
    telefoon: await lees(d.telefoon_enc),
    ouder: [await lees(d.contact_voornaam_enc), await lees(d.contact_naam_enc)].filter(Boolean).join(' ') || null,
    school: ((d.school || (await lees(d.school_andere_enc))) ?? '') as string,
    schoolId: d.school_id as string | null,
    klas: d.leerjaar as string | null,
    ingeschrevenOp: d.created_at as string,
  })));
  const historiek = await gezinshistoriek(env, g, await leesbareEvenementen(env, g), [
    ...(voor.results as any[]).map((v) => v.contact_id),
    ...(ins.results as any[]).filter((d) => (voor.results as any[]).some((v) => v.deelnemer_id === d.deelnemer_id)).map((d) => d.contact_id),
  ]);
  await audit(env, g, 'voorinschrijvingen_importen', importId, 'LIJST', undefined, ip).run();
  return {
    evenementId,
    voorinschrijvingen,
    inschrijvingen,
    afgewezen: (koppelingen.results as any[]).filter((k) => k.soort === 'ander').map((k) => ({ id: k.voorinschrijving_id as string, deelnemerId: k.deelnemer_id as string })),
    ...historiek,
  };
}

// ---------------------------------------------------------------------------
// Koppelen
// ---------------------------------------------------------------------------

/**
 * Beslissingen bewaren: { id, deelnemerId, soort: 'zelfde' | 'ander' | 'los' } ('los' = koppeling ongedaan maken).
 * Bij 'zelfde' telt een openstaande uitnodiging als gebruikt: geen mails of herinneringen meer.
 */
export async function koppel(env: Env, g: Gebruiker, importId: string, body: any, ip: string | null) {
  const { evenement_id: evenementId, geanonimiseerd_op } = await importVan(env, importId);
  if (!evenementId || geanonimiseerd_op) throw new ValidatieFout({ koppelingen: 'Koppel de import eerst aan een evenement.' });
  await controleerToegang(env, g, evenementId, true);
  const invoer: any[] = Array.isArray(body?.koppelingen) ? body.koppelingen.slice(0, 500) : [];
  const goed = invoer.filter((k) => isUuid(String(k?.id)) && isUuid(String(k?.deelnemerId)) && ['zelfde', 'ander', 'los'].includes(k?.soort));
  if (!goed.length || goed.length !== invoer.length) throw new ValidatieFout({ koppelingen: 'Kies wat je wil koppelen.' });

  const db = env.DB;
  const json = (x: unknown) => JSON.stringify(x);
  const [voor, dln] = await db.batch<any>([
    db.prepare(`select id, persoon_id from voorinschrijvingen where import_id = ? and id in (select value from json_each(?))`).bind(importId, json(goed.map((k) => k.id))),
    db.prepare(`select deelnemer_id from deelnemers where evenement_id = ? and deelnemer_id in (select value from json_each(?))`).bind(evenementId, json(goed.map((k) => k.deelnemerId))),
  ]);
  const persoonVan = new Map((voor.results as any[]).map((v) => [v.id as string, v.persoon_id as string | null]));
  const deelnemers = new Set((dln.results as any[]).map((d) => d.deelnemer_id as string));
  if (goed.some((k) => !persoonVan.has(k.id) || !deelnemers.has(k.deelnemerId))) throw new DbFout('GEEN_TOEGANG');
  // Eén inschrijving hoort bij één kind: hetzelfde kind twee keer in het bestand mag, twee verschillende kinderen niet.
  const kindVan = new Map<string, string>();
  for (const k of goed.filter((x) => x.soort === 'zelfde')) {
    const kind = persoonVan.get(k.id) ?? k.id;
    if ((kindVan.get(k.deelnemerId) ?? kind) !== kind) throw new ValidatieFout({ koppelingen: 'Twee kinderen zijn aan dezelfde inschrijving gekoppeld.' });
    kindVan.set(k.deelnemerId, kind);
  }

  const stmts: D1PreparedStatement[] = [];
  for (const k of goed) {
    const persoonId = persoonVan.get(k.id) ?? null;
    // Hetzelfde kind kan meer dan één keer in de import staan: de beslissing geldt voor al die rijen.
    const rijen = `select id from voorinschrijvingen where import_id = ?1 and (id = ?2 or persoon_id = ?3)`;
    stmts.push(db.prepare(`delete from voorinschrijvingen_koppelingen where deelnemer_id = ?4 and voorinschrijving_id in (${rijen})`).bind(importId, k.id, persoonId, k.deelnemerId));
    if (k.soort !== 'los') {
      stmts.push(
        db.prepare(
          `insert into voorinschrijvingen_koppelingen (voorinschrijving_id, deelnemer_id, soort, created_by)
           select id, ?4, ?5, ?6 from voorinschrijvingen where import_id = ?1 and (id = ?2 or persoon_id = ?3)`,
        ).bind(importId, k.id, persoonId, k.deelnemerId, k.soort, g.gebruikerId),
      );
    }
    if (persoonId && k.soort === 'zelfde') {
      stmts.push(
        db.prepare(`update uitnodigingen set status = 'gebruikt', deelnemer_id = ? where evenement_id = ? and persoon_id = ? and status in ('aangemaakt', 'verstuurd')`)
          .bind(k.deelnemerId, evenementId, persoonId),
      );
    }
    if (persoonId && k.soort === 'los') {
      // Enkel wat het koppelen zelf afsloot: wie via de link inschreef, heeft een inschrijving met dezelfde persoon.
      stmts.push(
        db.prepare(
          `update uitnodigingen set status = case when aantal_verstuurd > 0 then 'verstuurd' else 'aangemaakt' end, deelnemer_id = null
           where evenement_id = ?1 and persoon_id = ?2 and deelnemer_id = ?3 and status = 'gebruikt'
             and not exists (select 1 from deelnemers d where d.deelnemer_id = ?3 and d.persoon_id = ?2)`,
        ).bind(evenementId, persoonId, k.deelnemerId),
      );
    }
    stmts.push(audit(env, g, 'voorinschrijvingen', k.id, 'KOPPELING', { deelnemerId: k.deelnemerId, soort: k.soort }, ip));
  }
  await db.batch(stmts);
  return { ok: true, aantal: goed.length };
}

// ---------------------------------------------------------------------------
// Gegevens aanpassen
// ---------------------------------------------------------------------------

/**
 * Gegevens van één voorinschrijving aanpassen. Een ander e-mailadres is een ander contact: het kind verhuist mee
 * (bestaat het daar al, dan wordt het herkend). Inschrijvingen blijven zoals de ouder ze invulde.
 */
export async function wijzig(env: Env, g: Gebruiker, id: string, body: any, ip: string | null) {
  const db = env.DB;
  const r = await db.prepare(
    `select v.import_id, v.persoon_id, v.contact_id, v.email_hash, v.kind_naam_enc, i.geanonimiseerd_op, p.voornaam_enc, p.naam_enc, p.naam_sleutel
     from voorinschrijvingen v join voorinschrijvingen_importen i on i.import_id = v.import_id left join personen p on p.persoon_id = v.persoon_id where v.id = ?`,
  ).bind(id).first<any>();
  if (!r || r.geanonimiseerd_op) throw new DbFout('VOORINSCHRIJVING_NIET_GEVONDEN');

  const w = {
    voornaam: tekst(body?.voornaam, 100), naam: tekst(body?.familienaam, 100), email: tekst(body?.email, 254)?.toLowerCase() ?? null,
    telefoon: tekst(body?.telefoon, 40), schoolId: tekst(body?.schoolId, 36), schoolAndere: tekst(body?.schoolAndere, 200),
    klas: tekst(body?.klas, 60), schooljaar: tekst(body?.schooljaar, 60), opmerkingen: tekst(body?.opmerkingen, 2000),
  };
  const fouten: Record<string, string> = {};
  if (!w.voornaam && !w.naam) fouten.familienaam = 'Vul de naam van het kind in.';
  if (w.email ? !EMAIL.test(w.email) : r.contact_id) fouten.email = 'Vul een geldig e-mailadres in.';
  if (w.schoolId && !(isUuid(w.schoolId) && (await db.prepare(`select 1 as x from scholen where school_id = ?`).bind(w.schoolId).first()))) fouten.school = 'Kies een school uit de lijst.';
  if (Object.keys(fouten).length) throw new ValidatieFout(fouten);

  const sleutel = w.email ? await emailSleutel(env, w.email) : null;
  const anderAdres = sleutel !== r.email_hash || (!!w.email && !r.contact_id);
  if (w.email && anderAdres) await controleerEmailDomein(env, w.email);

  let contactId: string | null = r.contact_id;
  let persoonId: string | null = r.persoon_id;
  const stmts: D1PreparedStatement[] = [];
  if (w.email && (anderAdres || !persoonId)) {
    ({ contactId, persoonId } = await koppelAanContact(env, { email: w.email, telefoon: w.telefoon }, { voornaam: w.voornaam ?? '', naam: w.naam ?? '' }));
  } else if (contactId && persoonId) {
    await werkContactBij(env, contactId, { telefoon: w.telefoon });
    const nieuw = await naamSleutel(env, w.voornaam, w.naam);
    const zelfde = nieuw === r.naam_sleutel ? null : (await personenVan(env, [contactId])).get(contactId)?.find((p) => p.sleutel === nieuw && p.persoonId !== persoonId);
    if (zelfde) persoonId = zelfde.persoonId; // het kind bestond al onder de juiste naam
    else if (w.voornaam !== (await ontsleutel(env, r.voornaam_enc)) || w.naam !== (await ontsleutel(env, r.naam_enc))) {
      stmts.push(
        db.prepare(`update personen set voornaam_enc = ?, naam_enc = ?, naam_sleutel = ? where persoon_id = ?`)
          .bind(await versleutel(env, w.voornaam), await versleutel(env, w.naam), nieuw, persoonId),
      );
    }
  }

  const los = persoonId ? null : await versleutel(env, [w.voornaam, w.naam].filter(Boolean).join(' '));
  stmts.push(
    db.prepare(`update voorinschrijvingen set klas = ?, schooljaar = ?, school_id = ?, school_andere = ?, opmerkingen_enc = ?, kind_naam_enc = ? where id = ?`)
      .bind(w.klas, w.schooljaar, w.schoolId, w.schoolId ? null : w.schoolAndere, await versleutel(env, w.opmerkingen), los, id),
  );
  if (persoonId !== r.persoon_id || contactId !== r.contact_id) {
    // Alle rijen van dit kind in deze import verhuizen mee.
    stmts.push(
      db.prepare(`update voorinschrijvingen set contact_id = ?1, persoon_id = ?2, email_hash = ?3 where import_id = ?4 and (id = ?5 or persoon_id = ?6)`)
        .bind(contactId, persoonId, sleutel, r.import_id, id, r.persoon_id),
      // Uitnodigingen naar het oude adres of kind: geen herinneringen meer (opnieuw uitnodigen maakt een nieuwe link).
      db.prepare(`delete from uitnodigingen where bron = ? and persoon_id = ? and status <> 'gebruikt'`).bind(`voorinschrijvingen:${r.import_id}`, r.persoon_id),
    );
  }
  stmts.push(audit(env, g, 'voorinschrijvingen', id, 'GEGEVENS_GEWIJZIGD', undefined, ip));
  await db.batch(stmts);
  return { ok: true };
}
