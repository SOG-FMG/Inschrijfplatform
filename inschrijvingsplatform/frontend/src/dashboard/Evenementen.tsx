import { useEffect, useMemo, useState } from 'react';
import { beheerApi, type EvenementKort, instellingenApi, type Profiel, type ScholenStatus } from '../services/beheerApi';
import { Bevestigingen } from './Bevestigingen';
import { isModuleActief, useInstallatie } from '../services/installatie';
import { evenementLinks } from './evenementMenu';
import { scholenVerouderd } from './scholen/Scholen';
import { datum, datumTijd, foutTekst, Invoer, Link, Melding, navigeer, STATUSNAAM, Venster } from './ui';

/** Startpagina: alle evenementen waar je toegang toe hebt, in een tabel. */
export function Evenementen({ profiel, naVerandering }: { profiel: Profiel; naVerandering: () => void }) {
  const installatie = useInstallatie();
  const [zoek, setZoek] = useState('');
  const [status, setStatus] = useState('actief');
  const [nieuw, setNieuw] = useState(false);
  const [bevestigen, setBevestigen] = useState<EvenementKort | null>(null);
  // Mails versturen vraagt schrijfrechten op het evenement; het onthaal heeft die niet (de API controleert dat ook).
  const magMailen = profiel.rol !== 'onthaal';
  // Herinnering voor wie de scholenlijst bijwerkt (Dashboard → Scholen): nooit of lang niet bijgewerkt.
  const [scholen, setScholen] = useState<ScholenStatus | null>(null);
  const magScholen = isModuleActief(installatie, 'onderwijs') && profiel.rechten.includes('onderwijs.scholen.beheren');
  useEffect(() => {
    if (magScholen) beheerApi.scholenStatus().then(setScholen).catch(() => setScholen(null));
  }, [magScholen]);

  const lijst = useMemo(() => {
    const z = zoek.trim().toLowerCase();
    return profiel.evenementen.filter(
      (e) =>
        (status === 'alle' || (status === 'actief' ? e.status !== 'gearchiveerd' : e.status === status)) &&
        (!z || e.titel.toLowerCase().includes(z) || e.slug.includes(z)),
    );
  }, [profiel.evenementen, zoek, status]);

  return (
    <>
      <header className="d-paginakop">
        <div>
          <h1>Evenementen</h1>
          <p className="d-sub">{profiel.evenementen.length} evenement(en) waar je toegang toe hebt.</p>
        </div>
        <div className="d-knoppen d-knoppen--links">
          {isModuleActief(installatie, 'historiek') && profiel.rechten.includes('historiek.importeren') && (
            <Link href="/dashboard/importeren" className="d-knop d-knop--secundair">Importeren</Link>
          )}
          {profiel.rechten.includes('evenementen.aanmaken') && (
            <button type="button" className="d-knop" onClick={() => setNieuw(true)}>+ Nieuw evenement</button>
          )}
        </div>
      </header>

      {scholenVerouderd(scholen) && (
        <Melding soort="let-op">
          De scholenlijst van het inschrijfformulier is {scholen?.laatsteUpdate ? 'al meer dan een maand niet bijgewerkt' : 'nog niet geladen'}.{' '}
          <Link href="/dashboard/scholen">Werk ze bij bij Scholen</Link>.
        </Melding>
      )}

      <div className="d-werkbalk">
        <input type="search" placeholder="Zoeken op titel…" value={zoek} onChange={(e) => setZoek(e.target.value)} aria-label="Zoeken" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="actief">Niet gearchiveerd</option>
          <option value="alle">Alle</option>
          {Object.entries(STATUSNAAM).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
      </div>

      {lijst.length === 0 ? (
        <Melding>Geen evenementen gevonden.{profiel.evenementen.length === 0 && ' Vraag een platformbeheerder om je aan een evenement te koppelen.'}</Melding>
      ) : (
        <div className="d-tabelvak">
          <table className="d-tabel">
            <thead>
              <tr>
                <th>Evenement</th>
                <th>Status</th>
                <th>Datum</th>
                <th>Inschrijven tot</th>
                <th className="getal">Ingeschreven</th>
                <th className="getal">Wachtlijst</th>
                <th>Mislukte mails</th>
                <th>Acties</th>
              </tr>
            </thead>
            <tbody>
              {lijst.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Link href={`/dashboard/evenementen/${e.id}`} className="d-titel">{e.titel}</Link>
                    <div className="d-klein">/{e.slug}</div>
                  </td>
                  <td><span className={`d-badge d-badge--${e.status}`}>{STATUSNAAM[e.status] ?? e.status}</span></td>
                  <td>{e.start === e.eind ? datum(e.start) : `${datum(e.start)} – ${datum(e.eind)}`}</td>
                  <td>{datumTijd(e.inschrijvingTot)}</td>
                  <td className="getal">{e.deelnemers}</td>
                  <td className="getal">{e.wachtlijst || '—'}</td>
                  <td>
                    {e.mailMislukt > 0 ? (
                      <>
                        <span className="d-nee" title="Zie het stappenplan: controleer de flow in Power Automate">{e.mailMislukt} mislukt</span>
                        {magMailen && (
                          <div><button type="button" className="d-link" onClick={() => setBevestigen(e)}>Opnieuw sturen…</button></div>
                        )}
                      </>
                    ) : (
                      <span className="d-klein">—</span>
                    )}
                  </td>
                  {/* Twee regels: de pagina's van het evenement, daaronder downloads, mails en het formulier (zie evenementMenu.ts). */}
                  <td className="d-acties d-acties--regels">
                    {([1, 2] as const).map((regel) => (
                      <div key={regel}>
                        {evenementLinks(e, profiel, installatie).filter((l) => l.regel === regel).map((l) =>
                          l.soort === 'pagina'
                            ? <Link key={l.href} href={l.href}>{l.label}</Link>
                            : <a key={l.href} href={l.href} {...(l.soort === 'download' ? { download: true } : { target: '_blank', rel: 'noreferrer' })}>{l.label}</a>,
                        )}
                        {regel === 2 && magMailen && <button type="button" className="d-link" onClick={() => setBevestigen(e)}>Bevestiging opnieuw</button>}
                      </div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {nieuw && <NieuwEvenement onSluit={() => setNieuw(false)} naKlaar={naVerandering} />}
      {bevestigen && (
        <Bevestigingen
          evenementId={bevestigen.id}
          titel={bevestigen.titel}
          onSluit={() => {
            setBevestigen(null);
            naVerandering(); // het aantal mislukte mails bijwerken
          }}
        />
      )}
    </>
  );
}

const maakSlug = (t: string) =>
  t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80);

function NieuwEvenement({ onSluit, naKlaar }: { onSluit: () => void; naKlaar: () => void }) {
  const [w, setW] = useState({ titel: '', slug: '', start_datum: '', eind_datum: '' });
  const [slugAangepast, setSlugAangepast] = useState(false);
  const [fout, setFout] = useState<string | null>(null);
  return (
    <Venster titel="Nieuw evenement" onSluit={onSluit}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setFout(null);
          try {
            const { id } = await instellingenApi.maak('evenement', null, { ...w, eind_datum: w.eind_datum || w.start_datum });
            naKlaar();
            navigeer(`/dashboard/evenementen/${id}`);
          } catch (err) {
            setFout(foutTekst(err, 'Aanmaken mislukt.'));
          }
        }}
      >
        {fout && <Melding soort="fout">{fout}</Melding>}
        <Invoer label="Titel" waarde={w.titel} verplicht autoFocus onWijzig={(v) => setW({ ...w, titel: v, slug: slugAangepast ? w.slug : maakSlug(v) })} />
        <Invoer
          label="Adres (slug)"
          waarde={w.slug}
          verplicht
          hulp={`Het formulier komt op ${location.origin}/${w.slug || '…'}`}
          onWijzig={(v) => {
            setSlugAangepast(true);
            setW({ ...w, slug: v });
          }}
        />
        <div className="d-rij">
          <Invoer label="Eerste dag" type="date" waarde={w.start_datum} verplicht onWijzig={(v) => setW({ ...w, start_datum: v })} />
          <Invoer label="Laatste dag" type="date" waarde={w.eind_datum} onWijzig={(v) => setW({ ...w, eind_datum: v })} hulp="Leeg = zelfde dag" />
        </div>
        <Melding>Het evenement start als <strong>concept</strong>: niet zichtbaar voor ouders tot je het op <em>gepubliceerd</em> zet.</Melding>
        <div className="d-knoppen">
          <button type="button" className="d-knop d-knop--secundair" onClick={onSluit}>Annuleren</button>
          <button type="submit" className="d-knop" disabled={!w.titel || !w.slug || !w.start_datum}>Aanmaken en instellen</button>
        </div>
      </form>
    </Venster>
  );
}
