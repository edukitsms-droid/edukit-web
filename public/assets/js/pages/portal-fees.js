import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, badge, money, fdate, sname, cname, raw, modal } from '../ui.js';
import { schoolHead, receiptHtml, printHtml } from '../docs.js';
run(async () => {
  const { sb, me, main } = await boot({ page: 'portal-fees', title: 'Fees and receipts', roles: ['parent'] });
  const kids = ok(await sb.from('students').select('id,first_name,last_name,other_names,admission_no,class_id')); const cls = Object.fromEntries(ok(await sb.from('classes').select('id,name,arm')).map((c) => [c.id, cname(c)]));
  const want = new URLSearchParams(location.search).get('s') || (kids[0] || {}).id;
  mount(main, html`${title('Fees and receipts', 'Your child\'s bills and the payments the school has recorded. To pay, follow the school\'s bank details and keep your receipt.')}<div class="bar noprint"><div><label>Child</label><select id="ch">${kids.map((k) => html`<option value="${k.id}" ${raw(k.id === want ? 'selected' : '')}>${sname(k)}</option>`)}</select></div></div><div id="o"></div>`);
  const load = async () => {
    const id = $('#ch').value; if (!id) return; const b = ok(await sb.from('v_student_balances').select('*').eq('student_id', id).maybeSingle());
    const bills = ok(await sb.from('v_bill_status').select('*').eq('student_id', id).order('session', { ascending: false }).order('term', { ascending: false })); const pays = ok(await sb.from('payments').select('*').eq('student_id', id).order('paid_on', { ascending: false }));
    mount($('#o'), html`<div class="grid g4 mb"><div class="stat"><b>${money(b.opening)}</b><span>Previous debt</span></div><div class="stat"><b>${money(b.billed)}</b><span>Billed</span></div><div class="stat ok"><b>${money(b.paid)}</b><span>Paid</span></div><div class="stat ${b.balance > 0 ? 'bad' : 'ok'}"><b>${money(b.balance)}</b><span>Balance</span></div></div>
      <h2>Bills</h2>${table({ cols: [{ label: 'Bill', k: 'bill_no' }, { label: 'Term', render: (r) => r.session + ' T' + r.term }, { label: 'Fees', cls: 'num', render: (r) => money(r.gross) }, { label: 'Discount', cls: 'num', render: (r) => money(r.discount) }, { label: 'Paid', cls: 'num', render: (r) => money(r.paid) }, { label: 'Balance', cls: 'num', render: (r) => money(r.balance) }], rows: bills, empty: 'No bills yet.' })}
      <h2 class="mt">Payments</h2>${table({ cols: [{ label: 'Receipt', render: (r) => html`<a href="#" data-rc="${r.id}">${r.receipt_no}</a>` }, { label: 'Date', render: (r) => fdate(r.paid_on) }, { label: 'Method', k: 'method' }, { label: 'Amount', cls: 'num', render: (r) => money(r.amount) }, { label: 'Status', render: (r) => badge(r.status, r.status === 'void' ? 'bad' : 'ok') }], rows: pays, empty: 'No payments yet.' })}`);
    on($('#o'), 'click', '[data-rc]', async (e, a) => { e.preventDefault(); const p = pays.find((x) => x.id === a.dataset.rc), s = kids.find((k) => k.id === id);
      const doc = receiptHtml({ head: await schoolHead(sb, me.school), pay: p, stu: s, className: cls[s.class_id], balance: b.balance }); if ((await modal({ title: 'Receipt ' + p.receipt_no, wide: true, body: doc, buttons: [{ label: 'Close', value: null }, { label: 'Print', cls: 'pri', value: 'p' }] })) === 'p') printHtml(doc); });
  };
  $('#ch').onchange = load; await load();
});
