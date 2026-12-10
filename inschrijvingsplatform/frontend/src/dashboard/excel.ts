/**
 * Minimale .xlsx-schrijver (Office Open XML in een ZIP zonder compressie), zodat de rapporten
 * als echt Excel-bestand met meerdere tabbladen te downloaden zijn zonder extra bibliotheek.
 * Ondersteunt tekst, getallen, vette koppen en kolombreedtes, en voor opgemaakte overzichten ook
 * lettertype, kleuren, randen, samengevoegde cellen, vaste koprijen en een liggende afdruk.
 */

export type Rand = 'dun' | 'dik';

/** Opmaak van één cel. Kleuren als 'RRGGBB' (zonder #). */
export interface Stijl {
  vet?: boolean;
  cursief?: boolean;
  grootte?: number;
  lettertype?: string;
  kleur?: string;
  vul?: string;
  rand?: { links?: Rand; rechts?: Rand; boven?: Rand; onder?: Rand };
  uitlijning?: 'links' | 'midden' | 'rechts';
  verticaal?: 'boven' | 'midden';
}

export type Cel = string | number | null | undefined | { v: string | number | null | undefined; vet?: boolean; stijl?: Stijl };

export interface Blad {
  naam: string;
  rijen: Cel[][];
  breedtes?: number[];
  /** Samengevoegde cellen, bv. 'A4:E4'. */
  samenvoegen?: string[];
  /** Zoveel rijen bovenaan blijven staan bij scrollen en komen op elke afgedrukte pagina terug. */
  vasteRijen?: number;
  /** Rasterlijnen van Excel verbergen (de cellen hebben zelf randen). */
  zonderRaster?: boolean;
  /** Liggend afdrukken, op één pagina breed. */
  liggend?: boolean;
}

// ---------------------------------------------------------------------------
// Stijlen: elke unieke opmaak krijgt één regel in styles.xml
// ---------------------------------------------------------------------------
const RANDKLEUR: Record<Rand, string> = { dun: '9AA5B1', dik: '44546A' };
const RANDSTIJL: Record<Rand, string> = { dun: 'thin', dik: 'medium' };
const HORIZONTAAL = { links: 'left', midden: 'center', rechts: 'right' } as const;
const VERTICAAL = { boven: 'top', midden: 'center' } as const;

class Stijlen {
  // Vaste eerste regels: dezelfde als vroeger, zodat s="1" (vet) blijft kloppen.
  fonts = ['<font><sz val="11"/><name val="Calibri"/></font>', '<font><b/><sz val="11"/><name val="Calibri"/></font>'];
  fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  xfs = ['<xf fontId="0"/>', '<xf fontId="1" applyFont="1"/>'];

  private id(lijst: string[], xml: string) {
    const i = lijst.indexOf(xml);
    return i >= 0 ? i : lijst.push(xml) - 1;
  }

  /** Het nummer voor s="…" van een cel. */
  van(vet: boolean | undefined, s: Stijl | undefined): number {
    if (!s) return vet ? 1 : 0;
    const font = `<font>${vet || s.vet ? '<b/>' : ''}${s.cursief ? '<i/>' : ''}<sz val="${s.grootte ?? 11}"/>${s.kleur ? `<color rgb="FF${s.kleur}"/>` : ''}<name val="${esc(s.lettertype ?? 'Calibri')}"/></font>`;
    const fill = s.vul ? `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.vul}"/><bgColor indexed="64"/></patternFill></fill>` : null;
    const kant = (naam: string, r?: Rand) => (r ? `<${naam} style="${RANDSTIJL[r]}"><color rgb="FF${RANDKLEUR[r]}"/></${naam}>` : `<${naam}/>`);
    const border = s.rand
      ? `<border>${kant('left', s.rand.links)}${kant('right', s.rand.rechts)}${kant('top', s.rand.boven)}${kant('bottom', s.rand.onder)}<diagonal/></border>`
      : null;
    const fontId = this.id(this.fonts, font);
    const fillId = fill ? this.id(this.fills, fill) : 0;
    const borderId = border ? this.id(this.borders, border) : 0;
    const uitlijning = s.uitlijning || s.verticaal
      ? `<alignment${s.uitlijning ? ` horizontal="${HORIZONTAAL[s.uitlijning]}"` : ''}${s.verticaal ? ` vertical="${VERTICAAL[s.verticaal]}"` : ''}/>`
      : '';
    const xf = `<xf fontId="${fontId}" fillId="${fillId}" borderId="${borderId}" applyFont="1"${fill ? ' applyFill="1"' : ''}${border ? ' applyBorder="1"' : ''}${uitlijning ? ' applyAlignment="1">' + uitlijning + '</xf>' : '/>'}`;
    return this.id(this.xfs, xf);
  }

  xml(ns: string) {
    const lijst = (tag: string, items: string[]) => `<${tag} count="${items.length}">${items.join('')}</${tag}>`;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="${ns}/spreadsheetml/2006/main">${lijst('fonts', this.fonts)}${lijst('fills', this.fills)}${lijst('borders', this.borders)}<cellStyleXfs count="1"><xf/></cellStyleXfs>${lijst('cellXfs', this.xfs)}<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

function kolom(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

function bladXml(b: Blad, stijlen: Stijlen): string {
  const rijen = b.rijen
    .map((rij, r) => {
      const cellen = rij
        .map((c, k) => {
          const { v, vet, stijl } = c !== null && typeof c === 'object' ? c : { v: c, vet: false, stijl: undefined };
          const leeg = v === null || v === undefined || v === '';
          // Een lege cel met opmaak (kleur, rand) moet er wel staan.
          if (leeg && !stijl) return '';
          const ref = `${kolom(k)}${r + 1}`;
          const s = stijlen.van(vet, stijl);
          const attr = s ? ` s="${s}"` : '';
          if (leeg) return `<c r="${ref}"${attr}/>`;
          if (typeof v === 'number') return `<c r="${ref}"${attr}><v>${v}</v></c>`;
          return `<c r="${ref}"${attr} t="inlineStr"><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cellen}</row>`;
    })
    .join('');
  const cols = b.breedtes?.length
    ? `<cols>${b.breedtes.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    : '';
  // Volgorde volgens het schema: sheetPr, sheetViews, cols, sheetData, mergeCells, pageMargins, pageSetup.
  const sheetPr = b.liggend ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : '';
  const pane = b.vasteRijen
    ? `<pane ySplit="${b.vasteRijen}" topLeftCell="A${b.vasteRijen + 1}" activePane="bottomLeft" state="frozen"/>`
    : '';
  const views = pane || b.zonderRaster
    ? `<sheetViews><sheetView workbookViewId="0"${b.zonderRaster ? ' showGridLines="0"' : ''}>${pane}</sheetView></sheetViews>`
    : '';
  const merges = b.samenvoegen?.length
    ? `<mergeCells count="${b.samenvoegen.length}">${b.samenvoegen.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
    : '';
  const pagina = b.liggend
    ? '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/>'
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sheetPr}${views}${cols}<sheetData>${rijen}</sheetData>${merges}${pagina}</worksheet>`;
}

/** Celverwijzing zoals in Excel: (rij 0, kolom 0) → A1. */
export const celRef = (rij: number, kol: number) => `${kolom(kol)}${rij + 1}`;

/** Tabbladnamen: max. 31 tekens, zonder []:*?/\ en uniek. */
function bladNamen(namen: string[]): string[] {
  const gebruikt = new Set<string>();
  return namen.map((n) => {
    const basis = (n.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Blad').slice(0, 31);
    let naam = basis;
    for (let i = 2; gebruikt.has(naam.toLowerCase()); i++) naam = `${basis.slice(0, 31 - String(i).length - 1)} ${i}`;
    gebruikt.add(naam.toLowerCase());
    return naam;
  });
}

// ---------------------------------------------------------------------------
// ZIP (enkel 'stored', dus zonder compressie)
// ---------------------------------------------------------------------------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of data) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(bestanden: { naam: string; inhoud: string }[]): Blob {
  const enc = new TextEncoder();
  const nu = new Date();
  const tijd = (nu.getHours() << 11) | (nu.getMinutes() << 5) | (nu.getSeconds() >> 1);
  const datum = ((nu.getFullYear() - 1980) << 9) | ((nu.getMonth() + 1) << 5) | nu.getDate();
  const delen: Uint8Array[] = [];
  const centraal: Uint8Array[] = [];
  let positie = 0;
  for (const b of bestanden) {
    const naam = enc.encode(b.naam);
    const data = enc.encode(b.inhoud);
    const crc = crc32(data);
    const kop = new DataView(new ArrayBuffer(30));
    kop.setUint32(0, 0x04034b50, true);
    kop.setUint16(4, 20, true);
    kop.setUint16(6, 0x0800, true); // UTF-8-namen
    kop.setUint16(10, tijd, true);
    kop.setUint16(12, datum, true);
    kop.setUint32(14, crc, true);
    kop.setUint32(18, data.length, true);
    kop.setUint32(22, data.length, true);
    kop.setUint16(26, naam.length, true);
    delen.push(new Uint8Array(kop.buffer), naam, data);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(12, tijd, true);
    c.setUint16(14, datum, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true);
    c.setUint32(24, data.length, true);
    c.setUint16(28, naam.length, true);
    c.setUint32(42, positie, true);
    centraal.push(new Uint8Array(c.buffer), naam);
    positie += 30 + naam.length + data.length;
  }
  const grootte = centraal.reduce((n, d) => n + d.length, 0);
  const eind = new DataView(new ArrayBuffer(22));
  eind.setUint32(0, 0x06054b50, true);
  eind.setUint16(8, bestanden.length, true);
  eind.setUint16(10, bestanden.length, true);
  eind.setUint32(12, grootte, true);
  eind.setUint32(16, positie, true);
  return new Blob([...delen, ...centraal, new Uint8Array(eind.buffer)] as BlobPart[], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export function maakXlsx(bladen: Blad[]): Blob {
  const namen = bladNamen(bladen.map((b) => b.naam));
  const ns = 'http://schemas.openxmlformats.org';
  // Eerst de bladen: die vullen de lijst met stijlen.
  const stijlen = new Stijlen();
  const bladXmls = bladen.map((b) => bladXml(b, stijlen));
  // Vaste koprijen ook bovenaan elke afgedrukte pagina.
  const titels = bladen
    .map((b, i) => (b.vasteRijen ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${esc(namen[i].replace(/'/g, "''"))}'!$1:$${b.vasteRijen}</definedName>` : ''))
    .join('');
  const bestanden = [
    {
      naam: '[Content_Types].xml',
      inhoud: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${bladen
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`,
    },
    {
      naam: '_rels/.rels',
      inhoud: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${ns}/package/2006/relationships"><Relationship Id="rId1" Type="${ns}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    },
    {
      naam: 'xl/workbook.xml',
      inhoud: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="${ns}/spreadsheetml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"><sheets>${namen
        .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets>${titels ? `<definedNames>${titels}</definedNames>` : ''}</workbook>`,
    },
    {
      naam: 'xl/_rels/workbook.xml.rels',
      inhoud: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="${ns}/package/2006/relationships">${bladen
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="${ns}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${bladen.length + 1}" Type="${ns}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    },
    {
      naam: 'xl/styles.xml',
      inhoud: stijlen.xml(ns),
    },
    ...bladXmls.map((inhoud, i) => ({ naam: `xl/worksheets/sheet${i + 1}.xml`, inhoud })),
  ];
  return zip(bestanden);
}

export function download(blob: Blob, bestandsnaam: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = bestandsnaam;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
