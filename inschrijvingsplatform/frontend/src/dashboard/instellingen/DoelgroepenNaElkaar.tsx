import { useState } from 'react';
import { instellingenApi } from '../../services/beheerApi';
import { foutTekst, Melding } from '../ui';
import type { Gemeen, Rij } from './velden';

/**
 * Het vinkje "Doelgroepen na elkaar bevragen" bovenaan het tabblad Momenten.
 *
 * Aan: het formulier vraagt niet meer "ik schrijf me in als …", maar loopt alle doelgroepen na elkaar af, elk met de
 * eigen momenten en lesjes, in één inschrijving. Kan pas aan bij minstens twee doelgroepen (de backend controleert
 * dat ook). Wie het vinkje al aan heeft en doelgroepen verwijdert, kan het nog uitzetten.
 */
export function DoelgroepenNaElkaar({ evenement, aantalDoelgroepen, gemeen, onKlaar }: {
  evenement: Rij;
  aantalDoelgroepen: number;
  gemeen: Gemeen;
  onKlaar: () => void;
}) {
  const aan = evenement.doelgroepen_na_elkaar === 1 || evenement.doelgroepen_na_elkaar === true;
  const dubbel = evenement.doelgroepen_dubbel === 1 || evenement.doelgroepen_dubbel === true;
  const samen = evenement.moment_samen === 1 || evenement.moment_samen === true;
  const [uitleg, setUitleg] = useState(false);
  const [bezig, setBezig] = useState(false);
  const [fout, setFout] = useState('');
  const kan = aantalDoelgroepen >= 2;

  const zet = async (waarde: boolean, veld: 'doelgroepen_na_elkaar' | 'doelgroepen_dubbel' | 'moment_samen' = 'doelgroepen_na_elkaar') => {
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
    <div className="d-kaart">
      <label className="d-keuze">
        <input
          type="checkbox"
          checked={aan}
          disabled={!gemeen.kanSchrijven || bezig || (!kan && !aan)}
          onChange={(e) => zet(e.target.checked)}
        />
        <strong>Doelgroepen na elkaar bevragen</strong>
        <button
          type="button"
          className="d-info"
          aria-label="Uitleg bij doelgroepen na elkaar"
          aria-expanded={uitleg}
          onClick={(e) => { e.preventDefault(); setUitleg(!uitleg); }}
        >
          i
        </button>
      </label>
      {aan && (
        <label className="d-keuze d-info__tekst">
          <input type="checkbox" checked={samen} disabled={!gemeen.kanSchrijven || bezig} onChange={(e) => zet(e.target.checked, 'moment_samen')} />
          Eén moment voor alle doelgroepen (de ouder kiest het één keer, daarna per doelgroep het programma)
        </label>
      )}
      {aan && !samen && (
        <label className="d-keuze d-info__tekst">
          <input type="checkbox" checked={dubbel} disabled={!gemeen.kanSchrijven || bezig} onChange={(e) => zet(e.target.checked, 'doelgroepen_dubbel')} />
          Hetzelfde moment mag bij meerdere doelgroepen gekozen worden
        </label>
      )}
      {uitleg && (
        <div className="d-klein d-info__tekst">
          <p>
            <strong>Uit (standaard):</strong> de deelnemer kiest één doelgroep en krijgt enkel de momenten en lesjes van die doelgroep.
          </p>
          <p>
            <strong>Aan:</strong> er is geen keuze van doelgroep meer. Het formulier loopt alle doelgroepen na elkaar af, in de volgorde
            van het tabblad Doelgroepen. Bij elke doelgroep kiest de deelnemer de eigen momenten en lesjes (zoals je die per doelgroep
            hieronder instelde). Het blijft één inschrijving, met één bevestiging.
          </p>
          <p>
            Kan enkel bij minstens twee doelgroepen. Delen twee doelgroepen een moment, dan staat dat bij de tweede grijs
            ("al gekozen bij …"). Met <strong>Hetzelfde moment mag bij meerdere doelgroepen gekozen worden</strong> aan kan de
            deelnemer het toch twee keer kiezen; hij of zij telt dan bij beide mee, ook in de capaciteit.
          </p>
          <p>
            <strong>Eén moment voor alle doelgroepen:</strong> bv. ouder en kind komen samen. Het formulier vraagt het moment één keer
            (enkel momenten die elke doelgroep heeft), en daarna per doelgroep haar eigen programma. Welke tijdsblokken bij welke doelgroep
            horen, stel je in onder <strong>Programma's</strong>. In de capaciteit van het moment telt elke doelgroep één keer.
          </p>
        </div>
      )}
      {!kan && !aan && <p className="d-klein">Maak eerst minstens twee doelgroepen aan op het tabblad Doelgroepen.</p>}
      {aan && !kan && <Melding soort="let-op">Er zijn minder dan twee doelgroepen: het formulier werkt nu weer op de gewone manier. Zet het vinkje uit of maak een doelgroep bij.</Melding>}
      {fout && <Melding soort="fout">{fout}</Melding>}
    </div>
  );
}
