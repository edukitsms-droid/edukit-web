import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, busy, toast, sname, cname, confirmBox, raw } from '../ui.js';
import { loadRefs, classOptions } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'promotion', title: 'Promotion', roles: ['admin'] });
  const refs = await loadRefs(sb, ['classes']);
  const cl = [...refs.classes];
  mount(main, html`${title('Promote students', 'Move students to the next class at the end of the session. Do this BEFORE opening the new term, so old report cards keep the old class.')}
    <div class="alert warn">Order of work: 1) finish and publish this term's results, 2) promote here, 3) open the new term under School settings. Report cards of past terms always show the class the student was in at that time.</div>
    <div class="bar"><div><label>From class</label><select id="from">${classOptions(cl).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div>
    <div><label>To class</label><select id="to">${classOptions(cl).map((o) => html`<option value="${o.v}">${o.t}</option>`)}<option value="__grad">Graduate (leave school)</option></select></div></div><div id="l"></div>`);
  const draw = async () => {
    const rows = ok(await sb.from('students').select('id,admission_no,first_name,last_name,other_names').eq('class_id', $('#from').value).eq('status', 'active').is('deleted_at', null).order('last_name'));
    const idx = cl.findIndex((c) => c.id === $('#from').value); if (cl[idx + 1] && !$('#to').dataset.touched) $('#to').value = cl[idx + 1].id;
    mount($('#l'), html`${table({ cols: [{ label: '', render: (r) => html`<input type="checkbox" data-s="${r.id}" checked>` }, { label: 'Adm. no.', k: 'admission_no' }, { label: 'Name', render: (r) => sname(r) }], rows, empty: 'No active students in this class.' })}${rows.length ? html`<p class="mt"><button class="btn pri" id="go">Promote selected students</button></p>` : ''}`);
    const go = $('#go'); if (go) go.onclick = () => busy(go, async () => {
      const ids = [...document.querySelectorAll('[data-s]:checked')].map((x) => x.dataset.s); if (!ids.length) throw new Error('Select at least one student');
      const to = $('#to').value, grad = to === '__grad';
      if (!(await confirmBox(`${grad ? 'Graduate' : 'Move'} ${ids.length} student(s)?`))) return;
      const n = ok(await sb.rpc('promote_students', { p_students: ids, p_to_class: grad ? null : to, p_graduate: grad })); toast(n + ' student(s) updated', 'ok'); await draw(); });
  };
  $('#from').onchange = () => { delete $('#to').dataset.touched; draw(); }; $('#to').onchange = () => { $('#to').dataset.touched = '1'; };
  await draw();
});
