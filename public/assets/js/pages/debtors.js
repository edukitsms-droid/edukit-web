import { boot, run, title } from '../layout.js';
import { ok, all, callFn } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, money, N, sname, cname, debounce, csv, confirmBox, fdate, printPage } from '../ui.js';
import { loadRefs, classOptions } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'debtors', title: 'Debtors', roles: ['admin', 'bursar'] });
  const refs = await loadRefs(sb, ['classes']); const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)]));
  const bal = await all(sb.from('v_student_balances').select('*').gt('balance', 0).eq('status', 'active'));
  const bills = await all(sb.from('v_bill_status').select('student_id,session,term,balance').gt('balance', 0));
  const since = {}; bills.forEach((b) => { const k = b.session + ' T' + b.term; if (!since[b.student_id] || k < since[b.student_id]) since[b.student_id] = k; });
  const st = { cls: '', min: 0, q: '' };
  mount(main, html`${title('Debtors', 'Students who still owe fees, largest debt first.', html`<button class="btn" id="exp">Export CSV</button><button class="btn" id="pr">Print</button><button class="btn pri" id="rem">Email reminders</button>`)}
    <div class="bar"><div><label>Class</label><select id="cl"><option value="">All</option>${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><div><label>Owing at least</label><input type="number" id="mn" min="0" value="0"></div><div><label>Search</label><input type="search" id="q"></div></div><div id="l"></div>`);
  const view = () => bal.filter((r) => (!st.cls || r.class_id === st.cls) && N(r.balance) >= st.min && (!st.q || (sname(r) + r.admission_no).toLowerCase().includes(st.q))).sort((a, b) => N(b.balance) - N(a.balance));
  const draw = () => { const v = view(); const tot = v.reduce((a, r) => a + N(r.balance), 0);
    mount($('#l'), html`${table({ cols: [{ label: '#', render: (r, i) => i + 1 }, { label: 'Student', render: (r) => html`<a href="student.html?id=${r.student_id}">${sname(r)}</a><div class="mut sm">${r.admission_no}</div>` }, { label: 'Class', render: (r) => cm[r.class_id] || '' }, { label: 'Oldest unpaid', render: (r) => since[r.student_id] || (N(r.opening) > 0 ? 'Previous debt' : '') },
      { label: 'Balance', cls: 'num', render: (r) => money(r.balance) }, { label: '', cls: 'noprint', render: (r) => html`<a class="btn sm" href="payments.html?student=${r.student_id}">Pay</a> ${me.role === 'admin' ? html`<button class="btn sm" data-wo="${r.student_id}">Write off</button>` : ''}` }], rows: v, empty: 'Nobody owes fees. 🎉',
      foot: html`<tr><th colspan="4">Total (${v.length} students)</th><th class="num">${money(tot)}</th><th></th></tr>` })}`); };
  $('#cl').onchange = (e) => { st.cls = e.target.value; draw(); }; $('#mn').oninput = (e) => { st.min = N(e.target.value); draw(); }; $('#q').oninput = debounce((e) => { st.q = e.target.value.toLowerCase(); draw(); });
  $('#exp').onclick = () => csv('debtors.csv', [['Adm no', 'Student', 'Class', 'Balance'], ...view().map((r) => [r.admission_no, sname(r), cm[r.class_id] || '', r.balance])]); $('#pr').onclick = printPage;
  $('#rem').onclick = async () => {
    const v = view(); if (!v.length) return toast('No debtors in this selection', 'bad');
    const r = await modal({ title: 'Email fee reminders', body: html`<p>Send a reminder to the parents of <b>${v.length}</b> student(s) who owe fees (using the family and parent emails on file). Each parent gets one email listing their children's balances.</p><div class="fg"><label>Extra message (optional)</label><textarea id="msg" maxlength="500" placeholder="e.g. Please pay before the end of the month."></textarea></div>`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Send emails', cls: 'pri', value: true, validate: async (d) => { const res = await callFn(sb, 'send-email', { template: 'fee_reminder', student_ids: v.slice(0, 300).map((x) => x.student_id), message: $('#msg', d).value });
        toast(res.note || `Sent ${res.sent}, failed ${res.failed}${res.error ? ' (' + res.error + ')' : ''}`, res.failed ? 'bad' : 'ok'); } }] });
  };
  on(main, 'click', '[data-wo]', async (e, b) => {
    const row = bal.find((x) => x.student_id === b.dataset.wo); const fs = [{ k: 'amount', label: `Amount to write off (owes ${money(row.balance)})`, type: 'number', min: 0.01, step: '0.01', required: true }, { k: 'reason', label: 'Reason (kept in the audit log)', required: true, max: 200 }];
    const r = await modal({ title: 'Write off debt — ' + sname(row), body: html`${formHtml(fs, { amount: row.balance })}<div class="alert warn">The student is no longer asked to pay this amount. It stays in the records and cannot be undone.</div>`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Write off', cls: 'bad', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.rpc('write_off_debt', { p_student: row.student_id, p_amount: v.amount, p_reason: v.reason })); toast('Written off', 'ok'); } }] });
    if (r) location.reload();
  });
  draw();
});
