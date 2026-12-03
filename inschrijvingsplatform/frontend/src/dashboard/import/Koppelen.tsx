import { useEffect, useState } from 'react';
import { schoolLabel } from '../../components/SchoolKiezer';
import { api } from '../../services/api';
import type { PersoonControle } from '../../services/beheerApi';
import type { School } from '../../types';
import { koppelSchool, type Suggestie, type Zekerheid } from './importlogica';
import { Melding } from '../ui';
import { stelNaamVoor, type Naam } from './namen';
import { ZoekKies } from '../ZoekKies';

/** Stappen die elke import van leerlingen deelt: scholen koppelen aan de officiële lijst, en kinderen nakijken. */

export const ANDERE = 'andere';

export interface SchoolKeuze { tekst: string; aantal: number; zekerheid: Zekerheid; suggesties: Suggestie[]; keuze: string }

/** De officiële scholenlijst, alfabetisch. */
export function useScholen(onFout: (melding: unknown) => void): School[] {
  const [scholen, setScholen] = useState<School[]>([]);
  useEffect(() => {
    api.haalScholen().then((s) => setScholen([...s].sort((a, b) => schoolLabel(a).localeCompare(schoolLabel(b), 'nl')))).catch(onFout);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return scholen;
}

/** Unieke schoolnamen (met hun aantal) gekoppeld aan de lijst: zeker en twijfel = beste voorstel gekozen (twijfel: nakijken), niet gevonden = "niet in de lijst". */
export function maakSchoolKeuzes(waarden: string[], scholen: School[]): SchoolKeuze[] {
  const tel = new Map<string, number>();
  for (const w of waarden) {
    const t = w.trim();
    if (t) tel.set(t, (tel.get(t) ?? 0) + 1);
  }
  return [...tel].sort((a, b) => b[1] - a[1]).map(([tekst, aantal]) => {
    const { zekerheid, suggesties } = koppelSchool(tekst, scholen);
    return { tekst, aantal, zekerheid, suggesties, keuze: zekerheid === 'geen' ? ANDERE : suggesties[0].school.id };
  });
}

/** schoolId en schoolAndere voor de tekst uit het bestand. */
export function schoolVan(keuzes: SchoolKeuze[], tekst: string) {
  const t = tekst.trim();
  const keuze = t ? keuzes.find((k) => k.tekst === t)?.keuze : undefined;
  return { schoolId: keuze && keuze !== ANDERE ? keuze : null, schoolAndere: keuze === ANDERE ? t : null };
}

export function ScholenKoppelen({ keuzes, scholen, onWijzig }: { keuzes: SchoolKeuze[]; scholen: School[]; onWijzig: (k: SchoolKeuze[]) => void }) {
  const [enkelNakijken, setEnkelNakijken] = useState(true);
  const open = keuzes.filter((k) => !k.keuze).length;
  const zichtbaar = enkelNakijken ? keuzes.filter((k) => k.zekerheid !== 'zeker') : keuzes;
  return (
    <>
      <p className="d-klein">
        {keuzes.filter((k) => k.zekerheid === 'zeker').length} zeker gekoppeld, {keuzes.filter((k) => k.zekerheid === 'twijfel').length} twijfel (beste voorstel gekozen: kijk na en pas aan als het niet klopt),{' '}
        {keuzes.filter((k) => k.zekerheid === 'geen').length} niet gevonden (staan op "niet in de lijst").{' '}
        {open > 0 && <strong className="d-nee">Nog {open} te kiezen.</strong>}
      </p>
      <label className="d-klein">
        <input type="checkbox" checked={enkelNakijken} onChange={(e) => setEnkelNakijken(e.target.checked)} /> Enkel twijfels en niet gevonden
      </label>
      <div className="d-tabelvak">
        <table className="d-tabel d-tabel--compact">
          <thead><tr><th>In het bestand</th><th className="getal">Rijen</th><th>Zekerheid</th><th>School in de lijst</th></tr></thead>
          <tbody>
            {zichtbaar.map((k) => (
              <tr key={k.tekst}>
                <td>{k.tekst}</td>
                <td className="getal">{k.aantal}</td>
                <td><span className={`d-badge d-badge--${k.zekerheid === 'zeker' ? 'gepubliceerd' : k.zekerheid === 'twijfel' ? 'concept' : 'gesloten'}`}>{k.zekerheid}</span></td>
                <td>
                  <ZoekKies label={`School voor ${k.tekst}`} waarde={k.keuze} leeg="Kies…"
                    onKies={(keuze) => onWijzig(keuzes.map((x) => (x.tekst === k.tekst ? { ...x, keuze } : x)))}
                    opties={[
                      ...k.suggesties.map((s) => ({ waarde: s.school.id, label: `${schoolLabel(s.school)} – voorstel ${Math.round(s.score * 100)}%` })),
                      ...scholen.filter((s) => !k.suggesties.some((x) => x.school.id === s.id)).map((s) => ({ waarde: s.id, label: schoolLabel(s) })),
                      { waarde: ANDERE, label: 'Niet in de lijst (tekst bewaren)', vast: true },
                    ]} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/** Waarschuwing als het bestand beschadigde letters bevat (zie kapotteWoorden). */
export function KapotteTekens({ woorden }: { woorden: string[] }) {
  if (!woorden.length) return null;
  return (
    <Melding soort="let-op">
      <strong>Dit bestand is beschadigd: letters met een accent zijn verloren gegaan.</strong> Importeer liever niet, want namen komen dan fout
      in het platform (bv. "Zoë" wordt "Zo"). Exporteer het bestand opnieuw uit de bron en bewaar het niet opnieuw in een andere editor.
      Voorbeelden: <span className="pii">{woorden.slice(0, 8).join(', ')}{woorden.length > 8 && ` … (${woorden.length} in totaal)`}</span>
    </Melding>
  );
}

/** nieuweNaam: het gekozen bestaande kind krijgt deze naam; zonder blijft de bestaande naam. */
export type PersoonNakijk = PersoonControle & { keuze: string; nieuweNaam?: Naam };

/** Keuze gemaakt, en de naam volledig als die vervangen wordt. */
export const isBeslist = (p: PersoonNakijk) => !!p.keuze && (!p.nieuweNaam || (!!p.nieuweNaam.voornaam.trim() && !!p.nieuweNaam.naam.trim()));

/** Samenvatting van de nakijkstap en een keuze per twijfel (zelfde kind als … of een ander kind). */
export function KinderenNakijken({ personen, naam, naamUitBestand, onWijzig }: {
  personen: PersoonNakijk[]; naam: (rij: number) => string;
  /** Met deze functie kan je per twijfel kiezen welke naam behouden blijft. */
  naamUitBestand?: (rij: number) => Naam;
  onWijzig: (p: PersoonNakijk[]) => void;
}) {
  const zet = (rij: number, deel: Partial<PersoonNakijk>) => onWijzig(personen.map((x, j) => (j === rij ? { ...x, ...deel } : x)));
  const voorstel = (rij: number, keuze: string) => {
    const k = personen[rij].kandidaten.find((x) => x.id === keuze);
    return k && naamUitBestand && !keuze.startsWith('rij:') ? stelNaamVoor({ voornaam: k.voornaam, naam: k.familienaam }, naamUitBestand(rij)) : null;
  };
  // Ontbreken bij het bestaande kind enkel letters met een accent, dan staat de naam uit het bestand al gekozen.
  const kies = (rij: number, keuze: string) => {
    const v = voorstel(rij, keuze);
    zet(rij, { keuze, nieuweNaam: v?.accentVerloren ? v.voorstel : undefined });
  };
  const open = personen.filter((p) => p.status === 'twijfel' && !isBeslist(p)).length;
  const aantal = (f: (p: PersoonNakijk) => boolean) => personen.filter(f).length;
  return (
    <>
      <p className="d-klein">
        {aantal((p) => p.contact === 'nieuw')} rij(en) met een nieuw gezin, {aantal((p) => p.contact === 'bestaand')} met een bekend gezin
        {personen.some((p) => p.contact === 'geen') && `, ${aantal((p) => p.contact === 'geen')} zonder geldig e-mailadres of zonder moment (niet te koppelen)`} ·{' '}
        {aantal((p) => p.status === 'zelfde')} kind(eren) herkend, {aantal((p) => p.status === 'nieuw')} nieuw, {aantal((p) => p.status === 'twijfel')} twijfel.{' '}
        {open > 0 && <strong className="d-nee">Nog {open} te kiezen.</strong>}
      </p>
      {personen.some((p) => p.status === 'twijfel') && (
        <div className="d-tabelvak">
          <table className="d-tabel d-tabel--compact">
            <thead><tr><th className="getal">Rij</th><th>Kind in het bestand</th><th>Lijkt op</th>{naamUitBestand && <th>Welke naam blijft</th>}</tr></thead>
            <tbody>
              {personen.map((p, i) => p.status !== 'twijfel' ? null : (
                <tr key={i}>
                  <td className="getal">{i + 1}</td>
                  <td className="pii">{naam(i)}</td>
                  <td>
                    <select aria-label={`Rij ${i + 1}`} value={p.keuze} onChange={(e) => kies(i, e.target.value)}>
                      <option value="">Kies…</option>
                      {p.kandidaten.map((k) => (
                        <option key={k.id} value={k.id}>
                          Zelfde kind als {k.naam}{k.id.startsWith('rij:') ? ` (rij ${Number(k.id.slice(4)) + 1} van dit bestand)` : ''}
                        </option>
                      ))}
                      <option value="nieuw">Een ander kind (broer of zus)</option>
                    </select>
                  </td>
                  {naamUitBestand && (
                    <td className="pii">
                      {voorstel(i, p.keuze) && (
                        <span className="naamkeuze">
                          <select aria-label={`Welke naam blijft, rij ${i + 1}`} value={p.nieuweNaam ? 'bestand' : 'bestaand'}
                            onChange={(e) => zet(i, { nieuweNaam: e.target.value === 'bestand' ? voorstel(i, p.keuze)!.voorstel : undefined })}>
                            <option value="bestaand">Bestaande naam (rechts)</option>
                            <option value="bestand">Naam uit het bestand (links)</option>
                          </select>
                          {p.nieuweNaam && (
                            <>
                              <input aria-label={`Voornaam, rij ${i + 1}`} placeholder="Voornaam" maxLength={100} value={p.nieuweNaam.voornaam}
                                onChange={(e) => zet(i, { nieuweNaam: { ...p.nieuweNaam!, voornaam: e.target.value } })} />
                              <input aria-label={`Naam, rij ${i + 1}`} placeholder="Naam" maxLength={100} value={p.nieuweNaam.naam}
                                onChange={(e) => zet(i, { nieuweNaam: { ...p.nieuweNaam!, naam: e.target.value } })} />
                            </>
                          )}
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
