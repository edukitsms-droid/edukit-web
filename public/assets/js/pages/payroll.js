import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, money, N, tabs, confirmBox, fdate } from '../ui.js';
import { crudPage } from '../crud.js';
import { schoolHead, printHtml } from '../docs.js';

run(async () => {
  const { sb, me, main, school } = await boot({ page: 'payroll', title: 'Payroll', roles: ['admin', 'bursar'] });
  mount(main, html`<div id="t"></div>`); const t = $('#t');
  tabs(t, ['Payroll runs', 'Staff pay records'], async (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); await (i === 0 ? runs : staff)(box); });
  async function staff(box) {
    await crudPage({ sb, me, main: box, name: 'Staff pay records', sub: 'Salary details of every staff member. Only the admin can add or change these.', tableName: 'staff_pay', order: ['full_name'], noun: 'staff pay record', canEdit: me.role === 'admin', canAdd: me.role === 'admin', defaults: { active: true, base_salary: 0 },
      cols: [{ label: 'Name', k: 'full_name' }, { label: 'Job title', k: 'job_title' }, { label: 'Base salary', cls: 'num', render: (r) => money(r.base_salary) }, { label: 'Bank', render: (r) => (r.bank_name || '') + ' ' + (r.account_no || '') }, { label: 'Active', render: (r) => (r.active ? 'Yes' : 'No') }],
      fields: [{ k: 'full_name', label: 'Full name', required: true, max: 120 }, { k: 'job_title', label: 'Job title', max: 80 }, { k: 'base_salary', label: 'Monthly base salary', type: 'number', min: 0, step: '0.01', required: true }, { k: 'bank_name', label: 'Bank', max: 60 }, { k: 'account_no', label: 'Account number', max: 20 }, { k: 'phone', label: 'Phone', max: 30 }, { k: 'email', label: 'Email', type: 'email', max: 120 }, { k: 'active', label: 'Active', type: 'checkbox' }] });
  }
  async function runs(box) {
    const list = ok(await sb.from('payroll_runs').select('*').order('period', { ascending: false }));
    mount(box, html`${title('Payroll runs', 'Create a month, adjust each person\'s deductions, then the admin approves it. Approved payroll cannot be changed.', html`<button class="btn pri" id="nr">New payroll month</button>`)}
      ${table({ cols: [{ label: 'Month', k: 'period' }, { label: 'Status', render: (r) => badge(r.status, { draft: 'warn', approved: 'pri', paid: 'ok' }[r.status]) }, { label: 'Approved', render: (r) => fdate(r.approved_at) }, { label: '', render: (r) => html`<button class="btn sm" data-open="${r.id}">Open</button>` }], rows: list, empty: 'No payroll yet.' })}`);
    $('#nr', box).onclick = async () => {
      const fs = [{ k: 'period', label: 'Month (YYYY-MM)', required: true, max: 7, help: 'e.g. 2027-01' }];
      const r = await modal({ title: 'New payroll month', body: formHtml(fs, { period: new Date().toISOString().slice(0, 7) }), buttons: [{ label: 'Cancel', value: false }, { label: 'Create', cls: 'pri', value: true, validate: async (d) => {
        const v = readForm(d, fs); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(v.period)) throw new Error('Use the format 2027-01');
        const run1 = ok(await sb.from('payroll_runs').insert({ school_id: me.school_id, period: v.period, created_by: me.id }).select().single());
        const sp = ok(await sb.from('staff_pay').select('id,base_salary').eq('active', true));
        if (sp.length) ok(await sb.from('payroll_lines').insert(sp.map((s) => ({ run_id: run1.id, school_id: me.school_id, staff_pay_id: s.id, gross: s.base_salary, deductions: 0 })))); toast('Payroll created', 'ok'); } }] });
      if (r) runs(box);
    };
    on(box, 'click', '[data-open]', (e, b) => openRun(list.find((r) => r.id === b.dataset.open), box));
  }
  async function openRun(r, box) {
    const lines = ok(await sb.from('payroll_lines').select('*, staff_pay(full_name,job_title,bank_name,account_no)').eq('run_id', r.id)); lines.sort((a, b) => a.staff_pay.full_name.localeCompare(b.staff_pay.full_name));
    const tot = lines.reduce((a, l) => ({ g: a.g + N(l.gross), d: a.d + N(l.deductions), n: a.n + N(l.net) }), { g: 0, d: 0, n: 0 }); const draft = r.status === 'draft';
        const saveLines = async (d) => { for (const l of lines) { const g = N(d.querySelector(`[data-g="${l.id}"]`)?.value ?? l.gross), dd = N(d.querySelector(`[data-d="${l.id}"]`)?.value ?? l.deductions); if (dd > g) throw new Error('Deductions cannot be more than gross pay for ' + l.staff_pay.full_name); if (g !== N(l.gross) || dd !== N(l.deductions)) ok(await sb.from('payroll_lines').update({ gross: g, deductions: dd }).eq('id', l.id)); } };
    const acts = [{ label: 'Close', value: null }, { label: 'Print payslips', value: 'slips' }];
    if (draft) acts.push({ label: 'Save changes', value: 'save', validate: saveLines }); if (draft && me.role === 'admin') acts.push({ label: 'Approve payroll', value: 'approve', cls: 'pri', validate: saveLines }); if (r.status === 'approved' && me.role === 'admin') acts.push({ label: 'Mark as paid', value: 'paid', cls: 'pri' });
    const res = await modal({ title: 'Payroll ' + r.period, wide: true, body: html`<div class="tbl-wrap"><table><thead><tr><th>Staff</th><th class="num">Gross</th><th class="num">Deductions</th><th class="num">Net</th></tr></thead><tbody>${lines.map((l) => html`<tr><td>${l.staff_pay.full_name}<div class="mut sm">${l.staff_pay.job_title || ''}</div></td>
      <td class="num">${draft ? html`<input type="number" min="0" step="0.01" style="width:120px" data-g="${l.id}" value="${l.gross}">` : money(l.gross)}</td><td class="num">${draft ? html`<input type="number" min="0" step="0.01" style="width:120px" data-d="${l.id}" value="${l.deductions}">` : money(l.deductions)}</td><td class="num">${money(l.net)}</td></tr>`)}</tbody>
      <tfoot><tr><th>Total</th><th class="num">${money(tot.g)}</th><th class="num">${money(tot.d)}</th><th class="num">${money(tot.n)}</th></tr></tfoot></table></div>`, buttons: acts });
    try {
      if (res === 'save') { toast('Saved', 'ok'); }
      else if (res === 'approve') { if (await confirmBox('Approve this payroll? It cannot be changed afterwards.')) { ok(await sb.from('payroll_runs').update({ status: 'approved' }).eq('id', r.id)); toast('Approved', 'ok'); } }
      else if (res === 'paid') { ok(await sb.from('payroll_runs').update({ status: 'paid' }).eq('id', r.id)); toast('Marked as paid', 'ok'); }
      else if (res === 'slips') { const head = await schoolHead(sb, school); printHtml(html`${lines.map((l) => html`<div class="doc pb">${head}<h2 style="text-align:center">PAYSLIP — ${r.period}</h2><table><tr><th>Name</th><td>${l.staff_pay.full_name}</td><th>Job title</th><td>${l.staff_pay.job_title || ''}</td></tr><tr><th>Bank</th><td colspan="3">${l.staff_pay.bank_name || ''} ${l.staff_pay.account_no || ''}</td></tr>
        <tr><th>Gross pay</th><td colspan="3">${money(l.gross)}</td></tr><tr><th>Deductions</th><td colspan="3">${money(l.deductions)}${l.note ? ' (' + l.note + ')' : ''}</td></tr><tr><th>Net pay</th><td colspan="3"><b>${money(l.net)}</b></td></tr></table><div class="sig"><div>Prepared by</div><div>Employee</div></div></div>`)}`); }
    } catch (e) { toast(e.message, 'bad'); }
    await runs(box);
  }
});
