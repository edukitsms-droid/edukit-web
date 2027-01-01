-- EduKIT Web  |  02_functions.sql
-- Helper functions used by the security (RLS) policies, plus validation / audit triggers.
-- SECURITY DEFINER helpers read the caller's own profile; they all pin search_path.

create or replace function public.cur_school() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select school_id from public.profiles where id = auth.uid() and active
$$;
create or replace function public.cur_role() returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select role from public.profiles where id = auth.uid() and active
$$;
-- true when the user does not need (or has completed) 2-step login for their school
create or replace function public.mfa_ok() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select case
      when p.role in ('parent','student') then true
      when p.role = 'owner' then coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      else (not coalesce(s.require_mfa, false)) or coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    end
    from public.profiles p left join public.schools s on s.id = p.school_id
    where p.id = auth.uid() and p.active), false)
$$;
create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() = 'owner', false) and public.mfa_ok() $$;
create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() = 'admin', false) and public.mfa_ok() $$;
create or replace function public.is_finance() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() in ('admin','bursar'), false) and public.mfa_ok() $$;
create or replace function public.is_staff() returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.cur_role() in ('admin','bursar','teacher'), false) and public.mfa_ok() $$;
create or replace function public.has_right(r text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and coalesce((select p.role = 'admin' or r = any (p.rights)
    from public.profiles p where p.id = auth.uid() and p.active and p.role in ('admin','bursar','teacher')), false) $$;
create or replace function public.leads_class(c uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and exists (select 1 from public.class_teachers ct where ct.class_id = c and ct.teacher_id = auth.uid()) $$;
create or replace function public.teaches(c uuid, s uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and exists (select 1 from public.teaching_assignments t where t.class_id = c and t.subject_id = s and t.teacher_id = auth.uid()) $$;
create or replace function public.teaches_class(c uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.mfa_ok() and (exists (select 1 from public.teaching_assignments t where t.class_id = c and t.teacher_id = auth.uid())
    or exists (select 1 from public.class_teachers ct where ct.class_id = c and ct.teacher_id = auth.uid())) $$;
-- the students a parent (or a student) is allowed to see
create or replace function public.my_children() returns setof uuid language sql stable security definer set search_path = public, pg_temp as $$
  select student_id from public.parent_students where parent_id = auth.uid()
  union select id from public.students where user_id = auth.uid() $$;
create or replace function public.is_published(t uuid, c uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.report_publications rp where rp.term_id = t and rp.class_id = c) $$;
-- true if the caller may see data of this student (staff of that school, or the parent/student themself)
create or replace function public.can_see_student(sid uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.students s where s.id = sid and (
      (s.school_id = public.cur_school() and public.is_staff())
      or s.id in (select public.my_children()))) $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ===================== audit =====================
create or replace function public.audit_trg() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare o jsonb; n jsonb; k text; d_old jsonb := '{}'; d_new jsonb := '{}'; sid uuid; rid text;
begin
  if tg_op = 'DELETE' then o := to_jsonb(old); n := null; rid := o ->> 'id';
  elsif tg_op = 'INSERT' then o := null; n := to_jsonb(new); rid := n ->> 'id';
  else
    o := to_jsonb(old); n := to_jsonb(new); rid := n ->> 'id';
    for k in select jsonb_object_keys(n) loop
      if (o -> k) is distinct from (n -> k) then d_old := d_old || jsonb_build_object(k, o -> k); d_new := d_new || jsonb_build_object(k, n -> k); end if;
    end loop;
    if d_new = '{}'::jsonb then return new; end if;
    o := d_old; n := d_new;
  end if;
  sid := coalesce((coalesce(n, o) ->> 'school_id')::uuid, null);
  insert into public.audit_log (school_id, actor, actor_role, table_name, op, row_id, old_data, new_data)
  values (sid, auth.uid(), public.cur_role(), tg_table_name, tg_op, coalesce(rid, ''),
          case when tg_table_name = 'profiles' then o - 'email' else o end, n);
  return coalesce(new, old);
end $$;

create or replace function public.audit_immutable() returns trigger language plpgsql as $$
begin raise exception 'The audit log cannot be changed or deleted' using errcode = '42501'; end $$;
drop trigger if exists audit_lock on public.audit_log;
create trigger audit_lock before update or delete on public.audit_log for each row execute function public.audit_immutable();

do $$ declare t text; begin
  foreach t in array array['schools','profiles','academic_terms','classes','subjects','class_subjects','class_teachers','teaching_assignments','grade_scales','school_traits',
    'families','students','student_subjects','parent_students','enrollments','scores','score_recalls','term_reports','report_publications',
    'fee_items','fee_amounts','bills','bill_items','opening_balances','payments','write_offs','vendors','expenses','staff_pay','payroll_runs','payroll_lines',
    'stock_items','stock_movements','cbt_exams','cbt_questions','announcements','events','medical_visits','discipline_records','complaints','admission_applications','attendance']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$s', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.audit_trg()', t);
  end loop;
end $$;

-- ===================== profile protection =====================
create or replace function public.profiles_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare me_role text := public.cur_role(); me_school uuid := public.cur_school();
begin
  if auth.uid() is null then return new; end if;                   -- internal / service-role calls
  if tg_op = 'INSERT' then raise exception 'Accounts are created only through the invite function' using errcode = '42501'; end if;
  if new.id <> old.id or new.email <> old.email or new.created_at <> old.created_at then raise exception 'Protected field' using errcode = '42501'; end if;
  if new.school_id is distinct from old.school_id then raise exception 'A user cannot move to another school' using errcode = '42501'; end if;
  if new.role = 'owner' and old.role <> 'owner' then raise exception 'Owner role cannot be granted here' using errcode = '42501'; end if;
  if old.id = auth.uid() then
    if new.role <> old.role or new.rights <> old.rights or new.active <> old.active then
      raise exception 'You cannot change your own role, rights or status' using errcode = '42501'; end if;
  elsif me_role = 'admin' and old.school_id = me_school then
    if old.role = 'owner' then raise exception 'Protected' using errcode = '42501'; end if;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
  return new;
end $$;
drop trigger if exists profiles_guard_trg on public.profiles;
create trigger profiles_guard_trg before insert or update on public.profiles for each row execute function public.profiles_guard();

-- ===================== soft-delete guards (no data can vanish because something depends on it) =====================
create or replace function public.soft_delete_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.deleted_at is not null and old.deleted_at is null then
    if tg_table_name = 'classes' then
      if exists (select 1 from public.students where class_id = old.id and deleted_at is null and status = 'active') then
        raise exception 'This class still has students. Move them to another class first.' using errcode = '23503'; end if;
      if exists (select 1 from public.teaching_assignments where class_id = old.id) or exists (select 1 from public.class_teachers where class_id = old.id) then
        raise exception 'This class still has teachers assigned. Remove the assignments first.' using errcode = '23503'; end if;
    elsif tg_table_name = 'subjects' then
      if exists (select 1 from public.scores where subject_id = old.id) then
        raise exception 'This subject has scores and cannot be deleted. Rename it instead.' using errcode = '23503'; end if;
      if exists (select 1 from public.student_subjects where subject_id = old.id) or exists (select 1 from public.class_subjects where subject_id = old.id)
         or exists (select 1 from public.teaching_assignments where subject_id = old.id) then
        raise exception 'This subject is still used by classes, students or teachers.' using errcode = '23503'; end if;
    elsif tg_table_name = 'families' then
      if exists (select 1 from public.students where family_id = old.id and deleted_at is null) then
        raise exception 'This family still has children.' using errcode = '23503'; end if;
    end if;
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['classes','subjects','families'] loop
    execute format('drop trigger if exists softdel_%1$s on public.%1$s', t);
    execute format('create trigger softdel_%1$s before update on public.%1$s for each row execute function public.soft_delete_guard()', t);
  end loop;
end $$;

-- hard deletes are never allowed on core records, even for service code
create or replace function public.no_hard_delete() returns trigger language plpgsql as $$
begin raise exception 'Records are never deleted. Use the delete (archive) action instead.' using errcode = '42501'; end $$;
do $$ declare t text; begin
  foreach t in array array['schools','students','families','classes','subjects','scores','bills','payments','term_reports','academic_terms','write_offs','expenses'] loop
    execute format('drop trigger if exists nodel_%1$s on public.%1$s', t);
    execute format('create trigger nodel_%1$s before delete on public.%1$s for each row execute function public.no_hard_delete()', t);
  end loop;
end $$;

-- ===================== enrollment snapshot =====================
create or replace function public.enrollment_sync() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare t uuid;
begin
  if new.class_id is null then return new; end if;
  select id into t from public.academic_terms where school_id = new.school_id and is_current;
  if t is not null then
    insert into public.enrollments (student_id, term_id, class_id, school_id) values (new.id, t, new.class_id, new.school_id)
    on conflict (student_id, term_id) do update set class_id = excluded.class_id
    where not exists (select 1 from public.scores s where s.student_id = new.id and s.term_id = t and s.class_id <> excluded.class_id);
  end if;
  return new;
end $$;
drop trigger if exists students_enroll on public.students;
create trigger students_enroll after insert or update of class_id on public.students for each row execute function public.enrollment_sync();

-- ===================== scores: validation + approval workflow =====================
create or replace function public.scores_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare sc public.schools%rowtype; r text := public.cur_role(); uid uuid := auth.uid(); en uuid;
begin
  select * into sc from public.schools where id = new.school_id;
  if new.ca1 > sc.ca1_max or new.ca2 > sc.ca2_max or new.exam > sc.exam_max then
    raise exception 'Score is above the allowed maximum (CA1 %, CA2 %, Exam %)', sc.ca1_max, sc.ca2_max, sc.exam_max using errcode = '22003'; end if;
  select class_id into en from public.enrollments where student_id = new.student_id and term_id = new.term_id;
  if en is not null and en <> new.class_id then raise exception 'This student was in another class in that term' using errcode = '23514'; end if;
  if not exists (select 1 from public.student_subjects ss where ss.student_id = new.student_id and ss.subject_id = new.subject_id) then
    raise exception 'The student does not offer this subject' using errcode = '23514'; end if;
  if uid is null then new.updated_at := now(); return new; end if;      -- service role (import)
  if r = 'teacher' then
    if tg_op = 'UPDATE' and old.status in ('submitted','approved') then
      raise exception 'Submitted scores are locked. Ask the admin to send them back.' using errcode = '42501'; end if;
    if new.status not in ('draft','submitted') then raise exception 'Teachers can only save drafts or submit' using errcode = '42501'; end if;
    new.entered_by := uid;
    if new.status = 'submitted' and (tg_op = 'INSERT' or old.status <> 'submitted') then new.submitted_at := now(); end if;
    new.approved_by := null; new.approved_at := null;
  elsif r = 'admin' then
    if new.status = 'approved' and (tg_op = 'INSERT' or old.status <> 'approved') then new.approved_by := uid; new.approved_at := now(); end if;
    if new.status <> 'approved' then new.approved_by := null; new.approved_at := null; end if;
    if new.status = 'returned' and coalesce(new.return_reason, '') = '' then raise exception 'Give a reason when sending scores back' using errcode = '23514'; end if;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists scores_guard_trg on public.scores;
create trigger scores_guard_trg before insert or update on public.scores for each row execute function public.scores_guard();

create or replace function public.term_reports_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.cur_role(); uid uuid := auth.uid();
begin
  if uid is null then return new; end if;
  if r = 'teacher' then
    if tg_op = 'UPDATE' and old.status in ('submitted','approved') then raise exception 'Submitted records are locked.' using errcode = '42501'; end if;
    if new.status not in ('draft','submitted') then raise exception 'Teachers can only save drafts or submit' using errcode = '42501'; end if;
    new.head_comment := case when tg_op = 'UPDATE' then old.head_comment else null end;   -- head comment belongs to the admin
  elsif r <> 'admin' then raise exception 'Not allowed' using errcode = '42501'; end if;
  new.updated_by := uid; new.updated_at := now();
  return new;
end $$;
drop trigger if exists term_reports_guard_trg on public.term_reports;
create trigger term_reports_guard_trg before insert or update on public.term_reports for each row execute function public.term_reports_guard();

-- ===================== finance guards =====================
create or replace function public.bills_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare gross numeric;
begin
  if tg_op = 'UPDATE' then
    if old.status = 'void' then raise exception 'A void bill cannot be changed' using errcode = '42501'; end if;
    if new.student_id <> old.student_id or new.term_id <> old.term_id or new.class_id <> old.class_id or new.bill_no <> old.bill_no then
      raise exception 'Protected bill field' using errcode = '42501'; end if;
    select coalesce(sum(amount), 0) into gross from public.bill_items where bill_id = old.id;
    if new.discount > gross then raise exception 'Discount (%) is more than the fees billed (%)', new.discount, gross using errcode = '23514'; end if;
    if new.status = 'void' and exists (select 1 from public.payments p where p.bill_id = old.id and p.status = 'posted') then
      raise exception 'A bill with payments cannot be voided. Void the payments first.' using errcode = '23514'; end if;
  end if;
  return new;
end $$;
drop trigger if exists bills_guard_trg on public.bills;
create trigger bills_guard_trg before update on public.bills for each row execute function public.bills_guard();

create or replace function public.bill_items_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if coalesce(current_setting('app.bill_edit', true), '') <> '1' then
    raise exception 'Bill lines are changed only by the billing functions' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists bill_items_guard_trg on public.bill_items;
create trigger bill_items_guard_trg before insert or update or delete on public.bill_items for each row execute function public.bill_items_guard();

create or replace function public.payments_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'Payments are never deleted. Void them with a reason.' using errcode = '42501'; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'void' then raise exception 'A void payment cannot be changed' using errcode = '42501'; end if;
    if new.amount <> old.amount or new.student_id <> old.student_id or new.receipt_no <> old.receipt_no or new.paid_on <> old.paid_on
       or new.bill_id is distinct from old.bill_id or new.method <> old.method then
      raise exception 'A posted payment cannot be edited. Void it and record it again.' using errcode = '42501'; end if;
    if new.status = 'void' then
      if coalesce(trim(new.void_reason), '') = '' then raise exception 'Give a reason for voiding the payment' using errcode = '23514'; end if;
      new.voided_by := auth.uid(); new.voided_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payments_guard_trg on public.payments;
create trigger payments_guard_trg before update or delete on public.payments for each row execute function public.payments_guard();

create or replace function public.expenses_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare r text := public.cur_role(); lim numeric;
begin
  if auth.uid() is null then return new; end if;
  select expense_approval_limit into lim from public.schools where id = new.school_id;
  if tg_op = 'INSERT' then
    new.requested_by := auth.uid();
    if r = 'admin' then new.status := 'approved'; new.decided_by := auth.uid(); new.decided_at := now();
    elsif new.amount <= coalesce(lim, 0) and coalesce(lim, 0) > 0 then new.status := 'approved'; new.decided_by := auth.uid(); new.decided_at := now();
    else new.status := 'pending'; end if;
  else
    if old.status in ('void','rejected') then raise exception 'This expense is closed' using errcode = '42501'; end if;
    if new.amount <> old.amount or new.expense_date <> old.expense_date then raise exception 'An expense cannot be edited. Void it and record it again.' using errcode = '42501'; end if;
    if new.status in ('approved','rejected') and old.status = 'pending' then
      if r <> 'admin' then raise exception 'Only the admin can approve or reject expenses' using errcode = '42501'; end if;
      if old.requested_by = auth.uid() and (select count(*) from public.profiles where school_id = old.school_id and role = 'admin' and active) > 1 then
        raise exception 'You cannot approve your own request' using errcode = '42501'; end if;
      new.decided_by := auth.uid(); new.decided_at := now();
    elsif new.status = 'void' then
      if r <> 'admin' or coalesce(trim(new.void_reason), '') = '' then raise exception 'Only the admin can void an expense, with a reason' using errcode = '42501'; end if;
    elsif new.status <> old.status then raise exception 'Invalid status change' using errcode = '42501'; end if;
  end if;
  return new;
end $$;
drop trigger if exists expenses_guard_trg on public.expenses;
create trigger expenses_guard_trg before insert or update on public.expenses for each row execute function public.expenses_guard();

create or replace function public.payroll_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'UPDATE' then
    if old.status = 'paid' then raise exception 'A paid payroll is closed' using errcode = '42501'; end if;
    if new.status in ('approved','paid') and old.status <> new.status then
      if public.cur_role() <> 'admin' then raise exception 'Only the admin approves payroll' using errcode = '42501'; end if;
      if old.created_by = auth.uid() and (select count(*) from public.profiles where school_id = old.school_id and role in ('admin','bursar') and active) > 1 and new.status = 'approved' and public.cur_role() <> 'admin' then
        raise exception 'You cannot approve your own payroll' using errcode = '42501'; end if;
      new.approved_by := auth.uid(); new.approved_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists payroll_guard_trg on public.payroll_runs;
create trigger payroll_guard_trg before update on public.payroll_runs for each row execute function public.payroll_guard();
create or replace function public.payroll_lines_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from public.payroll_runs r where r.id = coalesce(new.run_id, old.run_id) and r.status <> 'draft') then
    raise exception 'Approved payroll cannot be changed' using errcode = '42501'; end if;
  return coalesce(new, old);
end $$;
drop trigger if exists payroll_lines_guard_trg on public.payroll_lines;
create trigger payroll_lines_guard_trg before insert or update or delete on public.payroll_lines for each row execute function public.payroll_lines_guard();

create or replace function public.stock_guard() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare lvl numeric;
begin
  if new.kind in ('out','sale','return_out','adjust_down') then
    select coalesce(sum(case when kind in ('in','return_in','adjust_up') then qty else -qty end), 0) into lvl from public.stock_movements where item_id = new.item_id;
    if new.qty > lvl then raise exception 'Only % in stock', lvl using errcode = '23514'; end if;
  end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  return new;
end $$;
drop trigger if exists stock_guard_trg on public.stock_movements;
create trigger stock_guard_trg before insert on public.stock_movements for each row execute function public.stock_guard();
create or replace function public.stock_immutable() returns trigger language plpgsql as $$
begin raise exception 'Stock movements cannot be edited or deleted. Post a correcting movement.' using errcode = '42501'; end $$;
drop trigger if exists stock_immutable_trg on public.stock_movements;
create trigger stock_immutable_trg before update or delete on public.stock_movements for each row execute function public.stock_immutable();

-- numbering that cannot clash, even when two people save at the same moment
create or replace function public.next_doc_no(p_school uuid, p_kind text) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare y smallint := extract(year from now())::smallint; n integer;
begin
  insert into public.doc_counters (school_id, kind, year, last_no) values (p_school, p_kind, y, 1)
  on conflict (school_id, kind, year) do update set last_no = public.doc_counters.last_no + 1 returning last_no into n;
  return p_kind || '/' || y || '/' || lpad(n::text, 5, '0');
end $$;
revoke all on function public.next_doc_no(uuid, text) from public, anon, authenticated;
