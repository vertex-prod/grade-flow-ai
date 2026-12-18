/** BACKEND: POST /api/import-sf10. Reads an SF10 file by code only (fixed SF10 forms or a school grading workbook) and streams progress. */
import { extractLogo, readSheets } from '@/server/import/extract';
import { requireUser, guard, HttpError } from '@/server/core/guard';
import { readUpload, toResponse } from '@/server/core/http';
import { streamJob } from '@/server/core/stream';
import { readSf10Forms } from '@/server/import/sf10Form';
import { looksLikeForm, runRosterImport } from '@/server/import/sf10Roster';

const FORMS = '__forms__';

export const runtime = 'nodejs';
export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    await requireUser(request);
    guard(request);
    const form = await request.formData();
    const { name, data } = await readUpload(form);
    const wanted = form.get('sheet');
    return streamJob(async (emit) => {
      emit(5, 'Opening the file');
      const grids = readSheets(name, data);

      // The teacher picked one sheet of a school grading workbook: read its columns (roster mode).
      if (typeof wanted === 'string' && wanted && wanted !== FORMS) {
        const grid = grids.find((g) => g.sheet === wanted);
        if (!grid) throw new HttpError(422, `Sheet "${wanted}" was not found in this file.`);
        const roster = await runRosterImport(grid, emit);
        emit(95, 'Building the permanent records');
        return { ...roster, schoolLogo: extractLogo(name, data) };
      }

      // Prefer SF10 form sheets whenever they exist; otherwise pick the biggest roster candidate.
      const forms = grids.filter(looksLikeForm);
      if (forms.length) {
        emit(10, `Reading ${forms.length} SF10 sheet${forms.length === 1 ? '' : 's'}`);
        const result = readSf10Forms(forms, (done, total) => emit(10 + Math.round((done / total) * 80), `Read ${done} of ${total} sheets`));
        return { ...result, schoolLogo: extractLogo(name, data) };
      }

      if (wanted !== FORMS) {
        const lists = grids.filter((g) => !looksLikeForm(g) && g.rows.length >= 20);
        const best = lists.sort((a, b) => b.rows.length * (b.rows[0]?.length ?? 0) - a.rows.length * (a.rows[0]?.length ?? 0))[0];
        if (best) {
          emit(8, `Reading the learner list "${best.sheet}"`);
          const roster = await runRosterImport(best, emit);
          emit(95, 'Building the permanent records');
          return { ...roster, schoolLogo: extractLogo(name, data) };
        }
      }

      throw new HttpError(422, 'No SF10 forms or learner list with grades were found in this file.');
    });
  } catch (error) {
    return toResponse(error);
  }
}
