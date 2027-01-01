import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, modal, ftime, csv, debounce, tabs, badge, raw } from '../ui.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'audit', title: 'Audit log', roles: ['admin'] });
  const people = Object.fromEntries(ok(await sb.from('profiles').select('id,full_name')).map((p) => [p.id, p.full_name]));
  mount(main, html`${title('Audit log', 'Every change to school data is recorded with who did it and the before/after values. Nobody — not even the admin — can edit or delete these records.')}<div id="t"></div>`);
  const t = $('#t'); tabs(t, ['Changes', 'Security events'], (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); (i === 0 ? changes : events)(box); });
  async function changes(box) {
    const TB = ['students', 'families', 'classes', 'subjects', 'scores', 'bills', 'bill_items', 'payments', 'write_offs', 'expenses', 'profiles', 'schools', 'fee_items', 'fee_amounts', 'opening_balances', 'payroll_runs', 'stock_movements', 'term_reports', 'academic_terms', 'cbt_exams'];
    mount(box, html`<div class="bar"><div><label>Table</label><select id="tb"><option value="">All</option>${TB.map((x) => html`<option>${x}</option>`)}</select></div><div><label>Action</label><select id="op"><option value="">All</option><option>INSERT</option><option>UPDATE</option><option>DELETE</option></select></div><div><label>From</label><input type="date" id="fr"></div><div><label>Who</label><select id="wh"><option value="">Anyone</option>${Object.entries(people).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></div><button class="btn" id="exp">Export CSV</button></div><div id="o"></div>`);
    let rows = [];
    const load = async () => { let q = sb.from('audit_log').select('*').order('id', { ascending: false }).limit(300); const v = (id) => $('#' + id, box).value;
      if (v('tb')) q = q.eq('table_name', v('tb')); if (v('op')) q = q.eq('op', v('op')); if (v('fr')) q = q.gte('at', v('fr')); if (v('wh')) q = q.eq('actor', v('wh')); rows = ok(await q);
      mount($('#o', box), html`${table({ cols: [{ label: 'When', render: (r) => ftime(r.at) }, { label: 'Who', render: (r) => (r.actor ? people[r.actor] || 'Unknown' : 'System / import') }, { label: 'Action', render: (r) => badge(r.op, { INSERT: 'ok', DELETE: 'bad' }[r.op] || 'pri') }, { label: 'Table', k: 'table_name' }, { label: 'Changed', render: (r) => html`<code class="sm">${JSON.stringify(r.op === 'UPDATE' ? r.new_data : r.new_data || r.old_data).slice(0, 140)}</code>` }, { label: '', render: (r) => html`<button class="btn sm" data-d="${r.id}">Details</button>` }], rows, empty: 'No records.' })}${rows.length === 300 ? html`<p class="mut sm">Showing the latest 300. Filter to narrow down.</p>` : ''}`); };
    ['tb', 'op', 'fr', 'wh'].forEach((i) => { $('#' + i, box).onchange = load; });
    on(box, 'click', '[data-d]', (e, b) => { const r = rows.find((x) => String(x.id) === b.dataset.d); modal({ title: r.op + ' ' + r.table_name, wide: true, body: html`<p class="mut">${ftime(r.at)} · ${r.actor ? people[r.actor] : 'System'} · row ${r.row_id}</p><div class="grid g2"><div><h3>Before</h3><pre class="sm" style="white-space:pre-wrap">${JSON.stringify(r.old_data, null, 2) || '—'}</pre></div><div><h3>After</h3><pre class="sm" style="white-space:pre-wrap">${JSON.stringify(r.new_data, null, 2) || '—'}</pre></div></div>` }); });
    $('#exp', box).onclick = () => csv('audit.csv', [['When', 'Who', 'Action', 'Table', 'Row', 'Before', 'After'], ...rows.map((r) => [r.at, people[r.actor] || '', r.op, r.table_name, r.row_id, JSON.stringify(r.old_data || ''), JSON.stringify(r.new_data || '')])]);
    await load();
  }
  async function events(box) {
    const ev = ok(await sb.from('security_events').select('*').order('id', { ascending: false }).limit(200));
    const L = { login_lockout: 'Login locked after repeated wrong passwords', rate_limited: 'A user was slowed down (too many requests)', mfa_enabled: '2-step login turned on', mfa_disabled: '2-step login turned off', password_changed: 'Password changed', user_invited: 'Person invited', page_denied: 'Access denied' };
    mount(box, html`${ev.some((e) => e.kind === 'login_lockout') ? html`<div class="alert warn">There were login lockouts. Repeated lockouts for one email can mean someone is guessing a password.</div>` : ''}${table({ cols: [{ label: 'When', render: (r) => ftime(r.at) }, { label: 'Event', render: (r) => L[r.kind] || r.kind }, { label: 'Who', render: (r) => (r.actor ? people[r.actor] || '' : '') }, { label: 'Details', render: (r) => html`<code class="sm">${JSON.stringify(r.detail)}</code>` }], rows: ev, empty: 'No security events.' })}`);
  }
});
