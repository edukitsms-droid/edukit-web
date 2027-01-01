import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, modal, busy, toast, badge, fdate, cname, confirmBox, opts } from '../ui.js';
import { loadRefs, classOptions } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'admissions', title: 'Admissions', roles: ['admin', 'bursar', 'teacher'] });
  const refs = await loadRefs(sb, ['classes']);
  const link = location.origin + '/apply.html?s=' + me.school_id;
  const draw = async () => {
    const rows = ok(await sb.from('admission_applications').select('*').order('created_at', { ascending: false }).limit(500));
    mount(main, html`${title('Admissions', 'Applications sent through your public admission form.')}<div class="alert info">Share this link with parents: <b>${link}</b></div>
      ${table({ cols: [{ label: 'Date', render: (r) => fdate(r.created_at) }, { label: 'Child', render: (r) => html`<b>${r.child_first_name} ${r.child_last_name}</b><div class="mut sm">${r.gender || ''} ${r.date_of_birth ? '· born ' + fdate(r.date_of_birth) : ''}</div>` }, { label: 'Class applied', k: 'class_applied' },
        { label: 'Parent', render: (r) => html`${r.parent_name}<div class="mut sm">${r.parent_phone || ''} ${r.parent_email || ''}</div>` }, { label: 'Previous school', k: 'previous_school' }, { label: 'Status', render: (r) => badge(r.status, { admitted: 'ok', declined: 'bad', reviewing: 'warn' }[r.status] || 'pri') },
        { label: '', cls: 'nowrap', render: (r) => (['new', 'reviewing'].includes(r.status) ? html`<button class="btn sm pri" data-ad="${r.id}">Admit</button> <button class="btn sm" data-rv="${r.id}">Reviewing</button> <button class="btn sm" data-dc="${r.id}">Decline</button>` : '') }], rows, empty: 'No applications yet.' })}`);
    on(main, 'click', '[data-ad]', async (e, b) => {
      const r = await modal({ title: 'Admit this child', body: html`<div class="fg"><label>Place in class</label><select id="cl">${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><p class="mut sm">This creates the student and a family record with the parent's details, and generates the admission number.</p>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Admit', cls: 'pri', value: true, validate: async (d) => { const sid = ok(await sb.rpc('accept_application', { p_app: b.dataset.ad, p_class: $('#cl', d).value }));
          const cs = ok(await sb.from('class_subjects').select('subject_id').eq('class_id', $('#cl', d).value));
          if (cs.length) await sb.from('student_subjects').insert(cs.map((x) => ({ student_id: sid, subject_id: x.subject_id, school_id: me.school_id }))); toast('Student admitted', 'ok'); } }] });
      if (r) draw();
    });
    const setS = (sel, s) => on(main, 'click', sel, (e, b) => busy(b, async () => { ok(await sb.from('admission_applications').update({ status: s }).eq('id', b.dataset[sel.slice(6, 8)])); draw(); }));
    setS('[data-rv]', 'reviewing'); setS('[data-dc]', 'declined');
  };
  await draw();
});
