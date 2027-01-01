import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, on, modal, toast, cname, raw, printPage, tabs } from '../ui.js';
import { loadRefs, classOptions } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'timetable', title: 'Timetable', roles: ['admin', 'bursar', 'teacher'] });
  const refs = await loadRefs(sb, ['classes', 'subjects', 'teachers']); const admin = me.role === 'admin';
  const sm = Object.fromEntries(refs.subjects.map((s) => [s.id, s.name])), tm = Object.fromEntries(refs.teachers.map((t) => [t.id, t.full_name]));
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'], PERIODS = 9;
  mount(main, html`${title('Timetable', admin ? 'Click a box to set the subject and teacher for that period.' : '', html`<button class="btn" id="pr">Print</button>`)}<div class="bar"><div><label>Class</label><select id="cl">${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div></div><div id="g"></div>`);
  const load = async () => {
    const cid = $('#cl').value; const sl = ok(await sb.from('timetable_slots').select('*').eq('class_id', cid)); const m = {}; sl.forEach((x) => { m[x.weekday + '|' + x.period] = x; });
    mount($('#g'), html`<div class="tbl-wrap"><table><thead><tr><th>Period</th>${DAYS.map((d) => html`<th>${d}</th>`)}</tr></thead><tbody>${Array.from({ length: PERIODS }, (_, p) => html`<tr><th>${p + 1}</th>${DAYS.map((d, di) => { const s = m[(di + 1) + '|' + (p + 1)]; return html`<td ${raw(admin ? `data-cell="${di + 1}|${p + 1}" style="cursor:pointer"` : '')}>${s ? html`<b>${sm[s.subject_id] || s.label || ''}</b><div class="mut sm">${tm[s.teacher_id] || ''}</div>` : ''}</td>`; })}</tr>`)}</tbody></table></div>`);
    on($('#g'), 'click', '[data-cell]', async (e, td) => { const [wd, pd] = td.dataset.cell.split('|').map(Number); const cur = m[wd + '|' + pd] || {};
      const r = await modal({ title: `${DAYS[wd - 1]} · period ${pd}`, body: html`<div class="fg"><label>Subject</label><select id="sj"><option value=""></option>${refs.subjects.map((s) => html`<option value="${s.id}" ${raw(cur.subject_id === s.id ? 'selected' : '')}>${s.name}</option>`)}</select></div><div class="fg"><label>Teacher</label><select id="tc"><option value=""></option>${refs.teachers.map((t) => html`<option value="${t.id}" ${raw(cur.teacher_id === t.id ? 'selected' : '')}>${t.full_name}</option>`)}</select></div><div class="fg"><label>Or a label (Break, Assembly...)</label><input id="lb" maxlength="30" value="${cur.label || ''}"></div>`,
        buttons: [{ label: 'Cancel', value: false }, { label: 'Clear', value: 'clear', validate: async () => { if (cur.id) ok(await sb.from('timetable_slots').delete().eq('id', cur.id)); } },
          { label: 'Save', cls: 'pri', value: true, validate: async (d) => { const v = { class_id: cid, school_id: me.school_id, weekday: wd, period: pd, subject_id: $('#sj', d).value || null, teacher_id: $('#tc', d).value || null, label: $('#lb', d).value.trim() || null };
            if (!v.subject_id && !v.label) throw new Error('Choose a subject or type a label'); ok(await sb.from('timetable_slots').upsert(v, { onConflict: 'class_id,weekday,period' })); toast('Saved', 'ok'); } }] });
      if (r) await load(); });
  };
  $('#cl').onchange = load; $('#pr').onclick = printPage; await load();
});
