import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildXlsx } from '../src/export/xlsx';

describe('buildXlsx', () => {
  it('writes a valid package with styles, frozen header, filter and escaped text', () => {
    const bytes = buildXlsx(
      [{ name: 'A/B?', widths: [10, 12], freeze: { rows: 1 }, filterRow: 0, rows: [[{ v: 'Fecha', s: 'header' }, { v: 'Monto', s: 'header' }], [{ v: 'a <&> "x"', s: 'text' }, { v: 12.5, s: 'money' }]] }],
      { title: 'T', author: 'Ana', createdAt: '2026-10-09T00:00:00Z' },
    );
    const files = unzipSync(bytes);
    expect(Object.keys(files).sort()).toEqual(['[Content_Types].xml', '_rels/.rels', 'docProps/core.xml', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml']);
    expect(strFromU8(files['xl/workbook.xml']!)).toContain('name="A B "');
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']!);
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:B2"/>');
    expect(sheet).toContain('a &lt;&amp;&gt; &quot;x&quot;');
    expect(sheet).toContain('<v>12.5</v>');
  });
});

describe('buildXlsx round trip', () => {
  it('is readable by the repo xlsx reader', async () => {
    const { xlsxRows } = await import('../src/imports/statement-file');
    const bytes = buildXlsx(
      [{ name: 'Mov', widths: [12, 14], rows: [[{ v: 'Fecha', s: 'header' }, { v: 'Monto', s: 'header' }], [{ v: 46300, s: 'date' }, { v: -1234.5, s: 'money' }]] }],
      { title: 'T', author: 'A', createdAt: '2026-10-09T00:00:00Z' },
    );
    expect(xlsxRows(bytes)).toEqual([['Fecha', 'Monto'], ['46300', '-1234.5']]);
  });
});
