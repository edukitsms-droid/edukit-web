// Shared helpers for the Netlify Functions. No npm packages needed (Node 18+ has fetch).
// Secrets come ONLY from Netlify environment variables - they never reach the browser.
// Settings come from Netlify environment variables. If your Netlify plan does not let you set them,
// create the file netlify/functions/_secrets.js (see _secrets.example.js) in your PRIVATE repository instead.
let FILE = {}; try { FILE = require('./_secrets.js'); } catch { /* no file: use environment variables only */ }
const env = (k) => process.env[k] || FILE[k] || '';
// Keep only the address part (https://xxxx.supabase.co) even if something like /rest/v1/ was pasted after it.
const cleanUrl = (u) => { try { const x = new URL(String(u).trim()); return x.origin; } catch { return String(u).trim().replace(/\/+$/, ''); } };
const SB = cleanUrl(env('SUPABASE_URL'));
const SRV = env('SUPABASE_SERVICE_ROLE_KEY').trim();
const ANON = env('SUPABASE_ANON_KEY').trim();
const SITE = (env('SITE_URL') || process.env.URL || '').replace(/\/$/, '');

const SEC_HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (status, obj, extra) => ({ statusCode: status, headers: { ...SEC_HEADERS, ...(extra || {}) }, body: JSON.stringify(obj) });
const ip = (event) => String((event.headers || {})['x-nf-client-connection-ip'] || (event.headers || {})['x-forwarded-for'] || 'unknown').split(',')[0].trim().slice(0, 64);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isEmail = (s) => typeof s === 'string' && s.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const configured = () => SB && SRV && ANON;

// New-style keys (sb_publishable_/sb_secret_) are not JWTs and must be sent only in the apikey header.
const authHeader = (t) => (String(t).startsWith('eyJ') ? { Authorization: 'Bearer ' + t } : {});

async function sb(path, { method = 'GET', body, key = SRV, token, headers } = {}) {
  const res = await fetch(SB + path, {
    method,
    headers: { apikey: key, ...authHeader(token || key), 'Content-Type': 'application/json', ...(headers || {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}
const rpc = (name, args) => sb('/rest/v1/rpc/' + name, { method: 'POST', body: args || {} });
const rest = (path, opts) => sb('/rest/v1/' + path, opts);

// Check the caller's JWT with Supabase itself and load their profile (role, school).
async function caller(event) {
  const h = (event.headers || {}).authorization || (event.headers || {}).Authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!token) return null;
  const u = await sb('/auth/v1/user', { key: ANON, token });
  if (!u.ok || !u.data || !u.data.id) return null;
  const p = await rest('profiles?id=eq.' + encodeURIComponent(u.data.id) + '&active=eq.true&select=id,role,school_id,rights,full_name,email');
  if (!p.ok || !p.data || !p.data[0]) return null;
  let aal = 'aal1';
  try { aal = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).aal || 'aal1'; } catch { /* keep aal1 */ }
  const prof = p.data[0];
  let school = null;
  if (prof.school_id) { const s = await rest('schools?id=eq.' + prof.school_id + '&select=id,name,require_mfa,active'); school = s.data && s.data[0]; }
  const mfaOk = prof.role === 'owner' ? aal === 'aal2' : !(school && school.require_mfa) || aal === 'aal2';
  return { ...prof, aal, school, mfaOk };
}

async function sendBrevo({ to, subject, html }) {
  const key = env('BREVO_API_KEY');
  if (!key) return { ok: false, error: 'Email is not configured (BREVO_API_KEY missing)' };
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST', headers: { 'api-key': key, 'Content-Type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ sender: { email: env('BREVO_SENDER_EMAIL'), name: env('BREVO_SENDER_NAME') || 'EduKIT' }, to: [{ email: to }], subject, htmlContent: html }),
  });
  if (res.ok) return { ok: true };
  let msg = 'Email provider error'; try { msg = (await res.json()).message || msg; } catch { /* ignore */ }
  return { ok: false, error: String(msg).slice(0, 200) };
}
const logEmail = (school_id, sent_by, to_email, template, subject, r) =>
  rest('email_log', { method: 'POST', body: { school_id, sent_by, to_email, template, subject, status: r.ok ? 'sent' : 'failed', error: r.ok ? null : r.error } });

const wrapMail = (school, body) => `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#1f2937"><h2 style="color:#0f4c81;margin:0 0 12px">${esc(school)}</h2>${body}<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0"><p style="font-size:12px;color:#6b7280">This message was sent by ${esc(school)}. If you did not expect it, please ignore it.</p></div>`;

const parse = (event) => { try { return JSON.parse(event.body || '{}'); } catch { return null; } };
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = { SB, SRV, ANON, SITE, json, ip, esc, isEmail, configured, sb, rpc, rest, caller, sendBrevo, logEmail, wrapMail, parse, uuidRe };
