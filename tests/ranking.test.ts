import { describe, expect, it } from 'vitest';
import { unzipSync, strFromU8 } from 'fflate';
import { buildRankingXlsx, rankingSheetRows } from '@/lib/sheet/ranking';

const rows = [
  { rank: 1, name: 'CULLO, PRINCESS FIONA MARCIAL', lrn: '117624130043', strand: 'ABM', section: 'UI-FA-ABM12-1', first: 92, second: 90, general: 91, status: 'Passed' },
  { rank: null, name: 'NO GRADES, LEARNER', lrn: '001234567890', strand: 'ABM', section: 'UI-FA-ABM12-1', first: null, second: null, general: null, status: 'Incomplete' }
];

describe('Ranking Excel download', () => {
  it('writes the header and one row per learner, with numbers as numbers', async () => {
    const files = unzipSync(await buildRankingXlsx(rows));
    const book = strFromU8(files['xl/workbook.xml']);
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(book).toContain('name="Ranking"');
    expect(sheet).toContain('>Rank<');
    expect(sheet).toContain('>General average<');
    expect(sheet).toContain('CULLO, PRINCESS FIONA MARCIAL');
    expect(sheet).toMatch(/<c r="A2"[^>]*><v>1<\/v><\/c>/);
    expect(sheet).toMatch(/<c r="F2"[^>]*><v>92<\/v><\/c>/);
    expect(sheet).toContain('Incomplete');
  });

  it('keeps the LRN as text so leading zeros stay', async () => {
    const files = unzipSync(await buildRankingXlsx(rows));
    const sheet = strFromU8(files['xl/worksheets/sheet1.xml']);
    expect(sheet).toContain('<t xml:space="preserve">001234567890</t>');
  });

  it('leaves rank and averages blank when a learner has none', () => {
    const table = rankingSheetRows(rows);
    expect(table[0]).toHaveLength(9);
    expect(table[2].slice(0, 3)).toEqual(['', 'NO GRADES, LEARNER', '001234567890']);
    expect(table[2][5]).toBe('');
    expect(table[2][8]).toBe('Incomplete');
  });
});
