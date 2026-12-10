import { useState } from 'react';
import { datum, Melding } from '../ui';
import { Pillen, type useProgrammas } from './BlokDoelgroepen';
import { KopieerSessies, type SessieKopie } from './Kopieren';
import { type Groep } from './Formulier';
import { Tabel, type Kolom } from './Tabel';
import type { Gemeen, Rij, Wijzigingen } from './velden';

/**
 * Tabblad Sessies: het werk dat je het vaakst doet. Geneste tabbladen van groot naar klein:
 * dag → moment → doelgroep. Daaronder de tijdsblokken van die doelgroep in dat moment, elk met een tabel
 * sessies (naam, lokaal, leerkracht, ingeschreven en maximum naast elkaar, rechtstreeks aan te passen).
 * Een nieuwe sessie komt onderaan; verplaatsen doe je met de keuzelijst Volgorde.
 *
 * Zonder doelgroepen valt de derde rij weg en staan alle tijdsblokken van het moment er.
 */

type Programmas = ReturnType<typeof useProgrammas>;
export type SessiePlek = { dag?: string; moment?: string; doelgroep?: string };

const GROEPEN: Groep[] = [
  { titel: 'De sessie', velden: ['titel', 'code', 'locatie_id', 'lesgever_contact_id', 'lesgever', 'lesgever_email', 'capaciteit'] },
  { titel: 'Voor wie', velden: ['doelgroep_id', 'soort_id', 'uniek_per_deelnemer'] },
  { titel: 'Inschrijven', velden: ['status', 'zichtbaar', 'wachtlijst_toegelaten', 'volzet_weergave'] },
  { titel: 'Op het formulier', velden: ['beschrijving', 'kleur'], dicht: true },
  { titel: 'Intern', velden: ['opmerkingen'], dicht: true },
];

const KOLOMMEN: Kolom[] = [
  { veld: 'titel', kop: 'Naam', breedte: '30%' },
  { veld: 'locatie_id', kop: 'Lokaal', breedte: '18%' },
  { veld: 'lesgever_contact_id', kop: 'Leerkracht', breedte: '20%' },
  { kop: 'Ingeschreven', getal: true, breedte: '9em', cel: (s) => <Ingeschreven rij={s} /> },
  { veld: 'capaciteit', kop: 'Maximum', breedte: '7em' },
];
/** Enkel bij een tijdsblok dat meer dan één doelgroep krijgt (of als er al een sessie met een doelgroep staat). */
const DOELGROEP_KOLOM: Kolom = { veld: 'doelgroep_id', kop: 'Doelgroep', breedte: '12em' };

/** "18 / 20" of "18" als er geen maximum is, met de wachtlijst eronder. */
function Ingeschreven({ rij }: { rij: Rij }) {
  const { bevestigd, wachtlijst } = rij.ingeschreven as { bevestigd: number; wachtlijst: number };
  const vol = rij.capaciteit != null && bevestigd >= rij.capaciteit;
  return (
    <>
      <span className={vol ? 'd-nee' : undefined}>{bevestigd}{rij.capaciteit != null && ` / ${rij.capaciteit}`}</span>
      {wachtlijst > 0 && <div className="d-klein">{wachtlijst} wachtlijst</div>}
    </>
  );
}

/** Aantal sessies in deze tijdsblokken; met een doelgroep enkel de sessies die zij ziet. */
const aantal = (blokken: Rij[], doelgroepId?: string) =>
  blokken.reduce((n, t) => n + (t.sessies as Rij[]).filter((s) => !doelgroepId || !s.doelgroep_id || s.doelgroep_id === doelgroepId).length, 0);

/** Eén rij tabbladen. */
function Tabs<T extends Rij>({ label, items, id, actief, kies, tekst }: {
  label: string; items: T[]; id: (x: T) => string; actief: string; kies: (id: string) => void; tekst: (x: T) => React.ReactNode;
}) {
  return (
    <div className="d-tabs d-tabs--fiche it-subtabs" role="tablist" aria-label={label}>
      {items.map((x) => (
        <button key={id(x)} type="button" role="tab" aria-selected={id(x) === actief} className={id(x) === actief ? 'actief' : undefined} onClick={() => kies(id(x))}>
          {tekst(x)}
        </button>
      ))}
    </div>
  );
}

export function Sessies({ dagen, doelgroepen, gemeen, wijz, prog, plek, setPlek }: {
  dagen: Rij[];
  doelgroepen: Rij[];
  gemeen: Gemeen;
  wijz: Wijzigingen;
  prog: Programmas;
  plek: SessiePlek;
  setPlek: (p: SessiePlek) => void;
}) {
  const [kopie, setKopie] = useState<SessieKopie | null>(null);

  if (!dagen.length) {
    return <Melding>Er zijn nog geen dagen. Voeg eerst een dag toe bij <strong>Dagen</strong> en een moment bij <strong>Momenten</strong>.</Melding>;
  }

  const dag = dagen.find((d) => d.dag_id === plek.dag) ?? dagen[0];
  const momenten = dag.dagdelen as Rij[];
  const dd = momenten.find((m) => m.dagdeel_id === plek.moment) ?? momenten[0];
  const groepen = dd ? doelgroepen.filter((g) => prog.huidig[String(g.doelgroep_id)]?.momenten.has(String(dd.dagdeel_id))) : [];
  const g = groepen.find((x) => x.doelgroep_id === plek.doelgroep) ?? groepen[0];
  const vanGroep = (blokken: Rij[], gid: string) => blokken.filter((t) => prog.huidig[gid]?.blokken.has(String(t.tijdsblok_id)));
  const blokken = !dd ? [] : g ? vanGroep(dd.tijdsblokken as Rij[], String(g.doelgroep_id)) : (dd.tijdsblokken as Rij[]);

  return (
    <>
      <Tabs label="Dag" items={dagen} id={(d) => String(d.dag_id)} actief={String(dag.dag_id)}
        kies={(id) => setPlek({ ...plek, dag: id, moment: undefined })}
        tekst={(d) => <>{String(d.naam)} <span className="d-klein">{datum(d.datum)} · {aantal((d.dagdelen as Rij[]).flatMap((m) => m.tijdsblokken as Rij[]))} sessies{d.status !== 'actief' ? ` · ${d.status}` : ''}</span></>} />
      <div className="it-nest" role="tabpanel" aria-label={String(dag.naam)}>
        {!dd ? (
          <Melding>Nog geen momenten op deze dag. Voeg er een toe bij <strong>Momenten</strong>.</Melding>
        ) : (
          <>
            <Tabs label="Moment" items={momenten} id={(m) => String(m.dagdeel_id)} actief={String(dd.dagdeel_id)}
              kies={(id) => setPlek({ ...plek, dag: String(dag.dag_id), moment: id })}
              tekst={(m) => <>{String(m.naam)} <span className="d-klein">{String(m.start_uur)}–{String(m.eind_uur)} · {aantal(m.tijdsblokken as Rij[])} sessies</span></>} />
            <div className="it-nest" role="tabpanel" aria-label={String(dd.naam)}>
              <p className="d-klein">
                {String(dd.start_uur)}–{String(dd.eind_uur)} · {(dd.ingeschreven as Rij).bevestigd}
                {dd.capaciteit != null && ` / ${dd.capaciteit}`} ingeschreven{dd.status !== 'actief' && ` · ${dd.status}`}
              </p>
              {doelgroepen.length > 0 && !groepen.length && (
                <Melding>Geen enkele doelgroep krijgt dit moment. Stel het in bij <strong>Tijdsblokken</strong>.</Melding>
              )}
              {groepen.length > 0 && (
                <Tabs label="Doelgroep" items={groepen} id={(x) => String(x.doelgroep_id)} actief={String(g?.doelgroep_id)}
                  kies={(id) => setPlek({ dag: String(dag.dag_id), moment: String(dd.dagdeel_id), doelgroep: id })}
                  tekst={(x) => <>{String(x.naam)} <span className="d-klein">{aantal(vanGroep(dd.tijdsblokken as Rij[], String(x.doelgroep_id)), String(x.doelgroep_id))} sessies</span></>} />
              )}
              {(g || !doelgroepen.length) && (
                <div className={g ? 'it-nest' : undefined} role={g ? 'tabpanel' : undefined} aria-label={g ? String(g.naam) : undefined}>
                  {blokken.length === 0 && (
                    <p className="d-klein">Nog geen tijdsblokken{g ? ` voor ${String(g.naam)}` : ''} in dit moment. Voeg ze toe bij <strong>Tijdsblokken</strong>.</p>
                  )}
                  {blokken.map((tijdsblok) => {
                    const voor = prog.voorBlok(tijdsblok);
                    const sessies = tijdsblok.sessies as Rij[];
                    const metDoelgroep = voor.length > 1 || sessies.some((s) => s.doelgroep_id);
                    const gedeeld = g && voor.length > 1
                      ? <span className="d-klein">· gedeeld met {doelgroepen.filter((x) => voor.includes(String(x.doelgroep_id)) && x !== g).map((x) => String(x.naam)).join(', ')}</span>
                      : null;
                    if (tijdsblok.type !== 'keuze') {
                      return (
                        <p key={String(tijdsblok.tijdsblok_id)} className="d-klein" id={`blok-${String(tijdsblok.tijdsblok_id)}`}>
                          {String(tijdsblok.start_uur)}–{String(tijdsblok.eind_uur)} {String(tijdsblok.naam)} · programma voor iedereen, geen sessies {gedeeld}
                          {!g && <Pillen ids={voor} doelgroepen={doelgroepen} />}
                        </p>
                      );
                    }
                    return (
                      <div key={String(tijdsblok.tijdsblok_id)} id={`blok-${String(tijdsblok.tijdsblok_id)}`}>
                        <Tabel
                          soort="sessie"
                          rijen={sessies}
                          kolommen={metDoelgroep ? [...KOLOMMEN, DOELGROEP_KOLOM] : KOLOMMEN}
                          gemeen={gemeen}
                          wijz={wijz}
                          groepen={GROEPEN}
                          volgorde
                          zonder={['volgorde']}
                          ouderId={String(tijdsblok.tijdsblok_id)}
                          rijAnders={g ? (s) => (s.doelgroep_id && s.doelgroep_id !== g.doelgroep_id
                            ? `Enkel voor ${String(doelgroepen.find((x) => x.doelgroep_id === s.doelgroep_id)?.naam ?? 'een andere doelgroep')}: ${String(g.naam)} ziet deze sessie niet`
                            : null) : undefined}
                          context={`${dd.naam} ${tijdsblok.naam}`}
                          leeg={<>Nog geen sessies in {String(tijdsblok.naam)}.</>}
                          titel={
                            <>
                              {String(tijdsblok.naam)}{' '}
                              <span className="d-klein">
                                {String(tijdsblok.start_uur)}–{String(tijdsblok.eind_uur)} · keuze{tijdsblok.verplicht ? ', verplicht' : ''}
                              </span>{' '}
                              {gedeeld}
                              {!g && <Pillen ids={voor} doelgroepen={doelgroepen} />}
                            </>
                          }
                          acties={
                            gemeen.kanSchrijven && sessies.length > 1 && (
                              <button type="button" className="d-knop d-knop--secundair d-knop--klein"
                                onClick={() => setKopie({ sessies, tijdsblok, dagdeel: dd, dag })}>
                                Alle sessies kopiëren…
                              </button>
                            )
                          }
                          rijActies={(s) => (
                            <button type="button" className="d-link" title="Deze sessie naar een ander moment kopiëren" onClick={() => setKopie({ sessies: [s], tijdsblok, dagdeel: dd, dag })}>
                              ⧉ Kopiëren
                            </button>
                          )}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
      {kopie && <KopieerSessies kopie={kopie} dagen={dagen} onSluit={() => setKopie(null)} onKlaar={gemeen.onKlaar} />}
    </>
  );
}
