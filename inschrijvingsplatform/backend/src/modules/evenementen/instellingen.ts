import { ontsleutel } from '../../crypto/versleuteling';
import { domeinTekst, isToegelatenEmail } from '../../kern/installatie';
import { controleerToegang, heeftRecht, type Gebruiker } from '../../kern/toegang';
import type { Env } from '../../types';
import { ValidatieFout } from '../../validatie';
import { audit } from '../../kern/audit';
import { DbFout } from '../../kern/fouten';
import { TEKSTEN } from './teksten';

/**
 * Instellingen van een evenement: algemeen, doelgroepen, dagen, dagdelen, tijdsblokken en sessies (lesjes).
 *
 * Eén schema per soort beschrijft welke kolommen aanpasbaar zijn, hoe ze gevalideerd worden en
 * welk label het scherm toont. De frontend bouwt zijn formulieren uit hetzelfde schema, zodat een
 * nieuwe kolom maar op één plaats toegevoegd moet worden. Kolommen die hier niet staan (id's,
 * ouder-id's, created_*), kunnen via deze routes nooit gewijzigd worden.
 */

export type Soort = 'evenement' | 'doelgroep' | 'dag' | 'dagdeel' | 'tijdsblok' | 'sessie' | 'locatie' | 'sessiesoort';
type VeldType = 'tekst' | 'lang' | 'datum' | 'uur' | 'datumtijd' | 'getal' | 'jaNee' | 'keuze' | 'slug' | 'email' | 'lijst' | 'ref' | 'kleur' | 'logo' | 'icoon';

export interface Veld {
  naam: string;
  label: string;
  type: VeldType;
  verplicht?: boolean;
  opties?: { waarde: string; label: string }[];
  ref?: 'doelgroep' | 'soort' | 'locatie' | 'contact';
  min?: number;
  max?: number;
  hulp?: string;
  /** E-mailadres moet van het eigen domein zijn (er gaan persoonsgegevens naartoe). */
  intern?: boolean;
  /** Waarde voor een nieuw record. */
  standaard?: unknown;
}

interface Definitie {
  tabel: string;
  id: string;
  ouder?: { kolom: string; soort: Soort };
  /** Kolom die getoond wordt als naam van het record. */
  titel: string;
  gewijzigd?: boolean; // heeft modified_by/modified_at en created_by
  /**
   * Hoort bij de school en niet bij één evenement (lokalen). De toegang hangt dan niet aan de koppeling met een
   * evenement maar aan één recht, en er is geen bovenliggend onderdeel.
   */
  schoolbreed?: boolean;
  velden: Veld[];
}

/** Recht om de schoolbrede onderdelen (lokalen) te wijzigen. */
const SCHOOLBREED_RECHT = 'evenementen.locaties.beheren';

const opties = (...w: [string, string][]) => w.map(([waarde, label]) => ({ waarde, label }));
const STATUS_ACTIEF = opties(['actief', 'Actief'], ['geannuleerd', 'Geannuleerd']);
const volgorde: Veld = { naam: 'volgorde', label: 'Volgorde', type: 'getal', min: 0, verplicht: true, standaard: 1 };

export const SCHEMA: Record<Soort, Definitie> = {
  evenement: {
    tabel: 'evenementen',
    id: 'evenement_id',
    titel: 'titel',
    gewijzigd: true,
    velden: [
      { naam: 'titel', label: 'Titel', type: 'tekst', verplicht: true },
      { naam: 'slug', label: 'Adres (slug)', type: 'slug', verplicht: true, hulp: 'Deel van de link naar het formulier: kleine letters, cijfers en streepjes.' },
      { naam: 'status', label: 'Status', type: 'keuze', verplicht: true, standaard: 'concept',
        opties: opties(['concept', 'Concept (niet zichtbaar)'], ['gepubliceerd', 'Gepubliceerd'], ['gesloten', 'Gesloten'], ['gearchiveerd', 'Gearchiveerd']) },
      { naam: 'type_evenement', label: 'Soort evenement', type: 'tekst', verplicht: true, standaard: 'Infodag', hulp: 'Bv. Infodag, Opendeur, Studiedag' },
      { naam: 'organisator', label: 'Organisator', type: 'tekst' },
      { naam: 'omschrijving', label: 'Omschrijving', type: 'lang' },
      { naam: 'start_datum', label: 'Eerste dag', type: 'datum', verplicht: true },
      { naam: 'eind_datum', label: 'Laatste dag', type: 'datum', verplicht: true },
      { naam: 'inschrijving_vanaf', label: 'Inschrijven vanaf', type: 'datumtijd', hulp: 'Leeg = meteen' },
      { naam: 'inschrijving_tot', label: 'Inschrijven tot', type: 'datumtijd', hulp: 'Leeg = tot het evenement' },
      { naam: 'voorinschrijving', label: 'Voorinschrijving', type: 'jaNee', standaard: false },
      { naam: 'doelgroepen_na_elkaar', label: 'Doelgroepen na elkaar', type: 'jaNee', standaard: false,
        hulp: 'Het formulier loopt alle doelgroepen na elkaar af, als één inschrijving. Kan pas bij minstens twee doelgroepen.' },
      { naam: 'doelgroepen_dubbel', label: 'Zelfde moment bij meerdere doelgroepen', type: 'jaNee', standaard: false,
        hulp: 'Enkel bij doelgroepen na elkaar. Uit: een moment dat al bij een doelgroep gekozen is, staat bij de volgende grijs. Aan: de deelnemer mag het ook bij een tweede doelgroep kiezen en telt dan twee keer mee.' },
      { naam: 'moment_samen', label: 'Eén moment voor alle doelgroepen', type: 'jaNee', standaard: false,
        hulp: 'Enkel bij doelgroepen na elkaar. Het formulier vraagt het moment één keer, en dat geldt voor elke doelgroep. Daarna kiest elke doelgroep enkel nog in haar eigen programma (de tijdsblokken van die doelgroep). Telt in de capaciteit van het moment één keer per doelgroep.' },
      { naam: 'moment_automatisch', label: 'Eén moment per doelgroep vanzelf kiezen', type: 'jaNee', standaard: false,
        hulp: 'Heeft een doelgroep (via “Een eigen keuze” bij Doelgroepen) maar één moment om uit te kiezen, dan wordt dat moment vanzelf gekozen en vraagt het formulier er niet naar. Uit = de deelnemer bevestigt het moment altijd zelf.' },
      { naam: 'deelnemer_type', label: 'Deelnemers', type: 'keuze', verplicht: true, standaard: 'leerling',
        opties: opties(['leerling', 'Leerlingen (met ouder als contact)'], ['volwassene', 'Volwassenen']) },
      { naam: 'leerjaar_opties', label: 'Keuzes voor leerjaar', type: 'lijst', standaard: [], hulp: 'Gescheiden door komma’s, bv. 5de leerjaar, 6de leerjaar' },
      { naam: 'max_dagdelen', label: 'Max. aantal momenten per inschrijving', type: 'getal', min: 1, verplicht: true, standaard: 1 },
      { naam: 'contact_email', label: 'E-mailadres voor vragen', type: 'email',
        hulp: 'Vult {{contactEmail}} in de mails. Leeg = die regel valt weg uit de bevestiging. Staat ook op het formulier en op de persoonlijke pagina van de inschrijver.' },
      { naam: 'privacy_tekst', label: 'Privacytekst', type: 'lang' },
      ...TEKSTEN.map(([naam, label, standaard]): Veld => ({ naam, label, type: 'tekst', hulp: `Leeg = ${standaard}` })),
      { naam: 'bewaartermijn_dagen', label: 'Bewaartermijn (dagen na het evenement)', type: 'getal', min: 0, verplicht: true, standaard: 30 },
      { naam: 'logo', label: 'Logo', type: 'logo', hulp: 'PNG, JPG of WebP, max. 500 kB. Verschijnt bovenaan het formulier.' },
      { naam: 'logo_hoogte', label: 'Hoogte logo (pixels)', type: 'getal', min: 20, max: 400, hulp: 'Leeg = 135. De breedte past zich automatisch aan.' },
      { naam: 'icoon', label: 'Pictogram (favicon)', type: 'icoon', hulp: 'PNG, vierkant, minstens 32×32 pixels (bv. 512×512), max. 100 kB. Icoontje in het browsertabblad op dit formulier.' },
      { naam: 'kleur_primair', label: 'Hoofdkleur', type: 'kleur', hulp: 'Knoppen, titels en links. Leeg = standaard blauw.' },
      { naam: 'kleur_accent', label: 'Accentkleur', type: 'kleur', hulp: 'Markeringen en focus. Leeg = standaard.' },
      { naam: 'opmerkingen', label: 'Interne opmerkingen', type: 'lang' },
    ],
  },
  doelgroep: {
    tabel: 'doelgroepen',
    id: 'doelgroep_id',
    ouder: { kolom: 'evenement_id', soort: 'evenement' },
    titel: 'naam',
    velden: [
      { naam: 'naam', label: 'Naam', type: 'tekst', verplicht: true },
      { naam: 'beschrijving', label: 'Beschrijving', type: 'lang' },
      { naam: 'sessiekeuze', label: 'Kiest lesjes', type: 'jaNee', standaard: true, hulp: 'Uit = enkel een moment kiezen' },
      { naam: 'momenten_modus', label: 'Momenten', type: 'keuze', verplicht: true, standaard: 'alle',
        opties: opties(['alle', 'Alle momenten van het evenement'], ['eigen', 'Een eigen keuze'], ['volgt', 'Zelfde als een andere doelgroep']),
        hulp: 'Welke momenten en tijdsblokken deze doelgroep op het formulier ziet.' },
      { naam: 'volgt_doelgroep_id', label: 'Zelfde als', type: 'ref', ref: 'doelgroep',
        hulp: 'Enkel bij “Zelfde als een andere doelgroep”. Die doelgroep mag zelf geen andere volgen.' },
      { naam: 'personen_modus', label: 'Extra personen', type: 'keuze', verplicht: true, standaard: 'geen',
        opties: opties(['geen', 'Geen'], ['aantal', 'Een aantal opgeven (zonder namen)'], ['extra', 'Extra personen inschrijven (eigen gegevens en sessies)']),
        hulp: 'Aantal: de deelnemer geeft op met hoeveel extra personen die komt; zij nemen een plaats in. Extra personen: de deelnemer voegt personen toe die elk een eigen moment, sessie en bevestiging krijgen.' },
      { naam: 'personen_max', label: 'Maximum extra personen', type: 'getal', min: 1, max: 10, verplicht: true, standaard: 3 },
      { naam: 'personen_noemer', label: 'Naam van een extra persoon', type: 'tekst', hulp: 'Bv. kind of ouder, voor de knop "Nog een kind toevoegen". Leeg = persoon.' },
      { naam: 'personen_hulp', label: 'Hulptekst bij het aantal', type: 'lang', hulp: 'Leeg = de standaardtekst bij het aantalveld.' },
      volgorde,
    ],
  },
  dag: {
    tabel: 'evenement_dagen',
    id: 'dag_id',
    ouder: { kolom: 'evenement_id', soort: 'evenement' },
    titel: 'naam',
    velden: [
      { naam: 'naam', label: 'Naam', type: 'tekst', verplicht: true, hulp: 'Bv. Zaterdag 23 januari' },
      { naam: 'datum', label: 'Datum', type: 'datum', verplicht: true },
      { naam: 'start_uur', label: 'Van', type: 'uur', verplicht: true },
      { naam: 'eind_uur', label: 'Tot', type: 'uur', verplicht: true },
      { naam: 'sessiekeuze_tot', label: 'Lesjes kiezen tot', type: 'datumtijd', hulp: 'Daarna enkel nog een moment kiezen' },
      { naam: 'herinnering_op', label: 'Herinnering versturen op', type: 'datumtijd',
        hulp: 'Leeg = geen herinnering. Vanaf dit tijdstip vertrekken ze in reeksen van 25, elke 5 minuten (300 duren zo een uur), niet naar wie geannuleerd is of op "komt niet" staat.' },
      { naam: 'status', label: 'Status', type: 'keuze', verplicht: true, standaard: 'actief', opties: STATUS_ACTIEF },
      volgorde,
    ],
  },
  dagdeel: {
    tabel: 'dagdelen',
    id: 'dagdeel_id',
    ouder: { kolom: 'dag_id', soort: 'dag' },
    titel: 'naam',
    velden: [
      { naam: 'naam', label: 'Naam', type: 'tekst', verplicht: true, hulp: 'Bv. Voormiddag' },
      { naam: 'start_uur', label: 'Van', type: 'uur', verplicht: true },
      { naam: 'eind_uur', label: 'Tot', type: 'uur', verplicht: true },
      { naam: 'capaciteit', label: 'Max. deelnemers', type: 'getal', min: 0, hulp: 'Leeg = onbeperkt' },
      { naam: 'status', label: 'Status', type: 'keuze', verplicht: true, standaard: 'actief', opties: STATUS_ACTIEF },
      volgorde,
    ],
  },
  tijdsblok: {
    tabel: 'tijdsblokken',
    id: 'tijdsblok_id',
    ouder: { kolom: 'dagdeel_id', soort: 'dagdeel' },
    titel: 'naam',
    velden: [
      { naam: 'naam', label: 'Naam', type: 'tekst', verplicht: true, hulp: 'Bv. Keuzelesje 1, Rondleiding' },
      { naam: 'type', label: 'Type tijdsblok', type: 'keuze', verplicht: true, standaard: 'keuze',
        opties: opties(['keuze', 'Keuze (deelnemer kiest een lesje)'], ['programma', 'Programma (voor iedereen)']),
        hulp: 'Keuze: de deelnemer kiest één sessie uit dit tijdsblok. Programma: iedereen volgt hetzelfde (bv. een rondleiding), er valt niets te kiezen.' },
      { naam: 'verplicht', label: 'Keuze verplicht', type: 'jaNee', standaard: false, hulp: 'Aan = de deelnemer moet een sessie uit dit tijdsblok kiezen om te kunnen inschrijven. Enkel bij het type Keuze.' },
      { naam: 'zichtbaar', label: 'Zichtbaar', type: 'jaNee', standaard: true,
        hulp: 'Uit = dit tijdsblok en zijn lesjes staan niet op het inschrijfformulier. Hier blijven ze staan.' },
      { naam: 'omschrijving', label: 'Omschrijving', type: 'lang' },
      { naam: 'start_uur', label: 'Van', type: 'uur', verplicht: true },
      { naam: 'eind_uur', label: 'Tot', type: 'uur', verplicht: true },
      volgorde,
    ],
  },
  sessie: {
    tabel: 'sessies',
    id: 'sessie_id',
    ouder: { kolom: 'tijdsblok_id', soort: 'tijdsblok' },
    titel: 'titel',
    gewijzigd: true,
    velden: [
      { naam: 'titel', label: 'Titel', type: 'tekst', verplicht: true },
      { naam: 'code', label: 'Code', type: 'tekst', hulp: 'Zelfde code in een ander tijdsblok = zelfde lesje (niet twee keer te kiezen)' },
      { naam: 'soort_id', label: 'Soort sessie', type: 'ref', ref: 'soort',
        hulp: 'Een label voor wat voor sessie dit is (bv. Proeflesje, Workshop, Rondleiding). Enkel informatief: het staat bij de sessie op het formulier en in de rapporten en heeft geen invloed op wie wat ziet. Leeg = geen soort.' },
      { naam: 'doelgroep_id', label: 'Doelgroep', type: 'ref', ref: 'doelgroep', hulp: 'Beperkt deze ene sessie tot één doelgroep. Leeg = iedereen die het tijdsblok te zien krijgt. Welke doelgroep een moment of tijdsblok ziet, stel je in bij Doelgroepen; dit veld is dus enkel nodig als doelgroepen binnen hetzelfde tijdsblok een andere sessie moeten zien.' },
      { naam: 'locatie_id', label: 'Lokaal', type: 'ref', ref: 'locatie' },
      { naam: 'capaciteit', label: 'Max. deelnemers', type: 'getal', min: 0, hulp: 'Leeg = onbeperkt' },
      { naam: 'lesgever_contact_id', label: 'Leerkracht', type: 'ref', ref: 'contact',
        hulp: 'Uit de contacten van de eigen organisatie. Vult de naam en het adres hieronder automatisch in.' },
      { naam: 'lesgever', label: 'Leerkracht (vrije tekst)', type: 'tekst',
        hulp: 'Verschijnt op de rapporten. Wordt overschreven zodra je hierboven een contact kiest; typ hier enkel iemand die niet bij de contacten staat.' },
      { naam: 'lesgever_email', label: 'E-mail leerkracht', type: 'email', intern: true, hulp: 'Enkel een adres van de eigen organisatie (zelfde domein als de medewerkers). Krijgt de klaslijst via "Mailen".' },
      { naam: 'status', label: 'Status', type: 'keuze', verplicht: true, standaard: 'open',
        hulp: 'Open = te kiezen op het formulier. Andere standen halen de sessie van het formulier of sluiten ze voor nieuwe inschrijvingen.',
        opties: opties(['open', 'Open'], ['gesloten', 'Gesloten'], ['geannuleerd', 'Geannuleerd']) },
      { naam: 'zichtbaar', label: 'Zichtbaar', type: 'jaNee', standaard: true, hulp: 'Uit = deze sessie staat niet op het inschrijfformulier. Hier blijft ze staan.' },
      { naam: 'wachtlijst_toegelaten', label: 'Wachtlijst', type: 'jaNee', standaard: false, hulp: 'Aan = bij een volle sessie kan de deelnemer zich op een wachtlijst zetten.' },
      { naam: 'volzet_weergave', label: 'Als volzet', type: 'keuze', verplicht: true, standaard: 'tonen',
        hulp: 'Wat de deelnemer ziet als de sessie vol is: grijs met “Volzet”, of helemaal verborgen.',
        opties: opties(['tonen', 'Tonen als volzet'], ['verbergen', 'Verbergen']) },
      { naam: 'uniek_per_deelnemer', label: 'Maar één keer te kiezen', type: 'jaNee', standaard: true, hulp: 'Aan = dezelfde sessie (zelfde code) kan een deelnemer niet in twee tijdsblokken kiezen.' },
      { naam: 'beschrijving', label: 'Beschrijving', type: 'lang' },
      { naam: 'kleur', label: 'Kleur', type: 'kleur', hulp: 'Randje bij de keuze op het formulier. Ook als balkje of bolletje op het etiket (in te stellen bij Etiketten).' },
      volgorde,
      { naam: 'opmerkingen', label: 'Interne opmerkingen', type: 'lang' },
    ],
  },
  locatie: {
    tabel: 'locaties',
    id: 'locatie_id',
    titel: 'naam',
    schoolbreed: true,
    velden: [
      { naam: 'naam', label: 'Naam', type: 'tekst', verplicht: true, hulp: 'Waaronder je het lokaal kent, bv. Zaal Ami of Labo' },
      { naam: 'site', label: 'Site', type: 'tekst', hulp: 'Campus of vestiging, als de school er meer dan één heeft' },
      { naam: 'blok', label: 'Blok', type: 'tekst', hulp: 'Gebouw of vleugel, bv. A of Blok Noord' },
      { naam: 'verdieping', label: 'Verdieping', type: 'tekst', hulp: 'Bv. gelijkvloers, 1' },
      { naam: 'lokaal', label: 'Lokaalnummer', type: 'tekst', hulp: 'Bv. 2A3' },
      { naam: 'capaciteit', label: 'Aantal plaatsen', type: 'getal', min: 0, hulp: 'Leeg = onbekend' },
      { naam: 'faciliteiten', label: 'Faciliteiten', type: 'lijst', standaard: [],
        hulp: 'Gescheiden door komma’s. Gebruikelijk: projector, micro, geluid, touchscreen, HDMI, USB-C' },
      { naam: 'adres', label: 'Adres', type: 'tekst', hulp: 'Enkel nodig als dit lokaal op een ander adres staat dan de school' },
      { naam: 'opmerkingen', label: 'Interne opmerkingen', type: 'lang' },
    ],
  },
  // De keuzelijst "Soort sessie": een label (Proeflesje, Workshop …), voor alle evenementen samen.
  sessiesoort: {
    tabel: 'soorten_onderdelen',
    id: 'soort_id',
    titel: 'naam',
    schoolbreed: true,
    velden: [
      { naam: 'naam', label: 'Naam', type: 'tekst', verplicht: true, hulp: 'Bv. Proeflesje, Workshop, Rondleiding. Elke naam maar één keer.' },
      { naam: 'beschrijving', label: 'Beschrijving', type: 'lang', hulp: 'Voor jezelf: wanneer je deze soort gebruikt. Staat niet op het formulier.' },
    ],
  },
};

export const isSoort = (s: string): s is Soort => s in SCHEMA;

/** Evenement waartoe een record hoort (voor de rechtencontrole). Schoolbrede soorten staan er niet in. */
const EVENEMENT_VAN: Partial<Record<Soort, string>> = {
  evenement: `select evenement_id from evenementen where evenement_id = ?`,
  doelgroep: `select evenement_id from doelgroepen where doelgroep_id = ?`,
  dag: `select evenement_id from evenement_dagen where dag_id = ?`,
  dagdeel: `select d.evenement_id from dagdelen dd join evenement_dagen d on d.dag_id = dd.dag_id where dd.dagdeel_id = ?`,
  tijdsblok: `select d.evenement_id from tijdsblokken t join dagdelen dd on dd.dagdeel_id = t.dagdeel_id
              join evenement_dagen d on d.dag_id = dd.dag_id where t.tijdsblok_id = ?`,
  sessie: `select d.evenement_id from sessies s join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id
           join dagdelen dd on dd.dagdeel_id = t.dagdeel_id join evenement_dagen d on d.dag_id = dd.dag_id where s.sessie_id = ?`,
};

async function evenementVan(env: Env, soort: Soort, id: string): Promise<string> {
  const sql = EVENEMENT_VAN[soort];
  if (!sql) throw new DbFout('GEEN_TOEGANG'); // schoolbreed: hoort bij geen enkel evenement
  const r = await env.DB.prepare(sql).bind(id).first<{ evenement_id: string }>();
  if (!r) throw new DbFout('GEEN_TOEGANG'); // zelfde antwoord als zonder rechten
  return r.evenement_id;
}

/**
 * Mag deze gebruiker dit record wijzigen, en bij welk evenement hoort het? Schoolbrede onderdelen (lokalen)
 * horen bij geen evenement: daar beslist één recht, en er komt null terug zodat verwijzingen niet tegen een
 * evenement gecontroleerd worden.
 */
async function toegangVoor(env: Env, g: Gebruiker, def: Definitie, soort: Soort, id: string): Promise<string | null> {
  if (def.schoolbreed) {
    if (!heeftRecht(g, SCHOOLBREED_RECHT)) throw new DbFout('GEEN_TOEGANG');
    return null;
  }
  const evenementId = await evenementVan(env, soort, id);
  await controleerToegang(env, g, evenementId, true);
  return evenementId;
}

// ---------------------------------------------------------------------------
// Validatie
// ---------------------------------------------------------------------------
const leeg = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

function zetOm(env: Env, v: Veld, waarde: unknown): unknown {
  const fout = (m: string) => new ValidatieFout({ [v.naam]: m });
  if (v.type === 'jaNee') return waarde === true || waarde === 1 || waarde === '1' ? 1 : 0;
  if (v.type === 'lijst') {
    const lijst = Array.isArray(waarde) ? waarde : String(waarde ?? '').split(',');
    const schoon = lijst.map((x) => String(x).trim().slice(0, 100)).filter(Boolean);
    if (schoon.length > 50) throw fout('Te veel waarden.');
    return JSON.stringify(schoon);
  }
  if (leeg(waarde)) {
    if (v.verplicht) throw fout('Verplicht.');
    return null;
  }
  const s = String(waarde).trim();
  switch (v.type) {
    case 'tekst':
    case 'ref':
      if (s.length > 200) throw fout('Maximaal 200 tekens.');
      return s;
    case 'lang':
      if (s.length > 5000) throw fout('Maximaal 5000 tekens.');
      return s;
    case 'datum':
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw fout('Geef een geldige datum.');
      return s;
    case 'uur':
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) throw fout('Geef een uur als 09:30.');
      return s;
    case 'datumtijd': {
      const t = Date.parse(s);
      if (Number.isNaN(t)) throw fout('Geef een geldige datum en tijd.');
      return new Date(t).toISOString();
    }
    case 'getal': {
      const n = Number(s);
      if (!Number.isInteger(n) || n > 1_000_000) throw fout('Geef een geheel getal.');
      if (v.min !== undefined && n < v.min) throw fout(`Minstens ${v.min}.`);
      if (v.max !== undefined && n > v.max) throw fout(`Hoogstens ${v.max}.`);
      return n;
    }
    case 'keuze':
      if (!v.opties?.some((o) => o.waarde === s)) throw fout('Maak een geldige keuze.');
      return s;
    case 'slug':
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(s) || s.length > 80) throw fout('Enkel kleine letters, cijfers en enkele streepjes.');
      return s;
    case 'kleur':
      if (!/^#[0-9a-fA-F]{6}$/.test(s)) throw fout('Geef een kleur als #1d4f91.');
      return s.toLowerCase();
    case 'email':
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) || s.length > 254) throw fout('Geef een geldig e-mailadres.');
      if (v.intern && !isToegelatenEmail(env, s)) throw fout(`Enkel ${domeinTekst(env)}.`);
      return s.toLowerCase();
  }
  return s;
}

/** Een verwijzing (doelgroep, soort, lokaal, contact) moet bestaan, en een doelgroep moet bij hetzelfde evenement horen. */
async function controleerRef(env: Env, v: Veld, waarde: unknown, evenementId: string) {
  if (waarde === null || v.type !== 'ref') return;
  // Elke vraag krijgt precies de bindwaarden die ze gebruikt: meer meegeven dan er plaatshouders zijn, laat D1 falen.
  const vraag = {
    doelgroep: { sql: `select 1 from doelgroepen where doelgroep_id = ? and evenement_id = ?`, binds: [waarde, evenementId] },
    soort: { sql: `select 1 from soorten_onderdelen where soort_id = ?`, binds: [waarde] },
    locatie: { sql: `select 1 from locaties where locatie_id = ?`, binds: [waarde] },
    // Enkel een contact van de eigen organisatie: zo komt de naam van een ouder nooit op een klaslijst terecht.
    contact: {
      sql: `select 1 from contacten c where c.contact_id = ?
            and exists (select 1 from contact_groepen g where g.contact_id = c.contact_id and g.intern = 1)`,
      binds: [waarde],
    },
  }[v.ref!];
  const ok = await env.DB.prepare(vraag.sql).bind(...vraag.binds).first();
  if (!ok) throw new ValidatieFout({ [v.naam]: 'Maak een geldige keuze.' });
}

async function zetWaardenOm(env: Env, def: Definitie, invoer: Record<string, unknown>, nieuw: boolean, evenementId: string | null) {
  const uit: Record<string, unknown> = {};
  const fouten: Record<string, string> = {};
  for (const v of def.velden) {
    if (v.type === 'logo' || v.type === 'icoon') continue; // enkel via de uploadroute
    const aanwezig = Object.prototype.hasOwnProperty.call(invoer, v.naam);
    if (!aanwezig && !nieuw) continue; // gedeeltelijke wijziging
    const waarde = aanwezig ? invoer[v.naam] : v.standaard;
    try {
      uit[v.naam] = zetOm(env, v, waarde);
      if (evenementId) await controleerRef(env, v, uit[v.naam], evenementId);
    } catch (e) {
      if (e instanceof ValidatieFout) Object.assign(fouten, e.velden);
      else throw e;
    }
  }
  if (Object.keys(fouten).length) throw new ValidatieFout(fouten);
  return uit;
}

/** Vertaalt fouten van het schema (CHECK, UNIQUE, FOREIGN KEY) naar begrijpelijke meldingen. */
function vertaalSchemaFout(e: unknown): never {
  const m = e instanceof Error ? `${e.message} ${String((e as { cause?: unknown }).cause ?? '')}` : String(e);
  if (m.includes('UNIQUE') && m.includes('slug')) throw new ValidatieFout({ slug: 'Dit adres is al in gebruik door een ander evenement.' });
  if (m.includes('UNIQUE') && m.includes('soorten_onderdelen')) throw new ValidatieFout({ naam: 'Deze soort bestaat al.' });
  if (m.includes('FOREIGN KEY')) throw new DbFout('IN_GEBRUIK');
  if (m.includes('CHECK')) {
    throw new ValidatieFout({ algemeen: 'Controleer de uren en datums: het einde moet na het begin liggen, en inschrijven moet eindigen na de start.' });
  }
  throw e;
}

// ---------------------------------------------------------------------------
// Leerkracht uit de contacten
// ---------------------------------------------------------------------------
/** Hoogstens zoveel contacten in de keuzelijst: elke naam moet apart ontsleuteld worden. */
const CONTACTEN_MAX = 500;

const naamVan = async (env: Env, voornaam: string | null, naam: string | null) => {
  const delen = await Promise.all([voornaam, naam].map((x) => ontsleutel(env, x).catch(() => null)));
  return delen.filter(Boolean).join(' ');
};

/**
 * Keuzelijst met de lesgevers: contacten van de eigen organisatie (contact_groepen.intern), plus wie al aan een
 * lesje van dit evenement hangt — ook als die inmiddels uit de groep gehaald is, want anders zou die keuze
 * stilletjes uit de lijst vallen. De namen staan versleuteld, dus de labels worden hier opgebouwd en in het
 * Nederlands gesorteerd, niet in SQL.
 */
async function contactOpties(env: Env, evenementId: string) {
  const { results } = await env.DB.prepare(
    `select c.contact_id, c.voornaam_enc, c.naam_enc, c.functie, c.bedrijfsnaam from contacten c
     where exists (select 1 from contact_groepen g where g.contact_id = c.contact_id and g.intern = 1)
        or c.contact_id in (
          select s.lesgever_contact_id from sessies s
          join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id
          join dagdelen dd on dd.dagdeel_id = t.dagdeel_id
          join evenement_dagen d on d.dag_id = dd.dag_id
          where d.evenement_id = ? and s.lesgever_contact_id is not null)
     limit ${CONTACTEN_MAX}`,
  )
    .bind(evenementId)
    .all<{ contact_id: string; voornaam_enc: string | null; naam_enc: string | null; functie: string | null; bedrijfsnaam: string | null }>();

  const lijst = await Promise.all(
    results.map(async (r) => {
      const wie = (await naamVan(env, r.voornaam_enc, r.naam_enc)) || '(zonder naam)';
      const erbij = [r.functie, r.bedrijfsnaam].filter(Boolean).join(', ');
      return { waarde: r.contact_id, label: erbij ? `${wie} — ${erbij}` : wie };
    }),
  );
  const nl = new Intl.Collator('nl', { sensitivity: 'base' });
  return lijst.sort((a, b) => nl.compare(a.label, b.label));
}

/**
 * Koos iemand een contact als leerkracht, dan nemen we naam en adres over in de tekstkolommen `lesgever` en
 * `lesgever_email`: de rapporten, klaslijsten en de mail "Mailen" lezen die, en blijven zo ongewijzigd werken.
 * De keuze leegmaken laat die tekst staan — dan is ze weer de vrije terugval voor iemand buiten de contacten.
 */
async function vulLesgeverAan(env: Env, waarden: Record<string, unknown>) {
  const id = waarden.lesgever_contact_id;
  if (typeof id !== 'string' || !id) return;
  const r = await env.DB.prepare(`select voornaam_enc, naam_enc, email_enc from contacten where contact_id = ?`)
    .bind(id)
    .first<{ voornaam_enc: string | null; naam_enc: string | null; email_enc: string | null }>();
  if (!r) return;
  const wie = await naamVan(env, r.voornaam_enc, r.naam_enc);
  const email = await ontsleutel(env, r.email_enc).catch(() => null);
  if (wie) waarden.lesgever = wie;
  if (email && isToegelatenEmail(env, email)) waarden.lesgever_email = email.toLowerCase();
}

// ---------------------------------------------------------------------------
// Lezen
// ---------------------------------------------------------------------------
export async function instellingen(env: Env, g: Gebruiker, evenementId: string) {
  await controleerToegang(env, g, evenementId);
  const kanSchrijven = await controleerToegang(env, g, evenementId, true).then(
    () => true,
    () => false,
  );
  const db = env.DB;
  const [ev, doelgroepen, dagen, dagdelen, tijdsblokken, sessies, tellingDagdeel, tellingSessie, soorten, locaties, lokalen, ddGroep, tbGroep] = await db.batch<any>([
    db.prepare(`select * from evenementen where evenement_id = ?`).bind(evenementId),
    db.prepare(`select * from doelgroepen where evenement_id = ? order by volgorde, naam`).bind(evenementId),
    db.prepare(`select * from evenement_dagen where evenement_id = ? order by volgorde, datum`).bind(evenementId),
    db.prepare(`select dd.* from dagdelen dd join evenement_dagen d on d.dag_id = dd.dag_id where d.evenement_id = ? order by dd.volgorde, dd.start_uur`).bind(evenementId),
    db.prepare(
      `select t.* from tijdsblokken t join dagdelen dd on dd.dagdeel_id = t.dagdeel_id join evenement_dagen d on d.dag_id = dd.dag_id
       where d.evenement_id = ? order by t.volgorde, t.start_uur`,
    ).bind(evenementId),
    db.prepare(
      `select s.* from sessies s join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id join dagdelen dd on dd.dagdeel_id = t.dagdeel_id
       join evenement_dagen d on d.dag_id = dd.dag_id where d.evenement_id = ? order by s.volgorde, s.titel`,
    ).bind(evenementId),
    db.prepare(
      `select dagdeel_id as id, sum((status = 'bevestigd') * (1 + aantal_extra)) as bevestigd, sum((status = 'wachtlijst') * (1 + aantal_extra)) as wachtlijst
       from inschrijvingen where evenement_id = ? and sessie_id is null group by dagdeel_id`,
    ).bind(evenementId),
    db.prepare(
      `select sessie_id as id, sum((status = 'bevestigd') * (1 + aantal_extra)) as bevestigd, sum((status = 'wachtlijst') * (1 + aantal_extra)) as wachtlijst
       from inschrijvingen where evenement_id = ? and sessie_id is not null group by sessie_id`,
    ).bind(evenementId),
    db.prepare(
      `select so.*, (select count(*) from sessies s where s.soort_id = so.soort_id) as gebruik
       from soorten_onderdelen so order by so.naam`,
    ),
    db.prepare(
      `select locatie_id as waarde, naam || coalesce(' – ' || nullif(lokaal, naam), '') as label from locaties
       where school_id is null or school_id = (select school_id from evenementen where evenement_id = ?) or ? = 'platformbeheerder'
       order by naam`,
    ).bind(evenementId, g.rol),
    // Dezelfde lokalen, maar volledig: het tabblad Lokalen beheert ze (ze horen bij de school, niet bij dit evenement).
    db.prepare(
      `select * from locaties
       where school_id is null or school_id = (select school_id from evenementen where evenement_id = ?) or ? = 'platformbeheerder'
       order by site, blok, naam`,
    ).bind(evenementId, g.rol),
    // Welke momenten en tijdsblokken een doelgroep zelf gekozen heeft (modus 'eigen'), voor de subtabbladen.
    db.prepare(
      `select k.dagdeel_id, k.doelgroep_id from dagdeel_doelgroepen k
       join doelgroepen g on g.doelgroep_id = k.doelgroep_id where g.evenement_id = ?`,
    ).bind(evenementId),
    db.prepare(
      `select k.tijdsblok_id, k.doelgroep_id from tijdsblok_doelgroepen k
       join doelgroepen g on g.doelgroep_id = k.doelgroep_id where g.evenement_id = ?`,
    ).bind(evenementId),
  ]);
  if (!ev.results[0]) throw new DbFout('GEEN_TOEGANG');

  const telling = (rijen: any[]) => new Map(rijen.map((r) => [r.id, { bevestigd: r.bevestigd ?? 0, wachtlijst: r.wachtlijst ?? 0 }]));
  const perDagdeel = telling(tellingDagdeel.results);
  const perSessie = telling(tellingSessie.results);
  const leeg0 = { bevestigd: 0, wachtlijst: 0 };
  const evenement = { ...ev.results[0], leerjaar_opties: JSON.parse(ev.results[0].leerjaar_opties ?? '[]') };

  return {
    kanSchrijven,
    schema: Object.fromEntries(Object.entries(SCHEMA).map(([k, d]) => [k, d.velden])),
    opties: {
      soort: soorten.results.map((so: any) => ({ waarde: so.soort_id, label: so.naam })),
      locatie: locaties.results,
      doelgroep: doelgroepen.results.map((d: any) => ({ waarde: d.doelgroep_id, label: d.naam })),
      contact: await contactOpties(env, evenementId),
    },
    evenement,
    locaties: lokalen.results.map((l: any) => ({ ...l, faciliteiten: JSON.parse(l.faciliteiten ?? '[]') })),
    doelgroepen: doelgroepen.results,
    // Soorten sessie (schoolbreed), met in hoeveel sessies ze gebruikt worden.
    sessiesoorten: soorten.results,
    // Per doelgroep de eigen keuze; leeg = nog niets gekozen (en dan geldt alles, zie doelgroepmomenten.ts).
    doelgroepMomenten: Object.fromEntries(
      doelgroepen.results.map((d: any) => [
        d.doelgroep_id,
        {
          dagdelen: ddGroep.results.filter((k: any) => k.doelgroep_id === d.doelgroep_id).map((k: any) => k.dagdeel_id),
          tijdsblokken: tbGroep.results.filter((k: any) => k.doelgroep_id === d.doelgroep_id).map((k: any) => k.tijdsblok_id),
        },
      ]),
    ),
    dagen: dagen.results.map((d: any) => ({
      ...d,
      dagdelen: dagdelen.results
        .filter((dd: any) => dd.dag_id === d.dag_id)
        .map((dd: any) => ({
          ...dd,
          ingeschreven: perDagdeel.get(dd.dagdeel_id) ?? leeg0,
          tijdsblokken: tijdsblokken.results
            .filter((t: any) => t.dagdeel_id === dd.dagdeel_id)
            .map((t: any) => ({
              ...t,
              sessies: sessies.results
                .filter((s: any) => s.tijdsblok_id === t.tijdsblok_id)
                .map((s: any) => ({ ...s, ingeschreven: perSessie.get(s.sessie_id) ?? leeg0 })),
            })),
        })),
    })),
  };
}

// ---------------------------------------------------------------------------
// Schrijven
// ---------------------------------------------------------------------------
export async function wijzig(env: Env, g: Gebruiker, soort: Soort, id: string, invoer: Record<string, unknown>, ip: string | null) {
  const def = SCHEMA[soort];
  const evenementId = await toegangVoor(env, g, def, soort, id);
  const waarden = await zetWaardenOm(env, def, invoer ?? {}, false, evenementId);
  await vulLesgeverAan(env, waarden);
  await controleerVolgt(env, id, waarden);
  await controleerNaElkaar(env, soort, id, waarden);
  const kolommen = Object.keys(waarden);
  if (!kolommen.length) return { ok: true };
  const extra = def.gewijzigd ? `, modified_by = ?, modified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')` : '';
  const bind = [...kolommen.map((k) => waarden[k]), ...(def.gewijzigd ? [g.gebruikerId] : []), id];
  try {
    await env.DB.batch([
      env.DB.prepare(`update ${def.tabel} set ${kolommen.map((k) => `${k} = ?`).join(', ')}${extra} where ${def.id} = ?`).bind(...bind),
      audit(env, g, def.tabel, id, 'WIJZIGEN', waarden, ip),
    ]);
  } catch (e) {
    vertaalSchemaFout(e);
  }
  return { ok: true };
}

/**
 * Een nieuw onderdeel aanmaken. Zonder meegegeven volgorde komt het onderaan bij zijn broers (hoogste volgorde + 1),
 * zodat een nieuwe sessie of een nieuw tijdsblok niet bovenaan tussen de bestaande springt.
 *
 * `voorDoelgroep` (enkel bij een tijdsblok): het tijdsblok is gemaakt vanuit het programma van die doelgroep. Het hoort
 * dan bij die doelgroep, en niet bij de doelgroepen van het vorige tijdsblok.
 */
export async function maak(env: Env, g: Gebruiker, soort: Soort, ouderId: string | null, invoer: Record<string, unknown>, ip: string | null, voorDoelgroep: string | null = null) {
  const def = SCHEMA[soort];
  let evenementId: string | null = null;
  if (def.schoolbreed) {
    // Een lokaal hangt aan de school: het meegestuurde ouderId (het evenement waaruit je werkt) doet niets.
    if (!heeftRecht(g, SCHOOLBREED_RECHT)) throw new DbFout('GEEN_TOEGANG');
  } else if (def.ouder) {
    if (!ouderId) throw new ValidatieFout({ algemeen: 'Ontbrekend bovenliggend onderdeel.' });
    evenementId = await evenementVan(env, def.ouder.soort, ouderId);
    await controleerToegang(env, g, evenementId, true);
  } else if (!heeftRecht(g, 'evenementen.aanmaken')) {
    throw new DbFout('GEEN_TOEGANG');
  }
  const waarden = await zetWaardenOm(env, def, invoer ?? {}, true, evenementId);
  await vulLesgeverAan(env, waarden);
  await controleerVolgt(env, null, waarden);
  const id = crypto.randomUUID();
  const kol: Record<string, unknown> = { [def.id]: id, ...waarden };
  if (def.ouder) kol[def.ouder.kolom] = ouderId;
  if (def.gewijzigd) kol.created_by = g.gebruikerId;
  if (def.ouder && def.velden.some((v) => v.naam === 'volgorde') && !Object.prototype.hasOwnProperty.call(invoer ?? {}, 'volgorde')) {
    const r = await env.DB.prepare(`select coalesce(max(volgorde), 0) + 1 as n from ${def.tabel} where ${def.ouder.kolom} = ?`)
      .bind(ouderId).first<{ n: number }>();
    kol.volgorde = r?.n ?? 1;
  }
  if (voorDoelgroep && soort === 'tijdsblok') {
    const r = await env.DB.prepare(`select 1 from doelgroepen where doelgroep_id = ? and evenement_id = ?`).bind(voorDoelgroep, evenementId).first();
    if (!r) throw new ValidatieFout({ algemeen: 'Die doelgroep hoort niet bij dit evenement.' });
  }
  const namen = Object.keys(kol);
  try {
    await env.DB.batch([
      env.DB.prepare(`insert into ${def.tabel} (${namen.join(', ')}) values (${namen.map(() => '?').join(', ')})`).bind(...namen.map((k) => kol[k])),
      // Vanuit het programma van een doelgroep: enkel die doelgroep krijgt het tijdsblok. Heeft ze nog geen eigen
      // keuze van tijdsblokken, dan ziet ze al alle tijdsblokken en hoeft er niets bij.
      ...(soort === 'tijdsblok' && voorDoelgroep
        ? [env.DB.prepare(
            `insert or ignore into tijdsblok_doelgroepen (tijdsblok_id, doelgroep_id)
             select ?1, ?2 where exists (select 1 from tijdsblok_doelgroepen where doelgroep_id = ?2)`,
          ).bind(id, voorDoelgroep)]
        : []),
      // Anders krijgt een nieuw tijdsblok de doelgroepen van het laatste tijdsblok in hetzelfde moment (zelfde volgorde als
      // het scherm). Enkel doelgroepen met een eigen keuze van tijdsblokken staan in die tabel; voor de rest geldt
      // "alle tijdsblokken", en daar hoort het nieuwe dus al vanzelf bij.
      ...(soort === 'tijdsblok' && !voorDoelgroep
        ? [env.DB.prepare(
            `insert or ignore into tijdsblok_doelgroepen (tijdsblok_id, doelgroep_id)
             select ?1, doelgroep_id from tijdsblok_doelgroepen where tijdsblok_id = (
               select tijdsblok_id from tijdsblokken where dagdeel_id = ?2 and tijdsblok_id <> ?1
               order by volgorde desc, start_uur desc limit 1)`,
          ).bind(id, ouderId)]
        : []),
      audit(env, g, def.tabel, id, 'AANMAKEN', waarden, ip),
    ]);
  } catch (e) {
    vertaalSchemaFout(e);
  }
  return { id };
}

export async function verwijder(env: Env, g: Gebruiker, soort: Soort, id: string, ip: string | null) {
  if (soort === 'evenement') throw new DbFout('GEEN_TOEGANG'); // te ingrijpend: zet de status op gearchiveerd
  const def = SCHEMA[soort];
  await toegangVoor(env, g, def, soort, id);
  if (soort === 'sessiesoort') {
    // Niet stilletjes bij andere evenementen weghalen: eerst bij die sessies een andere soort kiezen.
    const r = await env.DB.prepare(`select count(*) as n from sessies where soort_id = ?`).bind(id).first<{ n: number }>();
    if (r?.n) throw new ValidatieFout({ algemeen: `Deze soort staat nog bij ${r.n} sessie(s), ook in andere evenementen. Kies daar eerst een andere soort of laat ze leeg.` });
  }
  try {
    await env.DB.batch([
      env.DB.prepare(`delete from ${def.tabel} where ${def.id} = ?`).bind(id),
      audit(env, g, def.tabel, id, 'VERWIJDEREN', undefined, ip),
    ]);
  } catch (e) {
    vertaalSchemaFout(e);
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Logo (R2). Enkel PNG, JPEG en WebP: geen SVG (kan scripts bevatten).
// ---------------------------------------------------------------------------
const LOGO_MAX = 500 * 1024;
const LOGO_TYPES: Record<string, number[]> = {
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
  'image/webp': [0x52, 0x49, 0x46, 0x46], // 'RIFF' … 'WEBP'
};

export async function bewaarLogo(env: Env, g: Gebruiker, evenementId: string, request: Request, ip: string | null) {
  await controleerToegang(env, g, evenementId, true);
  const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  const fout = (m: string) => new ValidatieFout({ logo: m });
  const handtekening = LOGO_TYPES[type];
  if (!handtekening) throw fout('Kies een PNG-, JPG- of WebP-bestand.');
  if (Number(request.headers.get('Content-Length') ?? 0) > LOGO_MAX) throw fout('Het bestand is groter dan 500 kB.');
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.length > LOGO_MAX) throw fout('Het bestand is groter dan 500 kB.');
  const webpOk = type !== 'image/webp' || String.fromCharCode(...data.slice(8, 12)) === 'WEBP';
  if (data.length < 12 || !handtekening.every((b, i) => data[i] === b) || !webpOk) throw fout('Dit bestand is geen geldige afbeelding.');

  await env.STORAGE.put(`logos/${evenementId}`, data, { httpMetadata: { contentType: type } });
  const logo = `/api/logo/${evenementId}?v=${Date.now()}`; // ?v= zodat browsers het nieuwe logo meteen tonen
  await env.DB.batch([
    env.DB.prepare(`update evenementen set logo = ?, modified_by = ?, modified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where evenement_id = ?`).bind(logo, g.gebruikerId, evenementId),
    audit(env, g, 'evenementen', evenementId, 'LOGO', { bytes: data.length, type }, ip),
  ]);
  return { logo };
}

export async function verwijderLogo(env: Env, g: Gebruiker, evenementId: string, ip: string | null) {
  await controleerToegang(env, g, evenementId, true);
  await env.STORAGE.delete(`logos/${evenementId}`);
  await env.DB.batch([
    env.DB.prepare(`update evenementen set logo = null where evenement_id = ?`).bind(evenementId),
    audit(env, g, 'evenementen', evenementId, 'LOGO_VERWIJDERD', undefined, ip),
  ]);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Pictogram / favicon (R2). Enkel PNG: klein bestand, vierkant, geen SVG (kan scripts bevatten).
// ---------------------------------------------------------------------------
const ICOON_MAX = 100 * 1024;
const ICOON_TYPES: Record<string, number[]> = {
  'image/png': [0x89, 0x50, 0x4e, 0x47],
};

export async function bewaarIcoon(env: Env, g: Gebruiker, evenementId: string, request: Request, ip: string | null) {
  await controleerToegang(env, g, evenementId, true);
  const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
  const fout = (m: string) => new ValidatieFout({ icoon: m });
  const handtekening = ICOON_TYPES[type];
  if (!handtekening) throw fout('Kies een PNG-bestand.');
  if (Number(request.headers.get('Content-Length') ?? 0) > ICOON_MAX) throw fout('Het bestand is groter dan 100 kB.');
  const data = new Uint8Array(await request.arrayBuffer());
  if (data.length > ICOON_MAX) throw fout('Het bestand is groter dan 100 kB.');
  if (data.length < 12 || !handtekening.every((b, i) => data[i] === b)) throw fout('Dit bestand is geen geldige PNG-afbeelding.');

  await env.STORAGE.put(`icoons/${evenementId}`, data, { httpMetadata: { contentType: type } });
  const icoon = `/api/icoon/${evenementId}?v=${Date.now()}`; // ?v= zodat browsers het nieuwe icoon meteen tonen
  await env.DB.batch([
    env.DB.prepare(`update evenementen set icoon = ?, modified_by = ?, modified_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') where evenement_id = ?`).bind(icoon, g.gebruikerId, evenementId),
    audit(env, g, 'evenementen', evenementId, 'ICOON', { bytes: data.length, type }, ip),
  ]);
  return { icoon };
}

export async function verwijderIcoon(env: Env, g: Gebruiker, evenementId: string, ip: string | null) {
  await controleerToegang(env, g, evenementId, true);
  await env.STORAGE.delete(`icoons/${evenementId}`);
  await env.DB.batch([
    env.DB.prepare(`update evenementen set icoon = null where evenement_id = ?`).bind(evenementId),
    audit(env, g, 'evenementen', evenementId, 'ICOON_VERWIJDERD', undefined, ip),
  ]);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Momenten per doelgroep
// ---------------------------------------------------------------------------
/**
 * "Zelfde als een andere doelgroep" mag maar één stap diep en nooit naar zichzelf. Zonder die regel zou A naar
 * B en B naar A kunnen wijzen, en dan is er geen antwoord op de vraag welke momenten gelden.
 */
/** Doelgroepen na elkaar bevragen heeft minstens twee doelgroepen nodig: met één is er niets om na elkaar te doen. */
async function controleerNaElkaar(env: Env, soort: Soort, id: string, waarden: Record<string, unknown>) {
  if (soort !== 'evenement' || waarden.doelgroepen_na_elkaar !== 1) return;
  const r = await env.DB.prepare(`select count(*) as n from doelgroepen where evenement_id = ?`).bind(id).first<{ n: number }>();
  if ((r?.n ?? 0) < 2) throw new ValidatieFout({ doelgroepen_na_elkaar: 'Maak eerst minstens twee doelgroepen aan.' });
}

async function controleerVolgt(env: Env, eigenId: string | null, waarden: Record<string, unknown>) {
  const doel = waarden.volgt_doelgroep_id;
  if (typeof doel !== 'string' || !doel) return;
  if (eigenId && doel === eigenId) throw new ValidatieFout({ volgt_doelgroep_id: 'Een doelgroep kan niet naar zichzelf verwijzen.' });
  const r = await env.DB.prepare(`select momenten_modus from doelgroepen where doelgroep_id = ?`).bind(doel).first<{ momenten_modus: string }>();
  if (r?.momenten_modus === 'volgt') {
    throw new ValidatieFout({ volgt_doelgroep_id: 'Die doelgroep volgt zelf een andere. Kies een doelgroep met een eigen keuze.' });
  }
}

/** De momenten en tijdsblokken van één doelgroep ineens zetten (modus 'eigen'). Alles wat er niet bij staat, valt weg. */
export async function zetDoelgroepMomenten(env: Env, g: Gebruiker, doelgroepId: string, dagdelen: string[], tijdsblokken: string[], ip: string | null) {
  const evenementId = await evenementVan(env, 'doelgroep', doelgroepId);
  await controleerToegang(env, g, evenementId, true);
  const db = env.DB;
  // De inserts filteren zelf op dit evenement: een id van een ander evenement komt er niet in.
  await db.batch([
    db.prepare(`delete from dagdeel_doelgroepen where doelgroep_id = ?`).bind(doelgroepId),
    db.prepare(`delete from tijdsblok_doelgroepen where doelgroep_id = ?`).bind(doelgroepId),
    db.prepare(
      `insert or ignore into dagdeel_doelgroepen (dagdeel_id, doelgroep_id)
       select dd.dagdeel_id, ?1 from dagdelen dd join evenement_dagen d on d.dag_id = dd.dag_id
       where d.evenement_id = ?2 and dd.dagdeel_id in (select value from json_each(?3))`,
    ).bind(doelgroepId, evenementId, JSON.stringify(dagdelen)),
    db.prepare(
      `insert or ignore into tijdsblok_doelgroepen (tijdsblok_id, doelgroep_id)
       select t.tijdsblok_id, ?1 from tijdsblokken t join dagdelen dd on dd.dagdeel_id = t.dagdeel_id
       join evenement_dagen d on d.dag_id = dd.dag_id
       where d.evenement_id = ?2 and t.tijdsblok_id in (select value from json_each(?3))`,
    ).bind(doelgroepId, evenementId, JSON.stringify(tijdsblokken)),
    audit(env, g, 'doelgroepen', doelgroepId, 'MOMENTEN', { dagdelen: dagdelen.length, tijdsblokken: tijdsblokken.length }, ip),
  ]);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Een lokaal aan alle lesjes met dezelfde code
// ---------------------------------------------------------------------------
/**
 * `sessies.code` betekent "zelfde lesje in een ander tijdsblok", dus dit raakt doorgaans elk tijdsblok en elke
 * dag van het evenement: op Infodagen 2027 makkelijk acht lesjes. Het scherm toont vooraf welke lesjes het zijn;
 * hier wordt enkel binnen één evenement gewijzigd, en het antwoord zegt hoeveel er echt veranderd zijn.
 */
export async function zetLokaalOpCode(env: Env, g: Gebruiker, evenementId: string, code: string, locatieId: string | null, ip: string | null) {
  await controleerToegang(env, g, evenementId, true);
  const schoon = String(code ?? '').trim();
  if (!schoon) throw new ValidatieFout({ code: 'Kies een sessiecode.' });
  if (locatieId !== null) {
    const bestaat = await env.DB.prepare(`select 1 from locaties where locatie_id = ?`).bind(locatieId).first();
    if (!bestaat) throw new ValidatieFout({ locatie_id: 'Maak een geldige keuze.' });
  }
  const r = await env.DB.prepare(
    `update sessies set locatie_id = ?1 where sessie_id in (
       select s.sessie_id from sessies s
       join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id
       join dagdelen dd on dd.dagdeel_id = t.dagdeel_id
       join evenement_dagen d on d.dag_id = dd.dag_id
       where d.evenement_id = ?2 and lower(trim(s.code)) = lower(?3))`,
  )
    .bind(locatieId, evenementId, schoon)
    .run();
  const aantal = r.meta.changes ?? 0;
  await audit(env, g, 'sessies', '*', 'LOKAAL_OP_CODE', { evenementId, code: schoon, locatieId, aantal }, ip).run();
  return { aantal };
}

// ---------------------------------------------------------------------------
// Kopiëren naar andere momenten
// ---------------------------------------------------------------------------
/** Kolommen van een lesje die mee gekopieerd worden (alles uit het schema, zonder id's en tellingen). */
const SESSIE_KOLOMMEN = SCHEMA.sessie.velden.map((v) => v.naam);

/** Alle records moeten bij één evenement horen, waarop de gebruiker schrijfrechten heeft. */
async function zelfdeEvenement(env: Env, g: Gebruiker, delen: [Soort, string[]][]): Promise<string> {
  const ids = await Promise.all(delen.flatMap(([soort, lijst]) => lijst.map((id) => evenementVan(env, soort, id))));
  const evenementId = ids[0];
  if (!evenementId || ids.some((e) => e !== evenementId)) throw new DbFout('GEEN_TOEGANG');
  await controleerToegang(env, g, evenementId, true);
  return evenementId;
}

/**
 * Kopieert lesjes naar andere tijdsblokken (bv. Keuzelesje 1 → Keuzelesje 2, of naar de tweede dag).
 * Een lesje met dezelfde code of titel in het doelblok wordt overgeslagen, zodat opnieuw kopiëren geen dubbels geeft.
 */
export async function kopieerSessies(env: Env, g: Gebruiker, sessieIds: string[], naarTijdsblokIds: string[], ip: string | null) {
  await zelfdeEvenement(env, g, [['sessie', sessieIds], ['tijdsblok', naarTijdsblokIds]]);
  const db = env.DB;
  const lijst = (n: number) => Array(n).fill('?').join(', ');
  const [bron, doel] = await db.batch<any>([
    db.prepare(`select sessie_id, tijdsblok_id, code, titel from sessies where sessie_id in (${lijst(sessieIds.length)})`).bind(...sessieIds),
    db.prepare(
      `select t.tijdsblok_id, t.naam, s.code, s.titel from tijdsblokken t left join sessies s on s.tijdsblok_id = t.tijdsblok_id
       where t.tijdsblok_id in (${lijst(naarTijdsblokIds.length)})`,
    ).bind(...naarTijdsblokIds),
  ]);
  const gelijk = (a: string | null, b: string | null) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();
  const stmts: D1PreparedStatement[] = [];
  const overgeslagen: { titel: string; tijdsblok: string }[] = [];
  for (const t of naarTijdsblokIds) {
    const bestaand = doel.results.filter((r: any) => r.tijdsblok_id === t);
    for (const s of bron.results as any[]) {
      if (s.tijdsblok_id === t) continue;
      if (bestaand.some((b: any) => gelijk(b.code, s.code) || gelijk(b.titel, s.titel))) {
        overgeslagen.push({ titel: s.titel, tijdsblok: bestaand[0]?.naam ?? '' });
        continue;
      }
      const id = crypto.randomUUID();
      stmts.push(
        db.prepare(
          `insert into sessies (sessie_id, tijdsblok_id, created_by, ${SESSIE_KOLOMMEN.join(', ')})
           select ?, ?, ?, ${SESSIE_KOLOMMEN.join(', ')} from sessies where sessie_id = ?`,
        ).bind(id, t, g.gebruikerId, s.sessie_id),
        audit(env, g, 'sessies', id, 'KOPIEREN', { van: s.sessie_id, naar: t }, ip),
      );
    }
  }
  if (stmts.length) await db.batch(stmts);
  return { gekopieerd: stmts.length / 2, overgeslagen };
}

/** Kopieert een moment (dagdeel) met al zijn tijdsblokken en lesjes naar andere dagen. */
export async function kopieerDagdeel(env: Env, g: Gebruiker, dagdeelId: string, naarDagIds: string[], ip: string | null) {
  await zelfdeEvenement(env, g, [['dagdeel', [dagdeelId]], ['dag', naarDagIds]]);
  const db = env.DB;
  const [blokken, sessies] = await db.batch<any>([
    db.prepare(`select tijdsblok_id from tijdsblokken where dagdeel_id = ?`).bind(dagdeelId),
    db.prepare(`select s.sessie_id, s.tijdsblok_id from sessies s join tijdsblokken t on t.tijdsblok_id = s.tijdsblok_id where t.dagdeel_id = ?`).bind(dagdeelId),
  ]);
  const stmts: D1PreparedStatement[] = [];
  for (const dag of naarDagIds) {
    const nieuwDagdeel = crypto.randomUUID();
    stmts.push(
      db.prepare(
        `insert into dagdelen (dagdeel_id, dag_id, naam, start_uur, eind_uur, capaciteit, volgorde, status)
         select ?, ?, naam, start_uur, eind_uur, capaciteit, volgorde, status from dagdelen where dagdeel_id = ?`,
      ).bind(nieuwDagdeel, dag, dagdeelId),
      audit(env, g, 'dagdelen', nieuwDagdeel, 'KOPIEREN', { van: dagdeelId, naar: dag }, ip),
    );
    for (const t of blokken.results as { tijdsblok_id: string }[]) {
      const nieuwBlok = crypto.randomUUID();
      stmts.push(
        db.prepare(
          `insert into tijdsblokken (tijdsblok_id, dagdeel_id, naam, omschrijving, start_uur, eind_uur, volgorde, type, verplicht)
           select ?, ?, naam, omschrijving, start_uur, eind_uur, volgorde, type, verplicht from tijdsblokken where tijdsblok_id = ?`,
        ).bind(nieuwBlok, nieuwDagdeel, t.tijdsblok_id),
      );
      for (const s of (sessies.results as { sessie_id: string; tijdsblok_id: string }[]).filter((x) => x.tijdsblok_id === t.tijdsblok_id)) {
        stmts.push(
          db.prepare(
            `insert into sessies (sessie_id, tijdsblok_id, created_by, ${SESSIE_KOLOMMEN.join(', ')})
             select ?, ?, ?, ${SESSIE_KOLOMMEN.join(', ')} from sessies where sessie_id = ?`,
          ).bind(crypto.randomUUID(), nieuwBlok, g.gebruikerId, s.sessie_id),
        );
      }
    }
  }
  await db.batch(stmts);
  return { gekopieerd: naarDagIds.length };
}
