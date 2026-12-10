import { useState } from 'react';
import { instellingenApi } from '../../services/beheerApi';
import { foutTekst, Melding } from '../ui';
import type { Gemeen, Rij } from './velden';

/**
 * Bovenaan het tabblad Doelgroepen: hoe het formulier de doelgroepen bevraagt.
 *
 *   De deelnemer kiest één doelgroep   (doelgroepen_na_elkaar uit) — "ik schrijf me in als …"
 *   Alle doelgroepen na elkaar         (doelgroepen_na_elkaar aan) — het formulier loopt alle doelgroepen af, elk met
 *                                      haar eigen momenten en lesjes, in één inschrijving
 *
 * Kan pas na elkaar bij minstens twee doelgroepen (de backend controleert dat ook). Wie het al aan heeft en
 * doelgroepen verwijdert, kan nog terug. Elke keuze bewaart meteen.
 */

const jaNee = (w: unknown) => w === 1 || w === true;

export function DoelgroepenNaElkaar({ evenement, aantalDoelgroepen, gemeen, onKlaar }: {
  evenement: Rij;
  aantalDoelgroepen: number;
  gemeen: Gemeen;
  onKlaar: () => void;
}) {
  const aan = jaNee(evenement.doelgroepen_na_elkaar);
  const dubbel = jaNee(evenement.doelgroepen_dubbel);
  const samen = jaNee(evenement.moment_samen);
  const automatisch = jaNee(evenement.moment_automatisch);
  const [uitleg, setUitleg] = useState(false);
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState('');
  const kan = aantalDoelgroepen >= 2;
  const uit = !gemeen.kanSchrijven || bezig;

  const zet = async (veld: 'doelgroepen_na_elkaar' | 'doelgroepen_dubbel' | 'moment_samen' | 'moment_automatisch', waarde: boolean) => {
    setBezig(true);
    setFout('');
    try {
      await instellingenApi.wijzig('evenement', String(evenement.evenement_id), { [veld]: waarde });
      onKlaar();
    } catch (e) {
      setFout(foutTekst(e));
    } finally {
      setBezig(false);
    }
  };

  return (
    <fieldset className="d-kaart dg-wijze">
      <legend>
        <strong>Hoe vraagt het formulier de doelgroepen?</strong>{' '}
        <button
          type="button"
          className="d-info"
          aria-label="Uitleg bij hoe het formulier de doelgroepen vraagt"
          aria-expanded={uitleg}
          onClick={() => setUitleg(!uitleg)}
        >
          i
        </button>
      </legend>
      <label className="d-keuze">
        <input type="radio" name="dg-wijze" checked={!aan} disabled={uit} onChange={() => zet('doelgroepen_na_elkaar', false)} />
        <span><strong>De deelnemer kiest één doelgroep</strong> <span className="d-klein">(bv. "ik ben leerling" of "ik ben ouder")</span></span>
      </label>
      <label className="d-keuze">
        <input type="radio" name="dg-wijze" checked={aan} disabled={uit || (!kan && !aan)} onChange={() => zet('doelgroepen_na_elkaar', true)} />
        <span><strong>Alle doelgroepen na elkaar bevragen</strong>, als één inschrijving <span className="d-klein">(bv. eerst Ouders, dan Kinderen)</span></span>
      </label>
      {aan && (
        <div className="dg-wijze__in">
          <label className="d-keuze">
            <input type="checkbox" checked={samen} disabled={uit} onChange={(e) => zet('moment_samen', e.target.checked)} />
            Eén moment voor alle doelgroepen <span className="d-klein">(de ouder kiest het moment één keer, daarna per doelgroep het programma)</span>
          </label>
          {!samen && (
            <label className="d-keuze">
              <input type="checkbox" checked={dubbel} disabled={uit} onChange={(e) => zet('doelgroepen_dubbel', e.target.checked)} />
              Hetzelfde moment mag bij meerdere doelgroepen gekozen worden
            </label>
          )}
        </div>
      )}
      <label className="d-keuze">
        <input type="checkbox" checked={automatisch} disabled={uit} onChange={(e) => zet('moment_automatisch', e.target.checked)} />
        Heeft een doelgroep maar één moment, dan dat moment vanzelf kiezen
      </label>
      {uitleg && (
        <div className="d-klein d-info__tekst">
          <p>
            <strong>Eén doelgroep kiezen:</strong> de deelnemer kiest bovenaan het formulier een doelgroep en krijgt enkel de
            momenten en lesjes van die doelgroep.
          </p>
          <p>
            <strong>Na elkaar:</strong> er is geen keuze van doelgroep. Het formulier loopt alle doelgroepen na elkaar af, in de
            volgorde van de tabel hieronder. Bij elke doelgroep kiest de deelnemer de eigen momenten en lesjes (tabblad
            <strong> Tijdsblokken</strong>). Het blijft één inschrijving, met één bevestiging. Kan enkel bij minstens twee doelgroepen.
          </p>
          <p>
            Delen twee doelgroepen een moment, dan staat dat bij de tweede grijs ("al gekozen bij …"). Met <strong>Hetzelfde moment
            mag bij meerdere doelgroepen gekozen worden</strong> kan de deelnemer het toch twee keer kiezen; die telt dan bij beide mee,
            ook in de capaciteit.
          </p>
          <p>
            <strong>Eén moment voor alle doelgroepen:</strong> bv. ouder en kind komen samen. Het formulier vraagt het moment één keer
            (enkel momenten die elke doelgroep heeft), en daarna per doelgroep haar eigen programma. In de capaciteit van het moment
            telt elke doelgroep één keer.
          </p>
          <p>
            <strong>Vanzelf kiezen:</strong> heeft een doelgroep maar één moment om uit te kiezen, dan vraagt het formulier er niet naar.
            Uit = de deelnemer bevestigt het moment altijd zelf.
          </p>
        </div>
      )}
      {!kan && !aan && <p className="d-klein">Na elkaar bevragen kan pas vanaf twee doelgroepen.</p>}
      {aan && !kan && <Melding soort="let-op">Er zijn minder dan twee doelgroepen: het formulier werkt nu weer op de gewone manier. Kies "De deelnemer kiest één doelgroep" of maak een doelgroep bij.</Melding>}
      {fout && <Melding soort="fout">{fout}</Melding>}
    </fieldset>
  );
}
