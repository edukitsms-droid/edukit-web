// TEMPORARY diagnostic. Open /.netlify/functions/health in a browser to see if setup is correct.
// POST {email,password} shows Supabase's exact answer for a login. DELETE THIS FILE once sign-in works.
const { json, ip, SB, SRV, ANON, sb, rpc, rest, parse } = require('./_lib');
const kind = (k) => (!k ? 'MISSING' : k.startsWith('sb_publishable_') ? 'sb_publishable' : k.startsWith('sb_secret_') ? 'sb_secret' : k.startsWith('eyJ') ? 'legacy-jwt' : 'UNKNOWN-FORMAT');
const short = (d) => { try { return JSON.stringify(d).slice(0, 220); } catch { return String(d).slice(0, 220); } };
exports.handler = async (event) => {
  const out = { version: 'health-v1 / login-v2', supabase_url_set: !!SB, supabase_url_looks_ok: /^https:\/\/[a-z0-9]+\.supabase\.co$/.test(SB), anon_key: kind(ANON), service_key: kind(SRV) };
  if (!SB || !ANON) return json(200, { ...out, problem: 'SUPABASE_URL or SUPABASE_ANON_KEY missing in _secrets.js / environment' });
  const fake = await sb('/auth/v1/token?grant_type=password', { method: 'POST', key: ANON, body: { email: 'nobody@example.invalid', password: 'not-a-real-password' } });
  out.anon_key_test = { status: fake.status, answer: short(fake.data), expected: '400 with invalid_credentials (means the key and URL are right)' };
  const rl = await rpc('hit_rate_limit', { p_key: 'health:' + ip(event), p_max: 10, p_window_sec: 60 });
  out.service_key_test = { status: rl.status, answer: short(rl.data), expected: '200 (means the secret key works and the database functions exist)' };
  const ow = await rest('profiles?role=eq.owner&select=email,active');
  out.owners = ow.ok ? ow.data : { status: ow.status, answer: short(ow.data) };
  if (event.httpMethod === 'POST') {
    if (rl.ok && rl.data === false) return json(429, { ...out, error: 'slow down' });
    const b = parse(event) || {};
    const r = await sb('/auth/v1/token?grant_type=password', { method: 'POST', key: ANON, body: { email: String(b.email || '').trim().toLowerCase(), password: String(b.password || '') } });
    out.your_login = { status: r.status, ok: r.ok, supabase_says: r.ok ? 'LOGIN OK' : short(r.data) };
  }
  return json(200, out);
};
