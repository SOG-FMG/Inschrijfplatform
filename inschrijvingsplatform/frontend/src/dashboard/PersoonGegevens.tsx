import { useEffect, useState } from 'react';
import { EmailVoorstel } from '../components/EmailVoorstel';
import { SchoolKiezer, schoolLabel } from '../components/SchoolKiezer';
import { api } from '../services/api';
import { beheerApi, type DeelnemerGegevens } from '../services/beheerApi';
import { ApiFout } from '../types';
import { datumTijd, foutTekst, Invoer, Melding, Venster } from './ui';

const STATUS_MAIL: Record<string, string> = { verzonden: 'verzonden', mislukt: 'mislukt', overgeslagen: 'niet verstuurd, mails staan uit' };

type Velden = Pick<DeelnemerGegevens, 'voornaam' | 'naam' | 'email' | 'contactVoornaam' | 'contactNaam' | 'telefoon' | 'schoolId' | 'schoolAndere' | 'gemeente' | 'leerjaar' | 'functie' | 'opmerkingen'>;

/**
 * Alle gegevens van één inschrijving aanpassen (Overzicht en Aanwezigheid), met onderaan:
 * - Gegevens verwijderen: anonimiseren (de inschrijving wordt geannuleerd, de persoonsgegevens gewist).
 * - Opt-out: dit e-mailadres krijgt geen mails meer zonder eigen actie, voor geen enkel evenement.
 * Moment en lesjes wijzig je met "Keuze aanpassen" (LesjeKiezer).
 */
export function PersoonGegevens({ deelnemerId, onSluit, naVerandering }: { deelnemerId: string; onSluit: () => void; naVerandering: () => void }) {
  const [g, setG] = useState<DeelnemerGegevens | null>(null);
  const [w, setW] = useState<Velden | null>(null);
  const [schoolTekst, setSchoolTekst] = useState('');
  const [fouten, setFouten] = useState<Record<string, string>>({});
  const [melding, setMelding] = useState<{ soort: 'ok' | 'fout'; tekst: string } | null>(null);
  const [bezig, setBezig] = useState(false);
  const [voor, setVoor] = useState<{ formulier?: string; ingediendOp?: string | null } | null>(null);

  const herlaad = () => beheerApi.gegevens(deelnemerId).then(setG).catch(() => undefined);
  useEffect(() => {
    // Enkel als de module voorinschrijvingen actief is en dit kind een voorinschrijving via een formulier heeft.
    beheerApi.voorinschrijvingInfo(deelnemerId).then((v) => setVoor(v.beschikbaar ? v : null)).catch(() => setVoor(null));
    Promise.all([beheerApi.gegevens(deelnemerId), api.haalScholen().catch(() => [])])
      .then(([x, scholen]) => {
        setG(x);
        setW(x);
        const s = scholen.find((y) => y.id === x.schoolId);
        setSchoolTekst(s ? schoolLabel(s) : x.schoolAndere);
      })
      .catch((e) => setMelding({ soort: 'fout', tekst: foutTekst(e) }));
  }, [deelnemerId]);

  const actie = async (werk: () => Promise<string>, sluit = false) => {
    setBezig(true);
    setMelding(null);
    setFouten({});
    try {
      const tekst = await werk();
      naVerandering();
      if (sluit) onSluit();
      else setMelding({ soort: 'ok', tekst });
    } catch (e) {
      if (e instanceof ApiFout && e.velden) setFouten(e.velden);
      setMelding({ soort: 'fout', tekst: foutTekst(e) });
    } finally {
      setBezig(false);
    }
  };

  /** Een mail opnieuw sturen: na bevestiging, met het resultaat als melding (ook als de mail niet vertrok). */
  const verstuurOpnieuw = (vraag: string, werk: () => Promise<{ ok: boolean; melding: string }>) => {
    if (!confirm(vraag)) return;
    actie(async () => {
      const r = await werk();
      await herlaad();
      if (!r.ok) throw new ApiFout('MAIL', r.melding);
      return 'Mail verzonden.';
    });
  };

  const titel = g ? `Gegevens van ${g.voornaam} ${g.naam}`.trim() : 'Gegevens';
  if (!g || !w) return <Venster titel={titel} onSluit={onSluit}>{melding ? <Melding soort="fout">{melding.tekst}</Melding> : <p>Even geduld…</p>}</Venster>;
  if (g.geanonimiseerd) return <Venster titel="Gegevens" onSluit={onSluit}><Melding>De gegevens van deze inschrijving zijn verwijderd.</Melding></Venster>;

  const veld = (naam: keyof Velden, label: string, extra?: { type?: string; hulp?: string; verplicht?: boolean }) => (
    <Invoer label={label} waarde={w[naam]} fout={fouten[naam]} type={extra?.type} hulp={extra?.hulp} verplicht={extra?.verplicht}
      onWijzig={(v) => setW({ ...w, [naam]: v })} />
  );

  return (
    <Venster titel={titel} onSluit={onSluit} breed>
      <p className="d-klein">
        Referentie {g.referentie}{g.status === 'geannuleerd' && ' · geannuleerd'}{g.geenMails && ' · opt-out: krijgt geen mails meer'}
      </p>
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          actie(async () => {
            const r = await beheerApi.wijzigGegevens(deelnemerId, w);
            return r.gewijzigd.length ? 'Gegevens bewaard.' : 'Er was niets gewijzigd.';
          });
        }}
      >
        <div className="d-rij">
          {veld('voornaam', g.volwassene ? 'Voornaam' : 'Voornaam kind', { verplicht: true })}
          {veld('naam', g.volwassene ? 'Naam' : 'Naam kind', { verplicht: true })}
        </div>
        {!g.volwassene && (
          <div className="d-rij">
            {veld('contactVoornaam', 'Voornaam ouder')}
            {veld('contactNaam', 'Naam ouder')}
          </div>
        )}
        <div className="d-rij">
          {veld('email', 'E-mailadres', { type: 'email', verplicht: true, hulp: 'Een ander adres koppelt de inschrijving aan het contact van dat adres.' })}
          {veld('telefoon', 'Telefoon', { type: 'tel' })}
        </div>
        {w.email === g.email && g.emailTeruggekomenOp && (
          <Melding soort="fout">Een mail naar dit adres kwam terug op {datumTijd(g.emailTeruggekomenOp)}. Verbeter het adres en stuur de bevestiging opnieuw.</Melding>
        )}
        {w.email === g.email && !g.emailTeruggekomenOp && (
          <p className="d-klein">{g.emailBevestigdOp ? `Adres bevestigd op ${datumTijd(g.emailBevestigdOp)} (link uit een mail geopend).` : 'Adres nog niet bevestigd: de ouder opende nog geen link uit een mail.'}</p>
        )}
        <EmailVoorstel email={w.email} onKies={(email) => setW({ ...w, email })} namen={[w.contactVoornaam, w.contactNaam, w.voornaam, w.naam]} />
        <SchoolKiezer label="School" tekst={schoolTekst} fout={fouten.schoolId ?? fouten.schoolAndere}
          onWijzig={(tekst, schoolId) => {
            setSchoolTekst(tekst);
            setW({ ...w, schoolId: schoolId ?? '', schoolAndere: schoolId ? '' : tekst });
          }} />
        <div className="d-rij">
          {veld('gemeente', 'Gemeente')}
          {veld('leerjaar', 'Leerjaar')}
        </div>
        {g.volwassene && veld('functie', 'Functie')}
        {veld('opmerkingen', 'Opmerkingen')}
        <div className="d-knoppen">
          <button type="button" className="d-knop d-knop--secundair" onClick={onSluit} disabled={bezig}>Sluiten</button>
          <button type="submit" className="d-knop" disabled={bezig}>Gegevens bewaren</button>
        </div>
      </form>

      <h3>Mails opnieuw sturen</h3>
      <p className="d-klein">
        {g.laatsteMail
          ? <>Laatste bericht: <strong>{g.laatsteMail.naam}</strong>, {datumTijd(g.laatsteMail.op)} ({STATUS_MAIL[g.laatsteMail.status] ?? g.laatsteMail.status}).</>
          : 'Nog geen bericht geregistreerd voor deze inschrijving.'}
        {' '}Een mail wordt opnieuw opgebouwd met de gegevens van nu; een bevestiging bevat een nieuwe persoonlijke link.
      </p>
      <div className="d-knoppen d-knoppen--links">
        {g.laatsteMail?.opnieuw && (
          <button type="button" className="d-knop d-knop--secundair" disabled={bezig}
            onClick={() => verstuurOpnieuw(`"${g.laatsteMail!.naam}" opnieuw sturen naar ${g.email}?`, () => beheerApi.mailOpnieuw(deelnemerId, 'laatste'))}>
            Laatste bericht opnieuw sturen
          </button>
        )}
        {g.status === 'actief' && (
          <button type="button" className="d-knop d-knop--secundair" disabled={bezig}
            onClick={() => verstuurOpnieuw(`De bevestiging van de inschrijving opnieuw sturen naar ${g.email}?

De mail bevat een nieuwe persoonlijke link; de vorige werkt daarna niet meer.`, () => beheerApi.mailOpnieuw(deelnemerId, 'bevestiging'))}>
            Bevestiging inschrijving opnieuw sturen
          </button>
        )}
        {voor && (
          <button type="button" className="d-knop d-knop--secundair" disabled={bezig} title={`Formulier: ${voor.formulier}`}
            onClick={() => verstuurOpnieuw(`De bevestiging van de voorinschrijving (${voor.formulier}) opnieuw sturen naar ${g.email}?`, () => beheerApi.voorinschrijvingOpnieuw(deelnemerId))}>
            Bevestiging voorinschrijving opnieuw sturen
          </button>
        )}
      </div>

      <h3>Opt-out en verwijderen</h3>
      <div className="d-knoppen d-knoppen--links">
        <button type="button" className="d-knop d-knop--secundair" disabled={bezig}
          onClick={() => {
            const aan = !g.geenMails;
            if (aan && !confirm(`Opt-out voor ${g.email}?\n\nDit adres krijgt geen uitnodigingen, herinneringen, QR-mails of andere mails van de school meer, voor geen enkel evenement. Een mail na een eigen actie (zelf inschrijven, wijzigen, annuleren) vertrekt wel.`)) return;
            actie(async () => {
              await beheerApi.zetGeenMails(deelnemerId, aan);
              setG({ ...g, geenMails: aan });
              return aan ? 'Opt-out bewaard: dit adres krijgt geen volgende mails meer.' : 'Opt-out opgeheven: dit adres krijgt weer mails.';
            });
          }}>
          {g.geenMails ? 'Opt-out opheffen (weer mails)' : 'Opt out (geen volgende mails)'}
        </button>
        <button type="button" className="d-knop d-knop--gevaar" disabled={bezig}
          onClick={() => {
            if (!confirm(`Alle gegevens van ${g.voornaam} ${g.naam} verwijderen?\n\nDe inschrijving wordt geannuleerd (de plaats komt vrij, de wachtlijst schuift door) en naam, e-mailadres, telefoon, ouder en opmerkingen worden gewist. School, gemeente en leerjaar blijven voor de cijfers. Dit kan niet ongedaan gemaakt worden.`)) return;
            actie(async () => {
              await beheerApi.verwijderGegevens(deelnemerId);
              return 'Gegevens verwijderd.';
            }, true);
          }}>
          Gegevens verwijderen
        </button>
      </div>
    </Venster>
  );
}
