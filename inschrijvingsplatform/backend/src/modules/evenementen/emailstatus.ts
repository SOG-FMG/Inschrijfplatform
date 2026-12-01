import { blindeIndex, ontsleutel } from '../../crypto/versleuteling';
import type { Env } from '../../types';
import { logMail } from './checkin';

/**
 * Werkt het e-mailadres van een inschrijving? (Plan_Email_Controle.md, stap 4)
 * - bevestigd: de link uit een mail werd geopend, of de QR-code in een mail werd geladen;
 * - teruggekomen: de Power Automate-flow meldt een onbestelbaar bericht (POST /api/mail/teruggekomen).
 * Werkt ook zonder die flow: dan blijft "teruggekomen" gewoon leeg.
 */

/** Adres bevestigd (één keer; een latere melding "teruggekomen" wordt opgeheven). */
export function markeerEmailBevestigd(env: Env, kolom: 'beheer_token_hash' | 'checkin_token', waarde: string) {
  // Nooit de pagina of de QR-code laten mislukken hierdoor (bv. als de migratie nog niet uitgevoerd is).
  return env.DB.prepare(
    `update deelnemers set email_bevestigd_op = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), email_teruggekomen_op = null
     where ${kolom} = ? and geanonimiseerd_op is null and (email_bevestigd_op is null or email_teruggekomen_op is not null)`,
  )
    .bind(waarde)
    .run()
    .catch(() => undefined);
}

/** Sleutel van de mail-webhook vergelijken in constante tijd (geen informatie via de duur van de vergelijking). */
export async function juisteSleutel(env: Env, sleutel: unknown): Promise<boolean> {
  const verwacht = env.MAIL_WEBHOOK_SLEUTEL;
  if (!verwacht || typeof sleutel !== 'string') return false;
  const h = async (t: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)));
  const [a, b] = await Promise.all([h(sleutel), h(verwacht)]);
  let verschil = 0;
  for (let i = 0; i < a.length; i++) verschil |= a[i] ^ b[i];
  return verschil === 0;
}

const ADRES = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/**
 * Melding van een onbestelbaar bericht. De flow stuurt de tekst van de foutmelding door; we zoeken er de
 * e-mailadressen in en markeren de actieve inschrijvingen met zo'n adres. Andere adressen in de tekst (de eigen
 * mailbox, postmaster) horen bij geen inschrijving en worden genegeerd. Geeft het aantal gemarkeerde inschrijvingen.
 */
export async function meldTeruggekomen(env: Env, tekst: string): Promise<number> {
  const adressen = [...new Set((tekst.match(ADRES) ?? []).map((a) => a.toLowerCase()))].slice(0, 20);
  let aantal = 0;
  for (const adres of adressen) {
    const hash = await blindeIndex(env, 'email', adres);
    const { results } = await env.DB.prepare(
      `select deelnemer_id, email_enc from deelnemers where email_hash = ? and status = 'actief' and geanonimiseerd_op is null`,
    )
      .bind(hash)
      .all<{ deelnemer_id: string; email_enc: string | null }>();
    for (const r of results) {
      // Dubbele controle op het adres zelf (de blinde index is per installatie, maar we vergelijken liever echt).
      if ((await ontsleutel(env, r.email_enc))?.toLowerCase() !== adres) continue;
      await env.DB.prepare(`update deelnemers set email_teruggekomen_op = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where deelnemer_id = ?`)
        .bind(r.deelnemer_id)
        .run();
      await logMail(env, r.deelnemer_id, 'teruggekomen', 'teruggekomen');
      aantal++;
    }
  }
  return aantal;
}
