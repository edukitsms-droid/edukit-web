import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, money, N, sname, cname, debounce, confirmBox, askReason, fdate, csv, raw } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';
import { schoolHead, printHtml } from '../docs.js';

run(async () => {
  const { sb, me, main, term, school } = await boot({ page: 'bills', title: 'Bills', roles: ['admin', 'bursar'] });
  const refs = await loadRefs(sb, ['classes', 'terms']);
  const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)]));
  const st = { term: (term && term.id) || (refs.terms[0] && refs.terms[0].id), cls: '', q: '', only: '' };
  if (!st.term) { mount(main, html`<div class="alert warn">Open a term first (School settings → Terms).</div>`); return; }
  mount(main, html`${title('Bills', 'One bill per student per term. Fees come from Fee setup; discounts and previous debt are managed here.', html`<button class="btn" id="exp">Export CSV</button><button class="btn pri" id="bulk">Create bills for a class</button>`)}
    <div class="bar"><div><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}" ${raw(o.v === st.term ? 'selected' : '')}>${o.t}</option>`)}</select></div>
    <div><label>Class</label><select id="cl"><option value="">All classes</option>${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div>
    <div><label>Show</label><select id="of"><option value="">Everyone</option><option value="nobill">Without a bill</option><option value="owing">Owing</option></select></div>
    <div><label>Search</label><input type="search" id="q" placeholder="Name or adm. no."></div></div><div id="l"></div>`);
  let students = [], bills = [], data = [];
  const load = async () => {
    students = await all(sb.from('students').select('id,admission_no,first_name,last_name,other_names,class_id,student_type').eq('status', 'active').is('deleted_at', null).order('last_name'));
    bills = await all(sb.from('v_bill_status').select('*').eq('term_id', st.term));
    const op = ok(await sb.from('opening_balances').select('student_id,amount')); const om = Object.fromEntries(op.map((o) => [o.student_id, o.amount]));
    const bm = Object.fromEntries(bills.map((b) => [b.student_id, b]));
    data = students.map((s) => ({ s, b: bm[s.id], open: om[s.id] || 0 })); draw();
  };
  const draw = () => {
    const rows = data.filter((r) => (!st.cls || r.s.class_id === st.cls) && (!st.q || (sname(r.s) + r.s.admission_no).toLowerCase().includes(st.q)) && (st.only === '' || (st.only === 'nobill' ? !r.b : r.b && r.b.balance > 0)));
    const tot = rows.reduce((a, r) => ({ net: a.net + N(r.b && r.b.net), paid: a.paid + N(r.b && r.b.paid), bal: a.bal + N(r.b && r.b.balance) }), { net: 0, paid: 0, bal: 0 });
    mount($('#l'), html`${table({ cols: [{ label: 'Student', render: (r) => html`<a href="student.html?id=${r.s.id}">${sname(r.s)}</a><div class="mut sm">${r.s.admission_no} · ${cm[r.s.class_id] || ''}</div>` },
      { label: 'Bill', render: (r) => (r.b ? html`<a href="#" data-bill="${r.b.bill_id}">${r.b.bill_no}</a>` : badge('no bill', 'warn')) }, { label: 'Fees', cls: 'num', render: (r) => (r.b ? money(r.b.gross) : '') }, { label: 'Discount', cls: 'num', render: (r) => (r.b && r.b.discount > 0 ? money(r.b.discount) : '') },
      { label: 'Net', cls: 'num', render: (r) => (r.b ? money(r.b.net) : '') }, { label: 'Paid', cls: 'num', render: (r) => (r.b ? money(r.b.paid) : '') }, { label: 'Balance', cls: 'num', render: (r) => (r.b ? money(r.b.balance) : '') },
      { label: 'Previous debt', cls: 'num', render: (r) => (r.open > 0 ? money(r.open) : '') },
      { label: '', cls: 'nowrap', render: (r) => html`${r.b ? '' : html`<button class="btn sm pri" data-mk="${r.s.id}">Create bill</button> `}<button class="btn sm" data-od="${r.s.id}">Previous debt</button>` }], rows, empty: 'No students match.',
      foot: html`<tr><th colspan="4">Totals (${rows.length} students)</th><th class="num">${money(tot.net)}</th><th class="num">${money(tot.paid)}</th><th class="num">${money(tot.bal)}</th><th colspan="2"></th></tr>` })}`);
  };
  $('#tm').onchange = (e) => { st.term = e.target.value; load(); }; $('#cl').onchange = (e) => { st.cls = e.target.value; draw(); }; $('#of').onchange = (e) => { st.only = e.target.value; draw(); };
  $('#q').oninput = debounce((e) => { st.q = e.target.value.toLowerCase(); draw(); });
  $('#exp').onclick = () => csv('bills.csv', [['Adm no', 'Student', 'Class', 'Bill', 'Fees', 'Discount', 'Net', 'Paid', 'Balance'], ...data.map((r) => [r.s.admission_no, sname(r.s), cm[r.s.class_id] || '', r.b ? r.b.bill_no : '', r.b ? r.b.gross : '', r.b ? r.b.discount : '', r.b ? r.b.net : '', r.b ? r.b.paid : '', r.b ? r.b.balance : ''])]);

  $('#bulk').onclick = async () => {
    const r = await modal({ title: 'Create bills for a class', body: html`<div class="fg"><label>Class</label><select id="bc"><option value="">All classes</option>${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><p class="mut sm">Creates a bill from Fee setup for every active student of the class who does not yet have a bill this term. Discounts can be added afterwards.</p>`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Create bills', cls: 'pri', value: true, validate: async (d) => { const n = ok(await sb.rpc('bulk_create_bills', { p_term: st.term, p_class: $('#bc', d).value || null })); toast(n + ' bill(s) created', 'ok'); } }] });
    if (r) load();
  };
  const fees = ok(await sb.from('fee_items').select('id,name,compulsory').eq('active', true));
  on(main, 'click', '[data-mk]', async (e, b) => {
    const opt = fees.filter((f) => !f.compulsory);
    const r = await modal({ title: 'Create bill', body: html`${opt.length ? html`<div class="fg"><label>Optional items</label>${opt.map((f) => html`<label class="flex" style="font-weight:400"><input type="checkbox" data-x="${f.id}"> ${f.name}</label>`)}</div>` : ''}
      <div class="fg"><label>Discount (amount)</label><input type="number" id="ds" min="0" step="0.01" value="0"></div><div class="fg"><label>Discount reason</label><input id="dr" maxlength="150" placeholder="e.g. Staff child, scholarship"></div>`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Create', cls: 'pri', value: true, validate: async (d) => { const ds = N($('#ds', d).value); if (ds > 0 && !$('#dr', d).value.trim()) throw new Error('Give a reason for the discount');
        ok(await sb.rpc('create_bill', { p_student: b.dataset.mk, p_term: st.term, p_discount: ds, p_reason: $('#dr', d).value.trim() || null, p_extra_items: [...d.querySelectorAll('[data-x]:checked')].map((x) => x.dataset.x) })); toast('Bill created', 'ok'); } }] });
    if (r) load();
  });
  on(main, 'click', '[data-od]', async (e, b) => {
    const cur = ok(await sb.from('opening_balances').select('*').eq('student_id', b.dataset.od).maybeSingle());
    const fs = [{ k: 'amount', label: 'Amount owed from before', type: 'number', min: 0, required: true, step: '0.01' }, { k: 'note', label: 'Note', max: 150 }];
    const r = await modal({ title: 'Previous debt', body: html`${formHtml(fs, cur || { amount: 0 })}<p class="mut sm">Money this student owed before this system, or from terms without a bill. Payments are applied to it first.</p>`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.rpc('set_opening_balance', { p_student: b.dataset.od, p_amount: v.amount, p_note: v.note })); toast('Saved', 'ok'); } }] });
    if (r) load();
  });
  on(main, 'click', '[data-bill]', (e, b) => { e.preventDefault(); openBill(b.dataset.bill); });

  async function openBill(billId) {
    const bill = ok(await sb.from('bills').select('*').eq('id', billId).single());
    const items = ok(await sb.from('bill_items').select('*').eq('bill_id', billId).order('item_name'));
    const stu = ok(await sb.from('students').select('*').eq('id', bill.student_id).single());
    const vs = ok(await sb.from('v_bill_status').select('*').eq('bill_id', billId).maybeSingle());
    const tm = refs.terms.find((x) => x.id === bill.term_id) || {};
    const gross = items.reduce((a, i) => a + N(i.amount), 0);
    const body = html`<div id="bd"><table><thead><tr><th>Item</th><th class="num">Amount</th><th></th></tr></thead><tbody>${items.map((i) => html`<tr><td>${i.item_name}</td><td class="num">${money(i.amount)}</td><td>${bill.status === 'open' ? html`<button class="btn sm" data-ri="${i.id}">Remove</button>` : ''}</td></tr>`)}</tbody>
      <tfoot><tr><th>Total fees</th><th class="num">${money(gross)}</th><th></th></tr><tr><th>Discount${bill.discount_reason ? ' (' + bill.discount_reason + ')' : ''}</th><th class="num">- ${money(bill.discount)}</th><th></th></tr><tr><th>Net payable</th><th class="num">${money(Math.max(0, gross - N(bill.discount)))}</th><th></th></tr>
      ${vs ? html`<tr><th>Paid so far</th><th class="num">${money(vs.paid)}</th><th></th></tr><tr><th>Balance</th><th class="num">${money(vs.balance)}</th><th></th></tr>` : ''}</tfoot></table>${bill.status === 'void' ? html`<div class="alert bad mt">VOID: ${bill.void_reason}</div>` : ''}</div>`;
    const acts = [{ label: 'Close', value: null }, { label: 'Print', value: 'print' }];
    if (bill.status === 'open') acts.push({ label: 'Add item', value: 'add' }, { label: 'Set discount', value: 'disc', cls: 'pri' }, { label: 'Void bill', value: 'void', cls: 'bad' });
    let reopen = false;
    const r = await modal({ title: `${bill.bill_no} — ${sname(stu)} (${tm.session} T${tm.term})`, wide: true, body, buttons: acts,
      onOpen: (d) => on(d, 'click', '[data-ri]', async (e, b) => { if (!(await confirmBox('Remove this item from the bill?'))) return; await busy(b, async () => { ok(await sb.rpc('bill_remove_item', { p_item: b.dataset.ri })); reopen = true; d.querySelector('.acts button').click(); toast('Item removed', 'ok'); }); }) });
    if (reopen) { await load(); return openBill(billId); }
    if (r === 'print') { printHtml(html`<div class="doc">${await schoolHead(sb, school)}<h2 style="text-align:center">SCHOOL FEES INVOICE</h2><p><b>${sname(stu)}</b> · ${stu.admission_no} · ${cm[bill.class_id] || ''} · ${tm.session} Term ${tm.term} · Bill ${bill.bill_no}</p>${body}</div>`); }
    else if (r === 'add') { const fs = [{ k: 'n', label: 'Item name', required: true, max: 80 }, { k: 'a', label: 'Amount', type: 'number', min: 0, required: true, step: '0.01' }];
      if (await modal({ title: 'Add item', body: formHtml(fs), buttons: [{ label: 'Cancel', value: false }, { label: 'Add', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.rpc('bill_add_item', { p_bill: billId, p_name: v.n, p_amount: v.a })); } }] })) { await load(); openBill(billId); } }
    else if (r === 'disc') { const fs = [{ k: 'd', label: `Discount amount (maximum ${money(gross)})`, type: 'number', min: 0, required: true, step: '0.01' }, { k: 'r', label: 'Reason', max: 150 }];
      if (await modal({ title: 'Set discount', body: formHtml(fs, { d: bill.discount, r: bill.discount_reason }), buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => { const v = readForm(d, fs); ok(await sb.rpc('set_bill_discount', { p_bill: billId, p_discount: v.d, p_reason: v.r })); toast('Discount saved', 'ok'); } }] })) { await load(); openBill(billId); } }
    else if (r === 'void') { const why = await askReason('Void this bill', 'Why is this bill being voided?'); if (why) { try { ok(await sb.rpc('void_bill', { p_bill: billId, p_reason: why })); toast('Bill voided', 'ok'); } catch (e) { toast(e.message, 'bad'); } await load(); } }
    else await load();
  }
  await load();
  const q = new URLSearchParams(location.search).get('bill'); if (q) openBill(q);
});
