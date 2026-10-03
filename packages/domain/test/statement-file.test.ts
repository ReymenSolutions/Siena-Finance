import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { decodeStatementText, detectMapping, parseStatementDate, readStatement, readStatementFile } from '../src';

const bytes = (s: string) => new TextEncoder().encode(s);
const table = (f: ReturnType<typeof readStatementFile>) => {
  if (f.kind !== 'table') throw new Error(`esperaba una tabla, fue ${f.kind}`);
  return f;
};

describe('statement files from bank apps', () => {
  it('reads an .xlsx (shared strings, numbers, Excel dates, empty cells)', () => {
    const xlsx = zipSync({
      'xl/workbook.xml': strToU8('<workbook><sheets><sheet name="Movimientos" sheetId="1" r:id="rId1"/></sheets></workbook>'),
      'xl/_rels/workbook.xml.rels': strToU8('<Relationships><Relationship Id="rId1" Type="x" Target="worksheets/sheet1.xml"/></Relationships>'),
      'xl/sharedStrings.xml': strToU8('<sst><si><t>Fecha</t></si><si><t>Descripción</t></si><si><t>Cargo</t></si><si><t>Abono</t></si><si><r><t>OXXO </t></r><r><t>ROMA</t></r></si><si><t>NÓMINA &amp; BONO</t></si></sst>'),
      'xl/worksheets/sheet1.xml': strToU8(
        '<worksheet><sheetData>' +
          '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>' +
          '<row r="2"><c r="A2"><v>46280</v></c><c r="B2" t="s"><v>4</v></c><c r="C2"><v>85.5</v></c></row>' +
          '<row r="3"><c r="A3"><v>46281</v></c><c r="B3" t="s"><v>5</v></c><c r="D3"><v>16000</v></c></row>' +
          '</sheetData></worksheet>',
      ),
    });
    const f = table(readStatementFile(xlsx));
    expect(f.format).toBe('XLSX');
    expect(f.rows[1]).toEqual(['46280', 'OXXO ROMA', '85.5']);
    const mapping = detectMapping(f.rows)!;
    const { rows } = readStatement(f.rows, mapping, 'MXN');
    expect(rows.map((r) => [r.date, r.description, r.amountMinor])).toEqual([
      ['2026-09-15', 'OXXO ROMA', -8550n],
      ['2026-09-16', 'NÓMINA & BONO', 1600000n],
    ]);
  });

  it('reads an «Excel» that is really a web page, and Excel 2003 XML', () => {
    const html = '<html><body><table><tr><th>Fecha</th><th>Concepto</th><th>Importe</th></tr><tr><td>15/09/2026</td><td>Starbucks&nbsp;Reforma</td><td>-$95.00</td></tr></table></body></html>';
    const h = table(readStatementFile(bytes(html)));
    expect(h.format).toBe('HTML');
    expect(h.rows).toEqual([['Fecha', 'Concepto', 'Importe'], ['15/09/2026', 'Starbucks Reforma', '-$95.00']]);
    const xml = '<?xml version="1.0"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet><Table>' +
      '<Row><Cell><Data ss:Type="String">Fecha</Data></Cell><Cell><Data ss:Type="String">Descripción</Data></Cell><Cell><Data ss:Type="String">Monto</Data></Cell></Row>' +
      '<Row><Cell><Data ss:Type="String">2026-09-15</Data></Cell><Cell ss:Index="3"><Data ss:Type="Number">-250</Data></Cell></Row></Table></Worksheet></Workbook>';
    const x = table(readStatementFile(bytes(xml)));
    expect(x.format).toBe('XML');
    expect(x.rows[1]).toEqual(['2026-09-15', '', '-250']);
  });

  it('reads OFX / QFX transactions with their sign', () => {
    const ofx = 'OFXHEADER:100\nDATA:OFXSGML\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>' +
      '<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20260915120000[-6:CST]<TRNAMT>-123.45<NAME>AMAZON MX<MEMO>Compra</STMTTRN>' +
      '<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20260916<TRNAMT>500.00<NAME>SPEI RECIBIDO</STMTTRN>' +
      '</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>';
    const f = table(readStatementFile(bytes(ofx)));
    expect(f.format).toBe('OFX');
    const { rows } = readStatement(f.rows, detectMapping(f.rows)!, 'MXN');
    expect(rows.map((r) => [r.date, r.description, r.amountMinor])).toEqual([
      ['2026-09-15', 'AMAZON MX · Compra', -12345n],
      ['2026-09-16', 'SPEI RECIBIDO', 50000n],
    ]);
  });

  it('recognises PDFs (and password-protected ones) and old binary .xls', () => {
    expect(readStatementFile(bytes('%PDF-1.7\n1 0 obj << >> endobj\ntrailer << /Root 1 0 R >>'))).toEqual({ kind: 'pdf', encrypted: false });
    expect(readStatementFile(bytes('%PDF-1.7\n1 0 obj << >> endobj\ntrailer << /Root 1 0 R /Encrypt 5 0 R >>'))).toEqual({ kind: 'pdf', encrypted: true });
    expect(readStatementFile(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])).kind).toBe('unsupported');
  });

  it('CSV in Latin‑1 (as many Mexican banks export it) keeps its accents', () => {
    const latin1 = new Uint8Array([...'Fecha,Descripci'].map((c) => c.charCodeAt(0)).concat([0xf3], [...'n,Importe\n15/09/2026,Cafeter'].map((c) => c.charCodeAt(0)), [0xed], [...'a,-50\n'].map((c) => c.charCodeAt(0))));
    expect(decodeStatementText(latin1)).toContain('Descripción');
    const f = table(readStatementFile(latin1));
    expect(f.format).toBe('CSV');
    expect(f.rows[1]).toEqual(['15/09/2026', 'Cafetería', '-50']);
  });

  it('Excel serial dates', () => {
    expect(parseStatementDate('46280', 'DMY')).toBe('2026-09-15');
    expect(parseStatementDate('46280.5', 'DMY')).toBe('2026-09-15');
    expect(parseStatementDate('12345', 'DMY')).toBeNull();
  });
});
