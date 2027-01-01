import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, busy, toast, badge, cname, askReason, confirmBox, fdate, sname, money, N, modal, groupBy, ftime } from '../ui.js';
import { loadRefs, termOptions } from '../pick.js';

run(async () => {
  const { sb, me, main, term } = await boot({ page: 'approvals', title: 'Approvals', roles: ['admin'] });
  const refs = await loadRefs(sb, ['classes', 'subjects', 'terms']); const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)])), sm = Object.fromEntries(refs.subjects.map((s) => [s.id, s.name]));
  const people = Object.fromEntries(ok(await sb.from('profiles').select('id,full_name')).map((p) => [p.id, p.full_name]));
  const draw = async () => {
    const tid = $('#tm') ? $('#tm').value : (term && term.id) || (refs.terms[0] || {}).id;
    const sc = await all(sb.from('scores').select('class_id,subject_id,status,entered_by,submitted_at,total').eq('term_id', tid));
    const sheets = Object.values(groupBy(sc, (x) => x.class_id + '|' + x.subject_id)).map((l) => ({ class_id: l[0].class_id, subject_id: l[0].subject_id, n: l.length, by: l[0].entered_by, at: l.map((x) => x.submitted_at).filter(Boolean).sort().pop(), st: { draft: l.filter((x) => x.status === 'draft').length, submitted: l.filter((x) => x.status === 'submitted').length, approved: l.filter((x) => x.status === 'approved').length, returned: l.filter((x) => x.status === 'returned').length } }));
    const status = (s) => (s.st.submitted ? 'submitted' : s.st.returned ? 'returned' : s.st.draft ? 'draft' : 'approved');
    sheets.sort((a, b) => ['submitted', 'returned', 'draft', 'approved'].indexOf(status(a)) - ['submitted', 'returned', 'draft', 'approved'].indexOf(status(b)));
    const rec = ok(await sb.from('score_recalls').select('*').eq('status', 'pending').order('created_at'));
    const pubs = ok(await sb.from('report_publications').select('class_id').eq('term_id', tid)).map((p) => p.class_id);
    mount($('#o'), html`${rec.length ? html`<h2>Reopen requests</h2>${table({ cols: [{ label: 'Class · Subject', render: (r) => (cm[r.class_id] || '') + ' · ' + (sm[r.subject_id] || 'All') }, { label: 'Teacher', render: (r) => people[r.requested_by] || '' }, { label: 'Reason', k: 'reason' }, { label: '', render: (r) => html`<button class="btn sm pri" data-ra="${r.id}">Reopen</button> <button class="btn sm" data-rr="${r.id}">Refuse</button>` }], rows: rec })}` : ''}
      <h2 class="mt">Score sheets</h2>${table({ cols: [{ label: 'Class', render: (s) => cm[s.class_id] }, { label: 'Subject', render: (s) => sm[s.subject_id] }, { label: 'Teacher', render: (s) => people[s.by] || '' }, { label: 'Students', cls: 'num', k: 'n' },
        { label: 'Status', render: (s) => html`${badge(status(s), { approved: 'ok', submitted: 'pri', returned: 'bad', draft: 'warn' }[status(s)])} <span class="mut sm">${s.st.submitted ? s.st.submitted + ' waiting' : ''}</span>` }, { label: 'Submitted', render: (s) => ftime(s.at) },
        { label: '', cls: 'nowrap', render: (s) => html`${s.st.submitted ? html`<button class="btn sm pri" data-ap="${s.class_id}|${s.subject_id}">Approve</button> <button class="btn sm" data-rt="${s.class_id}|${s.subject_id}">Send back</button> ` : ''}<button class="btn sm" data-vw="${s.class_id}|${s.subject_id}">View</button>` }], rows: sheets, empty: 'No scores entered for this term yet.' })}
      <h2 class="mt">Publish results to parents</h2><p class="mut">Parents see a class's report cards only after you publish. All scores of the class must be approved.</p>
      ${table({ cols: [{ label: 'Class', render: (c) => cname(c) }, { label: 'Published', render: (c) => (pubs.includes(c.id) ? badge('Yes', 'ok') : badge('No')) }, { label: '', render: (c) => (pubs.includes(c.id) ? html`<button class="btn sm" data-up="${c.id}">Unpublish</button>` : html`<button class="btn sm pri" data-pb="${c.id}">Publish</button>`) }], rows: refs.classes })}`);
    const T = () => $('#tm').value;
    on($('#o'), 'click', '[data-ap]', async (e, b) => { const [c, s] = b.dataset.ap.split('|'); if (!(await confirmBox('Approve this score sheet?'))) return; await busy(b, async () => { ok(await sb.rpc('approve_scores', { p_term: T(), p_class: c, p_subject: s })); toast('Approved', 'ok'); await draw(); }); });
    on($('#o'), 'click', '[data-rt]', async (e, b) => { const [c, s] = b.dataset.rt.split('|'); const why = await askReason('Send scores back to the teacher', 'What must be corrected?'); if (!why) return; await busy(b, async () => { ok(await sb.rpc('return_scores', { p_term: T(), p_class: c, p_subject: s, p_reason: why })); toast('Sent back', 'ok'); await draw(); }); });
    on($('#o'), 'click', '[data-ra]', (e, b) => busy(b, async () => { ok(await sb.rpc('decide_recall', { p_recall: b.dataset.ra, p_approve: true })); toast('Scores reopened for the teacher', 'ok'); await draw(); }));
    on($('#o'), 'click', '[data-rr]', async (e, b) => { const why = await askReason('Refuse request', 'Reason'); if (!why) return; await busy(b, async () => { ok(await sb.rpc('decide_recall', { p_recall: b.dataset.rr, p_approve: false, p_note: why })); await draw(); }); });
    on($('#o'), 'click', '[data-pb]', async (e, b) => { if (!(await confirmBox('Publish these results? Parents will be able to see the report cards.'))) return; await busy(b, async () => { ok(await sb.rpc('publish_results', { p_term: T(), p_class: b.dataset.pb })); toast('Published', 'ok'); await draw(); }); });
    on($('#o'), 'click', '[data-up]', (e, b) => busy(b, async () => { ok(await sb.rpc('unpublish_results', { p_term: T(), p_class: b.dataset.up })); toast('Unpublished', 'ok'); await draw(); }));
    on($('#o'), 'click', '[data-vw]', async (e, b) => { const [c, s] = b.dataset.vw.split('|'); const rows = ok(await sb.from('scores').select('*, students(first_name,last_name,admission_no)').eq('term_id', T()).eq('class_id', c).eq('subject_id', s)); rows.sort((x, y) => x.students.last_name.localeCompare(y.students.last_name));
      await modal({ title: (cm[c] || '') + ' · ' + (sm[s] || ''), wide: true, body: table({ cols: [{ label: 'Student', render: (r) => sname(r.students) }, { label: 'CA1', k: 'ca1', cls: 'num' }, { label: 'CA2', k: 'ca2', cls: 'num' }, { label: 'Exam', k: 'exam', cls: 'num' }, { label: 'Total', k: 'total', cls: 'num' }, { label: 'Status', render: (r) => badge(r.status) }], rows }) }); });
  };
  mount(main, html`${title('Approvals', 'Review what teachers submit, approve it, then publish results to parents.')}<div class="bar"><div><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div></div><div id="o"></div>`);
  if (term) $('#tm').value = term.id; $('#tm').onchange = draw; await draw();
});
