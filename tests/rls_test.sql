-- Run after 00..08 on a fresh test database (with tests/stub_supabase.sql). Raises an error on the first failed check.
\set ON_ERROR_STOP on
set client_min_messages = warning;
create schema if not exists t;
create or replace function t.as_user(u uuid, aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'aal', aal, 'role', 'authenticated')::text, false);
  execute 'set role authenticated';
end $$;
create or replace function t.fails(sql text, label text) returns void language plpgsql as $$
declare n int;
begin
  begin execute sql; get diagnostics n = row_count; if n = 0 then return; end if; exception when others then return; end;
  raise exception 'EXPECTED FAILURE BUT SUCCEEDED: %', label;
end $$;
create or replace function t.eq(a anyelement, b anyelement, label text) returns void language plpgsql as $$
begin if a is distinct from b then raise exception 'CHECK FAILED: % (got %, expected %)', label, a, b; end if; end $$;
grant usage on schema t to authenticated; grant execute on all functions in schema t to authenticated;

-- ---- fixtures (as superuser) ----
truncate public.audit_log;
do $$ declare s1 uuid; s2 uuid; c1 uuid; c2 uuid; sub1 uuid; sub2 uuid; fam uuid; st1 uuid; st2 uuid; st3 uuid; tm uuid; begin
  insert into auth.users (id, email) values
   ('00000000-0000-0000-0000-0000000000a1','admin1@x.t'),('00000000-0000-0000-0000-0000000000b1','bursar1@x.t'),('00000000-0000-0000-0000-0000000000c1','teacher1@x.t'),
   ('00000000-0000-0000-0000-0000000000d1','parent1@x.t'),('00000000-0000-0000-0000-0000000000a2','admin2@x.t'),('00000000-0000-0000-0000-0000000000d2','parent2@x.t'),
   ('00000000-0000-0000-0000-0000000000e1','student1@x.t'),('00000000-0000-0000-0000-0000000000f1','owner@x.t'),('00000000-0000-0000-0000-0000000000c2','teacher2@x.t') on conflict do nothing;
  insert into public.schools (id, name) values ('10000000-0000-0000-0000-000000000001','School One'),('10000000-0000-0000-0000-000000000002','School Two');
  perform public.bootstrap_school('10000000-0000-0000-0000-000000000001'); perform public.bootstrap_school('10000000-0000-0000-0000-000000000002');
  insert into public.profiles (id, school_id, role, full_name, email) values
   ('00000000-0000-0000-0000-0000000000a1','10000000-0000-0000-0000-000000000001','admin','Admin One','admin1@x.t'),
   ('00000000-0000-0000-0000-0000000000b1','10000000-0000-0000-0000-000000000001','bursar','Bursar One','bursar1@x.t'),
   ('00000000-0000-0000-0000-0000000000c1','10000000-0000-0000-0000-000000000001','teacher','Teacher One','teacher1@x.t'),
   ('00000000-0000-0000-0000-0000000000c2','10000000-0000-0000-0000-000000000001','teacher','Teacher Two','teacher2@x.t'),
   ('00000000-0000-0000-0000-0000000000d1','10000000-0000-0000-0000-000000000001','parent','Parent One','parent1@x.t'),
   ('00000000-0000-0000-0000-0000000000e1','10000000-0000-0000-0000-000000000001','student','Student One','student1@x.t'),
   ('00000000-0000-0000-0000-0000000000a2','10000000-0000-0000-0000-000000000002','admin','Admin Two','admin2@x.t'),
   ('00000000-0000-0000-0000-0000000000d2','10000000-0000-0000-0000-000000000002','parent','Parent Two','parent2@x.t');
  insert into public.profiles (id, role, full_name, email) values ('00000000-0000-0000-0000-0000000000f1','owner','The Owner','owner@x.t');
  s1 := '10000000-0000-0000-0000-000000000001'; s2 := '10000000-0000-0000-0000-000000000002';
  insert into public.classes (id, school_id, name) values ('20000000-0000-0000-0000-000000000001', s1, 'JSS1'), ('20000000-0000-0000-0000-000000000002', s2, 'JSS1');
  c1 := '20000000-0000-0000-0000-000000000001'; c2 := '20000000-0000-0000-0000-000000000002';
  insert into public.subjects (id, school_id, name) values ('30000000-0000-0000-0000-000000000001', s1, 'Maths'), ('30000000-0000-0000-0000-000000000002', s1, 'English'), ('30000000-0000-0000-0000-000000000003', s2, 'Maths');
  sub1 := '30000000-0000-0000-0000-000000000001'; sub2 := '30000000-0000-0000-0000-000000000002';
  insert into public.class_subjects (class_id, subject_id, school_id) values (c1, sub1, s1), (c1, sub2, s1);
  insert into public.teaching_assignments (school_id, teacher_id, class_id, subject_id) values (s1, '00000000-0000-0000-0000-0000000000c1', c1, sub1);
  insert into public.class_teachers (class_id, teacher_id, school_id) values (c1, '00000000-0000-0000-0000-0000000000c1', s1);
  insert into public.academic_terms (id, school_id, session, term, is_current) values ('40000000-0000-0000-0000-000000000001', s1, '2026/2027', 1, true), ('40000000-0000-0000-0000-000000000002', s2, '2026/2027', 1, true);
  insert into public.families (id, school_id, code, family_name) values ('50000000-0000-0000-0000-000000000001', s1, 'F1', 'Okoro'), ('50000000-0000-0000-0000-000000000002', s2, 'F2', 'Bello');
  insert into public.students (id, school_id, admission_no, first_name, last_name, class_id, family_id, user_id) values
   ('60000000-0000-0000-0000-000000000001', s1, 'A1', 'Ada', 'Okoro', c1, '50000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1'),
   ('60000000-0000-0000-0000-000000000002', s1, 'A2', 'Bola', 'Okoro', c1, '50000000-0000-0000-0000-000000000001', null),
   ('60000000-0000-0000-0000-000000000003', s1, 'A3', 'Chi', 'Eze', c1, null, null),
   ('60000000-0000-0000-0000-000000000009', s2, 'B1', 'Dayo', 'Bello', c2, '50000000-0000-0000-0000-000000000002', null);
  insert into public.student_subjects (student_id, subject_id, school_id) select id, sub1, s1 from public.students where school_id = s1;
  insert into public.student_subjects (student_id, subject_id, school_id) select id, sub2, s1 from public.students where school_id = s1;
  insert into public.parent_students (parent_id, student_id, school_id) values ('00000000-0000-0000-0000-0000000000d1','60000000-0000-0000-0000-000000000001', s1), ('00000000-0000-0000-0000-0000000000d1','60000000-0000-0000-0000-000000000002', s1),
    ('00000000-0000-0000-0000-0000000000d2','60000000-0000-0000-0000-000000000009', s2);
  insert into public.fee_amounts (fee_item_id, class_id, school_id, amount) select id, c1, s1, 100000 from public.fee_items where school_id = s1 and name = 'Tuition';
  insert into public.fee_items (school_id, name, compulsory) values (s1, 'Uniform', true);
  insert into public.fee_amounts (fee_item_id, class_id, school_id, amount) select id, c1, s1, 20000 from public.fee_items where school_id = s1 and name = 'Uniform';
end $$;

-- ---- 1. isolation between schools ----
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.eq((select count(*) from public.students)::int, 3, 'admin1 sees only school 1 students');
select t.eq((select count(*) from public.classes)::int, 1, 'admin1 sees only own classes');
select t.eq((select count(*) from public.schools)::int, 1, 'admin1 sees own school only');
select t.fails($$insert into public.students (school_id, admission_no, first_name, last_name) values ('10000000-0000-0000-0000-000000000002','Z9','X','Y')$$, 'admin1 cannot insert into school 2');
select t.fails($$update public.schools set active = false where id = '10000000-0000-0000-0000-000000000001'$$, 'admin cannot switch school off');
select t.fails($$update public.profiles set role = 'owner' where id = '00000000-0000-0000-0000-0000000000a1'$$, 'admin cannot make self owner');
select t.fails($$delete from public.students where id = '60000000-0000-0000-0000-000000000003'$$, 'no hard delete');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000a2');
select t.eq((select count(*) from public.students)::int, 1, 'admin2 sees 1 student');
reset role;

-- ---- 2. parents ----
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.eq((select count(*) from public.students)::int, 2, 'parent1 sees only own 2 children');
select t.eq((select count(*) from public.profiles)::int, 1, 'parent sees only self in profiles');
select t.eq((select count(*) from public.audit_log)::int, 0, 'parent cannot read audit');
select t.fails($$update public.students set first_name = 'Hack' where id = '60000000-0000-0000-0000-000000000001'$$, 'parent cannot update student');
select t.eq((select count(*) from public.cbt_answer_keys)::int, 0, 'parent sees no answer keys');
select t.fails($$insert into public.payments (school_id, student_id, amount, receipt_no) values ('10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001', 1, 'X')$$, 'parent cannot insert payment');
select t.fails($$select public.record_payment('60000000-0000-0000-0000-000000000001', 10)$$, 'parent cannot call record_payment');
reset role;

-- ---- 3. billing, discount, payments ----
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.fails($$insert into public.bills (school_id, student_id, term_id, class_id, bill_no) values ('10000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','HAND')$$, 'bills cannot be inserted directly');
select public.create_bill('60000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', 20000, 'Staff child');
select t.eq((select net from public.v_bill_status where student_id = '60000000-0000-0000-0000-000000000001'), 100000::numeric, 'discount applies: 120000 - 20000');
select t.fails($$select public.create_bill('60000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001')$$, 'second open bill for same term refused');
select t.fails($$select public.set_bill_discount((select id from public.bills limit 1), 999999, 'too big')$$, 'discount cannot exceed total');
select t.fails($$update public.bill_items set amount = 1$$, 'bill items cannot be edited directly');
select public.set_opening_balance('60000000-0000-0000-0000-000000000003', 5000, 'previous debt');
select public.record_payment('60000000-0000-0000-0000-000000000001', 40000, 'cash');
select t.eq((select balance from public.v_student_balances where student_id = '60000000-0000-0000-0000-000000000001'), 60000::numeric, 'balance after payment');
select t.fails($$select public.record_payment('60000000-0000-0000-0000-000000000001', 70000, 'cash')$$, 'overpayment refused');
select t.fails($$select public.record_payment('60000000-0000-0000-0000-000000000001', 100, 'transfer')$$, 'transfer needs reference');
select t.fails($$update public.payments set amount = 1$$, 'payment amount immutable');
select t.fails($$delete from public.payments$$, 'payments cannot be deleted');
select t.fails($$select public.void_payment((select id from public.payments limit 1), '')$$, 'void needs reason');
select t.fails($$select public.write_off_debt('60000000-0000-0000-0000-000000000003', 100, 'long enough reason')$$, 'bursar cannot write off');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.eq((select count(*) from public.payments)::int, 1, 'parent sees own child payment');
select t.eq((select count(*) from public.bills)::int, 1, 'parent sees own bill');
select t.eq((select count(*) from public.opening_balances)::int, 0, 'parent sees no other opening balances');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.write_off_debt('60000000-0000-0000-0000-000000000003', 1000, 'Hardship case approved');
select t.eq((select balance from public.v_student_balances where student_id = '60000000-0000-0000-0000-000000000003'), 4000::numeric, 'write-off reduces balance');
select public.void_payment((select id from public.payments limit 1), 'Wrong student');
select t.eq((select balance from public.v_student_balances where student_id = '60000000-0000-0000-0000-000000000001'), 100000::numeric, 'void restores balance');
-- family payment across two children
select public.create_bill('60000000-0000-0000-0000-000000000002','40000000-0000-0000-0000-000000000001');
select public.record_family_payment('50000000-0000-0000-0000-000000000001', 150000, 'transfer', 'REF-1');
select t.eq((select sum(balance) from public.v_student_balances where family_id = '50000000-0000-0000-0000-000000000001'), 70000::numeric, 'family payment allocated (220000-150000)');
reset role;

-- ---- 4. scores workflow ----
select t.as_user('00000000-0000-0000-0000-0000000000c1');
insert into public.scores (school_id, term_id, class_id, subject_id, student_id, ca1, ca2, exam, status) values
 ('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000001', 15, 18, 50, 'draft');
select t.fails($$insert into public.scores (school_id, term_id, class_id, subject_id, student_id, ca1) values ('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','60000000-0000-0000-0000-000000000002', 25)$$, 'ca1 above max refused');
select t.fails($$insert into public.scores (school_id, term_id, class_id, subject_id, student_id, ca1) values ('10000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','60000000-0000-0000-0000-000000000002', 5)$$, 'teacher cannot enter a subject they do not teach');
select t.fails($$update public.scores set status = 'approved'$$, 'teacher cannot approve');
select public.submit_scores('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
select t.fails($$update public.scores set ca1 = 20$$, 'submitted scores locked for teacher');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000c2');
select t.eq((select count(*) from public.scores)::int, 0, 'other teacher sees no scores');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.eq((select count(*) from public.scores)::int, 0, 'parent sees nothing before approval/publication');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select public.approve_scores('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001');
select public.publish_results('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001');
select t.eq((select count(*) from public.report_publications)::int, 1, 'published');
select t.eq((select total from public.class_results('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001') where admission_no = 'A1'), 83::numeric, 'class result total');
select t.eq((select average from public.class_results('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001') where admission_no = 'A1'), 41.5::numeric, 'average divides by 2 subjects offered');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000d1');
select t.eq((select count(*) from public.scores)::int, 1, 'parent sees published approved score');
select t.eq((public.student_report('60000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001') -> 'total')::numeric, 83::numeric, 'report total');
select t.fails($$select public.student_report('60000000-0000-0000-0000-000000000009','40000000-0000-0000-0000-000000000002')$$, 'parent cannot open another school child report');
select t.fails($$select * from public.class_results('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001')$$, 'parent cannot run class results');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000a2');
select t.fails($$select public.student_report('60000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001')$$, 'admin2 cannot open school1 report');
select t.eq(public.return_scores('40000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','hack'), 0, 'x-school return changes nothing');
reset role;

-- ---- 5. CBT ----
select t.as_user('00000000-0000-0000-0000-0000000000c1');
insert into public.cbt_exams (id, school_id, title, class_id, subject_id, term_id, duration_min, created_by) values
 ('70000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Maths quiz','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001', 10, '00000000-0000-0000-0000-0000000000c1');
insert into public.cbt_questions (id, exam_id, school_id, qtype, body, options, marks) values
 ('71000000-0000-0000-0000-000000000001','70000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','mcq','2+2?','["3","4","5"]',2),
 ('71000000-0000-0000-0000-000000000002','70000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','short','Capital of Nigeria?','[]',3);
insert into public.cbt_answer_keys (question_id, school_id, answer) values
 ('71000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','1'),('71000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','["Abuja"]');
select public.cbt_publish('70000000-0000-0000-0000-000000000001');
select t.fails($$insert into public.cbt_questions (exam_id, school_id, body) values ('70000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','late')$$, 'no new questions after publish');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000e1');
select t.eq((select count(*) from public.cbt_answer_keys)::int, 0, 'student cannot read answer keys');
select t.eq((select count(*) from public.cbt_questions)::int, 0, 'student cannot read questions directly');
select t.eq(jsonb_array_length(public.cbt_my_exams()), 1, 'student sees the exam');
create temp table att as select public.cbt_start('70000000-0000-0000-0000-000000000001') p;
grant all on att to authenticated;
select t.eq(jsonb_array_length((select p -> 'questions' from att)), 2, 'questions delivered');
select t.eq(((select p -> 'questions' -> 0 ? 'answer' from att)), true, 'payload has answer slot only');
select t.eq(((select (p -> 'questions' -> 0) ? 'key' from att)), false, 'no key in payload');
select public.cbt_save_answer(((select p ->> 'attempt_id' from att))::uuid, '71000000-0000-0000-0000-000000000001', '1');
select public.cbt_save_answer(((select p ->> 'attempt_id' from att))::uuid, '71000000-0000-0000-0000-000000000002', '"abuja "');
select t.eq((public.cbt_submit(((select p ->> 'attempt_id' from att))::uuid) ->> 'score')::numeric, 5::numeric, 'graded 5/5');
select t.fails($$select public.cbt_start('70000000-0000-0000-0000-000000000001')$$, 'second attempt refused (max 1)');
select t.fails($$select public.cbt_save_answer((select id from public.cbt_attempts limit 1), '71000000-0000-0000-0000-000000000001', '0')$$, 'cannot change answers after submit');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000c1');
select t.eq(public.cbt_push_to_scores('70000000-0000-0000-0000-000000000001', 'ca1'), 0, 'push skipped: scores for A1 are locked (approved)');
reset role;

-- ---- 6. owner, audit, lockout, rate limit ----
select t.as_user('00000000-0000-0000-0000-0000000000f1', 'aal1');
select t.eq((select count(*) from public.students)::int, 0, 'owner sees no student data');
select t.eq((select count(*) from public.schools)::int, 0, 'owner without aal2 sees nothing');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000f1', 'aal2');
select t.eq((select count(*) from public.schools)::int, 2, 'owner with aal2 sees schools');
select t.eq((select count(*) from public.students)::int, 0, 'owner never sees students');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.eq((select count(*) > 0 from public.audit_log), true, 'audit has rows');
select t.fails($$update public.audit_log set op = 'x'$$, 'audit immutable');
select t.fails($$delete from public.audit_log$$, 'audit cannot be deleted');
select t.fails($$select public.login_locked('a','b')$$, 'login helper not callable by users');
select t.fails($$select * from public.login_attempts$$, 'login_attempts not readable');
reset role;
do $$ begin for i in 1..5 loop perform public.login_record('victim@x.t', '1.2.3.4', false); end loop; end $$;
select t.eq(public.login_locked('victim@x.t', '9.9.9.9'), true, 'locked after 5 failures');
select public.login_record('victim@x.t', '1.2.3.4', true);
select t.eq(public.login_locked('victim@x.t', '9.9.9.9'), false, 'success clears the lock');
select t.eq((select count(*) from public.security_events where kind = 'login_lockout')::int, 1, 'lockout logged');

-- MFA enforcement
update public.schools set require_mfa = true where id = '10000000-0000-0000-0000-000000000001';
select t.as_user('00000000-0000-0000-0000-0000000000a1', 'aal1');
select t.eq((select count(*) from public.students)::int, 0, 'require_mfa: admin at aal1 sees nothing');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000a1', 'aal2');
select t.eq((select count(*) from public.students)::int, 3, 'require_mfa: admin at aal2 sees students');
reset role;
select 'ALL TESTS PASSED' as result;

-- ---- 7. importer functions ----
update public.schools set require_mfa = false;
select t.as_user('00000000-0000-0000-0000-0000000000a1');
select t.eq((public.import_payments('[{"student_id":"60000000-0000-0000-0000-000000000003","amount":500,"method":"cash","paid_on":"2025-01-05","receipt_no":"OLD-1"}]'::jsonb) ->> 'created')::int, 1, 'import payment');
select t.eq((public.import_payments('[{"student_id":"60000000-0000-0000-0000-000000000003","amount":500,"method":"cash","paid_on":"2025-01-05","receipt_no":"OLD-1"}]'::jsonb) ->> 'skipped')::int, 1, 'import payment is idempotent');
select t.eq((public.import_bills('[{"student_id":"60000000-0000-0000-0000-000000000003","term_id":"40000000-0000-0000-0000-000000000001","class_id":"20000000-0000-0000-0000-000000000001","bill_no":"OLDB-1","discount":99999999,"items":[{"name":"Tuition","amount":1000}]}]'::jsonb) ->> 'created')::int, 1, 'import bill');
select t.eq((select discount from public.bills where bill_no = 'OLDB-1'), 1000::numeric, 'imported discount capped at fees');
reset role;
select t.as_user('00000000-0000-0000-0000-0000000000b1');
select t.fails($$select public.import_bills('[]'::jsonb)$$, 'bursar cannot import');
reset role;
select 'IMPORT TESTS PASSED' as result;
