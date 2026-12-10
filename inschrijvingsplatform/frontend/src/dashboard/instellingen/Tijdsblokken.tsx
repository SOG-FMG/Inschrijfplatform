import { useState } from 'react';
import { instellingenApi } from '../../services/beheerApi';
import { datum, foutTekst, Melding } from '../ui';
import { Pillen, type useProgrammas } from './BlokDoelgroepen';
import { Tabel, type Kolom } from './Tabel';
import type { Gemeen, Rij, Wijzigingen } from './velden';

/**
 * Tabblad Tijdsblokken: per doelgroep een subtabblad met haar programma.
 *
 * Bovenaan kies je welke momenten en tijdsblokken de doelgroep krijgt (alles, een eigen keuze, of zelfde als een andere
 * doelgroep). Daaronder per dag en moment de tijdsblokken van die doelgroep. Een tijdsblok kan je delen met een andere
 * doelgroep (kolom Ook voor); wat andere doelgroepen in hetzelfde moment hebben, staat eronder met een knop om het over
 * te nemen. Een nieuw tijdsblok komt onderaan en hoort bij de doelgroep van het subtabblad.
 *
 * Zonder doelgroepen is er geen subtabblad: dan staan alle tijdsblokken per moment onder elkaar.
 */

type Programmas = ReturnType<typeof useProgrammas>;

const KOLOMMEN: Kolom[] = [
  { veld: 'naam', breedte: '24%' },
  { veld: 'type', kop: 'Soort', breedte: '13em' },
  { veld: 'start_uur', breedte: '7em' },
  { veld: 'eind_uur', breedte: '7em' },
  { veld: 'verplicht', breedte: '7em' },
  { veld: 'zichtbaar', breedte: '7em' },
];

const kiestLesjes = (g: Rij) => g.sessiekeuze === 1 || g.sessiekeuze === true;
const MODUS: Record<string, string> = { alle: 'alles', eigen: 'eigen keuze', volgt: 'volgt' };

export function Tijdsblokken({ doelgroepen, dagen, gemeen, wijz, prog, onNaarSessies }: {
  doelgroepen: Rij[];
  dagen: Rij[];
  gemeen: Gemeen;
  wijz: Wijzigingen;
  prog: Programmas;
  onNaarSessies: (tb: Rij, doelgroepId: string | null) => void;
}) {
  const [gekozen, setGekozen] = useState<string>(() => String(doelgroepen[0]?.doelgroep_id ?? ''));
  const g = doelgroepen.find((x) => String(x.doelgroep_id) === gekozen) ?? doelgroepen[0];

  if (!dagen.length) return <Melding>Er zijn nog geen dagen. Voeg er eerst een toe op het tabblad <strong>Dagen</strong>.</Melding>;
  if (!dagen.some((d) => (d.dagdelen as Rij[]).length)) {
    return <Melding>Er zijn nog geen momenten. Voeg er eerst een toe op het tabblad <strong>Momenten</strong>.</Melding>;
  }

  const sessieKolom = (gid: string | null): Kolom => ({
    kop: 'Sessies',
    getal: true,
    breedte: '6em',
    cel: (tb) => tb.type === 'keuze'
      ? <button type="button" className="d-link" title="Naar de sessies van dit tijdsblok" onClick={() => onNaarSessies(tb, gid)}>{(tb.sessies as Rij[]).length} →</button>
      : <span className="d-klein">—</span>,
  });

  if (!g) {
    return (
      <>
        {dagen.map((dag) => (
          <section key={String(dag.dag_id)} className="d-kaart">
            <h2>{String(dag.naam)} <span className="d-klein">{datum(dag.datum)}</span></h2>
            {(dag.dagdelen as Rij[]).map((dd) => (
              <Tabel
                key={String(dd.dagdeel_id)}
                soort="tijdsblok"
                rijen={dd.tijdsblokken as Rij[]}
                kolommen={[...KOLOMMEN, sessieKolom(null)]}
                gemeen={gemeen}
                wijz={wijz}
                volgorde
                zonder={['volgorde']}
                ouderId={String(dd.dagdeel_id)}
                context={`${dag.naam} ${dd.naam}`}
                titel={<>{String(dd.naam)} <span className="d-klein">{String(dd.start_uur)}–{String(dd.eind_uur)}</span></>}
                leeg={<>Nog geen tijdsblokken in {String(dd.naam)}.</>}
              />
            ))}
          </section>
        ))}
      </>
    );
  }

  const gid = String(g.doelgroep_id);
  const modus = String(g.momenten_modus ?? 'alle');
  const eigen = modus === 'eigen';
  const volgt = modus === 'volgt';
  const bron = volgt ? doelgroepen.find((x) => x.doelgroep_id === g.volgt_doelgroep_id) : null;
  const anderen = doelgroepen.filter((x) => String(x.doelgroep_id) !== gid);
  const programma = prog.huidig[gid];

  /** Kolom "Ook voor": een vinkje per andere doelgroep (een doelgroep die een andere volgt, pas je daar aan). */
  const ookVoor: Kolom = {
    kop: 'Ook voor',
    breedte: '14em',
    cel: (tb) => (
      <span className="bd-groepen">
        {anderen.map((h) => {
          const hid = String(h.doelgroep_id);
          const aan = prog.huidig[hid]?.blokken.has(String(tb.tijdsblok_id)) ?? false;
          const dd = prog.momenten.find(({ dd }) => (dd.tijdsblokken as Rij[]).includes(tb))?.dd;
          return (
            <label key={hid} className="d-keuze" title={h.momenten_modus === 'volgt' ? `${h.naam} volgt een andere doelgroep` : undefined}>
              <input
                type="checkbox"
                checked={aan}
                disabled={!gemeen.kanSchrijven || prog.bezig || h.momenten_modus === 'volgt' || !dd}
                aria-label={`${String(tb.naam)} ook voor ${String(h.naam)}`}
                onChange={(e) => dd && prog.zetBlok(h, dd, tb, e.target.checked)}
              />
              {String(h.naam)}
            </label>
          );
        })}
      </span>
    ),
  };

  return (
    <>
      <div className="d-tabs d-tabs--fiche it-subtabs" role="tablist" aria-label="Doelgroep">
        {doelgroepen.map((x) => {
          const id = String(x.doelgroep_id);
          return (
            <button key={id} type="button" role="tab" aria-selected={id === gid} className={id === gid ? 'actief' : undefined}
              onClick={() => { setGekozen(id); prog.wisFout(); }}>
              {String(x.naam)} <span className="d-klein">({MODUS[String(x.momenten_modus ?? 'alle')] ?? ''})</span>
            </button>
          );
        })}
      </div>
      <div className="it-nest" role="tabpanel" aria-label={`Programma van ${String(g.naam)}`}>
        <ModusKeuze key={gid} doelgroep={g} anderen={anderen} gemeen={gemeen} onKlaar={gemeen.onKlaar} />
        {prog.fout && <Melding soort="let-op">{prog.fout}</Melding>}
        {volgt && (
          <Melding>
            {String(g.naam)} krijgt hetzelfde programma als <strong>{String(bron?.naam ?? '…')}</strong>. Wijzig het bij {String(bron?.naam ?? 'die doelgroep')}.
          </Melding>
        )}
        {!kiestLesjes(g) && (
          <p className="d-klein">{String(g.naam)} kiest geen lesjes (<em>Kiest lesjes</em> staat uit bij Doelgroepen): op het formulier staan de tijdsblokken als vast programma.</p>
        )}

        {dagen.map((dag) => {
          const momenten = dag.dagdelen as Rij[];
          if (!momenten.length) return null;
          return (
            <section key={String(dag.dag_id)} className="d-kaart">
              <h2>{String(dag.naam)} <span className="d-klein">{datum(dag.datum)}</span></h2>
              {momenten.map((dd) => {
                const ddId = String(dd.dagdeel_id);
                const krijgt = programma?.momenten.has(ddId) ?? false;
                const blokken = dd.tijdsblokken as Rij[];
                const eigenBlokken = blokken.filter((tb) => programma?.blokken.has(String(tb.tijdsblok_id)));
                const vreemd = blokken.filter((tb) => !programma?.blokken.has(String(tb.tijdsblok_id)));
                return (
                  <div key={ddId} className="tb-moment">
                    <div className="tb-moment__kop">
                      {eigen ? (
                        <label className="d-keuze">
                          <input type="checkbox" checked={krijgt} disabled={!gemeen.kanSchrijven || prog.bezig}
                            aria-label={`${String(g.naam)} krijgt ${String(dd.naam)} — ${String(dag.naam)}`}
                            onChange={(e) => prog.zetMoment(g, dd, e.target.checked)} />
                          <strong>{String(dd.naam)}</strong>
                        </label>
                      ) : <strong>{String(dd.naam)}</strong>}
                      <span className="d-klein">{String(dd.start_uur)}–{String(dd.eind_uur)}</span>
                      {!krijgt && <span className="it-pil it-pil--geen">{String(g.naam)} krijgt dit moment niet</span>}
                    </div>
                    {krijgt && (
                      <Tabel
                        soort="tijdsblok"
                        rijen={eigenBlokken}
                        kolommen={[...KOLOMMEN, sessieKolom(gid), ...(anderen.length && !volgt ? [ookVoor] : [])]}
                        gemeen={gemeen}
                        wijz={wijz}
                        volgorde
                        zonder={['volgorde']}
                        ouderId={volgt ? undefined : ddId}
                        doelgroepId={eigen ? gid : undefined}
                        context={`${dag.naam} ${dd.naam}`}
                        leeg={<>Nog geen tijdsblokken voor {String(g.naam)} in {String(dd.naam)}.</>}
                        rijActies={eigen ? (tb) => (
                          <button type="button" className="d-link" disabled={prog.bezig}
                            title={`Haalt het tijdsblok weg bij ${String(g.naam)}; het blijft bestaan voor andere doelgroepen`}
                            onClick={() => prog.zetBlok(g, dd, tb, false)}>
                            Weghalen
                          </button>
                        ) : undefined}
                      />
                    )}
                    {krijgt && eigen && vreemd.length > 0 && (
                      <div className="tb-anders d-klein">
                        <span>Ook in dit moment, voor andere doelgroepen:</span>
                        {vreemd.map((tb) => (
                          <span key={String(tb.tijdsblok_id)}>
                            {String(tb.naam)} {String(tb.start_uur)} <Pillen ids={prog.voorBlok(tb)} doelgroepen={doelgroepen} />
                            {gemeen.kanSchrijven && (
                              <button type="button" className="d-link" disabled={prog.bezig} onClick={() => prog.zetBlok(g, dd, tb, true)}>
                                + ook voor {String(g.naam)}
                              </button>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          );
        })}
      </div>
    </>
  );
}

/** Alles / een eigen keuze / zelfde als een andere doelgroep. Bewaart meteen. */
function ModusKeuze({ doelgroep, anderen, gemeen, onKlaar }: { doelgroep: Rij; anderen: Rij[]; gemeen: Gemeen; onKlaar: () => void }) {
  const modus = String(doelgroep.momenten_modus ?? 'alle');
  // Volgen gaat maar één stap diep: een doelgroep die zelf een andere volgt, kan je niet volgen.
  const kandidaten = anderen.filter((x) => x.momenten_modus !== 'volgt');
  const [volgt, setVolgt] = useState(String(doelgroep.volgt_doelgroep_id ?? kandidaten[0]?.doelgroep_id ?? ''));
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState('');
  const naam = String(doelgroep.naam);
  const uit = !gemeen.kanSchrijven || bezig;

  const zet = async (m: string, doel: string | null) => {
    setBezig(true);
    setFout('');
    try {
      await instellingenApi.wijzig('doelgroep', String(doelgroep.doelgroep_id), { momenten_modus: m, volgt_doelgroep_id: m === 'volgt' ? doel : null });
      onKlaar();
    } catch (e) {
      setFout(foutTekst(e));
    } finally {
      setBezig(false);
    }
  };

  return (
    <fieldset className="dg-wijze" style={{ border: 'none', padding: 0, margin: '0 0 8px' }}>
      <legend><strong>Welke momenten en tijdsblokken krijgt {naam}?</strong></legend>
      <label className="d-keuze">
        <input type="radio" name="tb-modus" checked={modus === 'alle'} disabled={uit} onChange={() => zet('alle', null)} />
        Alles: alle momenten en alle tijdsblokken (ook wat je later toevoegt)
      </label>
      <label className="d-keuze">
        <input type="radio" name="tb-modus" checked={modus === 'eigen'} disabled={uit} onChange={() => zet('eigen', null)} />
        Een eigen keuze <span className="d-klein">(vink hieronder de momenten aan, en stel per moment de tijdsblokken in)</span>
      </label>
      <label className="d-keuze">
        <input type="radio" name="tb-modus" checked={modus === 'volgt'} disabled={uit || !kandidaten.length} onChange={() => volgt && zet('volgt', volgt)} />
        Zelfde als
        <select aria-label={`${naam} volgt`} value={volgt} disabled={uit || !kandidaten.length}
          onChange={(e) => { setVolgt(e.target.value); if (modus === 'volgt') zet('volgt', e.target.value); }}>
          {kandidaten.map((x) => <option key={String(x.doelgroep_id)} value={String(x.doelgroep_id)}>{String(x.naam)}</option>)}
        </select>
      </label>
      {fout && <Melding soort="fout">{fout}</Melding>}
    </fieldset>
  );
}
