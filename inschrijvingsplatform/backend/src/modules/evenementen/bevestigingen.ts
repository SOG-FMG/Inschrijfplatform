import { ontsleutel, sha256 } from '../../crypto/versleuteling';
import { audit } from '../../kern/audit';
import { deelnemerWilMails, wilMails } from '../../kern/contacten';
import { nieuwToken } from '../../kern/http';
import { controleerToegang, type Gebruiker } from '../../kern/toegang';
import { verstuur } from '../../mail';
import type { Env } from '../../types';
import { referentie } from './capaciteit';
import { basisUrl, logMail, markeerQrGemaild } from './checkin';
import { bevestigingsmail, overzichtsmail, wijzigingsmail } from './mails';
import { mailGegevens } from './registratie';

/**
 * De bevestiging opnieuw sturen vanuit het dashboard, aan één, enkele of alle actieve inschrijvingen.
 * Bedoeld voor wie de bevestiging nooit kreeg (bv. toen de mail-webhook niet werkte).
 *
 * Elke verstuurde bevestiging bevat een nieuwe persoonlijke link: van de oude bewaren we enkel de hash. De oude link
 * vervalt pas als de mail echt vertrokken is, zodat een mislukte poging niemand zijn werkende link afneemt.
 */

/** Per aanvraag; de frontend stuurt de selectie in reeksen. */
export const BEVESTIGINGEN_PER_KEER = 25;

export type MailStand = 'verzonden' | 'mislukt' | 'onbekend';

/** Alle actieve inschrijvingen met e-mailadres, met de stand van hun laatste mail. */
export async function bevestigingenOverzicht(env: Env, g: Gebruiker, evenementId: string) {
  await controleerToegang(env, g, evenementId);
  const { results } = await env.DB.prepare(
    `select dn.deelnemer_id, dn.voornaam_enc, dn.naam_enc, dn.email_enc, dn.created_at, dn.email_bevestigd_op, dn.email_teruggekomen_op,
            (select max(m.created_at) from mail_berichten m where m.deelnemer_id = dn.deelnemer_id and m.status = 'verzonden') as verzonden_op,
            (select max(m.created_at) from mail_berichten m where m.deelnemer_id = dn.deelnemer_id and m.status = 'mislukt') as mislukt_op,
            (not ${wilMails('dn')}) as geen_mails
     from deelnemers dn
     where dn.evenement_id = ? and dn.status = 'actief' and dn.geanonimiseerd_op is null and dn.email_enc is not null
     order by dn.created_at`,
  )
    .bind(evenementId)
    .all<{ deelnemer_id: string; voornaam_enc: string | null; naam_enc: string | null; email_enc: string; created_at: string; verzonden_op: string | null; mislukt_op: string | null; geen_mails: number; email_bevestigd_op: string | null; email_teruggekomen_op: string | null }>();

  const deelnemers = await Promise.all(
    results.map(async (r) => {
      const [voornaam, naam, email] = await Promise.all([ontsleutel(env, r.voornaam_enc), ontsleutel(env, r.naam_enc), ontsleutel(env, r.email_enc)]);
      // De laatste poging telt: mislukt en daarna toch verzonden = verzonden.
      const stand: MailStand =
        r.mislukt_op && (!r.verzonden_op || r.mislukt_op > r.verzonden_op) ? 'mislukt' : r.verzonden_op ? 'verzonden' : 'onbekend';
      return {
        id: r.deelnemer_id,
        referentie: referentie(r.deelnemer_id),
        voornaam: voornaam ?? '',
        naam: naam ?? '',
        email: email ?? '',
        ingeschrevenOp: r.created_at,
        stand,
        laatsteMailOp: stand === 'mislukt' ? r.mislukt_op : r.verzonden_op,
        /** Opt-out: dit adres wil geen mails meer; versturen wordt overgeslagen. */
        geenMails: r.geen_mails === 1,
        /** Het adres werkt: link uit een mail geopend of QR-code geladen (emailstatus.ts). */
        bevestigdOp: r.email_bevestigd_op,
        /** Een mail naar dit adres kwam terug (melding van de flow); eerst het adres verbeteren. */
        teruggekomenOp: r.email_teruggekomen_op,
      };
    }),
  );
  return { deelnemers, perKeer: BEVESTIGINGEN_PER_KEER };
}

export type Uitslag = { id: string; ok: boolean; melding: string };

/** Mails die het dashboard opnieuw kan sturen, met de actuele gegevens (de inhoud van een mail bewaren we niet). */
export const OPNIEUW_TE_STUREN = ['bevestiging', 'wijziging', 'schoolwijziging', 'qrcode'] as const;
export type OpnieuwSoort = (typeof OPNIEUW_TE_STUREN)[number];

/**
 * Eén mail opnieuw sturen aan één inschrijving, opgebouwd met de gegevens van nu. Bevestiging en wijziging
 * bevatten een nieuwe persoonlijke link; de oude vervalt pas als de mail vertrokken is. Opt-out: niet versturen.
 */
export async function stuurMailOpnieuw(env: Env, evenementId: string, id: string, soort: OpnieuwSoort): Promise<Uitslag> {
  const m = await mailGegevens(env, id);
  // Zelfde melding voor een andere organisatie of een geannuleerde inschrijving: verraadt niets.
  if (!m || m.evenementId !== evenementId) return { id, ok: false, melding: 'Niet gevonden of niet meer actief.' };
  if (!(await deelnemerWilMails(env, id))) return { id, ok: false, melding: 'Niet verstuurd: dit e-mailadres wil geen mails meer (opt-out).' };
  const checkin = { basisUrl: basisUrl(env), ...m.checkin };
  const metLink = soort === 'bevestiging' || soort === 'wijziging';
  const token = metLink ? nieuwToken() : null;
  const beheerUrl = `${basisUrl(env)}/beheer/${token}`;
  const mail =
    soort === 'bevestiging' ? bevestigingsmail(m, m.email, m.voornaam, beheerUrl, checkin)
    : soort === 'wijziging' ? wijzigingsmail({ ...m, aan: m.email, beheerUrl, checkin })
    : overzichtsmail(soort, { ...m, aan: m.email, checkin });
  try {
    const status = await verstuur(env, { ...mail, evenementId });
    await logMail(env, id, soort, status);
    if (status !== 'verzonden') return { id, ok: false, melding: 'Niet verzonden: mails staan uit op deze installatie (MAIL_PROVIDER = "log").' };
    if (token) await env.DB.prepare(`update deelnemers set beheer_token_hash = ? where deelnemer_id = ?`).bind(await sha256(token), id).run();
    if (soort === 'qrcode' || soort === 'schoolwijziging') await markeerQrGemaild(env, id);
    return { id, ok: true, melding: 'Verzonden.' };
  } catch (e) {
    const fout = String(e instanceof Error ? e.message : e).slice(0, 500);
    await logMail(env, id, soort, 'mislukt', fout);
    return { id, ok: false, melding: `Mislukt (${fout.slice(0, 120)}).` };
  }
}

/** Stuurt de bevestiging opnieuw aan de gekozen inschrijvingen (max. BEVESTIGINGEN_PER_KEER), met een uitslag per persoon. */
export async function stuurBevestigingenOpnieuw(env: Env, g: Gebruiker, evenementId: string, ids: string[], ip: string | null) {
  await controleerToegang(env, g, evenementId, true);
  const uitslagen: Uitslag[] = [];
  for (const id of [...new Set(ids)]) uitslagen.push(await stuurMailOpnieuw(env, evenementId, id, 'bevestiging'));
  const verstuurd = uitslagen.filter((u) => u.ok).length;
  await audit(env, g, 'evenementen', evenementId, 'BEVESTIGINGEN_OPNIEUW', { gevraagd: uitslagen.length, verstuurd, mislukt: uitslagen.length - verstuurd }, ip).run();
  return { uitslagen };
}
