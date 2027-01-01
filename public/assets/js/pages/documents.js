import { boot, run, title } from '../layout.js';
import { ok, all, fileUrl } from '../core.js';
import { html, mount, raw, $, on, busy, toast, sname, cname, fdate, ordinal, esc } from '../ui.js';
import { loadRefs, classOptions, termOptions } from '../pick.js';
import { schoolHead, printHtml } from '../docs.js';

run(async () => {
  const { sb, me, main, school, term } = await boot({ page: 'documents', title: 'Documents', roles: ['admin', 'bursar', 'teacher'] });
  const refs = await loadRefs(sb, ['classes']); const cm = Object.fromEntries(refs.classes.map((c) => [c.id, cname(c)]));
  const head = await schoolHead(sb, school);
  const DOCS = { admission: 'Admission letter', leaving: 'Leaving / transfer certificate', reference: 'Character reference', clearance: 'Fee clearance certificate', id: 'Student ID cards (whole class)' };
  mount(main, html`${title('Documents & letters', 'Choose a class and student, pick a document, check the wording, then print.')}
    <div class="bar"><div><label>Document</label><select id="dc">${Object.entries(DOCS).map(([k, v]) => html`<option value="${k}">${v}</option>`)}</select></div><div><label>Class</label><select id="cl">${classOptions(refs.classes).map((o) => html`<option value="${o.v}">${o.t}</option>`)}</select></div><div id="stw"><label>Student</label><select id="st"></select></div></div><div id="pv"></div>`);
  let stu = [];
  const loadStu = async () => { stu = ok(await sb.from('students').select('*').eq('class_id', $('#cl').value).eq('status', 'active').is('deleted_at', null).order('last_name')); $('#st').innerHTML = stu.map((s) => `<option value="${esc(s.id)}">${esc(sname(s))}</option>`).join(''); };
  const term_ = term ? `${term.session} Term ${term.term}` : '';
  const text = (k, s) => ({
    admission: `Dear Parent/Guardian,\n\nWe are pleased to inform you that ${sname(s)} has been offered admission into ${cm[s.class_id] || ''} at ${school.name} with admission number ${s.admission_no}.\n\nPlease complete registration and pay the required fees before resumption.\n\nWelcome to our school family.`,
    leaving: `This is to certify that ${sname(s)} (Admission No. ${s.admission_no}) was a student of ${school.name}, last in ${cm[s.class_id] || ''}, and has left the school in good standing.\n\nWe wish ${s.gender === 'Female' ? 'her' : 'him'} every success.`,
    reference: `To whom it may concern,\n\n${sname(s)} (Admission No. ${s.admission_no}) is a student of this school in ${cm[s.class_id] || ''}. To the best of our knowledge ${s.gender === 'Female' ? 'she' : 'he'} is of good character and conduct.\n\nThis letter is issued on request.`,
    clearance: `This is to certify that ${sname(s)} (Admission No. ${s.admission_no}) of ${cm[s.class_id] || ''} has paid all school fees owed up to ${term_} and is cleared.`,
  }[k]);
  const draw = async () => {
    const k = $('#dc').value; $('#stw').classList.toggle('hide', k === 'id'); const pv = $('#pv');
    if (k === 'id') { mount(pv, html`<p><button class="btn pri" id="go">Print ID cards for ${cm[$('#cl').value]} (${stu.length})</button></p>`); $('#go').onclick = (e) => busy(e.target, async () => {
      const cards = []; for (const s of stu) { const ph = await fileUrl(sb, s.photo_path); cards.push(html`<div style="display:inline-block;width:86mm;height:54mm;border:1px solid #000;margin:3mm;padding:3mm;vertical-align:top;font-size:10pt;break-inside:avoid"><b>${school.name}</b><div style="display:flex;gap:8px;margin-top:4px">${ph ? html`<img src="${ph}" alt="" style="width:22mm;height:26mm;object-fit:cover">` : html`<div style="width:22mm;height:26mm;border:1px dashed #888"></div>`}<div><b>${sname(s)}</b><br>Adm: ${s.admission_no}<br>Class: ${cm[s.class_id] || ''}<br>${s.gender || ''}</div></div><div style="margin-top:6px;font-size:8pt">Session ${term ? term.session : ''} · If found return to the school.</div></div>`); }
      printHtml(html`${cards}`); }); return; }
    const s = stu.find((x) => x.id === $('#st').value); if (!s) { mount(pv, html`<div class="card mut">No students.</div>`); return; }
    if (k === 'clearance') { const b = ok(await sb.from('v_student_balances').select('balance').eq('student_id', s.id).maybeSingle()); if (!b || b.balance > 0) { mount(pv, html`<div class="alert bad">${sname(s)} still owes fees, so a clearance certificate cannot be issued.</div>`); return; } }
    mount(pv, html`<div class="card"><label>Wording (you can edit before printing)</label><textarea id="tx" style="min-height:180px">${text(k, s)}</textarea><p class="mt"><button class="btn pri" id="go">Print</button></p></div>`);
    $('#go').onclick = () => printHtml(html`<div class="doc">${head}<p>${fdate(new Date().toISOString().slice(0, 10))}</p><h2 style="text-align:center">${DOCS[k].toUpperCase()}</h2>${$('#tx').value.split('\n').map((l) => html`<p>${l}</p>`)}<div class="sig"><div>Head of School</div><div>School stamp</div></div></div>`);
  };
  $('#cl').onchange = async () => { await loadStu(); draw(); }; $('#dc').onchange = draw; $('#st').onchange = draw; await loadStu(); await draw();
});
