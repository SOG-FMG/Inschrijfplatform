import { useMemo, useState } from 'react';
import { foutTekst } from '../ui';
import { bewaarProgramma, blokkenVan, momentenVan, probleemMet, programmas, type Programma, type Selectie } from './programma';
import type { Rij } from './velden';

/**
 * Het programma van elke doelgroep lezen en aanpassen: welke momenten en tijdsblokken ze krijgt.
 *
 * Gebruikt door de tabbladen Momenten (kolom Voor), Tijdsblokken (per doelgroep) en Sessies (welke tijdsblokken
 * onder een doelgroep staan). Een wijziging bewaart meteen — ze hoort niet bij de bewaarbalk bovenaan, want ze
 * wijzigt de doelgroep, niet het tijdsblok. De doelgroep komt daarbij op "Een eigen keuze" te staan.
 */
export function useProgrammas({ doelgroepen, dagen, selecties, onKlaar }: {
  doelgroepen: Rij[];
  dagen: Rij[];
  selecties: Record<string, Selectie>;
  onKlaar: () => void;
}) {
  const huidig = useMemo(() => programmas(doelgroepen, dagen, selecties), [doelgroepen, dagen, selecties]);
  // Eén wijziging tegelijk: elke klik rekent verder op wat er bewaard is.
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState('');

  const kopie = (gid: string): Programma => ({ momenten: new Set(huidig[gid]?.momenten), blokken: new Set(huidig[gid]?.blokken) });

  const bewaar = async (g: Rij, p: Programma) => {
    const probleem = probleemMet(String(g.naam), p, dagen);
    if (probleem) {
      setFout(probleem);
      return;
    }
    setBezig(true);
    setFout('');
    try {
      await bewaarProgramma(String(g.doelgroep_id), p);
      onKlaar();
    } catch (e) {
      setFout(foutTekst(e));
    } finally {
      setBezig(false);
    }
  };

  /** Een tijdsblok bij een doelgroep zetten of weghalen. Bijzetten zet ook het moment erbij. */
  const zetBlok = (g: Rij, dd: Rij, tb: Rij, aan: boolean) => {
    const p = kopie(String(g.doelgroep_id));
    const id = String(tb.tijdsblok_id);
    if (aan) {
      p.blokken.add(id);
      p.momenten.add(String(dd.dagdeel_id));
    } else {
      p.blokken.delete(id);
    }
    return bewaar(g, p);
  };

  /**
   * Een moment bij een doelgroep zetten of weghalen. Had de doelgroep nog geen eigen keuze van tijdsblokken
   * ("alle tijdsblokken"), dan krijgt ze bij een nieuw moment ook al zijn tijdsblokken, zoals voordien.
   */
  const zetMoment = (g: Rij, dd: Rij, aan: boolean) => {
    const gid = String(g.doelgroep_id);
    const p = kopie(gid);
    const id = String(dd.dagdeel_id);
    const blokken = blokkenVan(dd).map((t) => String(t.tijdsblok_id));
    if (aan) {
      p.momenten.add(id);
      if (!(selecties[gid]?.tijdsblokken.length)) blokken.forEach((b) => p.blokken.add(b));
    } else {
      p.momenten.delete(id);
      blokken.forEach((b) => p.blokken.delete(b));
    }
    return bewaar(g, p);
  };

  /** Doelgroepen (id's) die dit tijdsblok krijgen. */
  const voorBlok = (tb: Rij) => doelgroepen.map((g) => String(g.doelgroep_id)).filter((gid) => huidig[gid]?.blokken.has(String(tb.tijdsblok_id)));
  /** Doelgroepen (id's) die dit moment krijgen. */
  const voorMoment = (dd: Rij) => doelgroepen.map((g) => String(g.doelgroep_id)).filter((gid) => huidig[gid]?.momenten.has(String(dd.dagdeel_id)));

  return { huidig, zetBlok, zetMoment, voorBlok, voorMoment, fout, wisFout: () => setFout(''), bezig, momenten: momentenVan(dagen) };
}

/** "Ouders" "Kinderen", of "alle doelgroepen" / "niemand". */
export function Pillen({ ids, doelgroepen }: { ids: string[]; doelgroepen: Rij[] }) {
  if (!doelgroepen.length) return null;
  if (!ids.length) return <span className="it-pil it-pil--geen">niemand</span>;
  if (ids.length === doelgroepen.length) return <span className="it-pil it-pil--alle">alle doelgroepen</span>;
  return (
    <>
      {doelgroepen.filter((g) => ids.includes(String(g.doelgroep_id))).map((g) => (
        <span key={String(g.doelgroep_id)} className="it-pil">{String(g.naam)}</span>
      ))}
    </>
  );
}
