// printable documents: letterhead, receipt, print helper
import { fileUrl } from './core.js';
import { html, raw, money, fdate, esc, sname } from './ui.js';

export async function schoolHead(sb, school) {
  const logo = await fileUrl(sb, school.logo_path);
  return html`<div class="hd">${logo ? html`<img src="${logo}" alt="">` : ''}<div><h2>${school.name}</h2><div class="sm">${school.address || ''}</div><div class="sm">${[school.phone, school.email].filter(Boolean).join(' · ')}</div>${school.motto ? html`<div class="sm"><i>${school.motto}</i></div>` : ''}</div></div>`;
}
export function printHtml(safe) {
  let pa = document.getElementById('pa'); if (!pa) { pa = document.createElement('div'); pa.id = 'pa'; document.body.appendChild(pa); }
  pa.innerHTML = safe.s !== undefined ? safe.s : esc(safe);
  document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); pa.innerHTML = ''; window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done); setTimeout(() => window.print(), 50);
}
// pay = payments row, stu = student row, className, balance (after this payment), by = name, head = schoolHead(...)
export function receiptHtml({ head, pay, stu, className, balance, by, bill }) {
  return html`<div class="doc">${head}<h2 style="text-align:center">OFFICIAL RECEIPT ${pay.status === 'void' ? html`<span style="color:#c00">(VOID)</span>` : ''}</h2>
    <table><tr><th>Receipt no.</th><td>${pay.receipt_no}</td><th>Date</th><td>${fdate(pay.paid_on)}</td></tr>
    <tr><th>Student</th><td>${sname(stu)}</td><th>Admission no.</th><td>${stu.admission_no}</td></tr>
    <tr><th>Class</th><td>${className || ''}</td><th>Payment method</th><td>${pay.method}${pay.reference ? ' · ' + pay.reference : ''}</td></tr>
    ${bill ? html`<tr><th>Bill</th><td colspan="3">${bill}</td></tr>` : ''}
    <tr><th>Amount received</th><td colspan="3"><b style="font-size:1.2em">${money(pay.amount)}</b></td></tr>
    <tr><th>Balance after this payment</th><td colspan="3">${money(balance)}</td></tr></table>
    <div class="sig"><div>Received by: ${by || ''}</div><div>Parent / Guardian</div></div><p class="sm c mut">Thank you. Keep this receipt safe.</p></div>`;
}

// ---- report card (used by staff and by the parent portal) ----
import { ordinal } from './ui.js';
export async function reportCardHtml(sb, rep) {
  const sc = rep.school, st = rep.student, tm = rep.term;
  const [logo, photo] = await Promise.all([fileUrl(sb, sc.logo_path), fileUrl(sb, st.photo_path)]);
  const traits = (k) => rep.traits.filter((t) => t.kind === k);
  const tr = (list) => (list.length ? html`<table><thead><tr><th>Trait</th><th>Rating (1-5)</th></tr></thead><tbody>${list.map((t) => html`<tr><td>${t.name}</td><td class="c">${t.rating}</td></tr>`)}</tbody></table>` : html`<p class="mut sm">Not rated.</p>`);
  const days = rep.attendance;
  return html`<div class="doc pb"><div class="hd">${logo ? html`<img src="${logo}" alt="">` : ''}<div class="grow"><h2>${sc.name}</h2><div class="sm">${sc.address || ''}</div><div class="sm">${[sc.phone, sc.email].filter(Boolean).join(' · ')}</div>${sc.motto ? html`<div class="sm"><i>${sc.motto}</i></div>` : ''}</div>${photo ? html`<img src="${photo}" alt="" style="height:80px">` : ''}</div>
    <h2 style="text-align:center;margin:6px 0">TERMLY REPORT CARD — ${tm.session} · ${ordinal(tm.term)} Term</h2>
    <table><tr><th>Name</th><td>${st.name}</td><th>Admission no.</th><td>${st.admission_no}</td></tr><tr><th>Class</th><td>${rep.class || ''}</td><th>Gender</th><td>${st.gender || ''}</td></tr>
    <tr><th>Position in class</th><td>${rep.position ? ordinal(rep.position) + ' of ' + rep.class_size : ''}</td><th>Average</th><td>${rep.average} (${rep.grade || ''})</td></tr>
    <tr><th>Days present</th><td>${days.present ?? ''} of ${days.open ?? ''}</td><th>Next term begins</th><td>${tm.next_term_begins ? fdate(tm.next_term_begins) : ''}</td></tr></table>
    <table class="mt"><thead><tr><th>Subject</th><th>CA1 (${sc.ca1_max})</th><th>CA2 (${sc.ca2_max})</th><th>Exam (${sc.exam_max})</th><th>Total (100)</th><th>Grade</th><th>Remark</th><th>Class avg</th><th>Highest</th><th>Lowest</th><th>Pos.</th></tr></thead><tbody>
    ${rep.subjects.map((s) => html`<tr><td>${s.subject}</td><td class="c">${s.ca1 ?? ''}</td><td class="c">${s.ca2 ?? ''}</td><td class="c">${s.exam ?? ''}</td><td class="c"><b>${s.total}</b></td><td class="c">${s.grade || ''}</td><td>${s.remark || ''}</td><td class="c">${s.class_avg ?? ''}</td><td class="c">${s.highest ?? ''}</td><td class="c">${s.lowest ?? ''}</td><td class="c">${s.position ? ordinal(s.position) : ''}</td></tr>`)}
    </tbody><tfoot><tr><th colspan="4">Total score (${rep.subjects_offered} subjects offered)</th><th class="c">${rep.total}</th><th colspan="6"></th></tr></tfoot></table>
    <div class="grid g2 mt"><div><b>Affective domain</b>${tr(traits('affective'))}</div><div><b>Psychomotor domain</b>${tr(traits('psychomotor'))}</div></div>
    <p class="sm mt"><b>Grade key:</b> ${rep.grade_scale.map((g) => g.grade + ' (' + g.min + '+, ' + g.remark + ')').join(' · ')}</p>
    <table class="mt"><tr><th style="width:150px">Class teacher's comment</th><td>${rep.comments.teacher || ''}</td></tr><tr><th>Head's comment</th><td>${rep.comments.head || ''}</td></tr></table>
    <div class="sig"><div>Class teacher</div><div>Head of school</div><div>Parent / Guardian</div></div></div>`;
}
