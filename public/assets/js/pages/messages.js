import { boot, run, title } from '../layout.js';
import { ok, callFn } from '../core.js';
import { html, mount, $, table, busy, toast, badge, ftime, raw } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';

run(async () => {
  const { sb, me, main, term } = await boot({ page: 'messages', title: 'Send emails', roles: ['admin', 'bursar'] });
  const refs = await loadRefs(sb, ['classes', 'terms']); const admin = me.role === 'admin';
  const log = admin ? ok(await sb.from('email_log').select('*').order('at', { ascending: false }).limit(50)) : [];
  mount(main, html`${title('Send emails', 'Emails go out from the school\'s address through Brevo. You choose the group; the system looks up the addresses. Bulk sending is limited to a few times per hour.')}
    <div class="grid g2"><div class="card"><h2>Announcement by email</h2>${admin ? html`<div class="fg"><label>To</label><select id="au"><option value="parents">Parents</option><option value="staff">Staff</option></select></div>
      <div class="fg"><label>Class (parents only, optional)</label><select id="cl"><option value="">All classes</option>${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><div class="fg"><label>Title</label><input id="ti" maxlength="150"></div><div class="fg"><label>Message</label><textarea id="bo" maxlength="4000"></textarea></div><button class="btn pri" id="sa">Send</button>` : html`<p class="mut">Only the admin sends announcements. Use <a href="debtors.html">Debtors</a> to email fee reminders.</p>`}</div>
    ${admin ? html`<div class="card"><h2>Tell parents results are ready</h2><div class="fg"><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}" ${raw(term && o.v === term.id ? 'selected' : '')}>${o.t}</option>`)}</select></div><div class="fg"><label>Class (must be published)</label><select id="rc">${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><button class="btn pri" id="sr">Send</button></div>` : ''}</div>
    ${admin ? html`<h2 class="mt">Recent emails</h2>${table({ cols: [{ label: 'When', render: (r) => ftime(r.at) }, { label: 'To', k: 'to_email' }, { label: 'Type', k: 'template' }, { label: 'Subject', k: 'subject' }, { label: 'Status', render: (r) => html`${badge(r.status, r.status === 'sent' ? 'ok' : 'bad')} ${r.error || ''}` }], rows: log, empty: 'Nothing sent yet.' })}` : ''}`);
  const show = (r) => toast(`Sent ${r.sent}, failed ${r.failed}${r.error ? ' (' + r.error + ')' : ''}`, r.failed ? 'bad' : 'ok');
  const sa = $('#sa'); if (sa) sa.onclick = () => busy(sa, async () => { show(await callFn(sb, 'send-email', { template: 'announcement', audience: $('#au').value, class_id: $('#cl').value || null, title: $('#ti').value, body: $('#bo').value })); });
  const sr = $('#sr'); if (sr) sr.onclick = () => busy(sr, async () => { show(await callFn(sb, 'send-email', { template: 'results_published', class_id: $('#rc').value, term_id: $('#tm').value })); });
});
