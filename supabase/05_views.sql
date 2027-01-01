-- EduKIT Web  |  05_views.sql
-- Read-only views. security_invoker = on means the caller's own RLS applies (a parent only sees their own children's rows).

-- one row per open bill with FIFO allocation of the student's payments (opening balance first, then oldest bills)
create or replace view public.v_bill_status with (security_invoker = on) as
with g as (
  select b.id, b.school_id, b.student_id, b.term_id, b.bill_no, b.discount, b.created_at, t.session, t.term,
         coalesce((select sum(amount) from public.bill_items bi where bi.bill_id = b.id), 0) gross
  from public.bills b join public.academic_terms t on t.id = b.term_id where b.status = 'open'),
n as (select g.*, greatest(0, gross - discount) net from g),
cr as (
  select s.id student_id,
    coalesce((select sum(amount) from public.payments p where p.student_id = s.id and p.status = 'posted'), 0)
  + coalesce((select sum(amount) from public.write_offs w where w.student_id = s.id), 0) credit,
    coalesce((select amount from public.opening_balances o where o.student_id = s.id), 0) opening
  from public.students s),
c as (
  select n.*, cr.credit, cr.opening,
    cr.opening + coalesce(sum(n.net) over (partition by n.student_id order by n.session, n.term, n.created_at, n.id rows between unbounded preceding and 1 preceding), 0) before_this
  from n join cr on cr.student_id = n.student_id)
select id as bill_id, school_id, student_id, term_id, bill_no, session, term, gross, discount, net,
       least(net, greatest(0, credit - before_this)) as paid,
       net - least(net, greatest(0, credit - before_this)) as balance
from c;

create or replace view public.v_student_balances with (security_invoker = on) as
select s.id as student_id, s.school_id, s.admission_no, s.first_name, s.last_name, s.class_id, s.family_id, s.status,
  coalesce(o.amount, 0) as opening,
  coalesce(b.net, 0) as billed,
  coalesce(p.paid, 0) as paid,
  coalesce(w.written_off, 0) as written_off,
  coalesce(o.amount, 0) + coalesce(b.net, 0) - coalesce(p.paid, 0) - coalesce(w.written_off, 0) as balance
from public.students s
left join public.opening_balances o on o.student_id = s.id
left join (select student_id, sum(net) net from public.v_bill_status group by student_id) b on b.student_id = s.id
left join (select student_id, sum(amount) paid from public.payments where status = 'posted' group by student_id) p on p.student_id = s.id
left join (select student_id, sum(amount) written_off from public.write_offs group by student_id) w on w.student_id = s.id
where s.deleted_at is null;

create or replace view public.v_stock_levels with (security_invoker = on) as
select i.id as item_id, i.school_id, i.name, i.category, i.unit, i.selling_price, i.reorder_level, i.active,
  coalesce(sum(case when m.kind in ('in','return_in','adjust_up') then m.qty else -m.qty end), 0) as on_hand
from public.stock_items i left join public.stock_movements m on m.item_id = i.id
group by i.id;

create or replace view public.v_attendance_summary with (security_invoker = on) as
select school_id, student_id, class_id,
  count(*) filter (where status = 'present') present, count(*) filter (where status = 'late') late,
  count(*) filter (where status = 'absent') absent, count(*) filter (where status = 'excused') excused, count(*) total
from public.attendance group by school_id, student_id, class_id;

grant select on public.v_bill_status, public.v_student_balances, public.v_stock_levels, public.v_attendance_summary to authenticated;
