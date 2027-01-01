import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, ftime, sname } from '../ui.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'complaints', title: 'Complaints', roles: ['admin', 'parent', 'student'] });
  const admin = me.role === 'admin';
  const kids = admin ? [] : ok(await sb.from('students').select('id,first_name,last_name'));
  const draw = async () => {
    const rows = ok(await sb.from('complaints').select('*, profiles:from_user(full_name)').order('created_at', { ascending: false }).limit(300));
    mount(main, html`${title('Complaints & messages', admin ? 'Messages from parents and students.' : 'Send a message to the school. The school replies here.', admin ? '' : html`<button class="btn pri" id="nw">New message</button>`)}
      ${table({ cols: [{ label: 'Date', render: (r) => ftime(r.created_at) }, ...(admin ? [{ label: 'From', render: (r) => r.profiles ? r.profiles.full_name : '' }] : []), { label: 'Message', render: (r) => html`<b>${r.subject}</b><div>${r.message}</div>${r.response ? html`<div class="alert info mt"><b>School reply:</b> ${r.response}</div>` : ''}` }, { label: 'Status', render: (r) => badge(r.status, { resolved: 'ok', in_progress: 'warn' }[r.status] || 'pri') }, ...(admin ? [{ label: '', render: (r) => html`<button class="btn sm" data-rp="${r.id}">Reply</button>` }] : [])], rows, empty: 'No messages.' })}`);
    const nw = $('#nw'); if (nw) nw.onclick = async () => {
      const fs = [{ k: 'student_id', label: 'About which child (optional)', type: 'select', options: kids.map((k) => ({ v: k.id, t: sname(k) })) }, { k: 'subject', label: 'Subject', required: true, max: 120, full: true }, { k: 'message', label: 'Message', type: 'textarea', required: true, full: true, max: 4000 }];
      const r = await modal({ title: 'New message', body: formHtml(fs), buttons: [{ label: 'Cancel', value: false }, { label: 'Send', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.rpc('rate_limit_me', { p_action: 'complaint', p_max: 5, p_window_sec: 3600 })); ok(await sb.from('complaints').insert({ ...v, school_id: me.school_id, from_user: me.id })); toast('Sent', 'ok'); } }] }); if (r) draw(); };
    on(main, 'click', '[data-rp]', async (e, b) => { const row = rows.find((x) => x.id === b.dataset.rp); const fs = [{ k: 'response', label: 'Your reply', type: 'textarea', full: true, max: 2000 }, { k: 'status', label: 'Status', type: 'select', required: true, options: [{ v: 'open', t: 'Open' }, { v: 'in_progress', t: 'In progress' }, { v: 'resolved', t: 'Resolved' }] }];
      const r = await modal({ title: 'Reply', body: html`<p><b>${row.subject}</b><br>${row.message}</p>${formHtml(fs, row)}`, buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.from('complaints').update({ ...v, responded_by: me.id }).eq('id', row.id)); toast('Saved', 'ok'); } }] }); if (r) draw(); });
  };
  await draw();
});
