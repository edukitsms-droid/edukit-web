import { boot, run, title } from '../layout.js';
import { ok, callFn, fileUrl, uploadImage } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, sname, cname, tabs, money, fdate, confirmBox, raw } from '../ui.js';
import { loadRefs, studentFields } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'students', title: 'Student', roles: ['admin', 'bursar', 'teacher'] });
  const id = new URLSearchParams(location.search).get('id');
  const refs = await loadRefs(sb, ['classes', 'families', 'subjects']);
  const s = ok(await sb.from('students').select('*').eq('id', id).maybeSingle());
  if (!s) { mount(main, html`<div class="alert bad">Student not found, or you are not allowed to see this student.</div><a href="students.html">Back to students</a>`); return; }
  const canEdit = me.role === 'admin' || (me.rights || []).includes('registrar');
  const fin = ['admin', 'bursar'].includes(me.role);
  const cls = refs.classes.find((c) => c.id === s.class_id);
  const photo = await fileUrl(sb, s.photo_path);
  mount(main, html`${title(sname(s), s.admission_no + ' · ' + (cname(cls) || 'No class'), html`<a class="btn" href="students.html">Back</a>${fin ? html`<a class="btn" href="payments.html?student=${s.id}">Take payment</a>` : ''}`)}<div id="t"></div>`);
  const t = $('#t');
  const names = ['Profile', 'Subjects', 'Parent & student logins', ...(fin ? ['Fees'] : [])];
  tabs(t, names, async (i) => {
    [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box);
    if (i === 0) await profile(box); else if (i === 1) await subjects(box); else if (i === 2) await logins(box); else await fees(box);
  });

  async function profile(box) {
    const fs = studentFields(refs, s);
    mount(box, html`<div class="card"><div class="flex mb">${photo ? html`<img src="${photo}" alt="Photo" width="80" height="80" style="object-fit:cover;border-radius:10px">` : html`<div class="badge" style="width:80px;height:80px;display:flex;align-items:center;justify-content:center">No photo</div>`}
      ${canEdit ? html`<div><label>Photo (JPG/PNG under 1 MB)</label><input type="file" id="pf" accept="image/png,image/jpeg,image/webp"></div>` : ''}</div>
      ${formHtml(fs, s)}${canEdit ? html`<button class="btn pri" id="sv">Save changes</button>` : html`<p class="mut">You can view but not edit student details.</p>`}</div>`);
    if (!canEdit) box.querySelectorAll('input,select,textarea').forEach((x) => { x.disabled = true; });
    const pf = $('#pf', box); if (pf) pf.onchange = () => busy(pf, async () => { const p = await uploadImage(sb, me.school_id, pf.files[0], 's-' + s.id); ok(await sb.from('students').update({ photo_path: p }).eq('id', s.id)); toast('Photo saved', 'ok'); setTimeout(() => location.reload(), 500); });
    const sv = $('#sv', box); if (sv) sv.onclick = () => busy(sv, async () => { const v = readForm(box, fs); if (!v.admission_no) throw new Error('Admission number is required'); ok(await sb.from('students').update(v).eq('id', s.id)); toast('Saved', 'ok'); setTimeout(() => location.reload(), 500); });
  }
  async function subjects(box) {
    const have = ok(await sb.from('student_subjects').select('subject_id').eq('student_id', s.id)).map((x) => x.subject_id);
    const cs = s.class_id ? ok(await sb.from('class_subjects').select('subject_id').eq('class_id', s.class_id)).map((x) => x.subject_id) : [];
    mount(box, html`<div class="card"><p class="mut">Tick the subjects this student offers. The average on the report card is divided by the number of subjects ticked here.</p>
      <div class="grid g3">${refs.subjects.map((x) => html`<label class="flex" style="font-weight:400"><input type="checkbox" data-sub="${x.id}" ${raw(have.includes(x.id) ? 'checked' : '')} ${raw(canEdit ? '' : 'disabled')}> ${x.name} ${cs.includes(x.id) ? badge('class subject', 'pri') : ''}</label>`)}</div>
      ${canEdit ? html`<p class="mt"><button class="btn pri" id="ss">Save subjects</button> <button class="btn" id="sd">Use the class's subjects</button></p>` : ''}</div>`);
    const save = async (want) => { const add = want.filter((x) => !have.includes(x)), del = have.filter((x) => !want.includes(x));
      if (del.length) ok(await sb.from('student_subjects').delete().eq('student_id', s.id).in('subject_id', del));
      if (add.length) ok(await sb.from('student_subjects').insert(add.map((x) => ({ student_id: s.id, subject_id: x, school_id: me.school_id })))); toast('Saved', 'ok'); await subjects(box); };
    const a = $('#ss', box); if (a) a.onclick = () => busy(a, () => save([...box.querySelectorAll('[data-sub]:checked')].map((x) => x.dataset.sub)));
    const d = $('#sd', box); if (d) d.onclick = () => busy(d, () => save(cs));
  }
  async function logins(box) {
    const links = ok(await sb.from('parent_students').select('parent_id').eq('student_id', s.id));
    const ids = links.map((l) => l.parent_id); if (s.user_id) ids.push(s.user_id);
    const ppl = ids.length ? ok(await sb.from('profiles').select('id,full_name,email,role,active,last_seen').in('id', ids)) : [];
    mount(box, html`<div class="card">${me.role === 'admin' ? html`<div class="flex mb"><button class="btn pri" id="ip">Invite a parent</button>${s.user_id ? '' : html`<button class="btn" id="is">Create student login</button>`}<button class="btn" id="lp">Link existing parent</button></div>` : ''}
      ${table({ cols: [{ label: 'Name', k: 'full_name' }, { label: 'Email', k: 'email' }, { label: 'Type', render: (r) => badge(r.role) }, { label: 'Active', render: (r) => badge(r.active ? 'yes' : 'no', r.active ? 'ok' : 'bad') },
        { label: '', render: (r) => (me.role === 'admin' && r.role === 'parent' ? html`<button class="btn sm" data-unlink="${r.id}">Unlink</button>` : '') }], rows: ppl, empty: 'No logins yet.' })}</div>`);
    const inv = (role) => async () => {
      const fs = [{ k: 'full_name', label: 'Full name', required: true, max: 120 }, { k: 'email', label: 'Email', type: 'email', required: true, max: 200 }, { k: 'phone', label: 'Phone', type: 'tel', max: 30 }];
      const r = await modal({ title: role === 'parent' ? 'Invite a parent' : 'Create student login', body: html`${formHtml(fs)}<p class="mut sm">They receive an email with a link to choose their own password.</p>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Send invitation', cls: 'pri', value: true, validate: async (d) => {
        const v = readForm(d, fs); const res = await callFn(sb, 'invite-user', { ...v, role, student_ids: [s.id] });
        toast(res.emailed ? 'Invitation sent' : 'Account created, but the email failed: ' + res.email_error, res.emailed ? 'ok' : 'bad'); } }] });
      if (r) await logins(box);
    };
    const ip = $('#ip', box); if (ip) ip.onclick = inv('parent'); const is = $('#is', box); if (is) is.onclick = inv('student');
    const lp = $('#lp', box); if (lp) lp.onclick = async () => {
      const ps = ok(await sb.from('profiles').select('id,full_name,email').eq('role', 'parent').eq('active', true).order('full_name'));
      const r = await modal({ title: 'Link an existing parent', body: html`<div class="fg"><label>Parent</label><select id="pp">${ps.map((p) => html`<option value="${p.id}">${p.full_name} (${p.email})</option>`)}</select></div>`, buttons: [{ label: 'Cancel', value: false }, { label: 'Link', cls: 'pri', value: true, validate: async (d) => { ok(await sb.from('parent_students').insert({ parent_id: $('#pp', d).value, student_id: s.id, school_id: me.school_id })); toast('Linked', 'ok'); } }] });
      if (r) await logins(box);
    };
    on(box, 'click', '[data-unlink]', async (e, b) => { if (!(await confirmBox('Remove this parent\'s access to this child?'))) return; await busy(b, async () => { ok(await sb.from('parent_students').delete().eq('parent_id', b.dataset.unlink).eq('student_id', s.id)); await logins(box); }); });
  }
  async function fees(box) {
    const bal = ok(await sb.from('v_student_balances').select('*').eq('student_id', s.id).maybeSingle());
    const bills = ok(await sb.from('v_bill_status').select('*').eq('student_id', s.id).order('session', { ascending: false }).order('term', { ascending: false }));
    const pays = ok(await sb.from('payments').select('*').eq('student_id', s.id).order('paid_on', { ascending: false }));
    mount(box, html`<div class="grid g4 mb"><div class="stat"><b>${money(bal.opening)}</b><span>Previous debt</span></div><div class="stat"><b>${money(bal.billed)}</b><span>Billed</span></div><div class="stat ok"><b>${money(bal.paid)}</b><span>Paid</span></div><div class="stat ${bal.balance > 0 ? 'bad' : 'ok'}"><b>${money(bal.balance)}</b><span>Balance</span></div></div>
      <h3>Bills</h3>${table({ cols: [{ label: 'Bill', render: (r) => html`<a href="bills.html?bill=${r.bill_id}">${r.bill_no}</a>` }, { label: 'Term', render: (r) => r.session + ' T' + r.term }, { label: 'Fees', cls: 'num', render: (r) => money(r.gross) }, { label: 'Discount', cls: 'num', render: (r) => money(r.discount) }, { label: 'Net', cls: 'num', render: (r) => money(r.net) }, { label: 'Paid', cls: 'num', render: (r) => money(r.paid) }, { label: 'Balance', cls: 'num', render: (r) => money(r.balance) }], rows: bills, empty: 'No bills.' })}
      <h3 class="mt">Payments</h3>${table({ cols: [{ label: 'Receipt', render: (r) => html`<a href="payments.html?receipt=${r.id}">${r.receipt_no}</a>` }, { label: 'Date', render: (r) => fdate(r.paid_on) }, { label: 'Method', k: 'method' }, { label: 'Amount', cls: 'num', render: (r) => money(r.amount) }, { label: 'Status', render: (r) => badge(r.status, r.status === 'void' ? 'bad' : 'ok') }], rows: pays, empty: 'No payments.' })}`);
  }
});
