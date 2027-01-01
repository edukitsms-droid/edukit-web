// Login with lockout and rate limiting. The browser sends email + password here (never straight to Supabase),
// so every attempt is counted. 5 wrong passwords for one email => locked 15 minutes. 30 wrong from one IP => locked.
const { json, ip, isEmail, configured, sb, rpc, ANON, parse } = require('./_lib');

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!configured()) return json(500, { error: 'The site is not configured yet.' });
  const b = parse(event);
  if (!b || !isEmail(b.email) || typeof b.password !== 'string' || b.password.length < 1 || b.password.length > 200)
    return json(400, { error: 'Enter your email and password.' });
  const email = b.email.trim().toLowerCase(), addr = ip(event);

  const rl = await rpc('hit_rate_limit', { p_key: 'login:' + addr, p_max: 40, p_window_sec: 60 });
  if (rl.ok && rl.data === false) return json(429, { error: 'Too many attempts. Please wait a minute.' });
  const lk = await rpc('login_locked', { p_email: email, p_ip: addr });
  if (lk.ok && lk.data === true) return json(429, { error: 'Too many wrong attempts. This login is locked for 15 minutes.' });

  const r = await sb('/auth/v1/token?grant_type=password', { method: 'POST', key: ANON, body: { email, password: b.password } });
  await rpc('login_record', { p_email: email, p_ip: addr, p_ok: r.ok });
  if (!r.ok || !r.data || !r.data.access_token) return json(401, { error: 'Wrong email or password.' });   // same message for unknown email and wrong password
  const { access_token, refresh_token, expires_in } = r.data;
  return json(200, { access_token, refresh_token, expires_in });
};
