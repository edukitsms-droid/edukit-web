import { boot, run } from '../layout.js';
import { ok, all } from '../core.js';
import { html, sname, money } from '../ui.js';
import { crudPage } from '../crud.js';
run(async () => {
  const c = await boot({ page: 'families', title: 'Families', roles: ['admin', 'bursar'] });
  const { sb, me } = c; const canEdit = me.role === 'admin' || (me.rights || []).includes('registrar');
  const kids = {}; (await all(sb.from('students').select('family_id,first_name,last_name').is('deleted_at', null).not('family_id', 'is', null))).forEach((s) => { (kids[s.family_id] = kids[s.family_id] || []).push(sname(s)); });
  const f = (k, l, t) => ({ k, label: l, type: t, max: 120 });
  await crudPage({ ...c, name: 'Families', sub: 'Children of the same parents share a family. A family can pay one amount for all its children.', tableName: 'families', select: '*', filter: (q) => q.is('deleted_at', null), order: ['family_name'], canEdit, canAdd: canEdit, noun: 'family', softDelete: 'families', exportName: 'families',
    cols: [{ label: 'Code', k: 'code' }, { label: 'Family', k: 'family_name' }, { label: 'Father', render: (r) => html`${r.father_name || ''}<div class="mut sm">${r.father_phone || ''}</div>` }, { label: 'Mother', render: (r) => html`${r.mother_name || ''}<div class="mut sm">${r.mother_phone || ''}</div>` },
      { label: 'Guardian', render: (r) => html`${r.guardian_name || ''}<div class="mut sm">${r.guardian_phone || ''}</div>` }, { label: 'Children', render: (r) => (kids[r.id] || []).join(', '), csv: (r) => (kids[r.id] || []).join('; ') }],
    rowActions: (r) => html`<a class="btn sm" href="payments.html?family=${r.id}">Pay fees</a>`,
    beforeSave: async (v, row) => { if (!row && !v.code) v.code = ok(await sb.rpc('next_code', { p_kind: 'FAM' })); return v; },
    fields: (row) => [{ k: 'code', label: 'Family code', max: 30, readonly: !!row, help: row ? '' : 'Leave empty to generate' }, { k: 'family_name', label: 'Family name', required: true, max: 120 },
      f('father_name', 'Father name'), f('father_phone', 'Father phone', 'tel'), f('father_email', 'Father email', 'email'), f('mother_name', 'Mother name'), f('mother_phone', 'Mother phone', 'tel'), f('mother_email', 'Mother email', 'email'),
      f('guardian_name', 'Guardian name'), f('guardian_phone', 'Guardian phone', 'tel'), f('guardian_email', 'Guardian email', 'email'), { k: 'address', label: 'Address', full: true, max: 300 }] });
});
