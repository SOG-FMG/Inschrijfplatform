import { useCallback, useEffect, useMemo, useState } from 'react';
import { schoolLabel } from '../components/SchoolKiezer';
import { zoekvorm } from '../components/zoeken';
import { beheerApi, type ImportLijst, type LijstVoorinschrijving } from '../services/beheerApi';
import { ApiFout } from '../types';
import { NaamMetHistoriek } from './EvenementOverzicht';
import { download, maakXlsx } from './excel';
import { ANDERE, useScholen } from './import/Koppelen';
import { maakVoorstellen, type Kandidaat, type Voorstel } from './import/koppelVoorstel';
import { datumTijd, foutTekst, Invoer, Melding, Venster } from './ui';
import { ZoekKies } from './ZoekKies';

/**
 * Onder de statistieken van een import: de vooringeschreven kinderen (zoals in het Overzicht van een evenement), met
 * gegevens aanpassen, en "Niet gekoppeld": kinderen zonder inschrijving koppelen aan een inschrijving die niet vanzelf
 * herkend werd. Pas geladen op vraag: het zijn persoonsgegevens.
 */

type Tab = 'lijst' | 'koppelen';
const naamVan = (p: { voornaam: string; familienaam: string }) => [p.voornaam, p.familienaam].filter(Boolean).join(' ') || '(zonder naam)';
const uniek = (l: (string | null)[]) => [...new Set(l.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'nl'));

export function VoorinschrijvingenLijst({ importId, titel, evenementId, naVerandering }: {
  importId: string; titel: string;
  /** Evenement van de import: verandert het, dan opnieuw laden. */
  evenementId: string | null;
  naVerandering: () => void;
}) {
  const [tab, setTab] = useState<Tab | null>(null);
  const [data, setData] = useState<ImportLijst | null>(null);
  const [fout, setFout] = useState<string | null>(null);

  const open = tab !== null;
  const laad = useCallback(() => {
    setFout(null);
    return beheerApi.voorinschrijvingenLijst(importId).then(setData).catch((e) => setFout(foutTekst(e)));
  }, [importId]);
  useEffect(() => {
    if (open) void laad();
  }, [open, laad, evenementId]);

  const gewijzigd = async () => {
    await laad();
    naVerandering();
  };
  const voorstellen = useMemo(() => (data?.evenementId ? maakVoorstellen(data.voorinschrijvingen, data.inschrijvingen, data.afgewezen) : []), [data]);

  const knop = (t: Tab, label: string) => (
    <button type="button" className={`d-knop${tab === t ? '' : ' d-knop--secundair'}`} aria-expanded={tab === t} onClick={() => setTab(tab === t ? null : t)}>{label}</button>
  );
  return (
    <div className="vl">
      <div className="d-werkbalk">
        {knop('lijst', 'Lijst van vooringeschreven kinderen')}
        {knop('koppelen', `Niet gekoppeld${data?.evenementId ? ` (${voorstellen.length})` : ''}`)}
      </div>
      {fout && <Melding soort="fout">{fout}</Melding>}
      {open && !data && !fout && <p>Laden…</p>}
      {data && tab === 'lijst' && <Lijst data={data} importId={importId} titel={titel} onGewijzigd={gewijzigd} />}
      {data && tab === 'koppelen' && (data.evenementId
        ? <NietGekoppeld voorstellen={voorstellen} importId={importId} onGewijzigd={gewijzigd} />
        : <Melding soort="let-op">Kies eerst bij <strong>Hoort bij evenement</strong> de infodagen waarmee vergeleken moet worden.</Melding>)}
    </div>
  );
}

// ---------------------------------------------------------------------------
// De lijst
// ---------------------------------------------------------------------------

function Lijst({ data, importId, titel, onGewijzigd }: { data: ImportLijst; importId: string; titel: string; onGewijzigd: () => Promise<void> }) {
  const [zoek, setZoek] = useState('');
  const [school, setSchool] = useState('');
  const [klas, setKlas] = useState('');
  const [status, setStatus] = useState('');
  const [aanpassen, setAanpassen] = useState<LijstVoorinschrijving | null>(null);
  const [fout, setFout] = useState<string | null>(null);
  const alle = data.voorinschrijvingen;
  const woorden = zoekvorm(zoek).split(/\s+/).filter(Boolean);
  const rijen = alle.filter((v) => {
    const t = zoekvorm([naamVan(v), v.ouder, v.email, v.telefoon, v.school].filter(Boolean).join(' '));
    return woorden.every((w) => t.includes(w)) && (!school || v.school === school) && (!klas || v.klas === klas)
      && (!status || (status === 'ja') === !!v.deelnemerId);
  });
  const ingeschreven = (v: LijstVoorinschrijving) => (!data.evenementId ? '—' : v.deelnemerId ? (v.handmatig ? 'ja (gekoppeld)' : 'ja') : 'nee');

  const los = async (v: LijstVoorinschrijving) => {
    if (!confirm(`De koppeling van ${naamVan(v)} met een inschrijving ongedaan maken?`)) return;
    setFout(null);
    try {
      await beheerApi.koppelVoorinschrijvingen(importId, [{ id: v.id, deelnemerId: v.deelnemerId!, soort: 'los' }]);
      await onGewijzigd();
    } catch (e) {
      setFout(foutTekst(e));
    }
  };
  const excel = () => {
    const kop = ['Naam', 'Voorinschrijving op', 'School', 'Klas', 'Info voor', 'Ouder', 'E-mailadres', 'Telefoon', 'Opmerkingen', 'Ingeschreven voor de infodag'];
    download(
      maakXlsx([{
        naam: 'Voorinschrijvingen',
        rijen: [
          kop.map((v) => ({ v, vet: true })),
          ...rijen.map((v) => [naamVan(v), datumTijd(v.ingediendOp), v.school, v.klas ?? '', v.schooljaar ?? '', v.ouder ?? '', v.email ?? '', v.telefoon ?? '', v.opmerkingen ?? '', ingeschreven(v)]),
        ],
        breedtes: kop.map((k, i) => (i === 0 ? 30 : Math.max(12, k.length + 2))),
      }]),
      `${titel} - lijst.xlsx`.replace(/[\\/:*?"<>|]/g, '-'),
    );
  };

  return (
    <>
      <div className="d-werkbalk">
        <input type="search" placeholder="Zoeken op kind, e-mail, telefoon of school…" aria-label="Zoeken" value={zoek} onChange={(e) => setZoek(e.target.value)} />
        <ZoekKies label="School" leeg="School: alle" waarde={school} opties={uniek(alle.map((v) => v.school)).map((s) => ({ waarde: s, label: s }))} onKies={setSchool} />
        <select aria-label="Klas" value={klas} onChange={(e) => setKlas(e.target.value)}>
          <option value="">Klas: alle</option>
          {uniek(alle.map((v) => v.klas)).map((k) => <option key={k} value={k}>{k}</option>)}
        </select>
        {data.evenementId && (
          <select aria-label="Ingeschreven" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">Ingeschreven: alle</option>
            <option value="ja">Ingeschreven</option>
            <option value="nee">Niet ingeschreven</option>
          </select>
        )}
        <button type="button" className="d-knop d-knop--secundair" onClick={excel}>Excel</button>
      </div>
      {fout && <Melding soort="fout">{fout}</Melding>}
      <p className="d-klein">{rijen.length} rij(en). Ga met de muis over een naam (of tab ernaar) voor de historiek en broers of zussen.</p>
      <div className="d-tabelvak">
        <table className="d-tabel d-tabel--compact">
          <thead><tr><th>Naam</th><th>Voorinschrijving op</th><th>School</th><th>Klas</th><th>Info voor</th><th>Contact</th><th>Ingeschreven voor de infodag</th><th>Acties</th></tr></thead>
          <tbody>
            {rijen.map((v) => (
              <tr key={v.id}>
                <td><NaamMetHistoriek naam={naamVan(v)} persoonId={v.persoonId} data={data} evenementId={data.evenementId ?? ''} /></td>
                <td>{datumTijd(v.ingediendOp)}</td>
                <td>{v.school || '—'}</td>
                <td>{v.klas ?? '—'}</td>
                <td>{v.schooljaar ?? '—'}</td>
                <td className="pii">{v.ouder && <div>{v.ouder}</div>}{v.email ?? '—'}{v.telefoon && <div className="d-klein">{v.telefoon}</div>}</td>
                <td>{ingeschreven(v)}</td>
                <td className="d-acties">
                  <button type="button" className="d-link" onClick={() => setAanpassen(v)}>Gegevens aanpassen</button>
                  {v.handmatig && <button type="button" className="d-link" onClick={() => los(v)}>Loskoppelen</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {aanpassen && (
        <Aanpassen v={aanpassen} klassen={uniek(alle.map((x) => x.klas))} onSluit={() => setAanpassen(null)}
          onBewaard={() => { setAanpassen(null); void onGewijzigd(); }} />
      )}
    </>
  );
}

function Aanpassen({ v, klassen, onSluit, onBewaard }: { v: LijstVoorinschrijving; klassen: string[]; onSluit: () => void; onBewaard: () => void }) {
  const [w, setW] = useState({
    voornaam: v.voornaam, familienaam: v.familienaam, email: v.email ?? '', telefoon: v.telefoon ?? '', klas: v.klas ?? '', schooljaar: v.schooljaar ?? '',
    opmerkingen: v.opmerkingen ?? '', school: v.schoolId ?? (v.schoolAndere ? ANDERE : ''), schoolAndere: v.schoolAndere ?? '',
  });
  const [fouten, setFouten] = useState<Record<string, string>>({});
  const [fout, setFout] = useState<string | null>(null);
  const [bezig, setBezig] = useState(false);
  const scholen = useScholen((e) => setFout(foutTekst(e)));
  const zet = (veld: keyof typeof w) => (waarde: string) => setW((oud) => ({ ...oud, [veld]: waarde }));
  const bewaar = async () => {
    setBezig(true);
    setFout(null);
    setFouten({});
    try {
      const { school, schoolAndere, ...rest } = w;
      await beheerApi.wijzigVoorinschrijving(v.id, { ...rest, schoolId: school && school !== ANDERE ? school : null, schoolAndere: school === ANDERE ? schoolAndere : null });
      onBewaard();
    } catch (e) {
      if (e instanceof ApiFout && e.velden) setFouten(e.velden);
      setFout(foutTekst(e));
      setBezig(false);
    }
  };
  return (
    <Venster titel={`Voorinschrijving van ${naamVan(v)}`} onSluit={onSluit}>
      <form onSubmit={(e) => { e.preventDefault(); void bewaar(); }} noValidate>
        {fout && <Melding soort="fout">{fout}</Melding>}
        <Invoer label="Voornaam kind" waarde={w.voornaam} onWijzig={zet('voornaam')} fout={fouten.voornaam} />
        <Invoer label="Naam kind" waarde={w.familienaam} onWijzig={zet('familienaam')} fout={fouten.familienaam} />
        <Invoer label="E-mailadres" type="email" waarde={w.email} onWijzig={zet('email')} fout={fouten.email}
          hulp="Een ander adres verplaatst deze voorinschrijving naar dat gezin. Uitnodigingen naar het oude adres vervallen." />
        <Invoer label="Telefoon" waarde={w.telefoon} onWijzig={zet('telefoon')} fout={fouten.telefoon} hulp="Geldt voor het hele gezin. Leeg laten wist het bestaande nummer niet." />
        <div className="d-veld">
          <label>School</label>
          <ZoekKies label="School" leeg="(niet ingevuld)" waarde={w.school} onKies={zet('school')}
            opties={[...scholen.map((s) => ({ waarde: s.id, label: schoolLabel(s) })), { waarde: ANDERE, label: 'Niet in de lijst', vast: true }]} />
        </div>
        {w.school === ANDERE && <Invoer label="Naam van de school" waarde={w.schoolAndere} onWijzig={zet('schoolAndere')} />}
        <div className="d-veld">
          <label htmlFor="vl-klas">Klas</label>
          <input id="vl-klas" list="vl-klassen" value={w.klas} onChange={(e) => zet('klas')(e.target.value)} />
          <datalist id="vl-klassen">{klassen.map((k) => <option key={k} value={k} />)}</datalist>
        </div>
        <Invoer label="Info voor (schooljaar)" waarde={w.schooljaar} onWijzig={zet('schooljaar')} />
        <div className="d-veld">
          <label htmlFor="vl-opm">Opmerkingen</label>
          <textarea id="vl-opm" rows={3} value={w.opmerkingen} onChange={(e) => zet('opmerkingen')(e.target.value)} />
        </div>
        <p className="d-klein">Een inschrijving voor de infodag pas je aan in het Overzicht van het evenement; die verandert hier niet mee.</p>
        <div className="d-knoppen">
          <button type="button" className="d-knop d-knop--secundair" onClick={onSluit}>Annuleren</button>
          <button type="submit" className="d-knop" disabled={bezig}>{bezig ? 'Bewaren…' : 'Bewaren'}</button>
        </div>
      </form>
    </Venster>
  );
}

// ---------------------------------------------------------------------------
// Niet gekoppeld
// ---------------------------------------------------------------------------

function Overeenkomst({ k }: { k: Kandidaat }) {
  const delen = [k.zelfdeAdres && 'zelfde e-mailadres', k.zelfdeTelefoon && 'zelfde telefoon', k.zelfdeSchool && 'zelfde school', k.zelfdeKlas && 'zelfde klas'].filter(Boolean);
  return (
    <>
      <span className={`d-badge d-badge--${k.procent >= 85 ? 'gepubliceerd' : k.procent >= 65 ? 'concept' : 'gearchiveerd'}`}>{k.procent}%</span>
      {delen.length > 0 && <div className="d-klein">{delen.join(' · ')}</div>}
    </>
  );
}

function NietGekoppeld({ voorstellen, importId, onGewijzigd }: { voorstellen: Voorstel[]; importId: string; onGewijzigd: () => Promise<void> }) {
  /** Eigen keuzes ('' = nog niet koppelen); zonder keuze geldt het voorstel als dat zeker is. */
  const [eigen, setEigen] = useState<Record<string, string>>({});
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  const met = voorstellen.filter((x) => x.kandidaten.length);
  const zonder = voorstellen.filter((x) => !x.kandidaten.length);
  const keuze = ({ v, kandidaten, zeker }: Voorstel) => {
    const e = eigen[v.id];
    if (e === '' || (e && kandidaten.some((k) => k.d.id === e))) return e;
    return zeker ? kandidaten[0].d.id : '';
  };
  const keuzes = met.map((x) => ({ id: x.v.id, deelnemerId: keuze(x) })).filter((k) => k.deelnemerId);
  const aantal = (d: string) => keuzes.filter((k) => k.deelnemerId === d).length;
  const dubbel = keuzes.some((k) => aantal(k.deelnemerId) > 1);
  const kies = (id: string, d: string) => setEigen((oud) => ({ ...oud, [id]: d }));

  const bewaar = async (lijst: { id: string; deelnemerId: string; soort: 'zelfde' | 'ander' }[]) => {
    setBezig(true);
    setFout(null);
    try {
      await beheerApi.koppelVoorinschrijvingen(importId, lijst);
      await onGewijzigd();
    } catch (e) {
      setFout(foutTekst(e));
    } finally {
      setBezig(false);
    }
  };

  if (!voorstellen.length) return <Melding soort="ok">Alle kinderen zijn gekoppeld aan een inschrijving.</Melding>;
  return (
    <>
      <p className="d-klein">
        {voorstellen.length} kind(eren) zonder inschrijving: <strong>{met.length}</strong> met een mogelijke inschrijving, {zonder.length} zonder.
        Vergeleken met alle actieve inschrijvingen van het evenement: eerst hetzelfde e-mailadres, dan gelijkende namen.
        Wat zo goed als zeker is, staat al aangeduid; er wordt pas gekoppeld met de knop onderaan.
      </p>
      {fout && <Melding soort="fout">{fout}</Melding>}
      {met.length > 0 && (
        <>
          <div className="d-tabelvak">
            <table className="d-tabel d-tabel--compact vl-koppel">
              <thead><tr><th>Voorinschrijving</th><th>Zelfde kind als deze inschrijving</th><th>Overeenkomst</th><th>Acties</th></tr></thead>
              {met.map((x) => (
                <tbody key={x.v.id}>
                  {x.kandidaten.map((k, i) => (
                    <tr key={k.d.id}>
                      {i === 0 && (
                        <td rowSpan={x.kandidaten.length + 1}>
                          <strong className="pii">{naamVan(x.v)}</strong>
                          <div className="d-klein pii">{x.v.email}</div>
                          <div className="d-klein">{[x.v.school, x.v.klas].filter(Boolean).join(' · ')}</div>
                        </td>
                      )}
                      <td>
                        <label className="d-keuze">
                          <input type="radio" name={`vl-${x.v.id}`} checked={keuze(x) === k.d.id} onChange={() => kies(x.v.id, k.d.id)} />
                          <span>
                            <strong className="pii">{naamVan(k.d)}</strong>
                            <span className="d-klein pii"><br />{[k.d.email, k.d.ouder].filter(Boolean).join(' · ')}</span>
                            <span className="d-klein"><br />{[k.d.school, k.d.klas].filter(Boolean).join(' · ')}</span>
                          </span>
                        </label>
                        {keuze(x) === k.d.id && aantal(k.d.id) > 1 && <p className="d-nee d-klein">Ook gekozen bij een ander kind.</p>}
                      </td>
                      <td><Overeenkomst k={k} /></td>
                      <td><button type="button" className="d-link" disabled={bezig} title="Dit voorstel niet meer tonen" onClick={() => bewaar([{ id: x.v.id, deelnemerId: k.d.id, soort: 'ander' }])}>Ander kind</button></td>
                    </tr>
                  ))}
                  <tr>
                    <td colSpan={3}>
                      <label className="d-keuze d-klein">
                        <input type="radio" name={`vl-${x.v.id}`} checked={!keuze(x)} onChange={() => kies(x.v.id, '')} /> Nog niet koppelen
                      </label>
                    </td>
                  </tr>
                </tbody>
              ))}
            </table>
          </div>
          <div className="d-knoppen d-knoppen--links vl-bewaar">
            <button type="button" className="d-knop" disabled={bezig || !keuzes.length || dubbel} onClick={() => bewaar(keuzes.map((k) => ({ ...k, soort: 'zelfde' as const })))}>
              {bezig ? 'Bezig…' : `${keuzes.length} aangeduide koppelen`}
            </button>
          </div>
        </>
      )}
      {zonder.length > 0 && (
        <details>
          <summary>Geen mogelijke inschrijving gevonden ({zonder.length})</summary>
          <ul className="d-klein">{zonder.map(({ v }) => <li key={v.id}><span className="pii">{naamVan(v)}</span>{v.school && ` · ${v.school}`}</li>)}</ul>
        </details>
      )}
    </>
  );
}
