# GradeFlow AI: code map ("I want to change X, where do I look?")

| I want to change... | Look in |
|---|---|
| What a page shows | `src/app/(app)/<page>/page.tsx` (upload, verification, report-card, sf10, history, settings, help, summary) |
| The sidebar, top bar, step bar | `src/components/layout/Shell.tsx` |
| Toast messages, confirm dialogs | `src/components/layout/Providers.tsx` |
| The SF9 / SF10 on screen (Excel-style grid: click, type, arrow keys, Tab, Enter, paste) | `src/components/sheet/SheetEditor.tsx` |
| What goes in each cell of the SF9 / SF10 (and what typing in it changes) | `src/lib/sheet/sf9Cells.ts` / `src/lib/sheet/sf10Cells.ts` |
| The SF9 / SF10 **layout** (copied from the school's Excel files) | `src/lib/sheet/templates/*.json`, made by `scripts/extract_template.py` (see below) |
| The SF9 / SF10 **PDF** (same grid, Excel print settings: SF9 Letter landscape fit to width; SF10 Folio portrait fit to page) | `src/lib/sheet/pdf.ts`; page sizes and margins in `src/lib/sheet/template.ts` (`PAGE_SETUP`); file names, ZIP and print in `src/lib/pdf/sf9.ts` / `sf10.ts` |
| What the upload does, error messages, Undo | `src/lib/state/actions.ts` |
| What is stored in the browser, when it saves | `src/lib/state/store.ts` and `persist.ts` |
| Grade rules (pass mark, averages, ranks) | `src/lib/domain/grading.ts` |
| Subjects per strand, months, core values | `src/lib/domain/curriculum.ts` |
| What is flagged as "needs checking" | `src/lib/sf9/quality.ts` / `src/lib/sf10/quality.ts` |
| How uploaded files are read (code only) | `src/server/import/` (see `docs/AI_IMPORT.md`) |
| Which AI provider and key is used | `src/server/core/llm.ts` (see `docs/ENV.md`) |
| Access code, rate limits | `src/server/core/guard.ts` |
| Colours, spacing, one area's look | `src/styles/` (one file per area, see below) |

## Styles

`src/app/globals.css` only imports the files in `src/styles/`, in this order (later files override earlier ones, so keep the order):

1. `01-tokens-and-base`: colours (light and dark), reset
2. `02-layout`: sidebar, top bar, step bar
3. `03-shared-ui`: buttons, cards, tables, forms
4. `04-upload-and-processing`
5. `05-verification`
6. `06-report-card-and-generated`
7. `07-workspace-toast-modal`
8. `08-dark-mode-overrides`
9. `09-responsive-and-print`
10. `10-documents-sf9-sf10-layout`
11. `11-motion-and-reading`
12. `12-sf10-browser-and-editing`
13. `13-ux-additions`

## How data flows

Browser: file chosen on the upload page -> `actions.ts` sends it to `/api/import` or `/api/import-sf10` -> the server reads it (`src/server/import/`) and streams progress -> `actions.ts` puts the learners into the state (`store.ts`) -> pages read the state; edits update it -> it is saved in the browser (`persist.ts`) -> PDFs are drawn from the same state (`src/lib/pdf/`).

Every file starts with a one-line comment saying what it is for.

## The SF9 / SF10 Excel forms

The screen, the PDF and the print all draw the **same grid**, which is read from the school's Excel files (column widths, row heights, merged cells, borders, fills, fonts, text) by `scripts/extract_template.py`:

```
python3 -I scripts/extract_template.py "FOR PRINTING GRADE 12 SF9.xlsx" ABM 1 73 src/lib/sheet/templates/sf9-ABM.json   # one per strand sheet
python3 -I scripts/extract_template.py "Copy of SF10.xlsx" ABM 1 222 src/lib/sheet/templates/sf10.json
```

If the school changes its Excel form, run the script again on the new file. `sf9Cells.ts` / `sf10Cells.ts` say which cell holds which value (by Excel cell name, e.g. `AA9`); `tests/sheet.test.ts` checks that every one of those cells exists on the form and that every subject of every strand finds its row.
