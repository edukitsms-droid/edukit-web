// Loads every page in a real browser with a FAKE Supabase client and checks for JavaScript errors.
// (It cannot test real data rules - those are tested in rls_test.sql.)
const { chromium } = require('/home/claude/.npm-global/lib/node_modules/playwright');
const BASE = 'http://127.0.0.1:8099';
const ISO = '2026-09-14T08:00:00.000Z', D = '2026-09-14';
const U = { id: '11111111-1111-1111-1111-111111111111', school_id: '10000000-0000-0000-0000-000000000001', name: 'Sample', code: 'F1', arm: 'A', section: 'primary', level: 1, first_name: 'Ada', last_name: 'Okoro', other_names: '', full_name: 'Sample Person', email: 'a@b.co',
  admission_no: 'A1', class_id: '11111111-1111-1111-1111-111111111111', subject_id: '11111111-1111-1111-1111-111111111111', student_id: '11111111-1111-1111-1111-111111111111', family_id: '11111111-1111-1111-1111-111111111111', term_id: '11111111-1111-1111-1111-111111111111',
  status: 'active', gender: 'Male', role: 'teacher', rights: [], active: true, amount: 1000, balance: 500, gross: 1500, discount: 100, net: 1400, paid: 900, opening: 0, billed: 1400, written_off: 0, ca1: 10, ca2: 12, exam: 40, total: 62, min_score: 40, grade: 'C', remark: 'Good', kind: 'affective', sort: 1,
  session: '2026/2027', term: 1, is_current: true, created_at: ISO, deleted_at: ISO, at: ISO, paid_on: D, expense_date: D, att_date: D, starts_on: D, ends_on: D, visit_date: D, incident_date: D, moved_on: D, due_on: D, borrowed_on: D, publish_at: ISO, period: '2026-09', title: 'Sample title', body: 'Body', message: 'Msg', subject: 'Subj', description: 'Desc', category: 'Cat',
  method: 'cash', receipt_no: 'RCP/1', bill_no: 'BILL/1', bill_id: '11111111-1111-1111-1111-111111111111', reference: '', options: ['a', 'b'], qtype: 'mcq', marks: 2, qty: 3, unit: 'pcs', unit_cost: 1, unit_price: 2, selling_price: 5, reorder_level: 1, copies: 2, title_: 'x', duration_min: 30, max_attempts: 1, score: 5, total_marks: 10, started_at: ISO, submitted_at: ISO,
  compulsory: true, applies_to: 'all', frequency: 'termly', fee_item_id: '11111111-1111-1111-1111-111111111111', base_salary: 1000, gross_: 1, deductions: 0, table_name: 'students', op: 'UPDATE', row_id: '1', old_data: { a: 1 }, new_data: { a: 2 }, actor: '11111111-1111-1111-1111-111111111111', detail: {}, template: 'x', to_email: 'a@b.co', school_type: 'both', audience: 'all', child_first_name: 'Chi', child_last_name: 'Eze', parent_name: 'Par', parent_phone: '080', weekday: 1, period_: 1, label: 'Break', father_name: 'F', mother_name: 'M', family_name: 'Okoro', student_type: 'new', days_open: 60, days_present: 50, teacher_comment: 'ok', head_comment: 'good', rating: 4, trait_id: '11111111-1111-1111-1111-111111111111', return_reason: null, reason: 'r', requested_by: '11111111-1111-1111-1111-111111111111', response: null, complaint: 'c', treatment: 't', referred: false, parent_informed: true, action_taken: 'a', author: 'x', isbn: '1', shuffle_options: true, shuffle_questions: true, show_result: true, instructions: 'i', opens_at: null, closes_at: null, entered_by: '11111111-1111-1111-1111-111111111111', submitted_at_: ISO, subject_id_: 1,
  students: { first_name: 'Ada', last_name: 'Okoro', other_names: '', admission_no: 'A1' }, stock_items: { name: 'Shirt', unit: 'pcs' }, staff_pay: { full_name: 'Staff A', job_title: 'Teacher', bank_name: 'B', account_no: '1' }, profiles: { full_name: 'Sample Person' }, on_hand: 4, item_id: '11111111-1111-1111-1111-111111111111', present: 3, late: 1, absent: 0, excused: 0, total_: 1, bill_no_: 1, require_mfa: false, currency: 'NGN', ca1_max: 20, ca2_max: 20, exam_max: 60, logo_path: null, photo_path: null, settings: {}, user_id: null, expense_approval_limit: 0, next_term_begins: D, motto: 'm', address: 'addr', phone: '080', short_name: 'S' };
const REPORT = { school: { name: 'S', address: 'a', phone: 'p', email: 'e', motto: 'm', logo_path: null, ca1_max: 20, ca2_max: 20, exam_max: 60, settings: {} }, student: { id: 'x', name: 'Ada Okoro', admission_no: 'A1', gender: 'Male', photo_path: null }, class: 'JSS 1', term: { session: '2026/2027', term: 1, next_term_begins: D, days_open: 60, ends_on: D },
  subjects: [{ subject: 'Maths', ca1: 10, ca2: 12, exam: 40, total: 62, grade: 'B', remark: 'Good', class_avg: 55, highest: 80, lowest: 30, position: 2 }], total: 62, subjects_offered: 1, average: 62, position: 2, class_size: 20, grade: 'B', attendance: { present: 50, open: 60 }, comments: { teacher: 'ok', head: 'good' }, traits: [{ kind: 'affective', name: 'Punctuality', rating: 4 }], grade_scale: [{ min: 0, grade: 'F', remark: 'Fail' }] };
const rpcFor = (role) => ({
  whoami: { id: U.id, role, rights: ['registrar', 'stock', 'medical', 'cbt', 'library'], full_name: 'Test User', email: 'a@b.co', school_id: U.school_id, mfa_ok: true, aal: 'aal1', school: { id: U.school_id, name: 'Test School', short_name: 'TS', address: 'addr', phone: '080', email: 's@s.co', motto: 'm', logo_path: null, currency: 'NGN', ca1_max: 20, ca2_max: 20, exam_max: 60, require_mfa: false, settings: {} }, term: { id: U.id, session: '2026/2027', term: 1, is_current: true, days_open: 60 } },
  dashboard_stats: { students: 10, classes: 3, staff: 4, billed: 100, collected: 50, collected_today: 5, owed: 20, pending_expenses: 1, scores_waiting: 2, recalls_waiting: 1, applications_new: 1, complaints_open: 0, absent_today: 2 },
  class_results: [{ student_id: U.id, admission_no: 'A1', full_name: 'Ada Okoro', subjects_offered: 1, subjects_scored: 1, total: 62, average: 62, rank_pos: 1 }], student_report: REPORT, cbt_my_exams: [{ id: U.id, title: 'Quiz', subject: 'Maths', duration_min: 20, opens_at: null, closes_at: null, max_attempts: 1, attempts: 0, in_progress: false, best: null, total: 10 }],
  cbt_start: { attempt_id: 'att1', deadline: new Date(Date.now() + 600000).toISOString(), server_now: new Date().toISOString(), title: 'Quiz', instructions: 'Read', shuffle_options: true, questions: [{ id: 'q1', qtype: 'mcq', body: '2+2?', options: ['3', '4'], marks: 2, answer: null }, { id: 'q2', qtype: 'truefalse', body: 'True?', options: [], marks: 1, answer: null }, { id: 'q3', qtype: 'short', body: 'Capital?', options: [], marks: 1, answer: null }] },
  cbt_submit: { status: 'submitted', show_result: true, score: 3, total: 4 }, next_code: 'ADM/2026/00001', open_term: U.id, record_payment: 'RCP/1', rate_limit_me: null });
const stubModule = () => `
export function createClient(){
  const S = globalThis.__STUB;
  const rows = (t) => (S.tables[t] !== undefined ? S.tables[t] : [S.U, { ...S.U, id: '22222222-2222-2222-2222-222222222222' }]);
  const qb = (t) => { const b = { _t: t };
    ['select','eq','neq','in','is','not','gt','gte','lt','lte','order','limit','range','ilike','like','or','filter','match','insert','update','delete','upsert','contains'].forEach((m) => { b[m] = () => b; });
    b.single = () => Promise.resolve({ data: rows(t)[0] || null, error: null }); b.maybeSingle = b.single;
    b.then = (res, rej) => Promise.resolve({ data: rows(t), error: null, count: rows(t).length }).then(res, rej); return b; };
  const sess = { access_token: 'tok', refresh_token: 'r', user: { id: S.U.id } };
  return { from: qb, rpc: (n) => Promise.resolve({ data: S.rpc[n] === undefined ? null : S.rpc[n], error: null }),
    auth: { getSession: async () => ({ data: { session: sess } }), setSession: async () => ({ data: { session: sess }, error: null }), signOut: async () => ({}), updateUser: async () => ({ error: null }), resetPasswordForEmail: async () => ({}), refreshSession: async () => ({}),
      mfa: { listFactors: async () => ({ data: { totp: [] } }), enroll: async () => ({ data: { id: 'f', totp: { qr_code: 'data:image/svg+xml;base64,PHN2Zy8+', secret: 'ABC' } } }), challenge: async () => ({ data: { id: 'c' } }), verify: async () => ({ data: {} }), unenroll: async () => ({ data: {} }), getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal1' } }), challengeAndVerify: async () => ({ data: {} }) } },
    storage: { from: () => ({ createSignedUrl: async () => ({ data: { signedUrl: '' } }), upload: async () => ({ data: {} }) }) } };
}`;
const run = async () => {
  const fs = require('fs'); const pages = fs.readdirSync('/home/claude/web/public').filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
  const ROLE = { owner: ['owner', 'security'], parent: ['portal', 'portal-results', 'portal-fees', 'portal-attendance', 'complaints', 'announcements', 'calendar'], student: ['cbt-student', 'cbt-take', 'portal'] };
  const PUB = ['index', 'login', 'forgot-password', 'reset-password', 'apply', '404'];
  const b = await chromium.launch(); const results = []; let bad = 0;
  for (const pg of pages) {
    const role = Object.entries(ROLE).find(([, l]) => l.includes(pg) && !(pg === 'security' || pg === 'announcements' || pg === 'calendar' || pg === 'complaints' || pg === 'portal'))?.[0] || (pg === 'portal' ? 'parent' : 'admin');
    const ctx = await b.newContext(); const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message)); page.on('console', (m) => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errs.push('CONSOLE ' + m.text().slice(0, 200)); });
    await page.addInitScript(([s]) => { globalThis.__STUB = s; }, [{ U, tables: { }, rpc: rpcFor(role) }]);
    await page.route('**/@supabase/supabase-js@*/**', (r) => r.fulfill({ contentType: 'application/javascript', body: stubModule() }));
    await page.route('**/.netlify/functions/config', (r) => r.fulfill({ contentType: 'application/json', body: '{"url":"https://x.supabase.co","anon":"anon"}' }));
    await page.route('**/.netlify/functions/public-apply*', (r) => r.fulfill({ contentType: 'application/json', body: '{"name":"Test School","classes":["JSS 1"]}' }));
    const q = { 'student': '?id=' + U.id, 'cbt-edit': '?id=' + U.id, 'cbt-take': '?exam=' + U.id, 'apply': '?s=' + U.school_id, 'cbt-results': '?id=' + U.id }[pg] || '';
    try { await page.goto(`${BASE}/${pg}.html${q}`, { waitUntil: 'load' }); await page.waitForTimeout(PUB.includes(pg) ? 300 : 700);
      const txt = (await page.locator('body').innerText()).trim(); const alertBad = await page.locator('.alert.bad:not(.hide)').count();
      if (!PUB.includes(pg)) { if (txt.length < 20) errs.push('EMPTY PAGE'); if (alertBad) errs.push('ALERT: ' + (await page.locator('.alert.bad:not(.hide)').first().innerText()).slice(0, 160)); }
      // open an "add" dialog where one exists
      const add = page.locator('#add, #nw, #aq, #nm, #ns, #nt, #nr, #is').first(); if (await add.count() && await add.isVisible()) { await add.click(); await page.waitForTimeout(250); if (!(await page.locator('.ov').count())) errs.push('ADD BUTTON DID NOT OPEN A DIALOG'); }
    } catch (e) { errs.push('NAV ' + e.message); }
    results.push([pg, role, errs]); if (errs.length) bad++; await ctx.close();
  }
  await b.close();
  results.forEach(([p, r, e]) => console.log((e.length ? 'FAIL ' : 'ok   ') + p + ' (' + r + ')' + (e.length ? '\n      ' + e.join('\n      ') : '')));
  console.log(bad ? `\n${bad} page(s) with problems` : `\nALL ${pages.length} PAGES LOADED WITHOUT ERRORS`);
};
run();
