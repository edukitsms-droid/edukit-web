import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, busy, toast, tabs, cname, money, N, raw } from '../ui.js';
import { loadRefs } from '../pick.js';
import { crudPage } from '../crud.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'fees', title: 'Fee setup', roles: ['admin', 'bursar'] });
  mount(main, html`${title('Fee setup', 'Define the fee items, then the amount of each item for each class. Bills are built from this.')}<div id="t"></div>`);
  const t = $('#t');
  tabs(t, ['Fee items', 'Amounts per class'], async (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); await (i === 0 ? items : amounts)(box); });
  async function items(box) {
    await crudPage({ sb, me, main: box, name: 'Fee items', tableName: 'fee_items', order: ['name'], noun: 'fee item', search: false,
      cols: [{ label: 'Item', k: 'name' }, { label: 'Compulsory', render: (r) => (r.compulsory ? 'Yes' : 'Optional (chosen per bill)') }, { label: 'Applies to', k: 'applies_to' }, { label: 'Charged', k: 'frequency' }, { label: 'Active', render: (r) => (r.active ? 'Yes' : 'No') }],
      defaults: { compulsory: true, applies_to: 'all', frequency: 'termly', active: true },
      fields: [{ k: 'name', label: 'Item name', required: true, max: 80 }, { k: 'compulsory', label: 'Compulsory (added to every bill)', type: 'checkbox' },
        { k: 'applies_to', label: 'Applies to', type: 'select', required: true, options: [{ v: 'all', t: 'All students' }, { v: 'new', t: 'New students only' }, { v: 'returning', t: 'Returning students only' }] },
        { k: 'frequency', label: 'Charged', type: 'select', required: true, options: [{ v: 'termly', t: 'Every term' }, { v: 'term1', t: 'First term only' }, { v: 'term2', t: 'Second term only' }, { v: 'term3', t: 'Third term only' }] }, { k: 'active', label: 'Active', type: 'checkbox' }] });
  }
  async function amounts(box) {
    const refs = await loadRefs(sb, ['classes']);
    const its = ok(await sb.from('fee_items').select('*').eq('active', true).order('name'));
    const am = ok(await sb.from('fee_amounts').select('*')); const key = (i, c) => i + '|' + c; const cur = Object.fromEntries(am.map((a) => [key(a.fee_item_id, a.class_id), a.amount]));
    if (!its.length) { mount(box, html`<div class="alert warn">Add fee items first.</div>`); return; }
    mount(box, html`<div class="tbl-wrap"><table><thead><tr><th>Item</th>${refs.classes.map((c) => html`<th class="num">${cname(c)}</th>`)}</tr></thead><tbody>
      ${its.map((i) => html`<tr><td><b>${i.name}</b></td>${refs.classes.map((c) => html`<td><input type="number" min="0" step="0.01" style="width:110px" data-i="${i.id}" data-c="${c.id}" value="${cur[key(i.id, c.id)] ?? ''}"></td>`)}</tr>`)}</tbody></table></div>
      <p class="mut sm">Leave a box empty if the class does not pay that item. Changing amounts does not change bills already created.</p><p><button class="btn pri" id="sv">Save amounts</button></p>`);
    $('#sv', box).onclick = (e) => busy(e.target, async () => {
      const up = [], del = [];
      box.querySelectorAll('input[data-i]').forEach((x) => { const k = key(x.dataset.i, x.dataset.c), v = x.value === '' ? null : N(x.value); if (v !== null && v < 0) throw new Error('Amounts cannot be negative');
        if (v === null && cur[k] !== undefined) del.push([x.dataset.i, x.dataset.c]); else if (v !== null && v !== N(cur[k])) up.push({ fee_item_id: x.dataset.i, class_id: x.dataset.c, school_id: me.school_id, amount: v }); });
      if (up.length) ok(await sb.from('fee_amounts').upsert(up, { onConflict: 'fee_item_id,class_id' }));
      for (const [i, c] of del) ok(await sb.from('fee_amounts').delete().eq('fee_item_id', i).eq('class_id', c));
      toast(`Saved (${up.length} changed, ${del.length} removed)`, 'ok'); await amounts(box); });
  }
});
