import { blindeIndex, ontsleutel, sha256, versleutel } from '../../crypto/versleuteling';
import { bereikPerDoelgroep, magDoelgroep } from './doelgroepmomenten';
import { koppelAanContact, werkContactBij } from '../../kern/contacten';
import { geldigeUitnodiging, markeerGebruiktStmt } from './uitnodigingen';
import type { Env, ExtraPersoonInvoer, ExtraResultaat, Keuze, Moment, RegistratieInvoer, RegistratieResultaat } from '../../types';
import { plaatshouders, promoveerWachtlijst, referentie, STATUS_SESSIE, statusDagdeel, statusSessie, vandaag } from './capaciteit';
import { binnen, publiekEvenement } from './evenement';
import { DbFout, schrijf } from '../../kern/fouten';
import { door } from './beheer';
import { nieuwToken } from '../../kern/http';

/**
 * Atomische registratie: deelnemer + dagde(e)l(en) + sessies in één D1-batch.
 * Eerst alles valideren (lezen), daarna één schrijfbatch waarin ook de capaciteit
 * gecontroleerd wordt. Faalt één keuze, dan wordt niets bewaard.
 * De invoer is al gevalideerd en genormaliseerd door validatie.ts.
 * `tokenHash`: hash van de beheertoken (link in de mail); `checkinToken`: aparte token voor de QR-code (kern/checkin.ts).
 */

/**
 * Dit kind staat al ingeschreven met dit e-mailadres. Draagt mee wie dat is, zodat de route de bevestiging
 * opnieuw kan sturen, en of het om de omgewisselde voor- en achternaam ging.
 *
 * Erft van DbFout, zodat een route die dit niet apart opvangt nog altijd de gewone 409 teruggeeft.
 */
export class DubbeleInschrijving extends DbFout {
  constructor(
    public deelnemerId: string,
    public omgewisseld: boolean,
  ) {
    super('DUBBELE_INSCHRIJVING');
  }
}
export async function registreer(env: Env, slug: string, invoer: RegistratieInvoer, tokenHash: string, checkinToken: string): Promise<RegistratieResultaat> {
  const db = env.DB;
  const { deelnemer: d } = invoer;

  const e = await db
    .prepare(
      `select evenement_id, titel, contact_email, inschrijving_vanaf, inschrijving_tot, max_dagdelen, deelnemer_type, doelgroepen_na_elkaar, doelgroepen_dubbel, moment_samen
       from evenementen where slug = ? and status = 'gepubliceerd'`,
    )
    .bind(slug)
    .first<{ evenement_id: string; titel: string; contact_email: string | null; inschrijving_vanaf: string | null; inschrijving_tot: string | null; max_dagdelen: number; deelnemer_type: string; doelgroepen_na_elkaar: number; doelgroepen_dubbel: number; moment_samen: number }>();
  if (!e) throw new DbFout('EVENEMENT_NIET_GEVONDEN');
  const nu = Date.now();
  if (!binnen(nu, e.inschrijving_vanaf, e.inschrijving_tot)) throw new DbFout('INSCHRIJVING_GESLOTEN');

  // Een deel is wat één doelgroep kiest. Gewoon: één deel (de gekozen doelgroep). Na elkaar: één deel per doelgroep van
  // het evenement, in de volgorde van het formulier. Valt het aantal doelgroepen onder twee, dan geldt de gewone stroom,
  // net als op het formulier (publiekEvenement).
  // Bij een deel hoort ook het aantal extra personen ('aantal') of de extra personen zelf ('extra'), afhankelijk van hoe
  // de doelgroep is ingesteld. Een extra persoon is een eigen deelnemer met een eigen moment en lesjes.
  type Deel = { doelgroepId: string; dagdelen: string[]; sessies: string[]; aantal?: number; extra?: ExtraPersoonInvoer[] };
  const groepAantal = (await db.prepare(`select count(*) as n from doelgroepen where evenement_id = ?`).bind(e.evenement_id).first<{ n: number }>())?.n ?? 0;
  const naElkaar = e.doelgroepen_na_elkaar === 1 && groepAantal >= 2;
  const delen: Deel[] = naElkaar
    ? (invoer.reeks ?? [])
    : [{ doelgroepId: d.doelgroepId ?? '', dagdelen: invoer.dagdelen, sessies: invoer.sessies, aantal: invoer.aantal, extra: invoer.extra }];
  if (naElkaar && (delen.length !== groepAantal || new Set(delen.map((x) => x.doelgroepId)).size !== groepAantal)) throw new DbFout('ONGELDIGE_DOELGROEP');
  // Eén moment voor alle doelgroepen: elke doelgroep moet precies dezelfde momenten hebben (het formulier vraagt ze één keer).
  // Het moment staat dan bewust bij elke doelgroep, dus de controle op "zelfde moment bij twee doelgroepen" geldt hier niet.
  const samen = naElkaar && e.moment_samen === 1;
  const momentSleutel = (x: { dagdelen: string[] }) => [...x.dagdelen].sort().join(',');
  if (samen && new Set(delen.map(momentSleutel)).size !== 1) throw new DbFout('ONGELDIG_DAGDEEL');
  const extras = delen.flatMap((deel) => (deel.extra ?? []).map((p) => ({ ...p, doelgroepId: deel.doelgroepId })));
  for (const deel of [...delen, ...extras]) {
    if (new Set(deel.dagdelen).size !== deel.dagdelen.length || deel.dagdelen.length === 0 || deel.dagdelen.length > e.max_dagdelen) throw new DbFout('ONGELDIG_AANTAL_DAGDELEN');
    if (new Set(deel.sessies).size !== deel.sessies.length) throw new DbFout('ONGELDIGE_SESSIEKEUZE');
  }
  // Optelsom voor het opzoeken en invoegen; elke keuze wordt hieronder nog per persoon gecontroleerd.
  const hoofdDagdelen = [...new Set(delen.flatMap((x) => x.dagdelen))];
  const hoofdSessies = [...new Set(delen.flatMap((x) => x.sessies))];
  const dagdelen = [...new Set([...hoofdDagdelen, ...extras.flatMap((x) => x.dagdelen)])];
  const sessies = [...new Set([...hoofdSessies, ...extras.flatMap((x) => x.sessies)])];
  // Hetzelfde moment of lesje bij twee doelgroepen mag enkel als het evenement dat toelaat (doelgroepen_dubbel).
  const dubbel = e.doelgroepen_dubbel === 1;
  if (!dubbel && !samen && delen.flatMap((x) => x.dagdelen).length !== hoofdDagdelen.length) throw new DbFout('ZELFDE_MOMENT_DUBBEL');
  if (!dubbel && delen.flatMap((x) => x.sessies).length !== hoofdSessies.length) throw new DbFout('ONGELDIGE_SESSIEKEUZE');

  const eid = e.evenement_id;
  const [groepenR, dagdelenR, sessiesR, verplichtR, schoolR] = await db.batch<any>([
    db.prepare(`select doelgroep_id, sessiekeuze, personen_modus, personen_max from doelgroepen where evenement_id = ?`).bind(eid),
    db
      .prepare(
        `select dd.dagdeel_id, dd.naam, dd.start_uur, dd.eind_uur, d.naam as dag, d.sessiekeuze_tot
         from dagdelen dd join evenement_dagen d on d.dag_id = dd.dag_id
         where d.evenement_id = ? and dd.status = 'actief' and d.status = 'actief'
           and dd.dagdeel_id in (${plaatshouders(dagdelen.length)})
         order by d.datum, dd.start_uur`,
      )
      .bind(eid, ...dagdelen),
    db
      .prepare(
        `select s.sessie_id, s.tijdsblok_id, s.code, s.titel, s.doelgroep_id, s.uniek_per_deelnemer,
                s.status, s.zichtbaar, t.zichtbaar as blok_zichtbaar, t.naam as tijdsblok, t.start_uur, t.type, t.dagdeel_id, l.naam as locatie
         from sessies s join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id
         left join locaties l on l.locatie_id = s.locatie_id
         where s.sessie_id in (${plaatshouders(sessies.length)})
         order by t.start_uur`,
      )
      .bind(...sessies),
    db
      .prepare(
        `select tijdsblok_id, dagdeel_id from tijdsblokken
         where type = 'keuze' and verplicht = 1 and zichtbaar = 1 and dagdeel_id in (${plaatshouders(dagdelen.length)})`,
      )
      .bind(...dagdelen),
    db.prepare(`select count(*) as n from scholen where school_id = ?`).bind(d.schoolId ?? ''),
  ]);

  type Groep = { doelgroep_id: string; sessiekeuze: number; personen_modus: string; personen_max: number };
  const groepen = groepenR.results as Groep[];
  if (d.schoolId && schoolR.results[0].n === 0) throw new DbFout('ONGELDIGE_GEGEVENS');

  // Dagdelen. Een doelgroep kan eigen momenten hebben (doelgroepmomenten.ts): wat niet voor haar bedoeld is,
  // staat ook niet in het formulier, dus hier weigeren we het ook als iemand het rechtstreeks probeert.
  const bereik = await bereikPerDoelgroep(env, eid);
  const gekozenDagdelen = dagdelenR.results as { dagdeel_id: string; naam: string; start_uur: string; eind_uur: string; dag: string; sessiekeuze_tot: string | null }[];
  if (gekozenDagdelen.length !== dagdelen.length) throw new DbFout('ONGELDIG_DAGDEEL');
  const keuzeOpen = new Map(gekozenDagdelen.map((dd) => [dd.dagdeel_id, dd.sessiekeuze_tot == null || nu <= Date.parse(dd.sessiekeuze_tot)]));
  const gekozen = sessiesR.results as any[];

  // Het moment en de lesjes van één persoon bij één doelgroep: moment, sessies en verplichte blokken.
  const controleerKeuze = (groep: Groep | undefined, p: { dagdelen: string[]; sessies: string[] }) => {
    if (groep && !groep.sessiekeuze && p.sessies.length) throw new DbFout('GEEN_SESSIEKEUZE_VOOR_DOELGROEP');
    if (p.dagdelen.some((id) => !magDoelgroep(bereik, groep?.doelgroep_id, 'dagdelen', id))) throw new DbFout('ONGELDIG_DAGDEEL');

    // Sessies: geldig, binnen de gekozen dagdelen, juiste doelgroep, keuze nog open
    const eigen = gekozen.filter((s) => p.sessies.includes(s.sessie_id));
    const geldig = eigen.filter(
      (s) =>
        s.type === 'keuze' &&
        s.status === 'open' &&
        s.zichtbaar === 1 &&
        s.blok_zichtbaar === 1 &&
        p.dagdelen.includes(s.dagdeel_id) &&
        keuzeOpen.get(s.dagdeel_id) === true &&
        magDoelgroep(bereik, groep?.doelgroep_id, 'tijdsblokken', s.tijdsblok_id) &&
        (s.doelgroep_id == null || s.doelgroep_id === groep?.doelgroep_id),
    );
    if (geldig.length !== p.sessies.length) throw new DbFout('ONGELDIGE_SESSIEKEUZE');
    if (new Set(eigen.map((s) => s.tijdsblok_id)).size !== eigen.length) throw new DbFout('MEERDERE_SESSIES_IN_TIJDSBLOK');
    const eigenCodes = eigen.filter((s) => s.uniek_per_deelnemer === 1 && s.code != null).map((s) => s.code);
    if (new Set(eigenCodes).size !== eigenCodes.length) throw new DbFout('ZELFDE_ONDERDEEL_DUBBEL');
    if (!groep || groep.sessiekeuze) {
      const ontbreekt = (verplichtR.results as { tijdsblok_id: string; dagdeel_id: string }[]).some(
        (t) =>
          p.dagdelen.includes(t.dagdeel_id) &&
          keuzeOpen.get(t.dagdeel_id) &&
          // Een verplicht tijdsblok dat deze doelgroep niet te zien krijgt, kan ze ook niet kiezen.
          magDoelgroep(bereik, groep?.doelgroep_id, 'tijdsblokken', t.tijdsblok_id) &&
          !eigen.some((s) => s.tijdsblok_id === t.tijdsblok_id),
      );
      if (ontbreekt) throw new DbFout('VERPLICHT_TIJDSBLOK_ONTBREEKT');
    }
  };

  for (const deel of delen) {
    const groep = groepen.find((g) => g.doelgroep_id === deel.doelgroepId);
    if (groepen.length && !groep) throw new DbFout('ONGELDIGE_DOELGROEP');
    // Extra personen: enkel zoals de doelgroep dat toelaat.
    const aantal = deel.aantal ?? 0;
    if (aantal > 0 && (groep?.personen_modus !== 'aantal' || aantal > groep.personen_max)) throw new DbFout('ONGELDIG_AANTAL_PERSONEN');
    const aantalExtra = deel.extra?.length ?? 0;
    if (aantalExtra > 0 && (groep?.personen_modus !== 'extra' || aantalExtra > groep.personen_max)) throw new DbFout('ONGELDIG_AANTAL_PERSONEN');
    controleerKeuze(groep, deel);
    for (const p of deel.extra ?? []) controleerKeuze(groep, p);
  }
  // Over alle delen van de hoofdpersoon heen: één lesje per tijdsblok, en een lesje met een code maar één keer (tenzij dubbel mag).
  if (!dubbel) {
    const hoofd = gekozen.filter((s) => hoofdSessies.includes(s.sessie_id));
    if (new Set(hoofd.map((s) => s.tijdsblok_id)).size !== hoofd.length) throw new DbFout('MEERDERE_SESSIES_IN_TIJDSBLOK');
    const codes = hoofd.filter((s) => s.uniek_per_deelnemer === 1 && s.code != null).map((s) => s.code);
    if (new Set(codes).size !== codes.length) throw new DbFout('ZELFDE_ONDERDEEL_DUBBEL');
  }

  // Contact en persoon (kern): via de uitnodiging, of herkend aan e-mailadres en naam.
  const uitnodiging = invoer.uitnodiging ? await geldigeUitnodiging(env, invoer.uitnodiging, eid) : null;
  const volwassene = e.deelnemer_type === 'volwassene';
  const contactGegevens = {
    email: d.email,
    voornaam: d.contactVoornaam ?? (volwassene ? d.voornaam : null),
    naam: d.contactNaam ?? (volwassene ? d.naam : null),
    telefoon: d.telefoon ?? null,
  };
  const koppeling = uitnodiging?.persoonId
    ? { contactId: uitnodiging.contactId, persoonId: uitnodiging.persoonId }
    : await koppelAanContact(env, contactGegevens, { voornaam: d.voornaam, naam: d.naam }, uitnodiging?.contactId);
  if (uitnodiging?.persoonId) await werkContactBij(env, uitnodiging.contactId, contactGegevens);

  // Persoonsgegevens versleutelen; blinde indexen voor dubbels en inzageverzoeken
  const deelnemerId = crypto.randomUUID();
  const v = (x?: string) => versleutel(env, x);
  const enc = await Promise.all([
    v(d.naam), v(d.voornaam), v(d.email), v(d.contactVoornaam), v(d.contactNaam),
    v(d.telefoon), v(d.schoolAndere), v(d.functie), v(d.opmerkingen),
    blindeIndex(env, 'email', d.email),
    blindeIndex(env, 'dubbel', eid, d.email, d.naam.toLowerCase(), d.voornaam.toLowerCase()),
  ]);

  // Al ingeschreven? Zelf opzoeken in plaats van op de unieke index te wachten, zodat we weten wie het is (om
  // de bevestiging opnieuw te sturen) en of enkel voor- en achternaam omgewisseld zijn. Niet op status filteren:
  // staat er een rij met deze hash, dan zou het invoegen toch falen. De index blijft het vangnet bij een race.
  const dubbelHash = enc[enc.length - 1] as string;
  const omgewisseldHash = await blindeIndex(env, 'dubbel', eid, d.email, d.voornaam.toLowerCase(), d.naam.toLowerCase());
  const alIngeschreven = await db
    .prepare(`select deelnemer_id, dubbel_hash from deelnemers where evenement_id = ? and dubbel_hash in (?, ?) limit 1`)
    .bind(eid, dubbelHash, omgewisseldHash)
    .first<{ deelnemer_id: string; dubbel_hash: string }>();
  if (alIngeschreven) {
    throw new DubbeleInschrijving(alIngeschreven.deelnemer_id, alIngeschreven.dubbel_hash !== dubbelHash);
  }

  // Extra personen: eigen deelnemer met eigen gegevens (de rest neemt die over van de hoofdpersoon), tokens en dubbelcontrole.
  const extraDeelnemers = await Promise.all(
    extras.map(async (p) => {
      const hash = await blindeIndex(env, 'dubbel', eid, d.email, p.naam.toLowerCase(), p.voornaam.toLowerCase());
      const kopp = await koppelAanContact(env, contactGegevens, { voornaam: p.voornaam, naam: p.naam }, koppeling.contactId);
      const token = nieuwToken();
      return {
        ...p,
        id: crypto.randomUUID(),
        hash,
        koppeling: kopp,
        token,
        tokenHash: await sha256(token),
        checkinToken: nieuwToken(),
        enc: [await v(p.naam), await v(p.voornaam), ...enc.slice(2, 10), hash],
      };
    }),
  );
  const nieuweHashes = [dubbelHash, ...extraDeelnemers.map((x) => x.hash)];
  if (new Set(nieuweHashes).size !== nieuweHashes.length) throw new DbFout('EXTRA_PERSOON_DUBBEL');
  if (extraDeelnemers.length) {
    const bestaat = await db
      .prepare(`select 1 as x from deelnemers where evenement_id = ? and dubbel_hash in (${plaatshouders(extraDeelnemers.length)}) limit 1`)
      .bind(eid, ...extraDeelnemers.map((x) => x.hash))
      .first();
    if (bestaat) throw new DbFout('EXTRA_PERSOON_DUBBEL');
  }

  // Elke inschrijving krijgt de doelgroep van haar deel mee, en het aantal extra personen dat daarbij hoort.
  type Rij = { doelgroepId: string | null; aantal: number };
  const dagdeelRijen = delen.flatMap((deel) => deel.dagdelen.map((dagdeelId) => ({ dagdeelId, doelgroepId: deel.doelgroepId || null, aantal: deel.aantal ?? 0 })));
  const sessieRijen = delen.flatMap((deel) =>
    deel.sessies.map((sid) => ({ s: gekozen.find((x) => x.sessie_id === sid)!, doelgroepId: deel.doelgroepId || null, aantal: deel.aantal ?? 0 })),
  );

  /** Het insert-statement voor een deelnemer, met de rijen voor zijn momenten en lesjes erachter. */
  const persoonStmts = (
    id: string, doelgroepId: string | null, gegevens: unknown[], leerjaar: string | null, tokenHash: string, checkin: string,
    kopp: { contactId: string; persoonId: string },
    dagRijen: (Rij & { dagdeelId: string })[], sesRijen: (Rij & { s: any })[],
  ) => [
    db
      .prepare(
        `insert into deelnemers (deelnemer_id, evenement_id, doelgroep_id, naam_enc, voornaam_enc, email_enc,
           contact_voornaam_enc, contact_naam_enc, telefoon_enc, school_andere_enc, functie_enc, opmerkingen_enc,
           email_hash, dubbel_hash, school_id, gemeente, leerjaar, privacy_akkoord_op, beheer_token_hash, contact_id, persoon_id, checkin_token, checkin_gemaild_op)
         values (${plaatshouders(23)})`,
      )
      .bind(id, eid, doelgroepId, ...gegevens, d.schoolId ?? null, d.gemeente ?? null, leerjaar,
        new Date(nu).toISOString(), tokenHash, kopp.contactId, kopp.persoonId, checkin, new Date(nu).toISOString()),
    ...dagRijen.map((r) =>
      db
        .prepare(
          `insert into inschrijvingen (inschrijving_id, deelnemer_id, evenement_id, dag_id, dagdeel_id, status, doelgroep_id, aantal_extra)
           select ?1, ?2, ?3, dd.dag_id, dd.dagdeel_id, ${statusDagdeel('(1 + ?6)')}, ?5, ?6
           from dagdelen dd where dd.dagdeel_id = ?4`,
        )
        .bind(crypto.randomUUID(), id, eid, r.dagdeelId, r.doelgroepId, r.aantal),
    ),
    ...sesRijen.map((r) =>
      db
        .prepare(
          `insert into inschrijvingen (inschrijving_id, deelnemer_id, evenement_id, dag_id, dagdeel_id, tijdsblok_id, sessie_id, status, doelgroep_id, aantal_extra)
           select ?1, ?2, ?3, dd.dag_id, dd.dagdeel_id, s.tijdsblok_id, s.sessie_id, ${statusSessie('(1 + ?6)')}, ?5, ?6
           from sessies s join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id join dagdelen dd on dd.dagdeel_id = t.dagdeel_id
           where s.sessie_id = ?4
           returning status`,
        )
        .bind(crypto.randomUUID(), id, eid, r.s.sessie_id, r.doelgroepId, r.aantal),
    ),
  ];

  const hoofdStmts = persoonStmts(deelnemerId, delen[0]?.doelgroepId || null, enc, d.leerjaar ?? null, tokenHash, checkinToken, koppeling, dagdeelRijen, sessieRijen);
  const extraBlokken = extraDeelnemers.map((x) => {
    const dagRijen = x.dagdelen.map((dagdeelId) => ({ dagdeelId, doelgroepId: x.doelgroepId || null, aantal: 0 }));
    const sesRijen = x.sessies.map((sid) => ({ s: gekozen.find((g) => g.sessie_id === sid)!, doelgroepId: x.doelgroepId || null, aantal: 0 }));
    return { x, dagRijen, sesRijen, stmts: persoonStmts(x.id, x.doelgroepId || null, x.enc, x.leerjaar ?? d.leerjaar ?? null, x.tokenHash, x.checkinToken, x.koppeling, dagRijen, sesRijen) };
  });

  const stmts = [
    ...hoofdStmts,
    // Als laatste van de hoofdpersoon, zodat de resultaten van de sessies (hierboven) op hun plaats blijven.
    ...(uitnodiging ? [markeerGebruiktStmt(env, uitnodiging.uitnodigingId, deelnemerId)] : []),
    // De triggers tellen elke ingevoegde rij als wijziging; een nieuwe inschrijving begint bij versie 1.
    db.prepare(`update deelnemers set checkin_versie = 1, gewijzigd_op = null where deelnemer_id = ?`).bind(deelnemerId),
  ];
  // De extra personen komen erna; hun statementblokken beginnen op een vaste plaats, voor de statussen hieronder.
  const begin: number[] = [];
  for (const blok of extraBlokken) {
    begin.push(stmts.length);
    stmts.push(...blok.stmts, db.prepare(`update deelnemers set checkin_versie = 1, gewijzigd_op = null where deelnemer_id = ?`).bind(blok.x.id));
  }

  let resultaten: D1Result[];
  try {
    resultaten = await schrijf(db, stmts);
  } catch (fout) {
    if (fout instanceof DbFout) await welkeIsVolzet(env, fout, dagdelen, sessies);
    throw fout;
  }

  const statussenVan = (start: number, dagN: number, sesN: number) =>
    resultaten.slice(start + 1 + dagN, start + 1 + dagN + sesN).map((r) => (r.results[0] as { status: string }).status);
  const momentenVan = (ids: string[]): Moment[] =>
    gekozenDagdelen.filter((dd) => ids.includes(dd.dagdeel_id)).map((dd) => ({
      dagdeelId: dd.dagdeel_id, dag: dd.dag, dagdeel: dd.naam, startUur: dd.start_uur, eindUur: dd.eind_uur,
    }));
  const keuzesVan = (rijen: { s: any }[], statussen: string[]): Keuze[] =>
    rijen.map(({ s }, i) => ({ sessieId: s.sessie_id, titel: s.titel, tijdsblok: s.tijdsblok, startUur: s.start_uur, locatie: s.locatie, status: statussen[i] }));

  const momenten = momentenVan(hoofdDagdelen);
  const keuzes = keuzesVan(sessieRijen, statussenVan(0, dagdeelRijen.length, sessieRijen.length));
  const extraResultaat: ExtraResultaat[] = extraBlokken.map((blok, i) => ({
    deelnemerId: blok.x.id,
    voornaam: blok.x.voornaam,
    naam: blok.x.naam,
    referentie: referentie(blok.x.id),
    evenement: e.titel,
    contactEmail: e.contact_email,
    token: blok.x.token,
    checkinToken: blok.x.checkinToken,
    momenten: momentenVan(blok.x.dagdelen),
    keuzes: keuzesVan(blok.sesRijen, statussenVan(begin[i], blok.dagRijen.length, blok.sesRijen.length)),
  }));
  return { deelnemerId, referentie: referentie(deelnemerId), evenement: e.titel, contactEmail: e.contact_email, momenten, keuzes, ...(extraResultaat.length ? { extra: extraResultaat } : {}) };
}

/** Vult bij een volzet-fout aan wélk dagdeel/welke sessie volzet is (id + titel voor de melding). */
async function welkeIsVolzet(env: Env, fout: DbFout, dagdelen: string[], sessies: string[]) {
  if (fout.code === 'SESSIE_VOLZET' && sessies.length) {
    const s = await env.DB.prepare(
      `select s.sessie_id, s.titel from sessies s
       where s.sessie_id in (${plaatshouders(sessies.length)}) and s.capaciteit is not null and s.wachtlijst_toegelaten = 0
         and (select coalesce(sum(1 + b.aantal_extra), 0) from inschrijvingen b where b.sessie_id = s.sessie_id and b.status = 'bevestigd') >= s.capaciteit
       limit 1`,
    )
      .bind(...sessies)
      .first<{ sessie_id: string; titel: string }>();
    if (s) [fout.detail, fout.hint] = [s.sessie_id, s.titel];
  } else if (fout.code === 'DAGDEEL_VOLZET') {
    const dd = await env.DB.prepare(
      `select dd.dagdeel_id from dagdelen dd
       where dd.dagdeel_id in (${plaatshouders(dagdelen.length)}) and dd.capaciteit is not null
         and (select coalesce(sum(1 + b.aantal_extra), 0) from inschrijvingen b
              where b.dagdeel_id = dd.dagdeel_id and b.sessie_id is null and b.status = 'bevestigd') >= dd.capaciteit
       limit 1`,
    )
      .bind(...dagdelen)
      .first<{ dagdeel_id: string }>();
    if (dd) fout.detail = dd.dagdeel_id;
  }
}

// ---------------------------------------------------------------------------
// Zelfbeheer via de link in de bevestigingsmail
// ---------------------------------------------------------------------------

/** Heeft deze deelnemer een moment op een dag die al voorbij is? Dan kan annuleren niet meer. */
function heeftVoorbijeDag(db: D1Database, deelnemerId: string) {
  return db
    .prepare(
      `select count(*) as n from inschrijvingen i join evenement_dagen d on d.dag_id = i.dag_id
       where i.deelnemer_id = ? and d.datum < ?`,
    )
    .bind(deelnemerId, vandaag());
}

export async function registratieViaToken(env: Env, tokenHash: string) {
  const db = env.DB;
  const dn = await db
    .prepare(
      `select dn.deelnemer_id, dn.status, dn.naam_enc, dn.voornaam_enc, dn.doelgroep_id, e.titel, e.slug, e.contact_email,
              e.status as evenement_status, e.inschrijving_vanaf, e.inschrijving_tot, e.doelgroepen_na_elkaar, coalesce(gr.sessiekeuze, 1) as sessiekeuze
       from deelnemers dn join evenementen e on e.evenement_id = dn.evenement_id
       left join doelgroepen gr on gr.doelgroep_id = dn.doelgroep_id
       where dn.beheer_token_hash = ? and dn.geanonimiseerd_op is null`,
    )
    .bind(tokenHash)
    .first<{
      deelnemer_id: string; status: 'actief' | 'geannuleerd'; naam_enc: string; voornaam_enc: string; doelgroep_id: string | null;
      titel: string; slug: string; contact_email: string | null;
      evenement_status: string; inschrijving_vanaf: string | null; inschrijving_tot: string | null; doelgroepen_na_elkaar: number; sessiekeuze: number;
    }>();
  if (!dn) return null;

  const [momenten, keuzes, voorbij] = await db.batch<any>([
    db
      .prepare(
        `select dd.dagdeel_id as dagdeelId, i.dag_id as dagId, d.naam as dag, dd.naam as dagdeel, dd.start_uur as startUur, dd.eind_uur as eindUur, i.status, i.doelgroep_id as doelgroepId
         from inschrijvingen i join dagdelen dd on dd.dagdeel_id = i.dagdeel_id join evenement_dagen d on d.dag_id = i.dag_id
         where i.deelnemer_id = ? and i.sessie_id is null
         order by d.datum, dd.start_uur`,
      )
      .bind(dn.deelnemer_id),
    db
      .prepare(
        `select s.sessie_id as sessieId, i.tijdsblok_id as tijdsblokId, s.titel, t.naam as tijdsblok, t.start_uur as startUur,
                l.naam as locatie, i.status, i.doelgroep_id as doelgroepId
         from inschrijvingen i join sessies s on s.sessie_id = i.sessie_id join tijdsblokken t on t.tijdsblok_id = i.tijdsblok_id
         left join locaties l on l.locatie_id = s.locatie_id
         where i.deelnemer_id = ?
         order by t.start_uur`,
      )
      .bind(dn.deelnemer_id),
    heeftVoorbijeDag(db, dn.deelnemer_id),
  ]);

  const actief = dn.status === 'actief' && voorbij.results[0].n === 0;
  const alleKeuzes = keuzes.results as (Keuze & { tijdsblokId: string })[];
  // Een gewijzigde keuze laat een geannuleerde rij achter: toon enkel de huidige (tenzij alles geannuleerd is).
  const zichtbareKeuzes = dn.status === 'geannuleerd' ? alleKeuzes : alleKeuzes.filter((k) => k.status !== 'geannuleerd');
  const wijzigen =
    actief && dn.evenement_status === 'gepubliceerd' && binnen(Date.now(), dn.inschrijving_vanaf, dn.inschrijving_tot)
      ? await keuzeOpties(env, dn.slug, momenten.results as MetGroep<Moment>[], zichtbareKeuzes, dn.doelgroep_id)
      : null;

  return {
    referentie: referentie(dn.deelnemer_id),
    evenement: dn.titel,
    slug: dn.slug,
    contactEmail: dn.contact_email,
    status: dn.status,
    voornaam: await ontsleutel(env, dn.voornaam_enc),
    naam: await ontsleutel(env, dn.naam_enc),
    annuleerbaar: actief,
    momenten: momenten.results as Moment[],
    keuzes: zichtbareKeuzes,
    wijzigen,
  };
}

type MetGroep<T> = T & { doelgroepId?: string | null };

/** Het aantal extra personen dat bij deze deelnemer en doelgroep hoort (staat op de momentrij); ?2 = deelnemer, ?4 = doelgroep. */
const EIGEN_AANTAL = `coalesce((select max(x.aantal_extra) from inschrijvingen x where x.deelnemer_id = ?2 and x.doelgroep_id is ?4 and x.sessie_id is null and x.status <> 'geannuleerd'), 0)`;

/**
 * Wat de inschrijver nog kan kiezen, per doelgroep: de eigen dagdelen (zoals op het formulier, met vrije plaatsen)
 * en de huidige keuze per tijdsblok. Bij één doelgroep is dat één groep; bij doelgroepen na elkaar één per doelgroep.
 * Null als er niets (meer) te kiezen valt. Een inschrijving zonder doelgroep (van vóór dit bestond) hoort bij de doelgroep van de deelnemer.
 */
async function keuzeOpties(env: Env, slug: string, momenten: MetGroep<Moment>[], keuzes: MetGroep<Keuze & { tijdsblokId: string }>[], primair: string | null) {
  const ev = await publiekEvenement(env, slug);
  if (!ev) return null;
  const groepVan = (x: { doelgroepId?: string | null }) => x.doelgroepId ?? primair ?? '';
  const actief = momenten.filter((m) => m.status !== 'geannuleerd');
  const groepen = [...new Set(actief.map(groepVan))]
    .map((gid) => {
      const doelgroep = ev.doelgroepen.find((g) => g.id === gid);
      if (doelgroep && !doelgroep.sessiekeuze) return null;
      const eigen = new Set(actief.filter((m) => groepVan(m) === gid).map((m) => m.dagdeelId));
      const dagen = ev.dagen
        .filter((d) => d.sessiekeuzeOpen)
        .flatMap((d) => d.dagdelen.filter((dd) => eigen.has(dd.id)).map((dagdeel) => ({ dagNaam: d.naam, dagdeel })))
        .filter((x) => x.dagdeel.tijdsblokken.some((t) => t.type === 'keuze'));
      if (!dagen.length) return null;
      const huidig: Record<string, string> = {};
      for (const x of dagen) for (const t of x.dagdeel.tijdsblokken) if (t.type === 'keuze') huidig[t.id] = '';
      for (const k of keuzes) if (groepVan(k) === gid && k.tijdsblokId in huidig) huidig[k.tijdsblokId] = k.sessieId!;
      return { doelgroepId: gid, naam: doelgroep?.naam ?? '', dagen, keuzes: huidig };
    })
    .filter((g): g is NonNullable<typeof g> => g !== null);
  return groepen.length ? { groepen } : null;
}

/**
 * Lesjes wijzigen via de persoonlijke link. Enkel blokken waarin iets verandert worden aangeraakt:
 * de oude keuze wordt geannuleerd (en de wachtlijst schuift door), de nieuwe ingevoegd met dezelfde
 * capaciteitscontrole als bij inschrijven, alles in één batch. De gewenste keuzes komen per doelgroep (`reeks`);
 * zonder reeks gaat alles over de doelgroep van de deelnemer. Per doelgroep telt: de gewenste keuzes in de dagdelen
 * van die doelgroep waar kiezen nog open is; keuzes in andere dagdelen of van andere doelgroepen blijven ongewijzigd.
 */
export async function wijzigKeuzesViaToken(env: Env, tokenHash: string, sessies: string[], reeks?: { doelgroepId: string; sessies: string[] }[]) {
  const db = env.DB;
  const dn = await db
    .prepare(
      `select dn.deelnemer_id, dn.doelgroep_id, dn.evenement_id, e.status as evenement_status, e.inschrijving_vanaf, e.inschrijving_tot,
              e.doelgroepen_dubbel
       from deelnemers dn join evenementen e on e.evenement_id = dn.evenement_id
       where dn.beheer_token_hash = ? and dn.status = 'actief' and dn.geanonimiseerd_op is null`,
    )
    .bind(tokenHash)
    .first<{ deelnemer_id: string; doelgroep_id: string | null; evenement_id: string; evenement_status: string; inschrijving_vanaf: string | null; inschrijving_tot: string | null; doelgroepen_dubbel: number }>();
  if (!dn) throw new DbFout('REGISTRATIE_NIET_GEVONDEN');
  const id = dn.deelnemer_id;
  const nu = Date.now();
  if (dn.evenement_status !== 'gepubliceerd' || !binnen(nu, dn.inschrijving_vanaf, dn.inschrijving_tot)) {
    throw new DbFout('NIET_MEER_WIJZIGBAAR');
  }
  const dubbel = dn.doelgroepen_dubbel === 1;
  const eigenGroep = dn.doelgroep_id ?? '';
  const delen = reeks ?? [{ doelgroepId: eigenGroep, sessies }];
  if (delen.some((x) => new Set(x.sessies).size !== x.sessies.length) || new Set(delen.map((x) => x.doelgroepId)).size !== delen.length) {
    throw new DbFout('ONGELDIGE_SESSIEKEUZE');
  }
  const gevraagd = [...new Set(delen.flatMap((x) => x.sessies))];
  if (!dubbel && delen.flatMap((x) => x.sessies).length !== gevraagd.length) throw new DbFout('ONGELDIGE_SESSIEKEUZE');

  const [voorbij, dagdelenR, huidigR, gekozenR, groepenR] = await db.batch<any>([
    heeftVoorbijeDag(db, id),
    db
      .prepare(
        `select i.dagdeel_id, coalesce(i.doelgroep_id, ?) as g, d.sessiekeuze_tot from inschrijvingen i join evenement_dagen d on d.dag_id = i.dag_id
         where i.deelnemer_id = ? and i.sessie_id is null and i.status <> 'geannuleerd'`,
      )
      .bind(eigenGroep, id),
    db
      .prepare(
        `select inschrijving_id, sessie_id, dagdeel_id, coalesce(doelgroep_id, ?) as g from inschrijvingen
         where deelnemer_id = ? and sessie_id is not null and status <> 'geannuleerd'`,
      )
      .bind(eigenGroep, id),
    db
      .prepare(
        `select s.sessie_id, s.tijdsblok_id, s.code, s.doelgroep_id, s.uniek_per_deelnemer, s.status, s.zichtbaar,
                t.zichtbaar as blok_zichtbaar, t.type, t.dagdeel_id
         from sessies s join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id
         where s.sessie_id in (${plaatshouders(Math.max(gevraagd.length, 1))})`,
      )
      .bind(...(gevraagd.length ? gevraagd : [''])),
    db.prepare(`select doelgroep_id, sessiekeuze from doelgroepen where evenement_id = ?`).bind(dn.evenement_id),
  ]);
  if (voorbij.results[0].n > 0) throw new DbFout('NIET_MEER_WIJZIGBAAR');

  const keuzeOpen = new Map<string, boolean>(
    dagdelenR.results.map((dd: any) => [dd.dagdeel_id, dd.sessiekeuze_tot == null || nu <= Date.parse(dd.sessiekeuze_tot)]),
  );
  const eigenDagdelen = new Map<string, Set<string>>();
  for (const r of dagdelenR.results as { dagdeel_id: string; g: string }[]) {
    eigenDagdelen.set(r.g, (eigenDagdelen.get(r.g) ?? new Set()).add(r.dagdeel_id));
  }
  const huidig = huidigR.results as { inschrijving_id: string; sessie_id: string; dagdeel_id: string; g: string }[];
  const gekozen = gekozenR.results as any[];
  const sessiekeuze = new Map((groepenR.results as { doelgroep_id: string; sessiekeuze: number }[]).map((g) => [g.doelgroep_id, g.sessiekeuze === 1]));

  // Elke gevraagde keuze: in een eigen dagdeel van die doelgroep waar kiezen nog open is en voor de juiste doelgroep;
  // een nieuw lesje moet bovendien open en zichtbaar zijn (een huidig lesje mag blijven).
  const bereik = await bereikPerDoelgroep(env, dn.evenement_id);
  for (const deel of delen) {
    const g = deel.doelgroepId;
    const dagdelen = eigenDagdelen.get(g);
    if (!dagdelen || sessiekeuze.get(g) === false) {
      if (deel.sessies.length) throw new DbFout('ONGELDIGE_SESSIEKEUZE');
      continue;
    }
    const alGekozen = new Set(huidig.filter((h) => h.g === g).map((h) => h.sessie_id));
    const eigen = gekozen.filter((s) => deel.sessies.includes(s.sessie_id));
    const geldig = eigen.filter(
      (s) =>
        s.type === 'keuze' &&
        keuzeOpen.get(s.dagdeel_id) === true &&
        dagdelen.has(s.dagdeel_id) &&
        (s.doelgroep_id == null || s.doelgroep_id === g) &&
        (alGekozen.has(s.sessie_id) || magDoelgroep(bereik, g, 'tijdsblokken', s.tijdsblok_id)) &&
        (alGekozen.has(s.sessie_id) || (s.status === 'open' && s.zichtbaar === 1 && s.blok_zichtbaar === 1)),
    );
    if (geldig.length !== deel.sessies.length) throw new DbFout('ONGELDIGE_SESSIEKEUZE');
    if (new Set(eigen.map((s) => s.tijdsblok_id)).size !== eigen.length) throw new DbFout('MEERDERE_SESSIES_IN_TIJDSBLOK');
    const codes = eigen.filter((s) => s.uniek_per_deelnemer === 1 && s.code != null).map((s) => s.code);
    if (new Set(codes).size !== codes.length) throw new DbFout('ZELFDE_ONDERDEEL_DUBBEL');

    const open = [...dagdelen].filter((dd) => keuzeOpen.get(dd));
    if (open.length) {
      const verplicht = await db
        .prepare(`select tijdsblok_id from tijdsblokken where type = 'keuze' and verplicht = 1 and dagdeel_id in (${plaatshouders(open.length)})`)
        .bind(...open)
        .all<{ tijdsblok_id: string }>();
      const nodig = verplicht.results.filter((t) => magDoelgroep(bereik, g, 'tijdsblokken', t.tijdsblok_id));
      if (nodig.some((t) => !eigen.some((s) => s.tijdsblok_id === t.tijdsblok_id))) throw new DbFout('VERPLICHT_TIJDSBLOK_ONTBREEKT');
    }
  }
  if (!dubbel) {
    const codes = gekozen.filter((s) => s.uniek_per_deelnemer === 1 && s.code != null).map((s) => s.code);
    if (new Set(codes).size !== codes.length) throw new DbFout('ZELFDE_ONDERDEEL_DUBBEL');
  }

  const vraagVan = new Map(delen.map((d) => [d.doelgroepId, d.sessies]));
  const weg = huidig.filter((h) => vraagVan.has(h.g) && keuzeOpen.get(h.dagdeel_id) && !vraagVan.get(h.g)!.includes(h.sessie_id));
  const erbij = delen.flatMap((d) =>
    d.sessies
      .filter((sid) => !huidig.some((h) => h.g === d.doelgroepId && h.sessie_id === sid))
      .map((sid) => ({ sessieId: sid, doelgroepId: d.doelgroepId || null })),
  );
  if (!weg.length && !erbij.length) return { gewijzigd: false };

  try {
    await schrijf(db, [
      // Eerst de oude keuzes vrijgeven, zodat de unieke index (één keuze per tijdsblok) de nieuwe toelaat
      ...weg.map((h) => db.prepare(`update inschrijvingen set status = 'geannuleerd' where inschrijving_id = ?`).bind(h.inschrijving_id)),
      ...erbij.map((r) =>
        db
          .prepare(
            `insert into inschrijvingen (inschrijving_id, deelnemer_id, evenement_id, dag_id, dagdeel_id, tijdsblok_id, sessie_id, status, doelgroep_id, aantal_extra)
             select ?1, ?2, d.evenement_id, dd.dag_id, dd.dagdeel_id, s.tijdsblok_id, s.sessie_id, ${statusSessie(`(1 + ${EIGEN_AANTAL})`)}, ?4, ${EIGEN_AANTAL}
             from sessies s join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id join dagdelen dd on dd.dagdeel_id = t.dagdeel_id
             join evenement_dagen d on d.dag_id = dd.dag_id
             where s.sessie_id = ?3`,
          )
          .bind(crypto.randomUUID(), id, r.sessieId, r.doelgroepId),
      ),
      ...[...new Set(weg.map((h) => h.sessie_id))].map((sid) => promoveerWachtlijst(db, sid)),
      door(db, id, 'ouder'),
    ]);
  } catch (fout) {
    if (fout instanceof DbFout) await welkeIsVolzet(env, fout, [], erbij.map((r) => r.sessieId));
    throw fout;
  }
  return { gewijzigd: true };
}

/**
 * Alles voor een mail met het actuele overzicht en de QR-code (wijziging door ouder of school, QR voor een oude
 * inschrijving). Null voor een geannuleerde of geanonimiseerde inschrijving of een zonder e-mailadres.
 * Een inschrijving van vóór de QR-code krijgt hier haar check-intoken.
 */
export async function mailGegevens(env: Env, deelnemerId: string) {
  const db = env.DB;
  const dn = await db
    .prepare(
      `select dn.email_enc, dn.voornaam_enc, dn.checkin_token, dn.checkin_versie, e.evenement_id, e.titel, e.slug, e.contact_email
       from deelnemers dn join evenementen e on e.evenement_id = dn.evenement_id
       where dn.deelnemer_id = ? and dn.status = 'actief' and dn.geanonimiseerd_op is null`,
    )
    .bind(deelnemerId)
    .first<{ email_enc: string | null; voornaam_enc: string | null; checkin_token: string | null; checkin_versie: number; evenement_id: string; titel: string; slug: string; contact_email: string | null }>();
  if (!dn?.email_enc) return null;
  if (!dn.checkin_token) {
    await db.prepare(`update deelnemers set checkin_token = ? where deelnemer_id = ? and checkin_token is null`).bind(nieuwToken(), deelnemerId).run();
    const r = await db.prepare(`select checkin_token from deelnemers where deelnemer_id = ?`).bind(deelnemerId).first<{ checkin_token: string }>();
    dn.checkin_token = r!.checkin_token;
  }
  const [momenten, keuzes] = await db.batch<any>([
    db
      .prepare(
        `select dd.dagdeel_id as dagdeelId, i.dag_id as dagId, d.naam as dag, dd.naam as dagdeel, dd.start_uur as startUur, dd.eind_uur as eindUur, i.status
         from inschrijvingen i join dagdelen dd on dd.dagdeel_id = i.dagdeel_id join evenement_dagen d on d.dag_id = i.dag_id
         where i.deelnemer_id = ? and i.sessie_id is null and i.status <> 'geannuleerd'
         order by d.datum, dd.start_uur`,
      )
      .bind(deelnemerId),
    db
      .prepare(
        `select s.sessie_id as sessieId, i.dag_id as dagId, s.titel, t.naam as tijdsblok, t.start_uur as startUur, l.naam as locatie, i.status
         from inschrijvingen i join sessies s on s.sessie_id = i.sessie_id join tijdsblokken t on t.tijdsblok_id = i.tijdsblok_id
         left join locaties l on l.locatie_id = s.locatie_id
         where i.deelnemer_id = ? and i.status <> 'geannuleerd'
         order by t.start_uur`,
      )
      .bind(deelnemerId),
  ]);
  return {
    deelnemerId,
    evenementId: dn.evenement_id,
    email: (await ontsleutel(env, dn.email_enc))!,
    voornaam: (await ontsleutel(env, dn.voornaam_enc)) ?? '',
    evenement: dn.titel,
    slug: dn.slug,
    contactEmail: dn.contact_email,
    referentie: referentie(deelnemerId),
    momenten: momenten.results as Moment[],
    keuzes: keuzes.results as Keuze[],
    checkin: { token: dn.checkin_token, versie: dn.checkin_versie },
  };
}

/**
 * De bevestiging opnieuw klaarzetten voor een bestaande inschrijving, na een dubbele poging.
 *
 * Twee dingen om te weten:
 * - Het adres komt uit de inschrijving zelf, niet uit wat er net ingetypt werd. Dat is hetzelfde adres (het zit
 *   in de blinde index waarop we de dubbel vonden), dus er lekt niets naar een derde.
 * - De oorspronkelijke persoonlijke link kan niet hergebruikt worden: daarvan bewaren we enkel de hash. Er komt
 *   dus een nieuwe link, en de oude werkt daarna niet meer. Dat is ook het nuttigste: links uit mails van vóór
 *   de adreswijziging wijzen nergens meer naar.
 *
 * Geeft null als er niets te sturen is (geanonimiseerd, of geen actieve inschrijving meer).
 */
export async function bevestigingOpnieuw(env: Env, deelnemerId: string) {
  const gegevens = await mailGegevens(env, deelnemerId);
  if (!gegevens) return null;
  const token = nieuwToken();
  await env.DB.prepare(`update deelnemers set beheer_token_hash = ? where deelnemer_id = ?`).bind(await sha256(token), deelnemerId).run();
  return { gegevens, token };
}

/** Gegevens voor de annulatiemail; op te halen vóór het annuleren. */
export async function annulatieGegevens(env: Env, tokenHash: string) {
  const dn = await env.DB
    .prepare(
      `select dn.deelnemer_id, dn.email_enc, dn.voornaam_enc, e.titel, e.slug, e.contact_email
       from deelnemers dn join evenementen e on e.evenement_id = dn.evenement_id
       where dn.beheer_token_hash = ? and dn.status = 'actief' and dn.geanonimiseerd_op is null`,
    )
    .bind(tokenHash)
    .first<{ deelnemer_id: string; email_enc: string | null; voornaam_enc: string | null; titel: string; slug: string; contact_email: string | null }>();
  if (!dn?.email_enc) return null;
  return {
    deelnemerId: dn.deelnemer_id,
    email: await ontsleutel(env, dn.email_enc),
    voornaam: (await ontsleutel(env, dn.voornaam_enc)) ?? '',
    evenement: dn.titel,
    slug: dn.slug,
    contactEmail: dn.contact_email,
    referentie: referentie(dn.deelnemer_id),
  };
}

export async function annuleerViaToken(env: Env, tokenHash: string) {
  const db = env.DB;
  const dn = await db
    .prepare(`select deelnemer_id from deelnemers where beheer_token_hash = ? and status = 'actief' and geanonimiseerd_op is null`)
    .bind(tokenHash)
    .first<{ deelnemer_id: string }>();
  if (!dn) throw new DbFout('REGISTRATIE_NIET_GEVONDEN');
  const id = dn.deelnemer_id;

  const [voorbij, sessies] = await db.batch<any>([
    heeftVoorbijeDag(db, id),
    db.prepare(`select distinct sessie_id from inschrijvingen where deelnemer_id = ? and sessie_id is not null and status <> 'geannuleerd'`).bind(id),
  ]);
  if (voorbij.results[0].n > 0) throw new DbFout('NIET_MEER_ANNULEERBAAR');

  await schrijf(db, [
    db.prepare(`update deelnemers set status = 'geannuleerd' where deelnemer_id = ? and status = 'actief'`).bind(id),
    db.prepare(`update inschrijvingen set status = 'geannuleerd' where deelnemer_id = ? and status <> 'geannuleerd'`).bind(id),
    ...sessies.results.map((s: { sessie_id: string }) => promoveerWachtlijst(db, s.sessie_id)),
  ]);
  return registratieViaToken(env, tokenHash);
}
