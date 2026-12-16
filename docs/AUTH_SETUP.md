# Accounts, privacy and the email code (OTP)

GradeFlow signs people in with Supabase Auth (project `Grade-flow-ai`). This is what is built, and the few settings that can only be changed in the Supabase dashboard.

## What the app does

- **Every account has its own data.** The learners and grades stay in the browser, saved under the account's own key (`app:<user id>`). Nothing of a teacher's data is sent to or stored on the server, so there is nothing that could leak from it. Two people on one computer never see each other's data: when someone signs out or a different person signs in, everything in memory is cleared first.
- **A new account starts empty.** Data saved before accounts existed (key `app`) is never read by any account. It stays unused in the browser.
- **Pages need a sign-in.** Anyone who is not signed in is sent to the sign-in page.
- **The server checks every request.** `/api/import`, `/api/import-sf10` and `/api/observed-values` ask Supabase who the token belongs to, on every call. No token, an expired token or a missing Supabase setting means no access (the server fails closed).
- **Passwords** are handled only by Supabase (hashed there). The app never stores or logs them. A password needs 8+ characters with a letter and a number.
- **Forgot password** sends a 6-digit code to the email. The code is checked, the new password is saved, and the person signs in again. The answer is the same whether or not the email has an account, so nobody can find out who is registered.
- A new code can be asked for once a minute.

## Settings to do in the Supabase dashboard (Authentication)

The app cannot change these, and without them emails and codes will not work properly:

1. **Email templates** (Authentication → Emails → Templates). The code only arrives if the template contains `{{ .Token }}`.
   - *Confirm signup*: `<h2>Confirm your email</h2><p>Your GradeFlow code is <strong>{{ .Token }}</strong>. It works for a short time only. If you did not ask for it, ignore this email.</p>`
   - *Reset password*: `<h2>Reset your password</h2><p>Your GradeFlow code is <strong>{{ .Token }}</strong>. It works for a short time only. If you did not ask for it, ignore this email.</p>`
2. **Your own email sender (SMTP)** (Authentication → Emails → SMTP Settings). Supabase's built-in sender only delivers to members of your Supabase team and is limited to a few emails an hour. To email any teacher, connect an SMTP service (for example Resend, Brevo or your school's mail server).
3. **Sign-up settings** (Authentication → Sign In / Providers → Email): keep *Confirm email* on, set the minimum password length to 8 and, if your plan allows, turn on leaked-password protection.
4. **Code lifetime** (same page): a short *OTP expiry* (for example 600 seconds) is safer.

## Settings for the computer or host that runs the app

Put these two values in `.env.local` (or in the host's environment variables, for example on Vercel). They are public by design and are never committed to git:

```
NEXT_PUBLIC_SUPABASE_URL=https://<your project>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Never put the `service_role` key anywhere in this app.
