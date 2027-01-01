import { boot, run, title } from '../layout.js';
import { ok, all, callFn } from '../core.js';
import { html, mount, $, on, table, busy, toast, badge, sname, cname, N, raw, csv, printPage, ordinal } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';

run(async () => {
  const { sb, me, main, term, school } = await boot({ page: 'results', title: 'Results', roles: ['admin', 'teacher'] });
  const refs = await loadRefs(sb, ['classes', 'terms', 'subjects']); let cl = refs.classes;
  if (me.role === 'teacher') cl = cl.filter((c) => true);   // the database only returns classes the teacher teaches
  if (!refs.terms.length) { mount(main, html`<div class="alert warn">Open a term first.</div>`); return; }
  const sm = Object.fromEntries(refs.subjects.map((s) => [s.id, s.name]));
  mount(main, html`${title('Results & broadsheet', 'Only APPROVED scores are counted. Average = total ÷ number of subjects the student offers.', html`<button class="btn" id="exp">Export CSV</button><button class="btn" id="pr">Print</button>`)}
    <div class="bar"><div><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}" ${raw(term && o.v === term.id ? 'selected' : '')}>${o.t}</option>`)}</select></div><div><label>Class</label><select id="cl">${classOptions(cl).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div></div><div id="o"></div>`);
  let data = null;
  const load = async () => {
    const tid = $('#tm').value, cid = $('#cl').value; if (!cid) return;
    const res = ok(await sb.rpc('class_results', { p_term: tid, p_class: cid }));
    const sc = await all(sb.from('scores').select('student_id,subject_id,total').eq('term_id', tid).eq('class_id', cid).eq('status', 'approved'));
    const subs = [...new Set(sc.map((x) => x.subject_id))].sort((a, b) => (sm[a] || '').localeCompare(sm[b] || '')); const m = {}; sc.forEach((x) => { m[x.student_id + '|' + x.subject_id] = x.total; });
    const pub = ok(await sb.from('report_publications').select('class_id').eq('term_id', tid).eq('class_id', cid)).length > 0; data = { res, subs, m };
    mount($('#o'), html`<p>${pub ? badge('Published to parents', 'ok') : badge('Not published', 'warn')}</p><div class="tbl-wrap"><table><thead><tr><th>Pos.</th><th>Student</th>${subs.map((s) => html`<th class="num">${sm[s]}</th>`)}<th class="num">Total</th><th class="num">Avg</th><th class="c">Offered</th></tr></thead><tbody>
      ${res.map((r) => html`<tr><td><b>${ordinal(r.rank_pos)}</b></td><td>${r.full_name}<div class="mut sm">${r.admission_no}</div></td>${subs.map((s) => html`<td class="num">${m[r.student_id + '|' + s] ?? ''}</td>`)}<td class="num"><b>${r.total}</b></td><td class="num"><b>${r.average}</b></td><td class="c ${r.subjects_scored < r.subjects_offered ? 'mut' : ''}">${r.subjects_scored}/${r.subjects_offered}</td></tr>`)}</tbody></table></div>
      ${res.some((r) => r.subjects_scored < r.subjects_offered) ? html`<p class="mut sm">"Offered" shows approved subjects out of subjects the student offers. Some scores are missing or not yet approved, so positions may change.</p>` : ''}`);
  };
  $('#tm').onchange = load; $('#cl').onchange = load; $('#pr').onclick = printPage;
  $('#exp').onclick = () => { if (!data) return; csv('results.csv', [['Position', 'Adm no', 'Student', ...data.subs.map((s) => sm[s]), 'Total', 'Average'], ...data.res.map((r) => [r.rank_pos, r.admission_no, r.full_name, ...data.subs.map((s) => data.m[r.student_id + '|' + s] ?? ''), r.total, r.average])]); };
  await load();
});
