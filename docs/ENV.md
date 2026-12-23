# GradeFlow AI: `.env` variables

Create a `.env.local` file in the project root (git-ignored). On Vercel, set the same names under **Project Settings → Environment Variables**. Never commit real values.

```
# ---- Sign-in (required, see docs/AUTH_SETUP.md; both are public by design) ----
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=

# ---- Limits (all OFF by default; 0 = no limit) ----
# Require this code to use protected import endpoints (set it when others can reach the server)
APP_ACCESS_CODE=
# Only these accounts may use the imports, even if someone else made an account. Emails separated by commas, spaces or new lines; "@school.edu" lets in a whole school domain. Empty = every signed-in account.
ALLOWED_EMAILS=
# Requests per visitor per window (seconds)
RATE_LIMIT=0
RATE_WINDOW=600
# 1 only behind a trusted reverse proxy (to read the real visitor IP)
TRUST_PROXY=0

# ---- Contact form (Resend, https://resend.com) ----
# Server-only API key from the Resend dashboard. Without it /api/contact answers 503 and the page shows the email address instead.
RESEND_API_KEY=
# Optional sender; default "GradeFlow AI <onboarding@resend.dev>" (that test sender delivers only to the Resend account owner's inbox)
CONTACT_FROM_EMAIL=
# Optional recipient; default mjrvertex@gmail.com
CONTACT_TO_EMAIL=

# ---- Public site (optional) ----
# Address used in the sitemap, robots.txt and share links; default https://grade-flow-ai-silk.vercel.app
NEXT_PUBLIC_SITE_URL=
```
