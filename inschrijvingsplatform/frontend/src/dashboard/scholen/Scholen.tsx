import { useCallback, useEffect, useState } from 'react';
import { beheerApi, type ScholenStatus } from '../../services/beheerApi';
import { datumTijd, foutTekst, Melding } from '../ui';
import { selecteerScholen } from './bron';

/** Zelfde ids als backend/src/modules/onderwijs/regio.ts. */
const PROVINCIES = [
  { id: 'oost-vlaanderen', naam: 'Oost-Vlaanderen', postcodes: '9000–9999' },
  { id: 'west-vlaanderen', naam: 'West-Vlaanderen', postcodes: '8000–8999' },
  { id: 'antwerpen', naam: 'Antwerpen', postcodes: '2000–2999' },
  { id: 'limburg', naam: 'Limburg', postcodes: '3500–3999' },
  { id: 'vlaams-brabant', naam: 'Vlaams-Brabant', postcodes: '1500–1999, 3000–3499' },
  { id: 'brussel', naam: 'Brussel', postcodes: '1000–1299' },
];

/** De bestanden van Onderwijs Vlaanderen (zie backend/src/modules/onderwijs/bron.ts). */
const BRON_INSTELLINGEN = 'https://data-onderwijs.vlaanderen.be/onderwijsaanbod/API/instelling';
const BRON_LOCATIES = 'https://data-onderwijs.vlaanderen.be/onderwijsaanbod/API/instellingslocatie';

/** Rijen per aanvraag (zie MAX_PER_STUK in backend/src/modules/onderwijs/db.ts). */
const PER_STUK = 500;
/** Na zoveel dagen vraagt het dashboard om de lijst bij te werken (Onderwijs Vlaanderen werkt ze maandelijks bij). */
export const SCHOLEN_VERVALDAGEN = 30;

export const scholenVerouderd = (s: ScholenStatus | null) =>
  !!s && (!s.laatsteUpdate || Date.now() - new Date(s.laatsteUpdate.datum).getTime() > SCHOLEN_VERVALDAGEN * 86_400_000);

/**
 * Dashboard → Scholen (platformbeheer): de scholenlijst van het inschrijfformulier.
 * Bijwerken gebeurt hier in de browser: de API geeft de bestanden van Onderwijs Vlaanderen door, deze pagina leest ze
 * (bron.ts) en stuurt de vestigingsplaatsen in stukken terug. Een Worker op het gratis plan heeft daar te weinig rekentijd voor.
 */
export function Scholen() {
  const [status, setStatus] = useState<ScholenStatus | null>(null);
  const [fout, setFout] = useState('');
  const [bezig, setBezig] = useState('');
  const [klaar, setKlaar] = useState('');
  const [regio, setRegio] = useState<string[]>([]);

  const laad = useCallback(() => {
    beheerApi.scholenStatus().then((s) => { setStatus(s); setRegio(s.regio); }).catch((e) => setFout(foutTekst(e)));
  }, []);
  useEffect(laad, [laad]);

  const bewaarRegio = async () => {
    setFout('');
    setKlaar('');
    try {
      const r = await beheerApi.zetScholenRegio(regio);
      setKlaar(r.naam ? `Het formulier zoekt nu standaard in ${r.naam}.` : 'Het formulier zoekt nu standaard in heel Vlaanderen.');
      laad();
    } catch (e) {
      setFout(foutTekst(e));
    }
  };

  /** Haalt de twee bestanden op via de API, of leest ze uit de bestanden die de gebruiker koos. */
  const bijwerken = async (bron: () => Promise<{ instellingen: string; locaties: string }>) => {
    setFout('');
    setKlaar('');
    try {
      const { instellingen, locaties } = await bron();
      setBezig('Lijst lezen…');
      const scholen = selecteerScholen(instellingen, locaties).sort((a, b) => a.instellingsnummer - b.instellingsnummer || a.vestigingsnummer - b.vestigingsnummer);
      if (scholen.length < 100) throw new Error(`De lijst van Onderwijs Vlaanderen bevat maar ${scholen.length} scholen. Er is niets gewijzigd.`);
      let nieuw = 0;
      let gewijzigd = 0;
      for (let i = 0; i < scholen.length; i += PER_STUK) {
        setBezig(`Bewaren: ${Math.min(i + PER_STUK, scholen.length)} van ${scholen.length} vestigingsplaatsen…`);
        const r = await beheerApi.scholenStuk(scholen.slice(i, i + PER_STUK));
        nieuw += r.nieuw;
        gewijzigd += r.gewijzigd;
      }
      setBezig('Afronden…');
      const r = await beheerApi.scholenAfronden({ sleutels: scholen.map((s) => `${s.instellingsnummer}/${s.vestigingsnummer}`), nieuw, gewijzigd });
      setKlaar(`Bijgewerkt: ${r.aantal} vestigingsplaatsen, ${r.nieuw} nieuw, ${r.gewijzigd} gewijzigd, ${r.inactief} niet meer in de lijst.`);
      laad();
    } catch (e) {
      setFout(foutTekst(e));
    } finally {
      setBezig('');
    }
  };

  const viaApi = async () => {
    setBezig('Lijst van scholen ophalen bij Onderwijs Vlaanderen…');
    const instellingen = await beheerApi.scholenBron('instellingen');
    setBezig('Lijst van vestigingsplaatsen ophalen bij Onderwijs Vlaanderen…');
    return { instellingen, locaties: await beheerApi.scholenBron('locaties') };
  };

  /** Welk bestand welk is, zien we aan de kolommen (de bestandsnaam kiest de browser). */
  const kiesBestanden = (lijst: FileList | null) => {
    const bestanden = [...(lijst ?? [])];
    if (bestanden.length === 0) return;
    void bijwerken(async () => {
      setBezig('Bestanden lezen…');
      const teksten = await Promise.all(bestanden.map((b) => b.text()));
      const kop = (t: string) => t.slice(0, t.indexOf('\n'));
      const instellingen = teksten.find((t) => kop(t).includes('naam_volledig'));
      const locaties = teksten.find((t) => kop(t).includes('vestigingsnummer'));
      if (!instellingen || !locaties) {
        throw new Error('Kies beide bestanden samen: de lijst van instellingen én die van instellingslocaties (CSV van Onderwijs Vlaanderen).');
      }
      return { instellingen, locaties };
    });
  };

  const l = status?.laatsteUpdate;
  return (
    <>
      <header className="d-paginakop">
        <div>
          <h1>Scholen</h1>
          <p className="d-sub">
            De scholenlijst van het inschrijfformulier: alle vestigingsplaatsen van het gewoon en buitengewoon basisonderwijs en het
            buitengewoon secundair onderwijs in Vlaanderen en Brussel, uit de open data van Onderwijs Vlaanderen.
          </p>
        </div>
      </header>
      {fout && <Melding soort="fout">{fout}</Melding>}
      {klaar && <Melding soort="ok">{klaar}</Melding>}
      {scholenVerouderd(status) && !bezig && (
        <Melding soort="let-op">
          {l ? `De lijst is meer dan ${SCHOLEN_VERVALDAGEN} dagen niet bijgewerkt.` : 'De lijst is nog nooit bijgewerkt vanuit Onderwijs Vlaanderen.'} Werk ze hieronder bij.
        </Melding>
      )}

      <section className="d-kaart">
        <h2>Lijst bijwerken</h2>
        {status && (
          <p>
            {status.actief} actieve scholen, waarvan {status.inRegio} in {status.regioNaam || 'de regio'}
            {status.inactief > 0 && ` (en ${status.inactief} die niet meer in de officiële lijst staan)`}.
            <br />
            {l
              ? `Laatst bijgewerkt op ${datumTijd(l.datum)}: ${l.aantal} vestigingsplaatsen, ${l.nieuw} nieuw, ${l.gewijzigd} gewijzigd, ${l.inactief} niet meer in de lijst.`
              : 'Nog niet bijgewerkt vanuit Onderwijs Vlaanderen.'}
          </p>
        )}
        <p className="d-klein">
          Onderwijs Vlaanderen werkt de lijst maandelijks bij. Bijwerken duurt een halve minuut; laat deze pagina zolang open. Scholen die
          niet meer in de lijst staan, verdwijnen uit het formulier maar blijven bij bestaande inschrijvingen staan.
        </p>
        <ol>
          <li>
            Download de twee bestanden van Onderwijs Vlaanderen (klik op de links; je browser bewaart ze):{' '}
            <a href={BRON_INSTELLINGEN} target="_blank" rel="noreferrer">instellingen</a> en{' '}
            <a href={BRON_LOCATIES} target="_blank" rel="noreferrer">instellingslocaties</a>.
          </li>
          <li>
            Kies ze hier <strong>samen</strong> (Ctrl ingedrukt houden):{' '}
            <input type="file" accept=".csv,text/csv" multiple disabled={!!bezig} onChange={(e) => { kiesBestanden(e.target.files); e.target.value = ''; }} />
          </li>
        </ol>
        {bezig && <p role="status">{bezig}</p>}
        <p className="d-klein">
          Rechtstreeks ophalen lukt nu niet: de server van Onderwijs Vlaanderen stuurt een onvolledig certificaat mee dat je browser wel
          aanvaardt, maar het platform niet. Is dat hersteld, dan kan het ook in één klik:{' '}
          <button type="button" className="d-knop d-knop--secundair d-knop--klein" onClick={() => bijwerken(viaApi)} disabled={!!bezig}>Automatisch proberen</button>
        </p>
      </section>

      <section className="d-kaart">
        <h2>Regio van het formulier</h2>
        <p>
          Het zoekveld op het formulier toont standaard enkel de scholen van deze provincies (volgens de postcode van de vestigingsplaats).
          Met het vinkje <em>Zoeken in heel Vlaanderen</em> kan wie zich inschrijft ook de andere scholen vinden. Niets aangevinkt = altijd heel Vlaanderen.
        </p>
        <fieldset className="d-kolommen" style={{ border: 0, padding: 0, margin: '0 0 8px' }}>
          <legend className="d-klein">Provincies</legend>
          {PROVINCIES.map((p) => (
            <label key={p.id} className="d-keuze">
              <input
                type="checkbox"
                checked={regio.includes(p.id)}
                onChange={(e) => setRegio((r) => (e.target.checked ? [...r, p.id] : r.filter((x) => x !== p.id)))}
              />
              <span>{p.naam} <span className="d-klein">({p.postcodes})</span></span>
            </label>
          ))}
        </fieldset>
        <div className="d-knoppen d-knoppen--links">
          <button type="button" className="d-knop d-knop--secundair" onClick={bewaarRegio} disabled={!status || !!bezig}>Regio bewaren</button>
        </div>
      </section>
    </>
  );
}
