import type { Env } from '../types';
import { ValidatieFout } from '../validatie';

/**
 * Kan het domein van een e-mailadres mail ontvangen? Opgezocht via DNS-over-HTTPS van Cloudflare (1.1.1.1):
 * enkel het domein gaat naar buiten, nooit het adres. Zie Plan_Email_Controle.md, stap 3.
 *
 *   MX-record (niet de "null MX" 0 .)   → ja
 *   geen MX, wel een A-record            → ja (een mailserver mag dan op dat adres staan)
 *   domein bestaat niet, of null MX      → nee
 *   time-out, DNS-fout, onduidelijk      → onbekend: de inschrijving gaat gewoon door
 *
 * Voorbeelddomeinen (example.org, .test …) en EMAIL_DOMEIN_CONTROLE = "uit" slaan de controle over.
 */

const DOH = 'https://cloudflare-dns.com/dns-query';
const TIMEOUT_MS = 2500;
const BEWAAR_MS = 24 * 60 * 60 * 1000;
/** Per Worker-instantie: populaire domeinen (gmail.com, telenet.be) niet telkens opnieuw opzoeken. */
const geheugen = new Map<string, { ok: boolean; tot: number }>();

const VOORBEELD = /(^|\.)(example\.(com|net|org)|test|example|invalid|localhost)$/;

async function vraag(domein: string, type: 'MX' | 'A'): Promise<{ Status: number; Answer?: { type: number; data: string }[] } | null> {
  try {
    const res = await fetch(`${DOH}?name=${encodeURIComponent(domein)}&type=${type}`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok ? ((await res.json()) as any) : null;
  } catch {
    return null;
  }
}

/** true = ontvangt mail, false = zeker niet, null = onbekend (niet blokkeren). */
export async function domeinOntvangtMail(env: Env, email: string): Promise<boolean | null> {
  if (env.EMAIL_DOMEIN_CONTROLE === 'uit') return null;
  const domein = email.trim().toLowerCase().split('@')[1]?.replace(/\.$/, '');
  if (!domein || VOORBEELD.test(domein)) return null;
  const bewaard = geheugen.get(domein);
  if (bewaard && bewaard.tot > Date.now()) return bewaard.ok;

  const mx = await vraag(domein, 'MX');
  if (!mx) return null;
  let ok: boolean | null;
  if (mx.Status === 3) ok = false; // NXDOMAIN: het domein bestaat niet
  else if (mx.Status !== 0) ok = null;
  else {
    const records = (mx.Answer ?? []).filter((a) => a.type === 15).map((a) => a.data.trim());
    if (records.length) ok = !records.every((d) => /^0\s+\.?$/.test(d)); // enkel "0 ." = null MX: ontvangt bewust geen mail
    else {
      const a = await vraag(domein, 'A');
      ok = a ? a.Status === 0 && (a.Answer ?? []).some((x) => x.type === 1) : null;
    }
  }
  if (ok !== null) geheugen.set(domein, { ok, tot: Date.now() + BEWAAR_MS });
  return ok;
}

/** Weigert een adres waarvan het domein zeker geen mail ontvangt (als veldfout bij `veld`). */
export async function controleerEmailDomein(env: Env, email: string, veld = 'email') {
  if ((await domeinOntvangtMail(env, email)) === false) {
    throw new ValidatieFout({ [veld]: 'Op dit adres kan geen mail aankomen. Controleer het deel na de @ (bv. gmail.com, telenet.be).' });
  }
}
