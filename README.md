# GradeFlow AI

Report cards (SF9) and permanent records (SF10) for Senior High School (Grades 11–12).
The teacher uploads the spreadsheet they already have. Uploaded SF9 and SF10 files are read **by code only** on the server (no learner data is sent to an AI service), and the teacher previews the SF9 and SF10 for any learner (picked by LRN) and downloads or prints the PDFs. Optional observed values and attendance are drafted by fixed rules in the browser. Despite the name, the app does not call any AI service.

Built with **Next.js (App Router) + React + TypeScript**.

## Features

- **Accounts:** sign up, sign in, password reset, and a pause after 3 unsuccessful sign-ins.
- **Upload:** Excel or CSV class grade sheets (SF9) and SF10 records, with automatic column mapping and Undo.
- **Verification:** missing or invalid grades and learner details are flagged and can be edited.
- **SF9 and SF10:** Excel-style preview and editing, search and filters, drafts of observed values and attendance (SF9), and a selectable "Date created".
- **Output:** PDF, ZIP by strand and section, Excel download and printing.
- **Ranking and history:** class ranking with Excel download, generated reports, and an activity list with Clear history.
- **Cloud backup:** automatic. **Send backup** emails a sign-in link to the Backup files page, which has strand and section filters, total, passed and failed counts, and downloads.
- **Interface:** light and dark mode, mobile layout, installable app, opening animation, welcome slides and help.

## Run it

```bash
npm install
touch .env.local         # sign-in needs the two Supabase values, see docs/ENV.md
npm run dev              # http://localhost:3000
```

Production: `npm run build && npm start`.


## Documentation

- [docs/CODE_MAP.md](docs/CODE_MAP.md): "where do I change X?" table
- [docs/STRUCTURE.md](docs/STRUCTURE.md): folder layout (frontend, backend, docs, secrets)
- [docs/IMPORTING.md](docs/IMPORTING.md): how code-only file reading and the observed-value rules work
- [docs/ENV.md](docs/ENV.md): every `.env.local` variable (limits, contact email, site URL)
- [docs/SECURITY.md](docs/SECURITY.md): API keys, limits, cloud backup and what is git-ignored
- [docs/AUTH_SETUP.md](docs/AUTH_SETUP.md): accounts, Supabase dashboard settings and the backup email

## Tests

```bash
npm test          # readers, mapping, SF10 editing, backups, sign-in rules, ranking and more
npm run typecheck
```
