# GradeFlow AI: Code-only file reading and drafting

All uploaded SF9 and SF10 spreadsheets are read **by code only** (`src/server/import/`). No learner names, LRNs, dates of birth, or grades from uploaded files are ever sent to an AI model.

1. **SF9** (`POST /api/import`):
   - **School-wide master list** (`src/server/import/masterList.ts`): detected when a sheet has >30 `FINAL` columns; reads learner rows, per-strand subjects, attendance, and report-card defaults.
   - **Two-row-header class gradebook** (`src/server/import/classLayout.ts`): reads class details from title rows, matches subject abbreviations/acronyms to `ALL_SUBJECTS`, reads quarterly/final grades and monthly attendance, and derives days absent from school days and days present.
   - **Standard template** (`src/server/import/template.ts`): reads single-row header templates (`<Subject> Q1`, `Semester 1 Final`, etc.).
2. **SF10** (`POST /api/import-sf10`):
   - **SF10 forms** (`src/server/import/sf10Form.ts`): when sheets match the DepEd SF10 form (`looksLikeForm`), reads fixed cells using raw row numbers (`grid.rowNumbers`), supporting both standard and compact page-2 layouts, stripping underscore padding, and normalizing dates, categories, actions, grade levels, semesters, and school years.
   - **School grading workbooks ("roster mode")** (`src/server/import/rosterLayout.ts`, `src/server/import/sf10Roster.ts`): reads learner columns and Q1 / Q2 / FINAL subject blocks directly from header rows.

## Observed values & attendance

Observed values and attendance drafts are worked out by code in the browser (`src/lib/sf9/observed.ts`) when the teacher clicks the auto-fill button on the Report Card page: no AI and no network. Each quarter is rated from its average (85+ AO, 75-84 SO, below 75 RO, no grades NO; 3 or more failing subjects lower it one step), and absences default to 0.

The calculation takes under a second. The progress card is deliberately paced over about 6 seconds so each step can be seen; change `AI_JOB_SHOW_MS` in `src/lib/state/aiJob.ts` to make it shorter.
