-- EduKIT Web  |  04_rpc.sql
-- Checked server functions ("RPC"). Money, scores, results and CBT are changed ONLY here.
-- Every function: SECURITY DEFINER + pinned search_path + explicit role/school checks + validation.

-- ---------- small internal helpers ----------
create or replace function public._need(roles text[]) returns uuid language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null or public.cur_role() is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if not public.mfa_ok() then raise exception '2-step login is required for this school' using errcode = '42501'; end if;
  if not (public.cur_role() = any (roles)) then raise exception 'You are not allowed to do this' using errcode = '42501'; end if;
  return public.cur_school();
end $$;

create or replace function public._term_ok(p_term uuid, p_school uuid) returns void language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.academic_terms where id = p_term and school_id = p_school) then raise exception 'Unknown term' using errcode = '23503'; end if;
end $$;

create or replace function public.grade_for(p_school uuid, p_total numeric) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select grade from public.grade_scales where school_id = p_school and min_score <= p_total order by min_score desc limit 1 $$;
create or replace function public.remark_for(p_school uuid, p_total numeric) returns text language sql stable security definer set search_path = public, pg_temp as $$
  select remark from public.grade_scales where school_id = p_school and min_score <= p_total order by min_score desc limit 1 $$;

-- ---------- who am I (one call at page load) ----------
create or replace function public.whoami() returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.profiles%rowtype; s public.schools%rowtype; t public.academic_terms%rowtype;
begin
  select * into p from public.profiles where id = auth.uid() and active;
  if not found then return null; end if;
  select * into s from public.schools where id = p.school_id;
  if s.id is not null and not s.active then return jsonb_build_object('blocked', 'This school account is switched off'); end if;
  select * into t from public.academic_terms where school_id = p.school_id and is_current;
  return jsonb_build_object(
    'id', p.id, 'role', p.role, 'rights', p.rights, 'full_name', p.full_name, 'email', p.email, 'school_id', p.school_id,
    'mfa_ok', public.mfa_ok(), 'aal', coalesce(auth.jwt() ->> 'aal', 'aal1'),
    'school', case when s.id is null then null else jsonb_build_object('id', s.id, 'name', s.name, 'short_name', s.short_name, 'address', s.address, 'phone', s.phone,
      'email', s.email, 'motto', s.motto, 'logo_path', s.logo_path, 'currency', s.currency, 'ca1_max', s.ca1_max, 'ca2_max', s.ca2_max, 'exam_max', s.exam_max,
      'require_mfa', s.require_mfa, 'settings', s.settings) end,
    'term', case when t.id is null then null else to_jsonb(t) end);
end $$;

-- ---------- rate limit (used by Netlify Functions with the service role, and by the browser for heavy actions) ----------
create or replace function public.hit_rate_limit(p_key text, p_max int, p_window_sec int) returns boolean language plpgsql security definer set search_path = public, pg_temp as $$
declare h int;
begin
  insert into public.rate_limits (key, window_start, hits) values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when public.rate_limits.window_start < now() - make_interval(secs => p_window_sec) then 1 else public.rate_limits.hits + 1 end,
    window_start = case when public.rate_limits.window_start < now() - make_interval(secs => p_window_sec) then now() else public.rate_limits.window_start end
  returning hits into h;
  return h <= p_max;
end $$;
create or replace function public.rate_limit_me(p_action text, p_max int default 30, p_window_sec int default 60) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Please sign in' using errcode = '42501'; end if;
  if not public.hit_rate_limit('u:' || auth.uid() || ':' || left(p_action, 40), least(p_max, 200), least(p_window_sec, 3600)) then
    insert into public.security_events (school_id, actor, kind, detail) values (public.cur_school(), auth.uid(), 'rate_limited', jsonb_build_object('action', p_action));
    raise exception 'Too many requests. Please wait a moment.' using errcode = '54000';
  end if;
end $$;

-- login lockout helpers (service role only)
create or replace function public.login_locked(p_email text, p_ip text) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select (select count(*) from public.login_attempts where lower(email) = lower(p_email) and not success and at > now() - interval '15 minutes'
           and at > coalesce((select max(at) from public.login_attempts where lower(email) = lower(p_email) and success), '-infinity')) >= 5
      or (select count(*) from public.login_attempts where ip = p_ip and not success and at > now() - interval '15 minutes') >= 30 $$;
create or replace function public.login_record(p_email text, p_ip text, p_ok boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.login_attempts (email, ip, success) values (left(lower(p_email), 200), left(p_ip, 80), p_ok);
  if not p_ok and (select count(*) from public.login_attempts where lower(email) = lower(p_email) and not success and at > now() - interval '15 minutes') = 5 then
    insert into public.security_events (school_id, kind, detail)
    values ((select school_id from public.profiles where lower(email) = lower(p_email) limit 1), 'login_lockout', jsonb_build_object('email', left(lower(p_email), 200), 'ip', left(p_ip, 80)));
  end if;
  delete from public.login_attempts where at < now() - interval '30 days';
  delete from public.rate_limits where window_start < now() - interval '1 day';
end $$;

create or replace function public.log_security_event(p_kind text, p_detail jsonb default '{}'::jsonb) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then return; end if;
  perform public.rate_limit_me('secevent', 20, 300);
  if p_kind not in ('mfa_enabled','mfa_disabled','password_changed','page_denied','login_ok') then raise exception 'Unknown event' using errcode = '22023'; end if;
  insert into public.security_events (school_id, actor, kind, detail) values (public.cur_school(), auth.uid(), p_kind, coalesce(p_detail, '{}'::jsonb));
end $$;

-- ---------- platform owner ----------
create or replace function public.owner_create_school(p_name text, p_type text default 'both') returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare id uuid;
begin
  if not public.is_owner() then raise exception 'Platform owner only' using errcode = '42501'; end if;
  insert into public.schools (name, school_type) values (trim(p_name), p_type) returning schools.id into id;
  perform public.bootstrap_school(id);
  return id;
end $$;
create or replace function public.owner_set_school_active(p_school uuid, p_active boolean) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not public.is_owner() then raise exception 'Platform owner only' using errcode = '42501'; end if;
  update public.schools set active = p_active where id = p_school;
end $$;

-- ---------- terms ----------
create or replace function public.open_term(p_session text, p_term int, p_starts date, p_ends date, p_next date, p_days int) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); tid uuid;
begin
  update public.academic_terms set is_current = false where school_id = sc and is_current;
  insert into public.academic_terms (school_id, session, term, starts_on, ends_on, next_term_begins, days_open, is_current)
  values (sc, p_session, p_term, p_starts, p_ends, p_next, p_days, true)
  on conflict (school_id, session, term) do update set starts_on = excluded.starts_on, ends_on = excluded.ends_on, next_term_begins = excluded.next_term_begins, days_open = excluded.days_open, is_current = true
  returning id into tid;
  insert into public.enrollments (student_id, term_id, class_id, school_id)
  select s.id, tid, s.class_id, sc from public.students s where s.school_id = sc and s.deleted_at is null and s.status = 'active' and s.class_id is not null
  on conflict (student_id, term_id) do nothing;
  return tid;
end $$;
create or replace function public.set_current_term(p_term uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin
  perform public._term_ok(p_term, sc);
  update public.academic_terms set is_current = false where school_id = sc and is_current and id <> p_term;
  update public.academic_terms set is_current = true where id = p_term;
end $$;

-- ---------- billing ----------
create or replace function public._term_no(p_term uuid) returns int language sql stable security definer set search_path = public, pg_temp as $$
  select term from public.academic_terms where id = p_term $$;

create or replace function public.create_bill(p_student uuid, p_term uuid, p_discount numeric default 0, p_reason text default null, p_extra_items uuid[] default '{}') returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); st public.students%rowtype; cl uuid; bid uuid; gross numeric; tno int; stype text; en uuid;
begin
  perform public.rate_limit_me('create_bill', 300, 60);
  perform public._term_ok(p_term, sc);
  select * into st from public.students where id = p_student and school_id = sc and deleted_at is null;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  if exists (select 1 from public.bills where student_id = p_student and term_id = p_term and status = 'open') then
    raise exception 'This student already has an open bill for that term' using errcode = '23505'; end if;
  select class_id into en from public.enrollments where student_id = p_student and term_id = p_term;
  cl := coalesce(en, st.class_id);
  if cl is null then raise exception 'The student has no class' using errcode = '23514'; end if;
  tno := public._term_no(p_term); stype := st.student_type;
  perform set_config('app.bill_edit', '1', true);
  insert into public.bills (school_id, student_id, term_id, class_id, bill_no, student_type, discount, discount_reason, created_by)
  values (sc, p_student, p_term, cl, public.next_doc_no(sc, 'BILL'), stype, 0, null, auth.uid()) returning id into bid;
  insert into public.bill_items (bill_id, school_id, item_name, amount)
  select bid, sc, fi.name, fa.amount
  from public.fee_items fi join public.fee_amounts fa on fa.fee_item_id = fi.id and fa.class_id = cl
  where fi.school_id = sc and fi.active
    and (fi.compulsory or fi.id = any (p_extra_items))
    and (fi.applies_to = 'all' or fi.applies_to = stype)
    and (fi.frequency = 'termly' or fi.frequency = 'term' || tno);
  perform set_config('app.bill_edit', '', true);
  select coalesce(sum(amount), 0) into gross from public.bill_items where bill_id = bid;
  if coalesce(p_discount, 0) > 0 then
    update public.bills set discount = p_discount, discount_reason = p_reason where id = bid;   -- guard rejects discount > fees
  end if;
  return bid;
end $$;

create or replace function public.bulk_create_bills(p_term uuid, p_class uuid default null) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); r record; n int := 0;
begin
  perform public.rate_limit_me('bulk_bills', 10, 300);
  perform public._term_ok(p_term, sc);
  for r in select s.id from public.students s
           left join public.enrollments e on e.student_id = s.id and e.term_id = p_term
           where s.school_id = sc and s.deleted_at is null and s.status = 'active' and coalesce(e.class_id, s.class_id) is not null
             and (p_class is null or coalesce(e.class_id, s.class_id) = p_class)
             and not exists (select 1 from public.bills b where b.student_id = s.id and b.term_id = p_term and b.status = 'open')
  loop
    begin perform public.create_bill(r.id, p_term); n := n + 1; exception when others then null; end;
  end loop;
  return n;
end $$;

create or replace function public.set_bill_discount(p_bill uuid, p_discount numeric, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if p_discount is null or p_discount < 0 then raise exception 'Discount must be zero or more' using errcode = '22003'; end if;
  if p_discount > 0 and coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for the discount' using errcode = '23514'; end if;
  update public.bills set discount = p_discount, discount_reason = p_reason where id = p_bill and school_id = sc and status = 'open';
  if not found then raise exception 'Bill not found or already void' using errcode = '23503'; end if;
end $$;

create or replace function public.bill_add_item(p_bill uuid, p_name text, p_amount numeric) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if p_amount is null or p_amount < 0 or coalesce(trim(p_name), '') = '' then raise exception 'Enter an item name and amount' using errcode = '22003'; end if;
  if not exists (select 1 from public.bills where id = p_bill and school_id = sc and status = 'open') then raise exception 'Bill not found or void' using errcode = '23503'; end if;
  perform set_config('app.bill_edit', '1', true);
  insert into public.bill_items (bill_id, school_id, item_name, amount) values (p_bill, sc, trim(p_name), p_amount);
  perform set_config('app.bill_edit', '', true);
end $$;
create or replace function public.bill_remove_item(p_item uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); b uuid; d numeric; g numeric;
begin
  select bi.bill_id into b from public.bill_items bi join public.bills x on x.id = bi.bill_id where bi.id = p_item and bi.school_id = sc and x.status = 'open';
  if b is null then raise exception 'Item not found or bill is void' using errcode = '23503'; end if;
  perform set_config('app.bill_edit', '1', true);
  delete from public.bill_items where id = p_item;
  perform set_config('app.bill_edit', '', true);
  select discount into d from public.bills where id = b;
  select coalesce(sum(amount), 0) into g from public.bill_items where bill_id = b;
  if d > g then update public.bills set discount = g where id = b; end if;   -- keep discount within the new total
end $$;

create or replace function public.void_bill(p_bill uuid, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason' using errcode = '23514'; end if;
  update public.bills set status = 'void', void_reason = p_reason, voided_by = auth.uid(), voided_at = now() where id = p_bill and school_id = sc and status = 'open';
  if not found then raise exception 'Bill not found or already void' using errcode = '23503'; end if;
end $$;

create or replace function public.set_opening_balance(p_student uuid, p_amount numeric, p_note text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if p_amount is null or p_amount < 0 then raise exception 'Amount must be zero or more' using errcode = '22003'; end if;
  if not exists (select 1 from public.students where id = p_student and school_id = sc) then raise exception 'Student not found' using errcode = '23503'; end if;
  insert into public.opening_balances (student_id, school_id, amount, note, updated_by) values (p_student, sc, p_amount, p_note, auth.uid())
  on conflict (student_id) do update set amount = excluded.amount, note = excluded.note, updated_by = auth.uid(), updated_at = now();
end $$;

-- ---------- payments ----------
create or replace function public.student_balance(p_student uuid) returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select amount from public.opening_balances where student_id = p_student), 0)
       + coalesce((select sum(greatest(0, bi.gross - b.discount)) from public.bills b
                   join lateral (select coalesce(sum(amount), 0) gross from public.bill_items where bill_id = b.id) bi on true
                   where b.student_id = p_student and b.status = 'open'), 0)
       - coalesce((select sum(amount) from public.payments where student_id = p_student and status = 'posted'), 0)
       - coalesce((select sum(amount) from public.write_offs where student_id = p_student), 0) $$;
revoke execute on function public.student_balance(uuid) from public, anon, authenticated;

create or replace function public.record_payment(p_student uuid, p_amount numeric, p_method text default 'cash', p_reference text default null, p_paid_on date default current_date, p_bill uuid default null) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); bal numeric; rn text;
begin
  perform public.rate_limit_me('payment', 120, 60);
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22003'; end if;
  if p_method not in ('cash','transfer','pos','cheque','online') then raise exception 'Unknown payment method' using errcode = '22023'; end if;
  if p_paid_on > current_date + 1 then raise exception 'The payment date is in the future' using errcode = '22008'; end if;
  if p_method <> 'cash' and coalesce(trim(p_reference), '') = '' then raise exception 'Enter the transfer / POS reference' using errcode = '23514'; end if;
  perform 1 from public.students where id = p_student and school_id = sc for update;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  if p_bill is not null and not exists (select 1 from public.bills where id = p_bill and student_id = p_student and school_id = sc and status = 'open') then
    raise exception 'That bill does not belong to this student' using errcode = '23503'; end if;
  bal := public.student_balance(p_student);
  if p_amount > bal then raise exception 'The amount (%) is more than the balance owed (%)', p_amount, greatest(bal, 0) using errcode = '23514'; end if;
  rn := public.next_doc_no(sc, 'RCP');
  insert into public.payments (school_id, student_id, bill_id, amount, method, reference, paid_on, receipt_no, received_by)
  values (sc, p_student, p_bill, p_amount, p_method, nullif(trim(p_reference), ''), p_paid_on, rn, auth.uid());
  return rn;
end $$;

-- one payment shared across the children of a family, oldest debt first
create or replace function public.record_family_payment(p_family uuid, p_amount numeric, p_method text default 'cash', p_reference text default null, p_paid_on date default current_date) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']); left_amt numeric := p_amount; r record; bal numeric; part numeric; rn text; grp uuid := gen_random_uuid(); out jsonb := '[]'::jsonb; total numeric := 0;
begin
  perform public.rate_limit_me('payment', 120, 60);
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22003'; end if;
  if p_method not in ('cash','transfer','pos','cheque','online') then raise exception 'Unknown payment method' using errcode = '22023'; end if;
  if p_method <> 'cash' and coalesce(trim(p_reference), '') = '' then raise exception 'Enter the transfer / POS reference' using errcode = '23514'; end if;
  if not exists (select 1 from public.families where id = p_family and school_id = sc) then raise exception 'Family not found' using errcode = '23503'; end if;
  perform 1 from public.students where family_id = p_family and school_id = sc order by id for update;
  for r in select s.id, s.first_name || ' ' || s.last_name as nm from public.students s where s.family_id = p_family and s.school_id = sc and s.deleted_at is null order by s.admitted_on nulls last, s.id loop
    total := total + greatest(public.student_balance(r.id), 0);
  end loop;
  if p_amount > total then raise exception 'The amount (%) is more than the family owes (%)', p_amount, total using errcode = '23514'; end if;
  for r in select s.id, s.first_name || ' ' || s.last_name as nm from public.students s where s.family_id = p_family and s.school_id = sc and s.deleted_at is null order by s.admitted_on nulls last, s.id loop
    exit when left_amt <= 0;
    bal := greatest(public.student_balance(r.id), 0);
    continue when bal <= 0;
    part := least(bal, left_amt);
    rn := public.next_doc_no(sc, 'RCP');
    insert into public.payments (school_id, student_id, amount, method, reference, paid_on, receipt_no, group_ref, received_by)
    values (sc, r.id, part, p_method, case when p_method = 'cash' then null else nullif(trim(p_reference), '') || '#' || (jsonb_array_length(out) + 1) end, p_paid_on, rn, grp, auth.uid());
    out := out || jsonb_build_object('student_id', r.id, 'name', r.nm, 'amount', part, 'receipt_no', rn);
    left_amt := left_amt - part;
  end loop;
  return jsonb_build_object('group_ref', grp, 'lines', out);
end $$;

create or replace function public.void_payment(p_payment uuid, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar']);
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason for voiding the payment' using errcode = '23514'; end if;
  update public.payments set status = 'void', void_reason = p_reason where id = p_payment and school_id = sc and status = 'posted';
  if not found then raise exception 'Payment not found or already void' using errcode = '23503'; end if;
end $$;

create or replace function public.write_off_debt(p_student uuid, p_amount numeric, p_reason text) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); bal numeric;
begin
  if p_amount is null or p_amount <= 0 then raise exception 'Enter an amount above zero' using errcode = '22003'; end if;
  if coalesce(trim(p_reason), '') = '' or length(trim(p_reason)) < 5 then raise exception 'Give a clear reason' using errcode = '23514'; end if;
  perform 1 from public.students where id = p_student and school_id = sc for update;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  bal := public.student_balance(p_student);
  if p_amount > bal then raise exception 'The write-off is more than the balance owed' using errcode = '23514'; end if;
  insert into public.write_offs (school_id, student_id, amount, reason, approved_by) values (sc, p_student, p_amount, trim(p_reason), auth.uid());
end $$;

-- ---------- scores workflow ----------
create or replace function public._can_mark(p_class uuid, p_subject uuid) returns boolean language sql stable security definer set search_path = public, pg_temp as $$
  select public.cur_role() = 'admin' or public.teaches(p_class, p_subject) $$;

create or replace function public.submit_scores(p_term uuid, p_class uuid, p_subject uuid) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); n int;
begin
  perform public._term_ok(p_term, sc);
  if not public._can_mark(p_class, p_subject) then raise exception 'You do not teach this subject in this class' using errcode = '42501'; end if;
  update public.scores set status = 'submitted', return_reason = null
  where school_id = sc and term_id = p_term and class_id = p_class and subject_id = p_subject and status in ('draft','returned');
  get diagnostics n = row_count;
  return n;
end $$;
create or replace function public.approve_scores(p_term uuid, p_class uuid, p_subject uuid) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int;
begin
  update public.scores set status = 'approved' where school_id = sc and term_id = p_term and class_id = p_class and subject_id = p_subject and status = 'submitted';
  get diagnostics n = row_count; return n;
end $$;
create or replace function public.return_scores(p_term uuid, p_class uuid, p_subject uuid, p_reason text) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int;
begin
  if coalesce(trim(p_reason), '') = '' then raise exception 'Give a reason' using errcode = '23514'; end if;
  update public.scores set status = 'returned', return_reason = p_reason where school_id = sc and term_id = p_term and class_id = p_class and subject_id = p_subject and status in ('submitted','approved');
  get diagnostics n = row_count; return n;
end $$;

create or replace function public.request_recall(p_term uuid, p_class uuid, p_subject uuid, p_reason text) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['teacher','admin']); id uuid;
begin
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'Give a clear reason' using errcode = '23514'; end if;
  if not public._can_mark(p_class, p_subject) then raise exception 'You do not teach this subject in this class' using errcode = '42501'; end if;
  insert into public.score_recalls (school_id, term_id, class_id, subject_id, kind, reason, requested_by) values (sc, p_term, p_class, p_subject, 'scores', trim(p_reason), auth.uid()) returning score_recalls.id into id;
  return id;
end $$;
create or replace function public.decide_recall(p_recall uuid, p_approve boolean, p_note text default null) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); r public.score_recalls%rowtype;
begin
  select * into r from public.score_recalls where id = p_recall and school_id = sc and status = 'pending';
  if not found then raise exception 'Request not found or already decided' using errcode = '23503'; end if;
  update public.score_recalls set status = case when p_approve then 'approved' else 'rejected' end, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_recall;
  if p_approve and r.kind = 'scores' then
    update public.scores set status = 'returned', return_reason = 'Reopened on request: ' || r.reason
    where school_id = sc and term_id = r.term_id and class_id = r.class_id and (r.subject_id is null or subject_id = r.subject_id) and status in ('submitted','approved');
  end if;
end $$;

-- ---------- results ----------
-- per-student totals for a class in a term; average = total / number of subjects the student offers (approved scores only)
create or replace function public.class_results(p_term uuid, p_class uuid) returns table (student_id uuid, admission_no text, full_name text, subjects_offered int, subjects_scored int, total numeric, average numeric, rank_pos int)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare sc uuid := public.cur_school();
begin
  if not (public.is_admin() or (public.is_staff() and public.teaches_class(p_class))) then raise exception 'Not allowed' using errcode = '42501'; end if;
  return query
  with base as (
    select s.id sid, s.admission_no adm, s.first_name || ' ' || s.last_name nm,
      (select count(*)::int from public.student_subjects ss join public.class_subjects cs on cs.subject_id = ss.subject_id and cs.class_id = p_class where ss.student_id = s.id) offered,
      (select count(*)::int from public.scores x where x.student_id = s.id and x.term_id = p_term and x.class_id = p_class and x.status = 'approved') scored,
      (select coalesce(sum(x.total), 0) from public.scores x where x.student_id = s.id and x.term_id = p_term and x.class_id = p_class and x.status = 'approved') tot
    from public.enrollments e join public.students s on s.id = e.student_id
    where e.term_id = p_term and e.class_id = p_class and e.school_id = sc)
  select sid, adm, nm, offered, scored, tot, case when offered > 0 then round(tot / offered, 2) else 0 end avg,
    (rank() over (order by case when offered > 0 then tot / offered else 0 end desc))::int
  from base order by 8, nm;
end $$;

create or replace function public.publish_results(p_term uuid, p_class uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); pending int;
begin
  perform public._term_ok(p_term, sc);
  select count(*) into pending from public.scores where school_id = sc and term_id = p_term and class_id = p_class and status <> 'approved';
  if pending > 0 then raise exception '% score(s) are not approved yet', pending using errcode = '23514'; end if;
  if not exists (select 1 from public.scores where school_id = sc and term_id = p_term and class_id = p_class) then raise exception 'There are no scores to publish' using errcode = '23514'; end if;
  insert into public.report_publications (school_id, term_id, class_id, published_by) values (sc, p_term, p_class, auth.uid()) on conflict do nothing;
  update public.term_reports set status = 'approved' where school_id = sc and term_id = p_term and class_id = p_class and status in ('draft','submitted','returned');
end $$;
create or replace function public.unpublish_results(p_term uuid, p_class uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin delete from public.report_publications where school_id = sc and term_id = p_term and class_id = p_class; end $$;
grant delete on public.report_publications to authenticated;

-- the full report card of one student for one term, as JSON (explicit authorisation inside)
create or replace function public.student_report(p_student uuid, p_term uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare st public.students%rowtype; sc public.schools%rowtype; tm public.academic_terms%rowtype; cl uuid; role text := public.cur_role(); res jsonb; subs jsonb; pos int; ofc int; tr public.term_reports%rowtype; traits jsonb; offered int; tot numeric;
begin
  if auth.uid() is null or not public.mfa_ok() then raise exception 'Please sign in' using errcode = '42501'; end if;
  select * into st from public.students where id = p_student and deleted_at is null;
  if not found then raise exception 'Student not found' using errcode = '23503'; end if;
  select * into tm from public.academic_terms where id = p_term and school_id = st.school_id;
  if not found then raise exception 'Unknown term' using errcode = '23503'; end if;
  select class_id into cl from public.enrollments where student_id = p_student and term_id = p_term;
  cl := coalesce(cl, st.class_id);
  if role in ('parent','student') then
    if p_student not in (select public.my_children()) or not public.is_published(p_term, cl) then raise exception 'Results are not published yet' using errcode = '42501'; end if;
  elsif role = 'admin' then if st.school_id <> public.cur_school() then raise exception 'Not allowed' using errcode = '42501'; end if;
  elsif role = 'teacher' then if st.school_id <> public.cur_school() or not public.leads_class(cl) then raise exception 'Only the class teacher can open report cards' using errcode = '42501'; end if;
  else raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into sc from public.schools where id = st.school_id;
  select coalesce(jsonb_agg(jsonb_build_object('subject', sub.name, 'ca1', x.ca1, 'ca2', x.ca2, 'exam', x.exam, 'total', x.total, 'grade', public.grade_for(sc.id, x.total), 'remark', public.remark_for(sc.id, x.total),
      'class_avg', (select round(avg(y.total), 1) from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved'),
      'highest', (select max(y.total) from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved'),
      'lowest', (select min(y.total) from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved'),
      'position', (select count(*) + 1 from public.scores y where y.term_id = p_term and y.class_id = cl and y.subject_id = x.subject_id and y.status = 'approved' and y.total > x.total)) order by sub.name), '[]'::jsonb)
    into subs from public.scores x join public.subjects sub on sub.id = x.subject_id
    where x.student_id = p_student and x.term_id = p_term and x.class_id = cl and x.status = 'approved';
  select coalesce(sum(x.total), 0) into tot from public.scores x where x.student_id = p_student and x.term_id = p_term and x.class_id = cl and x.status = 'approved';
  select count(*)::int into offered from public.student_subjects ss join public.class_subjects cs on cs.subject_id = ss.subject_id and cs.class_id = cl where ss.student_id = p_student;
  select r.rank_pos, (select count(*) from public.enrollments where term_id = p_term and class_id = cl)::int into pos, ofc
  from (select q.student_id, (rank() over (order by case when q.offered > 0 then q.total / q.offered else 0 end desc))::int as rank_pos
        from (select e.student_id,
                (select count(*) from public.student_subjects ss join public.class_subjects cs on cs.subject_id = ss.subject_id and cs.class_id = cl where ss.student_id = e.student_id) offered,
                (select coalesce(sum(x.total), 0) from public.scores x where x.student_id = e.student_id and x.term_id = p_term and x.class_id = cl and x.status = 'approved') total
              from public.enrollments e where e.term_id = p_term and e.class_id = cl) q) r where r.student_id = p_student;
  select * into tr from public.term_reports where student_id = p_student and term_id = p_term;
  select coalesce(jsonb_agg(jsonb_build_object('kind', t.kind, 'name', t.name, 'rating', r.rating) order by t.kind, t.sort, t.name), '[]'::jsonb) into traits
    from public.trait_ratings r join public.school_traits t on t.id = r.trait_id where r.student_id = p_student and r.term_id = p_term;
  return jsonb_build_object(
    'school', jsonb_build_object('name', sc.name, 'address', sc.address, 'phone', sc.phone, 'email', sc.email, 'motto', sc.motto, 'logo_path', sc.logo_path, 'ca1_max', sc.ca1_max, 'ca2_max', sc.ca2_max, 'exam_max', sc.exam_max, 'settings', sc.settings),
    'student', jsonb_build_object('id', st.id, 'name', st.first_name || ' ' || st.last_name || coalesce(' ' || st.other_names, ''), 'admission_no', st.admission_no, 'gender', st.gender, 'photo_path', st.photo_path),
    'class', (select name || case when arm <> '' then ' ' || arm else '' end from public.classes where id = cl),
    'term', jsonb_build_object('session', tm.session, 'term', tm.term, 'next_term_begins', tm.next_term_begins, 'days_open', tm.days_open, 'ends_on', tm.ends_on),
    'subjects', subs, 'total', tot, 'subjects_offered', offered, 'average', case when offered > 0 then round(tot / offered, 2) else 0 end,
    'position', pos, 'class_size', ofc, 'grade', public.grade_for(sc.id, case when offered > 0 then tot / offered else 0 end),
    'attendance', jsonb_build_object('present', tr.days_present, 'open', coalesce(tr.days_open, tm.days_open)),
    'comments', jsonb_build_object('teacher', tr.teacher_comment, 'head', tr.head_comment),
    'traits', traits,
    'grade_scale', (select coalesce(jsonb_agg(jsonb_build_object('min', min_score, 'grade', grade, 'remark', remark) order by min_score desc), '[]'::jsonb) from public.grade_scales where school_id = sc.id));
end $$;

-- ---------- promotion ----------
create or replace function public.promote_students(p_students uuid[], p_to_class uuid, p_graduate boolean default false) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int;
begin
  if p_graduate then
    update public.students set status = 'graduated' where school_id = sc and id = any (p_students) and deleted_at is null;
  else
    if not exists (select 1 from public.classes where id = p_to_class and school_id = sc and deleted_at is null) then raise exception 'Choose the new class' using errcode = '23503'; end if;
    update public.students set class_id = p_to_class, student_type = 'returning' where school_id = sc and id = any (p_students) and deleted_at is null and status = 'active';
  end if;
  get diagnostics n = row_count; return n;
end $$;

-- ---------- codes ----------
create or replace function public.next_code(p_kind text) returns text language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar','teacher']);
begin
  if p_kind not in ('ADM','FAM','VEN') then raise exception 'Unknown code type' using errcode = '22023'; end if;
  if not public.has_right('registrar') then raise exception 'Not allowed' using errcode = '42501'; end if;
  return public.next_doc_no(sc, p_kind);
end $$;

-- ---------- trash / restore ----------
create or replace function public.trash_item(p_kind text, p_id uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin
  if p_kind not in ('students','classes','subjects','families') then raise exception 'Unknown item' using errcode = '22023'; end if;
  if p_kind = 'students' and (exists (select 1 from public.payments where student_id = p_id) or exists (select 1 from public.scores where student_id = p_id)) then
    raise exception 'This student has payments or scores, so it cannot be removed. Mark the student as withdrawn instead.' using errcode = '23514'; end if;
  if p_kind = 'classes' and exists (select 1 from public.students where class_id = p_id and deleted_at is null) then raise exception 'Move the students out of this class first' using errcode = '23514'; end if;
  if p_kind = 'families' and exists (select 1 from public.students where family_id = p_id and deleted_at is null) then raise exception 'This family still has students' using errcode = '23514'; end if;
  execute format('update public.%I set deleted_at = now() where id = $1 and school_id = $2 and deleted_at is null', p_kind) using p_id, sc;
  if not found then raise exception 'Item not found' using errcode = '23503'; end if;
end $$;
create or replace function public.restore_item(p_kind text, p_id uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']);
begin
  if p_kind not in ('students','classes','subjects','families') then raise exception 'Unknown item' using errcode = '22023'; end if;
  execute format('update public.%I set deleted_at = null where id = $1 and school_id = $2 and deleted_at is not null', p_kind) using p_id, sc;
  if not found then raise exception 'Item not found' using errcode = '23503'; end if;
end $$;

-- ---------- admissions ----------
create or replace function public.accept_application(p_app uuid, p_class uuid) returns uuid language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher','bursar']); a public.admission_applications%rowtype; fam uuid; sid uuid;
begin
  if not public.has_right('registrar') then raise exception 'Not allowed' using errcode = '42501'; end if;
  select * into a from public.admission_applications where id = p_app and school_id = sc and status in ('new','reviewing') for update;
  if not found then raise exception 'Application not found or already decided' using errcode = '23503'; end if;
  if not exists (select 1 from public.classes where id = p_class and school_id = sc and deleted_at is null) then raise exception 'Choose a class' using errcode = '23503'; end if;
  insert into public.families (school_id, code, family_name, guardian_name, guardian_phone, guardian_email, address)
  values (sc, public.next_doc_no(sc, 'FAM'), a.child_last_name, a.parent_name, a.parent_phone, a.parent_email, a.address) returning id into fam;
  insert into public.students (school_id, admission_no, first_name, last_name, gender, date_of_birth, class_id, family_id, student_type, address)
  values (sc, public.next_doc_no(sc, 'ADM'), a.child_first_name, a.child_last_name, case when a.gender in ('Male','Female') then a.gender end, a.date_of_birth, p_class, fam, 'new', a.address) returning id into sid;
  update public.admission_applications set status = 'admitted', student_id = sid where id = p_app;
  return sid;
end $$;

-- ---------- dashboard numbers ----------
create or replace function public.dashboard_stats() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','bursar','teacher']); r text := public.cur_role(); o jsonb; t uuid;
begin
  select id into t from public.academic_terms where school_id = sc and is_current;
  o := jsonb_build_object('students', (select count(*) from public.students where school_id = sc and deleted_at is null and status = 'active'),
        'classes', (select count(*) from public.classes where school_id = sc and deleted_at is null),
        'staff', (select count(*) from public.profiles where school_id = sc and role in ('admin','bursar','teacher') and active));
  if r in ('admin','bursar') then
    o := o || jsonb_build_object(
      'billed', (select coalesce(sum(greatest(0, g.gross - b.discount)), 0) from public.bills b join lateral (select coalesce(sum(amount),0) gross from public.bill_items where bill_id = b.id) g on true where b.school_id = sc and b.status = 'open' and b.term_id = t),
      'collected', (select coalesce(sum(amount), 0) from public.payments where school_id = sc and status = 'posted' and created_at >= (select coalesce(starts_on, date '1970-01-01') from public.academic_terms where id = t)),
      'collected_today', (select coalesce(sum(amount), 0) from public.payments where school_id = sc and status = 'posted' and paid_on = current_date),
      'owed', (select coalesce(sum(greatest(public.student_balance(s.id), 0)), 0) from public.students s where s.school_id = sc and s.deleted_at is null),
      'pending_expenses', (select count(*) from public.expenses where school_id = sc and status = 'pending'));
  end if;
  if r = 'admin' then
    o := o || jsonb_build_object('scores_waiting', (select count(distinct (class_id, subject_id)) from public.scores where school_id = sc and term_id = t and status = 'submitted'),
      'recalls_waiting', (select count(*) from public.score_recalls where school_id = sc and status = 'pending'),
      'applications_new', (select count(*) from public.admission_applications where school_id = sc and status = 'new'),
      'complaints_open', (select count(*) from public.complaints where school_id = sc and status = 'open'),
      'absent_today', (select count(*) from public.attendance where school_id = sc and att_date = current_date and status = 'absent'));
  end if;
  return o;
end $$;

-- ---------- CBT ----------
create or replace function public._cbt_grade(p_attempt uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare a public.cbt_attempts%rowtype; q record; ans jsonb; ok boolean; m numeric; v_score numeric := 0; v_tot numeric := 0; acc jsonb;
begin
  select * into a from public.cbt_attempts where id = p_attempt for update;
  if a.status <> 'in_progress' then return; end if;
  for q in select cq.id, cq.qtype, cq.marks, k.answer key from public.cbt_questions cq join public.cbt_answer_keys k on k.question_id = cq.id where cq.exam_id = a.exam_id loop
    v_tot := v_tot + q.marks;
    select answer into ans from public.cbt_responses where attempt_id = p_attempt and question_id = q.id;
    ok := false;
    if ans is not null and ans <> 'null'::jsonb then
      if q.qtype = 'short' then
        ok := exists (select 1 from jsonb_array_elements_text(q.key) k where lower(trim(k)) = lower(trim(ans #>> '{}')));
      else ok := (ans = q.key); end if;
    end if;
    m := case when ok then q.marks else 0 end; v_score := v_score + m;
    insert into public.cbt_responses (attempt_id, question_id, school_id, answer, is_correct, marks_awarded) values (p_attempt, q.id, a.school_id, ans, ok, m)
    on conflict (attempt_id, question_id) do update set is_correct = ok, marks_awarded = m;
  end loop;
  update public.cbt_attempts set score = v_score, total_marks = v_tot, submitted_at = least(now(), a.deadline), status = case when now() > a.deadline + interval '15 seconds' then 'expired' else 'submitted' end where id = p_attempt;
end $$;
revoke execute on function public._cbt_grade(uuid) from public, anon, authenticated;

create or replace function public._cbt_student() returns public.students language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.students%rowtype;
begin
  if public.cur_role() <> 'student' then raise exception 'Only students take CBT exams' using errcode = '42501'; end if;
  select * into s from public.students where user_id = auth.uid() and deleted_at is null and status = 'active';
  if not found then raise exception 'No student record is linked to your login' using errcode = '23503'; end if;
  return s;
end $$;
revoke execute on function public._cbt_student() from public, anon, authenticated;

create or replace function public._cbt_payload(p_attempt uuid) returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare a public.cbt_attempts%rowtype; ex public.cbt_exams%rowtype; qs jsonb;
begin
  select * into a from public.cbt_attempts where id = p_attempt;
  select * into ex from public.cbt_exams where id = a.exam_id;
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'qtype', q.qtype, 'body', q.body, 'options', q.options, 'marks', q.marks,
      'answer', (select r.answer from public.cbt_responses r where r.attempt_id = p_attempt and r.question_id = q.id)) order by o.ord), '[]'::jsonb) into qs
    from jsonb_array_elements_text(a.question_order) with ordinality o(qid, ord) join public.cbt_questions q on q.id = o.qid::uuid;
  return jsonb_build_object('attempt_id', a.id, 'deadline', a.deadline, 'server_now', now(), 'title', ex.title, 'instructions', ex.instructions, 'shuffle_options', ex.shuffle_options, 'questions', qs);
end $$;
revoke execute on function public._cbt_payload(uuid) from public, anon, authenticated;

create or replace function public.cbt_start(p_exam uuid) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student(); ex public.cbt_exams%rowtype; a public.cbt_attempts%rowtype; used int; ord jsonb;
begin
  perform public.rate_limit_me('cbt_start', 20, 60);
  select * into ex from public.cbt_exams where id = p_exam and school_id = s.school_id and status = 'published' and class_id = s.class_id;
  if not found then raise exception 'This exam is not available to you' using errcode = '42501'; end if;
  if ex.opens_at is not null and now() < ex.opens_at then raise exception 'This exam has not opened yet' using errcode = '23514'; end if;
  if ex.closes_at is not null and now() > ex.closes_at then raise exception 'This exam is closed' using errcode = '23514'; end if;
  -- resume an unfinished attempt
  select * into a from public.cbt_attempts where exam_id = p_exam and student_id = s.id and status = 'in_progress' order by started_at desc limit 1;
  if found then
    if now() > a.deadline then perform public._cbt_grade(a.id); raise exception 'Your time for this exam has ended' using errcode = '23514'; end if;
    return public._cbt_payload(a.id);
  end if;
  select count(*) into used from public.cbt_attempts where exam_id = p_exam and student_id = s.id;
  if used >= ex.max_attempts then raise exception 'You have used all your attempts for this exam' using errcode = '23514'; end if;
  select coalesce(jsonb_agg(id order by case when ex.shuffle_questions then random() else sort end, sort), '[]'::jsonb) into ord from public.cbt_questions where exam_id = p_exam;
  if jsonb_array_length(ord) = 0 then raise exception 'This exam has no questions' using errcode = '23514'; end if;
  insert into public.cbt_attempts (school_id, exam_id, student_id, deadline, question_order)
  values (s.school_id, p_exam, s.id, least(now() + make_interval(mins => ex.duration_min), coalesce(ex.closes_at + interval '1 minute', 'infinity'::timestamptz)), ord) returning * into a;
  return public._cbt_payload(a.id);
end $$;

create or replace function public.cbt_save_answer(p_attempt uuid, p_question uuid, p_answer jsonb) returns timestamptz language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student(); a public.cbt_attempts%rowtype;
begin
  perform public.rate_limit_me('cbt_save', 240, 60);
  select * into a from public.cbt_attempts where id = p_attempt and student_id = s.id;
  if not found then raise exception 'Attempt not found' using errcode = '23503'; end if;
  if a.status <> 'in_progress' or now() > a.deadline + interval '5 seconds' then raise exception 'Time is up' using errcode = '23514'; end if;
  if not exists (select 1 from public.cbt_questions where id = p_question and exam_id = a.exam_id) then raise exception 'Unknown question' using errcode = '23503'; end if;
  if p_answer is not null and length(p_answer::text) > 2000 then raise exception 'Answer too long' using errcode = '22001'; end if;
  insert into public.cbt_responses (attempt_id, question_id, school_id, answer) values (p_attempt, p_question, a.school_id, p_answer)
  on conflict (attempt_id, question_id) do update set answer = excluded.answer;
  return a.deadline;
end $$;

create or replace function public.cbt_submit(p_attempt uuid) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student(); a public.cbt_attempts%rowtype; ex public.cbt_exams%rowtype;
begin
  select * into a from public.cbt_attempts where id = p_attempt and student_id = s.id;
  if not found then raise exception 'Attempt not found' using errcode = '23503'; end if;
  perform public._cbt_grade(p_attempt);
  select * into a from public.cbt_attempts where id = p_attempt;
  select * into ex from public.cbt_exams where id = a.exam_id;
  return jsonb_build_object('status', a.status, 'show_result', ex.show_result, 'score', case when ex.show_result then a.score end, 'total', case when ex.show_result then a.total_marks end);
end $$;

-- the student's own list of exams (published, for their class) with attempt state; no answers, no keys
create or replace function public.cbt_my_exams() returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare s public.students := public._cbt_student();
begin
  return coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'subject', (select name from public.subjects where id = e.subject_id), 'duration_min', e.duration_min,
      'opens_at', e.opens_at, 'closes_at', e.closes_at, 'max_attempts', e.max_attempts,
      'attempts', (select count(*) from public.cbt_attempts a where a.exam_id = e.id and a.student_id = s.id),
      'in_progress', exists (select 1 from public.cbt_attempts a where a.exam_id = e.id and a.student_id = s.id and a.status = 'in_progress' and a.deadline > now()),
      'best', case when e.show_result then (select max(a.score) from public.cbt_attempts a where a.exam_id = e.id and a.student_id = s.id and a.status <> 'in_progress') end,
      'total', (select sum(marks) from public.cbt_questions where exam_id = e.id)) order by e.created_at desc)
    from public.cbt_exams e where e.school_id = s.school_id and e.status = 'published' and e.class_id = s.class_id), '[]'::jsonb);
end $$;

create or replace function public.cbt_publish(p_exam uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); ex public.cbt_exams%rowtype; missing int;
begin
  select * into ex from public.cbt_exams where id = p_exam and school_id = sc and status = 'draft';
  if not found then raise exception 'Exam not found or already published' using errcode = '23503'; end if;
  if ex.created_by <> auth.uid() and public.cur_role() <> 'admin' then raise exception 'Not allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.cbt_questions where exam_id = p_exam) then raise exception 'Add questions first' using errcode = '23514'; end if;
  select count(*) into missing from public.cbt_questions q where q.exam_id = p_exam and not exists (select 1 from public.cbt_answer_keys k where k.question_id = q.id);
  if missing > 0 then raise exception '% question(s) have no answer key', missing using errcode = '23514'; end if;
  update public.cbt_exams set status = 'published' where id = p_exam;
end $$;
create or replace function public.cbt_close(p_exam uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); a record;
begin
  update public.cbt_exams set status = 'closed' where id = p_exam and school_id = sc and status = 'published' and (created_by = auth.uid() or public.cur_role() = 'admin');
  if not found then raise exception 'Exam not found' using errcode = '23503'; end if;
  for a in select id from public.cbt_attempts where exam_id = p_exam and status = 'in_progress' loop perform public._cbt_grade(a.id); end loop;
end $$;

-- send CBT results into the score sheet (draft), scaled to the CA1 / CA2 / Exam maximum
create or replace function public.cbt_push_to_scores(p_exam uuid, p_field text) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin','teacher']); ex public.cbt_exams%rowtype; s public.schools%rowtype; r record; n int := 0; mx numeric; v numeric;
begin
  if p_field not in ('ca1','ca2','exam') then raise exception 'Choose CA1, CA2 or Exam' using errcode = '22023'; end if;
  select * into ex from public.cbt_exams where id = p_exam and school_id = sc and status in ('published','closed');
  if not found then raise exception 'Exam not found' using errcode = '23503'; end if;
  if ex.subject_id is null or ex.term_id is null then raise exception 'Set the subject and term on the exam first' using errcode = '23514'; end if;
  if not public._can_mark(ex.class_id, ex.subject_id) then raise exception 'You do not teach this subject in this class' using errcode = '42501'; end if;
  select * into s from public.schools where id = sc;
  mx := case p_field when 'ca1' then s.ca1_max when 'ca2' then s.ca2_max else s.exam_max end;
  for r in select a.student_id, max(a.score / nullif(a.total_marks, 0)) pct from public.cbt_attempts a where a.exam_id = p_exam and a.status <> 'in_progress' group by a.student_id loop
    v := round(coalesce(r.pct, 0) * mx, 2);
    begin
      if p_field = 'ca1' then
        insert into public.scores (school_id, term_id, class_id, subject_id, student_id, ca1) values (sc, ex.term_id, ex.class_id, ex.subject_id, r.student_id, v)
        on conflict (term_id, student_id, subject_id) do update set ca1 = excluded.ca1;
      elsif p_field = 'ca2' then
        insert into public.scores (school_id, term_id, class_id, subject_id, student_id, ca2) values (sc, ex.term_id, ex.class_id, ex.subject_id, r.student_id, v)
        on conflict (term_id, student_id, subject_id) do update set ca2 = excluded.ca2;
      else
        insert into public.scores (school_id, term_id, class_id, subject_id, student_id, exam) values (sc, ex.term_id, ex.class_id, ex.subject_id, r.student_id, v)
        on conflict (term_id, student_id, subject_id) do update set exam = excluded.exam;
      end if;
      n := n + 1;
    exception when others then null;   -- locked or not offered: skipped
    end;
  end loop;
  return n;
end $$;

-- ---------- import from the old EduKIT app (admin only, idempotent, audited) ----------
create or replace function public.import_enroll(p_term uuid, p_rows jsonb) returns int language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); n int := 0; r jsonb;
begin
  perform public._term_ok(p_term, sc);
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into public.enrollments (student_id, term_id, class_id, school_id)
    select (r ->> 'student_id')::uuid, p_term, (r ->> 'class_id')::uuid, sc
    where exists (select 1 from public.students where id = (r ->> 'student_id')::uuid and school_id = sc)
      and exists (select 1 from public.classes where id = (r ->> 'class_id')::uuid and school_id = sc)
    on conflict (student_id, term_id) do nothing;
    if found then n := n + 1; end if;
  end loop;
  return n;
end $$;

create or replace function public.import_bills(p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); r jsonb; bid uuid; gross numeric; made int := 0; skipped int := 0; errs jsonb := '[]'::jsonb; d numeric;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    begin
      if exists (select 1 from public.bills where school_id = sc and bill_no = r ->> 'bill_no') then skipped := skipped + 1; continue; end if;
      if not exists (select 1 from public.students where id = (r ->> 'student_id')::uuid and school_id = sc) then raise exception 'student not found'; end if;
      if not exists (select 1 from public.academic_terms where id = (r ->> 'term_id')::uuid and school_id = sc) then raise exception 'term not found'; end if;
      if exists (select 1 from public.bills where student_id = (r ->> 'student_id')::uuid and term_id = (r ->> 'term_id')::uuid and status = 'open') then skipped := skipped + 1; continue; end if;
      perform set_config('app.bill_edit', '1', true);
      insert into public.bills (school_id, student_id, term_id, class_id, bill_no, student_type, created_by)
      values (sc, (r ->> 'student_id')::uuid, (r ->> 'term_id')::uuid, (r ->> 'class_id')::uuid, r ->> 'bill_no', coalesce(nullif(r ->> 'student_type', ''), 'returning'), auth.uid()) returning id into bid;
      insert into public.bill_items (bill_id, school_id, item_name, amount)
      select bid, sc, left(coalesce(nullif(trim(i ->> 'name'), ''), 'Fee'), 120), greatest(0, coalesce((i ->> 'amount')::numeric, 0)) from jsonb_array_elements(coalesce(r -> 'items', '[]'::jsonb)) i;
      perform set_config('app.bill_edit', '', true);
      select coalesce(sum(amount), 0) into gross from public.bill_items where bill_id = bid;
      d := least(greatest(coalesce((r ->> 'discount')::numeric, 0), 0), gross);
      if d > 0 then update public.bills set discount = d, discount_reason = left(coalesce(nullif(r ->> 'reason', ''), 'Imported discount'), 150) where id = bid; end if;
      made := made + 1;
    exception when others then
      perform set_config('app.bill_edit', '', true);
      errs := errs || jsonb_build_object('bill_no', r ->> 'bill_no', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', made, 'skipped', skipped, 'errors', errs);
end $$;

create or replace function public.import_payments(p_rows jsonb) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare sc uuid := public._need(array['admin']); r jsonb; made int := 0; skipped int := 0; errs jsonb := '[]'::jsonb; m text; rn text; ref text;
begin
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    begin
      rn := left(coalesce(nullif(trim(r ->> 'receipt_no'), ''), 'IMP-' || substr(md5(r::text), 1, 8)), 40);
      if exists (select 1 from public.payments where school_id = sc and receipt_no = rn) then skipped := skipped + 1; continue; end if;
      if not exists (select 1 from public.students where id = (r ->> 'student_id')::uuid and school_id = sc) then raise exception 'student not found'; end if;
      m := case when (r ->> 'method') in ('cash','transfer','pos','cheque','online') then r ->> 'method' else 'cash' end;
      ref := nullif(trim(r ->> 'reference'), '');
      if m <> 'cash' and ref is not null and exists (select 1 from public.payments where school_id = sc and lower(reference) = lower(ref) and status = 'posted' and method <> 'cash') then ref := ref || '#' || rn; end if;
      insert into public.payments (school_id, student_id, amount, method, reference, paid_on, receipt_no, received_by)
      values (sc, (r ->> 'student_id')::uuid, (r ->> 'amount')::numeric, m, ref, coalesce(nullif(r ->> 'paid_on', '')::date, current_date), rn, auth.uid());
      made := made + 1;
    exception when others then errs := errs || jsonb_build_object('receipt_no', r ->> 'receipt_no', 'error', sqlerrm);
    end;
  end loop;
  return jsonb_build_object('created', made, 'skipped', skipped, 'errors', errs);
end $$;

-- ---------- grants ----------
do $$ declare f text; begin
  foreach f in array array[
    'whoami()','rate_limit_me(text,int,int)','log_security_event(text,jsonb)','owner_create_school(text,text)','owner_set_school_active(uuid,boolean)',
    'open_term(text,int,date,date,date,int)','set_current_term(uuid)','create_bill(uuid,uuid,numeric,text,uuid[])','bulk_create_bills(uuid,uuid)','set_bill_discount(uuid,numeric,text)',
    'bill_add_item(uuid,text,numeric)','bill_remove_item(uuid)','void_bill(uuid,text)','set_opening_balance(uuid,numeric,text)','record_payment(uuid,numeric,text,text,date,uuid)',
    'record_family_payment(uuid,numeric,text,text,date)','void_payment(uuid,text)','write_off_debt(uuid,numeric,text)','submit_scores(uuid,uuid,uuid)','approve_scores(uuid,uuid,uuid)',
    'return_scores(uuid,uuid,uuid,text)','request_recall(uuid,uuid,uuid,text)','decide_recall(uuid,boolean,text)','class_results(uuid,uuid)','publish_results(uuid,uuid)','unpublish_results(uuid,uuid)',
    'student_report(uuid,uuid)','promote_students(uuid[],uuid,boolean)','next_code(text)','trash_item(text,uuid)','restore_item(text,uuid)','accept_application(uuid,uuid)','dashboard_stats()',
    'cbt_start(uuid)','cbt_save_answer(uuid,uuid,jsonb)','cbt_submit(uuid)','cbt_my_exams()','cbt_publish(uuid)','cbt_close(uuid)','cbt_push_to_scores(uuid,text)','import_enroll(uuid,jsonb)','import_bills(jsonb)','import_payments(jsonb)','grade_for(uuid,numeric)','remark_for(uuid,numeric)']
  loop execute format('grant execute on function public.%s to authenticated', f); end loop;
end $$;
-- service role only (Netlify Functions): lockout + rate limiting
revoke execute on function public.hit_rate_limit(text,int,int), public.login_locked(text,text), public.login_record(text,text,boolean) from public, anon, authenticated;
grant execute on function public.hit_rate_limit(text,int,int), public.login_locked(text,text), public.login_record(text,text,boolean) to service_role;
revoke execute on function public._need(text[]), public._term_ok(uuid,uuid), public._term_no(uuid), public._can_mark(uuid,uuid) from public, anon, authenticated;
