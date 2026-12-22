# GradeFlow AI: Security and API keys

- The key lives only in `.env.local` (git-ignored) on the server. The browser never sees it and `/api/health` only says whether it is set.
- Never put the key in any committed file. Do not paste it in chat, issues or screenshots.
- Optional limits (all **off** by default, see `docs/ENV.md`): per-visitor rate limit. Over the limit the API answers 429 with a clear message. Turn it on before sharing the server.
- The contact form's `RESEND_API_KEY` is server-only too. `/api/contact` validates the fields, has a hidden honeypot and a per-IP limit, and never logs message bodies; messages are emailed, not stored in a database. Without the key it answers 503 and points to the contact email address.
- When one teacher uses the app, set `ALLOWED_EMAILS` to that teacher's email (the server then answers 403 to every other account) and turn off **Allow new users to sign up** in Supabase (Authentication, Sign In / Providers, Email).
- Set `APP_ACCESS_CODE` when anyone else can reach the server; the app asks for the code once per browser session.
- Backups are encrypted in this browser with the teacher's passphrase (PBKDF2, AES-256-GCM); Settings exposes only cloud backup and restore. The passphrase and the key never leave the browser; if the passphrase is forgotten, the backup cannot be restored.
- Cloud backup (Settings): the same browser-side encryption runs before upload to `public.workspace_backups` (one row per account, RLS owner-only, 30 MB payload cap; SQL in `docs/sql/workspace_backups.sql`). Only ciphertext reaches Supabase. The passphrase and derived key live in memory only for the unlocked browser session and are cleared on Lock, sign-out/account change, page reload, and "Delete all data from this browser". Automatic uploads are debounced (30 s idle, 3 min max), flush when the tab is hidden, and never upload an empty workspace, so an empty browser cannot overwrite an existing backup. A forgotten passphrase cannot be recovered.
- Free tiers may use submitted data to improve their models. Use **fictional data only** for demos; for real learner data use Ollama or a paid plan with data use disabled.


## Secret files (all git-ignored)

`.env`, `.env.local`, `.env.*.local`, `*.pem`, `*.key`, service-account JSON files and `.vercel/` never get committed. Variable names are documented in `docs/ENV.md` (no real values). On Vercel, put the same variables under **Project Settings → Environment Variables** instead of a file.
