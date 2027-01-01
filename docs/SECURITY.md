# Security design

## Defences
| Threat | Defence |
|---|---|
| One school reading another's data | RLS on every table: `school_id = cur_school()`. Tested in `tests/rls_test.sql`. |
| Parent reading other children | Parents reach data only through `my_children()` policies. |
| Role abuse from the browser | Roles live in `profiles` (server side). Every RPC calls `_need(role)`; UI hiding is cosmetic. |
| Fraudulent money edits | Payments/bills cannot be inserted/updated directly. Only checked RPCs; payments are void-only with a reason; overpayment and over-discount refused; hard deletes blocked by triggers. |
| Score tampering | Draft → submitted → approved workflow; teacher locked after submit; results visible to parents only when published. |
| Cheating in CBT | Answer keys unreadable by students; timing and grading done in the database. |
| Password guessing / credential stuffing | Login through a function: per-IP rate limit, lockout after 5 failures per email in 15 min (30 per IP), identical error for unknown email and wrong password. Password minimum 10 characters. Optional TOTP, enforceable per school (`require_mfa`, checked in DB via JWT aal2). Owner always needs MFA. |
| Automated reconnaissance / scraping | Anonymous role has no table access. Rate limits on RPCs, public admission form (honeypot + per IP/school limits), bulk email (6/hour, 500 recipients). |
| Data theft via XSS | Auto-escaping templates, no inline scripts/handlers, strict CSP, frame-ancestors none, HSTS, nosniff. |
| Secret leakage | Brevo and service_role keys only in Netlify env. Emails' recipients are resolved on the server from the DB, never taken from the browser. |
| Tampering cover-up | Immutable audit log of sensitive actions; security events (lockouts, denied actions) logged. |
| Accidental loss | Soft delete + Trash/restore; backups via Supabase (enable daily backups / PITR on Pro); Export page for CSV. |
| Idle sessions | 30-minute idle sign-out. |

## Honest limits
- Not tested against a live Supabase, Netlify or Brevo (tested on local Postgres 16 with a stand-in for Supabase auth, and a fake client in a browser). Do a trial school first.
- The login lockout is in the Netlify function. Someone who calls Supabase Auth directly with the public anon key bypasses it (Supabase's own limits still apply). Consider CAPTCHA (Supabase Auth settings) and Pro-plan leaked-password protection.
- supabase-js is loaded from the jsDelivr CDN at a pinned version without an integrity hash. To remove this risk, download and host it under `public/assets/vendor/`.
- One email = one account. CBT has no tab-switch detection.
- The Supabase free plan has no point-in-time backup: upgrade or export regularly.
