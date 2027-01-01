import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, money, N, tabs, fdate, sname, today, csv } from '../ui.js';
import { crudPage } from '../crud.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'stock', title: 'Stock', roles: ['admin', 'bursar', 'teacher'] });
  mount(main, html`<div id="t"></div>`); const t = $('#t');
  tabs(t, ['Stock levels', 'Movements'], async (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); await (i === 0 ? levels : moves)(box); });
  async function levels(box) {
    const lv = ok(await sb.from('v_stock_levels').select('*').order('name')); const lm = Object.fromEntries(lv.map((l) => [l.item_id, l.on_hand]));
    await crudPage({ sb, me, main: box, name: 'Stock items', sub: 'Uniforms, books, sports wear... Quantity on hand comes from the movements.', tableName: 'stock_items', order: ['name'], noun: 'item', exportName: 'stock', defaults: { unit: 'pcs', active: true, selling_price: 0, reorder_level: 0 },
      cols: [{ label: 'Item', k: 'name' }, { label: 'Category', k: 'category' }, { label: 'On hand', cls: 'num', render: (r) => html`${N(lm[r.id])} ${r.unit} ${N(lm[r.id]) <= N(r.reorder_level) ? badge('low', 'bad') : ''}`, csv: (r) => lm[r.id] }, { label: 'Selling price', cls: 'num', render: (r) => money(r.selling_price) }],
      fields: [{ k: 'name', label: 'Item name', required: true, max: 80 }, { k: 'category', label: 'Category', max: 40 }, { k: 'unit', label: 'Unit', required: true, max: 12 }, { k: 'selling_price', label: 'Selling price', type: 'number', min: 0, step: '0.01' }, { k: 'reorder_level', label: 'Warn when stock is at or below', type: 'number', min: 0 }, { k: 'active', label: 'Active', type: 'checkbox' }] });
  }
  async function moves(box) {
    const items = ok(await sb.from('stock_items').select('id,name,unit,selling_price').eq('active', true).order('name'));
    const mv = ok(await sb.from('stock_movements').select('*, stock_items(name,unit), students(first_name,last_name)').order('created_at', { ascending: false }).limit(300));
    const K = { in: 'Stock in (purchase)', out: 'Stock out (issued)', sale: 'Sale to student', return_in: 'Customer return', return_out: 'Return to supplier', adjust_up: 'Count correction (+)', adjust_down: 'Count correction (-)' };
    mount(box, html`${title('Stock movements', 'Movements cannot be edited. To fix a mistake, post a correction.', html`<button class="btn pri" id="nm">New movement</button>`)}
      ${table({ cols: [{ label: 'Date', render: (r) => fdate(r.moved_on) }, { label: 'Item', render: (r) => r.stock_items.name }, { label: 'Type', render: (r) => K[r.kind] }, { label: 'Qty', cls: 'num', render: (r) => r.qty + ' ' + r.stock_items.unit }, { label: 'Price', cls: 'num', render: (r) => (r.unit_price != null ? money(r.unit_price) : r.unit_cost != null ? money(r.unit_cost) : '') }, { label: 'Student', render: (r) => (r.students ? sname(r.students) : '') }, { label: 'Note', render: (r) => r.note || r.reference || '' }], rows: mv, empty: 'No movements yet.' })}`);
    $('#nm', box).onclick = async () => {
      const fs = [{ k: 'item_id', label: 'Item', type: 'select', required: true, options: items.map((i) => ({ v: i.id, t: i.name })) }, { k: 'kind', label: 'Type', type: 'select', required: true, options: Object.entries(K).map(([v, t]) => ({ v, t })) }, { k: 'qty', label: 'Quantity', type: 'number', min: 0.01, step: '0.01', required: true },
        { k: 'unit_cost', label: 'Unit cost (purchases)', type: 'number', min: 0, step: '0.01' }, { k: 'unit_price', label: 'Unit price (sales)', type: 'number', min: 0, step: '0.01' }, { k: 'moved_on', label: 'Date', type: 'date', required: true }, { k: 'reference', label: 'Reference', max: 60 }, { k: 'note', label: 'Note', max: 150 }];
      const r = await modal({ title: 'New stock movement', body: formHtml(fs, { moved_on: today(), kind: 'in' }), buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.from('stock_movements').insert({ ...v, school_id: me.school_id })); toast('Saved', 'ok'); } }] });
      if (r) moves(box);
    };
  }
});
