import { boot, run } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, busy, toast, confirmBox, debounce, raw, esc } from '../ui.js';

// stable shuffle for a given attempt so refreshing the page keeps the same option order
function seeded(seed) { let h = 1779033703 ^ seed.length; for (let i = 0; i < seed.length; i++) { h = Math.imul(h ^ seed.charCodeAt(i), 3432918353); h = (h << 13) | (h >>> 19); } return () => { h = Math.imul(h ^ (h >>> 16), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; }

run(async () => {
  const { sb, me, main } = await boot({ page: 'cbt-student', title: 'CBT exam', roles: ['student'] });
  document.querySelector('#side')?.classList.add('hide');
  const examId = new URLSearchParams(location.search).get('exam');
  let p;
  try { p = ok(await sb.rpc('cbt_start', { p_exam: examId })); } catch (e) { mount(main, html`<div class="alert bad">${e.message}</div><a class="btn" href="cbt-student.html">Back to my exams</a>`); return; }
  const offset = new Date(p.server_now).getTime() - Date.now(); const deadline = new Date(p.deadline).getTime();
  const answers = {}; p.questions.forEach((q) => { if (q.answer !== null && q.answer !== undefined) answers[q.id] = q.answer; });
  const rnd = seeded(p.attempt_id);
  const order = (q) => { const idx = q.options.map((_, i) => i); if (p.shuffle_options) for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; } return idx; };
  const orders = Object.fromEntries(p.questions.map((q) => [q.id, q.qtype === 'mcq' ? order(q) : []]));
  let finished = false;
  mount(main, html`<h1>${p.title}</h1>${p.instructions ? html`<div class="alert info">${p.instructions}</div>` : ''}<div class="timer" id="tm"><span>Time left: <span id="clock"></span></span><span id="prog"></span></div>
    ${p.questions.map((q, n) => html`<div class="q"><p><b>${n + 1}.</b> ${q.body} <span class="mut sm">(${q.marks} mark${q.marks == 1 ? '' : 's'})</span></p>
      ${q.qtype === 'mcq' ? orders[q.id].map((i) => html`<label class="opt"><input type="radio" name="q_${q.id}" data-q="${q.id}" value="${i}" ${raw(answers[q.id] === i ? 'checked' : '')}> <span>${q.options[i]}</span></label>`) : ''}
      ${q.qtype === 'truefalse' ? html`<label class="opt"><input type="radio" name="q_${q.id}" data-q="${q.id}" value="true" ${raw(answers[q.id] === true ? 'checked' : '')}> True</label><label class="opt"><input type="radio" name="q_${q.id}" data-q="${q.id}" value="false" ${raw(answers[q.id] === false ? 'checked' : '')}> False</label>` : ''}
      ${q.qtype === 'short' ? html`<input data-q="${q.id}" maxlength="200" autocomplete="off" value="${typeof answers[q.id] === 'string' ? answers[q.id] : ''}" placeholder="Type your answer">` : ''}</div>`)}
    <p><button class="btn pri" id="fin">Submit exam</button></p><div id="saved" class="mut sm"></div>`);
  const upd = () => { $('#prog').textContent = Object.keys(answers).length + ' of ' + p.questions.length + ' answered'; }; upd();
  const queue = {};
  const flush = async (qid) => { try { ok(await sb.rpc('cbt_save_answer', { p_attempt: p.attempt_id, p_question: qid, p_answer: answers[qid] === undefined ? null : answers[qid] })); $('#saved').textContent = 'Answers are saved automatically.'; } catch (e) { $('#saved').textContent = 'Could not save: ' + e.message; } };
  const later = debounce(flush, 600);
  const value = (el, q) => (q.qtype === 'mcq' ? Number(el.value) : q.qtype === 'truefalse' ? el.value === 'true' : el.value.trim());
  main.addEventListener('input', (e) => { const el = e.target.closest('[data-q]'); if (!el) return; const q = p.questions.find((x) => x.id === el.dataset.q); const v = value(el, q); if (v === '' || v === null) delete answers[q.id]; else answers[q.id] = v; upd(); if (q.qtype === 'short') later(q.id); else flush(q.id); });
  const finish = async (auto) => {
    if (finished) return; finished = true; window.onbeforeunload = null;
    try { const r = ok(await sb.rpc('cbt_submit', { p_attempt: p.attempt_id }));
      mount(main, html`<div class="card c"><h1>Exam submitted</h1>${r.show_result ? html`<p style="font-size:1.4rem">Your score: <b>${r.score} / ${r.total}</b></p>` : html`<p>Your teacher will share the result.</p>`}${auto ? html`<p class="mut">Time was up, so your exam was submitted automatically.</p>` : ''}<a class="btn pri" href="cbt-student.html">Back to my exams</a></div>`); }
    catch (e) { finished = false; toast(e.message, 'bad'); }
  };
  $('#fin').onclick = async () => { const left = p.questions.length - Object.keys(answers).length; if (await confirmBox(left ? `You have ${left} unanswered question(s). Submit anyway?` : 'Submit your exam now?', 'Submit')) finish(false); };
  const tick = () => { const ms = deadline - (Date.now() + offset); if (ms <= 0) { $('#clock').textContent = '00:00'; return finish(true); } const s = Math.floor(ms / 1000); $('#clock').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); $('#tm').classList.toggle('low', s < 120); if (!finished) setTimeout(tick, 500); };
  tick(); window.onbeforeunload = () => 'Your exam is still running.';
});
