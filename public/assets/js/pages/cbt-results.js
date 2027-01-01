import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, modal, busy, toast, badge, sname, N, ftime, csv, cname, raw } from '../ui.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'cbt-results', title: 'CBT results', roles: ['admin', 'bursar', 'teacher'] });
  const exams = ok(await sb.from('cbt_exams').select('id,title,class_id,status,subject_id,term_id').order('created_at', { ascending: false }));
  if (!exams.length) { mount(main, html`${title('CBT results')}<div class="alert info">No exams yet.</div>`); return; }
  const want = new URLSearchParams(location.search).get('id') || exams[0].id;
  mount(main, html`${title('CBT results')}<div class="bar"><div><label>Exam</label><select id="ex">${exams.map((e) => html`<option value="${e.id}" ${raw(e.id === want ? 'selected' : '')}>${e.title} (${e.status})</option>`)}</select></div></div><div id="o"></div>`);
  const load = async () => {
    const eid = $('#ex').value, ex = exams.find((e) => e.id === eid);
    const at = await all(sb.from('cbt_attempts').select('*, students(first_name,last_name,other_names,admission_no)').eq('exam_id', eid).order('started_at', { ascending: false }));
    const done = at.filter((a) => a.status !== 'in_progress'); const best = {}; done.forEach((a) => { if (!best[a.student_id] || N(a.score) > N(best[a.student_id].score)) best[a.student_id] = a; });
    const vals = Object.values(best).map((a) => (a.total_marks ? (N(a.score) / N(a.total_marks)) * 100 : 0));
    const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    mount($('#o'), html`<div class="grid g4 mb"><div class="stat"><b>${at.length}</b><span>Attempts</span></div><div class="stat"><b>${Object.keys(best).length}</b><span>Students finished</span></div><div class="stat"><b>${avg.toFixed(1)}%</b><span>Average</span></div><div class="stat"><b>${vals.length ? Math.max(...vals).toFixed(0) : 0}%</b><span>Highest</span></div></div>
      <div class="flex mb"><button class="btn" id="exp">Export CSV</button>${['admin', 'teacher'].includes(me.role) && done.length && ex.subject_id && ex.term_id ? html`<button class="btn pri" id="push">Send to score sheet…</button>` : ''}</div>
      ${table({ cols: [{ label: 'Student', render: (a) => html`${sname(a.students)}<div class="mut sm">${a.students.admission_no}</div>` }, { label: 'Started', render: (a) => ftime(a.started_at) }, { label: 'Submitted', render: (a) => ftime(a.submitted_at) }, { label: 'Score', cls: 'num', render: (a) => (a.status === 'in_progress' ? '' : `${a.score} / ${a.total_marks}`) }, { label: '%', cls: 'num', render: (a) => (a.total_marks ? Math.round((a.score / a.total_marks) * 100) + '%' : '') }, { label: 'Status', render: (a) => badge(a.status, { submitted: 'ok', expired: 'warn' }[a.status] || 'pri') }], rows: at, empty: 'Nobody has taken this exam yet.' })}`);
    const x = $('#exp'); if (x) x.onclick = () => csv('cbt-results.csv', [['Adm no', 'Student', 'Score', 'Total', 'Status'], ...at.map((a) => [a.students.admission_no, sname(a.students), a.score, a.total_marks, a.status])]);
    const p = $('#push'); if (p) p.onclick = async () => {
      const r = await modal({ title: 'Send CBT scores to the score sheet', body: html`<p>Each student's best attempt is converted to the mark available for the column you choose, and saved as a <b>draft</b> in the score sheet for you to review and submit.</p><div class="fg"><label>Put into</label><select id="fd"><option value="ca1">CA1</option><option value="ca2">CA2</option><option value="exam">Exam</option></select></div>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Send', cls: 'pri', value: true, validate: async (d) => { const n = ok(await sb.rpc('cbt_push_to_scores', { p_exam: eid, p_field: $('#fd', d).value })); toast(n + ' score(s) saved as draft. Open Scores to review.', 'ok'); } }] });
    };
  };
  $('#ex').onchange = load; await load();
});
