import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, busy, toast, csv } from '../ui.js';

const SETS = [['students', 'Students'], ['families', 'Families'], ['classes', 'Classes'], ['subjects', 'Subjects'], ['profiles', 'Staff & users (no passwords exist here)'], ['scores', 'Scores'], ['bills', 'Bills'], ['bill_items', 'Bill items'], ['payments', 'Payments'], ['opening_balances', 'Previous debts'], ['expenses', 'Expenses'], ['attendance', 'Attendance'], ['academic_terms', 'Terms']];
run(async () => {
  const { sb, me, main } = await boot({ page: 'export', title: 'Export data', roles: ['admin'] });
  mount(main, html`${title('Export your data', 'Download your school data any time as files you own. Keep a copy somewhere safe (for example each term). Supabase also keeps its own daily backups on paid plans.')}
    <div class="card"><div class="flex mb"><button class="btn pri" id="full">Download everything (one JSON backup file)</button></div><h3>Single tables as spreadsheet (CSV)</h3><div class="flex">${SETS.map(([k, l]) => html`<button class="btn sm" data-t="${k}">${l}</button>`)}</div></div>`);
  on(main, 'click', '[data-t]', (e, b) => busy(b, async () => { const rows = await all(sb.from(b.dataset.t).select('*')); if (!rows.length) throw new Error('Nothing to export'); const cols = Object.keys(rows[0]); csv(b.dataset.t + '.csv', [cols, ...rows.map((r) => cols.map((c) => (r[c] !== null && typeof r[c] === 'object' ? JSON.stringify(r[c]) : r[c])))]); }));
  $('#full').onclick = (e) => busy(e.target, async () => {
    const out = { exported_at: new Date().toISOString(), school: me.school.name, tables: {} };
    for (const [k] of SETS) out.tables[k] = await all(sb.from(k).select('*'));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out)], { type: 'application/json' })); a.download = 'school-backup-' + new Date().toISOString().slice(0, 10) + '.json'; a.click(); toast('Backup downloaded', 'ok'); });
});
