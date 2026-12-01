import { beheerApi, type EvenementKort, type Profiel } from '../services/beheerApi';
import { isModuleActief, type Installatie } from '../services/installatie';
import { etiketUrl } from './Etiketten';
import { rapportUrl } from './Rapporten';

/**
 * De links van één evenement: in de lijst Evenementen (op twee regels) en in de zijbalk onder het gekozen
 * evenement. Eén lijst, zodat beide plaatsen altijd dezelfde links tonen.
 *   regel 1: pagina's van het evenement · regel 2: downloads en het formulier
 */
export interface EvenementLink {
  label: string;
  href: string;
  regel: 1 | 2;
  soort: 'pagina' | 'download' | 'extern';
}

export function evenementLinks(e: EvenementKort, profiel: Profiel, installatie: Installatie): EvenementLink[] {
  const mag = (r: string) => profiel.rechten.includes(r);
  const actief = (m: string) => isModuleActief(installatie, m);
  const links: (EvenementLink | false)[] = [
    actief('historiek') && mag('historiek.bekijken') && { label: 'Overzicht', href: `/dashboard/evenementen/${e.id}/overzicht`, regel: 1, soort: 'pagina' },
    { label: 'Instellingen', href: `/dashboard/evenementen/${e.id}`, regel: 1, soort: 'pagina' },
    mag('evenementen.overzicht_aanwezigen') && { label: 'Aanwezigheid', href: `/dashboard/evenementen/${e.id}/aanwezigheid`, regel: 1, soort: 'pagina' },
    actief('rapporten') && { label: 'Rapporten', href: rapportUrl(e.id), regel: 1, soort: 'pagina' },
    actief('etiketten') && { label: 'Etiketten', href: etiketUrl(e.id), regel: 1, soort: 'pagina' },
    { label: 'Deelnemers (Excel)', href: beheerApi.csvUrl(e.id), regel: 2, soort: 'download' },
    { label: 'Formulier ↗', href: `/${e.slug}`, regel: 2, soort: 'extern' },
  ];
  return links.filter((l): l is EvenementLink => !!l);
}

/** Is deze link de huidige pagina? (pad zonder ?query; Instellingen enkel op het pad zelf) */
export const isHuidig = (l: EvenementLink, pad: string) => l.soort === 'pagina' && l.href.split('?')[0] === pad;

/** Het evenement uit het pad /dashboard/evenementen/<id>[/…], of null. */
export const evenementUitPad = (pad: string) => /^\/dashboard\/evenementen\/([A-Za-z0-9-]{1,64})(?:\/|$)/.exec(pad)?.[1] ?? null;
