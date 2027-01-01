// Send school emails through Brevo. The browser never sends an address or the Brevo key:
// it names WHAT to send (a template + who: a class, all parents, or specific students) and this function
// looks up the recipients in the database for the caller's own school.
const { json, configured, rpc, rest, caller, sendBrevo, logEmail, wrapMail, esc, parse, uuidRe, isEmail } = require('./_lib');

const money = (n, cur) => (cur || 'NGN') + ' ' + Number(n).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const uniq = (a) => [...new Set(a.filter(isEmail).map((x) => x.toLowerCase()))];

async function familyEmails(schoolId, studentIds) {
  const st = await rest('students?school_id=eq.' + schoolId + '&deleted_at=is.null&id=in.(' + studentIds.join(',') + ')&select=id,family_id');
  const fams = [...new Set((st.data || []).map((s) => s.family_id).filter(Boolean))];
  const map = {};
  if (fams.length) {
    const f = await rest('families?id=in.(' + fams.join(',') + ')&select=id,father_email,mother_email,guardian_email');
    (f.data || []).forEach((x) => { map[x.id] = uniq([x.father_email, x.mother_email, x.guardian_email]); });
  }
  const links = await rest('parent_students?student_id=in.(' + studentIds.join(',') + ')&select=student_id,parent_id');
  const pids = [...new Set((links.data || []).map((l) => l.parent_id))];
  const pe = {};
  if (pids.length) { const p = await rest('profiles?id=in.(' + pids.join(',') + ')&active=eq.true&select=id,email'); (p.data || []).forEach((x) => { pe[x.id] = x.email; }); }
  const out = {};
  (st.data || []).forEach((s) => { out[s.id] = uniq([...(map[s.family_id] || []), ...(links.data || []).filter((l) => l.student_id === s.id).map((l) => pe[l.parent_id])]); });
  return out;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!configured()) return json(500, { error: 'The site is not configured yet.' });
  const me = await caller(event);
  if (!me || !me.mfaOk || !['admin', 'bursar'].includes(me.role)) return json(403, { error: 'Not allowed.' });
  if (me.school && !me.school.active) return json(403, { error: 'This school account is switched off.' });
  const b = parse(event);
  if (!b) return json(400, { error: 'Bad request.' });
  if (!(await rpc('hit_rate_limit', { p_key: 'mail:' + me.id, p_max: 6, p_window_sec: 3600 })).data) return json(429, { error: 'You have sent several bulk emails this hour. Please wait before sending more.' });
  const sid = me.school_id, school = me.school.name;
  const sc = await rest('schools?id=eq.' + sid + '&select=currency');
  const cur = sc.data && sc.data[0] && sc.data[0].currency;
  const jobs = []; // {to, subject, html, template}

  if (b.template === 'fee_reminder') {
    if (me.role !== 'admin' && me.role !== 'bursar') return json(403, { error: 'Not allowed.' });
    let q = 'v_student_balances?school_id=eq.' + sid + '&balance=gt.0&status=eq.active&select=student_id,first_name,last_name,balance,class_id';
    if (Array.isArray(b.student_ids) && b.student_ids.length) { const ids = b.student_ids.filter((x) => uuidRe.test(x)).slice(0, 300); if (!ids.length) return json(400, { error: 'No valid students.' }); q += '&student_id=in.(' + ids.join(',') + ')'; }
    else if (uuidRe.test(b.class_id || '')) q += '&class_id=eq.' + b.class_id;
    const bal = await rest(q + '&limit=300');
    const ids = (bal.data || []).map((r) => r.student_id);
    if (!ids.length) return json(200, { ok: true, sent: 0, failed: 0, note: 'Nobody owes fees in this selection.' });
    const em = await familyEmails(sid, ids);
    const byEmail = {};
    (bal.data || []).forEach((r) => (em[r.student_id] || []).forEach((e) => { (byEmail[e] = byEmail[e] || []).push(r); }));
    const note = String(b.message || '').slice(0, 600);
    Object.entries(byEmail).forEach(([to, rows]) => {
      const lines = rows.map((r) => `<li>${esc(r.first_name + ' ' + r.last_name)}: <b>${esc(money(r.balance, cur))}</b></li>`).join('');
      jobs.push({ to, template: 'fee_reminder', subject: 'School fees reminder - ' + school, html: wrapMail(school, `<p>Dear Parent/Guardian,</p><p>This is a reminder of the outstanding school fees:</p><ul>${lines}</ul>${note ? '<p>' + esc(note) + '</p>' : ''}<p>Please ignore this message if you have already paid. Thank you.</p>`) });
    });
  } else if (b.template === 'announcement') {
    if (me.role !== 'admin') return json(403, { error: 'Only the admin can email announcements.' });
    const title = String(b.title || '').trim().slice(0, 150), body = String(b.body || '').trim().slice(0, 4000);
    if (!title || !body) return json(400, { error: 'Enter a title and a message.' });
    let emails = [];
    const aud = b.audience;
    if (aud === 'parents') {
      let q = 'students?school_id=eq.' + sid + '&deleted_at=is.null&status=eq.active&select=id&limit=2000';
      if (uuidRe.test(b.class_id || '')) q += '&class_id=eq.' + b.class_id;
      const s = await rest(q); const em = await familyEmails(sid, (s.data || []).map((x) => x.id));
      emails = uniq(Object.values(em).flat());
    } else if (aud === 'staff') {
      const p = await rest('profiles?school_id=eq.' + sid + '&role=in.(admin,bursar,teacher)&active=eq.true&select=email&limit=500'); emails = uniq((p.data || []).map((x) => x.email));
    } else return json(400, { error: 'Choose parents or staff.' });
    emails.slice(0, 500).forEach((to) => jobs.push({ to, template: 'announcement', subject: title + ' - ' + school, html: wrapMail(school, `<h3>${esc(title)}</h3>` + esc(body).replace(/\n/g, '<br>')) }));
  } else if (b.template === 'results_published') {
    if (me.role !== 'admin') return json(403, { error: 'Only the admin can send this.' });
    if (!uuidRe.test(b.class_id || '') || !uuidRe.test(b.term_id || '')) return json(400, { error: 'Choose a class and term.' });
    const pub = await rest('report_publications?school_id=eq.' + sid + '&class_id=eq.' + b.class_id + '&term_id=eq.' + b.term_id + '&select=class_id');
    if (!pub.data || !pub.data.length) return json(400, { error: 'Publish the results first.' });
    const s = await rest('enrollments?school_id=eq.' + sid + '&class_id=eq.' + b.class_id + '&term_id=eq.' + b.term_id + '&select=student_id&limit=1000');
    const em = await familyEmails(sid, (s.data || []).map((x) => x.student_id));
    uniq(Object.values(em).flat()).forEach((to) => jobs.push({ to, template: 'results', subject: 'Results are ready - ' + school, html: wrapMail(school, '<p>Dear Parent/Guardian,</p><p>Your child\'s results are now available. Please sign in to the parent portal to view and print the report card.</p>') }));
  } else return json(400, { error: 'Unknown email type.' });

  if (jobs.length > 500) return json(400, { error: 'Too many recipients in one send.' });
  let sent = 0, failed = 0, firstErr = null;
  for (let i = 0; i < jobs.length; i += 10) {
    await Promise.all(jobs.slice(i, i + 10).map(async (j) => {
      const r = await sendBrevo(j); await logEmail(sid, me.id, j.to, j.template, j.subject, r);
      if (r.ok) sent++; else { failed++; firstErr = firstErr || r.error; }
    }));
  }
  return json(200, { ok: failed === 0, sent, failed, error: firstErr });
};
