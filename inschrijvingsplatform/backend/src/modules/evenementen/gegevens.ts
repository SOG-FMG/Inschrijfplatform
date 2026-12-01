import { blindeIndex, ontsleutel, versleutel } from '../../crypto/versleuteling';
import { controleerEmailDomein } from '../../kern/emaildomein';
import { audit } from '../../kern/audit';
import { bewaarContact, koppelAanContact, werkContactBij } from '../../kern/contacten';
import { DbFout, schrijf } from '../../kern/fouten';
import { controleerToegang, type Gebruiker } from '../../kern/toegang';
import type { Env } from '../../types';
import { valideerDeelnemerGegevens } from '../../validatie';
import { evenementVanDeelnemer, schrijfUit } from './beheer';
import { OPNIEUW_TE_STUREN, stuurMailOpnieuw, type OpnieuwSoort } from './bevestigingen';
import { referentie } from './capaciteit';
import { SJABLONEN } from './mails';

/**
 * Gegevens van één inschrijving aanpassen vanuit het dashboard (Overzicht, Aanwezigheid): de gegevens zelf,
 * verwijderen (anonimiseren) en de opt-out van het e-mailadres. Vraagt schrijfrechten op het evenement.
 * De keuzes (moment, lesjes) lopen via de bestaande LesjeKiezer (aanwezigheid.ts).
 */

const VELDEN = ['naam', 'voornaam', 'email', 'contactVoornaam', 'contactNaam', 'telefoon', 'schoolAndere', 'functie', 'opmerkingen'] as const;
const KOLOM: Record<(typeof VELDEN)[number], string> = {
  naam: 'naam_enc', voornaam: 'voornaam_enc', email: 'email_enc', contactVoornaam: 'contact_voornaam_enc', contactNaam: 'contact_naam_enc',
  telefoon: 'telefoon_enc', schoolAndere: 'school_andere_enc', functie: 'functie_enc', opmerkingen: 'opmerkingen_enc',
};

async function rij(env: Env, g: Gebruiker, deelnemerId: string) {
  const evenementId = await evenementVanDeelnemer(env, deelnemerId, false);
  await controleerToegang(env, g, evenementId, true);
  const r = await env.DB.prepare(
    `select d.*, e.deelnemer_type, c.geen_mails_op
     from deelnemers d join evenementen e on e.evenement_id = d.evenement_id left join contacten c on c.contact_id = d.contact_id
     where d.deelnemer_id = ?`,
  )
    .bind(deelnemerId)
    .first<Record<string, any>>();
  if (!r) throw new DbFout('GEEN_TOEGANG');
  return { evenementId, r };
}

/** Naam van een mail zoals bij Mailteksten (bv. "Bevestiging van een inschrijving"). */
const mailNaam = (type: string) => SJABLONEN.find((x) => x.sleutel === type)?.naam ?? type;

/** De laatste mail aan deze inschrijving (enkel type, tijdstip en resultaat: de inhoud bewaren we niet). */
async function laatsteMail(env: Env, deelnemerId: string, actief: boolean) {
  const m = await env.DB.prepare(
    `select type, status, created_at from mail_berichten where deelnemer_id = ? and type <> 'test' order by created_at desc limit 1`,
  )
    .bind(deelnemerId)
    .first<{ type: string; status: string; created_at: string }>();
  if (!m) return null;
  return {
    type: m.type,
    naam: mailNaam(m.type),
    op: m.created_at,
    status: m.status,
    /** Kan het dashboard deze mail opnieuw opbouwen? (een annulatie of herinnering niet) */
    opnieuw: actief && (OPNIEUW_TE_STUREN as readonly string[]).includes(m.type),
  };
}

/** Alle gegevens van één inschrijving, ontsleuteld. */
export async function leesGegevens(env: Env, g: Gebruiker, deelnemerId: string) {
  const { r } = await rij(env, g, deelnemerId);
  const uit: Record<string, string> = {};
  for (const v of VELDEN) uit[v] = (await ontsleutel(env, r[KOLOM[v]])) ?? '';
  return {
    id: deelnemerId,
    referentie: referentie(deelnemerId),
    ...uit,
    schoolId: r.school_id ?? '',
    gemeente: r.gemeente ?? '',
    leerjaar: r.leerjaar ?? '',
    status: r.status as 'actief' | 'geannuleerd',
    geanonimiseerd: !!r.geanonimiseerd_op,
    /** Opt-out van het e-mailadres (geldt voor alle evenementen). */
    geenMails: !!r.geen_mails_op,
    emailBevestigdOp: (r.email_bevestigd_op as string | null) ?? null,
    emailTeruggekomenOp: (r.email_teruggekomen_op as string | null) ?? null,
    volwassene: r.deelnemer_type === 'volwassene',
    laatsteMail: r.geanonimiseerd_op ? null : await laatsteMail(env, deelnemerId, r.status === 'actief'),
  };
}

/** Mail opnieuw sturen vanuit Gegevens aanpassen: de laatste mail, of de bevestiging van de inschrijving. */
export async function mailOpnieuw(env: Env, g: Gebruiker, deelnemerId: string, keuze: 'laatste' | 'bevestiging', ip: string | null) {
  const { evenementId, r } = await rij(env, g, deelnemerId);
  let soort: OpnieuwSoort = 'bevestiging';
  if (keuze === 'laatste') {
    const l = await laatsteMail(env, deelnemerId, r.status === 'actief');
    if (!l?.opnieuw) throw new DbFout('MAIL_NIET_OPNIEUW');
    soort = l.type as OpnieuwSoort;
  }
  const uitslag = await stuurMailOpnieuw(env, evenementId, deelnemerId, soort);
  await audit(env, g, 'deelnemers', deelnemerId, 'MAIL_OPNIEUW', { soort, ok: uitslag.ok }, ip).run();
  return { ...uitslag, naam: mailNaam(soort) };
}

/** Gegevens bewaren. Een ander e-mailadres koppelt de inschrijving aan het contact van dat adres. */
export async function wijzigGegevens(env: Env, g: Gebruiker, deelnemerId: string, body: any, ip: string | null) {
  const { evenementId, r } = await rij(env, g, deelnemerId);
  if (r.geanonimiseerd_op) throw new DbFout('REGISTRATIE_NIET_GEVONDEN');
  const d = valideerDeelnemerGegevens(body);
  await controleerEmailDomein(env, d.email);
  const db = env.DB;

  // Wat is er veranderd? (enkel de namen van de velden gaan naar het auditlog, nooit de waarden)
  const oud: Record<string, string> = {};
  for (const v of VELDEN) oud[v] = (await ontsleutel(env, r[KOLOM[v]])) ?? '';
  const gewijzigd = [
    ...VELDEN.filter((v) => (oud[v] || '') !== ((d as any)[v] ?? '')),
    ...(['schoolId', 'gemeente', 'leerjaar'] as const).filter((v) => (r[{ schoolId: 'school_id', gemeente: 'gemeente', leerjaar: 'leerjaar' }[v]] ?? '') !== (d[v] ?? '')),
  ];
  if (!gewijzigd.length) return { ok: true, gewijzigd };

  // Dubbel met een andere actieve inschrijving (zelfde e-mailadres en naam)? Dan weigeren, zoals op het formulier.
  const dubbelHash = await blindeIndex(env, 'dubbel', evenementId, d.email, d.naam.toLowerCase(), d.voornaam.toLowerCase());
  if (r.status === 'actief') {
    const ander = await db.prepare(`select 1 as x from deelnemers where dubbel_hash = ? and deelnemer_id <> ? and status = 'actief'`).bind(dubbelHash, deelnemerId).first();
    if (ander) throw new DbFout('DUBBELE_INSCHRIJVING');
  }

  // Contact (kern): bij een ander adres het contact van dat adres, anders naam en telefoon bijwerken.
  const volwassene = r.deelnemer_type === 'volwassene';
  const contact = {
    email: d.email,
    voornaam: d.contactVoornaam ?? (volwassene ? d.voornaam : null),
    naam: d.contactNaam ?? (volwassene ? d.naam : null),
    telefoon: d.telefoon ?? null,
  };
  let koppeling: { contactId: string; persoonId: string } | null = null;
  if (gewijzigd.includes('email') || !r.contact_id) koppeling = await koppelAanContact(env, contact, { voornaam: d.voornaam, naam: d.naam });
  else await werkContactBij(env, r.contact_id, contact);

  const v = (x?: string) => versleutel(env, x);
  await schrijf(db, [
    db
      .prepare(
        `update deelnemers set naam_enc = ?, voornaam_enc = ?, email_enc = ?, contact_voornaam_enc = ?, contact_naam_enc = ?, telefoon_enc = ?,
           school_andere_enc = ?, functie_enc = ?, opmerkingen_enc = ?, email_hash = ?, dubbel_hash = ?, school_id = ?, gemeente = ?, leerjaar = ?,
           contact_id = coalesce(?, contact_id), persoon_id = coalesce(?, persoon_id), gewijzigd_door = 'school'
         where deelnemer_id = ?`,
      )
      .bind(
        await v(d.naam), await v(d.voornaam), await v(d.email), await v(d.contactVoornaam), await v(d.contactNaam), await v(d.telefoon),
        await v(d.schoolAndere), await v(d.functie), await v(d.opmerkingen), await blindeIndex(env, 'email', d.email), dubbelHash,
        d.schoolId ?? null, d.gemeente ?? null, d.leerjaar ?? null, koppeling?.contactId ?? null, koppeling?.persoonId ?? null, deelnemerId,
      ),
    // Een ander adres: nog niet bevestigd, en een vorige melding "teruggekomen" geldt niet meer.
    ...(gewijzigd.includes('email')
      ? [db.prepare(`update deelnemers set email_bevestigd_op = null, email_teruggekomen_op = null where deelnemer_id = ?`).bind(deelnemerId)]
      : []),
    audit(env, g, 'deelnemers', deelnemerId, 'GEGEVENS_GEWIJZIGD', { velden: gewijzigd }, ip),
  ]);
  return { ok: true, gewijzigd };
}

/**
 * Gegevens verwijderen = anonimiseren, zoals na de bewaartermijn: de inschrijving wordt geannuleerd (de plaats
 * komt vrij, de wachtlijst schuift door) en alle persoonsgegevens worden gewist. School, gemeente, leerjaar en
 * doelgroep blijven voor de cijfers. Niet terug te draaien.
 */
export async function verwijderGegevens(env: Env, g: Gebruiker, deelnemerId: string, ip: string | null) {
  const { r } = await rij(env, g, deelnemerId);
  if (r.geanonimiseerd_op) return { ok: true };
  if (r.status === 'actief') await schrijfUit(env, g, deelnemerId, ip);
  const db = env.DB;
  await schrijf(db, [
    db.prepare(`delete from mail_berichten where deelnemer_id = ?`).bind(deelnemerId),
    db.prepare(`delete from uitnodigingen where deelnemer_id = ?`).bind(deelnemerId),
    db
      .prepare(
        `update deelnemers set
           naam_enc = null, voornaam_enc = null, email_enc = null, contact_voornaam_enc = null, contact_naam_enc = null,
           telefoon_enc = null, school_andere_enc = null, functie_enc = null, opmerkingen_enc = null,
           email_hash = null, dubbel_hash = null, beheer_token_hash = null, checkin_token = null, contact_id = null, persoon_id = null,
           geanonimiseerd_op = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         where deelnemer_id = ?`,
      )
      .bind(deelnemerId),
    audit(env, g, 'deelnemers', deelnemerId, 'GEGEVENS_VERWIJDERD', undefined, ip),
  ]);
  return { ok: true };
}

/** Opt-out aan of uit voor het e-mailadres van deze inschrijving (geldt voor alle evenementen). */
export async function zetGeenMails(env: Env, g: Gebruiker, deelnemerId: string, aan: boolean, ip: string | null) {
  const { r } = await rij(env, g, deelnemerId);
  let contactId: string | null = r.contact_id;
  if (!contactId) {
    const email = await ontsleutel(env, r.email_enc);
    if (!email) throw new DbFout('REGISTRATIE_NIET_GEVONDEN');
    contactId = await bewaarContact(env, { email });
    await env.DB.prepare(`update deelnemers set contact_id = ? where deelnemer_id = ?`).bind(contactId, deelnemerId).run();
  }
  await env.DB.batch([
    env.DB.prepare(`update contacten set geen_mails_op = ${aan ? `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` : 'null'} where contact_id = ?`).bind(contactId),
    audit(env, g, 'contacten', contactId, aan ? 'GEEN_MAILS' : 'WEER_MAILS', { deelnemerId }, ip),
  ]);
  return { ok: true, geenMails: aan };
}
