import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, busy, toast, badge, sname, cname, N, raw, askReason, csv, esc } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';

run(async () => {
  const { sb, me, main, term, school } = await boot({ page: 'scores', title: 'Scores', roles: ['admin', 'teacher'] });
  const refs = await loadRefs(sb, ['classes', 'subjects', 'terms']);
  if (!refs.terms.length) { mount(main, html`<div class="alert warn">Open a term first (School settings → Terms).</div>`); return; }
  let pairs;   // [class, subject] the user may mark
  if (me.role === 'admin') pairs = ok(await sb.from('class_subjects').select('class_id,subject_id'));
  else pairs = ok(await sb.from('teaching_assignments').select('class_id,subject_id').eq('teacher_id', me.id));
  if (!pairs.length) { mount(main, html`${title('Scores')}<div class="alert info">${me.role === 'teacher' ? 'You have no subjects assigned yet. Ask the admin to assign you under Classes → Subjects & teachers.' : 'Add subjects to classes first.'}</div>`); return; }
  const cl = refs.classes.filter((c) => pairs.some((p) => p.class_id === c.id)), sm = Object.fromEntries(refs.subjects.map((s) => [s.id, s.name]));
  mount(main, html`${title('Enter scores', `Maximum marks: CA1 ${school.ca1_max}, CA2 ${school.ca2_max}, Exam ${school.exam_max}. Save as draft while you work, then Submit for approval.`)}
    <div class="bar"><div><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}" ${raw(term && o.v === term.id ? 'selected' : '')}>${o.t}</option>`)}</select></div><div><label>Class</label><select id="cl">${classOptions(cl).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><div><label>Subject</label><select id="sj"></select></div></div><div id="l"></div>`);
  const fillSubjects = () => { const c = $('#cl').value; $('#sj').innerHTML = pairs.filter((p) => p.class_id === c).map((p) => `<option value="${esc(p.subject_id)}">${esc(sm[p.subject_id] || '')}</option>`).join(''); };
  const max = { ca1: N(school.ca1_max), ca2: N(school.ca2_max), exam: N(school.exam_max) };
  const grade = (t, gs) => { const g = gs.find((x) => N(t) >= N(x.min_score)); return g ? g.grade : ''; };
  const gs = ok(await sb.from('grade_scales').select('*').order('min_score', { ascending: false }));
  const load = async () => {
    const tid = $('#tm').value, cid = $('#cl').value, sid = $('#sj').value; if (!sid) { $('#l').innerHTML = ''; return; }
    const en = ok(await sb.from('enrollments').select('student_id').eq('term_id', tid).eq('class_id', cid)).map((x) => x.student_id);
    const offer = new Set(ok(await sb.from('student_subjects').select('student_id').eq('subject_id', sid)).map((x) => x.student_id));
    const stu = (en.length ? await all(sb.from('students').select('id,admission_no,first_name,last_name,other_names').in('id', en.slice(0, 400)).order('last_name')) : []).filter((s) => offer.has(s.id));
    const sc = ok(await sb.from('scores').select('*').eq('term_id', tid).eq('class_id', cid).eq('subject_id', sid)); const cur = Object.fromEntries(sc.map((x) => [x.student_id, x]));
    const sheetStatus = sc.length ? (sc.every((x) => x.status === 'approved') ? 'approved' : sc.some((x) => x.status === 'returned') ? 'returned' : sc.every((x) => x.status !== 'draft') ? 'submitted' : 'draft') : 'empty';
    const locked = me.role === 'teacher' ? ['submitted', 'approved'].includes(sheetStatus) : sheetStatus === 'approved';
    const returned = sc.find((x) => x.status === 'returned' && x.return_reason);
    mount($('#l'), html`<p>Sheet status: ${badge(sheetStatus, { approved: 'ok', submitted: 'pri', returned: 'bad', draft: 'warn' }[sheetStatus])} ${locked ? html`<span class="mut sm">Locked. ${me.role === 'teacher' ? 'Ask the admin to reopen it if you must change a score.' : ''}</span>` : ''}</p>
      ${returned ? html`<div class="alert bad"><b>Sent back:</b> ${returned.return_reason}</div>` : ''}
      ${stu.length ? html`<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Student</th><th class="num">CA1 /${max.ca1}</th><th class="num">CA2 /${max.ca2}</th><th class="num">Exam /${max.exam}</th><th class="num">Total</th><th>Grade</th></tr></thead><tbody>
      ${stu.map((s, i) => { const r = cur[s.id] || {}; const inp = (k) => html`<input type="number" min="0" max="${max[k]}" step="0.5" data-s="${s.id}" data-k="${k}" value="${r[k] ?? ''}" style="width:90px" ${raw(locked ? 'disabled' : '')}>`;
        return html`<tr data-row="${s.id}"><td>${i + 1}</td><td>${sname(s)}<div class="mut sm">${s.admission_no}</div></td><td class="num">${inp('ca1')}</td><td class="num">${inp('ca2')}</td><td class="num">${inp('exam')}</td><td class="num"><b data-t="${s.id}">${r.total ?? ''}</b></td><td data-g="${s.id}">${r.total != null ? grade(r.total, gs) : ''}</td></tr>`; })}</tbody></table></div>
      <p class="mt flex">${locked ? '' : html`<button class="btn" id="sd">Save draft</button><button class="btn pri" id="sb">Save & submit for approval</button>`}${me.role === 'teacher' && locked && sheetStatus !== 'returned' ? html`<button class="btn" id="rc">Ask admin to reopen</button>` : ''}<button class="btn" id="ex">Export CSV</button></p>` : html`<div class="card mut">No student in this class offers this subject for this term.</div>`}`);
    const recompute = (sidv) => { const v = (k) => N(($(`[data-s="${sidv}"][data-k="${k}"]`) || {}).value); const t = v('ca1') + v('ca2') + v('exam'); $(`[data-t="${sidv}"]`).textContent = t; $(`[data-g="${sidv}"]`).textContent = grade(t, gs); };
    on($('#l'), 'input', 'input[data-s]', (e, inp) => { const k = inp.dataset.k; if (N(inp.value) > max[k]) { inp.value = max[k]; toast(`${k.toUpperCase()} cannot be more than ${max[k]}`, 'bad'); } if (N(inp.value) < 0) inp.value = 0; recompute(inp.dataset.s); });
    const save = async () => {
      const rows = []; stu.forEach((s) => { const g = (k) => { const x = $(`[data-s="${s.id}"][data-k="${k}"]`).value; return x === '' ? null : N(x); }; const v = { ca1: g('ca1'), ca2: g('ca2'), exam: g('exam') };
        if (v.ca1 === null && v.ca2 === null && v.exam === null && !cur[s.id]) return; rows.push({ school_id: me.school_id, term_id: tid, class_id: cid, subject_id: sid, student_id: s.id, ...v, status: 'draft', return_reason: null }); });
      if (!rows.length) throw new Error('Nothing to save yet'); ok(await sb.from('scores').upsert(rows, { onConflict: 'term_id,student_id,subject_id' })); return rows.length; };
    const sd = $('#sd'); if (sd) sd.onclick = () => busy(sd, async () => { const n = await save(); toast(n + ' score(s) saved as draft', 'ok'); await load(); });
    const sb_ = $('#sb'); if (sb_) sb_.onclick = () => busy(sb_, async () => { await save(); const n = ok(await sb.rpc('submit_scores', { p_term: tid, p_class: cid, p_subject: sid })); toast(n + ' score(s) submitted', 'ok'); await load(); });
    const rc = $('#rc'); if (rc) rc.onclick = async () => { const why = await askReason('Ask the admin to reopen these scores', 'Why do the scores need to change?'); if (!why) return; await busy(rc, async () => { ok(await sb.rpc('request_recall', { p_term: tid, p_class: cid, p_subject: sid, p_reason: why })); toast('Request sent to the admin', 'ok'); }); };
    $('#ex').onclick = () => csv('scores.csv', [['Adm no', 'Student', 'CA1', 'CA2', 'Exam', 'Total'], ...stu.map((s) => { const r = cur[s.id] || {}; return [s.admission_no, sname(s), r.ca1, r.ca2, r.exam, r.total]; })]);
  };
  $('#cl').onchange = () => { fillSubjects(); load(); }; $('#tm').onchange = load; $('#sj').onchange = load; fillSubjects(); await load();
});
