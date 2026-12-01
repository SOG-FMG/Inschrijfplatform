import type { Env } from '../types';

/**
 * Mailsjablonen (kern). Een module meldt haar mails in haar manifest (mailsjablonen): een sleutel, de velden die
 * erin kunnen, en de standaardtekst. De module "mailsjablonen" laat beheerders de tekst aanpassen; die aangepaste
 * tekst staat in de tabel mailsjablonen en wordt bij het versturen gebruikt (zie verstuur in mail.ts).
 *
 * Opmaak van een sjabloon (gewone tekst, geen HTML):
 *   lege regel            nieuwe alinea
 *   **vet**               vet
 *   - item                lijst (elke regel van de alinea moet met "- " beginnen); twee spaties ervoor = één niveau dieper
 *   {{veld}}              waarde van het veld (tekst wordt veilig gemaakt; blokken zoals een lijst met links blijven)
 *   {{#veld}}…{{/veld}}   enkel als het veld ingevuld is      {{^veld}}…{{/veld}}  enkel als het leeg is
 */

/** Een veldwaarde: tekst (wordt ge-escaped) of een kant-en-klaar HTML-blok (lijst, link, tabel). */
export type Veldwaarde = string | { html: string } | null | undefined;
export type Velden = Record<string, Veldwaarde>;

export interface SjabloonVeld {
  naam: string;
  omschrijving: string;
  /** Voorbeeldwaarde voor het voorbeeld en de testmail. */
  voorbeeld: Veldwaarde;
}

/**
 * Groepen bij Mailteksten, in de volgorde van het verloop: eerst wat vóór het inschrijven komt, dan de inschrijving
 * zelf, dan wat vlak voor de dag gebeurt, en tot slot de mails aan het team (sessiegevers, lesgevers).
 */
export const SJABLOON_GROEPEN = {
  voor: 'Vóór het inschrijven',
  inschrijving: 'Inschrijving',
  dag: 'Vlak vóór de dag',
  team: 'Sessiegevers en team',
} as const;
export type SjabloonGroep = keyof typeof SJABLOON_GROEPEN;

export interface SjabloonDefinitie {
  sleutel: string;
  naam: string;
  omschrijving: string;
  /** Onder welke kop deze mail staat bij Mailteksten. */
  groep: SjabloonGroep;
  /**
   * Plaats binnen het hele verloop (over alle modules heen), oplopend. Nummers per 10, zodat een nieuwe mail
   * ertussen kan zonder de rest te hernummeren. Zie de lijst in README.md (Een nieuwe mail toevoegen).
   */
  volgorde: number;
  velden: SjabloonVeld[];
  standaard: { onderwerp: string; tekst: string };
  /**
   * Waarom de ontvanger deze mail krijgt, voor de vaste regel onderaan ("Je ontvangt ze omdat …"). Mag velden
   * bevatten, bv. "je een inschrijving deed voor {{evenement}}". Niet aan te passen door beheerders.
   */
  reden: string;
  /**
   * Tot 10 steekproeven met echte gegevens (i.p.v. verzonnen) voor de knop "Ruime test" bij Mailteksten. Enkel
   * de inhoud (naam, momenten, keuzes, …) is echt; actielinks en de QR-code blijven een voorbeeldwaarde, zodat
   * een testmail nooit een werkende persoonlijke link naar iemand anders' inschrijving bevat. Geen functie: de
   * knop staat uit voor dit sjabloon.
   */
  steekproef?: (env: Env, aantal: number) => Promise<Velden[]>;
}

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const ingevuld = (v: Veldwaarde) => (typeof v === 'string' ? v.trim() !== '' : !!v && v.html.trim() !== '');

/** {{#veld}}…{{/veld}} en {{^veld}}…{{/veld}}, ook genest en over meerdere alinea's. */
function secties(tekst: string, velden: Velden): string {
  let vorige: string;
  do {
    vorige = tekst;
    tekst = tekst.replace(/\{\{([#^])(\w+)\}\}([\s\S]*?)\{\{\/\2\}\}/g, (_, soort: string, naam: string, binnen: string) =>
      (soort === '#') === ingevuld(velden[naam]) ? binnen : '',
    );
  } while (tekst !== vorige);
  return tekst;
}

const waarde = (v: Veldwaarde) => (typeof v === 'object' && v ? v.html : esc(v));

/** Tekst binnen een regel: velden invullen, dan vet. In die volgorde, zodat **{{veld}}** ook werkt. */
const inlineHtml = (tekst: string, velden: Velden) =>
  esc(tekst)
    .replace(/\{\{(\w+)\}\}/g, (_, naam: string) => waarde(velden[naam]))
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

/** Een regel "  - tekst": elke twee voorloopspaties is één niveau dieper. */
const LIJSTREGEL = /^( *)-\s+(.*)$/;

/** Geneste <ul>: de eerste regel staat altijd op het bovenste niveau, elke volgende maximaal één niveau dieper dan de vorige. */
function lijstHtml(regels: string[], velden: Velden): string {
  let html = '';
  let vorige = -1;
  for (const regel of regels) {
    const [, inspringen, inhoud] = LIJSTREGEL.exec(regel)!;
    const diepte = Math.max(0, Math.min(Math.floor(inspringen.length / 2), vorige + 1));
    html += diepte > vorige ? '<ul>'.repeat(diepte - vorige) : '</li>' + '</ul></li>'.repeat(vorige - diepte);
    html += `<li>${inlineHtml(inhoud, velden)}`;
    vorige = diepte;
  }
  return html + '</li>' + '</ul>'.repeat(vorige + 1);
}

/** Sjabloontekst → HTML voor de mail. */
export function maakHtml(tekst: string, velden: Velden): string {
  return secties(tekst.replace(/\r\n/g, '\n'), velden)
    .split(/\n\s*\n/)
    .map((alinea) => alinea.trim())
    .filter(Boolean)
    .map((alinea) => {
      // Een alinea die enkel uit één blokveld bestaat (lijst, tabel): zonder <p> eromheen.
      const alleen = /^\{\{(\w+)\}\}$/.exec(alinea);
      if (alleen && typeof velden[alleen[1]] === 'object') return waarde(velden[alleen[1]]);
      const regels = alinea.split('\n');
      if (regels.every((r) => LIJSTREGEL.test(r))) return lijstHtml(regels, velden);
      return `<p>${regels.map((r) => inlineHtml(r, velden)).join('<br>')}</p>`;
    })
    .join('\n');
}

/** Sjabloon voor het onderwerp → platte tekst (blokken worden weggelaten). */
export function maakOnderwerp(tekst: string, velden: Velden): string {
  return secties(tekst, velden)
    .replace(/\{\{(\w+)\}\}/g, (_, naam: string) => (typeof velden[naam] === 'object' ? '' : String(velden[naam] ?? '')))
    .replace(/\s+/g, ' ')
    .trim();
}

/** Fouten in een sjabloon: onbekende velden en secties die niet gesloten worden. */
export function controleerSjabloon(tekst: string, def: SjabloonDefinitie): string[] {
  const fouten: string[] = [];
  const bekend = new Set(def.velden.map((v) => v.naam));
  for (const m of tekst.matchAll(/\{\{([#^/]?)(\w*)\}\}/g)) {
    if (!bekend.has(m[2])) fouten.push(`Onbekend veld {{${m[1]}${m[2]}}}.`);
  }
  const open = [...tekst.matchAll(/\{\{[#^](\w+)\}\}/g)].length;
  const dicht = [...tekst.matchAll(/\{\{\/(\w+)\}\}/g)].length;
  if (open !== dicht) fouten.push('Een {{#veld}} of {{^veld}} wordt niet gesloten met {{/veld}}.');
  if (/\{\{(?!\s*[#^/]?\w+\s*\}\})/.test(tekst)) fouten.push('Een veld is niet goed geschreven: gebruik {{naam}}.');
  return [...new Set(fouten)];
}

export const voorbeeldVelden = (def: SjabloonDefinitie): Velden => Object.fromEntries(def.velden.map((v) => [v.naam, v.voorbeeld]));

/** De aangepaste tekst van dit sjabloon, of null (dan geldt de standaardtekst). Werkt ook als de tabel nog niet bestaat. */
export async function aangepastSjabloon(env: Env, sleutel: string): Promise<{ onderwerp: string; tekst: string } | null> {
  try {
    return await env.DB.prepare(`select onderwerp, tekst from mailsjablonen where sleutel = ?`).bind(sleutel).first<{ onderwerp: string; tekst: string }>();
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Opmaak van elke mail: banner bovenaan, inhoud, banner onderaan, eigen voettekst en de vaste regel
// ---------------------------------------------------------------------------

/** Aanbevolen afmetingen (px). Mails zijn 600 px breed; dubbele resolutie blijft scherp op telefoons. */
export const BANNERS = {
  kop: { breedte: 1200, hoogte: 300, toon: '600 × 150', maxVerhouding: 0.5 },
  voet: { breedte: 1200, hoogte: 200, toon: '600 × 100', maxVerhouding: 0.34 },
} as const;

export interface Mailopmaak {
  kopBanner: string | null;
  voetBanner: string | null;
  voettekst: string | null;
  /** Bovenaan het logo van het evenement (Algemeen > Huisstijl) in plaats van de kopbanner. */
  logoUitHuisstijl: boolean;
  /** Naam van de afzender in de mails; null = de naam van de installatie (ORGANISATIE_NAAM). */
  afzenderNaam: string | null;
  /** Adres van de afzender, bv. "Offerlaan 1, 9000 Gent"; null = geen adres. */
  afzenderAdres: string | null;
  /** Link naar de privacyverklaring (https), onderaan elke mail; null = geen link. */
  privacyUrl: string | null;
}

/** De opmaak van deze installatie (module mailsjablonen), of leeg. Werkt ook als de tabel nog niet bestaat. */
export async function leesOpmaak(env: Env): Promise<Mailopmaak> {
  // Van nieuw naar oud: ontbreekt een kolom (migratie nog niet uitgevoerd), dan de volgende poging met een
  // standaardwaarde. Zo komt een mail nooit zonder banner of logo te staan, en stuurt een push zonder migratie
  // gewoon verder mails.
  const pogingen = [
    'logo_uit_huisstijl, afzender_naam, afzender_adres, privacy_url',
    'logo_uit_huisstijl, null as afzender_naam, null as afzender_adres, null as privacy_url',
    '1 as logo_uit_huisstijl, null as afzender_naam, null as afzender_adres, null as privacy_url',
  ];
  for (const kolommen of pogingen) {
    try {
      const r = await env.DB.prepare(`select kop_banner, voet_banner, voettekst, ${kolommen} from mailopmaak where id = 1`)
        .first<{ kop_banner: string | null; voet_banner: string | null; voettekst: string | null; logo_uit_huisstijl: number | null; afzender_naam: string | null; afzender_adres: string | null; privacy_url: string | null }>();
      return {
        kopBanner: r?.kop_banner ?? null,
        voetBanner: r?.voet_banner ?? null,
        voettekst: r?.voettekst ?? null,
        logoUitHuisstijl: (r?.logo_uit_huisstijl ?? 1) === 1,
        afzenderNaam: r?.afzender_naam?.trim() || null,
        afzenderAdres: r?.afzender_adres?.trim() || null,
        privacyUrl: isHttpsUrl(r?.privacy_url) ? r!.privacy_url!.trim() : null,
      };
    } catch {
      // volgende poging
    }
  }
  return { kopBanner: null, voetBanner: null, voettekst: null, logoUitHuisstijl: true, afzenderNaam: null, afzenderAdres: null, privacyUrl: null };
}

/** Enkel een volledig https-adres mag als link in een mail (geen javascript:, geen relatieve paden). */
export function isHttpsUrl(v: unknown): v is string {
  if (typeof v !== 'string' || !v.trim()) return false;
  try {
    return new URL(v.trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

export const VOETTEKST_VELDEN: SjabloonVeld[] = [
  { naam: 'organisatie', omschrijving: 'Naam van de afzender (hierboven, of anders de naam van de installatie)', voorbeeld: 'Freinetmiddenschool Gent' },
  { naam: 'adres', omschrijving: 'Adres van de afzender (hierboven; leeg als het niet ingevuld is)', voorbeeld: 'Offerlaan 1, 9000 Gent' },
  { naam: 'website', omschrijving: 'Adres van het platform', voorbeeld: 'inschrijven.example' },
];

/** Naam en adres van de afzender: wat bij Opmaak ingevuld is, anders de naam van de installatie. */
export const afzender = (opmaak: Mailopmaak, organisatie: string) => ({ naam: opmaak.afzenderNaam || organisatie, adres: opmaak.afzenderAdres });

/**
 * Verpakt de inhoud van een mail: banner bovenaan (of anders het logo van het evenement), inhoud, banner onderaan, eigen voettekst en altijd de regel
 * wie de mail stuurt, via welk platform en waarom. Tabellen en inline stijl: zo tonen ook Outlook en Gmail het goed.
 */
/** Logo van het formulier: bovenaan de mail als er geen eigen banner is (zie verstuur()). */
export interface MailLogo {
  /** Publiek pad, bv. /api/logo/<evenement>?v=… */
  pad: string;
  hoogte: number | null;
}

/** Hoogste logo in een mail (px); het formulier toont standaard 135. */
const MAX_LOGO_HOOGTE = 120;

export function verpakMail(inhoud: string, q: { opmaak: Mailopmaak; organisatie: string; basisUrl: string; reden: string | undefined; logo?: MailLogo | null }): string {
  const { naam: organisatie, adres } = afzender(q.opmaak, q.organisatie);
  const p = { ...q, organisatie };
  const website = p.basisUrl.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const beeld = (pad: string, alt: string, breedte: number) =>
    `<img src="${esc(p.basisUrl.replace(/\/$/, '') + pad)}" alt="${esc(alt)}" width="${breedte}" style="display:block;width:100%;max-width:${breedte}px;height:auto;border:0">`;
  // Geen lijn onder het logo: de mail begint met het beeld zelf (beslissing 26/10/2026).
  const logoRij = (l: MailLogo) => {
    const h = Math.min(l.hoogte ?? MAX_LOGO_HOOGTE, MAX_LOGO_HOOGTE);
    return `<tr><td align="center" style="padding:16px 24px"><img src="${esc(p.basisUrl.replace(/\/$/, '') + l.pad)}" alt="${esc(p.organisatie)}" height="${h}" style="display:block;height:${h}px;width:auto;max-width:100%;border:0"></td></tr>`;
  };
  // Met het vinkje "afbeelding uit Algemeen > Huisstijl" (standaard aan) gaat het logo van het evenement voor op
  // de gemeenschappelijke kopbanner. Heeft het evenement geen logo, dan komt de banner alsnog bovenaan.
  const bannerRij = p.opmaak.kopBanner ? `<tr><td>${beeld(p.opmaak.kopBanner, p.organisatie, 600)}</td></tr>` : '';
  const kop = p.opmaak.logoUitHuisstijl && p.logo ? logoRij(p.logo) : bannerRij || (p.logo ? logoRij(p.logo) : '');
  // Staat er een banner onderaan, dan loopt die door in de voettekst: wit in plaats van een grijze streep eronder.
  const voetLijn = p.opmaak.voetBanner ? '#ffffff' : '#cfd6df';
  const eigen = p.opmaak.voettekst ? maakHtml(p.opmaak.voettekst, { organisatie: p.organisatie, adres, website }) : '';
  const vast = `<p>Deze mail werd verstuurd door ${esc(p.organisatie)}${adres ? `, ${esc(adres)},` : ''} via het inschrijvingsplatform <a href="${esc(p.basisUrl)}">${esc(website)}</a>.
Je ontvangt ze omdat ${esc(p.reden ?? `je via dit platform contact had met ${p.organisatie}`)}.${
    p.opmaak.privacyUrl ? ` Lees hoe we met je gegevens omgaan in onze <a href="${esc(p.opmaak.privacyUrl)}">privacyverklaring</a>.` : ''}</p>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f9"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;background:#ffffff;border-collapse:collapse">
${kop}
<tr><td style="padding:20px 24px;font:15px/1.5 Arial,Helvetica,sans-serif;color:#1b1f24">
${inhoud}
</td></tr>
${p.opmaak.voetBanner ? `<tr><td>${beeld(p.opmaak.voetBanner, '', 600)}</td></tr>` : ''}
<tr><td style="padding:12px 24px 18px;border-top:1px solid ${voetLijn};font:12px/1.5 Arial,Helvetica,sans-serif;color:#545c66">
${eigen}
${vast}
</td></tr>
</table>
</td></tr></table>`;
}
