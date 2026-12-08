import { useInstallatie, type Voettekst as VoettekstGegevens } from '../services/installatie';

/**
 * Gegevens van de school onderaan de publieke pagina's (formulier, voorinschrijven, eigen inschrijving).
 * In te stellen bij Dashboard → Organisatie; zonder gegevens staat er niets. `gegevens`: voor het voorbeeld daar.
 */
export function Voettekst({ gegevens }: { gegevens?: VoettekstGegevens }) {
  const { voettekst } = useInstallatie();
  const v = gegevens ?? voettekst;
  if (!Object.values(v).some(Boolean)) return null;
  const website = v.website.replace(/^https:\/\//, '').replace(/\/$/, '');
  return (
    <footer className="voettekst">
      {v.naam && <strong>{v.naam}</strong>}
      {v.adres && <span>{v.adres}</span>}
      {(v.telefoon || v.email || v.website) && (
        <span className="voettekst__contact">
          {v.telefoon && <a href={`tel:${v.telefoon.replace(/[^\d+]/g, '')}`}>{v.telefoon}</a>}
          {v.email && <a href={`mailto:${v.email}`}>{v.email}</a>}
          {v.website && <a href={v.website} target="_blank" rel="noreferrer">{website}</a>}
        </span>
      )}
      {v.extra && <span className="voettekst__extra">{v.extra}</span>}
      {v.privacyUrl && <a href={v.privacyUrl} target="_blank" rel="noreferrer">Privacyverklaring</a>}
    </footer>
  );
}
