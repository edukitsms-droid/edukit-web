import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, raw, $, table, money, N, csv, tabs, cname, groupBy, printPage, fdate, sname } from '../ui.js';
import { loadRefs, termOptions } from '../pick.js';

run(async () => {
  const { sb, me, main, term } = await boot({ page: 'finance-reports', title: 'Finance reports', roles: ['admin', 'bursar'] });
  const refs = await loadRefs(sb, ['classes', 'terms']); const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)]));
  const y = new Date(); const first = new Date(y.getFullYear(), y.getMonth(), 1).toISOString().slice(0, 10), now = y.toISOString().slice(0, 10);
  mount(main, html`${title('Finance reports', 'Figures are calculated live from posted payments, approved expenses and open bills.', html`<button class="btn" id="pr">Print</button>`)}<div id="t"></div>`); $('#pr').onclick = printPage;
  const range = (box, cb, label = 'Show') => { mount(box, html`<div class="bar"><div><label>From</label><input type="date" id="a" value="${first}"></div><div><label>To</label><input type="date" id="b" value="${now}"></div><button class="btn pri" id="go">${label}</button></div><div id="o"></div>`); $('#go', box).onclick = () => cb($('#a', box).value, $('#b', box).value, $('#o', box)); cb(first, now, $('#o', box)); };

  const t = $('#t');
  tabs(t, ['Collections', 'Income & expenses', 'Fees by class', 'Expenses by category'], async (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); await [coll, inex, byClass, byCat][i](box); });
  async function coll(box) { range(box, async (a, b, out) => {
    const p = await all(sb.from('payments').select('paid_on,method,amount').eq('status', 'posted').gte('paid_on', a).lte('paid_on', b));
    const bd = groupBy(p, (x) => x.paid_on), bm = groupBy(p, (x) => x.method); const total = p.reduce((s, x) => s + N(x.amount), 0);
    mount(out, html`<div class="grid g3 mb"><div class="stat ok"><b>${money(total)}</b><span>Total collected</span></div><div class="stat"><b>${p.length}</b><span>Payments</span></div>${Object.entries(bm).slice(0, 1).map(() => '')}</div>
      <div class="grid g2"><div><h3>By day</h3>${table({ cols: [{ label: 'Date', render: (r) => fdate(r[0]) }, { label: 'Payments', cls: 'num', render: (r) => r[1].length }, { label: 'Amount', cls: 'num', render: (r) => money(r[1].reduce((s, x) => s + N(x.amount), 0)) }], rows: Object.entries(bd).sort().reverse() })}</div>
      <div><h3>By method</h3>${table({ cols: [{ label: 'Method', render: (r) => r[0] }, { label: 'Payments', cls: 'num', render: (r) => r[1].length }, { label: 'Amount', cls: 'num', render: (r) => money(r[1].reduce((s, x) => s + N(x.amount), 0)) }], rows: Object.entries(bm) })}</div></div>`); }); }

  async function inex(box) { range(box, async (a, b, out) => {
    const p = await all(sb.from('payments').select('paid_on,amount').eq('status', 'posted').gte('paid_on', a).lte('paid_on', b));
    const e = await all(sb.from('expenses').select('expense_date,amount').eq('status', 'approved').gte('expense_date', a).lte('expense_date', b));
    const m = {}; p.forEach((x) => { const k = x.paid_on.slice(0, 7); (m[k] = m[k] || { i: 0, e: 0 }).i += N(x.amount); }); e.forEach((x) => { const k = x.expense_date.slice(0, 7); (m[k] = m[k] || { i: 0, e: 0 }).e += N(x.amount); });
    const ti = p.reduce((s, x) => s + N(x.amount), 0), te = e.reduce((s, x) => s + N(x.amount), 0);
    mount(out, html`<div class="grid g3 mb"><div class="stat ok"><b>${money(ti)}</b><span>Fees received</span></div><div class="stat bad"><b>${money(te)}</b><span>Expenses (approved)</span></div><div class="stat ${ti - te >= 0 ? 'ok' : 'bad'}"><b>${money(ti - te)}</b><span>Surplus / (deficit)</span></div></div>
      ${table({ cols: [{ label: 'Month', render: (r) => r[0] }, { label: 'Received', cls: 'num', render: (r) => money(r[1].i) }, { label: 'Expenses', cls: 'num', render: (r) => money(r[1].e) }, { label: 'Net', cls: 'num', render: (r) => money(r[1].i - r[1].e) }], rows: Object.entries(m).sort() })}<p class="mut sm">Cash basis: counts money actually received and expenses approved in the period.</p>`); }); }

  async function byClass(box) {
    mount(box, html`<div class="bar"><div><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}" ${raw(o.v === (term && term.id) ? "selected" : "")}>${o.t}</option>`)}</select></div></div><div id="o"></div>`);
    const go = async () => {
      const tid = $('#tm', box).value; const bills = await all(sb.from('v_bill_status').select('student_id,gross,discount,net,paid,balance').eq('term_id', tid));
      const st = await all(sb.from('students').select('id,class_id')); const sc = Object.fromEntries(st.map((s) => [s.id, s.class_id]));
      const g = groupBy(bills, (b) => cm[sc[b.student_id]] || 'Unknown'); const rows = Object.entries(g).sort().map(([c, l]) => ({ c, n: l.length, gross: sum(l, 'gross'), disc: sum(l, 'discount'), net: sum(l, 'net'), paid: sum(l, 'paid'), bal: sum(l, 'balance') }));
      const T = { gross: sum(rows, 'gross'), disc: sum(rows, 'disc'), net: sum(rows, 'net'), paid: sum(rows, 'paid'), bal: sum(rows, 'bal') };
      mount($('#o', box), html`${table({ cols: [{ label: 'Class', k: 'c' }, { label: 'Bills', cls: 'num', k: 'n' }, { label: 'Fees', cls: 'num', render: (r) => money(r.gross) }, { label: 'Discounts', cls: 'num', render: (r) => money(r.disc) }, { label: 'Net', cls: 'num', render: (r) => money(r.net) }, { label: 'Paid', cls: 'num', render: (r) => money(r.paid) }, { label: 'Balance', cls: 'num', render: (r) => money(r.bal) }, { label: 'Collected', cls: 'num', render: (r) => (r.net ? Math.round((r.paid / r.net) * 100) + '%' : '') }], rows,
        foot: html`<tr><th colspan="2">Total</th><th class="num">${money(T.gross)}</th><th class="num">${money(T.disc)}</th><th class="num">${money(T.net)}</th><th class="num">${money(T.paid)}</th><th class="num">${money(T.bal)}</th><th></th></tr>` })}<p class="mut sm">Payments are applied to the oldest charges first, so "Paid" for a term can include money received later.</p>`);
    };
    $('#tm', box).onchange = go; await go();
  }
  async function byCat(box) { range(box, async (a, b, out) => {
    const e = await all(sb.from('expenses').select('category,amount').eq('status', 'approved').gte('expense_date', a).lte('expense_date', b)); const g = groupBy(e, (x) => x.category);
    const rows = Object.entries(g).map(([c, l]) => ({ c, n: l.length, amt: sum(l, 'amount') })).sort((x, y2) => y2.amt - x.amt);
    mount(out, html`${table({ cols: [{ label: 'Category', k: 'c' }, { label: 'Entries', cls: 'num', k: 'n' }, { label: 'Amount', cls: 'num', render: (r) => money(r.amt) }], rows, foot: html`<tr><th colspan="2">Total</th><th class="num">${money(sum(rows, 'amt'))}</th></tr>` })}`); }); }
  function sum(l, k) { return l.reduce((s, x) => s + N(x[k]), 0); }
});
