import { MomentKiezer } from './MomentKiezer';
import { SessieKiezer } from './SessieKiezer';
import { Keuzerondjes, Tekstveld } from './Velden';
import type { Doelgroep, Evenement } from '../types';

/** Een extra persoon bij een doelgroep met "extra personen inschrijven": eigen gegevens, moment en lesjes. */
export interface ExtraPersoon {
  voornaam: string;
  naam: string;
  leerjaar: string;
  dagdelen: string[];
  keuzes: Record<string, string>;
}

export const LEGE_PERSOON: ExtraPersoon = { voornaam: '', naam: '', leerjaar: '', dagdelen: [], keuzes: {} };

export const STANDAARD_AANTAL_HULP =
  'Tel hier enkel de bezoekers die meekomen, zoals ouders, broers of zussen. Niet het kind of de kinderen die zich inschrijven.';

const hoofdletter = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Hoeveel extra bezoekers komen er mee? Zij nemen een plaats in, maar krijgen geen eigen inschrijving. */
export function AantalVeld({ groep, waarde, onWijzig, id }: { groep: Doelgroep; waarde: number; onWijzig: (n: number) => void; id: string }) {
  const max = groep.personenMax ?? 3;
  const hulpId = `${id}-hulp`;
  return (
    <div className="veld">
      <label htmlFor={id}>Hoeveel bezoekers komen er mee?</label>
      <p className="hulp" id={hulpId}>{groep.personenHulp || STANDAARD_AANTAL_HULP}</p>
      <select id={id} value={waarde} aria-describedby={hulpId} onChange={(e) => onWijzig(Number(e.target.value))}>
        {Array.from({ length: max + 1 }, (_, n) => (
          <option key={n} value={n}>{n === 0 ? 'Niemand, ik kom alleen' : n}</option>
        ))}
      </select>
    </div>
  );
}

interface Props {
  evenement: Evenement;
  groep: Doelgroep;
  personen: ExtraPersoon[];
  onWijzig: (lijst: ExtraPersoon[]) => void;
  /** Fouten per veld, met de sleutel `extra-<nr>-<veld>` (voornaam, naam, dagdelen of een tijdsblok-id). */
  fouten: Record<string, string>;
  leerling: boolean;
}

/** Extra personen toevoegen: elk met voornaam, naam, (leerjaar), moment en lesjes. Elk krijgt een eigen bevestiging. */
export function ExtraPersonen({ evenement, groep, personen, onWijzig, fouten, leerling }: Props) {
  const noemer = groep.personenNoemer?.trim() || 'persoon';
  const max = groep.personenMax ?? 3;
  const zet = (i: number, deel: Partial<ExtraPersoon>) => onWijzig(personen.map((p, j) => (j === i ? { ...p, ...deel } : p)));

  return (
    <div className="extra-personen">
      {personen.map((p, i) => {
        const pre = `extra-${i}-`;
        // De fouten van deze persoon, onder de naam die SessieKiezer verwacht (het tijdsblok-id).
        const eigenFouten = Object.fromEntries(Object.entries(fouten).filter(([k]) => k.startsWith(pre)).map(([k, v]) => [k.slice(pre.length), v]));
        return (
          <section key={i} className="extra-persoon" aria-label={`${hoofdletter(noemer)} ${i + 2}`}>
            <h3 className="groepstitel">{hoofdletter(noemer)} {i + 2}</h3>
            <div className="rij">
              <Tekstveld id={`veld-${pre}voornaam`} label="Voornaam" verplicht autoComplete="off" waarde={p.voornaam}
                onWijzig={(v) => zet(i, { voornaam: v })} fout={fouten[`${pre}voornaam`]} />
              <Tekstveld id={`veld-${pre}naam`} label="Naam" verplicht autoComplete="off" waarde={p.naam}
                onWijzig={(v) => zet(i, { naam: v })} fout={fouten[`${pre}naam`]} />
            </div>
            {leerling && evenement.leerjaarOpties.length > 0 && (
              <Keuzerondjes id={`veld-${pre}leerjaar`} legende="Huidig leerjaar" naam={`${pre}leerjaar`}
                opties={evenement.leerjaarOpties.map((o) => ({ waarde: o, label: o }))}
                waarde={p.leerjaar} onWijzig={(v) => zet(i, { leerjaar: v })} />
            )}
            <MomentKiezer evenement={evenement} gekozen={p.dagdelen} fout={fouten[`${pre}dagdelen`]} doelgroepId={groep.id} prefix={pre}
              toonSessiekeuzeInfo={groep.sessiekeuze} onWijzig={(d) => zet(i, { dagdelen: d })} />
            {groep.sessiekeuze && evenement.dagen.flatMap((dag) =>
              dag.dagdelen.filter((dd) => p.dagdelen.includes(dd.id)).map((dd) => (
                <SessieKiezer key={dd.id} dagNaam={dag.naam} dagdeel={dd} doelgroepId={groep.id} prefix={pre} geenKeuzeTekst={evenement.teksten?.geen_keuze}
                  sessiekeuze={dag.sessiekeuzeOpen} keuzes={p.keuzes} fouten={eigenFouten}
                  onKies={(tb, s) => zet(i, { keuzes: { ...p.keuzes, [tb]: s } })} />
              )),
            )}
            <div className="knoppen knoppen--links">
              <button type="button" className="knop knop--secundair" onClick={() => onWijzig(personen.filter((_, j) => j !== i))}>
                {hoofdletter(noemer)} {i + 2} verwijderen
              </button>
            </div>
          </section>
        );
      })}
      {personen.length < max ? (
        <div className="knoppen knoppen--links">
          <button type="button" className="knop knop--secundair" onClick={() => onWijzig([...personen, LEGE_PERSOON])}>
            + Nog een {noemer} toevoegen
          </button>
        </div>
      ) : (
        <p className="info info--klein">Je kan maximaal {max} extra {noemer === 'persoon' ? 'personen' : `${noemer}en`.replace('kinden', 'kinderen')} toevoegen.</p>
      )}
    </div>
  );
}
