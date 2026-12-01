/**
 * Tempo voor mails in bulk (bevestigingen opnieuw, QR-codes, uitnodigingen). De backend aanvaardt 25 mails per
 * aanvraag; tussen twee reeksen wacht het dashboard 75 seconden. Zo blijft de gedeelde mailbox onder de limiet van
 * Exchange Online (30 berichten per minuut) en ziet de spamfilter geen plotse piek. Zie README, "Achtergrond:
 * limieten bij het versturen van mails".
 */
export const MAILS_PER_REEKS = 25;
export const PAUZE_SECONDEN = 75;

/** Uitleg voor bij een verzendknop. */
export const TEMPO_UITLEG =
  `Er vertrekken ${MAILS_PER_REEKS} mails per reeks, met ${PAUZE_SECONDEN} seconden pauze ertussen (de mailbox mag hoogstens 30 mails per minuut versturen). ` +
  'Laat deze pagina open tot alles verstuurd is.';

/** Hoe lang het ongeveer duurt, als tekst: "ongeveer 5 minuten". */
export function duurTekst(aantal: number): string {
  const reeksen = Math.ceil(aantal / MAILS_PER_REEKS);
  const seconden = Math.max(0, reeksen - 1) * PAUZE_SECONDEN + reeksen * 15;
  return seconden < 90 ? 'minder dan 2 minuten' : `ongeveer ${Math.round(seconden / 60)} minuten`;
}

/** Wacht de pauze tussen twee reeksen af en meldt elke seconde hoeveel er nog over is. */
export function wachtPauze(opTik: (resterend: number) => void, seconden = PAUZE_SECONDEN): Promise<void> {
  return new Promise((klaar) => {
    let rest = seconden;
    opTik(rest);
    const t = setInterval(() => {
      rest--;
      if (rest <= 0) {
        clearInterval(t);
        klaar();
      } else opTik(rest);
    }, 1000);
  });
}
