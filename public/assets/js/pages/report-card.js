import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, raw, $, on, table, busy, toast, sname, cname, printPage } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';
import { reportCardHtml, printHtml } from '../docs.js';

run(async () => {
  const { sb, me, main, term } = await boot({ page: 'report-card', title: 'Report cards', roles: ['admin', 'teacher'] });
  const refs = await loadRefs(sb, ['classes', 'terms']);
  if (!refs.terms.length) { mount(main, html`<div class="alert warn">Open a term first.</div>`); return; }
  mount(main, html`${title('Report cards', 'Print one report card or the whole class. Teachers can open report cards of the class they lead.')}
    <div class="bar noprint"><div><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}" ${raw(term && o.v === term.id ? 'selected' : '')}>${o.t}</option>`)}</select></div><div><label>Class</label><select id="cl">${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><button class="btn pri" id="all">Print whole class</button></div><div id="l"></div><div id="v"></div>`);
  let stu = [];
  const load = async () => {
    const tid = $('#tm').value, cid = $('#cl').value; $('#v').innerHTML = '';
    const en = ok(await sb.from('enrollments').select('student_id').eq('term_id', tid).eq('class_id', cid)).map((x) => x.student_id);
    stu = en.length ? ok(await sb.from('students').select('id,admission_no,first_name,last_name,other_names').in('id', en.slice(0, 400)).order('last_name')) : [];
    mount($('#l'), html`${table({ cols: [{ label: 'Adm. no.', k: 'admission_no' }, { label: 'Student', render: (s) => sname(s) }, { label: '', render: (s) => html`<button class="btn sm" data-v="${s.id}">View / print</button>` }], rows: stu, empty: 'No students enrolled in this class for the term.' })}`);
  };
  const rep = async (id) => ok(await sb.rpc('student_report', { p_student: id, p_term: $('#tm').value }));
  on(main, 'click', '[data-v]', (e, b) => busy(b, async () => { const d = await reportCardHtml(sb, await rep(b.dataset.v)); mount($('#v'), html`<p class="noprint mt"><button class="btn pri" id="p1">Print this report card</button></p>${d}`); $('#p1').onclick = printPage; $('#v').scrollIntoView(); }));
  $('#all').onclick = (e) => busy(e.target, async () => { if (!stu.length) throw new Error('No students'); const docs = []; for (const s of stu) { try { docs.push(await reportCardHtml(sb, await rep(s.id))); } catch (er) { docs.push(html`<div class="doc pb"><p>${sname(s)}: ${er.message}</p></div>`); } } printHtml(html`${docs}`); });
  $('#tm').onchange = load; $('#cl').onchange = load; await load();
});
