import { celRef, maakXlsx, type Cel, type Stijl } from './excel';

/**
 * Export van het programma uit de instellingen (tabblad-onafhankelijk), in drie vormen:
 *  - overzicht als Excel: per moment (dag + dagdeel) een kolomblok naast elkaar, per doelgroep een blok
 *    eronder, met een kleur per dag, een tint per tijdsblok en randen;
 *  - hetzelfde overzicht als CSV (zonder opmaak);
 *  - een platte lijst als CSV, één rij per sessie, om te filteren en te sorteren.
 *
 * Welke tijdsblokken een doelgroep krijgt, volgt dezelfde regel als het formulier
 * (backend/src/modules/evenementen/doelgroepmomenten.ts): modus 'eigen' met een selectie, 'volgt' een andere
 * doelgroep (één stap), anders alles. Een sessie met een eigen doelgroep staat enkel bij die doelgroep.
 */

type Rij = Record<string, any>;

export interface ExportSessie {
  titel: string;
  leerkracht: string;
  lokaal: string;
  max: number | null;
  kleur: string;
}

export interface ExportBlok {
  sleutel: string;
  naam: string;
  van: string;
  tot: string;
  type: 'keuze' | 'programma';
  sessies: ExportSessie[];
}

export interface ExportKolom {
  dagNr: number;
  dagNaam: string;
  datum: string;
  dagdeel: string;
  van: string;
  tot: string;
}

export interface ExportGroep {
  /** null = het evenement heeft geen doelgroepen. */
  naam: string | null;
  /** Per kolom de tijdsblokken van deze doelgroep; leeg = geen programma op dat moment. */
  perKolom: ExportBlok[][];
}

export interface Programma {
  titel: string;
  slug: string;
  kolommen: ExportKolom[];
  groepen: ExportGroep[];
}

export const IEDEREEN = '(voor iedereen)';
const GEEN_SESSIES = '(nog geen sessies)';

const lokaalVan = (l: Rij | undefined) => (l ? (l.lokaal && l.lokaal !== l.naam ? `${l.naam} – ${l.lokaal}` : String(l.naam ?? '')) : '');
const actief = (r: Rij) => r.status !== 'geannuleerd';

/** Per doelgroep: welke dagdelen en tijdsblokken ze krijgt (null = alles). */
function bereik(data: Rij) {
  const groepen = (data.doelgroepen ?? []) as Rij[];
  const gekozen = (data.doelgroepMomenten ?? {}) as Record<string, { dagdelen: string[]; tijdsblokken: string[] }>;
  const eigen = (id: string) => {
    const g = gekozen[id];
    return {
      dagdelen: g?.dagdelen?.length ? new Set(g.dagdelen) : null,
      tijdsblokken: g?.tijdsblokken?.length ? new Set(g.tijdsblokken) : null,
    };
  };
  const alles = { dagdelen: null, tijdsblokken: null };
  return new Map(
    groepen.map((g) => {
      const doel = groepen.find((x) => x.doelgroep_id === g.volgt_doelgroep_id);
      const b = g.momenten_modus === 'eigen' ? eigen(g.doelgroep_id)
        : g.momenten_modus === 'volgt' && doel?.momenten_modus === 'eigen' ? eigen(doel.doelgroep_id)
        : alles;
      return [String(g.doelgroep_id), b];
    }),
  );
}

/** Zet de antwoorden van GET …/instellingen om in het programma voor de export. */
export function programmaUit(data: Rij): Programma {
  const lokalen = new Map(((data.locaties ?? []) as Rij[]).map((l) => [l.locatie_id, l]));
  const groepen = (data.doelgroepen ?? []) as Rij[];
  const perGroep = bereik(data);

  const kolommen: ExportKolom[] = [];
  const dagdelen: Rij[] = [];
  ((data.dagen ?? []) as Rij[]).filter(actief).forEach((dag, i) => {
    for (const dd of ((dag.dagdelen ?? []) as Rij[]).filter(actief)) {
      kolommen.push({ dagNr: i + 1, dagNaam: String(dag.naam ?? ''), datum: String(dag.datum ?? ''), dagdeel: String(dd.naam ?? ''), van: dd.start_uur ?? '', tot: dd.eind_uur ?? '' });
      dagdelen.push(dd);
    }
  });

  const blokkenVoor = (dd: Rij, groepId: string | null): ExportBlok[] => {
    const b = groepId ? perGroep.get(groepId) : undefined;
    if (b?.dagdelen && !b.dagdelen.has(dd.dagdeel_id)) return [];
    const teller = new Map<string, number>();
    return ((dd.tijdsblokken ?? []) as Rij[])
      .filter((t) => !b?.tijdsblokken || b.tijdsblokken.has(t.tijdsblok_id))
      .map((t) => {
        const naam = String(t.naam ?? '') + (t.zichtbaar === 0 ? ' (verborgen)' : '');
        const n = (teller.get(naam) ?? 0) + 1;
        teller.set(naam, n);
        const sessies = ((t.sessies ?? []) as Rij[])
          .filter((s) => actief(s) && (!groepId || !s.doelgroep_id || s.doelgroep_id === groepId))
          .map((s) => ({
            titel: String(s.titel ?? '') + (s.zichtbaar === 0 ? ' (verborgen)' : ''),
            leerkracht: String(s.lesgever ?? ''),
            lokaal: lokaalVan(lokalen.get(s.locatie_id)),
            max: s.capaciteit ?? null,
            kleur: String(s.kleur ?? ''),
          }));
        return { sleutel: `${naam}#${n}`, naam, van: t.start_uur ?? '', tot: t.eind_uur ?? '', type: t.type === 'programma' ? 'programma' : 'keuze', sessies } as ExportBlok;
      });
  };

  const lijst = groepen.length ? groepen.map((g) => ({ id: String(g.doelgroep_id), naam: String(g.naam) as string | null })) : [{ id: null, naam: null }];
  return {
    titel: String(data.evenement?.titel ?? ''),
    slug: String(data.evenement?.slug ?? 'programma'),
    kolommen,
    groepen: lijst.map((g) => ({ naam: g.naam, perKolom: dagdelen.map((dd) => blokkenVoor(dd, g.id)) })),
  };
}

/** De sessies zoals ze in het overzicht staan: een programma zonder sessies wordt "(voor iedereen)". */
function regelsVan(b: ExportBlok): ExportSessie[] {
  if (b.sessies.length) return b.sessies;
  return [{ titel: b.type === 'programma' ? IEDEREEN : GEEN_SESSIES, leerkracht: '', lokaal: '', max: null, kleur: '' }];
}

/** Tijdsblokken met dezelfde naam op dezelfde rij, in de volgorde van de dag (zoals Infosessie 1 naast Infosessie 1). */
function rijVolgorde(perKolom: ExportBlok[][]): string[] {
  const volgorde: string[] = [];
  for (const blokken of perKolom) {
    let plek = 0;
    for (const b of blokken) {
      const i = volgorde.indexOf(b.sleutel);
      if (i >= 0) plek = i + 1;
      else volgorde.splice(plek++, 0, b.sleutel);
    }
  }
  return volgorde;
}

// ---------------------------------------------------------------------------
// Overzicht: één raster, als Excel (met opmaak) of als CSV (enkel de waarden)
// ---------------------------------------------------------------------------
export const KOLOMMEN = ['Moment', 'Sessie', 'Leerkracht', 'Lokaal', 'Max.'];
const N = KOLOMMEN.length;
const BREEDTES = [26, 26, 18, 14, 7];

/** Per dag een kleur voor de kop en twee tinten die per tijdsblok afwisselen. */
const KLEUREN: [string, string, string][] = [
  ['1D4F91', 'DCE6F2', 'EEF3F9'],
  ['2E7D32', 'DDEEDD', 'EFF7EF'],
  ['B45F06', 'F9E5D0', 'FCF2E8'],
  ['6A1B9A', 'E8DAF0', 'F4EDF8'],
  ['00796B', 'D3ECE9', 'E9F5F4'],
];
const LETTER = 'Arial';
const stijl = (s: Stijl): Stijl => ({ lettertype: LETTER, grootte: 10, ...s });

const langeDatum = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  if (isNaN(d.getTime())) return iso;
  const s = d.toLocaleDateString('nl-BE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const uren = (van: string, tot: string) => (van || tot ? `${van}–${tot}` : '');

export interface Raster {
  rijen: Cel[][];
  samenvoegen: string[];
  breedtes: number[];
  /** Rijen met de titel en de koppen: blijven staan en komen op elke pagina terug. */
  kopRijen: number;
}

export function overzichtRaster(p: Programma): Raster {
  const breedte = Math.max(1, p.kolommen.length * (N + 1) - 1);
  const rijen: Cel[][] = [];
  const samenvoegen: string[] = [];
  const rij = () => {
    const r: Cel[] = Array(breedte).fill(null);
    rijen.push(r);
    return r;
  };
  const voeg = (r: number, k1: number, r2: number, k2: number) => {
    if (r2 > r || k2 > k1) samenvoegen.push(`${celRef(r, k1)}:${celRef(r2, k2)}`);
  };
  const start = (c: number) => c * (N + 1);
  const kleur = (c: number) => KLEUREN[(p.kolommen[c].dagNr - 1) % KLEUREN.length];

  rij()[0] = { v: `Programma ${p.titel}`.trim(), stijl: stijl({ vet: true, grootte: 14 }) };
  voeg(0, 0, 0, Math.min(breedte - 1, N - 1));
  rij();

  // Kop per moment: dag, datum, dagdeel in de dagkleur, dan de kolomtitels
  const kop = [rij(), rij(), rij(), rij()];
  p.kolommen.forEach((k, c) => {
    const [basis] = kleur(c);
    const teksten: [string, Stijl][] = [
      [`Dag ${k.dagNr}`, { vet: true, grootte: 12 }],
      [langeDatum(k.datum), { vet: true }],
      [`${k.dagdeel} ${uren(k.van, k.tot)}`.trim(), {}],
    ];
    teksten.forEach(([tekst, s], i) => {
      for (let j = 0; j < N; j++) kop[i][start(c) + j] = { v: j === 0 ? tekst : null, stijl: stijl({ ...s, kleur: 'FFFFFF', vul: basis, uitlijning: 'midden' }) };
      voeg(rijen.length - 4 + i, start(c), rijen.length - 4 + i, start(c) + N - 1);
    });
    KOLOMMEN.forEach((t, j) => {
      kop[3][start(c) + j] = {
        v: t,
        stijl: stijl({ vet: true, vul: 'D9D9D9', uitlijning: t === 'Max.' ? 'midden' : 'links', rand: { links: 'dun', rechts: 'dun', boven: 'dun', onder: 'dun' } }),
      };
    });
  });
  const kopRijen = rijen.length;

  for (const g of p.groepen) {
    rij();
    if (g.naam) {
      const r = rij();
      for (let j = 0; j < breedte; j++) r[j] = { v: j === 0 ? g.naam.toUpperCase() : null, stijl: stijl({ vet: true, grootte: 11, kleur: 'FFFFFF', vul: '44546A' }) };
      voeg(rijen.length - 1, 0, rijen.length - 1, breedte - 1);
    }
    const volgorde = rijVolgorde(g.perKolom);
    const hoogtes = volgorde.map((s) => Math.max(1, ...g.perKolom.map((bl) => {
      const b = bl.find((x) => x.sleutel === s);
      return b ? regelsVan(b).length : 1;
    })));
    const totaal = hoogtes.reduce((a, b) => a + b, 0);
    const eerste = rijen.length;
    for (let i = 0; i < Math.max(totaal, 1); i++) rij();

    g.perKolom.forEach((blokken, c) => {
      const [, tint1, tint2] = kleur(c);
      if (!blokken.length) {
        const hoog = Math.max(totaal, 1);
        for (let i = 0; i < hoog; i++)
          for (let j = 0; j < N; j++)
            rijen[eerste + i][start(c) + j] = {
              v: i === 0 && j === 0 ? `Geen programma${g.naam ? ` voor ${g.naam}` : ''}` : null,
              stijl: stijl({ cursief: true, kleur: '7F7F7F', vul: 'F2F2F2', uitlijning: 'midden', verticaal: 'midden', rand: { links: 'dik', rechts: 'dik', boven: 'dik', onder: 'dik' } }),
            };
        voeg(eerste, start(c), eerste + hoog - 1, start(c) + N - 1);
        return;
      }
      let r = eerste;
      let nr = 0;
      volgorde.forEach((sleutel, v) => {
        const b = blokken.find((x) => x.sleutel === sleutel);
        if (b) {
          const tint = nr++ % 2 ? tint2 : tint1;
          const regels = regelsVan(b);
          for (let i = 0; i < hoogtes[v]; i++) {
            const s = regels[i];
            const waarden: (string | number | null)[] = [i === 0 ? `${uren(b.van, b.tot)} ${b.naam}`.trim() : null, s?.titel ?? null, s?.leerkracht ?? null, s?.lokaal ?? null, s?.max ?? null];
            waarden.forEach((w, j) => {
              rijen[r + i][start(c) + j] = {
                v: w,
                stijl: stijl({
                  vet: j === 0,
                  cursief: s?.titel === IEDEREEN || s?.titel === GEEN_SESSIES,
                  vul: tint,
                  uitlijning: j === N - 1 ? 'midden' : 'links',
                  verticaal: 'boven',
                  rand: { links: j === 0 ? 'dik' : 'dun', rechts: j === N - 1 ? 'dik' : 'dun', boven: i === 0 ? 'dik' : 'dun', onder: i === hoogtes[v] - 1 ? 'dik' : 'dun' },
                }),
              };
            });
          }
        }
        r += hoogtes[v];
      });
    });
  }

  const breedtes = Array.from({ length: breedte }, (_, i) => (i % (N + 1) === N ? 3 : BREEDTES[i % (N + 1)]));
  return { rijen, samenvoegen, breedtes, kopRijen };
}

export function overzichtXlsx(p: Programma): Blob {
  const r = overzichtRaster(p);
  return maakXlsx([{ naam: 'Programma', rijen: r.rijen, breedtes: r.breedtes, samenvoegen: r.samenvoegen, vasteRijen: r.kopRijen, zonderRaster: true, liggend: true }]);
}

// ---------------------------------------------------------------------------
// CSV: puntkomma's (Excel in het Nederlands), UTF-8 met BOM zodat é en – goed staan
// ---------------------------------------------------------------------------
const csvVeld = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const csvTekst = (rijen: unknown[][]) => '﻿' + rijen.map((r) => r.map(csvVeld).join(';')).join('\r\n') + '\r\n';
const waarde = (c: Cel) => (c !== null && typeof c === 'object' ? c.v : c);

export function overzichtCsv(p: Programma): string {
  return csvTekst(overzichtRaster(p).rijen.map((r) => r.map(waarde)));
}

const korteDatum = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : iso);

export const LIJST_KOLOMMEN = ['Dag', 'Datum', 'Moment', 'Van', 'Tot', 'Doelgroep', 'Tijdsblok', 'Type', 'Sessie', 'Leerkracht', 'Lokaal', 'Max. deelnemers', 'Kleur'];

export function lijstCsv(p: Programma): string {
  const rijen: unknown[][] = [LIJST_KOLOMMEN];
  p.kolommen.forEach((k, c) => {
    for (const g of p.groepen)
      for (const b of g.perKolom[c])
        for (const s of regelsVan(b))
          rijen.push([`Dag ${k.dagNr}`, korteDatum(k.datum), k.dagdeel, b.van, b.tot, g.naam ?? '', b.naam, b.type === 'programma' ? 'Programma' : 'Keuze', s.titel, s.leerkracht, s.lokaal, s.max ?? '', s.kleur]);
  });
  return csvTekst(rijen);
}

export const csvBlob = (tekst: string) => new Blob([tekst], { type: 'text/csv;charset=utf-8' });
