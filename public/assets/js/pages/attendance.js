import { boot, run, title } from '../layout.js';
import { ok, all } from '../core.js';
import { html, mount, $, on, table, busy, toast, badge, sname, cname, today, tabs, fdate, money, raw } from '../ui.js';
import { loadRefs, classOptions } from '../pick.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'attendance', title: 'Attendance', roles: ['admin', 'bursar', 'teacher'] });
  const refs = await loadRefs(sb, ['classes']);
  let mine = refs.classes;
  if (me.role === 'teacher') { const ct = ok(await sb.from('class_teachers').select('class_id').eq('teacher_id', me.id)).map((x) => x.class_id); mine = refs.classes.filter((c) => ct.includes(c.id)); }
  if (!mine.length) { mount(main, html`${title('Attendance')}<div class="alert info">${me.role === 'teacher' ? 'You are not a class teacher of any class. The admin can assign you under Classes → Subjects & teachers.' : 'No classes yet.'}</div>`); return; }
  const canMark = ['admin', 'teacher'].includes(me.role);
  mount(main, html`${title('Attendance register', 'Mark each school day. Class teachers mark their own class.')}<div class="bar"><div><label>Class</label><select id="cl">${classOptions(mine).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><div><label>Date</label><input type="date" id="dt" value="${today()}" max="${today()}"></div></div><div id="l"></div>`);
  const load = async () => {
    const cls = $('#cl').value, dt = $('#dt').value;
    const stu = ok(await sb.from('students').select('id,admission_no,first_name,last_name,other_names').eq('class_id', cls).eq('status', 'active').is('deleted_at', null).order('last_name'));
    const ex = ok(await sb.from('attendance').select('student_id,status').eq('class_id', cls).eq('att_date', dt)); const cur = Object.fromEntries(ex.map((x) => [x.student_id, x.status]));
    const S = [['present', 'Present'], ['absent', 'Absent'], ['late', 'Late'], ['excused', 'Excused']];
    mount($('#l'), html`${new Date(dt).getDay() % 6 === 0 ? html`<div class="alert warn">${fdate(dt)} is a weekend.</div>` : ''}${stu.length ? html`<div class="tbl-wrap"><table><thead><tr><th>#</th><th>Student</th>${S.map(([, t]) => html`<th class="c">${t}</th>`)}</tr></thead><tbody>
      ${stu.map((s, i) => html`<tr><td>${i + 1}</td><td>${sname(s)}<div class="mut sm">${s.admission_no}</div></td>${S.map(([v]) => html`<td class="c"><input type="radio" name="a_${s.id}" value="${v}" ${raw((cur[s.id] || 'present') === v ? 'checked' : '')} ${raw(canMark ? '' : 'disabled')}></td>`)}</tr>`)}</tbody></table></div>
      ${canMark ? html`<p class="mt"><button class="btn pri" id="sv">Save attendance</button> <span class="mut sm">${ex.length ? 'Already saved for this day - saving again updates it.' : 'Not yet marked.'}</span></p>` : ''}` : html`<div class="card mut">No active students in this class.</div>`}`);
    const sv = $('#sv'); if (sv) sv.onclick = () => busy(sv, async () => {
      const rows = stu.map((s) => ({ school_id: me.school_id, student_id: s.id, class_id: cls, att_date: dt, status: (document.querySelector(`input[name="a_${s.id}"]:checked`) || {}).value || 'present', marked_by: me.id }));
      ok(await sb.from('attendance').upsert(rows, { onConflict: 'student_id,att_date' })); toast('Attendance saved', 'ok'); await load(); });
  };
  $('#cl').onchange = load; $('#dt').onchange = load; await load();
});
