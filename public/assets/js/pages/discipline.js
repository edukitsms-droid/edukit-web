import { boot, run } from '../layout.js';
import { all } from '../core.js';
import { html, fdate, sname, today } from '../ui.js';
import { crudPage } from '../crud.js';
run(async () => {
  const c = await boot({ page: 'discipline', title: 'Discipline', roles: ['admin', 'bursar', 'teacher'] });
  const st = await all(c.sb.from('students').select('id,admission_no,first_name,last_name,other_names').eq('status', 'active').is('deleted_at', null).order('last_name')); const sm = Object.fromEntries(st.map((s) => [s.id, s]));
  await crudPage({ ...c, name: 'Discipline records', sub: 'Incidents and the action taken. Only the admin can correct a record.', tableName: 'discipline_records', order: ['incident_date', false], noun: 'incident', exportName: 'discipline', canEdit: c.me.role === 'admin', canAdd: true, defaults: { incident_date: today() },
    cols: [{ label: 'Date', render: (r) => fdate(r.incident_date), csv: (r) => r.incident_date }, { label: 'Student', render: (r) => (sm[r.student_id] ? sname(sm[r.student_id]) : ''), csv: (r) => (sm[r.student_id] ? sname(sm[r.student_id]) : '') }, { label: 'Category', k: 'category' }, { label: 'What happened', k: 'description' }, { label: 'Action taken', k: 'action_taken' }],
    fields: [{ k: 'student_id', label: 'Student', type: 'select', required: true, options: st.map((s) => ({ v: s.id, t: sname(s) + ' (' + s.admission_no + ')' })) }, { k: 'incident_date', label: 'Date', type: 'date', required: true }, { k: 'category', label: 'Category', required: true, max: 60, help: 'e.g. Lateness, Fighting, Uniform' }, { k: 'description', label: 'What happened', type: 'textarea', required: true, full: true, max: 600 }, { k: 'action_taken', label: 'Action taken', type: 'textarea', full: true, max: 400 }],
    beforeSave: (v) => { v.recorded_by = c.me.id; return v; } });
});
