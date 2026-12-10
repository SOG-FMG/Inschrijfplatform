import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { instellingenApi } from '../services/beheerApi';
import { ApiFout } from '../types';
import { etiketUrl } from './Etiketten';
import { Formulier, type Groep } from './instellingen/Formulier';
import { KopieerDagdeel } from './instellingen/Kopieren';
import { LokaalOpCode } from './instellingen/LokaalOpCode';
import { Pillen, useProgrammas } from './instellingen/BlokDoelgroepen';
import { DoelgroepenNaElkaar } from './instellingen/DoelgroepenNaElkaar';
import { Sessies, type SessiePlek } from './instellingen/Sessies';
import { Tijdsblokken } from './instellingen/Tijdsblokken';
import { Tabel, type Kolom } from './instellingen/Tabel';
import { type Gemeen, type Opties, type Rij, type Schema, useWijzigingen } from './instellingen/velden';
import { rapportUrl } from './Rapporten';
import { download } from './excel';
import { csvBlob, lijstCsv, overzichtCsv, overzichtXlsx, programmaUit } from './programmaExport';
import { datum, Link, Melding, STATUSNAAM, Venster } from './ui';

/**
 * Instellingen van één evenement (/dashboard/evenementen/<id>), in tabbladen.
 *
 * De tabbladen volgen de volgorde waarin je een evenement opbouwt: Doelgroepen → Dagen → Momenten (voor alle
 * doelgroepen) → Tijdsblokken (per doelgroep) → Sessies (dag → moment → doelgroep). Sessies gaat als eerste open:
 * dat is het werk dat terugkomt (namen, lokalen, leerkrachten, maxima). De formulieren en tabellen worden opgebouwd
 * uit het schema dat de API meestuurt (backend/src/modules/evenementen/instellingen.ts).
 *
 * De oude pagina met alles onder elkaar blijft bestaan op .../instelOud (InstellingenOud.tsx).
 */

const TABS = [
  { id: 'algemeen', label: 'Algemeen' },
  { id: 'doelgroepen', label: 'Doelgroepen' },
  { id: 'dagen', label: 'Dagen' },
  { id: 'momenten', label: 'Momenten' },
  { id: 'tijdsblokken', label: 'Tijdsblokken' },
  { id: 'sessies', label: 'Sessies' },
  { id: 'lokalen', label: 'Lokalen' },
  { id: 'soorten', label: 'Soorten sessie' },
] as const;
type Tab = (typeof TABS)[number]['id'];

/** Het evenement heeft veel velden; wat je zelden aanraakt begint ingeklapt. */
const EVENEMENT_GROEPEN: Groep[] = [
  { titel: 'Het evenement', velden: ['titel', 'slug', 'status', 'type_evenement', 'organisator', 'start_datum', 'eind_datum', 'omschrijving'] },
  { titel: 'Inschrijven', velden: ['inschrijving_vanaf', 'inschrijving_tot', 'deelnemer_type', 'max_dagdelen', 'leerjaar_opties', 'voorinschrijving'] },
  { titel: 'Teksten op het formulier', velden: ['tekst_gegevens_titel', 'tekst_doelgroep_vraag', 'tekst_moment_titel', 'tekst_moment_vraag', 'tekst_keuzes_titel', 'tekst_keuzes_info', 'tekst_geen_keuze', 'tekst_bevestiging', 'tekst_privacy_akkoord'], dicht: true },
  { titel: 'Contact, privacy en bewaren', velden: ['contact_email', 'privacy_tekst', 'bewaartermijn_dagen'], dicht: true },
  { titel: 'Huisstijl op het formulier', velden: ['logo', 'logo_hoogte', 'icoon', 'kleur_primair', 'kleur_accent'], dicht: true },
  { titel: 'Interne opmerkingen', velden: ['opmerkingen'], dicht: true },
];

/** Hoe het formulier de doelgroepen vraagt: staat bovenaan het tabblad Doelgroepen (DoelgroepenNaElkaar). */
const DOELGROEP_WIJZE = ['doelgroepen_na_elkaar', 'doelgroepen_dubbel', 'moment_samen', 'moment_automatisch'];
/** Het programma van een doelgroep stel je in op het tabblad Tijdsblokken. */
const DOELGROEP_PROGRAMMA = ['momenten_modus', 'volgt_doelgroep_id'];
/** De volgorde zet je met de keuzelijst vooraan in de tabel. */
const ZONDER_VOLGORDE = ['volgorde'];

/** "18 / 20", met de wachtlijst eronder. */
function telling(rij: Rij): ReactNode {
  const { bevestigd, wachtlijst } = rij.ingeschreven as { bevestigd: number; wachtlijst: number };
  return (
    <>
      {bevestigd}
      {rij.capaciteit != null && ` / ${rij.capaciteit}`}
      {wachtlijst > 0 && <div className="d-klein">{wachtlijst} wachtlijst</div>}
    </>
  );
}

const DOELGROEP_KOLOMMEN: Kolom[] = [
  { veld: 'naam', breedte: '22%' },
  { veld: 'beschrijving', breedte: '35%' },
  { veld: 'sessiekeuze', breedte: '8em' },
  { veld: 'personen_modus', breedte: '16em' },
];

const DAG_KOLOMMEN: Kolom[] = [
  { veld: 'naam', breedte: '28%' },
  { veld: 'datum', breedte: '10em' },
  { veld: 'start_uur', breedte: '7em' },
  { veld: 'eind_uur', breedte: '7em' },
  { veld: 'sessiekeuze_tot', breedte: '13em' },
  { veld: 'status', breedte: '9em' },
];

const DAGDEEL_KOLOMMEN: Kolom[] = [
  { veld: 'naam', breedte: '28%' },
  { veld: 'start_uur', breedte: '7em' },
  { veld: 'eind_uur', breedte: '7em' },
  { veld: 'capaciteit', kop: 'Maximum', breedte: '7em' },
  { kop: 'Ingeschreven', getal: true, breedte: '9em', cel: telling },
  { veld: 'status', breedte: '9em' },
];

const LOKAAL_KOLOMMEN: Kolom[] = [
  { veld: 'naam', breedte: '20%' },
  { veld: 'site', breedte: '12%' },
  { veld: 'blok', breedte: '10%' },
  { veld: 'verdieping', breedte: '10%' },
  { veld: 'lokaal', kop: 'Nummer', breedte: '9em' },
  { veld: 'capaciteit', kop: 'Plaatsen', breedte: '7em' },
  { veld: 'faciliteiten', breedte: '22%' },
];

const SOORT_KOLOMMEN: Kolom[] = [
  { veld: 'naam', breedte: '30%' },
  { veld: 'beschrijving', breedte: '50%' },
  { kop: 'Gebruikt', getal: true, breedte: '8em', cel: (r) => <>{r.gebruik} sessie(s)</> },
];

/** Het programma exporteren: als opgemaakt overzicht (Excel of CSV) of als platte lijst (CSV). */
const EXPORTS = [
  { id: 'overzicht-xlsx', label: 'Overzicht (Excel)', uitleg: 'Per dag naast elkaar, per doelgroep een blok, met kleuren en randen. Klaar om af te drukken.' },
  { id: 'overzicht-csv', label: 'Overzicht (CSV)', uitleg: 'Dezelfde indeling, zonder opmaak.' },
  { id: 'lijst-csv', label: 'Lijst per sessie (CSV)', uitleg: 'Eén rij per sessie: om te filteren en te sorteren in Excel.' },
] as const;
type ExportSoort = (typeof EXPORTS)[number]['id'];

function ProgrammaExport({ data }: { data: Rij }) {
  const [open, setOpen] = useState(false);
  const [soort, setSoort] = useState<ExportSoort>('overzicht-xlsx');
  const exporteer = () => {
    const p = programmaUit(data);
    const naam = `${p.slug} – programma`.replace(/[\\/:*?"<>|]/g, '-');
    if (soort === 'overzicht-xlsx') download(overzichtXlsx(p), `${naam} overzicht.xlsx`);
    else if (soort === 'overzicht-csv') download(csvBlob(overzichtCsv(p)), `${naam} overzicht.csv`);
    else download(csvBlob(lijstCsv(p)), `${naam} lijst.csv`);
    setOpen(false);
  };
  return (
    <>
      <button type="button" className="d-knop d-knop--secundair" onClick={() => setOpen(true)}>Programma exporteren…</button>
      {open && (
        <Venster titel="Programma exporteren" onSluit={() => setOpen(false)}>
          <fieldset className="d-veld">
            <legend>Kies de vorm</legend>
            {EXPORTS.map((x) => (
              <label key={x.id} className="d-keuze">
                <input type="radio" name="programma-export" value={x.id} checked={soort === x.id} onChange={() => setSoort(x.id)} />
                <span><strong>{x.label}</strong><br /><span className="d-klein">{x.uitleg}</span></span>
              </label>
            ))}
          </fieldset>
          <div className="d-werkbalk">
            <button type="button" className="d-knop" onClick={exporteer}>Downloaden</button>
            <button type="button" className="d-knop d-knop--secundair" onClick={() => setOpen(false)}>Annuleren</button>
          </div>
        </Venster>
      )}
    </>
  );
}

const beginTab = (): Tab => {
  const h = location.hash.replace('#', '');
  return TABS.some((t) => t.id === h) ? (h as Tab) : 'sessies';
};

const GEEN: Rij[] = [];
const GEEN_SELECTIES = {};

// ---------------------------------------------------------------------------
export function Instellingen({ evenementId, naVerandering }: { evenementId: string; naVerandering: () => void }) {
  const [data, setData] = useState<any>(null);
  const [fout, setFout] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(beginTab);
  const [melding, setMelding] = useState<{ soort: 'ok' | 'fout'; tekst: ReactNode } | null>(null);
  const [kopie, setKopie] = useState<{ dagdeel: Rij; dag: Rij } | null>(null);
  const [opCode, setOpCode] = useState<Rij | null>(null);
  // Welke dag, welk moment en welke doelgroep open staan op het tabblad Sessies.
  const [plek, setPlek] = useState<SessiePlek>({});

  const laad = useCallback(() => {
    instellingenApi
      .lees(evenementId)
      .then((d) => {
        setData(d);
        document.title = `Instellingen – ${d.evenement.titel}`;
      })
      .catch((e) => setFout(e instanceof ApiFout ? e.message : 'Laden mislukt.'));
  }, [evenementId]);
  useEffect(laad, [laad]);

  // Na elke wijziging ook het overzicht (titels, status in de tabel) verversen.
  const herlaad = useCallback(() => {
    laad();
    naVerandering();
  }, [laad, naVerandering]);

  const wijz = useWijzigingen(data?.schema as Schema, herlaad);
  const prog = useProgrammas({
    doelgroepen: data?.doelgroepen ?? GEEN,
    dagen: data?.dagen ?? GEEN,
    selecties: data?.doelgroepMomenten ?? GEEN_SELECTIES,
    onKlaar: herlaad,
  });

  // Niet weggaan met wijzigingen die nog in de tabellen staan.
  useEffect(() => {
    if (!wijz.aantal) return;
    const bij = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', bij);
    return () => removeEventListener('beforeunload', bij);
  }, [wijz.aantal]);

  if (fout) {
    return (
      <div className="instellingen">
        <p><Link href="/dashboard">← Evenementen</Link></p>
        <div className="d-melding d-melding--fout" role="alert">{fout}</div>
      </div>
    );
  }
  if (!data) return <div className="instellingen" aria-busy="true"><p>Laden…</p></div>;

  const ev = data.evenement as Rij;
  const gemeen: Gemeen = { schema: data.schema as Schema, opties: data.opties as Opties, kanSchrijven: data.kanSchrijven, onKlaar: herlaad };

  const kiesTab = (t: Tab) => {
    setTab(t);
    setMelding(null);
    prog.wisFout();
    history.replaceState(null, '', `${location.pathname}#${t}`);
  };
  const doelgroepen = data.doelgroepen as Rij[];
  /** Dagen buiten de periode van het evenement: meestal een tikfout in het jaar. */
  const buiten = (data.dagen as Rij[]).filter((d) => d.datum < ev.start_datum || d.datum > ev.eind_datum);

  const bewaarAlles = async () => {
    const f = await wijz.bewaar();
    setMelding(f ? { soort: 'fout', tekst: f } : { soort: 'ok', tekst: 'Wijzigingen bewaard.' });
  };

  return (
    <div className="instellingen">
      <nav className="d-kruimel" aria-label="Kruimelpad">
        <Link href="/dashboard">Evenementen</Link> › <span>{ev.titel}</span>
      </nav>
      <header className="d-paginakop">
        <div>
          <h1>
            {ev.titel} <span className={`d-badge d-badge--${ev.status}`}>{STATUSNAAM[ev.status] ?? ev.status}</span>
          </h1>
          <p className="d-sub">
            {datum(ev.start_datum)}
            {ev.eind_datum !== ev.start_datum && ` – ${datum(ev.eind_datum)}`} · /{ev.slug}
            {!data.kanSchrijven && ' · je kan deze instellingen enkel bekijken'}
          </p>
        </div>
        <span className="d-knoppen d-knoppen--links">
          <Link href={rapportUrl(evenementId)} className="d-knop">Rapporten</Link>
          <Link href={etiketUrl(evenementId)} className="d-knop d-knop--secundair">Etiketten</Link>
          <a className="d-knop d-knop--secundair" href={`/${ev.slug}`} target="_blank" rel="noreferrer">Formulier bekijken ↗</a>
          <ProgrammaExport data={data} />
        </span>
      </header>

      <div className="d-tabs d-tabs--fiche" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'actief' : undefined} onClick={() => kiesTab(t.id)}>
            {t.label}
          </button>
        ))}
      </div>

      {wijz.aantal > 0 && (
        <div className="r-bewaarbalk" role="region" aria-label="Niet bewaarde wijzigingen">
          <span>{wijz.aantal} wijziging(en) nog niet bewaard.</span>
          <button type="button" className="d-knop" disabled={wijz.bezig} onClick={bewaarAlles}>{wijz.bezig ? 'Bezig…' : 'Bewaren'}</button>
          <button type="button" className="d-knop d-knop--secundair" disabled={wijz.bezig} onClick={wijz.vergeet}>Ongedaan maken</button>
        </div>
      )}
      {melding && <Melding soort={melding.soort}>{melding.tekst}</Melding>}

      {tab === 'sessies' && (
        <>
          {data.kanSchrijven && (
            <p className="d-klein">
              Kies de dag, het moment{doelgroepen.length > 0 && ' en de doelgroep'}. Naam, lokaal, leerkracht en maximum pas je
              rechtstreeks in de tabel aan en bewaar je bovenaan; al de rest van een sessie staat achter <strong>Meer…</strong>.
              Een nieuwe sessie komt onderaan.
            </p>
          )}
          <Sessies dagen={data.dagen} doelgroepen={doelgroepen} gemeen={gemeen} wijz={wijz} prog={prog} plek={plek} setPlek={setPlek} />
        </>
      )}

      {tab === 'algemeen' && (
        <div className="d-kaart">
          <p className="d-klein">Hoe het formulier de doelgroepen vraagt, stel je in op het tabblad <strong>Doelgroepen</strong>.</p>
          <Formulier soort="evenement" rij={ev} gemeen={gemeen} groepen={EVENEMENT_GROEPEN} zonder={DOELGROEP_WIJZE} onKlaar={herlaad} />
        </div>
      )}

      {tab === 'doelgroepen' && (
        <>
          {doelgroepen.length > 0 && <DoelgroepenNaElkaar evenement={ev} aantalDoelgroepen={doelgroepen.length} gemeen={gemeen} onKlaar={herlaad} />}
          <div className="d-kaart">
            <p className="d-klein">
              Doelgroepen bepalen wie welk programma krijgt. Zonder doelgroepen ziet iedereen dezelfde sessies. Welke momenten en
              tijdsblokken een doelgroep krijgt, stel je in op het tabblad <strong>Tijdsblokken</strong>.
            </p>
            <Tabel
              soort="doelgroep"
              rijen={doelgroepen}
              kolommen={DOELGROEP_KOLOMMEN}
              gemeen={gemeen}
              wijz={wijz}
              volgorde
              zonder={[...DOELGROEP_PROGRAMMA, ...ZONDER_VOLGORDE]}
              ouderId={ev.evenement_id}
              leeg="Geen doelgroepen: iedereen ziet dezelfde sessies."
            />
          </div>
        </>
      )}

      {tab === 'dagen' && (
        <div className="d-kaart">
          <p className="d-klein">De dagen van het evenement. De momenten (voormiddag, namiddag …) stel je in op het tabblad Momenten.</p>
          {buiten.length > 0 && (
            <Melding soort="let-op">
              {buiten.map((d) => `${d.naam} (${datum(d.datum)})`).join(', ')} valt buiten het evenement
              ({datum(ev.start_datum)} – {datum(ev.eind_datum)}). Klopt het jaar?
            </Melding>
          )}
          <Tabel soort="dag" rijen={data.dagen} kolommen={DAG_KOLOMMEN} gemeen={gemeen} wijz={wijz} volgorde zonder={ZONDER_VOLGORDE} ouderId={ev.evenement_id} />
        </div>
      )}

      {tab === 'momenten' && (
        <>
          <p className="d-klein">
            Per dag de momenten (bv. voormiddag, avond). Een moment geldt voor alle doelgroepen
            {doelgroepen.length > 0 && <>; wie het krijgt en wat er binnen een moment gebeurt, stel je in bij <strong>Tijdsblokken</strong> (kolom <em>Voor</em>)</>}.
          </p>
          {data.dagen.length === 0 ? (
            <Melding>Er zijn nog geen dagen. Voeg er eerst een toe op het tabblad <strong>Dagen</strong>.</Melding>
          ) : (
            data.dagen.map((dag: Rij) => (
              <section key={dag.dag_id} className="d-kaart">
                <h2>
                  {dag.naam} <span className="d-klein">{datum(dag.datum)} · {dag.start_uur}–{dag.eind_uur}</span>
                </h2>
                <Tabel
                  soort="dagdeel"
                  rijen={dag.dagdelen}
                  kolommen={doelgroepen.length
                    ? [...DAGDEEL_KOLOMMEN, { kop: 'Voor', breedte: '14em', cel: (dd: Rij) => <Pillen ids={prog.voorMoment(dd)} doelgroepen={doelgroepen} /> }]
                    : DAGDEEL_KOLOMMEN}
                  gemeen={gemeen}
                  wijz={wijz}
                  volgorde
                  zonder={ZONDER_VOLGORDE}
                  ouderId={dag.dag_id}
                  context={dag.naam}
                  leeg="Nog geen momenten op deze dag."
                  rijActies={(dd) => (
                    <button type="button" className="d-link" onClick={() => setKopie({ dagdeel: dd, dag })}>Kopiëren</button>
                  )}
                />
              </section>
            ))
          )}
        </>
      )}

      {tab === 'tijdsblokken' && (
        <Tijdsblokken
          doelgroepen={doelgroepen}
          dagen={data.dagen}
          gemeen={gemeen}
          wijz={wijz}
          prog={prog}
          onNaarSessies={(tb, doelgroepId) => {
            const dag = (data.dagen as Rij[]).find((d) => (d.dagdelen as Rij[]).some((dd) => dd.dagdeel_id === tb.dagdeel_id));
            setPlek({ dag: dag?.dag_id, moment: String(tb.dagdeel_id), doelgroep: doelgroepId ?? undefined });
            kiesTab('sessies');
          }}
        />
      )}

      {tab === 'lokalen' && (
        <div className="d-kaart">
          <p className="d-klein">
            Lokalen gelden voor de <strong>hele school</strong>, niet enkel voor dit evenement: je stelt ze hier in en kiest
            ze daarna per sessie op het tabblad <strong>Sessies</strong>. Een lokaal wijzigen of weghalen raakt dus ook andere evenementen.
          </p>
          <Tabel
            soort="locatie"
            rijen={data.locaties}
            kolommen={LOKAAL_KOLOMMEN}
            gemeen={gemeen}
            wijz={wijz}
            // Enkel om de knop "+ Lokaal toevoegen" te tonen: een lokaal hangt niet aan dit evenement, en de API negeert dit.
            ouderId={ev.evenement_id}
            leeg="Nog geen lokalen. Voeg ze hier toe, dan kan je ze bij een sessie kiezen."
            rijActies={(l) => (
              <button type="button" className="d-link" onClick={() => setOpCode(l)}>Aan sessiecode…</button>
            )}
          />
        </div>
      )}

      {tab === 'soorten' && (
        <div className="d-kaart">
          <p className="d-klein">
            De keuzelijst <strong>Soort sessie</strong> bij een sessie (bv. Proeflesje, Workshop, Rondleiding). Het is een label:
            het staat bij de sessie op het formulier en in de rapporten, maar bepaalt niet wie wat ziet. De lijst geldt voor
            <strong> alle evenementen</strong>; een soort die nog bij een sessie staat, kan je niet verwijderen.
          </p>
          <Tabel
            soort="sessiesoort"
            rijen={data.sessiesoorten}
            kolommen={SOORT_KOLOMMEN}
            gemeen={gemeen}
            wijz={wijz}
            // Enkel om de knop "+ … toevoegen" te tonen: een soort hangt niet aan dit evenement.
            ouderId={ev.evenement_id}
            leeg="Nog geen soorten. Voeg er hier een toe, dan kan je ze bij een sessie kiezen."
          />
        </div>
      )}

      {opCode && (
        <LokaalOpCode
          locatie={opCode}
          evenementId={evenementId}
          dagen={data.dagen}
          lokaalNaam={(id) => (id ? gemeen.opties.locatie.find((o) => o.waarde === id)?.label ?? '(onbekend)' : '—')}
          onSluit={() => setOpCode(null)}
          onKlaar={herlaad}
        />
      )}

      {kopie && <KopieerDagdeel dagdeel={kopie.dagdeel} dag={kopie.dag} dagen={data.dagen} onSluit={() => setKopie(null)} onKlaar={herlaad} />}

      <p className="it-oud d-klein">
        <Link href={`/dashboard/evenementen/${evenementId}/instelOud`}>Oude instellingenpagina (IntOud)</Link> — alles onder elkaar, zoals voordien.
      </p>
    </div>
  );
}
