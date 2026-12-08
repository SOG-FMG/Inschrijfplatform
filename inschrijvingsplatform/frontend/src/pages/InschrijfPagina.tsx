import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { EmailVoorstel } from '../components/EmailVoorstel';
import { AantalVeld, ExtraPersonen, type ExtraPersoon } from '../components/ExtraPersonen';
import { MomentKiezer, voorDoelgroep } from '../components/MomentKiezer';
import { Overzicht } from '../components/Overzicht';
import { SchoolKiezer, schoolLabel as labelVanSchool } from '../components/SchoolKiezer';
import { SessieKiezer, sessiesVoor } from '../components/SessieKiezer';
import { Stappen } from '../components/Stappen';
import { Turnstile, TURNSTILE_SITEKEY } from '../components/Turnstile';
import { Keuzerondjes, Tekstveld } from '../components/Velden';
import { api, isDemo } from '../services/api';
import { zetHuisstijl, zetIcoon } from '../services/huisstijl';
import { log } from '../services/logboek';
import { ApiFout, type Doelgroep, type Evenement, type Keuze, type Moment, type RegistratieAntwoord, type Tijdsblok, type Voorinvulling } from '../types';

interface Formulier {
  doelgroepId: string;
  email: string;
  contactVoornaam: string;
  contactNaam: string;
  telefoon: string;
  voornaam: string;
  naam: string;
  schoolTekst: string;
  schoolId?: string;
  leerjaar: string;
  functie: string;
  opmerkingen: string;
  dagdelen: string[];
  /** tijdsblokId → sessieId ('' = bewust geen keuze) */
  keuzes: Record<string, string>;
  /** Doelgroepen na elkaar: per doelgroep de eigen momenten en keuzes (dagdelen en keuzes hierboven blijven dan leeg). */
  reeks: Record<string, GroepKeuze>;
  /** Per doelgroep het aantal extra bezoekers (modus 'aantal') of de extra personen (modus 'extra'). */
  aantal: Record<string, number>;
  extra: Record<string, ExtraPersoon[]>;
  privacy: boolean;
  website: string;
}

interface GroepKeuze {
  dagdelen: string[];
  keuzes: Record<string, string>;
}
const LEEG_GROEP: GroepKeuze = { dagdelen: [], keuzes: {} };

const LEEG: Formulier = {
  doelgroepId: '', email: '', contactVoornaam: '', contactNaam: '', telefoon: '', voornaam: '', naam: '',
  schoolTekst: '', leerjaar: '', functie: '', opmerkingen: '', dagdelen: [], keuzes: {}, reeks: {}, aantal: {}, extra: {}, privacy: false, website: '',
};

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const TELEFOON = /^[+0-9 ()./-]{8,20}$/;

type Fouten = Record<string, string>;

/** ?uitnodiging=<token> (link uit een uitnodigingsmail) en eventueel &afmelden=1. */
function leesUitnodigingUitAdres(): { token: string | null; afmelden: boolean } {
  const p = new URLSearchParams(location.search);
  const t = p.get('uitnodiging');
  return { token: t && /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null, afmelden: p.get('afmelden') === '1' };
}

export function InschrijfPagina({ slug }: { slug: string }) {
  const [evenement, setEvenement] = useState<Evenement | null>(null);
  const [laadFout, setLaadFout] = useState<string | null>(null);
  const [f, setF] = useState<Formulier>(LEEG);
  const [stap, setStap] = useState(0);
  const [fouten, setFouten] = useState<Fouten>({});
  const [melding, setMelding] = useState<string | null>(null);
  const [volzetGemeld, setVolzetGemeld] = useState<string>();
  const [bezig, setBezig] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string>();
  const [antwoord, setAntwoord] = useState<RegistratieAntwoord | null>(null);
  // Dubbele inschrijving: er is niets bewaard, en de bevestiging van de bestaande inschrijving ging opnieuw de deur uit.
  const [dubbel, setDubbel] = useState<{ omgewisseld: boolean; mailVerstuurd: boolean } | null>(null);
  const kopRef = useRef<HTMLHeadingElement>(null);
  const [link] = useState(leesUitnodigingUitAdres);
  const [uitnodiging, setUitnodiging] = useState<Voorinvulling | null>(null);
  const [uitnodigingFout, setUitnodigingFout] = useState<string | null>(null);
  // Na een inschrijving met de link ("nog een kind inschrijven") niet opnieuw dezelfde link meesturen.
  const [linkGebruiken, setLinkGebruiken] = useState(true);
  const [afgemeld, setAfgemeld] = useState(false);
  const voorIngevuld = useRef(false);
  const foutRef = useRef<HTMLDivElement>(null);

  const wijzig = <K extends keyof Formulier>(k: K, v: Formulier[K]) => {
    setF((oud) => ({ ...oud, [k]: v }));
    setFouten((oud) => {
      if (!oud[k as string]) return oud;
      const { [k as string]: _weg, ...rest } = oud;
      return rest;
    });
  };

  const laad = useCallback(async () => {
    try {
      const ev = await api.haalEvenement(slug);
      setEvenement(ev);
      zetHuisstijl(ev.kleurPrimair, ev.kleurAccent);
      zetIcoon(ev.icoon);
      return ev;
    } catch (e) {
      setLaadFout(e instanceof ApiFout ? e.message : 'Het formulier kon niet geladen worden.');
      return null;
    }
  }, [slug]);

  useEffect(() => {
    laad();
  }, [laad]);

  useEffect(() => {
    if (!link.token) return;
    api.haalUitnodiging(link.token).then(setUitnodiging).catch((e) => setUitnodigingFout(e instanceof ApiFout ? e.message : 'Deze link werkt niet.'));
  }, [link.token]);

  // Formulier vooraf invullen zodra evenement en uitnodiging er zijn (één keer).
  useEffect(() => {
    const u = uitnodiging;
    if (!evenement || !u?.contact || voorIngevuld.current || link.afmelden) return;
    voorIngevuld.current = true;
    const c = u.contact;
    const volwassen = evenement.deelnemerType === 'volwassene';
    setF((oud) => ({
      ...oud,
      email: c.email,
      telefoon: c.telefoon ?? '',
      contactVoornaam: volwassen ? '' : c.voornaam ?? '',
      contactNaam: volwassen ? '' : c.naam ?? '',
      voornaam: u.persoon?.voornaam ?? (volwassen ? c.voornaam ?? '' : ''),
      naam: u.persoon?.naam ?? (volwassen ? c.naam ?? '' : ''),
      schoolId: u.school?.id,
      schoolTekst: u.school ? labelVanSchool(u.school) : u.schoolAndere ?? '',
      leerjaar: u.leerjaar && evenement.leerjaarOpties.includes(u.leerjaar) ? u.leerjaar : oud.leerjaar,
    }));
  }, [evenement, uitnodiging, link.afmelden]);

  useEffect(() => {
    if (evenement) document.title = `Inschrijven – ${evenement.titel}`;
  }, [evenement]);

  const doelgroep = evenement?.doelgroepen.find((g) => g.id === f.doelgroepId);
  const leerling = evenement?.deelnemerType !== 'volwassene';
  /** Eigen tekst van het evenement, anders de standaard. */
  const tekst = (sleutel: string, standaard: string) => evenement?.teksten?.[sleutel] || standaard;

  const naElkaar = !!evenement?.doelgroepenNaElkaar && (evenement?.doelgroepen.length ?? 0) >= 2;
  // Eén moment voor alle doelgroepen: het moment staat in f.dagdelen (stap Moment) en geldt voor elke doelgroep.
  const samen = naElkaar && !!evenement?.momentSamen;
  const groepKeuze = (id: string): GroepKeuze => f.reeks[id] ?? LEEG_GROEP;
  /** De momenten van een doelgroep: het gedeelde moment, of wat ze zelf koos. */
  const momentVan = (id: string) => (samen ? f.dagdelen : groepKeuze(id).dagdelen);
  /** De eerste stap van een doelgroep (na elkaar): na Gegevens, en na Moment als dat gedeeld is. */
  const groepStart = samen ? 2 : 1;
  const zetExtra = (id: string, lijst: ExtraPersoon[]) => setF((oud) => ({ ...oud, extra: { ...oud.extra, [id]: lijst } }));
  const zetGroep = (id: string, deel: Partial<GroepKeuze>) =>
    setF((oud) => ({ ...oud, reeks: { ...oud.reeks, [id]: { ...(oud.reeks[id] ?? LEEG_GROEP), ...deel } } }));

  /** Keuzeblokken die bij de gekozen momenten en een doelgroep horen. */
  const keuzeBlokkenVoor = (groep: Doelgroep | undefined, doelgroepId: string, dagdelen: string[]) => {
    if (!evenement || (groep && !groep.sessiekeuze)) return [];
    const blokken: Tijdsblok[] = [];
    for (const dag of evenement.dagen) {
      if (!dag.sessiekeuzeOpen) continue;
      for (const dd of dag.dagdelen) {
        if (!dagdelen.includes(dd.id)) continue;
        if (!voorDoelgroep(dd.doelgroepen, doelgroepId)) continue;
        for (const tb of dd.tijdsblokken) {
          if (!voorDoelgroep(tb.doelgroepen, doelgroepId)) continue;
          if (tb.type === 'keuze' && sessiesVoor(tb, doelgroepId).length > 0) blokken.push(tb);
        }
      }
    }
    return blokken;
  };
  const keuzeBlokken = useMemo(
    () => (naElkaar ? [] : keuzeBlokkenVoor(doelgroep, f.doelgroepId, f.dagdelen)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [evenement, doelgroep, f.dagdelen, f.doelgroepId, naElkaar],
  );

  // De stappen. Gewoon: Gegevens, Moment, (Keuzes), Controleren. Na elkaar: Gegevens, één stap per doelgroep, Controleren.
  const metExtra = !naElkaar && doelgroep?.personenModus === 'extra';
  const basis = keuzeBlokken.length > 0 || stap < 2 ? ['Gegevens', 'Moment', 'Keuzes'] : ['Gegevens', 'Moment'];
  const soorten: string[] = naElkaar
    ? ['Gegevens', ...(samen ? ['Moment'] : []), ...evenement!.doelgroepen.map(() => 'Doelgroep'), 'Controleren']
    : [...basis, ...(metExtra ? ['Extra'] : []), 'Controleren'];
  const stappen = naElkaar
    ? ['Gegevens', ...(samen ? ['Moment'] : []), ...evenement!.doelgroepen.map((g) => g.naam), 'Controleren']
    : soorten.map((x) => (x === 'Extra' ? 'Extra personen' : x));
  const stapNaam = soorten[stap];
  /** De doelgroep waar de huidige stap over gaat (enkel na elkaar). */
  const stapGroep = naElkaar && stapNaam === 'Doelgroep' ? evenement!.doelgroepen[stap - groepStart] : undefined;
  /** Momenten die bij een andere doelgroep gekozen zijn; die kan je hier niet nog eens kiezen (tenzij het evenement dat toelaat). */
  const elders = (groepId: string): Record<string, string> => {
    if (!naElkaar || samen || evenement?.doelgroepenDubbel) return {};
    const uit: Record<string, string> = {};
    for (const g of evenement!.doelgroepen) {
      if (g.id === groepId) continue;
      for (const dd of f.reeks[g.id]?.dagdelen ?? []) uit[dd] = g.naam;
    }
    return uit;
  };

  // Bij een nieuwe stap: focus op de titel (schermlezers) en bovenaan beginnen
  useEffect(() => {
    kopRef.current?.focus();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    log('info', antwoord ? 'stap: bevestiging' : `stap: ${stapNaam}`);
  }, [stap, antwoord]);

  // Verse bezetting ophalen bij het kiezen; keuzes die intussen volzet zijn wissen
  useEffect(() => {
    if (stapNaam !== 'Moment' && stapNaam !== 'Keuzes' && stapNaam !== 'Doelgroep' && stapNaam !== 'Extra') return;
    laad().then((ev) => {
      if (!ev) return;
      const vol = new Map<string, string>();
      for (const dag of ev.dagen)
        for (const dd of dag.dagdelen)
          for (const tb of dd.tijdsblokken)
            for (const s of tb.sessies) if (s.volzet && !s.wachtlijst) vol.set(s.id, s.titel);
      setF((oud) => {
        const schoon = (k: Record<string, string>) => Object.fromEntries(Object.entries(k).filter(([, s]) => !vol.has(s)));
        const extraKeuzes = Object.values(oud.extra).flat().map((p) => p.keuzes);
        const weg = [oud.keuzes, ...Object.values(oud.reeks).map((r) => r.keuzes), ...extraKeuzes].flatMap((k) => Object.values(k)).filter((s) => vol.has(s));
        if (!weg.length) return oud;
        setMelding(`Intussen volzet: ${[...new Set(weg)].map((s) => vol.get(s)).join(', ')}. Maak een nieuwe keuze.`);
        return {
          ...oud,
          keuzes: schoon(oud.keuzes),
          reeks: Object.fromEntries(Object.entries(oud.reeks).map(([id, r]) => [id, { ...r, keuzes: schoon(r.keuzes) }])),
          extra: Object.fromEntries(Object.entries(oud.extra).map(([id, l]) => [id, l.map((p) => ({ ...p, keuzes: schoon(p.keuzes) }))])),
        };
      });
    });
  }, [stapNaam, laad]);

  // "Dit kind komt niet": geen herinneringen meer voor dit kind.
  if (link.token && link.afmelden) {
    const wie = uitnodiging?.persoon ? [uitnodiging.persoon.voornaam, uitnodiging.persoon.naam].filter(Boolean).join(' ') : 'dit kind';
    const bevestig = () =>
      api.meldAf(link.token!).then(() => setAfgemeld(true)).catch((e) => setUitnodigingFout(e instanceof ApiFout ? e.message : 'Dat lukte niet.'));
    return (
      <main className="pagina">
        <section className="kaartblok">
          <h1>{uitnodiging?.evenement ?? 'Uitnodiging'}</h1>
          {uitnodigingFout ? (
            <div className="melding melding--fout" role="alert">{uitnodigingFout}</div>
          ) : afgemeld || uitnodiging?.status === 'afgemeld' ? (
            <div className="melding melding--succes" role="status">Bedankt. We sturen geen herinneringen meer over <span className="pii">{wie}</span>.</div>
          ) : uitnodiging?.status === 'gebruikt' ? (
            <div className="melding" role="status">Er is al ingeschreven met deze link. Wijzigen of annuleren kan via de link in je bevestigingsmail.</div>
          ) : !uitnodiging ? (
            <p className="laden">Even geduld…</p>
          ) : (
            <>
              <p>Komt <strong className="pii">{wie}</strong> niet naar {uitnodiging.evenement}? Dan sturen we geen herinneringen meer.</p>
              <div className="knoppen">
                <a className="knop knop--secundair" href={`/${uitnodiging.slug}?uitnodiging=${link.token}`}>Toch inschrijven</a>
                <button type="button" className="knop" onClick={bevestig}>Bevestigen: komt niet</button>
              </div>
            </>
          )}
        </section>
      </main>
    );
  }

  if (laadFout) {
    return (
      <main className="pagina">
        <div className="melding melding--fout" role="alert">{laadFout}</div>
      </main>
    );
  }
  if (!evenement) {
    return (
      <main className="pagina" aria-busy="true">
        <p className="laden">Formulier wordt geladen…</p>
      </main>
    );
  }

  /** De extra personen van een doelgroep (modus 'extra'): naam, moment en lesjes. */
  const valideerExtras = (g: Doelgroep, fo: Fouten) => {
    if (g.personenModus !== 'extra') return;
    (f.extra[g.id] ?? []).forEach((p, i) => {
      if (!p.voornaam.trim()) fo[`extra-${i}-voornaam`] = 'Vul de voornaam in.';
      if (!p.naam.trim()) fo[`extra-${i}-naam`] = 'Vul de naam in.';
      if (p.dagdelen.length === 0) fo[`extra-${i}-dagdelen`] = 'Kies een moment.';
      for (const tb of keuzeBlokkenVoor(g, g.id, p.dagdelen)) {
        const k = p.keuzes[tb.id];
        if (k === undefined || (tb.verplicht && k === '')) fo[`extra-${i}-${tb.id}`] = `Maak een keuze voor ${tb.naam.toLowerCase()}.`;
      }
    });
  };

  const valideer = (naam: string): Fouten => {
    const fo: Fouten = {};
    if (naam === 'Gegevens') {
      if (!EMAIL.test(f.email.trim())) fo.email = 'Vul een geldig e-mailadres in.';
      if (leerling && !f.contactVoornaam.trim()) fo.contactVoornaam = 'Vul je voornaam in.';
      if (f.telefoon.trim() && !TELEFOON.test(f.telefoon.trim())) fo.telefoon = 'Vul een geldig telefoonnummer in, bv. 0470 12 34 56.';
      if (!f.voornaam.trim()) fo.voornaam = 'Vul de voornaam in.';
      if (!f.naam.trim()) fo.naam = 'Vul de naam in.';
      if (!f.schoolTekst.trim()) fo.school = leerling ? 'Kies de huidige school.' : 'Vul je school of dienst in.';
      if (leerling && evenement.leerjaarOpties.length && !f.leerjaar) fo.leerjaar = 'Kies het huidige leerjaar.';
      if (evenement.doelgroepen.length && !naElkaar && !f.doelgroepId) fo.doelgroep = 'Maak een keuze.';
    }
    if (naam === 'Moment' && f.dagdelen.length === 0) fo.dagdelen = 'Kies een moment.';
    if (naam === 'Extra' && doelgroep) valideerExtras(doelgroep, fo);
    if (naam === 'Doelgroep' && stapGroep) {
      valideerExtras(stapGroep, fo);
      const eigen = groepKeuze(stapGroep.id);
      if (!samen && eigen.dagdelen.length === 0) fo.dagdelen = 'Kies een moment.';
      else if (eigen.dagdelen.some((dd) => elders(stapGroep.id)[dd])) fo.dagdelen = 'Een van deze momenten koos je al bij een ander onderdeel. Kies een ander moment.';
      for (const tb of keuzeBlokkenVoor(stapGroep, stapGroep.id, momentVan(stapGroep.id))) {
        const k = eigen.keuzes[tb.id];
        if (k === undefined || (tb.verplicht && k === '')) fo[tb.id] = `Maak een keuze voor ${tb.naam.toLowerCase()}.`;
      }
    }
    if (naam === 'Keuzes') {
      for (const tb of keuzeBlokken) {
        const k = f.keuzes[tb.id];
        if (k === undefined || (tb.verplicht && k === '')) fo[tb.id] = `Maak een keuze voor ${tb.naam.toLowerCase()}.`;
      }
    }
    if (naam === 'Controleren' && !f.privacy) fo.privacy = 'Je moet de privacyverklaring aanvaarden om in te schrijven.';
    return fo;
  };

  const toonFouten = (fo: Fouten) => {
    setFouten(fo);
    setTimeout(() => foutRef.current?.focus(), 0);
  };

  const volgende = (e: FormEvent) => {
    e.preventDefault();
    setMelding(null);
    const fo = valideer(stapNaam);
    if (Object.keys(fo).length) return toonFouten(fo);
    setFouten({});
    if (stapNaam === 'Controleren') verzend();
    else setStap((s) => s + 1);
  };

  // Na elkaar bestaan 'Moment' en 'Keuzes' niet apart: dan gaan we naar de stap van de doelgroep (of de eerste).
  const gaNaar = (naam: string, doelgroepId?: string) => {
    if (naElkaar && samen && naam === 'Moment') return setStap(1);
    if (naElkaar && (naam === 'Moment' || naam === 'Keuzes')) {
      const i = Math.max(evenement!.doelgroepen.findIndex((g) => g.id === doelgroepId), 0);
      return setStap(i + groepStart);
    }
    setStap(Math.max(soorten.indexOf(naam), 0));
  };

  const verzend = async () => {
    const sessiesVan = (blokken: Tijdsblok[], keuzes: Record<string, string>) => {
      const ok = new Set(blokken.map((t) => t.id));
      return Object.entries(keuzes).filter(([tb, s]) => ok.has(tb) && s).map(([, s]) => s);
    };
    const aantalVan = (g: Doelgroep | undefined, gid: string) => (g?.personenModus === 'aantal' ? f.aantal[gid] ?? 0 : undefined);
    const extraVan = (g: Doelgroep | undefined, gid: string) =>
      g?.personenModus === 'extra'
        ? (f.extra[gid] ?? []).map((p) => ({
            voornaam: p.voornaam.trim(), naam: p.naam.trim(), leerjaar: p.leerjaar || undefined, dagdelen: p.dagdelen,
            sessies: sessiesVan(keuzeBlokkenVoor(g, gid, p.dagdelen), p.keuzes),
          }))
        : undefined;
    const reeks = naElkaar
      ? evenement.doelgroepen.map((g) => {
          const eigen = groepKeuze(g.id);
          const moment = momentVan(g.id);
          return {
            doelgroepId: g.id, dagdelen: moment, sessies: sessiesVan(keuzeBlokkenVoor(g, g.id, moment), eigen.keuzes),
            aantal: aantalVan(g, g.id), extra: extraVan(g, g.id),
          };
        })
      : undefined;
    const sessies = reeks ? [...new Set(reeks.flatMap((x) => x.sessies))] : sessiesVan(keuzeBlokken, f.keuzes);
    const dagdelen = reeks ? [...new Set(reeks.flatMap((x) => x.dagdelen))] : f.dagdelen;
    setBezig(true);
    try {
      const res = await api.registreer(slug, {
        deelnemer: {
          naam: f.naam.trim(),
          voornaam: f.voornaam.trim(),
          email: f.email.trim(),
          contactVoornaam: leerling ? f.contactVoornaam.trim() : undefined,
          contactNaam: leerling ? f.contactNaam.trim() || undefined : undefined,
          telefoon: f.telefoon.trim() || undefined,
          schoolId: f.schoolId,
          schoolAndere: f.schoolId ? undefined : f.schoolTekst.trim(),
          leerjaar: leerling ? f.leerjaar || undefined : undefined,
          functie: leerling ? undefined : f.functie.trim() || undefined,
          opmerkingen: f.opmerkingen.trim() || undefined,
          doelgroepId: naElkaar ? undefined : f.doelgroepId || undefined,
          privacyAkkoord: f.privacy,
        },
        dagdelen,
        sessies,
        reeks,
        aantal: reeks ? undefined : aantalVan(doelgroep, f.doelgroepId),
        extra: reeks ? undefined : extraVan(doelgroep, f.doelgroepId),
        turnstileToken,
        uitnodiging: link.token && linkGebruiken && uitnodiging?.contact ? link.token : undefined,
        website: f.website,
      });
      setAntwoord(res);
      setLinkGebruiken(false);
    } catch (e) {
      const fout = e instanceof ApiFout ? e : new ApiFout('SERVERFOUT', 'Er ging iets mis. Probeer het later opnieuw.');
      setMelding(fout.message);
      if (fout.code === 'DUBBELE_INSCHRIJVING') {
        // Dit krijgt een eigen venster; de melding bovenaan zou de uitleg maar half vertellen.
        setMelding(null);
        setDubbel({ omgewisseld: fout.extra?.omgewisseld === true, mailVerstuurd: fout.extra?.mailVerstuurd === true });
      } else if (fout.code === 'SESSIE_VOLZET' || fout.code === 'ONGELDIGE_SESSIEKEUZE' || fout.code === 'ZELFDE_ONDERDEEL_DUBBEL') {
        setVolzetGemeld(fout.id);
        const zonder = (k: Record<string, string>) => Object.fromEntries(Object.entries(k).filter(([, s]) => s !== fout.id));
        const groep = Object.entries(f.reeks).find(([, r]) => Object.values(r.keuzes).includes(fout.id ?? ''))?.[0];
        if (fout.id) {
          setF((oud) => ({
            ...oud,
            keuzes: zonder(oud.keuzes),
            reeks: Object.fromEntries(Object.entries(oud.reeks).map(([id, r]) => [id, { ...r, keuzes: zonder(r.keuzes) }])),
            extra: Object.fromEntries(Object.entries(oud.extra).map(([id, l]) => [id, l.map((p) => ({ ...p, keuzes: zonder(p.keuzes) }))])),
          }));
        }
        gaNaar('Keuzes', groep);
      } else if (fout.code === 'DAGDEEL_VOLZET' || fout.code === 'ONGELDIG_DAGDEEL') {
        const groep = Object.entries(f.reeks).find(([, r]) => r.dagdelen.includes(fout.id ?? ''))?.[0];
        setF((oud) => ({
          ...oud,
          dagdelen: oud.dagdelen.filter((d) => d !== fout.id),
          reeks: Object.fromEntries(Object.entries(oud.reeks).map(([id, r]) => [id, { ...r, dagdelen: r.dagdelen.filter((d) => d !== fout.id) }])),
          extra: Object.fromEntries(Object.entries(oud.extra).map(([id, l]) => [id, l.map((p) => ({ ...p, dagdelen: p.dagdelen.filter((d) => d !== fout.id) }))])),
        }));
        gaNaar('Moment', groep);
      } else if (fout.code === 'VALIDATIE' && fout.velden) {
        gaNaar('Gegevens');
        setFouten({ ...fout.velden, school: fout.velden.schoolId ?? fout.velden.schoolAndere ?? '' });
      }
    } finally {
      setBezig(false);
    }
  };

  const nieuweInschrijving = () => {
    // Zelfde ouder, ander kind: contactgegevens en moment behouden
    setF((oud) => ({ ...LEEG, email: oud.email, contactVoornaam: oud.contactVoornaam, contactNaam: oud.contactNaam, telefoon: oud.telefoon }));
    setAntwoord(null);
    setTurnstileToken(undefined);
    setStap(0);
    laad();
  };

  const kop = (
    <header className="kop">
      {evenement.logo && <img src={evenement.logo} alt="" className="kop__logo" style={{ height: evenement.logoHoogte ?? 135 }} />}
      {evenement.organisator && <p className="kop__organisator">{evenement.organisator}</p>}
      <h1>{evenement.titel}</h1>
      {isDemo && (
        <p className="demo-banner">
          Demomodus – er wordt niets verstuurd of bewaard buiten deze browser.
        </p>
      )}
    </header>
  );

  if (antwoord) {
    return (
      <main className="pagina">
        {kop}
        <section className="kaartblok bevestiging" aria-labelledby="bevestiging-kop">
          <div className="bevestiging__icoon" aria-hidden="true">✓</div>
          <h2 id="bevestiging-kop" ref={kopRef} tabIndex={-1}>{tekst('bevestiging', 'Je inschrijving is gelukt!')}</h2>
          <p>
            We stuurden een bevestiging naar <strong className="pii">{f.email}</strong>. Je referentie is <strong>{antwoord.referentie}</strong>.
          </p>
          <Overzicht momenten={antwoord.momenten} keuzes={antwoord.keuzes} />
          {antwoord.extra?.map((x) => (
            <div key={x.referentie}>
              <h3 className="groepstitel">{x.voornaam} {x.naam} <span className="d-klein">({x.referentie})</span></h3>
              <Overzicht momenten={x.momenten} keuzes={x.keuzes} />
            </div>
          ))}
          {antwoord.extra && antwoord.extra.length > 0 && (
            <p className="info">Elke extra persoon krijgt een eigen bevestiging per mail, handig om door te sturen.</p>
          )}
          {antwoord.keuzes.some((k) => k.status === 'wachtlijst') && (
            <p className="info">Je staat voor minstens één onderdeel op de wachtlijst. Komt er een plaats vrij, dan krijg je een mail.</p>
          )}
          <p className="info">
            Bekijken of annuleren kan later via de persoonlijke link in je mail
            {isDemo && <> (demo: <a href={antwoord.beheerUrl}>open de beheerlink</a>)</>}.
          </p>
          <div className="knoppen">
            <button type="button" className="knop knop--secundair" onClick={nieuweInschrijving}>
              Nog een kind inschrijven
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (!evenement.inschrijvingOpen) {
    return (
      <main className="pagina">
        {kop}
        <div className="melding" role="status">
          De inschrijvingen zijn momenteel gesloten.
          {evenement.contactEmail && <> Vragen? Mail naar <a href={`mailto:${evenement.contactEmail}`}>{evenement.contactEmail}</a>.</>}
        </div>
      </main>
    );
  }

  const foutLijst = Object.entries(fouten).filter(([, v]) => v);
  /** Wat een doelgroep gekozen heeft, voor het overzicht. */
  const programmaVan = (groep: Doelgroep | undefined, doelgroepId: string, dagdelen: string[], keuzes: Record<string, string>) => {
    const blokken = keuzeBlokkenVoor(groep, doelgroepId, dagdelen);
    const momenten: Moment[] = [];
    const lijst: Keuze[] = [];
    for (const dag of evenement.dagen)
      for (const dd of dag.dagdelen) {
        if (!dagdelen.includes(dd.id)) continue;
        momenten.push({ dag: dag.naam, dagdeel: dd.naam, startUur: dd.startUur, eindUur: dd.eindUur });
        for (const tb of dd.tijdsblokken) {
          if (!blokken.includes(tb)) continue;
          const s = tb.sessies.find((x) => x.id === keuzes[tb.id]);
          lijst.push({
            titel: s?.titel ?? 'Geen keuze', tijdsblok: tb.naam, startUur: tb.startUur, locatie: s?.locatie ?? null,
            status: s?.volzet && s.wachtlijst ? 'wachtlijst' : 'bevestigd',
          });
        }
      }
    return { momenten, keuzes: lijst };
  };
  const gewoonProgramma = programmaVan(doelgroep, f.doelgroepId, f.dagdelen, f.keuzes);
  const schoolLabel = leerling ? 'Huidige school' : 'School of dienst';

  return (
    <main className="pagina">
      {dubbel && (
        <div className="overlay">
          <div className="overlay__venster" role="alertdialog" aria-modal="true" aria-labelledby="dubbel-kop">
            <h2 id="dubbel-kop">Je inschrijving werd niet geregistreerd</h2>
            <p>Je schreef je kind al in.</p>
            {dubbel.mailVerstuurd ? (
              <>
                <p>We sturen de bevestiging van die inschrijving opnieuw. Gebruik de link in die mail om aanpassingen te doen aan die inschrijving.</p>
                <p className="klein">
                  Die mail bevat een nieuwe persoonlijke link. Een oudere mail over deze inschrijving werkt daarna niet meer.
                </p>
              </>
            ) : (
              <p>We konden de bevestiging niet opnieuw sturen. Neem contact op met de organisatie.</p>
            )}
            {dubbel.omgewisseld && (
              <p>
                Mogelijk zijn de voornaam en de achternaam omgewisseld. Dat zie je in de bevestiging die we net opnieuw verstuurden.
              </p>
            )}
            <div className="knoppen knoppen--links">
              <button type="button" className="knop" onClick={() => { setDubbel(null); nieuweInschrijving(); }}>
                Ander kind inschrijven
              </button>
              <button type="button" className="knop knop--secundair" onClick={() => setDubbel(null)}>Sluiten</button>
            </div>
          </div>
        </div>
      )}
      {kop}
      {link.token && linkGebruiken && uitnodigingFout && <div className="melding" role="status">{uitnodigingFout}</div>}
      {link.token && linkGebruiken && uitnodiging?.status === 'gebruikt' && (
        <div className="melding" role="status">Met deze link is al ingeschreven. Wijzigen kan via de link in je bevestigingsmail; een ander kind inschrijven kan hieronder.</div>
      )}
      {link.token && linkGebruiken && uitnodiging?.contact && stap === 0 && (
        <div className="melding melding--succes" role="status">Je gegevens zijn al ingevuld vanuit je voorinschrijving. Kijk ze na en pas aan wat veranderd is.</div>
      )}
      {stap === 0 && evenement.omschrijving && <p className="intro">{evenement.omschrijving}</p>}
      <Stappen stappen={stappen} huidig={stap} onGaNaar={setStap} />

      <form className="kaartblok" onSubmit={volgende} noValidate>
        <h2 ref={kopRef} tabIndex={-1} className="stap-titel">
          {stapNaam === 'Gegevens' && tekst('gegevens_titel', leerling ? 'Over jou en je kind' : 'Je gegevens')}
          {stapNaam === 'Moment' && tekst('moment_titel', 'Kies je moment')}
          {stapNaam === 'Extra' && doelgroep && `Extra ${doelgroep.personenNoemer?.trim() || 'personen'} inschrijven`}
          {stapNaam === 'Doelgroep' && stapGroep && (samen ? `${stapGroep.naam}: je programma` : `${stapGroep.naam}: kies je moment`)}
          {stapNaam === 'Keuzes' && tekst('keuzes_titel', 'Stel je programma samen')}
          {stapNaam === 'Controleren' && 'Controleer en verstuur'}
        </h2>

        {foutLijst.length > 0 && (
          <div className="melding melding--fout" role="alert" tabIndex={-1} ref={foutRef}>
            <p><strong>Nog {foutLijst.length === 1 ? 'één punt' : `${foutLijst.length} punten`} in orde brengen:</strong></p>
            <ul>
              {foutLijst.map(([veld, tekst]) => (
                <li key={veld}><a href={`#veld-${veld}`}>{tekst}</a></li>
              ))}
            </ul>
          </div>
        )}
        {melding && foutLijst.length === 0 && <div className="melding melding--waarschuwing" role="alert">{melding}</div>}

        {stapNaam === 'Gegevens' && (
          <>
            {leerling ? (
              <>
                <h3 className="groepstitel">Ouder of voogd</h3>
                <Tekstveld id="veld-email" label="E-mailadres" type="email" autoComplete="email" verplicht
                  waarde={f.email} onWijzig={(v) => wijzig('email', v)} fout={fouten.email}
                  hulp="Hierop ontvang je de bevestiging en praktische info." />
                <EmailVoorstel email={f.email} onKies={(v) => wijzig('email', v)} namen={[f.contactVoornaam, f.contactNaam, f.voornaam, f.naam]} />
                <div className="rij">
                  <Tekstveld id="veld-contactVoornaam" label="Voornaam" autoComplete="given-name" verplicht
                    waarde={f.contactVoornaam} onWijzig={(v) => wijzig('contactVoornaam', v)} fout={fouten.contactVoornaam} />
                  <Tekstveld id="veld-contactNaam" label="Naam" autoComplete="family-name"
                    waarde={f.contactNaam} onWijzig={(v) => wijzig('contactNaam', v)} />
                </div>
                <Tekstveld id="veld-telefoon" label="Telefoonnummer" type="tel" autoComplete="tel"
                  waarde={f.telefoon} onWijzig={(v) => wijzig('telefoon', v)} fout={fouten.telefoon}
                  hulp="Enkel om je te bereiken bij wijzigingen op de dag zelf." />

                <h3 className="groepstitel">Leerling</h3>
                <div className="rij">
                  <Tekstveld id="veld-voornaam" label="Voornaam leerling" verplicht autoComplete="off"
                    waarde={f.voornaam} onWijzig={(v) => wijzig('voornaam', v)} fout={fouten.voornaam} />
                  <Tekstveld id="veld-naam" label="Naam leerling" verplicht autoComplete="off"
                    waarde={f.naam} onWijzig={(v) => wijzig('naam', v)} fout={fouten.naam} />
                </div>
              </>
            ) : (
              <>
                <div className="rij">
                  <Tekstveld id="veld-voornaam" label="Voornaam" verplicht autoComplete="given-name"
                    waarde={f.voornaam} onWijzig={(v) => wijzig('voornaam', v)} fout={fouten.voornaam} />
                  <Tekstveld id="veld-naam" label="Naam" verplicht autoComplete="family-name"
                    waarde={f.naam} onWijzig={(v) => wijzig('naam', v)} fout={fouten.naam} />
                </div>
                <Tekstveld id="veld-email" label="E-mailadres" type="email" autoComplete="email" verplicht
                  waarde={f.email} onWijzig={(v) => wijzig('email', v)} fout={fouten.email} />
                <EmailVoorstel email={f.email} onKies={(v) => wijzig('email', v)} namen={[f.contactVoornaam, f.contactNaam, f.voornaam, f.naam]} />
                <Tekstveld id="veld-telefoon" label="Telefoonnummer" type="tel" autoComplete="tel"
                  waarde={f.telefoon} onWijzig={(v) => wijzig('telefoon', v)} fout={fouten.telefoon} />
                <Tekstveld id="veld-functie" label="Functie" autoComplete="organization-title"
                  waarde={f.functie} onWijzig={(v) => wijzig('functie', v)} />
              </>
            )}
            <SchoolKiezer label={schoolLabel} tekst={f.schoolTekst} fout={fouten.school}
              onWijzig={(tekst, id) => { wijzig('schoolTekst', tekst); wijzig('schoolId', id); setFouten((o) => ({ ...o, school: '' })); }} />
            {leerling && evenement.leerjaarOpties.length > 0 && (
              <Keuzerondjes id="veld-leerjaar" legende="Huidig leerjaar" naam="leerjaar" verplicht
                opties={evenement.leerjaarOpties.map((o) => ({ waarde: o, label: o }))}
                waarde={f.leerjaar} onWijzig={(v) => wijzig('leerjaar', v)} fout={fouten.leerjaar} />
            )}
            {evenement.doelgroepen.length > 0 && !naElkaar && (
              <Keuzerondjes id="veld-doelgroep" legende={tekst('doelgroep_vraag', leerling ? 'Ik wil info en proeflesjes voor' : 'Ik schrijf me in als')}
                naam="doelgroep" verplicht
                opties={evenement.doelgroepen.map((g) => ({ waarde: g.id, label: g.naam, beschrijving: g.beschrijving }))}
                waarde={f.doelgroepId} onWijzig={(v) => { wijzig('doelgroepId', v); wijzig('keuzes', {}); }} fout={fouten.doelgroep} />
            )}
            {/* Honeypot tegen spambots: onzichtbaar voor mensen en schermlezers */}
            <div className="honeypot" aria-hidden="true">
              <label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => wijzig('website', e.target.value)} /></label>
            </div>
          </>
        )}

        {stapNaam === 'Moment' && (
          <>
            {samen && (
              <p className="info">Dit moment geldt voor {evenement.doelgroepen.map((g) => g.naam).join(' en ')}. Daarna kies je per onderdeel het programma.</p>
            )}
            <MomentKiezer evenement={evenement} gekozen={f.dagdelen} fout={fouten.dagdelen} doelgroepId={f.doelgroepId}
              doelgroepIds={samen ? evenement.doelgroepen.map((g) => g.id) : undefined}
              toonSessiekeuzeInfo={samen ? evenement.doelgroepen.some((g) => g.sessiekeuze) : !doelgroep || doelgroep.sessiekeuze}
              onWijzig={(d) => { wijzig('dagdelen', d); setMelding(null); }} />
            {doelgroep?.personenModus === 'aantal' && (
              <AantalVeld id="veld-aantal" groep={doelgroep} waarde={f.aantal[doelgroep.id] ?? 0}
                onWijzig={(n) => setF((oud) => ({ ...oud, aantal: { ...oud.aantal, [doelgroep.id]: n } }))} />
            )}
          </>
        )}

        {stapNaam === 'Extra' && doelgroep && (
          <ExtraPersonen evenement={evenement} groep={doelgroep} personen={f.extra[doelgroep.id] ?? []}
            onWijzig={(l) => zetExtra(doelgroep.id, l)} fouten={fouten} leerling={leerling} />
        )}

        {stapNaam === 'Doelgroep' && stapGroep && (() => {
          const eigen = groepKeuze(stapGroep.id);
          const moment = momentVan(stapGroep.id);
          const blokken = keuzeBlokkenVoor(stapGroep, stapGroep.id, moment);
          return (
            <>
              {stappen.length > 2 && (
                <p className="info">
                  Je schrijft je in voor {evenement.doelgroepen.length} onderdelen na elkaar: {evenement.doelgroepen.map((g) => g.naam).join(', ')}.
                  Dit is onderdeel {stap - groepStart + 1} van {evenement.doelgroepen.length}.
                </p>
              )}
              {stapGroep.beschrijving && <p className="intro">{stapGroep.beschrijving}</p>}
              {!samen && (
                <MomentKiezer evenement={evenement} gekozen={eigen.dagdelen} fout={fouten.dagdelen} doelgroepId={stapGroep.id}
                  alGekozenBij={elders(stapGroep.id)}
                  toonSessiekeuzeInfo={stapGroep.sessiekeuze}
                  onWijzig={(d) => { zetGroep(stapGroep.id, { dagdelen: d }); setMelding(null); setFouten((o) => ({ ...o, dagdelen: '' })); }} />
              )}
              {samen && blokken.length === 0 && (stapGroep.personenModus ?? 'geen') === 'geen' && (
                <p className="info">Voor {stapGroep.naam} valt op dit moment niets te kiezen. Klik op Volgende.</p>
              )}
              {blokken.length > 0 && (
                <>
                  <p className="info">{tekst('keuzes_info', 'Een gekozen lesje kan je maar één keer volgen. Volzette onderdelen kan je niet meer kiezen.')}</p>
                  {evenement.dagen.flatMap((dag) =>
                    dag.dagdelen.filter((dd) => moment.includes(dd.id)).map((dd) => (
                      <SessieKiezer key={dd.id} dagNaam={dag.naam} dagdeel={dd} doelgroepId={stapGroep.id} geenKeuzeTekst={evenement.teksten?.geen_keuze}
                        sessiekeuze={dag.sessiekeuzeOpen && stapGroep.sessiekeuze}
                        keuzes={eigen.keuzes} fouten={fouten} volzetGemeld={volzetGemeld}
                        onKies={(tb, s) => { zetGroep(stapGroep.id, { keuzes: { ...eigen.keuzes, [tb]: s } }); setFouten((o) => ({ ...o, [tb]: '' })); setMelding(null); }} />
                    )),
                  )}
                </>
              )}
              {stapGroep.personenModus === 'aantal' && (
                <AantalVeld id={`veld-aantal-${stapGroep.id}`} groep={stapGroep} waarde={f.aantal[stapGroep.id] ?? 0}
                  onWijzig={(n) => setF((oud) => ({ ...oud, aantal: { ...oud.aantal, [stapGroep.id]: n } }))} />
              )}
              {stapGroep.personenModus === 'extra' && (
                <ExtraPersonen evenement={evenement} groep={stapGroep} personen={f.extra[stapGroep.id] ?? []}
                  onWijzig={(l) => zetExtra(stapGroep.id, l)} fouten={fouten} leerling={leerling} />
              )}
            </>
          );
        })()}

        {stapNaam === 'Keuzes' && (
          <>
            <p className="info">{tekst('keuzes_info', 'Een gekozen lesje kan je maar één keer volgen. Volzette onderdelen kan je niet meer kiezen.')}</p>
            {evenement.dagen.flatMap((dag) =>
              dag.dagdelen.filter((dd) => f.dagdelen.includes(dd.id)).map((dd) => (
                <SessieKiezer key={dd.id} dagNaam={dag.naam} dagdeel={dd} doelgroepId={f.doelgroepId} geenKeuzeTekst={evenement.teksten?.geen_keuze}
                  sessiekeuze={dag.sessiekeuzeOpen && (!doelgroep || doelgroep.sessiekeuze)}
                  keuzes={f.keuzes} fouten={fouten} volzetGemeld={volzetGemeld}
                  onKies={(tb, s) => { wijzig('keuzes', { ...f.keuzes, [tb]: s }); setFouten((o) => ({ ...o, [tb]: '' })); setMelding(null); }} />
              )),
            )}
          </>
        )}

        {stapNaam === 'Controleren' && (
          <>
            <dl className="samenvatting">
              {leerling && <><dt>Ouder of voogd</dt><dd>{[f.contactVoornaam, f.contactNaam].filter(Boolean).join(' ')}</dd></>}
              <dt>E-mailadres</dt><dd>{f.email}</dd>
              {f.telefoon && <><dt>Telefoon</dt><dd>{f.telefoon}</dd></>}
              <dt>{leerling ? 'Leerling' : 'Naam'}</dt><dd>{f.voornaam} {f.naam}</dd>
              <dt>{schoolLabel}</dt><dd>{f.schoolTekst}</dd>
              {f.leerjaar && <><dt>Leerjaar</dt><dd>{f.leerjaar}</dd></>}
              {doelgroep && !naElkaar && <><dt>Keuze</dt><dd>{doelgroep.naam}</dd></>}
            </dl>
            <button type="button" className="link-knop" onClick={() => gaNaar('Gegevens')}>Gegevens wijzigen</button>
            <h3 className="groepstitel">Je programma</h3>
            {naElkaar ? (
              evenement.doelgroepen.map((g, i) => {
                const eigen = groepKeuze(g.id);
                const p = programmaVan(g, g.id, momentVan(g.id), eigen.keuzes);
                return (
                  <div key={g.id}>
                    <h4 className="groepstitel">{g.naam}</h4>
                    <Overzicht momenten={p.momenten} keuzes={p.keuzes} />
                    {samen && i === 0 && <button type="button" className="link-knop" onClick={() => setStap(1)}>Moment wijzigen</button>}
                    <button type="button" className="link-knop" onClick={() => setStap(i + groepStart)}>{samen ? 'Keuzes wijzigen' : 'Moment of keuzes wijzigen'}</button>
                  </div>
                );
              })
            ) : (
              <>
                <Overzicht momenten={gewoonProgramma.momenten} keuzes={gewoonProgramma.keuzes} />
                <button type="button" className="link-knop" onClick={() => gaNaar('Moment')}>Moment of keuzes wijzigen</button>
              </>
            )}

            {(naElkaar ? evenement.doelgroepen : doelgroep ? [doelgroep] : []).map((g) => {
              const n = g.personenModus === 'aantal' ? f.aantal[g.id] ?? 0 : 0;
              const lijst = g.personenModus === 'extra' ? f.extra[g.id] ?? [] : [];
              if (n === 0 && lijst.length === 0) return null;
              return (
                <div key={`pers-${g.id}`}>
                  {n > 0 && <p>Extra bezoekers{naElkaar ? ` bij ${g.naam}` : ''}: <strong>{n}</strong></p>}
                  {lijst.map((p, i) => {
                    const pr = programmaVan(g, g.id, p.dagdelen, p.keuzes);
                    return (
                      <div key={i}>
                        <h4 className="groepstitel">{p.voornaam} {p.naam}</h4>
                        <Overzicht momenten={pr.momenten} keuzes={pr.keuzes} />
                      </div>
                    );
                  })}
                </div>
              );
            })}
            <Tekstveld id="veld-opmerkingen" label="Opmerkingen of vragen" meerregelig
              waarde={f.opmerkingen} onWijzig={(v) => wijzig('opmerkingen', v)}
              hulp="Bijvoorbeeld als je kind extra ondersteuning nodig heeft. Vermeld geen medische details." />

            <div className={`veld vinkje${fouten.privacy ? ' veld--fout' : ''}`} id="veld-privacy">
              <details className="privacy">
                <summary>Hoe gaan we om met je gegevens?</summary>
                <p>{evenement.privacyTekst ?? `Je gegevens worden enkel gebruikt voor de organisatie van ${evenement.titel} en ${evenement.bewaartermijnDagen} dagen na afloop verwijderd.`}</p>
              </details>
              <label>
                <input type="checkbox" checked={f.privacy} onChange={(e) => wijzig('privacy', e.target.checked)}
                  aria-invalid={fouten.privacy ? true : undefined} aria-describedby={fouten.privacy ? 'privacy-fout' : undefined} />
                <span>{tekst('privacy_akkoord', 'Ik heb gelezen hoe mijn gegevens verwerkt worden en ga hiermee akkoord.')} <span className="verplicht" aria-hidden="true">*</span></span>
              </label>
              {fouten.privacy && <p className="foutmelding" id="privacy-fout">{fouten.privacy}</p>}
            </div>
            <Turnstile onToken={setTurnstileToken} />
          </>
        )}

        <div className="knoppen">
          {stap > 0 && (
            <button type="button" className="knop knop--secundair" onClick={() => { setFouten({}); setMelding(null); setStap((s) => s - 1); }}>
              Vorige
            </button>
          )}
          <button type="submit" className="knop" disabled={bezig || (stapNaam === 'Controleren' && !!TURNSTILE_SITEKEY && !turnstileToken)}>
            {stapNaam === 'Controleren' ? (bezig ? 'Bezig met versturen…' : 'Inschrijving versturen') : 'Volgende'}
          </button>
        </div>
      </form>

      {evenement.contactEmail && (
        <footer className="voet">
          Hulp nodig bij het inschrijven? Mail naar <a href={`mailto:${evenement.contactEmail}`}>{evenement.contactEmail}</a>
          {' '}of vraag het aan het secretariaat – we schrijven je graag in.
        </footer>
      )}
    </main>
  );
}
