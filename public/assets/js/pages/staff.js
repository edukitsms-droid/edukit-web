import { boot, run, title } from '../layout.js';
import { ok, callFn } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, tabs, ftime, confirmBox, raw } from '../ui.js';
import { loadRefs, pickStudents } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'staff', title: 'Staff & users', roles: ['admin'] });
  const RIGHTS = [['registrar', 'Register students & families'], ['stock', 'Stock keeper'], ['medical', 'Medical records'], ['cbt', 'Create CBT exams for any class'], ['library', 'Librarian'], ['finance_view', 'View finance']];
  mount(main, html`${title('Staff & users', 'Everyone who can sign in to this school. People are invited by email and choose their own password.')}<div id="t"></div>`);
  const t = $('#t'); let kind = 0;
  const draw = async () => {
    const roles = [['admin', 'bursar', 'teacher'], ['parent'], ['student']][kind];
    const rows = ok(await sb.from('profiles').select('*').in('role', roles).order('full_name'));
    [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); });
    const box = document.createElement('div'); t.appendChild(box);
    mount(box, html`<div class="flex mb"><button class="btn pri" id="inv">Invite ${['staff member', 'parent', 'student'][kind]}</button></div>${table({ cols: [{ label: 'Name', k: 'full_name' }, { label: 'Email', k: 'email' }, { label: 'Role', render: (r) => badge(r.role, 'pri') },
      ...(kind === 0 ? [{ label: 'Extra rights', render: (r) => (r.rights || []).join(', ') }] : []), { label: 'Status', render: (r) => badge(r.active ? 'active' : 'switched off', r.active ? 'ok' : 'bad') }, { label: 'Last seen', render: (r) => ftime(r.last_seen) },
      { label: '', cls: 'nowrap', render: (r) => (r.id === me.id ? '' : html`<button class="btn sm" data-ed="${r.id}">Edit</button> <button class="btn sm" data-rs="${r.email}">Send reset link</button> ${r.role === 'parent' ? html`<button class="btn sm" data-ch="${r.id}">Children</button>` : ''}`) }], rows, empty: 'Nobody yet.' })}`);
    $('#inv', box).onclick = () => invite(roles);
    on(box, 'click', '[data-rs]', (e, b) => busy(b, async () => { await sb.auth.resetPasswordForEmail(b.dataset.rs, { redirectTo: location.origin + '/reset-password.html' }); toast('Reset link sent (if the email is valid)', 'ok'); }));
    on(box, 'click', '[data-ed]', (e, b) => edit(rows.find((r) => r.id === b.dataset.ed)));
    on(box, 'click', '[data-ch]', (e, b) => children(b.dataset.ch));
  };
  tabs(t, ['Staff', 'Parents', 'Students'], (i) => { kind = i; draw(); });

  async function invite(roles) {
    const fs = [{ k: 'full_name', label: 'Full name', required: true, max: 120 }, { k: 'email', label: 'Email', type: 'email', required: true, max: 200 }, { k: 'phone', label: 'Phone', type: 'tel', max: 30 }];
    if (kind === 0) fs.push({ k: 'role', label: 'Role', type: 'select', required: true, options: [{ v: 'teacher', t: 'Teacher' }, { v: 'bursar', t: 'Bursar' }, { v: 'admin', t: 'Admin' }] });
    let picked = [];
    const r = await modal({ title: 'Invite', body: html`${formHtml(fs)}${kind === 0 ? html`<div class="fg"><label>Extra rights (optional)</label>${RIGHTS.map(([k, l]) => html`<label class="flex" style="font-weight:400"><input type="checkbox" data-r="${k}"> ${l}</label>`)}</div>` : html`<p class="mut">Choose the child${kind === 1 ? '(ren)' : ''} next: <button type="button" class="btn sm" id="pk">Choose students</button> <span id="pkn"></span></p>`}`,
      onOpen: (d) => { const pk = $('#pk', d); if (pk) pk.onclick = async () => { const refs = await loadRefs(sb, ['classes', 'students']); const v = await pickStudents({ sb, ...refs, single: kind === 2, selected: picked }); if (v) { picked = v; $('#pkn', d).textContent = v.length + ' selected'; } }; },
      buttons: [{ label: 'Cancel', value: false }, { label: 'Send invitation', cls: 'pri', value: true, validate: async (d) => {
        const v = readForm(d, fs); const body = { ...v, role: kind === 0 ? v.role : kind === 1 ? 'parent' : 'student', rights: [...d.querySelectorAll('[data-r]:checked')].map((x) => x.dataset.r), student_ids: picked };
        if (kind > 0 && !picked.length) throw new Error('Choose the student(s) first');
        const res = await callFn(sb, 'invite-user', body); toast(res.emailed ? 'Invitation sent' : 'Account created but the email failed: ' + res.email_error, res.emailed ? 'ok' : 'bad'); } }] });
    if (r) draw();
  }
  async function edit(p) {
    const fs = [{ k: 'full_name', label: 'Full name', required: true, max: 120 }, { k: 'phone', label: 'Phone', max: 30 }, ...(p.role !== 'parent' && p.role !== 'student' ? [{ k: 'role', label: 'Role', type: 'select', required: true, options: [{ v: 'teacher', t: 'Teacher' }, { v: 'bursar', t: 'Bursar' }, { v: 'admin', t: 'Admin' }] }] : []), { k: 'active', label: 'Account is active (untick to switch off sign-in)', type: 'checkbox', full: true }];
    const r = await modal({ title: 'Edit ' + p.full_name, body: html`${formHtml(fs, p)}${['teacher', 'bursar'].includes(p.role) ? html`<div class="fg"><label>Extra rights</label>${RIGHTS.map(([k, l]) => html`<label class="flex" style="font-weight:400"><input type="checkbox" data-r="${k}" ${raw((p.rights || []).includes(k) ? 'checked' : '')}> ${l}</label>`)}</div>` : ''}`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); if (['teacher', 'bursar'].includes(p.role)) v.rights = [...d.querySelectorAll('[data-r]:checked')].map((x) => x.dataset.r); ok(await sb.from('profiles').update(v).eq('id', p.id)); toast('Saved', 'ok'); } }] });
    if (r) draw();
  }
  async function children(pid) {
    const refs = await loadRefs(sb, ['classes', 'students']);
    const cur = ok(await sb.from('parent_students').select('student_id').eq('parent_id', pid)).map((x) => x.student_id);
    const v = await pickStudents({ sb, ...refs, selected: cur, title: 'Children of this parent' }); if (!v) return;
    const del = cur.filter((x) => !v.includes(x)), add = v.filter((x) => !cur.includes(x));
    if (del.length) ok(await sb.from('parent_students').delete().eq('parent_id', pid).in('student_id', del));
    if (add.length) ok(await sb.from('parent_students').insert(add.map((x) => ({ parent_id: pid, student_id: x, school_id: me.school_id }))));
    toast('Saved', 'ok');
  }
});
