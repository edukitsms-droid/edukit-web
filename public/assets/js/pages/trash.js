import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, busy, toast, fdate, sname } from '../ui.js';
run(async () => {
  const { sb, me, main } = await boot({ page: 'trash', title: 'Trash', roles: ['admin'] });
  const draw = async () => {
    const [st, cl, sj, fm] = await Promise.all([sb.from('students').select('id,first_name,last_name,other_names,admission_no,deleted_at').not('deleted_at', 'is', null), sb.from('classes').select('id,name,arm,deleted_at').not('deleted_at', 'is', null), sb.from('subjects').select('id,name,deleted_at').not('deleted_at', 'is', null), sb.from('families').select('id,family_name,code,deleted_at').not('deleted_at', 'is', null)]);
    const rows = [...ok(st).map((x) => ({ kind: 'students', id: x.id, label: sname(x) + ' (' + x.admission_no + ')', at: x.deleted_at })), ...ok(cl).map((x) => ({ kind: 'classes', id: x.id, label: x.name + ' ' + x.arm, at: x.deleted_at })), ...ok(sj).map((x) => ({ kind: 'subjects', id: x.id, label: x.name, at: x.deleted_at })), ...ok(fm).map((x) => ({ kind: 'families', id: x.id, label: x.family_name + ' (' + x.code + ')', at: x.deleted_at }))].sort((a, b) => b.at.localeCompare(a.at));
    mount(main, html`${title('Trash', 'Removed records stay here. Nothing is permanently deleted, and restoring brings everything back.')}${table({ cols: [{ label: 'Type', k: 'kind' }, { label: 'Item', k: 'label' }, { label: 'Removed', render: (r) => fdate(r.at) }, { label: '', render: (r) => html`<button class="btn sm pri" data-rs="${r.kind}|${r.id}">Restore</button>` }], rows, empty: 'The trash is empty.' })}`);
  };
  on(main, 'click', '[data-rs]', (e, b) => busy(b, async () => { const [k, id] = b.dataset.rs.split('|'); ok(await sb.rpc('restore_item', { p_kind: k, p_id: id })); toast('Restored', 'ok'); await draw(); }));
  await draw();
});
