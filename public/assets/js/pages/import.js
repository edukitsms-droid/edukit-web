// Import a backup file made by the old single-file EduKIT app into THIS school.
// Runs in the admin's own browser session, so every row goes through the normal security rules.
// Safe to run twice: rows are matched on admission number, family code, bill number, receipt number, etc.
import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, busy, toast, confirmBox, N, csv } from '../ui.js';
import { callFn } from '../core.js';

const lc = (v) => String(v ?? '').trim().toLowerCase();
const first = (...v) => v.find((x) => x !== undefined && x !== null && x !== '');
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };
const termNo = (t) => { const s = lc(t); return /third|\b3\b|3rd/.test(s) ? 3 : /second|\b2\b|2nd/.test(s) ? 2 : 1; };
const sessionOf = (s) => { const m = String(s || '').match(/(\d{4})\D+(\d{2,4})/); if (!m) return null; const a = +m[1]; let b = +m[2]; if (b < 100) b = Math.floor(a / 100) * 100 + b; return a + '/' + b; };
const isoDate = (d) => { if (!d) return null; const s = String(d).trim(); let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return m[0]; m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); if (m) return `${m[3]}-${String(m[2]).padStart(2, '0')}-${String(m[1]).padStart(2, '0')}`; const t = new Date(s); return isNaN(t) ? null : t.toISOString().slice(0, 10); };
const person = (p) => { p = p || {}; return { name: first(p.name, p.n, p.fullname) || null, phone: first(p.wa, p.phone, p.tel, p.mob, p.whatsapp) || null, email: lc(first(p.email, p.mail)) || null }; };
const secOf = (s) => (/^(jss|ss|sec)/i.test(String(s || '')) ? 'secondary' : 'primary');
const methodOf = (m) => { const s = lc(m); return /transfer|bank/.test(s) ? 'transfer' : /pos/.test(s) ? 'pos' : /cheque|check/.test(s) ? 'cheque' : /online|card|paystack|flutter/.test(s) ? 'online' : 'cash'; };

function normalise(raw, sid) {
  const pick = (k) => (Array.isArray(raw[k]) ? raw[k].filter((x) => x && (sid ? x.sid == sid || x.sid == null : true)) : []);
  const obj = (k) => (raw[k] && typeof raw[k] === 'object' && !Array.isArray(raw[k]) ? raw[k] : {});
  const sch = (raw.schools || []).find((s) => s.id == sid) || raw.school || {};
  return { sch, classes: pick('classes'), subjects: pick('subjects'), students: pick('students'), families: pick('families').length ? pick('families') : pick('fam'), fees: pick('fees'), bills: pick('bills'), wal: pick('wal'), pays: pick('pays'),
    users: (raw.users || []).filter((u) => u && u.sid == sid), alloc: pick('alloc'), scores: obj('scores'), sstat: obj('sstat'), prevdebt: obj('prevdebt') };
}

run(async () => {
  const { sb, me, main, school } = await boot({ page: 'import', title: 'Import EduKIT data', roles: ['admin'] });
  let raw = null, D = null, plan = null, report = [];
  mount(main, html`${title('Import data from the old EduKIT app', 'Bring your students, families, fees, bills, payments and scores into this school.')}
    <div class="alert info"><b>Before you start:</b> in the OLD app open <i>Settings → Backup</i> and download the backup file (.json). Choose it here. You will see a preview first; nothing is written until you press <b>Run import</b>. You can safely run an import again — records already imported are skipped.</div>
    <div class="card"><div class="fg"><label>Backup file from the old app</label><input type="file" id="fl" accept=".json,application/json"></div><div id="sc"></div></div><div id="pv"></div><div id="lg"></div>`);
  $('#fl').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { raw = JSON.parse(await f.text()); } catch { return toast('That file is not a valid backup (it cannot be read as JSON).', 'bad'); }
    if (!raw || typeof raw !== 'object' || (!raw.students && !raw.users && !raw.classes)) return toast('This does not look like an EduKIT backup.', 'bad');
    const schools = raw.schools || (raw.school ? [raw.school] : []);
    if (schools.length > 1) { mount($('#sc'), html`<div class="fg"><label>The file has several schools. Which one do you want to import into this school?</label><select id="sel">${schools.map((s) => html`<option value="${s.id}">${s.name}</option>`)}</select></div><button class="btn" id="ok">Continue</button>`); $('#ok').onclick = () => prepare($('#sel').value); }
    else prepare(schools[0] ? schools[0].id : raw.sid);
  };

  function prepare(sid) {
    D = normalise(raw, sid); const w = [];
    const clsLabel = (c) => (c.name + (c.arm ? ' ' + c.arm : '')).trim();
    const classIds = new Set(D.classes.map((c) => c.id));
    if (!D.students.length) w.push('No students found in the file for this school.');
    const noAdm = D.students.filter((s) => !first(s.adm, s.admno)).length; if (noAdm) w.push(noAdm + ' student(s) have no admission number; they will get IMP-numbers.');
    const orphan = D.students.filter((s) => s.cls && !classIds.has(s.cls) && !D.classes.some((c) => lc(clsLabel(c)) === lc(s.cls) || lc(c.name) === lc(s.cls))).length; if (orphan) w.push(orphan + ' student(s) belong to a class that is not in the file; they are imported without a class.');
    if (D.sch.w && (N(D.sch.w[0]) !== N(school.ca1_max) || N(D.sch.w[1]) !== N(school.ca2_max) || N(D.sch.w[2]) !== N(school.exam_max))) w.push(`Score weights differ: the old school used ${D.sch.w.join(' / ')} and this school uses ${school.ca1_max} / ${school.ca2_max} / ${school.exam_max}. You can tick the box below to adopt the old weights so the scores fit.`);
    w.push('Not imported: accounting journals, stock records, behaviour/progress notes, attendance registers, passwords and WhatsApp/audit history. Term attendance totals and report comments must be re-entered for old terms if you need them.');
    w.push('Old terms use each student\'s CURRENT class for the class list. Bills keep the class they were billed under.');
    const bills = D.bills.length, pays = D.wal.filter((x) => x.cl === 'School Fees Received' && x.entry === 'Inflow').length + D.pays.length;
    plan = { sid, w };
    const counts = [['Classes', D.classes.length], ['Subjects', D.subjects.length], ['Families', D.families.length], ['Students', D.students.length], ['Fee amounts', D.fees.length], ['Bills', bills], ['Payments', pays], ['Score records', Object.keys(D.scores).length], ['Previous debts', Object.keys(D.prevdebt).length], ['Staff accounts (invited separately)', D.users.filter((u) => ['admin', 'teacher', 'bursar'].includes(staffRole(u))).length]];
    mount($('#pv'), html`<div class="card"><h2>Preview — ${D.sch.name || 'school'}</h2><div class="grid g4 mb">${counts.map(([l, n]) => html`<div class="stat"><b>${n}</b><span>${l}</span></div>`)}</div>
      ${w.map((x) => html`<div class="alert warn">${x}</div>`)}
      <div class="fg"><label><input type="checkbox" id="ow" ${D.sch.w && (N(D.sch.w[0]) !== N(school.ca1_max) || N(D.sch.w[1]) !== N(school.ca2_max) || N(D.sch.w[2]) !== N(school.exam_max)) ? 'checked' : ''}> Use the old score weights (CA1/CA2/Exam) in this school</label></div>
      <button class="btn pri" id="go" ${D.students.length ? '' : 'disabled'}>Run import</button></div>`);
    $('#go').onclick = (e) => busy(e.target, start);
  }
  const staffRole = (u) => (u.role === 'admin' ? 'admin' : /burs|account/i.test(u.role || '') ? 'bursar' : u.role === 'teacher' ? 'teacher' : null);

  const lg = (t) => { report.push(t); const el = $('#lg'); if (el) mount(el, html`<div class="card"><h2>Import log</h2><pre class="sm" style="white-space:pre-wrap">${report.join('\n')}</pre></div>`); };

  async function start() {
    if (!(await confirmBox(`Import ${D.students.length} students and their records into ${me.school.name}? Existing records are kept; matching ones are skipped.`, 'Run import'))) return;
    report = []; const sid = me.school_id; const warn = [];
    // ---- classes
    const clsLabel = (c) => (c.name + (c.arm ? ' ' + c.arm : '')).trim();
    const exC = ok(await sb.from('classes').select('id,name,arm').is('deleted_at', null)); const cKey = (n, a) => lc(n) + '|' + lc(a || '');
    const cByKey = Object.fromEntries(exC.map((c) => [cKey(c.name, c.arm), c.id])); const classMap = {}, classByName = {};
    const ordered = [...D.classes].sort((a, b) => (secOf(a.sec) === 'secondary') - (secOf(b.sec) === 'secondary') || (parseInt((a.name.match(/\d+/) || [])[0]) || 0) - (parseInt((b.name.match(/\d+/) || [])[0]) || 0));
    let nC = 0;
    for (const [i, c] of ordered.entries()) { const k = cKey(c.name, c.arm); if (!cByKey[k]) { const lvl = (secOf(c.sec) === 'secondary' ? 20 : 0) + (parseInt((String(c.name).match(/\d+/) || [])[0]) || i + 1);
        const r = ok(await sb.from('classes').insert({ school_id: sid, name: String(c.name).trim(), arm: String(c.arm || '').trim(), section: secOf(c.sec), level: lvl }).select('id').single()); cByKey[k] = r.id; nC++; }
      classMap[c.id] = cByKey[k]; classByName[lc(clsLabel(c))] = cByKey[k]; classByName[lc(c.name)] = classByName[lc(c.name)] || cByKey[k]; }
    const cls = (v) => classMap[v] || classByName[lc(v)] || null; lg(`Classes: ${nC} created, ${D.classes.length - nC} already existed`);
    // ---- subjects
    const exS = ok(await sb.from('subjects').select('id,name').is('deleted_at', null)); const sByName = Object.fromEntries(exS.map((s) => [lc(s.name), s.id])); const subMap = {}; let nS = 0;
    for (const s of D.subjects) { const k = lc(s.name); if (!k) continue; if (!sByName[k]) { const r = ok(await sb.from('subjects').insert({ school_id: sid, name: String(s.name).trim(), code: s.code || null }).select('id').single()); sByName[k] = r.id; nS++; } subMap[s.id] = sByName[k]; }
    lg(`Subjects: ${nS} created, ${D.subjects.length - nS} already existed`);
    // ---- families
    const famMap = {}; const famRows = D.families.map((f, i) => { const fa = person(f.father), mo = person(f.mother), gu = person((f.others || [])[0] || (f.contacts || []).find((c) => !/father|mother/i.test(c.rel || '')));
      return { old: f.id, row: { school_id: sid, code: String(first(f.fid, 'IMP-F' + (i + 1))).slice(0, 30), family_name: String(first(f.name, fa.name, mo.name, 'Family ' + (i + 1))).slice(0, 120), father_name: fa.name, father_phone: fa.phone, father_email: fa.email, mother_name: mo.name, mother_phone: mo.phone, mother_email: mo.email, guardian_name: gu.name, guardian_phone: gu.phone, guardian_email: gu.email } }; });
    for (const part of chunk(famRows, 200)) { const r = ok(await sb.from('families').upsert(part.map((x) => x.row), { onConflict: 'school_id,code' }).select('id,code')); const byCode = Object.fromEntries(r.map((x) => [x.code, x.id])); part.forEach((x) => { famMap[x.old] = byCode[x.row.code]; }); }
    lg(`Families: ${famRows.length} processed`);
    // ---- students
    const stuMap = {}, stuInfo = {}; const sRows = D.students.map((s, i) => { const full = String(first(s.name, [s.sn, s.fn, s.on].filter(Boolean).join(' '), 'Unknown')).trim(); const parts = full.split(/\s+/);
      const adm = String(first(s.adm, s.admno, 'IMP-' + (i + 1))).trim().slice(0, 40); const fn = String(first(s.fn, parts.length > 1 ? parts.slice(1).join(' ') : parts[0])).slice(0, 60), ln = String(first(s.sn, parts[0])).slice(0, 60);
      const status = /grad/i.test(s.status || '') ? 'graduated' : /left|withdr|inactive/i.test(s.status || '') ? 'withdrawn' : /transf/i.test(s.status || '') ? 'transferred' : 'active';
      return { old: s.id, subs: s.subs || [], clsNew: cls(s.cls), row: { school_id: sid, admission_no: adm, first_name: fn || 'Unknown', last_name: ln || 'Unknown', other_names: s.on || null, gender: /^f/i.test(s.gender || '') ? 'Female' : /^m/i.test(s.gender || '') ? 'Male' : null, date_of_birth: isoDate(s.dob),
        class_id: cls(s.cls), family_id: famMap[s.fam] || null, status, student_type: 'returning', admitted_on: isoDate(s.dadm), address: s.address || null, state_of_origin: s.state || null, nationality: s.nat || null, religion: s.religion || null } }; });
    for (const part of chunk(sRows, 200)) { const r = ok(await sb.from('students').upsert(part.map((x) => x.row), { onConflict: 'school_id,admission_no' }).select('id,admission_no,class_id')); const byAdm = Object.fromEntries(r.map((x) => [x.admission_no, x])); part.forEach((x) => { const n = byAdm[x.row.admission_no]; if (n) { stuMap[x.old] = n.id; stuInfo[x.old] = { cls: n.class_id, subs: new Set(x.subs.map((y) => subMap[y]).filter(Boolean)) }; } }); }
    lg(`Students: ${Object.keys(stuMap).length} processed`);
    // ---- student subjects + class subjects
    const ss = [], cs = new Set(); sRows.forEach((x) => { const id = stuMap[x.old]; if (!id) return; x.subs.forEach((y) => { if (subMap[y]) { ss.push({ student_id: id, subject_id: subMap[y], school_id: sid }); if (x.clsNew) cs.add(x.clsNew + '|' + subMap[y]); } }); });
    for (const part of chunk(ss, 500)) ok(await sb.from('student_subjects').upsert(part, { onConflict: 'student_id,subject_id', ignoreDuplicates: true }));
    const csRows = [...cs].map((k) => { const [c, s] = k.split('|'); return { class_id: c, subject_id: s, school_id: sid }; }); for (const part of chunk(csRows, 500)) ok(await sb.from('class_subjects').upsert(part, { onConflict: 'class_id,subject_id', ignoreDuplicates: true }));
    lg(`Subjects offered: ${ss.length} student links, ${csRows.length} class links`);
    // ---- score weights
    if ($('#ow') && $('#ow').checked && D.sch.w) { ok(await sb.from('schools').update({ ca1_max: N(D.sch.w[0]), ca2_max: N(D.sch.w[1]), exam_max: N(D.sch.w[2]) }).eq('id', sid)); lg('Score weights set to ' + D.sch.w.join(' / ')); }
    const mx = $('#ow') && $('#ow').checked && D.sch.w ? D.sch.w.map(N) : [N(school.ca1_max), N(school.ca2_max), N(school.exam_max)];
    // ---- terms
    const need = new Map(); const addT = (ses, t) => { const s = sessionOf(ses); if (s) need.set(s + '|' + termNo(t), { session: s, term: termNo(t) }); };
    D.bills.forEach((b) => addT(b.session, b.term)); Object.keys(D.scores).forEach((k) => { const p = k.split('|'); addT(p[2], p[3]); }); addT(D.sch.session, D.sch.term);
    const exT = ok(await sb.from('academic_terms').select('id,session,term,is_current')); const termMap = Object.fromEntries(exT.map((t) => [t.session + '|' + t.term, t.id])); let haveCur = exT.some((t) => t.is_current);
    for (const [k, t] of [...need].sort()) { if (termMap[k]) continue; const isCur = !haveCur && sessionOf(D.sch.session) === t.session && termNo(D.sch.term) === t.term;
      if (isCur) { termMap[k] = ok(await sb.rpc('open_term', { p_session: t.session, p_term: t.term, p_starts: null, p_ends: null, p_next: null, p_days: null })); haveCur = true; }
      else termMap[k] = ok(await sb.from('academic_terms').insert({ school_id: sid, session: t.session, term: t.term, is_current: false }).select('id').single()).id; }
    lg(`Terms: ${need.size} needed`);
    // ---- enrollments (class lists per term)
    const enr = Object.values(stuMap).length ? sRows.filter((x) => stuMap[x.old] && x.clsNew).map((x) => ({ student_id: stuMap[x.old], class_id: x.clsNew })) : [];
    let nE = 0; for (const tid of Object.values(termMap)) for (const part of chunk(enr, 500)) nE += ok(await sb.rpc('import_enroll', { p_term: tid, p_rows: part })); lg(`Class lists: ${nE} enrolment(s) added`);
    // ---- fees
    const fNames = [...new Set(D.fees.map((f) => String(f.item || '').trim()).filter(Boolean))];
    if (fNames.length) { const fi = ok(await sb.from('fee_items').upsert(fNames.map((n) => ({ school_id: sid, name: n.slice(0, 80) })), { onConflict: 'school_id,name', ignoreDuplicates: true }).select('id,name')); let all = ok(await sb.from('fee_items').select('id,name')); const fid = Object.fromEntries(all.map((x) => [x.name, x.id]));
      const rows = {}; let miss = 0; D.fees.forEach((f) => { const c = cls(first(f.cls, f.cn)) || cls(f.cn); const id = fid[String(f.item || '').trim().slice(0, 80)]; if (!c || !id) { miss++; return; } rows[id + '|' + c] = { fee_item_id: id, class_id: c, school_id: sid, amount: Math.max(0, N(f.amt)) }; });
      for (const part of chunk(Object.values(rows), 300)) ok(await sb.from('fee_amounts').upsert(part, { onConflict: 'fee_item_id,class_id' })); lg(`Fees: ${fNames.length} item(s), ${Object.keys(rows).length} class amount(s)${miss ? ', ' + miss + ' could not be matched to a class' : ''}. Review Fee setup: all items are set as compulsory every term.`); }
    // ---- previous debts
    let nD = 0; for (const [k, v] of Object.entries(D.prevdebt)) { const stu = stuMap[String(k).split('|')[0]]; const amt = N(typeof v === 'object' ? first(v.amt, v.amount, v.debt, v.bal) : v); if (stu && amt > 0) { try { ok(await sb.rpc('set_opening_balance', { p_student: stu, p_amount: amt, p_note: 'Imported from EduKIT' })); nD++; } catch (e) { warn.push('Previous debt: ' + e.message); } } } lg(`Previous debts: ${nD}`);
    // ---- bills
    const billStu = {}; const bRows = []; let bSkip = 0;
    D.bills.forEach((b, i) => { const st = stuMap[first(b.stu, b.sid2)]; const t = termMap[sessionOf(b.session) + '|' + termNo(b.term)]; const c = cls(b.cls) || (stuInfo[b.stu] && stuInfo[b.stu].cls); const items = (b.items || []).map((x) => ({ name: first(x.item, x.name), amount: N(x.amt) }));
      if (!st || !t || !c || !items.length) { bSkip++; return; } const no = String(first(b.no, b.bn, b.billno, 'IMP-' + String(b.id).slice(-10), 'IMP-B' + i)).slice(0, 40); billStu[b.id] = st;
      bRows.push({ student_id: st, term_id: t, class_id: c, bill_no: no, student_type: /^n/i.test(b.type || '') ? 'new' : 'returning', discount: N(b.disc), reason: b.dreason || b.note || '', items }); });
    let bMade = 0, bAlready = 0; for (const part of chunk(bRows, 100)) { const r = ok(await sb.rpc('import_bills', { p_rows: part })); bMade += r.created; bAlready += r.skipped; (r.errors || []).forEach((e) => warn.push('Bill ' + e.bill_no + ': ' + e.error)); }
    lg(`Bills: ${bMade} created, ${bAlready} already there, ${bSkip} skipped (missing student, term, class or fee lines)`);
    // ---- payments
    const pRows = []; let pSkip = 0;
    const addP = (w, bid, amt, date, rn, mot, ref) => { const st = billStu[bid]; if (!st || !(N(amt) > 0)) { pSkip++; return; } pRows.push({ student_id: st, amount: N(amt), method: methodOf(mot), paid_on: isoDate(date), receipt_no: String(rn || 'IMP-P' + pRows.length).slice(0, 40), reference: ref || '' }); };
    D.wal.filter((w) => w.cl === 'School Fees Received' && w.entry === 'Inflow' && !w.void && !w.rev).forEach((w) => addP(w, w.ref, w.amt, w.date, w.rn, w.mot, w.refno));
    D.pays.forEach((p) => addP(p, p.bid, p.amt, p.date, p.rid, 'cash'));
    let pMade = 0, pAlready = 0; for (const part of chunk(pRows, 100)) { const r = ok(await sb.rpc('import_payments', { p_rows: part })); pMade += r.created; pAlready += r.skipped; (r.errors || []).forEach((e) => warn.push('Payment ' + e.receipt_no + ': ' + e.error)); }
    lg(`Payments: ${pMade} created, ${pAlready} already there, ${pSkip} skipped (not linked to an imported bill)`);
    // ---- scores
    const sc = []; let sSkip = 0, clamp = 0; const st8 = { approved: 'approved', submitted: 'submitted' };
    for (const [k, v] of Object.entries(D.scores)) { const [o, sub, ses, tm] = k.split('|'); const stu = stuMap[o], sj = subMap[sub], t = termMap[sessionOf(ses) + '|' + termNo(tm)], inf = stuInfo[o];
      if (!stu || !sj || !t || !inf || !inf.cls || !inf.subs.has(sj)) { sSkip++; continue; } const cl = (x, m) => { if (x === undefined || x === null || x === '') return null; const n = Math.max(0, N(x)); if (n > m) { clamp++; return m; } return n; };
      sc.push({ school_id: sid, term_id: t, class_id: inf.cls, subject_id: sj, student_id: stu, ca1: cl(v.t1, mx[0]), ca2: cl(v.t2, mx[1]), exam: cl(v.ex, mx[2]), status: st8[D.sstat[k]] || 'draft' }); }
    let nSc = 0; for (const part of chunk(sc, 200)) { ok(await sb.from('scores').upsert(part, { onConflict: 'term_id,student_id,subject_id' })); nSc += part.length; }
    lg(`Scores: ${nSc} imported, ${sSkip} skipped (student/subject/term not matched or subject not offered)${clamp ? ', ' + clamp + ' value(s) above the maximum were cut to the maximum' : ''}`);
    warn.slice(0, 40).forEach((x) => lg('Warning: ' + x)); if (warn.length > 40) lg(`... and ${warn.length - 40} more warnings`);
    lg('DONE. Next: check Students, Bills and Payments, open the Results page for the current term, then invite your staff below.');
    staffStep(classMap, subMap); toast('Import finished', 'ok');
  }

  function staffStep(classMap, subMap) {
    const st = D.users.map((u) => ({ u, role: staffRole(u) })).filter((x) => x.role && x.u.email);
    if (!st.length) return;
    const box = document.createElement('div'); main.appendChild(box);
    mount(box, html`<div class="card"><h2>Staff</h2><p>The old app's passwords cannot be copied (they are stored in a different, private form). Each person gets an email to set a new password. Invitations are limited to 60 per hour.</p>
      ${table({ cols: [{ label: 'Name', render: (x) => x.u.name }, { label: 'Email', render: (x) => x.u.email }, { label: 'Role', render: (x) => x.role }], rows: st })}
      <p class="mt"><button class="btn pri" id="inv">Invite these ${st.length} people</button> <button class="btn" id="lk">Link teachers to their classes and subjects</button></p><div id="il" class="sm"></div></div>`);
    $('#inv', box).onclick = (e) => busy(e.target, async () => { let n = 0, f = 0; const log = []; for (const x of st) { try { await callFn(sb, 'invite-user', { full_name: x.u.name, email: x.u.email, phone: x.u.wa || null, role: x.role }); n++; } catch (er) { f++; log.push(x.u.email + ': ' + er.message); } } mount($('#il', box), html`<div class="alert ${f ? 'warn' : 'ok'}">${n} invited, ${f} not invited.${log.map((l) => html`<div>${l}</div>`)}</div>`); });
    $('#lk', box).onclick = (e) => busy(e.target, async () => {
      const prof = ok(await sb.from('profiles').select('id,email')); const pm = Object.fromEntries(prof.map((p) => [lc(p.email), p.id])); const rows = []; let miss = 0;
      D.alloc.forEach((a) => { const t = pm[lc(a.u)], c = classMap[a.cls], s = subMap[a.sub]; if (t && c && s) rows.push({ school_id: me.school_id, teacher_id: t, class_id: c, subject_id: s }); else miss++; });
      if (rows.length) ok(await sb.from('teaching_assignments').upsert(rows, { onConflict: 'teacher_id,class_id,subject_id', ignoreDuplicates: true }));
      const ct = []; st.forEach((x) => { const t = pm[lc(x.u.email)], c = classMap[x.u.cls]; if (t && c) ct.push({ school_id: me.school_id, teacher_id: t, class_id: c }); });
      if (ct.length) ok(await sb.from('class_teachers').upsert(ct, { onConflict: 'class_id,teacher_id', ignoreDuplicates: true }));
      toast(`${rows.length} subject assignment(s) and ${ct.length} class teacher link(s) saved` + (miss ? `; ${miss} could not be matched (invite the people first)` : ''), miss ? 'bad' : 'ok'); });
  }
  on(main, 'click', '#dl', () => csv('import-report.csv', report.map((r) => [r])));
});
