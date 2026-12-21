/** Builds the Ranking page's table as an Excel file: the learners shown on screen, in the same order. */
import { buildXlsx, type XlsxData } from '@/lib/sheet/xlsx';

export interface RankingExportRow {
  rank: number | null;
  name: string;
  lrn: string;
  strand: string;
  section: string;
  first: number | null;
  second: number | null;
  general: number | null;
  status: string;
}

/** The header row, then one row per learner; a blank cell where a learner has no rank or average yet. */
export function rankingSheetRows(rows: RankingExportRow[]): (string | number)[][] {
  return [
    ['Rank', 'Learner', 'LRN', 'Strand', 'Section', 'Sem 1', 'Sem 2', 'General average', 'Remarks'],
    ...rows.map((r) => [r.rank ?? '', r.name, r.lrn, r.strand, r.section, r.first ?? '', r.second ?? '', r.general ?? '', r.status])
  ];
}

/** One tidy sheet named Ranking (header, borders, filter), written by the same workbook writer as the SF9 / SF10 Excel files. */
export async function buildRankingXlsx(rows: RankingExportRow[]): Promise<Uint8Array> {
  const sheet: XlsxData = { name: 'Ranking', rows: rankingSheetRows(rows) };
  return buildXlsx('sf9', [], [], [sheet]);
}
