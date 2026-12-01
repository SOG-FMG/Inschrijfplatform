import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { beheerApi, type Mailopmaak, type Mailsjabloon } from '../services/beheerApi';
import { ApiFout } from '../types';
import { datumTijd, foutTekst, Melding } from './ui';

/**
 * Mailteksten nalezen en aanpassen (module mailsjablonen). De lijst komt uit de manifesten van de actieve modules;
 * een aangepaste tekst vervangt de standaardtekst. Opmaak: lege regel = nieuwe alinea, **vet**, {{veld}},
 * {{#veld}}…{{/veld}} = enkel als ingevuld (zie backend/src/kern/sjablonen.ts).
 */
const OPMAAK = '__opmaak';
// Een link van elders (bv. "Uitnodiging versturen" bij Voorinschrijvingen) kan rechtstreeks naar een sjabloon
// wijzen via het adres, bv. /dashboard/mailteksten#uitnodiging. Blijft ook staan na herladen.
const beginGekozen = () => location.hash.replace('#', '') || null;

export function Mailteksten() {
  const [lijst, setLijst] = useState<Mailsjabloon[] | null>(null);
  const [gekozen, setGekozenRuw] = useState<string | null>(beginGekozen);
  const [fout, setFout] = useState<string | null>(null);

  const kies = (s: string | null) => {
    setGekozenRuw(s);
    history.replaceState(null, '', s ? `${location.pathname}#${s}` : location.pathname);
  };

  const laad = useCallback(() => {
    beheerApi.mailsjablonen().then((l) => {
      setLijst(l);
      setGekozenRuw((g) => (g === OPMAAK || l.some((s) => s.sleutel === g) ? g : l[0]?.sleutel ?? null));
    }).catch((e) => setFout(foutTekst(e)));
  }, []);
  useEffect(laad, [laad]);

  const sjabloon = lijst?.find((s) => s.sleutel === gekozen);
  return (
    <>
      <header className="d-paginakop">
        <div>
          <h1>Mailteksten</h1>
          <p className="d-sub">Lees en wijzig de mails die het platform verstuurt. Velden zoals {'{{voornaam}}'} worden bij het versturen ingevuld.</p>
        </div>
      </header>
      {fout && <Melding soort="fout">{fout}</Melding>}
      {!lijst ? <p>Laden…</p> : (
        <div className="mt-raster">
          <nav className="d-kaart mt-lijst" aria-label="Mails">
            <button type="button" className={`mt-keuze${gekozen === OPMAAK ? ' actief' : ''}`} aria-current={gekozen === OPMAAK} onClick={() => kies(OPMAAK)}>
              <strong>Opmaak van alle mails</strong>
              <span className="d-klein">Afzender, banners, voettekst</span>
            </button>
            {/* De lijst komt in de volgorde van het verloop; een kop telkens als de groep wisselt. */}
            {lijst.map((s, i) => (
              <Fragment key={s.sleutel}>
                {s.groep !== lijst[i - 1]?.groep && <h3 className="mt-groep">{s.groepNaam}</h3>}
                <button type="button" className={`mt-keuze${s.sleutel === gekozen ? ' actief' : ''}`} aria-current={s.sleutel === gekozen}
                  onClick={() => kies(s.sleutel)}>
                  <strong>{s.naam}</strong>
                  <span className="d-klein">{s.aangepast ? 'Aangepast' : 'Standaardtekst'} · {s.module}</span>
                </button>
              </Fragment>
            ))}
          </nav>
          {gekozen === OPMAAK && <Opmaak />}
          {sjabloon && <Editor key={`${sjabloon.sleutel}-${sjabloon.aangepast?.gewijzigdOp ?? ''}`} sjabloon={sjabloon} naVerandering={laad} />}
        </div>
      )}
    </>
  );
}

/** Een regel "  - tekst": elke twee voorloopspaties is één niveau dieper (zie backend/src/kern/sjablonen.ts). */
export const LIJSTREGEL = /^( *)-\s*(.*)$/;

export function zetLijst(regel: string, aan: boolean): string {
  const m = LIJSTREGEL.exec(regel);
  if (aan) return m ? regel : `- ${regel}`;
  return m ? m[1] + m[2] : regel;
}

/** Werkt enkel op een lijstregel; een gewone regel blijft ongewijzigd. */
export function zetInspring(regel: string, delta: number): string {
  const m = LIJSTREGEL.exec(regel);
  if (!m) return regel;
  const niveau = Math.max(0, m[1].length / 2 + delta);
  return `${'  '.repeat(niveau)}- ${m[2]}`;
}

function Editor({ sjabloon, naVerandering }: { sjabloon: Mailsjabloon; naVerandering: () => void }) {
  const huidig = sjabloon.aangepast ?? sjabloon.standaard;
  const [onderwerp, setOnderwerp] = useState(huidig.onderwerp);
  const [tekst, setTekst] = useState(huidig.tekst);
  const [voorbeeld, setVoorbeeld] = useState<{ onderwerp: string; html: string; fouten: { onderwerp: string[]; tekst: string[] } } | null>(null);
  const [melding, setMelding] = useState<{ soort: 'ok' | 'fout'; tekst: string } | null>(null);
  const [bezig, setBezig] = useState(false);
  const laatsteVeld = useRef<'onderwerp' | 'tekst'>('tekst');
  const onderwerpRef = useRef<HTMLInputElement>(null);
  const tekstRef = useRef<HTMLTextAreaElement>(null);
  const gewijzigd = onderwerp !== huidig.onderwerp || tekst !== huidig.tekst;

  // Voorbeeld met verzonnen waarden, kort na het typen.
  useEffect(() => {
    const t = setTimeout(() => {
      beheerApi.voorbeeldSjabloon(sjabloon.sleutel, onderwerp, tekst).then(setVoorbeeld).catch(() => undefined);
    }, 400);
    return () => clearTimeout(t);
  }, [sjabloon.sleutel, onderwerp, tekst]);

  /** Veld invoegen waar de cursor staat (in het onderwerp of de tekst, wat het laatst actief was). */
  function voegIn(naam: string) {
    const invoer = `{{${naam}}}`;
    const el = laatsteVeld.current === 'onderwerp' ? onderwerpRef.current : tekstRef.current;
    const waarde = laatsteVeld.current === 'onderwerp' ? onderwerp : tekst;
    const [van, tot] = el ? [el.selectionStart ?? waarde.length, el.selectionEnd ?? waarde.length] : [waarde.length, waarde.length];
    const nieuw = waarde.slice(0, van) + invoer + waarde.slice(tot);
    (laatsteVeld.current === 'onderwerp' ? setOnderwerp : setTekst)(nieuw);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(van + invoer.length, van + invoer.length);
    });
  }

  /** Vet om de selectie in de tekst (**...**); zonder selectie komt de cursor tussen de sterretjes. */
  function vet() {
    const el = tekstRef.current;
    const [van, tot] = el ? [el.selectionStart ?? tekst.length, el.selectionEnd ?? tekst.length] : [tekst.length, tekst.length];
    const nieuw = `${tekst.slice(0, van)}**${tekst.slice(van, tot)}**${tekst.slice(tot)}`;
    setTekst(nieuw);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(van + 2, tot + 2);
    });
  }

  /** Past fn toe op de volledige regels die de selectie raakt, en herstelt nadien ongeveer dezelfde selectie. */
  function regelsBewerken(fn: (regels: string[]) => string[]) {
    const el = tekstRef.current;
    const [van0, tot0] = el ? [el.selectionStart ?? tekst.length, el.selectionEnd ?? tekst.length] : [tekst.length, tekst.length];
    const start = tekst.lastIndexOf('\n', van0 - 1) + 1;
    const eindIdx = tekst.indexOf('\n', Math.max(tot0 - 1, van0));
    const eind = eindIdx === -1 ? tekst.length : eindIdx;
    const nieuwStuk = fn(tekst.slice(start, eind).split('\n')).join('\n');
    const nieuw = tekst.slice(0, start) + nieuwStuk + tekst.slice(eind);
    setTekst(nieuw);
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start, start + nieuwStuk.length);
    });
  }

  /** Lijst aan- of uitzetten voor elke geraakte regel; staan ze al allemaal in een lijst, dan gaat ze er net af. */
  function lijst() {
    regelsBewerken((regels) => {
      const aan = !regels.every((r) => !r.trim() || LIJSTREGEL.test(r));
      return regels.map((r) => (r.trim() ? zetLijst(r, aan) : r));
    });
  }

  function inspring(delta: number) {
    regelsBewerken((regels) => regels.map((r) => zetInspring(r, delta)));
  }

  const actie = async (werk: () => Promise<string>) => {
    setBezig(true);
    setMelding(null);
    try {
      setMelding({ soort: 'ok', tekst: await werk() });
    } catch (e) {
      setMelding({ soort: 'fout', tekst: foutTekst(e) });
    } finally {
      setBezig(false);
    }
  };

  const fouten = [...(voorbeeld?.fouten.onderwerp ?? []), ...(voorbeeld?.fouten.tekst ?? [])];
  return (
    <section className="d-kaart mt-editor">
      <h2>{sjabloon.naam}</h2>
      <p className="d-klein">
        {sjabloon.omschrijving}{' '}
        {sjabloon.aangepast
          ? <>Aangepast {datumTijd(sjabloon.aangepast.gewijzigdOp)}{sjabloon.aangepast.gewijzigdDoor ? ` door ${sjabloon.aangepast.gewijzigdDoor}` : ''}.</>
          : 'Dit is de standaardtekst.'}
      </p>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}

      <div className="d-veld">
        <label htmlFor="mt-onderwerp">Onderwerp</label>
        <input id="mt-onderwerp" ref={onderwerpRef} value={onderwerp} maxLength={200}
          onFocus={() => (laatsteVeld.current = 'onderwerp')} onChange={(e) => setOnderwerp(e.target.value)} />
      </div>

      <div className="mt-velden" role="group" aria-label="Veld invoegen">
        <span className="d-klein">Veld invoegen:</span>
        {sjabloon.velden.map((v) => (
          <button key={v.naam} type="button" className="mt-veldknop" title={v.omschrijving} onClick={() => voegIn(v.naam)}>{`{{${v.naam}}}`}</button>
        ))}
      </div>

      <div className="d-veld">
        <label htmlFor="mt-tekst">Tekst</label>
        <div className="mt-velden" role="group" aria-label="Opmaak">
          <button type="button" className="mt-veldknop" title="Vet (**tekst**)" onClick={vet}><strong>Vet</strong></button>
          <button type="button" className="mt-veldknop" title="Lijst (- tekst)" onClick={lijst}>Lijst</button>
          <button type="button" className="mt-veldknop" title="Inspringen: lijst een niveau dieper" onClick={() => inspring(1)}>Inspringen →</button>
          <button type="button" className="mt-veldknop" title="Inspringen ongedaan maken" onClick={() => inspring(-1)}>← Inspringen</button>
        </div>
        <textarea id="mt-tekst" ref={tekstRef} value={tekst} rows={16} className="mt-tekst"
          onFocus={() => (laatsteVeld.current = 'tekst')} onChange={(e) => setTekst(e.target.value)} />
        <span className="d-veld__hulp">
          Lege regel = nieuwe alinea · **vet** · - lijst (twee spaties inspringen per niveau) · {'{{#veld}}…{{/veld}}'} enkel als het veld ingevuld is · {'{{^veld}}…{{/veld}}'} enkel als het leeg is
        </span>
      </div>
      {fouten.length > 0 && <Melding soort="fout">{fouten.join(' ')}</Melding>}

      {/* Open: hier staat ook wáár je de waarde van een veld instelt (bv. contactEmail bij de instellingen van het evenement). */}
      <details className="d-info" open>
        <summary>Wat betekenen de velden, en waar stel je ze in?</summary>
        <dl className="d-gegevens">
          {sjabloon.velden.map((v) => <Fragment key={v.naam}><dt><code>{`{{${v.naam}}}`}</code></dt><dd>{v.omschrijving}</dd></Fragment>)}
        </dl>
      </details>

      <div className="d-knoppen d-knoppen--links">
        <button type="button" className="d-knop" disabled={bezig || !gewijzigd || fouten.length > 0}
          onClick={() => actie(async () => { await beheerApi.bewaarSjabloon(sjabloon.sleutel, onderwerp, tekst); naVerandering(); return 'Bewaard. Nieuwe mails gebruiken deze tekst.'; })}>
          Bewaren
        </button>
        <button type="button" className="d-knop d-knop--secundair" disabled={bezig || fouten.length > 0}
          onClick={() => actie(async () => {
            const r = await beheerApi.testSjabloon(sjabloon.sleutel, onderwerp, tekst);
            if (!r.ok) throw new ApiFout('MAILFOUT', `Versturen mislukt (${r.provider}): ${r.fout}`);
            return `Testmail verstuurd naar ${r.aan}, met verzonnen gegevens.`;
          }).catch(() => undefined)}>
          Testmail naar mezelf
        </button>
        <button type="button" className="d-knop d-knop--secundair" disabled={bezig || fouten.length > 0 || !sjabloon.heeftSteekproef}
          title={sjabloon.heeftSteekproef ? 'Tot 10 willekeurige, echte inschrijvingen, allemaal naar jezelf' : 'Voor dit sjabloon is geen steekproef van echte gegevens beschikbaar'}
          onClick={() => actie(async () => {
            const r = await beheerApi.ruimTestSjabloon(sjabloon.sleutel, onderwerp, tekst);
            if (!r.ok) throw new ApiFout('MAILFOUT', r.verzonden ? `${r.verzonden}/${r.totaal} verstuurd, de rest mislukt (${r.provider}): ${r.fout}` : (r.fout ?? 'Versturen mislukt.'));
            return `${r.verzonden} testmail(s) met echte gegevens verstuurd naar ${r.aan}.`;
          }).catch(() => undefined)}>
          Ruime test ({sjabloon.heeftSteekproef ? '10 echte gegevens' : 'niet beschikbaar'})
        </button>
        {gewijzigd && <button type="button" className="d-knop d-knop--secundair" onClick={() => { setOnderwerp(huidig.onderwerp); setTekst(huidig.tekst); }}>Wijzigingen ongedaan maken</button>}
        {sjabloon.aangepast && (
          <button type="button" className="d-knop d-knop--secundair" disabled={bezig}
            onClick={() => confirm('De standaardtekst terugzetten? De aangepaste tekst gaat verloren.') &&
              actie(async () => { await beheerApi.standaardSjabloon(sjabloon.sleutel); naVerandering(); return 'Standaardtekst teruggezet.'; })}>
            Standaardtekst terugzetten
          </button>
        )}
      </div>

      <h3>Voorbeeld <span className="d-klein">(met verzonnen gegevens)</span></h3>
      {voorbeeld && (
        <div className="mt-voorbeeld">
          <p className="mt-onderwerp"><span className="d-klein">Onderwerp:</span> <strong>{voorbeeld.onderwerp}</strong></p>
          {/* sandbox: de HTML komt van onze eigen opmaak (alles ge-escaped), maar een voorbeeld hoort nooit scripts of links uit te voeren */}
          <iframe title="Voorbeeld van de mail" sandbox="" className="mt-iframe"
            srcDoc={`<!doctype html><meta charset="utf-8"><body style="font:15px/1.5 system-ui,sans-serif;margin:12px;color:#1b1f24">${voorbeeld.html}</body>`} />
        </div>
      )}
    </section>
  );
}

/**
 * Banner bovenaan en onderaan en een eigen voettekst, voor alle mails. Onder elke mail staat daarnaast altijd
 * wie ze verstuurt, via welk platform en waarom de ontvanger ze krijgt (niet aan te passen).
 */
function Opmaak() {
  const [o, setO] = useState<Mailopmaak | null>(null);
  const [voettekst, setVoettekst] = useState('');
  const [naam, setNaam] = useState('');
  const [adres, setAdres] = useState('');
  const [privacy, setPrivacy] = useState('');
  const [melding, setMelding] = useState<{ soort: 'ok' | 'fout'; tekst: string } | null>(null);
  const [bezig, setBezig] = useState(false);

  const laad = useCallback(() => {
    beheerApi.mailopmaak().then((x) => { setO(x); setVoettekst(x.voettekst); setNaam(x.afzenderNaam); setAdres(x.afzenderAdres); setPrivacy(x.privacyUrl); }).catch((e) => setMelding({ soort: 'fout', tekst: foutTekst(e) }));
  }, []);
  useEffect(laad, [laad]);

  const actie = async (werk: () => Promise<string>) => {
    setBezig(true);
    setMelding(null);
    try {
      setMelding({ soort: 'ok', tekst: await werk() });
      laad();
    } catch (e) {
      setMelding({ soort: 'fout', tekst: foutTekst(e) });
    } finally {
      setBezig(false);
    }
  };

  if (!o) return <section className="d-kaart mt-editor"><p>Laden…</p></section>;
  const banner = (plaats: 'kop' | 'voet', titel: string, url: string | null) => {
    const b = o.banners[plaats];
    return (
      <div className="mt-banner">
        <h3>{titel}</h3>
        <p className="d-klein">
          Aanbevolen: <strong>{b.breedte} × {b.hoogte} px</strong> (getoond op {b.toon} px), PNG of JPG, hoogstens 500 kB.
          Minstens 600 px breed. Zet geen belangrijke tekst enkel in de afbeelding: sommige mailprogramma's tonen afbeeldingen pas na een klik.
        </p>
        {url ? <img src={url} alt={titel} className="mt-bannerbeeld" /> : <p className="d-klein"><em>Geen banner.</em></p>}
        <div className="d-knoppen d-knoppen--links">
          <label className="d-knop d-knop--secundair">
            {url ? 'Andere afbeelding kiezen' : 'Afbeelding kiezen'}
            <input type="file" accept="image/png,image/jpeg" className="sr-only" disabled={bezig}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) actie(async () => {
                  const r = await beheerApi.uploadBanner(plaats, f);
                  return `Banner bewaard (${r.afmetingen.breedte} × ${r.afmetingen.hoogte} px).`;
                });
              }} />
          </label>
          {url && (
            <button type="button" className="d-knop d-knop--secundair" disabled={bezig}
              onClick={() => confirm(`${titel} weghalen?`) && actie(async () => { await beheerApi.verwijderBanner(plaats); return 'Banner weggehaald.'; })}>
              Weghalen
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className="d-kaart mt-editor">
      <h2>Opmaak van alle mails</h2>
      <p className="d-klein">Geldt voor elke mail van het platform. Bekijk het resultaat in het voorbeeld van een mailtekst, of stuur er een testmail mee.</p>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}

      <h3>Afzender</h3>
      <div className="d-veld">
        <label htmlFor="mt-afzender-naam">Naam</label>
        <input id="mt-afzender-naam" value={naam} maxLength={120} placeholder={o.standaardNaam} onChange={(e) => setNaam(e.target.value)} />
        <span className="d-veld__hulp">Leeg = "{o.standaardNaam}" (de naam van de installatie). Ook het veld {'{{organisatie}}'} in de voettekst.</span>
      </div>
      <div className="d-veld">
        <label htmlFor="mt-afzender-adres">Adres</label>
        <input id="mt-afzender-adres" value={adres} maxLength={200} placeholder="bv. Offerlaan 1, 9000 Gent" onChange={(e) => setAdres(e.target.value)} />
        <span className="d-veld__hulp">Leeg = geen adres. Ook het veld {'{{adres}}'} in de voettekst.</span>
      </div>
      <div className="d-veld">
        <label htmlFor="mt-privacy">Link naar de privacyverklaring</label>
        <input id="mt-privacy" type="url" value={privacy} maxLength={500} placeholder="https://…/privacy" onChange={(e) => setPrivacy(e.target.value)} />
        <span className="d-veld__hulp">Volledig adres dat begint met https://. Leeg = geen link.</span>
      </div>
      <p className="d-klein">
        Onderaan elke mail: <em>"Deze mail werd verstuurd door <strong>{naam.trim() || o.standaardNaam}{adres.trim() ? `, ${adres.trim()},` : ''}</strong> via
        het inschrijvingsplatform [adres]. Je ontvangt ze omdat [reden van deze mail].{privacy.trim() && <> Lees hoe we met je gegevens omgaan in onze <strong>privacyverklaring</strong>.</>}"</em>{' '}
        Die regel kan je niet weghalen: zo weet elke ontvanger van wie de mail komt en waarom.
      </p>
      <div className="d-knoppen d-knoppen--links">
        <button type="button" className="d-knop" disabled={bezig || (naam === o.afzenderNaam && adres === o.afzenderAdres && privacy === o.privacyUrl)}
          onClick={() => actie(async () => { await beheerApi.bewaarAfzender(naam, adres, privacy); return 'Afzender bewaard. Nieuwe mails gebruiken deze gegevens.'; })}>
          Afzender bewaren
        </button>
      </div>

      <h3>Bovenaan de mail</h3>
      <div className="d-veld">
        <label className="d-keuze">
          <input type="checkbox" checked={o.logoUitHuisstijl} disabled={bezig}
            onChange={(e) => {
              const aan = e.target.checked;
              actie(async () => {
                await beheerApi.bewaarLogoUitHuisstijl(aan);
                return aan ? 'Mails gebruiken bovenaan het logo van het evenement.' : 'Mails gebruiken bovenaan de banner.';
              });
            }} />
          Afbeelding uit Instellingen → Algemeen → Huisstijl gebruiken
        </label>
        <span className="d-veld__hulp">
          Aan: bovenaan de mail komt het logo van het evenement waarover de mail gaat, zodat elk evenement zijn eigen
          huisstijl volgt. Heeft dat evenement geen logo, dan komt de banner hieronder alsnog bovenaan.
        </span>
      </div>

      {banner('kop', 'Banner bovenaan', o.kopBanner)}
      {banner('voet', 'Banner onderaan', o.voetBanner)}

      <h3>Voettekst</h3>
      <div className="d-veld">
        <label htmlFor="mt-voettekst">Eigen tekst onderaan elke mail (bv. adres, telefoon, website)</label>
        <textarea id="mt-voettekst" value={voettekst} rows={4} className="mt-tekst" maxLength={2000} onChange={(e) => setVoettekst(e.target.value)} />
        <span className="d-veld__hulp">Velden: {o.velden.map((v) => `{{${v.naam}}}`).join(', ')} · **vet** · lege regel = nieuwe alinea</span>
      </div>
      <p className="d-klein">Daaronder staat altijd de vaste regel met de afzender (zie bovenaan).</p>
      <div className="d-knoppen d-knoppen--links">
        <button type="button" className="d-knop" disabled={bezig || voettekst === o.voettekst}
          onClick={() => actie(async () => { await beheerApi.bewaarVoettekst(voettekst); return 'Voettekst bewaard.'; })}>
          Voettekst bewaren
        </button>
      </div>
    </section>
  );
}
