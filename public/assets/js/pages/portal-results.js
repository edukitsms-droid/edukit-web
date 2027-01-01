import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, busy, sname, printPage, raw, toast, esc } from '../ui.js';
import { reportCardHtml } from '../docs.js';
run(async () => {
  const { sb, me, main } = await boot({ page: 'portal-results', title: 'Report cards', roles: ['parent', 'student'] });
  const kids = ok(await sb.from('students').select('id,first_name,last_name,other_names,class_id'));
  const want = new URLSearchParams(location.search).get('s');
  const pubs = ok(await sb.from('report_publications').select('term_id,class_id'));
  const terms = ok(await sb.from('academic_terms').select('id,session,term').order('session', { ascending: false }).order('term', { ascending: false }));
  const en = ok(await sb.from('enrollments').select('student_id,term_id,class_id'));
  const avail = (sid) => terms.filter((t) => { const e = en.find((x) => x.student_id === sid && x.term_id === t.id); return e && pubs.some((p) => p.term_id === t.id && p.class_id === e.class_id); });
  mount(main, html`${title('Report cards', 'Only published results appear here.')}<div class="bar noprint"><div><label>Child</label><select id="ch">${kids.map((k) => html`<option value="${k.id}" ${raw(k.id === want ? 'selected' : '')}>${sname(k)}</option>`)}</select></div><div><label>Term</label><select id="tm"></select></div><button class="btn pri" id="go">Show report card</button></div><div id="v"></div>`);
  const fill = () => { const a = avail($('#ch').value); $('#tm').innerHTML = a.length ? a.map((t) => `<option value="${esc(t.id)}">${esc(t.session)} · Term ${esc(t.term)}</option>`).join('') : '<option value="">No published results yet</option>'; };
  $('#ch').onchange = fill; fill();
  $('#go').onclick = (e) => busy(e.target, async () => { if (!$('#tm').value) throw new Error('No published results yet'); const rep = ok(await sb.rpc('student_report', { p_student: $('#ch').value, p_term: $('#tm').value })); mount($('#v'), html`<p class="noprint"><button class="btn" id="pp">Print / save as PDF</button></p>${await reportCardHtml(sb, rep)}`); $('#pp').onclick = printPage; });
});
