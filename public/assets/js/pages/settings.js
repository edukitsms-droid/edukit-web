import { boot, run, title } from '../layout.js';
import { ok, fileUrl, uploadImage } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, tabs, badge, fdate, confirmBox, opts, raw } from '../ui.js';
import { crudPage } from '../crud.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'settings', title: 'School settings', roles: ['admin'] });
  mount(main, html`${title('School settings')}<div id="tab"></div>`);
  const tab = $('#tab');
  tabs(tab, ['School profile', 'Terms', 'Grading', 'Report card traits', 'Admission link'], async (i) => { const box = document.createElement('div'); [...tab.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); tab.appendChild(box); await [profile, terms, grading, traits, link][i](box); });

  async function profile(box) {
    const s = ok(await sb.from('schools').select('*').eq('id', me.school_id).single());
    const fs = [
      { k: 'name', label: 'School name', required: true, max: 160 }, { k: 'short_name', label: 'Short name', max: 30 }, { k: 'address', label: 'Address', full: true, max: 300 },
      { k: 'phone', label: 'Phone', max: 40 }, { k: 'email', label: 'Email', type: 'email', max: 120 }, { k: 'motto', label: 'Motto', max: 160 },
      { k: 'currency', label: 'Currency', type: 'select', required: true, options: [['NGN', 'Naira (₦)'], ['GHS', 'Ghana cedi'], ['KES', 'Kenya shilling'], ['USD', 'US dollar'], ['GBP', 'Pound']].map(([v, t]) => ({ v, t })) },
      { k: 'ca1_max', label: 'CA1 maximum', type: 'number', min: 0, required: true }, { k: 'ca2_max', label: 'CA2 maximum', type: 'number', min: 0, required: true }, { k: 'exam_max', label: 'Exam maximum', type: 'number', min: 0, required: true, help: 'CA1 + CA2 + Exam must equal 100.' },
      { k: 'expense_approval_limit', label: 'Bursar may approve expenses up to', type: 'number', min: 0, help: '0 = every bursar expense needs admin approval.' },
      { k: 'require_mfa', label: 'Require 2-step login for admin, bursar and teachers', type: 'checkbox', full: true, help: 'Everyone must set up an authenticator app first (Security page).' },
    ];
    mount(box, html`<div class="card"><div class="flex mb"><div id="logo"></div><div><label>School logo (JPG/PNG, under 1 MB)</label><input type="file" id="lf" accept="image/png,image/jpeg,image/webp"></div></div>${formHtml(fs, s)}<button class="btn pri" id="sv">Save settings</button></div>`);
    fileUrl(sb, s.logo_path).then((u) => { if (u) mount($('#logo'), html`<img src="${u}" alt="Logo" height="64">`); });
    $('#lf').onchange = (e) => busy(e.target, async () => { const p = await uploadImage(sb, me.school_id, e.target.files[0], 'logo'); ok(await sb.from('schools').update({ logo_path: p }).eq('id', me.school_id)); toast('Logo saved', 'ok'); setTimeout(() => location.reload(), 500); });
    $('#sv').onclick = (e) => busy(e.target, async () => {
      const v = readForm(box, fs); if (Math.abs(v.ca1_max + v.ca2_max + v.exam_max - 100) > 0.001) throw new Error('CA1 + CA2 + Exam must add up to 100.');
      if (v.require_mfa && !me.aal.endsWith('2') && !confirm('After saving, every admin, bursar and teacher must set up 2-step login. Make sure you have set yours up first. Continue?')) return;
      ok(await sb.from('schools').update(v).eq('id', me.school_id)); toast('Saved', 'ok'); });
  }
  async function terms(box) {
    const draw = async () => {
      const t = ok(await sb.from('academic_terms').select('*').order('session', { ascending: false }).order('term', { ascending: false }));
      mount(box, html`<div class="flex sp mb"><p class="mut">Opening a new term freezes each student's class for that term, so report cards always show the right class.</p><button class="btn pri" id="nt">Open a new term</button></div>
        ${table({ cols: [{ label: 'Session', k: 'session' }, { label: 'Term', k: 'term' }, { label: 'Starts', render: (r) => fdate(r.starts_on) }, { label: 'Ends', render: (r) => fdate(r.ends_on) }, { label: 'Next term begins', render: (r) => fdate(r.next_term_begins) }, { label: 'Days open', k: 'days_open' },
          { label: '', render: (r) => (r.is_current ? badge('Current', 'ok') : html`<button class="btn sm" data-cur="${r.id}">Make current</button>`) }], rows: t })}`);
    };
    await draw();
    on(box, 'click', '[data-cur]', (e, b) => busy(b, async () => { ok(await sb.rpc('set_current_term', { p_term: b.dataset.cur })); toast('Current term changed', 'ok'); setTimeout(() => location.reload(), 400); }));
    on(box, 'click', '#nt', async () => {
      const fs = [{ k: 'session', label: 'Session (e.g. 2026/2027)', required: true }, { k: 'term', label: 'Term', type: 'select', required: true, options: [1, 2, 3].map((n) => ({ v: n, t: 'Term ' + n })) },
        { k: 'starts_on', label: 'Starts', type: 'date' }, { k: 'ends_on', label: 'Ends', type: 'date' }, { k: 'next_term_begins', label: 'Next term begins', type: 'date' }, { k: 'days_open', label: 'Days school opens', type: 'number', min: 0 }];
      const r = await modal({ title: 'Open a new term', body: formHtml(fs), buttons: [{ label: 'Cancel', value: false }, { label: 'Open term', cls: 'pri', value: true, validate: async (d) => {
        const v = readForm(d, fs); if (!/^\d{4}\/\d{4}$/.test(v.session)) throw new Error('Session must look like 2026/2027');
        ok(await sb.rpc('open_term', { p_session: v.session, p_term: +v.term, p_starts: v.starts_on, p_ends: v.ends_on, p_next: v.next_term_begins, p_days: v.days_open })); toast('Term opened', 'ok'); } }] });
      if (r) location.reload();
    });
  }
  async function grading(box) {
    await crudPage({ sb, me, main: box, name: 'Grading scale', sub: 'A student gets the grade whose minimum score is the highest one not above their average.', tableName: 'grade_scales', order: ['min_score', false], search: false, noun: 'grade',
      cols: [{ label: 'From score', k: 'min_score', cls: 'num' }, { label: 'Grade', k: 'grade' }, { label: 'Remark', k: 'remark' }],
      fields: [{ k: 'min_score', label: 'Minimum score', type: 'number', min: 0, required: true, step: '0.01' }, { k: 'grade', label: 'Grade', required: true, max: 4 }, { k: 'remark', label: 'Remark', max: 40 }] });
  }
  async function traits(box) {
    await crudPage({ sb, me, main: box, name: 'Report card traits', sub: 'Affective and psychomotor ratings (1-5) shown on the report card.', tableName: 'school_traits', order: ['kind'], noun: 'trait', search: false,
      cols: [{ label: 'Type', k: 'kind' }, { label: 'Trait', k: 'name' }, { label: 'Order', k: 'sort' }],
      fields: [{ k: 'kind', label: 'Type', type: 'select', required: true, options: [{ v: 'affective', t: 'Affective' }, { v: 'psychomotor', t: 'Psychomotor' }] }, { k: 'name', label: 'Trait', required: true, max: 60 }, { k: 'sort', label: 'Order', type: 'number', min: 0 }] });
  }
  async function link(box) {
    const u = location.origin + '/apply.html?s=' + me.school_id;
    mount(box, html`<div class="card"><h2>Public admission form</h2><p>Share this link (website, WhatsApp, flyer). Parents fill the form; you review each application under <b>Admissions</b>.</p><input readonly value="${u}" id="al"><p class="mt"><button class="btn" id="cp">Copy link</button></p></div>`);
    $('#cp').onclick = () => { navigator.clipboard.writeText(u).then(() => toast('Copied', 'ok')).catch(() => $('#al').select()); };
  }
});
