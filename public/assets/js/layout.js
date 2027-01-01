// Page shell: sign-in guard, role-based menu, top bar, idle sign-out.
import { client, ok } from './core.js';
import { html, mount, esc, raw, $, $$, toast, fail, setCurrency } from './ui.js';

// [label, page, roles, right?]  - the menu only SHOWS what a role may open; the database enforces it either way
const S = ['admin', 'bursar', 'teacher'], A = ['admin'], F = ['admin', 'bursar'], P = ['parent', 'student'];
export const NAV = [
  ['Dashboard', 'dashboard', [...S]],
  ['My portal', 'portal', ['parent', 'student']],
  ['Report cards', 'portal-results', P], ['Fees & receipts', 'portal-fees', ['parent']], ['Attendance', 'portal-attendance', P], ['My CBT exams', 'cbt-student', ['student']],
  ['School', null],
  ['Students', 'students', S, 'registrar|teach'], ['Families', 'families', F], ['Classes', 'classes', S], ['Subjects', 'subjects', S], ['Staff & users', 'staff', A], ['Admissions', 'admissions', S, 'registrar'], ['Promotion', 'promotion', A],
  ['Academics', null],
  ['Attendance', 'attendance', S], ['Scores', 'scores', ['admin', 'teacher']], ['Approvals', 'approvals', A], ['Report data', 'report-data', ['admin', 'teacher']], ['Results', 'results', ['admin', 'teacher']], ['Report cards', 'report-card', ['admin', 'teacher']], ['Timetable', 'timetable', S],
  ['Finance', null],
  ['Fee setup', 'fees', F], ['Bills', 'bills', F], ['Payments', 'payments', F], ['Debtors', 'debtors', F], ['Expenses', 'expenses', F], ['Payroll', 'payroll', F], ['Stock', 'stock', S, 'stock|finance'], ['Finance reports', 'finance-reports', F],
  ['CBT', null],
  ['CBT exams', 'cbt', S], ['CBT results', 'cbt-results', S],
  ['Communication', null],
  ['Announcements', 'announcements', [...S, ...P]], ['Calendar', 'calendar', [...S, ...P]], ['Send emails', 'messages', F], ['Complaints', 'complaints', ['admin', 'parent', 'student']],
  ['School life', null],
  ['Medical', 'medical', S, 'medical'], ['Discipline', 'discipline', S], ['Library', 'library', S, 'library'], ['Documents', 'documents', S],
  ['Administration', null],
  ['School settings', 'settings', A], ['Audit log', 'audit', A], ['Import EduKIT data', 'import', A], ['Export data', 'export', A], ['Trash', 'trash', A],
  ['Platform', null],
  ['Schools', 'owner', ['owner']],
  ['Account', null],
  ['Security & password', 'security', [...S, ...P, 'owner']],
];
const rightOk = (me, spec) => !spec || me.role === 'admin' || spec.split('|').some((r) => r === 'teach' ? me.role === 'teacher' : r === 'finance' ? me.role === 'bursar' : (me.rights || []).includes(r));
export const homeFor = (role) => (role === 'owner' ? 'owner.html' : role === 'parent' || role === 'student' ? 'portal.html' : 'dashboard.html');

let idleTimer;
function idleGuard(sb) {
  const reset = () => { clearTimeout(idleTimer); idleTimer = setTimeout(async () => { await sb.auth.signOut(); location.href = 'login.html?m=idle'; }, 30 * 60 * 1000); };
  ['click', 'keydown', 'mousemove', 'touchstart'].forEach((e) => document.addEventListener(e, reset, { passive: true })); reset();
}

export async function boot({ page, title, roles, public: isPublic = false }) {
  let sb;
  try { sb = await client(); } catch (e) { document.body.innerHTML = '<div class="pub"><div class="pubcard"><h1>Setup needed</h1><p>' + esc(e.message) + '</p></div></div>'; throw e; }
  if (isPublic) return { sb };
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('login.html?next=' + encodeURIComponent(location.pathname.split('/').pop() + location.search)); await new Promise(() => {}); }
  const r = await sb.rpc('whoami');
  const me = r.data;
  if (r.error || !me) { await sb.auth.signOut(); location.replace('login.html?m=noaccount'); await new Promise(() => {}); }
  if (me.blocked) { document.body.innerHTML = '<div class="pub"><div class="pubcard"><h1>Account switched off</h1><p>' + esc(me.blocked) + '</p></div></div>'; await new Promise(() => {}); }
  if (!me.mfa_ok && page !== 'security') { location.replace('security.html?need=mfa'); await new Promise(() => {}); }
  if (roles && !roles.includes(me.role)) { sessionStorage.setItem('denied', '1'); location.replace(homeFor(me.role)); await new Promise(() => {}); }
  setCurrency(me.school && me.school.currency);
  const school = me.school ? me.school.name : 'EduKIT Platform';
  const items = NAV.filter((n) => n[1] === null || (n[2].includes(me.role) && rightOk(me, n[3])));
  let navHtml = '', pendingHead = null;
  for (const n of items) {
    if (n[1] === null) { pendingHead = n[0]; continue; }
    if (pendingHead) { navHtml += `<h4>${esc(pendingHead)}</h4>`; pendingHead = null; }
    navHtml += `<a href="${n[1]}.html" class="${n[1] === page ? 'on' : ''}">${esc(n[0])}</a>`;
  }
  const t = me.term;
  const app = $('#app');
  mount(app, html`<div class="shell"><aside class="side" id="side"><div class="brand">${school}<small>${me.role === 'owner' ? 'Platform owner' : 'School management'}</small></div>${raw(navHtml)}</aside>
    <div class="main"><header class="top"><button class="btn menu" id="menu" aria-label="Menu">☰</button><div><b>${title}</b>${t ? html`<div class="mut sm">${t.session} · Term ${t.term}</div>` : ''}</div>
      <div class="who">${me.full_name}<div class="mut">${me.role}</div></div><button class="btn sm" id="out">Sign out</button></header>
      <main class="page" id="page"></main></div></div>`);
  $('#menu').onclick = () => $('#side').classList.toggle('open');
  $('#out').onclick = async () => { await sb.auth.signOut(); location.href = 'login.html'; };
  if (sessionStorage.getItem('denied')) { sessionStorage.removeItem('denied'); toast('You do not have access to that page.', 'bad'); }
  idleGuard(sb);
  const main = $('#page');
  if (me.school && me.role === 'admin' && !me.school.require_mfa && page === 'dashboard') main.dataset.mfaNag = '1';
  return { sb, me, main, term: t, school: me.school };
}

// run a page's main function and show any error on the page itself
export function run(fn) { fn().catch((e) => { console.error(e); const m = $('#page'); if (m) mount(m, html`<div class="alert bad">${e.message || e}</div>`); }); }
export const title = (t, sub, actions) => html`<div class="flex sp mb"><div><h1>${t}</h1>${sub ? html`<div class="mut">${sub}</div>` : ''}</div><div class="flex noprint">${actions || ''}</div></div>`;
