import { useMemo, useState, type ReactNode } from 'react';
import { foutTekst } from '../ui';
import { bewaarProgramma, probleemMet, programmas, type Selectie } from './programma';
import type { Rij } from './velden';

/**
 * De kolom "Doelgroepen" in de tabellen met tijdsblokken: per tijdsblok een vinkje per doelgroep.
 *
 * Het is een andere voorstelling van het rooster Programma's: beide lezen en schrijven het programma van de
 * doelgroep (programma.ts). Een vinkje bewaart meteen — het hoort niet bij de bewaarbalk bovenaan, want het
 * wijzigt de doelgroep, niet het tijdsblok. De doelgroep komt daarbij op "Een eigen keuze" te staan.
 */
export function useBlokDoelgroepen({ doelgroepen, dagen, selecties, kanSchrijven, onKlaar }: {
  doelgroepen: Rij[];
  dagen: Rij[];
  selecties: Record<string, Selectie>;
  kanSchrijven: boolean;
  onKlaar: () => void;
}) {
  const huidig = useMemo(() => programmas(doelgroepen, dagen, selecties), [doelgroepen, dagen, selecties]);
  // Eén wijziging tegelijk: elke klik rekent verder op wat er bewaard is.
  const [bezig, setBezig] = useState<string | null>(null);
  const [fout, setFout] = useState('');

  const wissel = async (g: Rij, dd: Rij, tb: Rij) => {
    const gid = String(g.doelgroep_id);
    const p = { momenten: new Set(huidig[gid].momenten), blokken: new Set(huidig[gid].blokken) };
    const id = String(tb.tijdsblok_id);
    if (!p.blokken.delete(id)) {
      p.blokken.add(id);
      p.momenten.add(String(dd.dagdeel_id));
    }
    const probleem = probleemMet(String(g.naam), p, dagen);
    if (probleem) {
      setFout(probleem);
      return;
    }
    setBezig(`${gid}:${id}`);
    setFout('');
    try {
      await bewaarProgramma(gid, p);
      onKlaar();
    } catch (e) {
      setFout(foutTekst(e));
    } finally {
      setBezig(null);
    }
  };

  const cel = (dd: Rij) => (tb: Rij): ReactNode => (
    <span className="bd-groepen">
      {doelgroepen.map((g) => {
        const gid = String(g.doelgroep_id);
        const aan = huidig[gid]?.blokken.has(String(tb.tijdsblok_id)) ?? false;
        return (
          <label key={gid} className="d-keuze" title={aan ? `${g.naam} ziet dit tijdsblok` : `${g.naam} ziet dit tijdsblok niet`}>
            <input
              type="checkbox"
              checked={aan}
              disabled={!kanSchrijven || bezig !== null}
              aria-label={`${String(tb.naam)} voor ${String(g.naam)}`}
              onChange={() => wissel(g, dd, tb)}
            />
            {String(g.naam)}
          </label>
        );
      })}
    </span>
  );

  return { cel, fout, wisFout: () => setFout(''), bezig: bezig !== null };
}
