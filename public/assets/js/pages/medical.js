import { boot, run } from '../layout.js';
import { ok, all } from '../core.js';
import { html, fdate, sname, today } from '../ui.js';
import { crudPage } from '../crud.js';
run(async () => {
  const c = await boot({ page: 'medical', title: 'Medical', roles: ['admin', 'bursar', 'teacher'] });
  const st = await all(c.sb.from('students').select('id,admission_no,first_name,last_name,other_names,blood_group,genotype').eq('status', 'active').is('deleted_at', null).order('last_name')); const sm = Object.fromEntries(st.map((s) => [s.id, s]));
  await crudPage({ ...c, name: 'Sick bay & medical records', sub: 'Confidential. Only staff with the Medical right (and the admin) can see this page.', tableName: 'medical_visits', order: ['visit_date', false], noun: 'visit', exportName: 'medical', defaults: { visit_date: today() },
    cols: [{ label: 'Date', render: (r) => fdate(r.visit_date), csv: (r) => r.visit_date }, { label: 'Student', render: (r) => (sm[r.student_id] ? sname(sm[r.student_id]) : ''), csv: (r) => (sm[r.student_id] ? sname(sm[r.student_id]) : '') }, { label: 'Blood / genotype', render: (r) => (sm[r.student_id] ? [sm[r.student_id].blood_group, sm[r.student_id].genotype].filter(Boolean).join(' / ') : ''), csv: () => '' }, { label: 'Complaint', k: 'complaint' }, { label: 'Treatment', k: 'treatment' }, { label: 'Referred', render: (r) => (r.referred ? 'Yes' : ''), csv: (r) => r.referred }, { label: 'Parent informed', render: (r) => (r.parent_informed ? 'Yes' : 'No'), csv: (r) => r.parent_informed }],
    fields: [{ k: 'student_id', label: 'Student', type: 'select', required: true, options: st.map((s) => ({ v: s.id, t: sname(s) + ' (' + s.admission_no + ')' })) }, { k: 'visit_date', label: 'Date', type: 'date', required: true }, { k: 'complaint', label: 'Complaint / symptoms', type: 'textarea', required: true, full: true, max: 500 }, { k: 'treatment', label: 'Treatment given', type: 'textarea', full: true, max: 500 }, { k: 'referred', label: 'Referred to hospital', type: 'checkbox' }, { k: 'parent_informed', label: 'Parent informed', type: 'checkbox' }] });
});
