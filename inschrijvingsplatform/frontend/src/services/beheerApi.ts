import { ApiFout } from '../types';
import { BASIS } from './api';
import type { Voettekst } from './installatie';

/** Aanroepen voor het beheer. De sessie zit in een HttpOnly-cookie; hier is geen token om te bewaren. */
export async function call<T>(pad: string, init?: { method?: string; body?: unknown; ruw?: { data: Blob; type: string } }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${BASIS}${pad}`, {
      method: init?.method ?? 'GET',
      credentials: 'include',
      headers: { 'Content-Type': init?.ruw?.type ?? 'application/json' },
      body: init?.ruw ? init.ruw.data : init?.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiFout('NETWERK', 'Geen verbinding. Controleer je internet en probeer opnieuw.');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiFout(data?.fout ?? 'SERVERFOUT', data?.melding ?? 'Er ging iets mis.', data?.velden, data?.id);
  return data as T;
}

export interface LaatsteScholenUpdate {
  datum: string;
  aantal: number;
  nieuw: number;
  gewijzigd: number;
  inactief: number;
}

export interface ScholenStatus {
  regio: string[];
  regioNaam: string;
  actief: number;
  inactief: number;
  inRegio: number;
  laatsteUpdate: LaatsteScholenUpdate | null;
}

export type Rol = 'platformbeheerder' | 'schoolbeheerder' | 'organisator' | 'onthaal';

export interface EvenementKort {
  id: string;
  titel: string;
  slug: string;
  start: string;
  eind: string;
  status: string;
  inschrijvingTot: string | null;
  deelnemers: number;
  wachtlijst: number;
  bewaartermijn: number;
  heeftPrivacytekst: number;
  mailMislukt: number;
}

export interface Profiel {
  email: string;
  rol: Rol;
  /** Rechten uit de actieve modules (backend/src/kern/register.ts). Gebruik deze in plaats van de rolnaam. */
  rechten: string[];
  voornaam: string;
  naam: string;
  heeftWachtwoord: boolean;
  heeftAuthenticator: boolean;
  passkeys: { id: string; naam: string; aangemaakt: string; laatstGebruikt: string | null }[];
  evenementen: EvenementKort[];
}

export interface BeheerGebruiker {
  id: string;
  voornaam: string;
  naam: string;
  email: string;
  actief: number;
  rol: Rol;
  heeftAuthenticator: number;
  heeftWachtwoord: number;
  aantalPasskeys: number;
  uitnodigingOpen: number;
  laatsteAanmelding: string | null;
  evenementIds: string[];
}

export interface Uitnodiging {
  uitnodigingscode: string;
  geldigTot: string;
}

export interface Koppeling {
  geheim: string;
  otpauth: string;
}

export type MeldingStatus = 'nieuw' | 'in_behandeling' | 'afgehandeld';

export interface Logregel {
  t: string;
  niveau: string;
  bericht: string;
}

/** Een melding zoals de API ze teruggeeft (omschrijving en e-mail al ontsleuteld). */
export interface BeheerMelding {
  melding_id: string;
  referentie: string;
  type: 'probleem' | 'wens';
  status: MeldingStatus;
  omschrijving: string;
  email: string | null;
  pagina: string | null;
  app_versie: string | null;
  browser: string | null;
  context: Record<string, string | number | boolean | null> | null;
  logboek: Logregel[];
  screenshot: string | null;
  created_at: string;
}

export interface ImportRij {
  ingediendOp: string | null;
  schooljaar: string | null;
  klas: string | null;
  schoolId: string | null;
  schoolAndere: string | null;
  kindVoornaam: string | null;
  kindNaam: string | null;
  email: string | null;
  telefoon: string | null;
  opmerkingen: string | null;
  ouderVoornaam: string | null;
  ouderNaam: string | null;
  /** Bij een twijfel: bestaande persoon, 'rij:<n>' (kind van een eerdere rij) of 'nieuw'. */
  persoonKeuze?: string;
  /** De naam die het gekozen bestaande kind voortaan krijgt (leeg = de bestaande naam blijft). */
  persoonNaam?: { voornaam: string; naam: string };
}

/** Nakijkstap: per rij nieuw of bestaand contact (gezin), en zelfde, twijfel of nieuw kind. */
export interface PersoonControle {
  contact: 'nieuw' | 'bestaand' | 'geen';
  status: 'zelfde' | 'twijfel' | 'nieuw' | 'geen';
  kandidaten: { id: string; naam: string; voornaam: string; familienaam: string }[];
}

export interface UitnodigingOverzicht {
  nogNietIngeschreven: number;
  contacten: number;
  aangemaakt: number;
  verstuurd: number;
  gebruikt: number;
  afgemeld: number;
}

/** Statistieken van één import (enkel aantallen, geen persoonsgegevens). */
export interface ImportStatistiek {
  id: string;
  /** Evenement (schooljaar) waar de import bij hoort, of null. */
  evenementId: string | null;
  naam: string;
  bestandsnaam: string | null;
  aantal: number;
  geanonimiseerdOp: string | null;
  aangemaakt: string;
  scholen: { school: string; soort: 'lijst' | 'andere' | 'leeg'; aantal: number }[];
  klassen: { klas: string; aantal: number }[];
  maanden: { maand: string; aantal: number }[];
  schooljaren: { schooljaar: string; aantal: number }[];
  controle: {
    zonderEmail: number; dubbeleAdressen: number; ookIngeschreven: number; ookInAndereImport: number; adressen: number;
    kinderen: number; kinderenIngeschreven: number;
  };
}

export interface LijstVoorinschrijving {
  id: string;
  persoonId: string | null;
  contactId: string | null;
  voornaam: string;
  familienaam: string;
  email: string | null;
  telefoon: string | null;
  /** Naam van de ouder (het contact). */
  ouder: string | null;
  opmerkingen: string | null;
  ingediendOp: string | null;
  school: string;
  schoolId: string | null;
  schoolAndere: string | null;
  klas: string | null;
  schooljaar: string | null;
  /** De inschrijving van dit kind voor het evenement van de import. */
  deelnemerId: string | null;
  /** Door een medewerker gekoppeld (kan ongedaan). */
  handmatig: boolean;
  /** Inschrijvingen met hetzelfde e-mailadres. */
  zelfdeAdres: string[];
}

export interface LijstInschrijving {
  id: string;
  persoonId: string | null;
  voornaam: string;
  familienaam: string;
  email: string | null;
  telefoon: string | null;
  ouder: string | null;
  school: string;
  schoolId: string | null;
  klas: string | null;
  ingeschrevenOp: string;
}

export interface ImportLijst extends Pick<EvenementOverzichtData, 'personen' | 'gezinnen' | 'historiek'> {
  /** Evenement van de import; null = geen (of geen toegang). */
  evenementId: string | null;
  voorinschrijvingen: LijstVoorinschrijving[];
  inschrijvingen: LijstInschrijving[];
  afgewezen: { id: string; deelnemerId: string }[];
}

export interface VoorinschrijfFormulierBeheer {
  id: string;
  importId: string;
  slug: string;
  titel: string;
  intro: string | null;
  schooljaar: string | null;
  leerjaarOpties: string[];
  evenementId: string | null;
  privacyTekst: string | null;
  contactEmail: string | null;
  open: boolean;
  aantal: number;
}

export interface Mailopmaak {
  kopBanner: string | null;
  voetBanner: string | null;
  voettekst: string;
  /** Bovenaan het logo van het evenement (Algemeen → Huisstijl) in plaats van de banner bovenaan. */
  logoUitHuisstijl: boolean;
  /** Naam en adres van de afzender onderaan elke mail; leeg = de naam van de installatie (standaardNaam), zonder adres. */
  afzenderNaam: string;
  afzenderAdres: string;
  /** Link naar de privacyverklaring onderaan elke mail; leeg = geen link. */
  privacyUrl: string;
  standaardNaam: string;
  velden: { naam: string; omschrijving: string }[];
  banners: Record<'kop' | 'voet', { breedte: number; hoogte: number; toon: string }>;
}

export interface Mailsjabloon {
  sleutel: string;
  naam: string;
  omschrijving: string;
  /** Kop waaronder de mail staat; de lijst komt al in de volgorde van het verloop. */
  groep: string;
  groepNaam: string;
  module: string;
  velden: { naam: string; omschrijving: string }[];
  standaard: { onderwerp: string; tekst: string };
  aangepast: { onderwerp: string; tekst: string; gewijzigdOp: string; gewijzigdDoor: string | null } | null;
  /** Of "Ruime test" (echte gegevens, enkel naar jezelf) beschikbaar is voor dit sjabloon. */
  heeftSteekproef: boolean;
}

export const post = <T>(pad: string, body: unknown = {}) => call<T>(pad, { method: 'POST', body });

export const beheerApi = {
  profiel: () => call<Profiel>('/api/beheer/ik'),
  afmelden: () => post<{ ok: true }>('/api/auth/afmelden'),
  aanmelden: (email: string, wachtwoord: string, code: string) => post<{ ok: true }>('/api/auth/aanmelden', { email, wachtwoord, code }),
  activeerStart: (email: string, code: string) => post<Koppeling>('/api/auth/activeren/start', { email, code }),
  activeerBevestig: (email: string, code: string, totp: string, wachtwoord: string) =>
    post<{ ok: true }>('/api/auth/activeren/bevestig', { email, code, totp, wachtwoord }),
  passkeyLoginOpties: () => post<any>('/api/auth/passkey/opties'),
  passkeyLogin: (body: unknown) => post<{ ok: true }>('/api/auth/passkey/aanmelden', body),

  // eigen account
  wijzigWachtwoord: (huidig: string, nieuw: string) => post<{ ok: true }>('/api/beheer/account/wachtwoord', { huidig, nieuw }),
  authenticatorStart: () => post<Koppeling>('/api/beheer/account/authenticator/start'),
  authenticatorBevestig: (code: string) => post<{ ok: true }>('/api/beheer/account/authenticator/bevestig', { code }),
  passkeyRegistratieOpties: () => post<any>('/api/beheer/passkeys/opties'),
  passkeyOpslaan: (body: unknown) => post<{ ok: true }>('/api/beheer/passkeys', body),
  passkeyVerwijder: (id: string) => call<{ ok: true }>(`/api/beheer/passkeys/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // medewerkers (platformbeheer)
  gebruikers: () => call<BeheerGebruiker[]>('/api/beheer/gebruikers'),
  maakGebruiker: (g: { voornaam: string; naam: string; email: string; rol: string; evenementIds: string[] }) =>
    post<Uitnodiging & { id: string }>('/api/beheer/gebruikers', g),
  bewerkGebruiker: (id: string, wijziging: Partial<{ voornaam: string; naam: string; rol: string; evenementIds: string[]; actief: boolean }>) =>
    call<{ ok: true }>(`/api/beheer/gebruikers/${id}`, { method: 'PATCH', body: wijziging }),
  resetGebruiker: (id: string) => post<Uitnodiging>(`/api/beheer/gebruikers/${id}/reset`),
  testMail: () => post<{ ok: boolean; provider: string; status?: string; fout?: string }>('/api/beheer/mail/test'),

  // voettekst van de publieke pagina's (Dashboard → Organisatie)
  zetVoettekst: (v: Voettekst) => call<Voettekst>('/api/beheer/organisatie/voettekst', { method: 'PATCH', body: v }),

  // scholenlijst (platformbeheer, Dashboard → Scholen)
  scholenStatus: () => call<ScholenStatus>('/api/beheer/onderwijs/scholen'),
  zetScholenRegio: (provincies: string[]) => call<{ provincies: string[]; naam: string }>('/api/beheer/onderwijs/regio', { method: 'PATCH', body: { provincies } }),
  /** Een bestand van Onderwijs Vlaanderen, via de API (hun server laat de browser niet rechtstreeks toe). */
  async scholenBron(bestand: 'instellingen' | 'locaties'): Promise<string> {
    let res: Response;
    try {
      res = await fetch(`${BASIS}/api/beheer/onderwijs/bron/${bestand}`, { credentials: 'include' });
    } catch {
      throw new ApiFout('NETWERK', 'Geen verbinding. Controleer je internet en probeer opnieuw.');
    }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiFout(data?.fout ?? 'SERVERFOUT', data?.melding ?? 'De scholenlijst kon niet opgehaald worden.');
    }
    return res.text();
  },
  scholenStuk: (rijen: unknown[]) => post<{ nieuw: number; gewijzigd: number }>('/api/beheer/onderwijs/scholen/stuk', { rijen }),
  scholenAfronden: (body: { sleutels: string[]; nieuw: number; gewijzigd: number }) => post<LaatsteScholenUpdate>('/api/beheer/onderwijs/scholen/afronden', body),

  // meldingen via de knop "Probleem of idee?" (platformbeheer)
  meldingen: () => call<BeheerMelding[]>('/api/beheer/meldingen'),
  zetStatusMelding: (id: string, status: MeldingStatus) => call<{ ok: true }>(`/api/beheer/meldingen/${id}`, { method: 'PATCH', body: { status } }),
  /** Het pad komt van de API (/api/beheer/meldingen/<id>/screenshot); zelfde hostnaam, dus de sessiecookie gaat mee. */
  screenshotUrl: (pad: string) => `${BASIS}${pad}`,

  // voorinschrijvingen (import uit een extern bestand)
  voorinschrijvingenStatistieken: () => call<ImportStatistiek[]>('/api/beheer/voorinschrijvingen/statistieken'),
  importeerVoorinschrijvingen: (body: { naam: string; bestandsnaam: string; rijen: ImportRij[]; evenementId?: string | null }) =>
    post<{ importId: string; aantal: number }>('/api/beheer/voorinschrijvingen/importen', body),
  controleerPersonen: (rijen: Pick<ImportRij, 'email' | 'kindVoornaam' | 'kindNaam'>[]) => post<PersoonControle[]>('/api/beheer/voorinschrijvingen/personen', { rijen }),
  voorinschrijvingenLijst: (importId: string) => call<ImportLijst>(`/api/beheer/voorinschrijvingen/importen/${importId}/lijst`),
  koppelVoorinschrijvingen: (importId: string, koppelingen: { id: string; deelnemerId: string; soort: 'zelfde' | 'ander' | 'los' }[]) =>
    post<{ ok: true; aantal: number }>(`/api/beheer/voorinschrijvingen/importen/${importId}/koppelingen`, { koppelingen }),
  wijzigVoorinschrijving: (id: string, w: Pick<LijstVoorinschrijving, 'voornaam' | 'familienaam' | 'email' | 'telefoon' | 'schoolId' | 'schoolAndere' | 'klas' | 'schooljaar' | 'opmerkingen'>) =>
    call<{ ok: true }>(`/api/beheer/voorinschrijvingen/rijen/${id}`, { method: 'PATCH', body: w }),
  uitnodigingOverzicht: (importId: string, evenementId: string) =>
    call<UitnodigingOverzicht>(`/api/beheer/voorinschrijvingen/importen/${importId}/uitnodigingen/${evenementId}`),
  verstuurUitnodigingen: (importId: string, evenementId: string, soort: 'uitnodiging' | 'herinnering') =>
    post<{ verstuurd: number; mislukt: number; resterend: number }>(`/api/beheer/voorinschrijvingen/importen/${importId}/uitnodigingen/${evenementId}`, { soort }),
  anonimiseerImport: (id: string) => post<{ ok: true }>(`/api/beheer/voorinschrijvingen/importen/${id}/anonimiseer`),
  verwijderImport: (id: string) => call<{ ok: true }>(`/api/beheer/voorinschrijvingen/importen/${id}`, { method: 'DELETE' }),

  voorinschrijfFormulieren: () => call<VoorinschrijfFormulierBeheer[]>('/api/beheer/voorinschrijvingen/formulieren'),
  maakVoorinschrijfFormulier: (w: Partial<VoorinschrijfFormulierBeheer>) => post<{ id: string; importId: string }>('/api/beheer/voorinschrijvingen/formulieren', w),
  wijzigVoorinschrijfFormulier: (id: string, w: Partial<VoorinschrijfFormulierBeheer>) =>
    call<{ ok: true }>(`/api/beheer/voorinschrijvingen/formulieren/${id}`, { method: 'PATCH', body: w }),

  // mailteksten (module mailsjablonen)
  mailsjablonen: () => call<Mailsjabloon[]>('/api/beheer/mailsjablonen'),
  bewaarSjabloon: (sleutel: string, onderwerp: string, tekst: string) =>
    call<{ ok: true }>(`/api/beheer/mailsjablonen/${sleutel}`, { method: 'PATCH', body: { onderwerp, tekst } }),
  standaardSjabloon: (sleutel: string) => call<{ ok: true }>(`/api/beheer/mailsjablonen/${sleutel}`, { method: 'DELETE' }),
  voorbeeldSjabloon: (sleutel: string, onderwerp: string, tekst: string) =>
    post<{ onderwerp: string; html: string; fouten: { onderwerp: string[]; tekst: string[] } }>(`/api/beheer/mailsjablonen/${sleutel}/voorbeeld`, { onderwerp, tekst }),
  testSjabloon: (sleutel: string, onderwerp: string, tekst: string) =>
    post<{ ok: boolean; aan?: string; provider?: string; fout?: string }>(`/api/beheer/mailsjablonen/${sleutel}/test`, { onderwerp, tekst }),
  ruimTestSjabloon: (sleutel: string, onderwerp: string, tekst: string) =>
    post<{ ok: boolean; verzonden?: number; totaal?: number; aan?: string; provider?: string; fout?: string }>(`/api/beheer/mailsjablonen/${sleutel}/ruimetest`, { onderwerp, tekst }),

  mailopmaak: () => call<Mailopmaak>('/api/beheer/mailsjablonen/opmaak'),
  bewaarVoettekst: (voettekst: string) => call<{ ok: true }>('/api/beheer/mailsjablonen/opmaak', { method: 'PATCH', body: { voettekst } }),
  bewaarAfzender: (afzenderNaam: string, afzenderAdres: string, privacyUrl: string) =>
    call<{ ok: true }>('/api/beheer/mailsjablonen/opmaak', { method: 'PATCH', body: { afzenderNaam, afzenderAdres, privacyUrl } }),
  bewaarLogoUitHuisstijl: (logoUitHuisstijl: boolean) =>
    call<{ ok: true }>('/api/beheer/mailsjablonen/opmaak', { method: 'PATCH', body: { logoUitHuisstijl } }),
  uploadBanner: (plaats: 'kop' | 'voet', bestand: File) =>
    call<{ ok: true; afmetingen: { breedte: number; hoogte: number } }>(`/api/beheer/mailsjablonen/opmaak/${plaats}`, { method: 'POST', ruw: { data: bestand, type: bestand.type } }),
  verwijderBanner: (plaats: 'kop' | 'voet') => call<{ ok: true }>(`/api/beheer/mailsjablonen/opmaak/${plaats}`, { method: 'DELETE' }),

  // gegevens van één inschrijving (Overzicht, Aanwezigheid)
  gegevens: (deelnemerId: string) => call<DeelnemerGegevens>(`/api/beheer/deelnemers/${deelnemerId}/gegevens`),
  wijzigGegevens: (deelnemerId: string, g: Partial<DeelnemerGegevens>) =>
    call<{ ok: true; gewijzigd: string[] }>(`/api/beheer/deelnemers/${deelnemerId}/gegevens`, { method: 'PATCH', body: g }),
  verwijderGegevens: (deelnemerId: string) => call<{ ok: true }>(`/api/beheer/deelnemers/${deelnemerId}/gegevens`, { method: 'DELETE' }),
  mailOpnieuw: (deelnemerId: string, soort: 'laatste' | 'bevestiging') =>
    post<{ id: string; ok: boolean; melding: string; naam: string }>(`/api/beheer/deelnemers/${deelnemerId}/mail-opnieuw`, { soort }),
  voorinschrijvingInfo: (deelnemerId: string) =>
    call<{ beschikbaar: boolean; formulier?: string; ingediendOp?: string | null }>(`/api/beheer/voorinschrijvingen/deelnemers/${deelnemerId}`),
  voorinschrijvingOpnieuw: (deelnemerId: string) => post<{ ok: boolean; melding: string }>(`/api/beheer/voorinschrijvingen/deelnemers/${deelnemerId}`),
  zetGeenMails: (deelnemerId: string, aan: boolean) => post<{ ok: true; geenMails: boolean }>(`/api/beheer/deelnemers/${deelnemerId}/geen-mails`, { aan }),

  csvUrl: (evenementId: string) => `${BASIS}/api/beheer/evenementen/${evenementId}/deelnemers.csv`,

  // bevestiging opnieuw sturen
  bevestigingen: (evenementId: string) => call<{ deelnemers: BevestigingRij[]; perKeer: number }>(`/api/beheer/evenementen/${evenementId}/bevestigingen`),
  stuurBevestigingen: (evenementId: string, ids: string[]) =>
    post<{ uitslagen: { id: string; ok: boolean; melding: string }[] }>(`/api/beheer/evenementen/${evenementId}/bevestigingen`, { ids }),
};

export interface DeelnemerGegevens {
  id: string;
  referentie: string;
  voornaam: string;
  naam: string;
  email: string;
  contactVoornaam: string;
  contactNaam: string;
  telefoon: string;
  schoolId: string;
  schoolAndere: string;
  gemeente: string;
  leerjaar: string;
  functie: string;
  opmerkingen: string;
  status: 'actief' | 'geannuleerd';
  geanonimiseerd: boolean;
  /** Opt-out van het e-mailadres: geen uitnodigingen, herinneringen of andere mails zonder eigen actie. */
  geenMails: boolean;
  /** Adres bevestigd (link uit een mail geopend of QR-code geladen) en of er een mail terugkwam. */
  emailBevestigdOp: string | null;
  emailTeruggekomenOp: string | null;
  /** Evenement voor volwassenen: geen velden voor een ouder. */
  volwassene: boolean;
  /** De laatste mail aan deze inschrijving (enkel soort, tijdstip, resultaat); opnieuw = opnieuw te sturen. */
  laatsteMail: { type: string; naam: string; op: string; status: string; opnieuw: boolean } | null;
}

export interface BevestigingRij {
  id: string;
  referentie: string;
  voornaam: string;
  naam: string;
  email: string;
  ingeschrevenOp: string;
  /** De laatste mail aan deze inschrijving: verzonden, mislukt, of geen mail geregistreerd. */
  stand: 'verzonden' | 'mislukt' | 'onbekend';
  laatsteMailOp: string | null;
  /** Opt-out van het e-mailadres: wordt niet verstuurd. */
  geenMails: boolean;
  /** Adres werkt (link uit een mail geopend of QR-code geladen). */
  bevestigdOp: string | null;
  /** Een mail kwam terug: eerst het adres verbeteren. */
  teruggekomenOp: string | null;
}

export type InstellingSoort = 'evenement' | 'doelgroep' | 'dag' | 'dagdeel' | 'tijdsblok' | 'sessie' | 'locatie' | 'sessiesoort';

export interface InstellingVeld {
  naam: string;
  label: string;
  type: 'tekst' | 'lang' | 'datum' | 'uur' | 'datumtijd' | 'getal' | 'jaNee' | 'keuze' | 'slug' | 'email' | 'lijst' | 'ref' | 'kleur' | 'logo' | 'icoon';
  verplicht?: boolean;
  opties?: { waarde: string; label: string }[];
  ref?: 'doelgroep' | 'soort' | 'locatie' | 'contact';
  min?: number;
  max?: number;
  hulp?: string;
  standaard?: unknown;
}

export const instellingenApi = {
  lees: (evenementId: string) => call<any>(`/api/beheer/evenementen/${encodeURIComponent(evenementId)}/instellingen`),
  wijzig: (soort: InstellingSoort, id: string, waarden: Record<string, unknown>) =>
    call<{ ok: true }>(`/api/beheer/instellingen/${soort}/${encodeURIComponent(id)}`, { method: 'PATCH', body: { waarden } }),
  /** Zonder volgorde in de waarden komt het nieuwe onderdeel onderaan. Met doelgroepId (enkel een tijdsblok): enkel voor die doelgroep. */
  maak: (soort: InstellingSoort, ouderId: string | null, waarden: Record<string, unknown>, doelgroepId?: string) =>
    post<{ id: string }>(`/api/beheer/instellingen/${soort}`, { ouderId, waarden, ...(doelgroepId ? { doelgroepId } : {}) }),
  verwijder: (soort: InstellingSoort, id: string) =>
    call<{ ok: true }>(`/api/beheer/instellingen/${soort}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  /** De momenten en tijdsblokken van één doelgroep ineens zetten; alles wat er niet bij staat, valt weg. */
  doelgroepMomenten: (doelgroepId: string, dagdelen: string[], tijdsblokken: string[]) =>
    call<{ ok: true }>(`/api/beheer/instellingen/doelgroep/${encodeURIComponent(doelgroepId)}/momenten`, {
      method: 'PATCH',
      body: { dagdelen, tijdsblokken },
    }),
  /** Eén lokaal aan alle lesjes met dezelfde sessiecode, binnen één evenement. */
  lokaalOpCode: (evenementId: string, code: string, locatieId: string | null) =>
    post<{ aantal: number }>('/api/beheer/instellingen/lokaal-op-code', { evenementId, code, locatieId }),
  uploadLogo: (evenementId: string, bestand: File) =>
    call<{ logo: string }>(`/api/beheer/evenementen/${encodeURIComponent(evenementId)}/logo`, { method: 'POST', ruw: { data: bestand, type: bestand.type } }),
  verwijderLogo: (evenementId: string) => call<{ ok: true }>(`/api/beheer/evenementen/${encodeURIComponent(evenementId)}/logo`, { method: 'DELETE' }),
  uploadIcoon: (evenementId: string, bestand: File) =>
    call<{ icoon: string }>(`/api/beheer/evenementen/${encodeURIComponent(evenementId)}/icoon`, { method: 'POST', ruw: { data: bestand, type: bestand.type } }),
  verwijderIcoon: (evenementId: string) => call<{ ok: true }>(`/api/beheer/evenementen/${encodeURIComponent(evenementId)}/icoon`, { method: 'DELETE' }),
};

export const kopieerApi = {
  /** Lesjes naar andere tijdsblokken; een lesje dat er al staat (zelfde code of titel) wordt overgeslagen. */
  sessies: (ids: string[], naar: string[]) =>
    post<{ gekopieerd: number; overgeslagen: { titel: string; tijdsblok: string }[] }>('/api/beheer/kopieer', { soort: 'sessies', ids, naar }),
  /** Een moment (dagdeel) met tijdsblokken en lesjes naar andere dagen. */
  dagdeel: (id: string, naar: string[]) => post<{ gekopieerd: number }>('/api/beheer/kopieer', { soort: 'dagdeel', ids: [id], naar }),
};

// ---------------------------------------------------------------------------
// Rapporten
// ---------------------------------------------------------------------------
export interface RapportDeelnemer {
  voornaam: string;
  naam: string;
  school: string;
  leerjaar: string;
  status: 'bevestigd' | 'wachtlijst';
}

export interface RapportSessie {
  id: string;
  titel: string;
  locatieId: string | null;
  lokaal: string | null;
  lesgever: string | null;
  lesgeverEmail: string | null;
  capaciteit: number | null;
  status: string;
  zichtbaar: boolean;
  bevestigd: number;
  wachtlijst: number;
  deelnemers: RapportDeelnemer[];
}

export interface RapportTijdsblok {
  id: string;
  naam: string;
  startUur: string;
  eindUur: string;
  sessies: RapportSessie[];
  zonderKeuze: RapportDeelnemer[];
}

export interface RapportDagdeel {
  id: string;
  naam: string;
  startUur: string;
  eindUur: string;
  capaciteit: number | null;
  status: string;
  ingeschreven: number;
  tijdsblokken: RapportTijdsblok[];
}

export interface Rapport {
  kanSchrijven: boolean;
  evenement: { id: string; titel: string; slug: string };
  teksten: Record<string, string>;
  locaties: { waarde: string; label: string }[];
  dagen: { id: string; naam: string; datum: string; dagdelen: RapportDagdeel[] }[];
}

const rapportPad = (id: string) => `/api/beheer/evenementen/${encodeURIComponent(id)}/rapport`;

export const rapportApi = {
  lees: (evenementId: string) => call<Rapport>(rapportPad(evenementId)),
  bewaarTeksten: (evenementId: string, teksten: Record<string, string>) =>
    call<{ teksten: Record<string, string> }>(`${rapportPad(evenementId)}/teksten`, { method: 'PATCH', body: { teksten } }),
  mail: (evenementId: string, sessieIds: string[]) =>
    post<{ verzonden: number; zonderAdres: string[]; mislukt: string[] }>(`${rapportPad(evenementId)}/mail`, { sessieIds }),
};

// ---------------------------------------------------------------------------
// Etiketten
// ---------------------------------------------------------------------------
export interface EtiketRegel {
  tekst: string;
  pt: number;
  vet: boolean;
  /** Op één lijn, zo groot mogelijk tot `pt`. */
  passend: boolean;
  /** Herhaald voor elk lesje van de deelnemer. */
  perLesje: boolean;
}

export interface EtiketInstellingen {
  blad: { breedte: number; hoogte: number };
  kolommen: number;
  rijen: number;
  marge: { boven: number; onder: number; links: number; rechts: number };
  tussen: { horizontaal: number; verticaal: number };
  binnen: number;
  regels: EtiketRegel[];
  /** QR-code voor de check-in rechts op het etiket (grootte in mm); null of ontbrekend = geen. */
  qr?: { mm: number } | null;
  /** Kleur van de sessie vóór de regels van elk lesje: balkje of bolletje (grootte in mm); null of ontbrekend = geen. */
  kleur?: { vorm: 'balk' | 'bol'; mm: number } | null;
}

export interface EtiketLesje {
  titel: string;
  /** Kleur van de sessie (#rrggbb), of null. */
  kleur: string | null;
  locatieId: string | null;
  dagdeelId: string;
  moment: string;
  startUur: string;
  eindUur: string;
}

export interface EtiketDeelnemer {
  voornaam: string;
  naam: string;
  school: string;
  leerjaar: string;
  doelgroep: string;
  dagdelen: string[];
  lesjes: EtiketLesje[];
  /** Check-in-link (zelfde als de QR-code in de mail), voor de QR-code op het etiket. */
  checkin: string;
}

export interface EtiketLokaal {
  id: string;
  naam: string;
  lokaal: string | null;
  gebouw: string | null;
  verdieping: string | null;
}

export interface Etiketten {
  kanSchrijven: boolean;
  evenement: { id: string; titel: string; slug: string };
  instellingen: EtiketInstellingen | null;
  dagdelen: { id: string; naam: string }[];
  lokalen: EtiketLokaal[];
  deelnemers: EtiketDeelnemer[];
}

const etiketPad = (id: string) => `/api/beheer/evenementen/${encodeURIComponent(id)}/etiketten`;

export const etiketApi = {
  lees: (evenementId: string) => call<Etiketten>(etiketPad(evenementId)),
  bewaar: (evenementId: string, instellingen: EtiketInstellingen | null) =>
    call<{ instellingen: EtiketInstellingen | null }>(`${etiketPad(evenementId)}/instellingen`, { method: 'PATCH', body: { instellingen } }),
  zetVerdieping: (evenementId: string, locatieId: string, verdieping: string) =>
    call<{ verdieping: string | null }>(`${etiketPad(evenementId)}/lokalen/${encodeURIComponent(locatieId)}`, { method: 'PATCH', body: { verdieping } }),
};

// ---------------------------------------------------------------------------
// Historiek: vorige jaren importeren, overzicht per evenement, dubbels
// ---------------------------------------------------------------------------
export interface ProgrammaSessie { sleutel: string; titel: string }
export interface ProgrammaTijdsblok { sleutel: string; naam: string; start: string; eind: string; sessies: ProgrammaSessie[] }
export interface ProgrammaDagdeel { sleutel: string; naam: string; start: string; eind: string; tijdsblokken: ProgrammaTijdsblok[] }
export interface ProgrammaDag { sleutel: string; naam: string; datum: string; dagdelen: ProgrammaDagdeel[] }

export interface InschrijvingImportRij {
  ingediendOp: string | null;
  email: string | null;
  ouderVoornaam: string | null;
  ouderNaam: string | null;
  telefoon: string | null;
  kindVoornaam: string | null;
  kindNaam: string | null;
  schoolId: string | null;
  schoolAndere: string | null;
  leerjaar: string | null;
  doelgroep: string | null;
  dagdeel: string | null;
  sessies: string[];
  aanwezig: boolean;
  opmerkingen: string | null;
  persoonKeuze?: string;
}

export interface ImportVerslag {
  geimporteerd: number;
  vervangen: number;
  dubbelInBestand: number;
  alIngeschreven: number;
  zonderNaam: number;
  zonderMoment: number;
  lesjes: number;
  nieuweKinderen: number;
  programma: { dagen: number; dagdelen: number; tijdsblokken: number; sessies: number };
}

export interface SessiegeverVerslag { nieuw: number; bestaand: number; gekoppeld: number; ongeldig: number; buitenDomein: number; lesjesNietGevonden: string[] }

export interface OverzichtInschrijving {
  id: string;
  persoonId: string | null;
  contactId: string | null;
  voornaam: string | null;
  naam: string | null;
  email: string | null;
  ouder: string | null;
  /** Voor- en achternaam van de ouder. */
  ouderNaam: string | null;
  gemeente: string | null;
  ingeschrevenOp: string;
  status: 'actief' | 'geannuleerd';
  school: string;
  leerjaar: string | null;
  doelgroep: string | null;
  momenten: { id: string; dag: string; datum: string; dagdeel: string; aanwezig: boolean }[];
  lesjes: { id: string; tijdsblok: string; start: string; titel: string; wachtlijst: boolean; klas: string | null }[];
  voorinschrijving: boolean;
}

export interface OverzichtVoorinschrijving {
  id: string;
  persoonId: string | null;
  contactId: string | null;
  naam: string | null;
  ingediendOp: string | null;
  school: string;
  klas: string | null;
  schooljaar: string | null;
  ingeschreven: boolean;
}

export interface HistoriekItem {
  soort: 'inschrijving' | 'voorinschrijving';
  evenementId: string | null;
  evenement: string | null;
  schooljaar: string | null;
  datum: string | null;
  school: string | null;
  leerjaar: string | null;
  detail: string | null;
  aanwezig?: boolean;
  geannuleerd?: boolean;
}

export interface EvenementOverzichtData {
  evenement: { id: string; titel: string; schooljaar: string };
  inschrijvingen: OverzichtInschrijving[];
  voorinschrijvingen: OverzichtVoorinschrijving[];
  personen: Record<string, { naam: string; contactId: string }>;
  gezinnen: Record<string, string[]>;
  historiek: Record<string, HistoriekItem[]>;
}

export const historiekApi = {
  maakVorigEvenement: (w: { schooljaar: string; titel: string; slug: string; bewaarTot: string }) => post<{ id: string }>('/api/beheer/historiek/evenementen', w),
  controleerKinderen: (rijen: Pick<InschrijvingImportRij, 'email' | 'kindVoornaam' | 'kindNaam' | 'dagdeel'>[]) =>
    post<PersoonControle[]>('/api/beheer/historiek/kinderen', { rijen }),
  importeerInschrijvingen: (evenementId: string, body: { programma: ProgrammaDag[]; rijen: InschrijvingImportRij[] }) =>
    post<ImportVerslag>(`/api/beheer/historiek/evenementen/${evenementId}/inschrijvingen`, body),
  importeerSessiegevers: (evenementId: string, rijen: { voornaam: string; naam: string; email: string; lesjes: string | null }[]) =>
    post<SessiegeverVerslag>(`/api/beheer/historiek/evenementen/${evenementId}/sessiegevers`, { rijen }),
  overzicht: (evenementId: string) => call<EvenementOverzichtData>(`/api/beheer/historiek/evenementen/${evenementId}/overzicht`),
  voegSamen: (evenementId: string, behoud: string, weg: string[]) =>
    post<{ ok: true; geannuleerd: number }>(`/api/beheer/historiek/evenementen/${evenementId}/dubbels/samenvoegen`, { behoud, weg }),
  mailVraag: (evenementId: string, deelnemers: string[], onderwerp: string, tekst: string) =>
    post<{ verstuurd: number; mislukt: number; aan: string[] }>(`/api/beheer/historiek/evenementen/${evenementId}/dubbels/mail`, { deelnemers, onderwerp, tekst }),
  koppelImportAanEvenement: (importId: string, evenementId: string | null) =>
    call<{ ok: true }>(`/api/beheer/voorinschrijvingen/importen/${importId}`, { method: 'PATCH', body: { evenementId } }),
};

// ---------------------------------------------------------------------------
// Contactenlijst (kern)
// ---------------------------------------------------------------------------
export interface ContactVermelding { soort: string; omschrijving: string; evenementId: string | null; link: string | null; datum: string | null }
export interface Contact {
  id: string;
  naam: string;
  email: string | null;
  telefoon: string | null;
  soorten: string[];
  extern: boolean;
  vermeldingen: ContactVermelding[];
  personen: { naam: string; vermeldingen: ContactVermelding[] }[];
}

export const contactenApi = {
  lijst: () => call<{ extern: boolean; contacten: Contact[] }>('/api/beheer/contacten'),
  toevoegen: (groep: string, rijen: { voornaam: string; naam: string; email: string }[]) =>
    post<{ groep: string; nieuw: number; bestaand: number; ongeldig: number; buitenOrganisatie: number }>('/api/beheer/contacten/toevoegen', { groep, rijen }),
  lesgeversToevoegen: (rijen: { voornaam: string; naam: string; email: string }[]) =>
    post<{ nieuw: number; bestaand: number; buitenDomein: number; ongeldig: number }>('/api/beheer/sessiegevers/toevoegen', { rijen }),
  uitGroep: (id: string, groep: string) => post<{ ok: true }>('/api/beheer/contacten/uit-groep', { id, groep }),
};
