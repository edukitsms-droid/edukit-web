import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, cname, ftime, confirmBox, opts, raw } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';

run(async () => {
  const { sb, me, main, term } = await boot({ page: 'cbt', title: 'CBT exams', roles: ['admin', 'bursar', 'teacher'] });
  const refs = await loadRefs(sb, ['classes', 'subjects', 'terms']); const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)])), sm = Object.fromEntries(refs.subjects.map((s) => [s.id, s.name]));
  const canMake = me.role !== 'bursar';
  const draw = async () => {
    const rows = ok(await sb.from('cbt_exams').select('*').order('created_at', { ascending: false }));
    const att = ok(await sb.from('cbt_attempts').select('exam_id')); const ac = {}; att.forEach((a) => { ac[a.exam_id] = (ac[a.exam_id] || 0) + 1; });
    mount(main, html`${title('CBT exams', 'Computer-based tests. Students take them on their own login; marking is automatic and answers stay on the server.', canMake ? html`<button class="btn pri" id="nw">Create exam</button>` : '')}
      ${table({ cols: [{ label: 'Title', render: (r) => html`<a href="cbt-edit.html?id=${r.id}"><b>${r.title}</b></a>` }, { label: 'Class', render: (r) => cm[r.class_id] }, { label: 'Subject', render: (r) => sm[r.subject_id] || '' }, { label: 'Minutes', k: 'duration_min', cls: 'num' }, { label: 'Window', render: (r) => (r.opens_at ? ftime(r.opens_at) : 'Any time') + (r.closes_at ? ' → ' + ftime(r.closes_at) : '') },
        { label: 'Status', render: (r) => badge(r.status, { published: 'ok', closed: '', draft: 'warn' }[r.status]) }, { label: 'Attempts', cls: 'num', render: (r) => ac[r.id] || 0 },
        { label: '', cls: 'nowrap', render: (r) => html`<a class="btn sm" href="cbt-edit.html?id=${r.id}">${r.status === 'draft' ? 'Edit questions' : 'View'}</a> <a class="btn sm" href="cbt-results.html?id=${r.id}">Results</a>` }], rows, empty: 'No exams yet.' })}`);
    const nw = $('#nw'); if (nw) nw.onclick = create;
  };
  async function create() {
    let classes = refs.classes;
    if (me.role === 'teacher' && !(me.rights || []).includes('cbt')) { const ta = ok(await sb.from('teaching_assignments').select('class_id').eq('teacher_id', me.id)).map((x) => x.class_id); classes = classes.filter((c) => ta.includes(c.id)); }
    if (!classes.length) return toast('You do not teach any class yet.', 'bad');
    const fs = [{ k: 'title', label: 'Exam title', required: true, max: 120, full: true }, { k: 'class_id', label: 'Class', type: 'select', required: true, options: classOptions(classes) }, { k: 'subject_id', label: 'Subject', type: 'select', required: true, options: refs.subjects.map((s) => ({ v: s.id, t: s.name })) },
      { k: 'term_id', label: 'Term', type: 'select', required: true, options: termOptions(refs.terms) }, { k: 'duration_min', label: 'Duration (minutes)', type: 'number', min: 1, required: true }, { k: 'opens_at', label: 'Opens (optional)', type: 'datetime-local' }, { k: 'closes_at', label: 'Closes (optional)', type: 'datetime-local' },
      { k: 'max_attempts', label: 'Attempts allowed', type: 'number', min: 1, required: true }, { k: 'shuffle_questions', label: 'Shuffle questions', type: 'checkbox' }, { k: 'shuffle_options', label: 'Shuffle options', type: 'checkbox' }, { k: 'show_result', label: 'Show the score to the student after submitting', type: 'checkbox', full: true }, { k: 'instructions', label: 'Instructions', type: 'textarea', full: true, max: 800 }];
    const r = await modal({ title: 'Create CBT exam', wide: true, body: formHtml(fs, { duration_min: 30, max_attempts: 1, shuffle_questions: true, shuffle_options: true, show_result: true, term_id: term && term.id }), buttons: [{ label: 'Cancel', value: false }, { label: 'Create & add questions', cls: 'pri', value: true, validate: async (d) => {
      const v = readForm(d, fs); ['opens_at', 'closes_at'].forEach((k) => { v[k] = v[k] ? new Date(v[k]).toISOString() : null; });
      const x = ok(await sb.from('cbt_exams').insert({ ...v, school_id: me.school_id, created_by: me.id }).select('id').single()); location.href = 'cbt-edit.html?id=' + x.id; } }] });
  }
  await draw();
});
