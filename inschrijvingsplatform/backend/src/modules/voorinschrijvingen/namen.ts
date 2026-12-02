import { blindeIndex, ontsleutel, versleutel } from '../../crypto/versleuteling';
import { audit } from '../../kern/audit';
import { naamSleutel } from '../../kern/contacten';
import { DbFout } from '../../kern/fouten';
import { controleerToegang, type Gebruiker } from '../../kern/toegang';
import type { Env } from '../../types';

export interface Naam { voornaam: string; naam: string }

/**
 * Instructies om de naam van bestaande kinderen te verbeteren (keuze in de nakijkstap van een import), ook in hun
 * inschrijvingen. Inschrijvingen van evenementen die deze gebruiker niet mag wijzigen, blijven zoals ze zijn.
 */
export async function wijzigNamenStmts(env: Env, g: Gebruiker, namen: Map<string, Naam>, ip: string | null): Promise<D1PreparedStatement[]> {
  if (!namen.size) return [];
  const stmts: D1PreparedStatement[] = [];
  for (const [persoonId, n] of namen) {
    stmts.push(
      env.DB.prepare(`update personen set voornaam_enc = ?, naam_enc = ?, naam_sleutel = ? where persoon_id = ?`)
        .bind(await versleutel(env, n.voornaam), await versleutel(env, n.naam), await naamSleutel(env, n.voornaam, n.naam), persoonId),
      audit(env, g, 'personen', persoonId, 'NAAM_GEWIJZIGD', undefined, ip),
    );
  }

  const { results } = await env.DB.prepare(
    `select deelnemer_id, evenement_id, persoon_id, email_enc, dubbel_hash, status from deelnemers
     where persoon_id in (select value from json_each(?)) and geanonimiseerd_op is null`,
  )
    .bind(JSON.stringify([...namen.keys()]))
    .all<{ deelnemer_id: string; evenement_id: string; persoon_id: string; email_enc: string | null; dubbel_hash: string | null; status: string }>();
  const mag = new Map<string, boolean>();
  const gebruikt = new Set<string>();
  for (const d of results) {
    if (!mag.has(d.evenement_id)) {
      try {
        await controleerToegang(env, g, d.evenement_id, true);
        mag.set(d.evenement_id, true);
      } catch (e) {
        if (!(e instanceof DbFout)) throw e;
        mag.set(d.evenement_id, false);
      }
    }
    if (!mag.get(d.evenement_id)) continue;
    const n = namen.get(d.persoon_id)!;
    const email = await ontsleutel(env, d.email_enc);
    let hash = d.dubbel_hash;
    if (hash && email) {
      const nieuw = await blindeIndex(env, 'dubbel', d.evenement_id, email.toLowerCase(), n.naam.toLowerCase(), n.voornaam.toLowerCase());
      // Uniek per actieve inschrijving: staat het kind er met de juiste naam ook al in, dan blijft de oude waarde.
      const bezet = d.status === 'actief' && (gebruikt.has(nieuw)
        || !!(await env.DB.prepare(`select 1 as x from deelnemers where dubbel_hash = ? and deelnemer_id <> ? and status = 'actief'`).bind(nieuw, d.deelnemer_id).first()));
      if (!bezet) hash = nieuw;
      if (d.status === 'actief') gebruikt.add(hash);
    }
    stmts.push(
      env.DB.prepare(`update deelnemers set voornaam_enc = ?, naam_enc = ?, dubbel_hash = ? where deelnemer_id = ?`)
        .bind(await versleutel(env, n.voornaam), await versleutel(env, n.naam), hash, d.deelnemer_id),
      audit(env, g, 'deelnemers', d.deelnemer_id, 'GEGEVENS_GEWIJZIGD', { velden: ['voornaam', 'naam'] }, ip),
    );
  }
  return stmts;
}
