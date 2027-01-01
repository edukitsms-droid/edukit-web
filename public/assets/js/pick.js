// small shared pickers
import { ok, all } from './core.js';
import { html, mount, raw, $, modal, sname, cname, debounce, esc } from './ui.js';

export async function loadRefs(sb, what = ['classes']) {
  const out = {};
  if (what.includes('classes')) out.classes = ok(await sb.from('classes').select('id,name,arm,level,section').is('deleted_at', null).order('level').order('name'));
  if (what.includes('subjects')) out.subjects = ok(await sb.from('subjects').select('id,name,code').is('deleted_at', null).order('name'));
  if (what.includes('terms')) out.terms = ok(await sb.from('academic_terms').select('*').order('session', { ascending: false }).order('term', { ascending: false }));
  if (what.includes('families')) out.families = ok(await sb.from('families').select('id,code,family_name').is('deleted_at', null).order('family_name'));
  if (what.includes('teachers')) out.teachers = ok(await sb.from('profiles').select('id,full_name,role').in('role', ['teacher', 'admin', 'bursar']).eq('active', true).order('full_name'));
  if (what.includes('students')) out.students = await all(sb.from('students').select('id,admission_no,first_name,last_name,other_names,class_id,family_id,status,gender,student_type,photo_path,user_id').is('deleted_at', null).order('last_name'));
  return out;
}
export const classOptions = (cl) => cl.map((c) => ({ v: c.id, t: cname(c) }));
export const termLabel = (t) => t.session + ' · Term ' + t.term;
export const termOptions = (ts) => ts.map((t) => ({ v: t.id, t: termLabel(t) + (t.is_current ? ' (current)' : '') }));

// choose one or more students (search box + list)
export async function pickStudents({ sb, students, classes, selected = [], single = false, title = 'Choose students' }) {
  const cm = Object.fromEntries(classes.map((c) => [c.id, cname(c)]));
  const sel = new Set(selected);
  return modal({ title, wide: true, body: html`<div class="bar"><input type="search" id="ps" placeholder="Search name or admission number"></div><div id="pl" style="max-height:340px;overflow:auto"></div>`,
    onOpen: (d) => {
      const draw = () => { const q = $('#ps', d).value.toLowerCase(); const list = students.filter((s) => !q || (sname(s) + ' ' + s.admission_no).toLowerCase().includes(q)).slice(0, 80);
        mount($('#pl', d), html`${list.map((s) => html`<label class="flex" style="font-weight:400"><input type="${single ? 'radio' : 'checkbox'}" name="pk" value="${s.id}" ${raw(sel.has(s.id) ? "checked" : "")}> ${sname(s)} <span class="mut sm">${s.admission_no} · ${cm[s.class_id] || ''}</span></label>`)}${list.length === 80 ? html`<p class="mut sm">Showing 80 - type to narrow down.</p>` : ''}`);
      };
      d.addEventListener('change', (e) => { if (e.target.name !== 'pk') return; if (single) sel.clear(); e.target.checked ? sel.add(e.target.value) : sel.delete(e.target.value); });
      $('#ps', d).oninput = debounce(draw, 150); draw(); },
    buttons: [{ label: 'Cancel', value: null }, { label: 'Done', cls: 'pri', value: () => [...sel] }] });
}

export const studentFields = (refs, row) => [
  { k: 'admission_no', label: 'Admission number', max: 40, help: row ? '' : 'Leave empty to generate' }, { k: 'class_id', label: 'Class', type: 'select', required: true, options: classOptions(refs.classes) },
  { k: 'first_name', label: 'First name', required: true, max: 60 }, { k: 'last_name', label: 'Last name', required: true, max: 60 }, { k: 'other_names', label: 'Other names', max: 60 },
  { k: 'gender', label: 'Gender', type: 'select', options: [{ v: 'Male', t: 'Male' }, { v: 'Female', t: 'Female' }] }, { k: 'date_of_birth', label: 'Date of birth', type: 'date' },
  { k: 'family_id', label: 'Family', type: 'select', options: refs.families.map((f) => ({ v: f.id, t: f.family_name + ' (' + f.code + ')' })), help: 'Create the family first under Families' },
  { k: 'status', label: 'Status', type: 'select', required: true, options: ['active', 'graduated', 'withdrawn', 'transferred'].map((v) => ({ v, t: v })) },
  { k: 'student_type', label: 'New or returning', type: 'select', required: true, options: [{ v: 'new', t: 'New student' }, { v: 'returning', t: 'Returning student' }], help: 'Decides which fees apply' },
  { k: 'admitted_on', label: 'Admitted on', type: 'date' }, { k: 'state_of_origin', label: 'State of origin', max: 40 }, { k: 'nationality', label: 'Nationality', max: 40 }, { k: 'religion', label: 'Religion', max: 30 },
  { k: 'blood_group', label: 'Blood group', max: 5 }, { k: 'genotype', label: 'Genotype', max: 5 }, { k: 'address', label: 'Address', full: true, max: 300 }];

