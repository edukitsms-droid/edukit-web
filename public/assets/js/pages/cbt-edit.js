import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, table, formHtml, readForm, modal, busy, toast, badge, N, confirmBox, raw, esc } from '../ui.js';

// Paste format: blocks separated by a blank line.
//  What is 2 + 2?\nA) 3\nB) 4\nC) 5\nAnswer: B\nMarks: 2
export function parseBlocks(text) {
  const out = [];
  for (const blk of text.replace(/\r/g, '').split(/\n\s*\n/)) {
    const lines = blk.split('\n').map((l) => l.trim()).filter(Boolean); if (!lines.length) continue;
    const opts = [], body = []; let ans = null, marks = 1;
    for (const l of lines) { let m;
      if ((m = l.match(/^answer\s*:\s*(.+)$/i))) ans = m[1].trim(); else if ((m = l.match(/^marks?\s*:\s*([\d.]+)/i))) marks = Number(m[1]); else if ((m = l.match(/^([A-Ha-h])[).]\s*(.+)$/))) opts.push(m[2].trim()); else body.push(l); }
    if (!body.length || ans === null) throw new Error('Question "' + (body[0] || lines[0]).slice(0, 40) + '" has no "Answer:" line');
    if (opts.length >= 2) { const i = 'ABCDEFGH'.indexOf(ans.toUpperCase()[0]); if (i < 0 || i >= opts.length) throw new Error('Bad answer letter for "' + body[0].slice(0, 40) + '"'); out.push({ qtype: 'mcq', body: body.join(' '), options: opts, marks, key: i }); }
    else if (/^(true|false)$/i.test(ans)) out.push({ qtype: 'truefalse', body: body.join(' '), options: [], marks, key: /^true$/i.test(ans) });
    else out.push({ qtype: 'short', body: body.join(' '), options: [], marks, key: ans.split('|').map((x) => x.trim()).filter(Boolean) });
  }
  return out;
}

run(async () => {
  const { sb, me, main } = await boot({ page: 'cbt', title: 'CBT exam', roles: ['admin', 'bursar', 'teacher'] });
  const id = new URLSearchParams(location.search).get('id');
  const ex = ok(await sb.from('cbt_exams').select('*').eq('id', id).maybeSingle());
  if (!ex) { mount(main, html`<div class="alert bad">Exam not found.</div>`); return; }
  const draft = ex.status === 'draft', mineOrAdmin = me.role === 'admin' || ex.created_by === me.id;
  const load = async () => {
    const qs = ok(await sb.from('cbt_questions').select('*').eq('exam_id', id).order('sort').order('id'));
    const keys = mineOrAdmin ? Object.fromEntries(ok(await sb.from('cbt_answer_keys').select('*').in('question_id', qs.map((q) => q.id).concat(['00000000-0000-0000-0000-000000000000']))).map((k) => [k.question_id, k.answer])) : {};
    const total = qs.reduce((a, q) => a + N(q.marks), 0);
    const showKey = (q) => { const k = keys[q.id]; if (k === undefined) return ''; return q.qtype === 'mcq' ? 'ABCDEFGH'[k] + ') ' + (q.options[k] || '') : q.qtype === 'truefalse' ? String(k) : [].concat(k).join(' | '); };
    mount(main, html`${title(ex.title, `${badge(ex.status, { published: 'ok', draft: 'warn' }[ex.status] || '')} ${ex.duration_min} minutes · ${qs.length} questions · ${total} marks`, html`<a class="btn" href="cbt.html">Back</a><a class="btn" href="cbt-results.html?id=${id}">Results</a>${draft && mineOrAdmin ? html`<button class="btn pri" id="pub">Publish to students</button>` : ''}${ex.status === 'published' && mineOrAdmin ? html`<button class="btn" id="cls">Close exam</button>` : ''}`)}
      ${!draft ? html`<div class="alert info">A published exam cannot be edited, so every student answers the same questions. Close it and create a copy to change it.</div>` : ''}
      ${draft && mineOrAdmin ? html`<div class="flex mb"><button class="btn pri" id="aq">Add question</button><button class="btn" id="pq">Paste many questions</button></div>` : ''}
      ${table({ cols: [{ label: '#', render: (q, i) => i + 1 }, { label: 'Question', render: (q) => html`${q.body}${q.qtype === 'mcq' ? html`<ol type="A" class="sm mut">${q.options.map((o) => html`<li>${o}</li>`)}</ol>` : ''}` }, { label: 'Type', k: 'qtype' }, { label: 'Marks', cls: 'num', k: 'marks' }, { label: 'Answer', render: (q) => showKey(q) },
        { label: '', cls: 'nowrap', render: (q) => (draft && mineOrAdmin ? html`<button class="btn sm" data-eq="${q.id}">Edit</button> <button class="btn sm" data-dq="${q.id}">Delete</button>` : '') }], rows: qs, empty: 'No questions yet.' })}`);
    const pub = $('#pub'); if (pub) pub.onclick = () => busy(pub, async () => { if (!(await confirmBox('Publish this exam? Students of the class will see it and the questions can no longer be changed.'))) return; ok(await sb.rpc('cbt_publish', { p_exam: id })); toast('Published', 'ok'); setTimeout(() => location.reload(), 400); });
    const cl = $('#cls'); if (cl) cl.onclick = () => busy(cl, async () => { if (!(await confirmBox('Close the exam? Students still writing are submitted and marked.'))) return; ok(await sb.rpc('cbt_close', { p_exam: id })); toast('Closed', 'ok'); setTimeout(() => location.reload(), 400); });
    const aq = $('#aq'); if (aq) aq.onclick = () => qform(null, qs.length);
    const pq = $('#pq'); if (pq) pq.onclick = async () => {
      const r = await modal({ title: 'Paste questions', wide: true, body: html`<p class="mut sm">Separate questions with a blank line. Multiple choice: options A) B) C) ... then "Answer: B". True/false: "Answer: True". Short answer: "Answer: Abuja" (use | for alternatives). Optional "Marks: 2".</p><textarea id="pt" style="min-height:260px" placeholder="What is 2 + 2?&#10;A) 3&#10;B) 4&#10;C) 5&#10;Answer: B&#10;Marks: 2&#10;&#10;The sun is a star.&#10;Answer: True"></textarea>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Add these questions', cls: 'pri', value: true, validate: async (d) => { const items = parseBlocks($('#pt', d).value); if (!items.length) throw new Error('Nothing to add'); let n = qs.length;
          for (const it of items) { const q = ok(await sb.from('cbt_questions').insert({ exam_id: id, school_id: me.school_id, qtype: it.qtype, body: it.body, options: it.options, marks: it.marks, sort: n++ }).select('id').single()); ok(await sb.from('cbt_answer_keys').insert({ question_id: q.id, school_id: me.school_id, answer: it.key })); } toast(items.length + ' question(s) added', 'ok'); } }] });
      if (r) load(); };
    on(main, 'click', '[data-eq]', (e, b) => qform(qs.find((q) => q.id === b.dataset.eq), 0, keys[b.dataset.eq]));
    on(main, 'click', '[data-dq]', async (e, b) => { if (!(await confirmBox('Delete this question?'))) return; await busy(b, async () => { ok(await sb.from('cbt_questions').delete().eq('id', b.dataset.dq)); await load(); }); });
  };
  async function qform(q, n, key) {
    const fs = [{ k: 'qtype', label: 'Type', type: 'select', required: true, options: [{ v: 'mcq', t: 'Multiple choice' }, { v: 'truefalse', t: 'True / False' }, { v: 'short', t: 'Short answer' }] }, { k: 'body', label: 'Question', type: 'textarea', required: true, full: true, max: 1000 }, { k: 'marks', label: 'Marks', type: 'number', min: 0.5, step: '0.5', required: true },
      { k: 'options_text', label: 'Options (one per line, for multiple choice)', type: 'textarea', full: true, max: 800 }, { k: 'answer', label: 'Correct answer', required: true, full: true, help: 'Multiple choice: the letter (A, B, C...). True/False: True or False. Short answer: the answer; use | between accepted alternatives.' }];
    const init = q ? { qtype: q.qtype, body: q.body, marks: q.marks, options_text: (q.options || []).join('\n'), answer: q.qtype === 'mcq' ? 'ABCDEFGH'[key] : q.qtype === 'truefalse' ? String(key) : [].concat(key || []).join(' | ') } : { qtype: 'mcq', marks: 1 };
    const r = await modal({ title: q ? 'Edit question' : 'Add question', wide: true, body: formHtml(fs, init), buttons: [{ label: 'Cancel', value: false }, { label: 'Save', cls: 'pri', value: true, validate: async (d) => {
      const v = readForm(d, fs); let options = [], k;
      if (v.qtype === 'mcq') { options = (v.options_text || '').split('\n').map((x) => x.trim()).filter(Boolean); if (options.length < 2 || options.length > 8) throw new Error('Give 2 to 8 options'); k = 'ABCDEFGH'.indexOf(String(v.answer).trim().toUpperCase()[0]); if (k < 0 || k >= options.length) throw new Error('The correct answer must be a letter that matches an option'); }
      else if (v.qtype === 'truefalse') { if (!/^(true|false)$/i.test(v.answer)) throw new Error('Answer must be True or False'); k = /^true$/i.test(v.answer); }
      else { k = v.answer.split('|').map((x) => x.trim()).filter(Boolean); if (!k.length) throw new Error('Enter the correct answer'); }
      const row = { qtype: v.qtype, body: v.body, options, marks: v.marks }; let qid;
      if (q) { ok(await sb.from('cbt_questions').update(row).eq('id', q.id)); qid = q.id; } else qid = ok(await sb.from('cbt_questions').insert({ ...row, exam_id: id, school_id: me.school_id, sort: n }).select('id').single()).id;
      ok(await sb.from('cbt_answer_keys').upsert({ question_id: qid, school_id: me.school_id, answer: k }, { onConflict: 'question_id' })); toast('Saved', 'ok'); } }] });
    if (r) load();
  }
  await load();
});
