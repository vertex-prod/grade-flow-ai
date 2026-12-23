# GradeFlow AI: Security and API keys

- Secrets live only in `.env.local` (git-ignored) or the host's environment variables. Never put one in a committed file, a chat, an issue or a screenshot.
- The Supabase URL and publishable key are public by design. Never put the `service_role` key anywhere in this app.
- The import endpoints need a signed-in account. `/api/health` only says that the server is up.
- Optional limits (all **off** by default, see `docs/ENV.md`): per-visitor rate limit. Over the limit the API answers 429 with a clear message. Turn it on before sharing the server.
- The contact form's `RESEND_API_KEY` is server-only too. `/api/contact` validates the fields, has a hidden honeypot and a per-IP limit, and never logs message bodies; messages are emailed, not stored in a database. Without the key it answers 503 and points to the contact email address.
- When one teacher uses the app, set `ALLOWED_EMAILS` to that teacher's email (the server then answers 403 to every other account) and turn off **Allow new users to sign up** in Supabase (Authentication, Sign In / Providers, Email).
- Set `APP_ACCESS_CODE` when anyone else can reach the server; the app asks for the code once per browser session.
- Cloud backup is automatic and has **no passphrase**. The workspace (SF9 and SF10 learners, grades, attendance, class details) is saved as JSON text to `public.workspace_backups` (one row per account, RLS owner-only, 30 MB cap; SQL in `docs/sql/workspace_backups.sql`). The app does not encrypt it, so the Supabase project owner can technically read it.
- Uploads start 5 seconds after the last change (60 seconds at most while changes keep coming) and when the tab is hidden. An empty workspace is never uploaded, so an empty browser cannot overwrite a backup.
- **Send backup** emails a sign-in link to the account's own address. Anyone who can open that mailbox can use the link, so protect the email account.
- Older passphrase-locked backups can no longer be opened; the next upload from a computer that has the data replaces them.


## Secret files (all git-ignored)

`.env`, `.env.local`, `.env.*.local`, `*.pem`, `*.key`, service-account JSON files and `.vercel/` never get committed. Variable names are documented in `docs/ENV.md` (no real values). On Vercel, put the same variables under **Project Settings → Environment Variables** instead of a file.
