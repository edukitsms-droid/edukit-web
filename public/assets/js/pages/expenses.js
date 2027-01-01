import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, busy, toast, badge, money, fdate, askReason, confirmBox, tabs, today } from '../ui.js';
import { crudPage } from '../crud.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'expenses', title: 'Expenses', roles: ['admin', 'bursar'] });
  const vendors = ok(await sb.from('vendors').select('id,name').eq('active', true).order('name'));
  const vm = Object.fromEntries(vendors.map((v) => [v.id, v.name]));
  mount(main, html`<div id="t"></div>`); const t = $('#t');
  tabs(t, ['Expenses', 'Vendors'], async (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); await (i === 0 ? exp : ven)(box); });
  async function exp(box) {
    await crudPage({ sb, me, main: box, name: 'Expenses', sub: me.role === 'admin' ? 'Pending expenses wait for your approval.' : 'Your expenses need the admin\'s approval (unless below the limit set in School settings).', tableName: 'expenses', order: ['expense_date', false], noun: 'expense', exportName: 'expenses', canEdit: false, canAdd: true,
      defaults: { expense_date: today(), method: 'cash' },
      cols: [{ label: 'Date', render: (r) => fdate(r.expense_date) }, { label: 'Category', k: 'category' }, { label: 'Description', k: 'description' }, { label: 'Vendor', render: (r) => vm[r.vendor_id] || '', csv: (r) => vm[r.vendor_id] || '' }, { label: 'Amount', cls: 'num', render: (r) => money(r.amount) },
        { label: 'Status', render: (r) => html`${badge(r.status, { approved: 'ok', pending: 'warn', rejected: 'bad', void: 'bad' }[r.status])}${r.void_reason ? html`<div class="mut sm">${r.void_reason}</div>` : ''}` }],
      rowActions: (r) => (me.role !== 'admin' ? '' : r.status === 'pending' ? html`<button class="btn sm pri" data-ap="${r.id}">Approve</button> <button class="btn sm" data-rj="${r.id}">Reject</button>` : r.status === 'approved' ? html`<button class="btn sm" data-vd="${r.id}">Void</button>` : ''),
      fields: [{ k: 'expense_date', label: 'Date', type: 'date', required: true }, { k: 'category', label: 'Category', required: true, max: 60, help: 'e.g. Salaries, Electricity, Repairs, Stationery' }, { k: 'description', label: 'Description', required: true, max: 200, full: true },
        { k: 'amount', label: 'Amount', type: 'number', min: 0.01, step: '0.01', required: true }, { k: 'vendor_id', label: 'Vendor', type: 'select', options: vendors.map((v) => ({ v: v.id, t: v.name })) },
        { k: 'method', label: 'Paid by', type: 'select', required: true, options: ['cash', 'transfer', 'pos', 'cheque', 'online'].map((v) => ({ v, t: v })) }, { k: 'reference', label: 'Reference', max: 60 }] });
    const set = (sel, status) => on(box, 'click', sel, (e, b) => busy(b, async () => { ok(await sb.from('expenses').update({ status }).eq('id', b.dataset[sel.slice(6, 8)])); toast('Done', 'ok'); await exp(box); }));
    set('[data-ap]', 'approved'); set('[data-rj]', 'rejected');
    on(box, 'click', '[data-vd]', async (e, b) => { const why = await askReason('Void this expense'); if (!why) return; await busy(b, async () => { ok(await sb.from('expenses').update({ status: 'void', void_reason: why }).eq('id', b.dataset.vd)); toast('Voided', 'ok'); await exp(box); }); });
  }
  async function ven(box) {
    await crudPage({ sb, me, main: box, name: 'Vendors', tableName: 'vendors', order: ['name'], noun: 'vendor', defaults: { active: true }, cols: [{ label: 'Name', k: 'name' }, { label: 'Phone', k: 'phone' }, { label: 'Email', k: 'email' }, { label: 'Terms', k: 'terms' }, { label: 'Active', render: (r) => (r.active ? 'Yes' : 'No') }],
      fields: [{ k: 'name', label: 'Vendor name', required: true, max: 120 }, { k: 'phone', label: 'Phone', max: 30 }, { k: 'email', label: 'Email', type: 'email', max: 120 }, { k: 'terms', label: 'Payment terms', max: 120 }, { k: 'address', label: 'Address', full: true, max: 200 }, { k: 'active', label: 'Active', type: 'checkbox' }] });
  }
});
