import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, table, badge, fdate, sname, raw } from '../ui.js';
run(async () => {
  const { sb, me, main } = await boot({ page: 'portal-attendance', title: 'Attendance', roles: ['parent', 'student'] });
  const kids = ok(await sb.from('students').select('id,first_name,last_name,other_names')); const want = new URLSearchParams(location.search).get('s');
  mount(main, html`${title('Attendance')}<div class="bar"><div><label>Child</label><select id="ch">${kids.map((k) => html`<option value="${k.id}" ${raw(k.id === want ? 'selected' : '')}>${sname(k)}</option>`)}</select></div></div><div id="o"></div>`);
  const load = async () => { const id = $('#ch').value; if (!id) return; const a = ok(await sb.from('attendance').select('att_date,status').eq('student_id', id).order('att_date', { ascending: false }).limit(90)); const c = (s) => a.filter((x) => x.status === s).length;
    mount($('#o'), html`<div class="grid g4 mb"><div class="stat ok"><b>${c('present')}</b><span>Present</span></div><div class="stat warn"><b>${c('late')}</b><span>Late</span></div><div class="stat bad"><b>${c('absent')}</b><span>Absent</span></div><div class="stat"><b>${c('excused')}</b><span>Excused</span></div></div><p class="mut sm">Last ${a.length} marked days.</p>
      ${table({ cols: [{ label: 'Date', render: (r) => fdate(r.att_date) }, { label: 'Status', render: (r) => badge(r.status, { present: 'ok', absent: 'bad', late: 'warn' }[r.status] || '') }], rows: a, empty: 'No attendance marked yet.' })}`); };
  $('#ch').onchange = load; await load();
});
