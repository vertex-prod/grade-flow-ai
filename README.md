# GradeFlow AI

Report cards (SF9) and permanent records (SF10) for Senior High School (Grades 11–12).
The teacher uploads the spreadsheet they already have. Uploaded SF9 and SF10 files are read **by code only** on the server (no learner data is sent to an AI service), and the teacher previews the SF9 and SF10 for any learner (picked by LRN) and downloads or prints the PDFs. AI is used only when drafting optional observed values and attendance from anonymous grade summaries.

Built with **Next.js (App Router) + React + TypeScript**.

## Run it

```bash
npm install
touch .env.local         # optional settings, see docs/ENV.md
npm run dev              # http://localhost:3000
```

Production: `npm run build && npm start`.


## Documentation

- [docs/CODE_MAP.md](docs/CODE_MAP.md): "where do I change X?" table
- [docs/STRUCTURE.md](docs/STRUCTURE.md): folder layout (frontend, backend, docs, secrets)
- [docs/IMPORTING.md](docs/IMPORTING.md): how code-only file reading and the observed-value rules work
- [docs/ENV.md](docs/ENV.md): every `.env.local` variable (limits, contact email, site URL)
- [docs/SECURITY.md](docs/SECURITY.md): API keys, limits and what is git-ignored

## Tests

```bash
npm test          # server logic: code-only readers, mapping, SF10 validation, limits
npm run typecheck
```
