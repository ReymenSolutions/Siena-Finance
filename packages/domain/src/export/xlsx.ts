import { strToU8, zipSync } from 'fflate';

/**
 * Minimal, dependency-free .xlsx writer (SpreadsheetML in a zip, via fflate). Enough for Siena's reports: styled
 * cells, widths, frozen header, filters, merged banners and print setup. Strings are written inline.
 */
export type XlsxStyle = 'title' | 'subtitle' | 'header' | 'text' | 'wrap' | 'money' | 'date' | 'qty' | 'percent' | 'label' | 'section' | 'total' | 'totalLabel' | 'note';

export interface XlsxCell {
  readonly v: string | number | null;
  readonly s?: XlsxStyle;
}

export interface XlsxSheet {
  readonly name: string;
  readonly widths: readonly number[];
  readonly rows: readonly (readonly (XlsxCell | string | number | null)[])[];
  /** Rows (from the top) and columns kept visible while scrolling. */
  readonly freeze?: { readonly rows: number; readonly cols?: number };
  /** 0-based row of the header over which to put the filter; covers the table below it. */
  readonly filterRow?: number;
  readonly merges?: readonly string[];
  readonly tab?: string;
  readonly grid?: boolean;
  readonly landscape?: boolean;
}

const LIME = 'FFB8F23A';
const INK = 'FF14181A';
const MUTED = 'FF6B7378';
const LINE = 'FFDDE2E5';
const BAND = 'FFF4F8EA';

const MONEY = '#,##0.00;[Red]-#,##0.00';
const QTY = '#,##0.########';

/** Order matters: the index in this list is the style id used by the cells. */
const STYLES: readonly XlsxStyle[] = ['title', 'subtitle', 'header', 'text', 'wrap', 'money', 'date', 'qty', 'percent', 'label', 'section', 'total', 'totalLabel', 'note'];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Drops the characters XML 1.0 forbids (control codes other than tab, newline and return). */
const clean = (s: string) =>
  Array.from(s)
    .filter((ch) => {
      const c = ch.codePointAt(0)!;
      return c === 9 || c === 10 || c === 13 || (c >= 32 && c !== 0xfffe && c !== 0xffff);
    })
    .join('');

export function columnName(i: number): string {
  let n = i + 1;
  let out = '';
  while (n > 0) {
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function stylesXml(): string {
  const fonts = [
    '<font><sz val="10"/><color rgb="' + INK + '"/><name val="Calibri"/></font>', // 0 normal
    '<font><b/><sz val="18"/><color rgb="' + INK + '"/><name val="Calibri"/></font>', // 1 title
    '<font><sz val="10"/><i/><color rgb="' + MUTED + '"/><name val="Calibri"/></font>', // 2 muted
    '<font><b/><sz val="10"/><color rgb="' + INK + '"/><name val="Calibri"/></font>', // 3 bold
    '<font><b/><sz val="12"/><color rgb="' + INK + '"/><name val="Calibri"/></font>', // 4 section
  ];
  const fills = [
    '<fill><patternFill patternType="none"/></fill>',
    '<fill><patternFill patternType="gray125"/></fill>',
    `<fill><patternFill patternType="solid"><fgColor rgb="${LIME}"/><bgColor indexed="64"/></patternFill></fill>`, // 2 lime
    `<fill><patternFill patternType="solid"><fgColor rgb="${BAND}"/><bgColor indexed="64"/></patternFill></fill>`, // 3 band
  ];
  const side = (n: string) => `<${n} style="thin"><color rgb="${LINE}"/></${n}>`;
  const borders = [
    '<border><left/><right/><top/><bottom/><diagonal/></border>',
    `<border>${side('left')}${side('right')}${side('top')}${side('bottom')}<diagonal/></border>`,
    `<border><left/><right/><top style="medium"><color rgb="${INK}"/></top><bottom/><diagonal/></border>`, // total
    `<border><left/><right/><top/><bottom style="medium"><color rgb="${LIME}"/></bottom><diagonal/></border>`, // section
  ];
  const numFmts = `<numFmts count="3"><numFmt numFmtId="164" formatCode="${esc(MONEY)}"/><numFmt numFmtId="165" formatCode="${esc(QTY)}"/><numFmt numFmtId="166" formatCode="yyyy\\-mm\\-dd"/></numFmts>`;
  const al = (h: string, wrap = false) => `<alignment horizontal="${h}" vertical="center"${wrap ? ' wrapText="1"' : ''}/>`;
  const xf = (numFmt: number, font: number, fill: number, border: number, align: string) =>
    `<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">${align}</xf>`;
  const xfs: Record<XlsxStyle, string> = {
    title: xf(0, 1, 0, 0, al('left')),
    subtitle: xf(0, 2, 0, 0, al('left')),
    header: xf(0, 3, 2, 1, al('center', true)),
    text: xf(0, 0, 0, 1, al('left')),
    wrap: xf(0, 0, 0, 1, al('left', true)),
    money: xf(164, 0, 0, 1, al('right')),
    date: xf(166, 0, 0, 1, al('center')),
    qty: xf(165, 0, 0, 1, al('right')),
    percent: xf(10, 0, 0, 1, al('right')),
    label: xf(0, 3, 3, 1, al('left')),
    section: xf(0, 4, 0, 3, al('left')),
    total: xf(164, 3, 3, 2, al('right')),
    totalLabel: xf(0, 3, 3, 2, al('left')),
    note: xf(0, 2, 0, 0, al('left', true)),
  };
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    numFmts +
    `<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>` +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${STYLES.length}">${STYLES.map((s) => xfs[s]).join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
  );
}

function sheetXml(sheet: XlsxSheet): string {
  const norm = sheet.rows.map((r) => r.map((c): XlsxCell => (c !== null && typeof c === 'object' ? c : { v: c })));
  const lastCol = Math.max(sheet.widths.length, ...norm.map((r) => r.length)) - 1;
  const lastRow = norm.length;
  let pane = '';
  if (sheet.freeze) {
    const { rows, cols = 0 } = sheet.freeze;
    pane = `<pane ${cols ? `xSplit="${cols}" ` : ''}ySplit="${rows}" topLeftCell="${columnName(cols)}${rows + 1}" activePane="${cols ? 'bottomRight' : 'bottomLeft'}" state="frozen"/>`;
  }
  const data = norm
    .map((cells, r) => {
      const xml = cells
        .map((c, i) => {
          const ref = `${columnName(i)}${r + 1}`;
          const s = STYLES.indexOf(c.s ?? 'text');
          if (c.v === null || c.v === '') return `<c r="${ref}" s="${s}"/>`;
          if (typeof c.v === 'number') return Number.isFinite(c.v) ? `<c r="${ref}" s="${s}"><v>${c.v}</v></c>` : `<c r="${ref}" s="${s}"/>`;
          return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(clean(c.v))}</t></is></c>`;
        })
        .join('');
      const tall = cells.some((c) => c.s === 'title') ? ' ht="30" customHeight="1"' : cells.some((c) => c.s === 'header') ? ' ht="24" customHeight="1"' : '';
      return `<row r="${r + 1}"${tall}>${xml}</row>`;
    })
    .join('');
  const filter = sheet.filterRow !== undefined ? `<autoFilter ref="A${sheet.filterRow + 1}:${columnName(lastCol)}${lastRow}"/>` : '';
  const merges = sheet.merges?.length ? `<mergeCells count="${sheet.merges.length}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetPr>${sheet.tab ? `<tabColor rgb="${sheet.tab}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr>` +
    `<sheetViews><sheetView workbookViewId="0"${sheet.grid === false ? ' showGridLines="0"' : ''}>${pane}</sheetView></sheetViews>` +
    '<sheetFormatPr defaultRowHeight="16"/>' +
    `<cols>${sheet.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` +
    `<sheetData>${data}</sheetData>${filter}${merges}` +
    '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
    `<pageSetup paperSize="9" orientation="${sheet.landscape === false ? 'portrait' : 'landscape'}" fitToWidth="1" fitToHeight="0"/>` +
    '<headerFooter><oddFooter>&amp;L&amp;"Calibri,Italic"Siena Finance&amp;R&amp;P / &amp;N</oddFooter></headerFooter>' +
    '</worksheet>'
  );
}

/** Builds the workbook bytes; `title` and `author` go to the document properties. */
export function buildXlsx(sheets: readonly XlsxSheet[], meta: { title: string; author: string; createdAt: string }): Uint8Array {
  const names = sheets.map((s) => s.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') +
        '</Types>',
    ),
    '_rels/.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>',
    ),
    'docProps/core.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        `<dc:title>${esc(meta.title)}</dc:title><dc:creator>${esc(meta.author)}</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${meta.createdAt}</dcterms:created></cp:coreProperties>`,
    ),
    'xl/workbook.xml': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        `<sheets>${names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>` +
        '</workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') +
        `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ),
    'xl/styles.xml': strToU8(stylesXml()),
  };
  sheets.forEach((s, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(s))));
  return zipSync(files, { level: 6 });
}
