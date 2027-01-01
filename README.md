# EduKIT Web — School Management System (Supabase + Netlify + Brevo)

A plain multi-page website (no single-page app, no build step). 54 pages, one JS module per page.
Data and security live in Supabase (Postgres + Row Level Security). Netlify hosts the site and 5 small server functions. Brevo sends email (its key never reaches the browser).

## 1. Supabase
1. Create a project. Note **Project URL**, **anon key**, **service_role key** (Settings → API). The service_role key is secret: Netlify only.
2. SQL Editor: run `supabase/ALL_IN_ORDER.sql` (this is files 00–07 joined), or run 00, 01, 02, 03, 04, 05, 06, 07 one by one in that order.
3. Authentication → Providers → Email: enable. Set minimum password length 10 or more. Keep "Confirm email" on.
4. Authentication → URL Configuration: Site URL = your Netlify URL. Add Redirect URLs: `https://YOUR-SITE/reset-password.html` and `https://YOUR-SITE/login.html`.
5. Authentication → Sign In / Providers: keep email links in the default (implicit) flow. The reset page reads the token from the link hash.
6. Authentication → Multi-factor: enable TOTP.
7. Optional: Authentication → SMTP → use Brevo SMTP so Supabase's own mails also go through Brevo. Optional on Pro plan: leaked-password protection, CAPTCHA.
8. Storage: `07_storage.sql` creates the private `school-files` bucket. If it errored, create a private bucket with that name and re-run 07.
9. Create the first platform owner: Authentication → Users → Add user (your email + password). Then edit the email in `supabase/08_first_owner.sql` and run it.

## 2. Brevo
Create an account, verify your sender email/domain (Senders & IP), and create an API key (SMTP & API → API keys).

## 3. Netlify
Connect the folder/repo. `netlify.toml` already sets publish = `public` and functions = `netlify/functions`. Add environment variables:

| Name | Value |
|---|---|
| SUPABASE_URL | https://xxxx.supabase.co |
| SUPABASE_ANON_KEY | anon key |
| SUPABASE_SERVICE_ROLE_KEY | service_role key (secret) |
| BREVO_API_KEY | Brevo API key (secret) |
| BREVO_SENDER_EMAIL | verified sender |
| BREVO_SENDER_NAME | e.g. Your School |
| SITE_URL | https://your-site.netlify.app |

Deploy. (Drag-and-drop deploy does not run functions; use Git or the Netlify CLI.)

## 4. First use
1. Log in as the owner → **Owner** page → create a school and its first admin email. The admin receives an invite email (Brevo).
2. Admin logs in, sets a password, and on **Security** turns on two-factor (Settings can require it for all staff).
3. Admin sets up **Settings** (profile, terms, grading, traits) → Subjects, Classes, Staff, Families, Students.
4. Fees → Bills → Payments (bursar); Scores → Approvals → Results → Report cards (teachers/admin); CBT; Portal for parents.

## 5. Import from the old EduKIT app
Admin → **Import**. Choose the EduKIT backup JSON (from the old app's backup button), pick the school if the file has several, run a **preview**, then import. It is safe to run twice (nothing is duplicated). Staff are invited by email (old passwords cannot be carried over). Not imported: accounting journals, stock, behaviour notes, attendance registers, audit history, family-level discounts.

## 6. Notes
- Pages fetch lists in pages of 1000 rows (PostgREST default cap).
- `tests/` holds the database security tests (`rls_test.sql`), a page-load test (`smoke.js`) and a functions test (`functions_test.js`). They need a local Postgres and are documentation only; you do not need them to deploy.
- Rotate keys if ever exposed. Never put the service_role or Brevo key in any file under `public/`.
