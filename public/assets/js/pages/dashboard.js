import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, money, table, fdate, badge } from '../ui.js';

run(async () => {
  const { sb, me, main, term } = await boot({ page: 'dashboard', title: 'Dashboard', roles: ['admin', 'bursar', 'teacher'] });
  const s = ok(await sb.rpc('dashboard_stats'));
  const ann = ok(await sb.from('announcements').select('title,body,created_at').order('created_at', { ascending: false }).limit(4));
  const ev = ok(await sb.from('events').select('title,starts_on').gte('starts_on', new Date().toISOString().slice(0, 10)).order('starts_on').limit(5));
  const tile = (v, l, c = '') => html`<div class="stat ${c}"><b>${v}</b><span>${l}</span></div>`;
  const fin = s.billed !== undefined;
  mount(main, html`${title('Welcome, ' + me.full_name.split(' ')[0], term ? term.session + ' · Term ' + term.term : '')}
    ${!term && me.role === 'admin' ? html`<div class="alert warn">No term is open yet. Go to <a href="settings.html">School settings → Terms</a> and open the first term.</div>` : ''}
    ${me.role === 'admin' && !me.school.require_mfa ? html`<div class="alert info">Tip: protect admin and bursar logins with 2-step login. <a href="settings.html">Turn it on in School settings</a>, then everyone sets it up under <a href="security.html">Security</a>.</div>` : ''}
    <div class="grid g4 mb">${tile(s.students, 'Active students')}${tile(s.classes, 'Classes')}${tile(s.staff, 'Staff')}
      ${s.scores_waiting !== undefined ? tile(s.scores_waiting, 'Score sheets waiting for approval', s.scores_waiting ? 'warn' : '') : ''}</div>
    ${fin ? html`<h2>Finance</h2><div class="grid g4 mb">${tile(money(s.billed), 'Billed this term')}${tile(money(s.collected), 'Collected this term', 'ok')}${tile(money(s.collected_today), 'Collected today')}${tile(money(s.owed), 'Total owed (all terms)', 'bad')}</div>` : ''}
    ${me.role === 'admin' ? html`<div class="grid g4 mb">${tile(s.recalls_waiting, 'Recall requests', s.recalls_waiting ? 'warn' : '')}${tile(s.applications_new, 'New applications')}${tile(s.complaints_open, 'Open complaints')}${tile(s.absent_today, 'Absent today')}</div>` : ''}
    <div class="grid g2"><div class="card"><h2>Announcements</h2>${ann.length ? ann.map((a) => html`<p><b>${a.title}</b><br><span class="mut sm">${fdate(a.created_at)}</span></p>`) : html`<p class="mut">None.</p>`}<a href="announcements.html">All announcements</a></div>
    <div class="card"><h2>Coming up</h2>${ev.length ? ev.map((e) => html`<p><b>${fdate(e.starts_on)}</b> ${e.title}</p>`) : html`<p class="mut">No events.</p>`}<a href="calendar.html">Calendar</a></div></div>`);
});
