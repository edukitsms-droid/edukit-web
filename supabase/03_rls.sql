-- EduKIT Web  |  03_rls.sql
-- Row Level Security: the database itself decides who can see or change each row.
-- Even if someone steals the public (anon) key or edits the web pages, these rules still apply.
-- Rule of thumb: a user only ever reaches rows of THEIR OWN school; parents only reach THEIR OWN children;
-- money, scores and audit records can only be changed through checked functions (04_rpc.sql).

-- extra helper: children of a PARENT account only (students must not see fees)
create or replace function public.my_wards() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select student_id from public.parent_students where parent_id = auth.uid() and public.cur_role() = 'parent' $$;
create or replace function public.my_class_of_student() returns uuid language sql stable security definer set search_path = public, pg_temp as $$
  select class_id from public.students where user_id = auth.uid() and deleted_at is null limit 1 $$;

-- schools: admins may edit their school but never switch it on/off
create or replace function public.schools_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is not null and public.cur_role() <> 'owner' then
    if new.active <> old.active or new.id <> old.id then raise exception 'Only the platform owner can change this' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists schools_guard_trg on public.schools;
create trigger schools_guard_trg before update on public.schools for each row execute function public.schools_guard();

-- tiny policy builder (dropped at the end of the file)
create or replace function public._pol(t text, n text, c text, u text, w text default null) returns void language plpgsql as $$
begin
  execute format('drop policy if exists %I on public.%I', n, t);
  if c = 'insert' then execute format('create policy %I on public.%I for insert to authenticated with check (%s)', n, t, coalesce(w, u));
  elsif c = 'select' or c = 'delete' then execute format('create policy %I on public.%I for %s to authenticated using (%s)', n, t, c, u);
  else execute format('create policy %I on public.%I for %s to authenticated using (%s) with check (%s)', n, t, c, u, coalesce(w, u)); end if;
end $$;

-- 1) turn RLS on everywhere, remove all default privileges
do $$ declare r record; begin
  for r in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', r.tablename);
    execute format('alter table public.%I force row level security', r.tablename);
    execute format('revoke all on public.%I from anon, authenticated', r.tablename);
  end loop;
end $$;

-- 2) privileges (what the logged-in role may attempt at all; RLS then filters rows)
do $$ declare t text; begin
  foreach t in array array['schools','profiles','academic_terms','classes','subjects','class_subjects','class_teachers','teaching_assignments','grade_scales','school_traits','timetable_slots',
     'families','students','student_subjects','parent_students','attendance','scores','score_recalls','term_reports','trait_ratings','report_publications',
     'fee_items','fee_amounts','vendors','expenses','staff_pay','payroll_runs','payroll_lines','stock_items','stock_movements',
     'cbt_exams','cbt_questions','cbt_answer_keys','announcements','events','medical_visits','discipline_records','complaints','library_books','library_loans']
  loop execute format('grant select, insert, update on public.%I to authenticated', t); end loop;
  foreach t in array array['class_subjects','class_teachers','teaching_assignments','student_subjects','parent_students','trait_ratings','fee_amounts','payroll_lines','cbt_questions','cbt_answer_keys','timetable_slots','grade_scales','school_traits','announcements','events','library_loans','library_books']
  loop execute format('grant delete on public.%I to authenticated', t); end loop;
  -- read-only for clients (changed only by checked functions)
  foreach t in array array['enrollments','bills','bill_items','opening_balances','payments','write_offs','cbt_attempts','cbt_responses','audit_log','security_events','email_log','admission_applications']
  loop execute format('grant select on public.%I to authenticated', t); end loop;
  grant update on public.admission_applications to authenticated;
  grant update (status, student_id) on public.admission_applications to authenticated;
  revoke update on public.admission_applications from authenticated;
  grant update (status, student_id) on public.admission_applications to authenticated;
end $$;

-- 3) policies
-- schools & people
select public._pol('schools','schools_select','select','id = (select public.cur_school()) or (select public.is_owner())');
select public._pol('schools','schools_update','update','(id = (select public.cur_school()) and (select public.is_admin())) or (select public.is_owner())');
select public._pol('profiles','profiles_select','select','id = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_staff())) or ((select public.is_owner()) and role in (''admin'',''owner''))');
select public._pol('profiles','profiles_update','update','id = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_admin())) or (select public.is_owner())');

-- structure: any member of the school can read, only the admin can change
do $$ declare t text; begin
  foreach t in array array['academic_terms','classes','subjects','class_subjects','class_teachers','teaching_assignments','grade_scales','school_traits','timetable_slots','report_publications'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.mfa_ok())');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_admin())');
  end loop;
end $$;
select public._pol('academic_terms','academic_terms_delete','delete','false');

-- families & students
select public._pol('families','families_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_finance()) or (select public.has_right(''registrar''))))
   or id in (select s.family_id from public.students s where s.id in (select public.my_children()))');
select public._pol('families','families_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('families','families_update','update','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');

select public._pol('students','students_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_finance()) or (select public.has_right(''registrar'')) or (select public.teaches_class(class_id))))
   or id in (select public.my_children())');
select public._pol('students','students_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('students','students_update','update','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('student_subjects','student_subjects_select','select','(school_id = (select public.cur_school()) and (select public.is_staff())) or student_id in (select public.my_children())');
select public._pol('student_subjects','student_subjects_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('student_subjects','student_subjects_update','update','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('student_subjects','student_subjects_delete','delete','school_id = (select public.cur_school()) and (select public.has_right(''registrar''))');
select public._pol('parent_students','parent_students_select','select','parent_id = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_admin()))');
select public._pol('parent_students','parent_students_insert','insert','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('parent_students','parent_students_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('parent_students','parent_students_delete','delete','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('enrollments','enrollments_select','select','(school_id = (select public.cur_school()) and (select public.is_staff())) or student_id in (select public.my_children())');

-- attendance
select public._pol('attendance','attendance_select','select',
  '(school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches_class(class_id)))) or student_id in (select public.my_children())');
select public._pol('attendance','attendance_insert','insert','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');
select public._pol('attendance','attendance_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');

-- scores & report data
select public._pol('scores','scores_select','select',
  '(school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches(class_id, subject_id)) or (select public.leads_class(class_id))))
   or (student_id in (select public.my_children()) and status = ''approved'' and (select public.is_published(term_id, class_id)))');
select public._pol('scores','scores_insert','insert','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches(class_id, subject_id)))');
select public._pol('scores','scores_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.teaches(class_id, subject_id)))');
select public._pol('score_recalls','recalls_select','select','school_id = (select public.cur_school()) and ((select public.is_admin()) or requested_by = auth.uid())');
select public._pol('score_recalls','recalls_insert','insert','school_id = (select public.cur_school()) and requested_by = auth.uid() and (select public.is_staff())');
select public._pol('score_recalls','recalls_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('term_reports','term_reports_select','select',
  '(school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id))))
   or (student_id in (select public.my_children()) and status = ''approved'' and (select public.is_published(term_id, class_id)))');
select public._pol('term_reports','term_reports_insert','insert','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');
select public._pol('term_reports','term_reports_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.leads_class(class_id)))');
select public._pol('trait_ratings','traits_select','select',
  '(school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id)))))
   or (student_id in (select public.my_children()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and (select public.is_published(e.term_id, e.class_id))))');
select public._pol('trait_ratings','traits_insert','insert','school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id))))');
select public._pol('trait_ratings','traits_update','update','school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id))))');
select public._pol('trait_ratings','traits_delete','delete','school_id = (select public.cur_school()) and exists (select 1 from public.enrollments e where e.student_id = trait_ratings.student_id and e.term_id = trait_ratings.term_id and ((select public.is_admin()) or (select public.leads_class(e.class_id))))');

-- finance: admin and bursar only; parents may read their own children's bills, receipts and balance
do $$ declare t text; begin
  foreach t in array array['fee_items','vendors','expenses','payroll_runs','payroll_lines','write_offs'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.is_finance())');
  end loop;
  foreach t in array array['fee_items','vendors','expenses','payroll_runs','payroll_lines'] loop
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_finance())');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_finance())');
  end loop;
end $$;
select public._pol('fee_amounts','fee_amounts_select','select','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('fee_amounts','fee_amounts_insert','insert','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('fee_amounts','fee_amounts_update','update','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('fee_amounts','fee_amounts_delete','delete','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('payroll_lines','payroll_lines_delete','delete','school_id = (select public.cur_school()) and (select public.is_finance())');
grant delete on public.payroll_lines to authenticated;
select public._pol('staff_pay','staff_pay_select','select','school_id = (select public.cur_school()) and (select public.is_finance())');
select public._pol('staff_pay','staff_pay_insert','insert','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('staff_pay','staff_pay_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
do $$ declare t text; begin
  foreach t in array array['bills','bill_items','opening_balances','payments'] loop
    perform public._pol(t, t || '_select', 'select',
      '(school_id = (select public.cur_school()) and (select public.is_finance())) or ' ||
      case t when 'bill_items' then 'bill_id in (select b.id from public.bills b where b.student_id in (select public.my_wards()))'
            else 'student_id in (select public.my_wards())' end);
  end loop;
end $$;

-- stock
do $$ declare t text; begin
  foreach t in array array['stock_items','stock_movements'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and ((select public.is_finance()) or (select public.has_right(''stock'')))');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and ((select public.is_finance()) or (select public.has_right(''stock'')))');
  end loop;
end $$;
select public._pol('stock_items','stock_items_update','update','school_id = (select public.cur_school()) and ((select public.is_finance()) or (select public.has_right(''stock'')))');

-- CBT
select public._pol('cbt_exams','cbt_exams_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_admin()) or created_by = auth.uid() or (select public.has_right(''cbt'')) or (select public.teaches_class(class_id))))
   or (school_id = (select public.cur_school()) and status = ''published'' and class_id = (select public.my_class_of_student()))');
select public._pol('cbt_exams','cbt_exams_insert','insert','school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_admin()) or (select public.has_right(''cbt'')) or (select public.teaches_class(class_id)))');
select public._pol('cbt_exams','cbt_exams_update','update','school_id = (select public.cur_school()) and (select public.is_staff()) and ((select public.is_admin()) or created_by = auth.uid())');
do $$ declare t text; begin
  foreach t in array array['cbt_questions','cbt_answer_keys'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and ((select public.is_admin()) or e.created_by = auth.uid()))');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and e.status = ''draft'' and ((select public.is_admin()) or e.created_by = auth.uid()))');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and e.status = ''draft'' and ((select public.is_admin()) or e.created_by = auth.uid()))');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = ' ||
      case t when 'cbt_questions' then 'exam_id' else '(select q.exam_id from public.cbt_questions q where q.id = question_id)' end || ' and e.status = ''draft'' and ((select public.is_admin()) or e.created_by = auth.uid()))');
  end loop;
end $$;
select public._pol('cbt_attempts','cbt_attempts_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_exams e where e.id = exam_id and ((select public.is_admin()) or e.created_by = auth.uid() or (select public.teaches_class(e.class_id)))))
   or student_id in (select public.my_children())');
select public._pol('cbt_responses','cbt_responses_select','select',
  '(school_id = (select public.cur_school()) and (select public.is_staff()) and exists (select 1 from public.cbt_attempts a join public.cbt_exams e on e.id = a.exam_id where a.id = attempt_id and ((select public.is_admin()) or e.created_by = auth.uid())))');

-- school life
do $$ declare t text; begin
  foreach t in array array['announcements','events'] loop
    perform public._pol(t, t || '_select', 'select',
      'school_id = (select public.cur_school()) and (select public.mfa_ok()) and ((select public.cur_role()) = ''admin'' or ' ||
      case t when 'announcements' then '(publish_at <= now() and (expires_at is null or expires_at > now())) and ' else '' end ||
      '(audience = ''all'' or (audience = ''staff'' and (select public.cur_role()) in (''admin'',''bursar'',''teacher'')) or (audience = ''parents'' and (select public.cur_role()) = ''parent'') or (audience = ''students'' and (select public.cur_role()) = ''student'')))');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.is_admin())');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_admin())');
  end loop;
end $$;
select public._pol('medical_visits','medical_select','select','(school_id = (select public.cur_school()) and (select public.has_right(''medical''))) or student_id in (select public.my_wards())');
select public._pol('medical_visits','medical_insert','insert','school_id = (select public.cur_school()) and (select public.has_right(''medical''))');
select public._pol('medical_visits','medical_update','update','school_id = (select public.cur_school()) and (select public.has_right(''medical''))');
select public._pol('discipline_records','discipline_select','select','school_id = (select public.cur_school()) and (select public.is_staff())');
select public._pol('discipline_records','discipline_insert','insert','school_id = (select public.cur_school()) and (select public.is_staff())');
select public._pol('discipline_records','discipline_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('complaints','complaints_select','select','from_user = auth.uid() or (school_id = (select public.cur_school()) and (select public.is_admin()))');
select public._pol('complaints','complaints_insert','insert','from_user = auth.uid() and school_id = (select public.cur_school()) and (select public.cur_role()) in (''parent'',''student'')');
select public._pol('complaints','complaints_update','update','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('admission_applications','applications_select','select','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.has_right(''registrar'')))');
select public._pol('admission_applications','applications_update','update','school_id = (select public.cur_school()) and ((select public.is_admin()) or (select public.has_right(''registrar'')))');
do $$ declare t text; begin
  foreach t in array array['library_books','library_loans'] loop
    perform public._pol(t, t || '_select', 'select', 'school_id = (select public.cur_school()) and (select public.is_staff())');
    perform public._pol(t, t || '_insert', 'insert', 'school_id = (select public.cur_school()) and (select public.has_right(''library''))');
    perform public._pol(t, t || '_update', 'update', 'school_id = (select public.cur_school()) and (select public.has_right(''library''))');
    perform public._pol(t, t || '_delete', 'delete', 'school_id = (select public.cur_school()) and (select public.is_admin())');
  end loop;
end $$;

-- security records
select public._pol('audit_log','audit_select','select','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('security_events','secevents_select','select','school_id = (select public.cur_school()) and (select public.is_admin())');
select public._pol('email_log','email_select','select','school_id = (select public.cur_school()) and (select public.is_admin())');
-- login_attempts, rate_limits, doc_counters: RLS on, no policy => reachable only by the service role / definer functions

drop function public._pol(text, text, text, text, text);

-- functions are not callable by the public (anon) role unless granted explicitly in 04_rpc.sql
revoke execute on all functions in schema public from public, anon;
grant execute on function public.cur_school(), public.cur_role(), public.mfa_ok(), public.is_owner(), public.is_admin(), public.is_finance(), public.is_staff(),
  public.has_right(text), public.leads_class(uuid), public.teaches(uuid, uuid), public.teaches_class(uuid), public.my_children(), public.my_wards(), public.is_published(uuid, uuid),
  public.can_see_student(uuid), public.my_class_of_student() to authenticated;
