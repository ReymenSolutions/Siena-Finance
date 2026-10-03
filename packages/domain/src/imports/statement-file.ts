import { unzipSync } from 'fflate';
import { parseCsv } from './statement';

/**
 * What a downloaded statement file is, whatever its name says: bank apps on
 * the phone hand out PDFs, Excel files (sometimes a web page or an old XML
 * saved as «.xls»), OFX/QFX or CSV. Tables are read here, on the device; a PDF
 * has no table inside, so it goes to Siena's AI (when the server has it).
 */
export type StatementFile =
  | { readonly kind: 'table'; readonly format: 'CSV' | 'XLSX' | 'HTML' | 'XML' | 'OFX'; readonly rows: string[][] }
  | { readonly kind: 'pdf'; readonly encrypted: boolean }
  | { readonly kind: 'unsupported'; readonly message: string };

const MAX_FILE_BYTES = 5 * 1024 * 1024;

const startsWith = (bytes: Uint8Array, sig: readonly number[]) => sig.every((b, i) => bytes[i] === b);

/** UTF‑8 when it is valid; otherwise Windows‑1252/Latin‑1, common in files from Mexican banks. */
export function decodeStatementText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    let out = '';
    for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return out;
  }
}

export function readStatementFile(bytes: Uint8Array): StatementFile {
  if (bytes.length > MAX_FILE_BYTES) return { kind: 'unsupported', message: 'El archivo es demasiado grande (máximo 5 MB).' };
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return { kind: 'pdf', encrypted: pdfEncrypted(bytes) };
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) {
    const rows = xlsxRows(bytes);
    return rows ? { kind: 'table', format: 'XLSX', rows } : { kind: 'unsupported', message: 'No pudimos leer este archivo de Excel. Ábrelo y guárdalo como CSV, o importa el PDF del estado de cuenta.' };
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) {
    return { kind: 'unsupported', message: 'Es un Excel antiguo (.xls). Ábrelo y guárdalo como .xlsx o CSV, o importa el PDF del estado de cuenta.' };
  }
  const text = decodeStatementText(bytes);
  const head = text.slice(0, 2000);
  if (/OFXHEADER|<OFX>/i.test(head)) return { kind: 'table', format: 'OFX', rows: ofxRows(text) };
  if (/urn:schemas-microsoft-com:office:spreadsheet/i.test(head)) return { kind: 'table', format: 'XML', rows: xmlSpreadsheetRows(text) };
  if (/<table[\s>]/i.test(text.slice(0, 200_000))) return { kind: 'table', format: 'HTML', rows: htmlTableRows(text) };
  return { kind: 'table', format: 'CSV', rows: parseCsv(text) };
}

/** A PDF with a password (some banks protect statements with your RFC or card digits). */
function pdfEncrypted(bytes: Uint8Array): boolean {
  // The trailer (end of the file) names /Encrypt; a full scan is cheap for a few MB.
  const tail = bytes.subarray(Math.max(0, bytes.length - 64 * 1024));
  return /\/Encrypt\b/.test(decodeLatin1(tail)) || /\/Encrypt\b/.test(decodeLatin1(bytes.subarray(0, 64 * 1024)));
}

function decodeLatin1(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 8192) out += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return out;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const cellText = (html: string) =>
  decodeEntities(html.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();

/** Rows of every <table> in a page («Excel» files that are really a web page). */
export function htmlTableRows(html: string): string[][] {
  const rows: string[][] = [];
  for (const tr of html.replace(/<!--[\s\S]*?-->/g, '').split(/<tr\b[^>]*>/i).slice(1)) {
    const body = tr.split(/<\/tr>/i)[0]!;
    const cells = body
      .split(/<t[dh]\b[^>]*>/i)
      .slice(1)
      .map((c) => cellText(c.split(/<\/t[dh]>/i)[0]!));
    if (cells.some((c) => c !== '')) rows.push(cells);
  }
  return rows;
}

/** Excel 2003 XML («XML Spreadsheet»), still exported by some bank portals as .xls. */
export function xmlSpreadsheetRows(xml: string): string[][] {
  const rows: string[][] = [];
  for (const row of xml.split(/<(?:ss:)?Row\b[^>]*>/).slice(1)) {
    const body = row.split(/<\/(?:ss:)?Row>/)[0]!;
    const cells: string[] = [];
    for (const cell of body.split(/(?=<(?:ss:)?Cell\b)/).filter((c) => /^<(?:ss:)?Cell\b/.test(c))) {
      const index = /(?:ss:)?Index="(\d+)"/.exec(cell.split('>')[0]!);
      if (index) while (cells.length < Number(index[1]) - 1) cells.push('');
      const data = /<(?:ss:)?Data[^>]*>([\s\S]*?)<\/(?:ss:)?Data>/.exec(cell);
      cells.push(data ? cellText(data[1]!) : '');
    }
    if (cells.some((c) => c !== '')) rows.push(cells);
  }
  return rows;
}

/** OFX / QFX (SGML or XML): one row per <STMTTRN>, with ISO dates and signed amounts. */
export function ofxRows(text: string): string[][] {
  const field = (block: string, tag: string) => decodeEntities(new RegExp(`<${tag}>([^<\\r\\n]*)`, 'i').exec(block)?.[1]?.trim() ?? '');
  const rows: string[][] = [['Fecha', 'Descripción', 'Importe']];
  for (const block of text.split(/<STMTTRN>/i).slice(1)) {
    const tx = block.split(/<\/STMTTRN>/i)[0]!;
    const posted = /^(\d{4})(\d{2})(\d{2})/.exec(field(tx, 'DTPOSTED'));
    const amount = field(tx, 'TRNAMT');
    if (!posted || !amount) continue;
    const description = [field(tx, 'NAME'), field(tx, 'MEMO')].filter((s, i, all) => s && all.indexOf(s) === i).join(' · ');
    rows.push([`${posted[1]}-${posted[2]}-${posted[3]}`, description, amount]);
  }
  return rows;
}

/** The first worksheet of an .xlsx as text cells (numbers as written by Excel; dates as serial numbers). */
export function xlsxRows(bytes: Uint8Array): string[][] | null {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => f.name === 'xl/workbook.xml' || f.name === 'xl/_rels/workbook.xml.rels' || f.name === 'xl/sharedStrings.xml' || f.name.startsWith('xl/worksheets/sheet') });
  } catch {
    return null;
  }
  const text = (name: string) => (files[name] ? new TextDecoder().decode(files[name]) : null);
  const shared: string[] = [];
  const sst = text('xl/sharedStrings.xml');
  if (sst) {
    for (const si of sst.split(/<si>/).slice(1)) {
      shared.push(cellText([...si.split('</si>')[0]!.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join('')));
    }
  }
  // The first sheet in the workbook's order (not always sheet1.xml).
  let sheetPath = 'xl/worksheets/sheet1.xml';
  const workbook = text('xl/workbook.xml');
  const rels = text('xl/_rels/workbook.xml.rels');
  const firstRid = workbook ? /<sheet\b[^>]*\br:id="([^"]+)"/.exec(workbook)?.[1] : undefined;
  if (firstRid && rels) {
    const target = new RegExp(`<Relationship\\b[^>]*Id="${firstRid}"[^>]*Target="([^"]+)"`).exec(rels)?.[1] ?? new RegExp(`<Relationship\\b[^>]*Target="([^"]+)"[^>]*Id="${firstRid}"`).exec(rels)?.[1];
    if (target) sheetPath = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
  }
  const sheet = text(sheetPath) ?? text(Object.keys(files).find((f) => f.startsWith('xl/worksheets/sheet')) ?? '');
  if (!sheet) return null;
  const rows: string[][] = [];
  for (const row of sheet.split(/<row\b[^>]*>/).slice(1)) {
    const body = row.split('</row>')[0]!;
    const cells: string[] = [];
    for (const m of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = m[1]!;
      const inner = m[2] ?? '';
      const ref = /\br="([A-Z]+)\d+"/.exec(attrs)?.[1];
      if (ref) {
        const col = [...ref].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        while (cells.length < col) cells.push('');
      }
      const type = /\bt="([^"]+)"/.exec(attrs)?.[1];
      const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1] ?? '';
      if (type === 's') cells.push(shared[Number(v)] ?? '');
      else if (type === 'inlineStr') cells.push(cellText([...inner.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((x) => x[1]).join('')));
      else cells.push(cellText(v));
    }
    if (cells.some((c) => c !== '')) rows.push(cells);
  }
  return rows;
}
