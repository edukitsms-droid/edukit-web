import { boot, run, title } from '../layout.js';
import { ok, callFn } from '../core.js';
import { html, mount, $, on, table, modal, busy, toast, fdate, cname, confirmBox, badge } from '../ui.js';
import { loadRefs, classOptions } from '../pick.js';
import { crudPage } from '../crud.js';

run(async () => {
  const c = await boot({ page: 'announcements', title: 'Announcements' });
  const { sb, me } = c; const admin = me.role === 'admin';
  const refs = await loadRefs(sb, ['classes']); const cm = Object.fromEntries(refs.classes.map((x) => [x.id, cname(x)]));
  await crudPage({ ...c, name: 'Announcements', sub: admin ? 'Shown on each person\'s dashboard or portal. You can also email them.' : '', tableName: 'announcements', order: ['created_at', false], canEdit: admin, canAdd: admin, noun: 'announcement', search: false, defaults: { audience: 'all' },
    prep: (r) => ({ ...r, publish_at: (r.publish_at || '').slice(0, 10), expires_at: (r.expires_at || '').slice(0, 10) }),
    cols: [{ label: 'Date', render: (r) => fdate(r.publish_at) }, { label: 'Announcement', render: (r) => html`<b>${r.title}</b><div>${r.body}</div>` }, { label: 'For', render: (r) => r.audience + (r.class_id ? ' · ' + (cm[r.class_id] || '') : '') }, ...(admin ? [{ label: 'Expires', render: (r) => fdate(r.expires_at) }] : [])],
    rowActions: (r) => (admin && ['parents', 'staff'].includes(r.audience) ? html`<button class="btn sm" data-em="${r.id}">Email</button>` : ''),
    fields: [{ k: 'title', label: 'Title', required: true, max: 150, full: true }, { k: 'body', label: 'Message', type: 'textarea', required: true, full: true, max: 4000 }, { k: 'audience', label: 'Who sees it', type: 'select', required: true, options: [{ v: 'all', t: 'Everyone' }, { v: 'staff', t: 'Staff only' }, { v: 'parents', t: 'Parents only' }, { v: 'students', t: 'Students only' }] },
      { k: 'class_id', label: 'Only this class (optional, for emails to parents)', type: 'select', options: classOptions(refs.classes) }, { k: 'publish_at', label: 'Show from', type: 'date' }, { k: 'expires_at', label: 'Hide after', type: 'date' }],
    beforeSave: (v) => { if (!v.publish_at) delete v.publish_at; return v; } });
  on(c.main, 'click', '[data-em]', async (e, b) => {
    const a = ok(await sb.from('announcements').select('*').eq('id', b.dataset.em).single());
    if (!(await confirmBox(`Email "${a.title}" to ${a.audience === 'parents' ? 'all parents' + (a.class_id ? ' of ' + cm[a.class_id] : '') : 'all staff'}?`, 'Send emails'))) return;
    await busy(b, async () => { const r = await callFn(sb, 'send-email', { template: 'announcement', audience: a.audience, class_id: a.class_id, title: a.title, body: a.body }); toast(`Sent ${r.sent}, failed ${r.failed}${r.error ? ' (' + r.error + ')' : ''}`, r.failed ? 'bad' : 'ok'); });
  });
});
