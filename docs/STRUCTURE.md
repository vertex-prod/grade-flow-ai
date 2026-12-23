# GradeFlow AI: Project structure

One Next.js app: the pages (frontend) and the API routes (backend) must live in the same project, so they are separated by folder instead of by two projects.

```
grade-flow-ai/
  src/
    app/                  FRONTEND pages + routing
      (app)/              upload, verification, report-card, generated-reports, sf10, summary (ranking), history, settings, help
      (auth)/             sign-in, sign-up, forgot-password, reset-password
      api/                BACKEND entry points (thin): import, import-sf10, contact, health
      backup-files/       all saved SF9/SF10, opened from the emailed link
      privacy, terms, contact, welcome, not-found, sitemap.ts, robots.ts
    components/           FRONTEND UI: auth/, contact/, layout/, onboarding/, sheet/ (SF9/SF10 grid), ui/
    lib/                  FRONTEND logic: auth/, domain/, pdf/, sf9/, sf10/, sheet/, state/, ui/
    server/               BACKEND logic (never imported by the browser): core/ (guard, http, stream), contact.ts, import/ (code-only SF9/SF10 readers)
    styles/               CSS, one file per area (globals.css only imports them, in order)
    vendor/               bundled third-party code
  public/assets/          images and logos
  public/samples/         fictional sample workbook used by the tests
  scripts/                developer scripts: template extractor and sample workbook generator
  tests/                  vitest tests for the backend and frontend logic
  docs/                   documentation (this folder), sql/ for Supabase, email-templates/
  .env / .env.local       SECRETS, git-ignored (create one yourself, see docs/ENV.md)
```

Rule: code in `src/server/` is backend only; `src/components/` and `src/lib/` are frontend. Frontend code must not import from `src/server/`.

## Routes

Every page is shown at a fixed, opaque path (for example `/k8m2q7` for Upload). The readable folder names above stay internal: `next.config.ts` rewrites the opaque path to the real page and redirects the old readable path to the opaque one, so bookmarks keep working. The mapping lives in `src/lib/domain/routes.ts`; use `pathFor(page)` for links instead of hard-coding a path.
