# Accounts, privacy and the email link

GradeFlow signs people in with Supabase Auth (project `Grade-flow-ai`). This is what is built, and the few settings that can only be changed in the Supabase dashboard.

## What the app does

- **Every account has its own data.** The learners and grades stay in the browser, saved under the account's own key (`app:<user id>`). Nothing of a teacher's data is sent to or stored on the server, so there is nothing that could leak from it. Two people on one computer never see each other's data: when someone signs out or a different person signs in, everything in memory is cleared first.
- **A new account starts empty.** Data saved before accounts existed (key `app`) is never read by any account. It stays unused in the browser.
- **Pages need a sign-in.** Anyone who is not signed in is sent to the sign-in page.
- **The server checks every request.** `/api/import`, `/api/import-sf10` and `/api/observed-values` ask Supabase who the token belongs to, on every call. No token, an expired token or a missing Supabase setting means no access (the server fails closed).
- **Passwords** are handled only by Supabase (hashed there). The app never stores or logs them. A password needs 8+ characters with a letter and a number.
- **Forgot password** sends an email with a link (Supabase's own email). The link opens `/reset-password`, where the new password is typed; afterwards the person signs in again. The answer is the same whether or not the email has an account, so nobody can find out who is registered. A new email can be asked for once a minute.
- **Creating an account** can confirm the email with a link too, when *Confirm email* is on (see below).

## Settings to do in the Supabase dashboard (Authentication)

1. **URL Configuration**: *Site URL* must be the address people open GradeFlow at (for example `http://localhost:3000` while testing, or your real address). Add the same address with `/**` under *Redirect URLs*. The links in the emails bring people back here; any other address is refused.
2. **Sign In / Providers → Email → Confirm email**: turn it **on**. When it is off, anyone can create an account with an email they do not own.
3. **Password length** (Sign In / Providers → Email, or Attack Protection): set the minimum to 8.

### About Supabase's built-in email

Without your own email sender (SMTP), Supabase sends the emails itself, and only to the email addresses of members of your Supabase team, a few emails an hour. That is fine for testing with your own email. To email any teacher, connect an SMTP service (Authentication → Notifications → Emails → SMTP Settings), for example Resend, Brevo or a Gmail App password.

## Settings for the computer or host that runs the app

Put these two values in `.env.local` (or in the host's environment variables, for example on Vercel). They are public by design and are never committed to git:

```
NEXT_PUBLIC_SUPABASE_URL=https://<your project>.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_...
```

Never put the `service_role` key anywhere in this app.
