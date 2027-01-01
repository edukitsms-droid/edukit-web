import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, money, N, sname, cname, debounce, askReason, fdate, csv, today, tabs, raw } from '../ui.js';
import { loadRefs } from '../pick.js';
import { schoolHead, printHtml, receiptHtml } from '../docs.js';

run(async () => {
  const { sb, me, main, school } = await boot({ page: 'payments', title: 'Payments', roles: ['admin', 'bursar'] });
  const refs = await loadRefs(sb, ['classes', 'families']);
  const students = await all(sb.from('students').select('id,admission_no,first_name,last_name,other_names,class_id,family_id').eq('status', 'active').is('deleted_at', null).order('last_name'));
  const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)]));
  const qs = new URLSearchParams(location.search);
  const METHODS = [['cash', 'Cash'], ['transfer', 'Bank transfer'], ['pos', 'POS'], ['cheque', 'Cheque'], ['online', 'Online']].map(([v, t]) => ({ v, t }));
  mount(main, html`${title('Payments', 'Record fees received, print receipts and void mistakes (with a reason). Payments are never deleted.')}<div id="t"></div>`);
  const t = $('#t');
  tabs(t, ['Take payment', 'Family payment', 'Payment history'], async (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); await [single, family, history][i](box); }, qs.get('family') ? 1 : qs.get('receipt') ? 2 : 0);

  async function showReceipt(pay) {
    const stu = students.find((s) => s.id === pay.student_id) || ok(await sb.from('students').select('*').eq('id', pay.student_id).single());
    const bal = ok(await sb.from('v_student_balances').select('balance').eq('student_id', pay.student_id).maybeSingle());
    const by = pay.received_by ? (ok(await sb.from('profiles').select('full_name').eq('id', pay.received_by).maybeSingle()) || {}).full_name : '';
    const doc = receiptHtml({ head: await schoolHead(sb, school), pay, stu, className: cm[stu.class_id], balance: bal ? bal.balance : 0, by });
    const r = await modal({ title: 'Receipt ' + pay.receipt_no, wide: true, body: doc, buttons: [{ label: 'Close', value: null }, { label: 'Print receipt', cls: 'pri', value: 'p' }] });
    if (r === 'p') printHtml(doc);
  }

  async function single(box) {
    let sel = null;
    mount(box, html`<div class="card"><label>Find the student</label><input type="search" id="sq" placeholder="Type a name or admission number" autocomplete="off"><div id="res" class="mt"></div></div><div id="panel"></div>`);
    const pick = async (id) => {
      sel = students.find((s) => s.id === id); if (!sel) return;
      const bal = ok(await sb.from('v_student_balances').select('*').eq('student_id', id).single());
      const bills = ok(await sb.from('v_bill_status').select('*').eq('student_id', id).order('session').order('term'));
      const fs = [{ k: 'amount', label: 'Amount received', type: 'number', min: 0.01, step: '0.01', required: true }, { k: 'method', label: 'Method', type: 'select', required: true, options: METHODS }, { k: 'reference', label: 'Transfer / POS reference', max: 60, help: 'Required for non-cash payments' },
        { k: 'paid_on', label: 'Date received', type: 'date', required: true }, { k: 'bill_id', label: 'For bill (optional)', type: 'select', options: bills.map((b) => ({ v: b.bill_id, t: b.bill_no + ' · ' + b.session + ' T' + b.term + ' · owes ' + money(b.balance) })) }];
      mount($('#panel'), html`<div class="card"><div class="flex sp"><div><h2>${sname(sel)}</h2><div class="mut">${sel.admission_no} · ${cm[sel.class_id] || ''}</div></div>
        <div class="grid g3" style="min-width:420px"><div class="stat"><b>${money(bal.billed + bal.opening)}</b><span>Total charged</span></div><div class="stat ok"><b>${money(bal.paid)}</b><span>Paid</span></div><div class="stat ${bal.balance > 0 ? 'bad' : 'ok'}"><b>${money(bal.balance)}</b><span>Balance</span></div></div></div></div>
        ${bal.balance > 0 ? html`<div class="card"><h3>Record a payment</h3>${formHtml(fs, { amount: bal.balance, method: 'cash', paid_on: today() })}<button class="btn pri" id="rec">Record payment</button></div>` : html`<div class="alert ok">This student owes nothing.</div>`}`);
      const rec = $('#rec'); if (rec) rec.onclick = () => busy(rec, async () => {
        const v = readForm($('#panel'), fs);
        if (v.amount > bal.balance) throw new Error('The amount is more than the balance owed (' + money(bal.balance) + ')');
        const rn = ok(await sb.rpc('record_payment', { p_student: id, p_amount: v.amount, p_method: v.method, p_reference: v.reference, p_paid_on: v.paid_on, p_bill: v.bill_id }));
        toast('Payment recorded: ' + rn, 'ok'); const pay = ok(await sb.from('payments').select('*').eq('receipt_no', rn).single()); await pick(id); await showReceipt(pay); });
    };
    $('#sq').oninput = debounce((e) => { const q = e.target.value.toLowerCase().trim(); if (!q) { $('#res').innerHTML = ''; return; }
      const r = students.filter((s) => (sname(s) + ' ' + s.admission_no).toLowerCase().includes(q)).slice(0, 12);
      mount($('#res'), html`${r.map((s) => html`<button class="btn sm" data-pick="${s.id}" style="margin:0 6px 6px 0">${sname(s)} · ${s.admission_no}</button>`)}${r.length ? '' : html`<span class="mut">No match</span>`}`); });
    on(box, 'click', '[data-pick]', (e, b) => { $('#res').innerHTML = ''; pick(b.dataset.pick); });
    const pre = qs.get('student'); if (pre) pick(pre);
  }

  async function family(box) {
    mount(box, html`<div class="card"><label>Family</label><select id="fm"><option value="">Choose a family</option>${refs.families.map((f) => html`<option value="${f.id}" ${raw(qs.get('family') === f.id ? 'selected' : '')}>${f.family_name} (${f.code})</option>`)}</select></div><div id="panel"></div>`);
    const load = async (fid) => {
      if (!fid) { $('#panel').innerHTML = ''; return; }
      const kids = ok(await sb.from('v_student_balances').select('*').eq('family_id', fid).order('first_name')); const owe = kids.reduce((a, k) => a + Math.max(0, N(k.balance)), 0);
      const fs = [{ k: 'amount', label: 'Amount received', type: 'number', min: 0.01, step: '0.01', required: true }, { k: 'method', label: 'Method', type: 'select', required: true, options: METHODS }, { k: 'reference', label: 'Transfer / POS reference', max: 60 }, { k: 'paid_on', label: 'Date received', type: 'date', required: true }];
      mount($('#panel'), html`<div class="card">${table({ cols: [{ label: 'Child', render: (k) => sname(k) }, { label: 'Class', render: (k) => cm[k.class_id] || '' }, { label: 'Balance', cls: 'num', render: (k) => money(k.balance) }], rows: kids, empty: 'No children in this family.' })}
        <p class="mt"><b>Total owed by the family: ${money(owe)}</b></p>${owe > 0 ? html`<p class="mut sm">The money is shared across the children, oldest debt first, and each child gets their own receipt.</p>${formHtml(fs, { amount: owe, method: 'cash', paid_on: today() })}<button class="btn pri" id="rec">Record family payment</button>` : html`<div class="alert ok">Nothing owed.</div>`}</div>`);
      const rec = $('#rec'); if (rec) rec.onclick = () => busy(rec, async () => {
        const v = readForm($('#panel'), fs); const res = ok(await sb.rpc('record_family_payment', { p_family: fid, p_amount: v.amount, p_method: v.method, p_reference: v.reference, p_paid_on: v.paid_on }));
        toast(res.lines.length + ' receipt(s) created', 'ok'); await load(fid);
        const pays = ok(await sb.from('payments').select('*').eq('group_ref', res.group_ref)); const docs = [];
        for (const p of pays) { const stu = students.find((s) => s.id === p.student_id); const b = ok(await sb.from('v_student_balances').select('balance').eq('student_id', p.student_id).maybeSingle());
          docs.push(html`<div class="pb">${receiptHtml({ head: await schoolHead(sb, school), pay: p, stu, className: cm[stu.class_id], balance: b ? b.balance : 0, by: me.full_name })}</div>`); }
        const r = await modal({ title: 'Receipts', wide: true, body: html`${res.lines.map((l) => html`<p>${l.name}: <b>${money(l.amount)}</b> — ${l.receipt_no}</p>`)}`, buttons: [{ label: 'Close', value: null }, { label: 'Print all receipts', cls: 'pri', value: 'p' }] });
        if (r === 'p') printHtml(html`${docs}`); });
    };
    $('#fm').onchange = (e) => load(e.target.value); if (qs.get('family')) load(qs.get('family'));
  }

  async function history(box) {
    const st = { from: '', to: '', method: '', status: '', q: '' };
    mount(box, html`<div class="bar"><div><label>From</label><input type="date" id="f1"></div><div><label>To</label><input type="date" id="f2"></div><div><label>Method</label><select id="f3"><option value="">All</option>${METHODS.map((m) => html`<option value="${m.v}">${m.t}</option>`)}</select></div>
      <div><label>Status</label><select id="f4"><option value="">All</option><option value="posted">Posted</option><option value="void">Void</option></select></div><div><label>Receipt / name</label><input type="search" id="f5"></div><button class="btn" id="exp">Export CSV</button></div><div id="l"></div>`);
    let rows = [];
    const load = async () => {
      let q = sb.from('payments').select('*, students(first_name,last_name,other_names,admission_no)').order('created_at', { ascending: false }).limit(500);
      if (st.from) q = q.gte('paid_on', st.from); if (st.to) q = q.lte('paid_on', st.to); if (st.method) q = q.eq('method', st.method); if (st.status) q = q.eq('status', st.status);
      rows = ok(await q); draw();
    };
    const draw = () => {
      const v = rows.filter((r) => !st.q || (r.receipt_no + ' ' + (r.students ? sname(r.students) : '')).toLowerCase().includes(st.q));
      const tot = v.filter((r) => r.status === 'posted').reduce((a, r) => a + N(r.amount), 0);
      mount($('#l'), html`${table({ cols: [{ label: 'Receipt', render: (r) => html`<a href="#" data-rc="${r.id}">${r.receipt_no}</a>` }, { label: 'Date', render: (r) => fdate(r.paid_on) }, { label: 'Student', render: (r) => (r.students ? sname(r.students) : '') }, { label: 'Method', render: (r) => r.method + (r.reference ? ' · ' + r.reference : '') },
        { label: 'Amount', cls: 'num', render: (r) => money(r.amount) }, { label: 'Status', render: (r) => html`${badge(r.status, r.status === 'void' ? 'bad' : 'ok')}${r.void_reason ? html`<div class="mut sm">${r.void_reason}</div>` : ''}` },
        { label: '', render: (r) => (r.status === 'posted' ? html`<button class="btn sm" data-vp="${r.id}">Void</button>` : '') }], rows: v, empty: 'No payments found.', foot: html`<tr><th colspan="4">Total posted (${v.length} shown)</th><th class="num">${money(tot)}</th><th colspan="2"></th></tr>` })}${rows.length === 500 ? html`<p class="mut sm">Showing the latest 500. Narrow the dates to see older ones.</p>` : ''}`);
    };
    [['f1', 'from'], ['f2', 'to'], ['f3', 'method'], ['f4', 'status']].forEach(([id, k]) => { $('#' + id).onchange = (e) => { st[k] = e.target.value; load(); }; });
    $('#f5').oninput = debounce((e) => { st.q = e.target.value.toLowerCase(); draw(); });
    $('#exp').onclick = () => csv('payments.csv', [['Receipt', 'Date', 'Adm no', 'Student', 'Method', 'Reference', 'Amount', 'Status'], ...rows.map((r) => [r.receipt_no, r.paid_on, r.students ? r.students.admission_no : '', r.students ? sname(r.students) : '', r.method, r.reference, r.amount, r.status])]);
    on(box, 'click', '[data-rc]', (e, b) => { e.preventDefault(); showReceipt(rows.find((r) => r.id === b.dataset.rc)); });
    on(box, 'click', '[data-vp]', async (e, b) => { const why = await askReason('Void this payment', 'Why is this payment being voided?'); if (!why) return; await busy(b, async () => { ok(await sb.rpc('void_payment', { p_payment: b.dataset.vp, p_reason: why })); toast('Payment voided', 'ok'); await load(); }); });
    await load();
    const rid = qs.get('receipt'); if (rid) { const p = ok(await sb.from('payments').select('*').eq('id', rid).maybeSingle()); if (p) showReceipt(p); }
  }
});
