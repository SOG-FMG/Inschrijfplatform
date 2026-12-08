import { useMemo, useState } from 'react';
import { datum, foutTekst, Melding } from '../ui';
import { blokkenVan, bewaarProgramma, momentenVan, probleemMet, programmas, type Programma, type Selectie } from './programma';
import type { Gemeen, Rij } from './velden';

/**
 * Subtabblad "Programma's" in het tabblad Momenten: per moment een rooster met een kolom per doelgroep.
 * Wat in de kolom van een doelgroep aangevinkt staat, is haar programma op dat moment.
 *
 * Er is geen eigen tabel voor programma's: het rooster leest en schrijft dezelfde instelling als het subtabblad per
 * doelgroep (doelgroepmomenten.ts). Bewaren zet elke gewijzigde doelgroep op "Een eigen keuze", met de aangevinkte
 * momenten en tijdsblokken. Doelgroepen die je niet aanraakt, blijven zoals ze waren (ook "alle" of "zelfde als").
 */

type Staat = Record<string, Programma>;

const sleutel = (s: { momenten: Set<string>; blokken: Set<string> }) => `${[...s.momenten].sort()}|${[...s.blokken].sort()}`;

export function ProgrammaRooster({ doelgroepen, dagen, selecties, gemeen, onKlaar }: {
  doelgroepen: Rij[];
  dagen: Rij[];
  selecties: Record<string, Selectie>;
  gemeen: Gemeen;
  onKlaar: () => void;
}) {
  const momenten = useMemo(() => momentenVan(dagen), [dagen]);
  // Wat elke doelgroep nu effectief ziet (programma.ts), als beginpunt van het rooster.
  const begin = useMemo<Staat>(() => programmas(doelgroepen, dagen, selecties), [doelgroepen, dagen, selecties]);

  const [staat, setStaat] = useState<Staat>(begin);
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState('');
  const [melding, setMelding] = useState('');
  const gewijzigd = doelgroepen.map((g) => String(g.doelgroep_id)).filter((id) => sleutel(staat[id]) !== sleutel(begin[id]));
  const mag = gemeen.kanSchrijven && !bezig;

  const zet = (gid: string, maak: (s: Staat[string]) => void) => {
    setMelding('');
    setStaat((oud) => {
      const kopie = { momenten: new Set(oud[gid].momenten), blokken: new Set(oud[gid].blokken) };
      maak(kopie);
      return { ...oud, [gid]: kopie };
    });
  };
  const wisselMoment = (gid: string, dd: Rij) =>
    zet(gid, (s) => {
      const id = String(dd.dagdeel_id);
      const ids = blokkenVan(dd).map((t) => String(t.tijdsblok_id));
      if (s.momenten.delete(id)) ids.forEach((t) => s.blokken.delete(t));
      else { s.momenten.add(id); ids.forEach((t) => s.blokken.add(t)); }
    });
  const wisselBlok = (gid: string, dd: Rij, tb: Rij) =>
    zet(gid, (s) => {
      const id = String(tb.tijdsblok_id);
      if (!s.blokken.delete(id)) { s.blokken.add(id); s.momenten.add(String(dd.dagdeel_id)); }
    });

  // Een lege keuze leest in de backend als "alles". Dat mag hier niet stilletjes gebeuren.
  const problemen = gewijzigd.flatMap((gid) => {
    const g = doelgroepen.find((x) => String(x.doelgroep_id) === gid)!;
    return probleemMet(String(g.naam), staat[gid], dagen) ?? [];
  });

  const bewaar = async () => {
    setBezig(true);
    setFout('');
    setMelding('');
    try {
      for (const gid of gewijzigd) {
        await bewaarProgramma(gid, staat[gid]);
      }
      setMelding(`Bewaard (${gewijzigd.length} ${gewijzigd.length === 1 ? 'doelgroep' : 'doelgroepen'}).`);
      onKlaar();
    } catch (e) {
      setFout(foutTekst(e));
    } finally {
      setBezig(false);
    }
  };

  if (!momenten.length) return <Melding>Er zijn nog geen momenten. Maak ze eerst aan in het subtabblad <strong>Tijdsblokken</strong>.</Melding>;

  return (
    <div className="d-kaart">
      <h2>Programma's per moment</h2>
      <p className="d-klein">
        Per moment een kolom per doelgroep. Wat in de kolom van een doelgroep aangevinkt staat, is haar programma op dat moment.
        Een moment uitvinken haalt de doelgroep daar weg. Dezelfde vinkjes staan ook in de kolom <em>Doelgroepen</em> van het subtabblad Tijdsblokken;
        een nieuw tijdsblok krijgt er de doelgroepen van het laatste tijdsblok in hetzelfde moment.
        Met <em>Eén moment voor alle doelgroepen</em> (tabblad Algemeen) kiest de ouder het moment één keer en volgt elke doelgroep haar eigen programma.
      </p>
      {fout && <Melding soort="fout">{fout}</Melding>}
      {melding && <Melding soort="ok">{melding}</Melding>}

      {momenten.map(({ dag, dd }) => (
        <section key={String(dd.dagdeel_id)} className="pr-moment">
          <h3>
            {String(dag.naam)} · {String(dd.naam)} <span className="d-klein">{datum(dag.datum)} · {String(dd.start_uur)}–{String(dd.eind_uur)}</span>
          </h3>
          <div className="d-tabelvak">
            <table className="d-tabel d-tabel--compact pr-rooster">
              <thead>
                <tr>
                  <th scope="col">Tijdsblok</th>
                  {doelgroepen.map((g) => {
                    const gid = String(g.doelgroep_id);
                    return (
                      <th key={gid} scope="col">
                        <label className="d-keuze">
                          <input type="checkbox" checked={staat[gid].momenten.has(String(dd.dagdeel_id))} disabled={!mag}
                            onChange={() => wisselMoment(gid, dd)} aria-label={`${String(g.naam)} op ${String(dd.naam)}`} />
                          {String(g.naam)}
                        </label>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {blokkenVan(dd).length === 0 && (
                  <tr><td colSpan={doelgroepen.length + 1} className="d-klein">Geen tijdsblokken: wie dit moment heeft, kiest enkel het moment.</td></tr>
                )}
                {blokkenVan(dd).map((tb) => (
                  <tr key={String(tb.tijdsblok_id)}>
                    <th scope="row">
                      {String(tb.naam)} <span className="d-klein">{String(tb.start_uur)}–{String(tb.eind_uur)} · {tb.type === 'keuze' ? 'keuze' : 'vast'}{tb.zichtbaar === 0 ? ' · verborgen' : ''}</span>
                    </th>
                    {doelgroepen.map((g) => {
                      const gid = String(g.doelgroep_id);
                      return (
                        <td key={gid} className="pr-cel">
                          <input type="checkbox" checked={staat[gid].blokken.has(String(tb.tijdsblok_id))} disabled={!mag}
                            onChange={() => wisselBlok(gid, dd, tb)} aria-label={`${String(tb.naam)} voor ${String(g.naam)}`} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}

      {problemen.map((p) => <Melding key={p} soort="let-op">{p}</Melding>)}
      {gemeen.kanSchrijven && (
        <div className="d-knoppen d-knoppen--links">
          <button type="button" className="d-knop" disabled={bezig || !gewijzigd.length || problemen.length > 0} onClick={bewaar}>
            {bezig ? 'Bezig…' : gewijzigd.length ? `Bewaren (${gewijzigd.length})` : 'Niets gewijzigd'}
          </button>
          {gewijzigd.length > 0 && (
            <button type="button" className="d-knop d-knop--secundair" disabled={bezig} onClick={() => setStaat(begin)}>Ongedaan maken</button>
          )}
        </div>
      )}
    </div>
  );
}
