# GradeFlow AI: `.env` variables

Create a `.env.local` file in the project root (git-ignored). On Vercel, set the same names under **Project Settings → Environment Variables**. Never commit real values.

```
# ---- AI (used only for optional observed-value & attendance drafting) ----
# gemini (https://aistudio.google.com/apikey), groq (https://console.groq.com/keys),
# openrouter (https://openrouter.ai/keys), ollama (https://ollama.com, no key)
AI_PROVIDER=gemini
AI_API_KEY=
# More requests at once: keys for other providers, or several comma-separated keys.
# Any provider with a key is a backup when the main one hits its quota or is busy.
GEMINI_API_KEY=
GROQ_API_KEY=
OPENROUTER_API_KEY=
# Optional priority order (default: AI_PROVIDER first, then the rest that have a key)
AI_PROVIDERS=
# 1 = spread requests across all keys in turn
AI_ROTATE=0
# Optional: model / base URL of the main provider
AI_MODEL=
AI_BASE_URL=
# Optional: model for a backup provider, e.g. a stronger Groq model
GROQ_MODEL=
OPENROUTER_MODEL=

# ---- Limits (all OFF by default; 0 = no limit) ----
# Require this code to use protected import/AI endpoints (set it when others can reach the server)
APP_ACCESS_CODE=
# Only these accounts may use the AI and the imports, even if someone else made an account. Emails separated by commas, spaces or new lines; "@school.edu" lets in a whole school domain. Empty = every signed-in account.
ALLOWED_EMAILS=
# Requests per visitor per window (seconds)
AI_RATE_LIMIT=0
AI_RATE_WINDOW=600
# Hard cap on AI calls per day for the whole server (observed-value & attendance drafting)
AI_DAILY_CAP=0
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
