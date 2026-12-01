import { emailVoorstel, naamInAdres } from '../services/emailControle';

/**
 * Onder een e-mailveld (zie services/emailControle.ts), enkel als voorstel, nooit blokkerend:
 * - een tikfout in het domein: "Bedoelde je …@gmail.com?" met een knop om over te nemen;
 * - een naam die bijna (maar niet juist) in het adres staat: "Is je e-mailadres juist geschreven?".
 */
export function EmailVoorstel({ email, onKies, namen = [] }: { email: string; onKies: (email: string) => void; namen?: (string | null | undefined)[] }) {
  const voorstel = emailVoorstel(email);
  if (voorstel) {
    return (
      <p className="email-voorstel" role="status">
        Bedoelde je <strong className="pii">{voorstel}</strong>?{' '}
        <button type="button" className="email-voorstel__knop" onClick={() => onKies(voorstel)}>Ja, gebruik dit adres</button>
      </p>
    );
  }
  const naam = naamInAdres(email, namen);
  if (!naam) return null;
  return (
    <p className="email-voorstel" role="status">
      Is je e-mailadres juist geschreven? Er staat <strong className="pii">{naam.inAdres}</strong>, de naam is <strong className="pii">{naam.naam}</strong>.
    </p>
  );
}
