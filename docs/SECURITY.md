# GradeFlow AI: Security and API keys

- The key lives only in `.env.local` (git-ignored) on the server. The browser never sees it and `/api/health` only says whether it is set.
- Never put the key in any committed file. Do not paste it in chat, issues or screenshots.
- Optional limits (all **off** by default, see `docs/ENV.md`): per-visitor rate limit and a daily cap on AI calls for the whole server. Over a limit the API answers 429/422 with a clear message and **no AI call is made**. Turn them on before sharing the server or when using a paid key.
- The contact form's `RESEND_API_KEY` is server-only too. `/api/contact` validates the fields, has a hidden honeypot and a per-IP limit, and never logs message bodies; messages are emailed, not stored in a database. Without the key it answers 503 and points to the contact email address.
- When one teacher uses the app, set `ALLOWED_EMAILS` to that teacher's email (the server then answers 403 to every other account) and turn off **Allow new users to sign up** in Supabase (Authentication, Sign In / Providers, Email).
- Set `APP_ACCESS_CODE` when anyone else can reach the server; the app asks for the code once per browser session.
- Free tiers may use submitted data to improve their models. Use **fictional data only** for demos; for real learner data use Ollama or a paid plan with data use disabled.


## Secret files (all git-ignored)

`.env`, `.env.local`, `.env.*.local`, `*.pem`, `*.key`, service-account JSON files and `.vercel/` never get committed. Variable names are documented in `docs/ENV.md` (no real values). On Vercel, put the same variables under **Project Settings → Environment Variables** instead of a file.
