import { useEffect } from 'react';
import type { Evenement } from '../types';

interface Props {
  evenement: Evenement;
  gekozen: string[];
  onWijzig: (dagdelen: string[]) => void;
  fout?: string;
  toonSessiekeuzeInfo: boolean;
  /** Gekozen doelgroep: een moment dat niet voor haar bedoeld is, wordt niet getoond. */
  doelgroepId: string;
  /** Eén moment voor meerdere doelgroepen: enkel momenten die voor elk van deze doelgroepen bedoeld zijn. */
  doelgroepIds?: string[];
  /** Momenten die al bij een andere doelgroep gekozen zijn (dagdeel-id → naam van die doelgroep): grijs en niet te kiezen. */
  alGekozenBij?: Record<string, string>;
  /** Voorvoegsel voor namen en id's, als er meer personen tegelijk op het scherm staan (extra personen). */
  prefix?: string;
}

/** Mag deze doelgroep dit moment of tijdsblok zien? `null` in doelgroepen betekent: iedereen mag. */
export const voorDoelgroep = (doelgroepen: string[] | null | undefined, doelgroepId: string) =>
  !doelgroepen || !doelgroepId || doelgroepen.includes(doelgroepId);

export function plaatsenTekst(vrij: number | null, capaciteit: number | null): string | null {
  if (capaciteit === null || vrij === null) return null;
  if (vrij === 0) return 'Volzet';
  if (vrij <= 5) return `Nog ${vrij} ${vrij === 1 ? 'plaats' : 'plaatsen'}`;
  return null;
}

/** Keuze van dag + dagdeel. Eén keuze (rondjes) of meerdere (vinkjes) volgens maxDagdelen. */
export function MomentKiezer({ evenement, gekozen, onWijzig, fout, toonSessiekeuzeInfo, doelgroepId, doelgroepIds, alGekozenBij, prefix = '' }: Props) {
  const meerdere = evenement.maxDagdelen > 1;
  const groepen = doelgroepIds ?? [doelgroepId];
  const dagdelenVan = (dag: Evenement['dagen'][number]) => dag.dagdelen.filter((dd) => groepen.every((g) => voorDoelgroep(dd.doelgroepen, g)));

  const wissel = (id: string) => {
    if (!meerdere) return onWijzig([id]);
    if (gekozen.includes(id)) return onWijzig(gekozen.filter((x) => x !== id));
    if (gekozen.length < evenement.maxDagdelen) onWijzig([...gekozen, id]);
  };

  // Eén moment over voor deze doelgroep (en vrij): vanzelf kiezen en niet vragen. Enkel als het evenement dat aanzet.
  const enige = evenement.momentAutomatisch
    ? evenement.dagen.flatMap(dagdelenVan).filter((dd) => !(dd.capaciteit !== null && dd.vrij === 0) && !alGekozenBij?.[dd.id])
    : [];
  const alleDagdelen = evenement.dagen.flatMap(dagdelenVan);
  const automatisch = enige.length === 1 && alleDagdelen.length === 1 ? enige[0] : null;
  useEffect(() => {
    if (automatisch && !(gekozen.length === 1 && gekozen[0] === automatisch.id)) onWijzig([automatisch.id]);
  }, [automatisch?.id, gekozen.join(',')]);
  if (automatisch) return null;
  // Niets te kiezen (bv. bij één moment voor alle doelgroepen: geen moment dat elke doelgroep heeft). Zeg dat, in plaats van een lege stap.
  if (alleDagdelen.length === 0) {
    return (
      <div className="melding melding--waarschuwing" role="alert" id={`veld-${prefix}dagdelen`}>
        Er is op dit moment geen moment om te kiezen. Neem contact op met de organisatie.
      </div>
    );
  }

  return (
    <fieldset className={`veld${fout ? ' veld--fout' : ''}`} id={`veld-${prefix}dagdelen`} aria-describedby={fout ? `${prefix}dagdelen-fout` : undefined}>
      <legend>
        {evenement.teksten?.moment_vraag || (meerdere ? `Kies je moment(en) – maximaal ${evenement.maxDagdelen}` : 'Kies de datum en het dagdeel dat jou past')}
        <span className="verplicht" aria-hidden="true"> *</span>
      </legend>
      {evenement.dagen.filter((dag) => dagdelenVan(dag).length > 0).map((dag) => (
        <div key={dag.id} className="dag">
          <h3 className="dag__naam">{dag.naam}</h3>
          {toonSessiekeuzeInfo && !dag.sessiekeuzeOpen && (
            <p className="info info--klein">Voor deze dag kan je geen onderdelen meer kiezen. Je kan wel nog inschrijven voor een moment.</p>
          )}
          <div className="kaarten">
            {dagdelenVan(dag).map((dd) => {
              const elders = alGekozenBij?.[dd.id];
              const vol = (dd.capaciteit !== null && dd.vrij === 0) || !!elders;
              const actief = gekozen.includes(dd.id);
              const plaatsen = plaatsenTekst(dd.vrij, dd.capaciteit);
              return (
                <label key={dd.id} className={`kaart${actief ? ' kaart--actief' : ''}${vol ? ' kaart--vol' : ''}`}>
                  <input
                    type={meerdere ? 'checkbox' : 'radio'}
                    name={`${prefix}dagdeel`}
                    value={dd.id}
                    checked={actief}
                    disabled={vol}
                    onChange={() => wissel(dd.id)}
                  />
                  <span className="kaart__inhoud">
                    <span className="kaart__titel">{dd.naam}</span>
                    <span className="kaart__sub">
                      {dd.startUur} – {dd.eindUur}
                    </span>
                    {elders ? <span className="badge badge--vol">Al gekozen bij {elders}</span> : plaatsen && <span className={`badge${vol ? ' badge--vol' : ' badge--bijna'}`}>{plaatsen}</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ))}
      {fout && <p className="foutmelding" id={`${prefix}dagdelen-fout`}>{fout}</p>}
    </fieldset>
  );
}
