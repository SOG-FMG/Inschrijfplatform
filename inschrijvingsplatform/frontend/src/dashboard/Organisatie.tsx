import { useEffect, useState } from 'react';
import { Voettekst } from '../components/Voettekst';
import { beheerApi } from '../services/beheerApi';
import { ApiFout } from '../types';
import { LEGE_VOETTEKST, laadInstallatie, vergeetInstallatie, type Voettekst as VoettekstGegevens } from '../services/installatie';
import { foutTekst, Invoer, Melding } from './ui';

const VELDEN: { veld: keyof VoettekstGegevens; label: string; hulp?: string; type?: string }[] = [
  { veld: 'naam', label: 'Naam van de school', hulp: 'Bv. Freinetmiddenschool Gent' },
  { veld: 'adres', label: 'Adres', hulp: 'Bv. Kerkstraat 1, 9000 Gent' },
  { veld: 'telefoon', label: 'Telefoon', type: 'tel' },
  { veld: 'email', label: 'E-mailadres', type: 'email' },
  { veld: 'website', label: 'Website', hulp: 'Volledig adres, beginnend met https://', type: 'url' },
  { veld: 'privacyUrl', label: 'Link naar de privacyverklaring', hulp: 'Volledig adres, beginnend met https://. Verschijnt als “Privacyverklaring”.', type: 'url' },
  { veld: 'extra', label: 'Extra regel', hulp: 'Bv. ondernemingsnummer of openingsuren van het secretariaat.' },
];

/**
 * Dashboard → Organisatie (platformbeheer): de voettekst onderaan het inschrijfformulier, het voorinschrijfformulier en
 * de pagina waar ouders hun inschrijving bekijken. Lege velden worden niet getoond; alles leeg = geen voettekst.
 */
export function Organisatie() {
  const [v, setV] = useState<VoettekstGegevens>(LEGE_VOETTEKST);
  const [fout, setFout] = useState('');
  const [foutVelden, setFoutVelden] = useState<string[]>([]);
  const [klaar, setKlaar] = useState(false);
  const [bezig, setBezig] = useState(false);

  useEffect(() => {
    laadInstallatie().then((i) => setV(i.voettekst));
  }, []);

  const bewaar = async () => {
    setFout('');
    setFoutVelden([]);
    setKlaar(false);
    setBezig(true);
    try {
      setV(await beheerApi.zetVoettekst(v));
      vergeetInstallatie();
      setKlaar(true);
    } catch (e) {
      setFout(foutTekst(e));
      // De API geeft de foute velden mee als id, bv. "website,email".
      if (e instanceof ApiFout && e.id) setFoutVelden(e.id.split(','));
    } finally {
      setBezig(false);
    }
  };

  return (
    <>
      <header className="d-paginakop">
        <div>
          <h1>Organisatie</h1>
          <p className="d-sub">Gegevens van de school onderaan het inschrijfformulier, het voorinschrijfformulier en de pagina waar ouders hun inschrijving bekijken.</p>
        </div>
      </header>
      {fout && <Melding soort="fout">{fout}</Melding>}
      {klaar && <Melding soort="ok">Bewaard. Op de formulieren verschijnt de nieuwe voettekst binnen 5 minuten.</Melding>}

      <section className="d-kaart">
        <h2>Voettekst</h2>
        {VELDEN.map((f) => (
          <Invoer
            key={f.veld}
            label={f.label}
            type={f.type}
            hulp={f.hulp}
            waarde={v[f.veld]}
            maxLength={f.veld === 'extra' ? 500 : 300}
            fout={foutVelden.includes(f.veld) ? (f.type === 'url' ? 'Geef een volledig adres dat begint met https://' : 'Controleer dit veld.') : undefined}
            onWijzig={(w) => { setV((o) => ({ ...o, [f.veld]: w })); setKlaar(false); }}
          />
        ))}
        <div className="d-knoppen d-knoppen--links">
          <button type="button" className="d-knop" onClick={bewaar} disabled={bezig}>{bezig ? 'Bezig…' : 'Bewaren'}</button>
        </div>
      </section>

      <section className="d-kaart">
        <h2>Voorbeeld</h2>
        <VoettekstVoorbeeld v={v} />
      </section>
    </>
  );
}

/** Zelfde voettekst als op de formulieren, met de gegevens die nu ingevuld zijn. */
function VoettekstVoorbeeld({ v }: { v: VoettekstGegevens }) {
  if (!Object.values(v).some((x) => x.trim())) return <p className="d-klein">Nog niets ingevuld: de formulieren tonen geen voettekst.</p>;
  return <Voettekst gegevens={v} />;
}
