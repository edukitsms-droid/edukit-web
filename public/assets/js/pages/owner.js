import { boot, run, title } from '../layout.js';
import { ok, callFn } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, fdate, confirmBox } from '../ui.js';
run(async () => {
  const { sb, me, main } = await boot({ page: 'owner', title: 'Schools', roles: ['owner'] });
  const draw = async () => {
    const s = ok(await sb.from('schools').select('*').order('name'));
    mount(main, html`${title('Schools on this platform', 'You manage schools and their first admin. You cannot see any school\'s students, fees or scores.', html`<button class="btn pri" id="ns">Create school</button>`)}
      ${table({ cols: [{ label: 'School', k: 'name' }, { label: 'Type', k: 'school_type' }, { label: 'Created', render: (r) => fdate(r.created_at) }, { label: 'Status', render: (r) => badge(r.active ? 'active' : 'switched off', r.active ? 'ok' : 'bad') },
        { label: '', cls: 'nowrap', render: (r) => html`<button class="btn sm" data-ia="${r.id}">Invite admin</button> <button class="btn sm" data-tg="${r.id}|${r.active}">${r.active ? 'Switch off' : 'Switch on'}</button>` }], rows: s, empty: 'No schools yet.' })}`);
    $('#ns').onclick = async () => { const fs = [{ k: 'name', label: 'School name', required: true, max: 160, full: true }, { k: 'type', label: 'Type', type: 'select', required: true, options: [{ v: 'both', t: 'Primary & secondary' }, { v: 'primary', t: 'Primary' }, { v: 'secondary', t: 'Secondary' }] }];
      const r = await modal({ title: 'Create school', body: formHtml(fs), buttons: [{ label: 'Cancel', value: false }, { label: 'Create', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.rpc('owner_create_school', { p_name: v.name, p_type: v.type })); toast('School created. Now invite its admin.', 'ok'); } }] }); if (r) draw(); };
  };
  on(main, 'click', '[data-ia]', async (e, b) => { const fs = [{ k: 'full_name', label: 'Admin full name', required: true, max: 120 }, { k: 'email', label: 'Admin email', type: 'email', required: true, max: 200 }];
    const r = await modal({ title: 'Invite the school admin', body: formHtml(fs), buttons: [{ label: 'Cancel', value: false }, { label: 'Send invitation', cls: 'pri', value: true, validate: async (d) => { const res = await callFn(sb, 'invite-user', { ...readForm(d, fs), role: 'admin', school_id: b.dataset.ia }); toast(res.emailed ? 'Invitation sent' : 'Created, but the email failed: ' + res.email_error, res.emailed ? 'ok' : 'bad'); } }] }); });
  on(main, 'click', '[data-tg]', async (e, b) => { const [id, act] = b.dataset.tg.split('|'); if (!(await confirmBox(act === 'true' ? 'Switch this school OFF? Nobody in it can sign in until you switch it on again.' : 'Switch this school on?'))) return; await busy(b, async () => { ok(await sb.rpc('owner_set_school_active', { p_school: id, p_active: act !== 'true' })); await draw(); }); });
  await draw();
});
