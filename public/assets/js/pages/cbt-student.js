import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, table, ftime } from '../ui.js';
run(async () => {
  const { sb, me, main } = await boot({ page: 'cbt-student', title: 'My CBT exams', roles: ['student'] });
  const ex = ok(await sb.rpc('cbt_my_exams'));
  const now = Date.now();
  mount(main, html`${title('My CBT exams', 'Tests your teachers have set for your class. Once you start, the timer runs even if you close the page.')}
    ${table({ cols: [{ label: 'Exam', render: (e) => html`<b>${e.title}</b><div class="mut sm">${e.subject || ''}</div>` }, { label: 'Time allowed', render: (e) => e.duration_min + ' minutes' }, { label: 'Open', render: (e) => (e.opens_at ? ftime(e.opens_at) : 'Now') + (e.closes_at ? ' until ' + ftime(e.closes_at) : '') },
      { label: 'Attempts', render: (e) => e.attempts + ' of ' + e.max_attempts }, { label: 'Best score', render: (e) => (e.best != null ? e.best + ' / ' + e.total : '') },
      { label: '', render: (e) => { const notYet = e.opens_at && new Date(e.opens_at) > now, over = e.closes_at && new Date(e.closes_at) < now;
        if (e.in_progress) return html`<a class="btn sm pri" href="cbt-take.html?exam=${e.id}">Continue</a>`; if (notYet) return 'Not open yet'; if (over) return 'Closed'; if (e.attempts >= e.max_attempts) return 'Done'; return html`<a class="btn sm pri" href="cbt-take.html?exam=${e.id}">Start</a>`; } }], rows: ex, empty: 'No exams for your class right now.' })}`);
});
