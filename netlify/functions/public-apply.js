// Public admission form. GET ?s=<school id> returns only the school name. POST stores an application
// (honeypot + per-IP and per-school rate limits + strict validation). Applications are only readable by that school's admin.
const { json, ip, isEmail, configured, rpc, rest, uuidRe, parse, sendBrevo, logEmail, wrapMail, esc } = require('./_lib');
const clip = (v, n) => (v == null ? null : String(v).trim().slice(0, n) || null);

exports.handler = async (event) => {
  if (!configured()) return json(500, { error: 'The site is not configured yet.' });
  const qs = event.queryStringParameters || {};
  if (event.httpMethod === 'GET') {
    if (!uuidRe.test(qs.s || '')) return json(404, { error: 'School not found.' });
    if (!(await rpc('hit_rate_limit', { p_key: 'applyinfo:' + ip(event), p_max: 60, p_window_sec: 60 })).data) return json(429, { error: 'Slow down.' });
    const s = await rest('schools?id=eq.' + qs.s + '&active=eq.true&select=name');
    if (!s.data || !s.data[0]) return json(404, { error: 'School not found.' });
    const c = await rest('classes?school_id=eq.' + qs.s + '&deleted_at=is.null&select=name,arm,level&order=level.asc,name.asc');
    return json(200, { name: s.data[0].name, classes: (c.data || []).map((x) => (x.name + (x.arm ? ' ' + x.arm : '')).trim()) });
  }
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  const b = parse(event);
  if (!b) return json(400, { error: 'Bad request.' });
  if (b.website) return json(200, { ok: true });                                   // honeypot: bots fill this hidden field; pretend success
  if (!uuidRe.test(b.school_id || '')) return json(400, { error: 'School not found.' });
  const a = ip(event);
  if (!(await rpc('hit_rate_limit', { p_key: 'apply:' + a, p_max: 5, p_window_sec: 3600 })).data) return json(429, { error: 'Too many applications from this connection. Try again later.' });
  if (!(await rpc('hit_rate_limit', { p_key: 'applyschool:' + b.school_id, p_max: 200, p_window_sec: 86400 })).data) return json(429, { error: 'The form is busy. Please try again tomorrow.' });
  const s = await rest('schools?id=eq.' + b.school_id + '&active=eq.true&select=id,name');
  if (!s.data || !s.data[0]) return json(404, { error: 'School not found.' });
  const row = {
    school_id: b.school_id, child_first_name: clip(b.child_first_name, 80), child_last_name: clip(b.child_last_name, 80),
    gender: ['Male', 'Female'].includes(b.gender) ? b.gender : null, date_of_birth: /^\d{4}-\d{2}-\d{2}$/.test(b.date_of_birth || '') ? b.date_of_birth : null,
    class_applied: clip(b.class_applied, 60), parent_name: clip(b.parent_name, 120), parent_phone: clip(b.parent_phone, 30),
    parent_email: isEmail(b.parent_email) ? b.parent_email.trim().toLowerCase() : null, address: clip(b.address, 300), previous_school: clip(b.previous_school, 160), notes: clip(b.notes, 800),
  };
  if (!row.child_first_name || !row.child_last_name || !row.parent_name || (!row.parent_phone && !row.parent_email)) return json(400, { error: 'Please fill in the child\'s name, the parent\'s name and a phone number or email.' });
  const r = await rest('admission_applications', { method: 'POST', body: row });
  if (!r.ok) return json(500, { error: 'Could not save the application. Please try again.' });
  if (row.parent_email) {
    const subject = 'We received your application - ' + s.data[0].name;
    const m = await sendBrevo({ to: row.parent_email, subject, html: wrapMail(s.data[0].name, `<p>Dear ${esc(row.parent_name)},</p><p>We have received the admission application for <b>${esc(row.child_first_name + ' ' + row.child_last_name)}</b>. The school will contact you.</p>`) });
    await logEmail(s.data[0].id, null, row.parent_email, 'application_received', subject, m);
  }
  return json(200, { ok: true });
};
