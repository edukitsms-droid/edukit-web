import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, fdate, sname, tabs, today } from '../ui.js';
import { crudPage } from '../crud.js';
run(async () => {
  const { sb, me, main } = await boot({ page: 'library', title: 'Library', roles: ['admin', 'bursar', 'teacher'] });
  const lib = me.role === 'admin' || (me.rights || []).includes('library');
  mount(main, html`<div id="t"></div>`); const t = $('#t');
  tabs(t, ['Books', 'Loans'], async (i) => { [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box); await (i === 0 ? books : loans)(box); });
  async function books(box) {
    await crudPage({ sb, me, main: box, name: 'Books', tableName: 'library_books', order: ['title'], canEdit: lib, canAdd: lib, noun: 'book', defaults: { copies: 1 }, exportName: 'books',
      cols: [{ label: 'Title', k: 'title' }, { label: 'Author', k: 'author' }, { label: 'ISBN', k: 'isbn' }, { label: 'Copies', k: 'copies', cls: 'num' }], fields: [{ k: 'title', label: 'Title', required: true, max: 160, full: true }, { k: 'author', label: 'Author', max: 100 }, { k: 'isbn', label: 'ISBN', max: 20 }, { k: 'copies', label: 'Copies', type: 'number', min: 0, required: true }] });
  }
  async function loans(box) {
    const [bk, st, ln] = [ok(await sb.from('library_books').select('id,title,copies').order('title')), await all(sb.from('students').select('id,admission_no,first_name,last_name,other_names').eq('status', 'active').is('deleted_at', null).order('last_name')), ok(await sb.from('library_loans').select('*').order('borrowed_on', { ascending: false }).limit(500))];
    const bm = Object.fromEntries(bk.map((b) => [b.id, b])), sm = Object.fromEntries(st.map((s) => [s.id, s])); const out = {}; ln.filter((l) => !l.returned_on).forEach((l) => { out[l.book_id] = (out[l.book_id] || 0) + 1; });
    mount(box, html`${title('Loans', '', lib ? html`<button class="btn pri" id="is">Issue a book</button>` : '')}${table({ cols: [{ label: 'Book', render: (l) => (bm[l.book_id] || {}).title }, { label: 'Student', render: (l) => (sm[l.student_id] ? sname(sm[l.student_id]) : '') }, { label: 'Borrowed', render: (l) => fdate(l.borrowed_on) }, { label: 'Due', render: (l) => fdate(l.due_on) },
      { label: 'Status', render: (l) => (l.returned_on ? badge('Returned ' + fdate(l.returned_on), 'ok') : l.due_on < today() ? badge('Overdue', 'bad') : badge('Out', 'warn')) }, { label: '', render: (l) => (!l.returned_on && lib ? html`<button class="btn sm" data-rt="${l.id}">Mark returned</button>` : '') }], rows: ln, empty: 'No loans yet.' })}`);
    const is = $('#is', box); if (is) is.onclick = async () => {
      const due = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
      const fs = [{ k: 'book_id', label: 'Book', type: 'select', required: true, options: bk.filter((b) => b.copies - (out[b.id] || 0) > 0).map((b) => ({ v: b.id, t: b.title + ' (' + (b.copies - (out[b.id] || 0)) + ' available)' })) }, { k: 'student_id', label: 'Student', type: 'select', required: true, options: st.map((s) => ({ v: s.id, t: sname(s) + ' (' + s.admission_no + ')' })) }, { k: 'due_on', label: 'Due back', type: 'date', required: true }];
      const r = await modal({ title: 'Issue a book', body: formHtml(fs, { due_on: due }), buttons: [{ label: 'Cancel', value: false }, { label: 'Issue', cls: 'pri', value: true, validate: async (d) => { ok(await sb.from('library_loans').insert({ ...readForm(d, fs), school_id: me.school_id })); toast('Issued', 'ok'); } }] }); if (r) loans(box); };
    on(box, 'click', '[data-rt]', (e, b) => busy(b, async () => { ok(await sb.from('library_loans').update({ returned_on: today() }).eq('id', b.dataset.rt)); toast('Returned', 'ok'); await loans(box); }));
  }
});
