import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, modal, busy, toast, cname, esc, raw } from '../ui.js';
import { crudPage } from '../crud.js';

run(async () => {
  const c = await boot({ page: 'classes', title: 'Classes', roles: ['admin', 'bursar', 'teacher'] });
  const { sb, me } = c; const admin = me.role === 'admin';
  const people = ok(await sb.from('profiles').select('id,full_name,role').in('role', ['teacher', 'admin']).eq('active', true).order('full_name'));
  const subs = ok(await sb.from('subjects').select('id,name').is('deleted_at', null).order('name'));
  const counts = {}; ok(await sb.from('students').select('class_id').is('deleted_at', null).eq('status', 'active')).forEach((s) => { counts[s.class_id] = (counts[s.class_id] || 0) + 1; });
  const cts = ok(await sb.from('class_teachers').select('class_id,teacher_id'));
  const lead = (id) => cts.filter((x) => x.class_id === id).map((x) => (people.find((p) => p.id === x.teacher_id) || {}).full_name).filter(Boolean).join(', ');
  await crudPage({ ...c, name: 'Classes', sub: 'Each class has its own subjects, class teacher(s) and subject teachers.', tableName: 'classes', order: ['level'], canEdit: admin, canAdd: admin, noun: 'class', softDelete: 'classes', exportName: 'classes', defaults: { section: 'primary', level: 1 },
    cols: [{ label: 'Class', render: (r) => cname(r) }, { label: 'Section', k: 'section' }, { label: 'Level', k: 'level', cls: 'num' }, { label: 'Students', cls: 'num', render: (r) => counts[r.id] || 0 }, { label: 'Class teacher(s)', render: (r) => lead(r.id) }],
    rowActions: (r) => (admin ? html`<button class="btn sm" data-man="${r.id}">Subjects & teachers</button>` : ''),
    fields: [{ k: 'name', label: 'Class name', required: true, max: 40, help: 'e.g. JSS 1, Primary 3' }, { k: 'arm', label: 'Arm', max: 20, help: 'e.g. A, Gold (optional)' },
      { k: 'section', label: 'Section', type: 'select', required: true, options: [{ v: 'primary', t: 'Primary' }, { v: 'secondary', t: 'Secondary' }] }, { k: 'level', label: 'Level (order, used for promotion)', type: 'number', min: 0, required: true }] });

  on(c.main, 'click', '[data-man]', async (e, b) => {
    const id = b.dataset.man; const cls = ok(await sb.from('classes').select('*').eq('id', id).single());
    const cs = ok(await sb.from('class_subjects').select('subject_id').eq('class_id', id)).map((x) => x.subject_id);
    const ta = ok(await sb.from('teaching_assignments').select('id,teacher_id,subject_id').eq('class_id', id));
    const ct = ok(await sb.from('class_teachers').select('teacher_id').eq('class_id', id)).map((x) => x.teacher_id);
    const tsel = (sid) => { const cur = ta.find((x) => x.subject_id === sid); return html`<select data-ta="${sid}"><option value=""></option>${people.map((p) => html`<option value="${p.id}" ${raw(cur && cur.teacher_id === p.id ? 'selected' : '')}>${p.full_name}</option>`)}</select>`; };
    const r = await modal({ title: cname(cls) + ' — subjects and teachers', wide: true, body: html`
      <h3>Class teacher(s)</h3><div class="flex mb">${people.map((p) => html`<label class="flex" style="font-weight:400"><input type="checkbox" data-ct="${p.id}" ${raw(ct.includes(p.id) ? 'checked' : '')}> ${p.full_name}</label>`)}</div>
      <h3>Subjects this class offers and who teaches them</h3><div class="tbl-wrap"><table><thead><tr><th>Offered</th><th>Subject</th><th>Subject teacher</th></tr></thead><tbody>
      ${subs.map((s) => html`<tr><td><input type="checkbox" data-cs="${s.id}" ${raw(cs.includes(s.id) ? 'checked' : '')}></td><td>${s.name}</td><td>${tsel(s.id)}</td></tr>`)}</tbody></table></div>
      <p class="mut sm">New students of this class automatically get these subjects. Existing students keep the subjects they already offer (change them on the student's page).</p>`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => {
        const wantS = [...d.querySelectorAll('[data-cs]:checked')].map((x) => x.dataset.cs);
        const wantT = [...d.querySelectorAll('[data-ct]:checked')].map((x) => x.dataset.ct);
        for (const s of cs.filter((x) => !wantS.includes(x))) ok(await sb.from('class_subjects').delete().eq('class_id', id).eq('subject_id', s));
        const addS = wantS.filter((x) => !cs.includes(x)); if (addS.length) ok(await sb.from('class_subjects').insert(addS.map((s) => ({ class_id: id, subject_id: s, school_id: me.school_id }))));
        for (const t of ct.filter((x) => !wantT.includes(x))) ok(await sb.from('class_teachers').delete().eq('class_id', id).eq('teacher_id', t));
        const addT = wantT.filter((x) => !ct.includes(x)); if (addT.length) ok(await sb.from('class_teachers').insert(addT.map((t) => ({ class_id: id, teacher_id: t, school_id: me.school_id }))));
        const want = {}; d.querySelectorAll('[data-ta]').forEach((x) => { if (x.value && wantS.includes(x.dataset.ta)) want[x.dataset.ta] = x.value; });
        for (const a of ta) if (want[a.subject_id] !== a.teacher_id) ok(await sb.from('teaching_assignments').delete().eq('id', a.id));
        const rows = Object.entries(want).filter(([s, t]) => !ta.find((a) => a.subject_id === s && a.teacher_id === t)).map(([s, t]) => ({ school_id: me.school_id, class_id: id, subject_id: s, teacher_id: t }));
        if (rows.length) ok(await sb.from('teaching_assignments').insert(rows));
        toast('Saved', 'ok'); } }] });
    if (r) location.reload();
  });
});
