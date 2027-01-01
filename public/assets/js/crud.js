// A generic list + add/edit page. Most simple pages (subjects, vendors, events, library ...) are just a config for this.
import { ok } from './core.js';
import { html, mount, raw, $, on, table, formHtml, readForm, modal, busy, toast, fail, esc, csv, debounce, confirmBox } from './ui.js';
import { title } from './layout.js';

export async function crudPage({ sb, me, main, name, sub, tableName, select = '*', order, cols, fields, canEdit = true, canAdd = canEdit, addLabel = 'Add', extraBar, search = true,
  filter, beforeSave, afterSave, rowActions, exportName, defaults = {}, noun = 'record', softDelete, prep }) {
  let rows = [], q = '';
  const load = async () => { let qy = sb.from(tableName).select(select); if (filter) qy = filter(qy); if (order) qy = qy.order(order[0], { ascending: order[1] !== false }); rows = ok(await qy.limit(5000)); draw(); };
  const visible = () => (q ? rows.filter((r) => JSON.stringify(Object.values(r)).toLowerCase().includes(q)) : rows);
  const draw = () => {
    const allCols = [...cols];
    if (canEdit || rowActions) allCols.push({ label: '', cls: 'nowrap', render: (r) => html`${canEdit ? html`<button class="btn sm" data-edit="${r.id}">Edit</button> ` : ''}${softDelete ? html`<button class="btn sm" data-del="${r.id}">Remove</button> ` : ''}${rowActions ? rowActions(r) : ''}` });
    mount(main, html`${title(name, sub, html`${exportName ? html`<button class="btn" id="exp">Export CSV</button>` : ''}${canAdd ? html`<button class="btn pri" id="add">${addLabel}</button>` : ''}`)}
      ${extraBar || ''}${search ? html`<div class="bar"><input type="search" id="q" placeholder="Search..." value="${q}" aria-label="Search"></div>` : ''}
      ${table({ cols: allCols, rows: visible(), empty: 'No records yet.' })}<p class="mut sm">${visible().length} record(s)</p>`);
    const qi = $('#q', main); if (qi) { qi.oninput = debounce(() => { q = qi.value.toLowerCase(); draw(); const n = $('#q', main); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); }
    const a = $('#add', main); if (a) a.onclick = () => edit(null);
    const e = $('#exp', main); if (e) e.onclick = () => csv(exportName + '.csv', [cols.map((c) => c.label), ...visible().map((r) => cols.map((c) => (c.csv ? c.csv(r) : typeof r[c.k] === 'object' ? '' : r[c.k])))]);
  };
  on(main, 'click', '[data-edit]', (e, b) => edit(rows.find((r) => r.id === b.dataset.edit)));
  on(main, 'click', '[data-del]', async (e, b) => { if (!(await confirmBox('Move this ' + noun + ' to the trash? You can restore it later.'))) return; await busy(b, async () => { ok(await sb.rpc('trash_item', { p_kind: softDelete, p_id: b.dataset.del })); toast('Moved to trash', 'ok'); await load(); }); });
  async function edit(row) {
    const fs = typeof fields === 'function' ? await fields(row) : fields;
    const res = await modal({ title: (row ? 'Edit ' : 'Add ') + noun, wide: fs.length > 8, body: formHtml(fs, row ? (prep ? prep(row) : row) : defaults),
      buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => {
        let v = readForm(d, fs); if (beforeSave) v = (await beforeSave(v, row)) || v;
        const qy = row ? sb.from(tableName).update(v).eq('id', row.id) : sb.from(tableName).insert({ ...v, school_id: me.school_id });
        const r = await qy.select().single(); ok(r); if (afterSave) await afterSave(r.data, row);
        toast('Saved', 'ok'); } }] });
    if (res) await load();
  }
  await load();
  return { reload: load, rows: () => rows };
}
