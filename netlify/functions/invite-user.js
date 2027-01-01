// Create a login for a staff member / parent / student and email them a link to set their own password.
// Admins invite into their own school only. The platform owner invites the first admin of a school.
const { json, ip, isEmail, configured, sb, rpc, rest, caller, sendBrevo, logEmail, wrapMail, esc, SITE, parse, uuidRe } = require('./_lib');
const STAFF_RIGHTS = ['registrar', 'stock', 'medical', 'cbt', 'library', 'finance_view'];

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!configured()) return json(500, { error: 'The site is not configured yet.' });
  const me = await caller(event);
  if (!me || !me.mfaOk) return json(401, { error: 'Please sign in again.' });
  if (me.school && !me.school.active) return json(403, { error: 'This school account is switched off.' });
  if (!(await rpc('hit_rate_limit', { p_key: 'invite:' + me.id, p_max: 60, p_window_sec: 3600 })).data) return json(429, { error: 'Too many invitations. Try again later.' });
  const b = parse(event);
  if (!b || !isEmail(b.email)) return json(400, { error: 'Enter a valid email address.' });
  const email = b.email.trim().toLowerCase();
  const name = String(b.full_name || '').trim();
  if (name.length < 2 || name.length > 120) return json(400, { error: 'Enter the full name.' });
  const role = String(b.role || '');
  let schoolId;
  if (me.role === 'owner') { if (role !== 'admin' || !uuidRe.test(b.school_id || '')) return json(403, { error: 'The owner can only invite a school admin.' }); schoolId = b.school_id; }
  else if (me.role === 'admin') { if (!['admin', 'bursar', 'teacher', 'parent', 'student'].includes(role)) return json(400, { error: 'Unknown role.' }); schoolId = me.school_id; }
  else return json(403, { error: 'Only the school admin can invite people.' });
  const rights = role === 'bursar' || role === 'teacher' ? (Array.isArray(b.rights) ? b.rights.filter((x) => STAFF_RIGHTS.includes(x)) : []) : [];
  const phone = b.phone ? String(b.phone).slice(0, 30) : null;

  const sch = await rest('schools?id=eq.' + schoolId + '&select=id,name');
  if (!sch.data || !sch.data[0]) return json(404, { error: 'School not found.' });
  const schoolName = sch.data[0].name;

  // children this parent/student belongs to must be in the same school
  let studentIds = [];
  if (role === 'parent' || role === 'student') {
    studentIds = (Array.isArray(b.student_ids) ? b.student_ids : []).filter((x) => uuidRe.test(x)).slice(0, 12);
    if (!studentIds.length) return json(400, { error: 'Choose the student(s) this login belongs to.' });
    if (role === 'student' && studentIds.length !== 1) return json(400, { error: 'A student login belongs to exactly one student.' });
    const q = await rest('students?id=in.(' + studentIds.join(',') + ')&school_id=eq.' + schoolId + '&select=id');
    if (!q.ok || (q.data || []).length !== studentIds.length) return json(400, { error: 'A selected student is not in this school.' });
  }

  const pw = require('crypto').randomBytes(24).toString('base64url') + 'aA1!';
  const created = await sb('/auth/v1/admin/users', { method: 'POST', body: { email, password: pw, email_confirm: true } });
  if (!created.ok || !created.data || !created.data.id) return json(409, { error: 'This email cannot be used (it may already have an account).' });
  const uid = created.data.id;
  const prof = await rest('profiles', { method: 'POST', body: { id: uid, school_id: schoolId, role, rights, full_name: name, email, phone } });
  if (!prof.ok) { await sb('/auth/v1/admin/users/' + uid, { method: 'DELETE' }); return json(400, { error: 'Could not create the profile.' }); }
  if (role === 'parent') await rest('parent_students', { method: 'POST', body: studentIds.map((s) => ({ parent_id: uid, student_id: s, school_id: schoolId })) });
  if (role === 'student') await rest('students?id=eq.' + studentIds[0], { method: 'PATCH', body: { user_id: uid } });

  const link = await sb('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'recovery', email, redirect_to: SITE + '/reset-password.html' } });
  const url = link.data && (link.data.action_link || (link.data.properties && link.data.properties.action_link));
  let mail = { ok: false, error: 'No link' };
  if (url) {
    const subject = 'Your ' + schoolName + ' account';
    const html = wrapMail(schoolName, `<p>Hello ${esc(name)},</p><p>An account has been created for you as <b>${esc(role)}</b>. Click the button to choose your password.</p><p><a href="${esc(url)}" style="background:#0f4c81;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none;display:inline-block">Set my password</a></p><p style="font-size:13px;color:#6b7280">This link works once and expires. After that, use "Forgot password" on the login page.</p>`);
    mail = await sendBrevo({ to: email, subject, html });
    await logEmail(schoolId, me.id, email, 'invite', subject, mail);
  }
  await rest('security_events', { method: 'POST', body: { school_id: schoolId, actor: me.id, kind: 'user_invited', detail: { role, ip: ip(event) } } });
  return json(200, { ok: true, user_id: uid, emailed: mail.ok, email_error: mail.ok ? null : mail.error });
};
