import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, busy, toast, badge, sname, cname, N, raw, tabs } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';

run(async () => {
  const { sb, me, main, term } = await boot({ page: 'report-data', title: 'Report data', roles: ['admin', 'teacher'] });
  const refs = await loadRefs(sb, ['classes', 'terms']); let cl = refs.classes;
  if (me.role === 'teacher') { const ct = ok(await sb.from('class_teachers').select('class_id').eq('teacher_id', me.id)).map((x) => x.class_id); cl = cl.filter((c) => ct.includes(c.id)); }
  if (!cl.length || !refs.terms.length) { mount(main, html`${title('Report data')}<div class="alert info">${!refs.terms.length ? 'Open a term first.' : 'Only class teachers can fill report data. Ask the admin to make you a class teacher.'}</div>`); return; }
  const traits = ok(await sb.from('school_traits').select('*').order('kind').order('sort'));
  mount(main, html`${title('Report card data', 'Days present, comments and trait ratings for each student. Used on the report card.')}
    <div class="bar"><div><label>Term</label><select id="tm">${termOptions(refs.terms).map((o) => html`<option value="${o.v}" ${raw(term && o.v === term.id ? 'selected' : '')}>${o.t}</option>`)}</select></div><div><label>Class</label><select id="cl">${classOptions(cl).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div></div><div id="t"></div>`);
  const t = $('#t'); let tab = 0;
  const load = async () => {
    [...t.children].forEach((c) => { if (!c.classList.contains('tabs')) c.remove(); }); const box = document.createElement('div'); t.appendChild(box);
    const tid = $('#tm').value, cid = $('#cl').value, T = refs.terms.find((x) => x.id === tid);
    const en = ok(await sb.from('enrollments').select('student_id').eq('term_id', tid).eq('class_id', cid)).map((x) => x.student_id);
    const stu = en.length ? await all(sb.from('students').select('id,admission_no,first_name,last_name,other_names').in('id', en.slice(0, 400)).order('last_name')) : [];
    const tr = Object.fromEntries(ok(await sb.from('term_reports').select('*').eq('term_id', tid).eq('class_id', cid)).map((x) => [x.student_id, x]));
    const locked = (id) => me.role === 'teacher' && tr[id] && ['submitted', 'approved'].includes(tr[id].status);
    if (!stu.length) { mount(box, html`<div class="card mut">No students enrolled in this class for this term.</div>`); return; }
    if (tab === 0) {
      mount(box, html`<div class="flex mb"><button class="btn" id="fill">Fill days present from the attendance register</button><span class="mut sm">Days school opened: ${T.days_open ?? 'not set (School settings → Terms)'}</span></div>
        <div class="tbl-wrap"><table><thead><tr><th>Student</th><th>Days present</th><th>Class teacher's comment</th>${me.role === 'admin' ? html`<th>Head's comment</th>` : ''}<th>Status</th></tr></thead><tbody>
        ${stu.map((s) => html`<tr><td>${sname(s)}</td><td><input type="number" min="0" max="${T.days_open ?? 366}" style="width:80px" data-dp="${s.id}" value="${tr[s.id] ? tr[s.id].days_present ?? '' : ''}" ${raw(locked(s.id) ? 'disabled' : '')}></td>
        <td><textarea rows="2" maxlength="300" data-tc="${s.id}" ${raw(locked(s.id) ? 'disabled' : '')}>${tr[s.id] ? tr[s.id].teacher_comment || '' : ''}</textarea></td>${me.role === 'admin' ? html`<td><textarea rows="2" maxlength="300" data-hc="${s.id}">${tr[s.id] ? tr[s.id].head_comment || '' : ''}</textarea></td>` : ''}<td>${badge(tr[s.id] ? tr[s.id].status : 'empty')}</td></tr>`)}</tbody></table></div>
        <p class="mt"><button class="btn" id="sd">Save draft</button> <button class="btn pri" id="sb">Save & submit</button></p>`);
      $('#fill', box).onclick = (e) => busy(e.target, async () => {
        const a = await all(sb.from('attendance').select('student_id,status,att_date').eq('class_id', cid).gte('att_date', T.starts_on || '1970-01-01').lte('att_date', T.ends_on || '2999-12-31'));
        const cnt = {}; a.forEach((x) => { if (['present', 'late'].includes(x.status)) cnt[x.student_id] = (cnt[x.student_id] || 0) + 1; });
        stu.forEach((s) => { const i = $(`[data-dp="${s.id}"]`); if (i && !i.disabled) i.value = cnt[s.id] || 0; }); toast('Filled from the register. Review and save.', 'ok'); });
      const save = async (status) => { const rows = stu.filter((s) => !locked(s.id)).map((s) => { const dp = $(`[data-dp="${s.id}"]`).value; const r = { school_id: me.school_id, term_id: tid, class_id: cid, student_id: s.id, days_present: dp === '' ? null : N(dp), days_open: T.days_open, teacher_comment: $(`[data-tc="${s.id}"]`).value.trim() || null, status };
          if (me.role === 'admin') r.head_comment = $(`[data-hc="${s.id}"]`).value.trim() || null; return r; });
        if (rows.some((r) => r.days_open != null && r.days_present != null && r.days_present > r.days_open)) throw new Error('Days present cannot be more than the days school opened'); ok(await sb.from('term_reports').upsert(rows, { onConflict: 'term_id,student_id' })); };
      $('#sd', box).onclick = (e) => busy(e.target, async () => { await save('draft'); toast('Saved', 'ok'); load(); }); $('#sb', box).onclick = (e) => busy(e.target, async () => { await save(me.role === 'admin' ? 'approved' : 'submitted'); toast('Submitted', 'ok'); load(); });
    } else {
      const tv = ok(await sb.from('trait_ratings').select('*').eq('term_id', tid).in('student_id', stu.map((s) => s.id).slice(0, 400))); const cur = {}; tv.forEach((x) => { cur[x.student_id + '|' + x.trait_id] = x.rating; });
      mount(box, html`<div class="tbl-wrap"><table><thead><tr><th>Student</th>${traits.map((x) => html`<th class="c" title="${x.kind}">${x.name}</th>`)}</tr></thead><tbody>${stu.map((s) => html`<tr><td>${sname(s)}</td>${traits.map((x) => html`<td class="c"><select data-tr="${s.id}|${x.id}" style="width:62px"><option value=""></option>${[5, 4, 3, 2, 1].map((n) => html`<option ${raw(cur[s.id + '|' + x.id] === n ? 'selected' : '')}>${n}</option>`)}</select></td>`)}</tr>`)}</tbody></table></div><p class="mut sm">5 = excellent, 1 = poor.</p><p><button class="btn pri" id="st">Save ratings</button></p>`);
      $('#st', box).onclick = (e) => busy(e.target, async () => { const up = [], del = [];
        box.querySelectorAll('[data-tr]').forEach((x) => { const [sid, trid] = x.dataset.tr.split('|'); const v = x.value === '' ? null : N(x.value); const had = cur[sid + '|' + trid]; if (v === null && had) del.push([sid, trid]); else if (v !== null && v !== had) up.push({ term_id: tid, student_id: sid, trait_id: trid, school_id: me.school_id, rating: v }); });
        if (up.length) ok(await sb.from('trait_ratings').upsert(up, { onConflict: 'term_id,student_id,trait_id' })); for (const [s, r] of del) ok(await sb.from('trait_ratings').delete().eq('term_id', tid).eq('student_id', s).eq('trait_id', r)); toast('Saved', 'ok'); load(); });
    }
  };
  $('#tm').onchange = load; $('#cl').onchange = load;
  tabs(t, ['Attendance & comments', 'Traits'], (i) => { tab = i; load(); });
});
