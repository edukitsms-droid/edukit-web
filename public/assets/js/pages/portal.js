import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, money, fdate, sname, cname, table, badge } from '../ui.js';
run(async () => {
  const { sb, me, main, term } = await boot({ page: 'portal', title: 'My portal', roles: ['parent', 'student'] });
  const kids = ok(await sb.from('students').select('id,first_name,last_name,other_names,admission_no,class_id,status,photo_path'));
  const cls = Object.fromEntries(ok(await sb.from('classes').select('id,name,arm')).map((c) => [c.id, cname(c)]));
  const parent = me.role === 'parent';
  const bal = parent && kids.length ? Object.fromEntries(ok(await sb.from('v_student_balances').select('student_id,balance').in('student_id', kids.map((k) => k.id))).map((b) => [b.student_id, b.balance])) : {};
  const ann = ok(await sb.from('announcements').select('title,body,publish_at').order('publish_at', { ascending: false }).limit(5));
  const ev = ok(await sb.from('events').select('title,starts_on').gte('starts_on', new Date().toISOString().slice(0, 10)).order('starts_on').limit(5));
  mount(main, html`${title('Welcome, ' + me.full_name.split(' ')[0], term ? term.session + ' · Term ' + term.term : '')}
    ${kids.length ? '' : html`<div class="alert warn">No student is linked to your account yet. Please contact the school.</div>`}
    <div class="grid g2 mb">${kids.map((k) => html`<div class="card"><h2>${sname(k)}</h2><div class="mut">${k.admission_no} · ${cls[k.class_id] || ''}</div>
      ${parent ? html`<p class="mt">Fees balance: <b style="color:${bal[k.id] > 0 ? '#c0392b' : '#1e8e4e'}">${money(bal[k.id] || 0)}</b></p>` : ''}
      <div class="flex mt"><a class="btn sm" href="portal-results.html?s=${k.id}">Report cards</a>${parent ? html`<a class="btn sm" href="portal-fees.html?s=${k.id}">Fees & receipts</a>` : ''}<a class="btn sm" href="portal-attendance.html?s=${k.id}">Attendance</a>${!parent ? html`<a class="btn sm pri" href="cbt-student.html">My CBT exams</a>` : ''}</div></div>`)}</div>
    <div class="grid g2"><div class="card"><h2>Announcements</h2>${ann.length ? ann.map((a) => html`<p><b>${a.title}</b><br>${a.body}<br><span class="mut sm">${fdate(a.publish_at)}</span></p>`) : html`<p class="mut">None.</p>`}</div>
    <div class="card"><h2>Coming up</h2>${ev.length ? ev.map((e) => html`<p><b>${fdate(e.starts_on)}</b> ${e.title}</p>`) : html`<p class="mut">No events.</p>`}</div></div>`);
});
