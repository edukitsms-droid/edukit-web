import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, sname, cname, debounce, csv, opts, today, raw } from '../ui.js';
import { loadRefs, classOptions, studentFields } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'students', title: 'Students', roles: ['admin', 'bursar', 'teacher'] });
  const refs = await loadRefs(sb, ['classes', 'families']);
  let rows = ok(await sb.from('students').select('id,admission_no,first_name,last_name,other_names,gender,class_id,family_id,status,student_type').is('deleted_at', null).order('last_name').limit(5000));
  const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)])), fm = Object.fromEntries(refs.families.map((f) => [f.id, f.family_name]));
  const canAdd = me.role === 'admin' || (me.rights || []).includes('registrar');
  const st = { q: '', cls: '', status: 'active' };
  const draw = () => {
    const v = rows.filter((r) => (!st.cls || r.class_id === st.cls) && (!st.status || r.status === st.status) && (!st.q || (sname(r) + ' ' + r.admission_no).toLowerCase().includes(st.q)));
    mount($('#list'), html`${table({ cols: [{ label: 'Adm. no.', k: 'admission_no' }, { label: 'Name', render: (r) => html`<a href="student.html?id=${r.id}">${sname(r)}</a>` }, { label: 'Class', render: (r) => cm[r.class_id] || '' }, { label: 'Gender', k: 'gender' },
      { label: 'Family', render: (r) => fm[r.family_id] || '' }, { label: 'Status', render: (r) => badge(r.status, r.status === 'active' ? 'ok' : '') }], rows: v, empty: 'No students match.' })}<p class="mut sm">${v.length} student(s)</p>`);
    $('#list').dataset.n = v.length;
  };
  mount(main, html`${title('Students', 'Open a student to edit details, subjects and parent logins.', html`<button class="btn" id="exp">Export CSV</button>${canAdd ? html`<button class="btn pri" id="add">Add student</button>` : ''}`)}
    <div class="bar"><div><label>Search</label><input type="search" id="q" placeholder="Name or admission no."></div><div><label>Class</label><select id="cl"><option value="">All classes</option>${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div>
    <div><label>Status</label><select id="stt"><option value="">All</option><option value="active" selected>Active</option><option value="graduated">Graduated</option><option value="withdrawn">Withdrawn</option><option value="transferred">Transferred</option></select></div></div><div id="list"></div>`);
  $('#q').oninput = debounce((e) => { st.q = e.target.value.toLowerCase(); draw(); }); $('#cl').onchange = (e) => { st.cls = e.target.value; draw(); }; $('#stt').onchange = (e) => { st.status = e.target.value; draw(); };
  $('#exp').onclick = () => csv('students.csv', [['Admission no', 'First name', 'Last name', 'Class', 'Gender', 'Status'], ...rows.map((r) => [r.admission_no, r.first_name, r.last_name, cm[r.class_id] || '', r.gender, r.status])]);
  draw();
  const add = $('#add');
  if (add) add.onclick = async () => {
    const fs = studentFields(refs); const defaults = { status: 'active', student_type: 'new', admitted_on: today() };
    const r = await modal({ title: 'Add student', wide: true, body: formHtml(fs, defaults), buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => {
      const v = readForm(d, fs); if (!v.admission_no) v.admission_no = ok(await sb.rpc('next_code', { p_kind: 'ADM' }));
      const s = ok(await sb.from('students').insert({ ...v, school_id: me.school_id }).select('id').single());
      const cs = ok(await sb.from('class_subjects').select('subject_id').eq('class_id', v.class_id));
      if (cs.length) ok(await sb.from('student_subjects').insert(cs.map((x) => ({ student_id: s.id, subject_id: x.subject_id, school_id: me.school_id }))));
      toast('Student added', 'ok'); } }] });
    if (r) location.reload();
  };
});
