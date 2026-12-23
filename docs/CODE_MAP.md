# GradeFlow AI: code map ("I want to change X, where do I look?")

| I want to change... | Look in |
|---|---|
| What a page shows | `src/app/(app)/<page>/page.tsx` (upload, verification, report-card, generated-reports, sf10, history, settings, help, summary) |
| The sidebar, top bar, step bar | `src/components/layout/Shell.tsx` |
| Toast messages, confirm dialogs | `src/components/layout/Providers.tsx` |
| The SF9 / SF10 on screen (Excel-style grid: click, type, arrow keys, Tab, Enter, paste) | `src/components/sheet/SheetEditor.tsx` |
| What goes in each cell of the SF9 / SF10 (and what typing in it changes) | `src/lib/sheet/sf9Cells.ts` / `src/lib/sheet/sf10Cells.ts` |
| The SF9 / SF10 **layout** (copied from the school's Excel files) | `src/lib/sheet/templates/*.json`, made by `scripts/extract_template.py` (see below) |
| The SF9 / SF10 **PDF** (same grid, Excel print settings: SF9 Letter landscape fit to width; SF10 Folio portrait fit to page) | `src/lib/sheet/pdf.ts`; page sizes and margins in `src/lib/sheet/template.ts` (`PAGE_SETUP`); file names, ZIP and print in `src/lib/pdf/sf9.ts` / `sf10.ts` |
| What the upload does, error messages, Undo | `src/lib/state/actions.ts` |
| What is stored in the browser, when it saves | `src/lib/state/store.ts` and `persist.ts` |
| Backup format and validation (used by cloud backup) | `src/lib/state/backup.ts` (format, validation), `src/app/(app)/settings/page.tsx` (kept out of the backup: `profile`) |
| Automatic "Date created" (SF9/SF10 reports and backups) | `src/lib/domain/reportDate.ts`, set by `logActivity` in `src/lib/state/activity.ts`, shown by `src/components/ui/ReportDateField.tsx` |
| Cloud backup (automatic, no passphrase; Settings → Supabase `workspace_backups`) and the emailed link | `src/lib/state/cloudBackup.ts` (auto upload, `sendBackupLink`), `docs/sql/workspace_backups.sql`, `src/app/(app)/settings/page.tsx`, mounted in `src/components/layout/Shell.tsx` |
| Backup files page (the emailed link opens it: all saved SF9/SF10 to download) | `src/app/backup-files/page.tsx`, `src/styles/19-backup-files.css` |
| Activity list and Clear history | `src/app/(app)/history/page.tsx`, `src/lib/state/activity.ts` |
| Observed values and attendance drafts, and their progress card | `src/lib/sf9/observed.ts`, `src/lib/state/aiJob.ts`, `src/components/ui/Deciding.tsx`, `src/styles/11-motion-and-reading.css` |
| Opening animation | `src/components/layout/Splash.tsx`, `src/styles/21-splash.css`, `src/app/layout.tsx` |
| Dropdown lists | `src/styles/20-dropdowns.css` |
| Ranking page and its Excel download | `src/app/(app)/summary/page.tsx`, `src/lib/sheet/ranking.ts` |
| Grade rules (pass mark, averages, ranks) | `src/lib/domain/grading.ts` |
| Subjects per strand, months, core values | `src/lib/domain/curriculum.ts` |
| What is flagged as "needs checking" | `src/lib/sf9/quality.ts` / `src/lib/sf10/quality.ts` |
| How uploaded files are read (code only) | `src/server/import/` (see `docs/IMPORTING.md`) |
| Access code, rate limits | `src/server/core/guard.ts` |
| Privacy policy, terms, contact page, 404 | `src/app/privacy/page.tsx`, `src/app/terms/page.tsx`, `src/app/contact/page.tsx`, `src/app/not-found.tsx` |
| Contact form and Resend email | `src/components/contact/ContactForm.tsx`, `src/app/api/contact/route.ts`, `src/server/contact.ts` |
| Share metadata, sitemap, robots | `src/app/layout.tsx`, `src/app/sitemap.ts`, `src/app/robots.ts`, `src/lib/domain/site.ts` |
| Delete all browser data | `src/app/(app)/settings/page.tsx`, `src/lib/state/persist.ts` (`clearSaved`), `src/lib/state/store.ts` (`deleteAllData`) |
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
14. `14-auth`: sign-in, sign-up and password screens
15. `15-excel-sheet`: the SF9 / SF10 Excel grid on screen
16. `16-onboarding`: welcome slides for first-time visitors
17. `17-ranking`: Ranking page figures, toolbar and table
18. `18-legal`: privacy, terms, contact form, sitemap/robots-related public pages and the 404
19. `19-backup-files`: the Backup files page
20. `20-dropdowns`: the look of every dropdown list
21. `21-splash`: the opening animation (`src/components/layout/Splash.tsx`)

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
