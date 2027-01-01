import { boot, run } from '../layout.js';
import { html, fdate } from '../ui.js';
import { crudPage } from '../crud.js';
run(async () => {
  const c = await boot({ page: 'calendar', title: 'Calendar' }); const admin = c.me.role === 'admin';
  await crudPage({ ...c, name: 'School calendar', sub: 'Holidays, exams, meetings and events.', tableName: 'events', order: ['starts_on'], canEdit: admin, canAdd: admin, noun: 'event', defaults: { audience: 'all' }, exportName: 'calendar',
    cols: [{ label: 'Date', render: (r) => fdate(r.starts_on) + (r.ends_on ? ' – ' + fdate(r.ends_on) : ''), csv: (r) => r.starts_on }, { label: 'Event', render: (r) => html`<b>${r.title}</b><div class="mut">${r.description || ''}</div>`, csv: (r) => r.title }, { label: 'For', k: 'audience' }],
    fields: [{ k: 'title', label: 'Title', required: true, max: 150, full: true }, { k: 'starts_on', label: 'Starts', type: 'date', required: true }, { k: 'ends_on', label: 'Ends', type: 'date' }, { k: 'audience', label: 'Who sees it', type: 'select', required: true, options: [{ v: 'all', t: 'Everyone' }, { v: 'staff', t: 'Staff only' }, { v: 'parents', t: 'Parents only' }, { v: 'students', t: 'Students only' }] }, { k: 'description', label: 'Details', type: 'textarea', full: true, max: 500 }] });
});
