-- EduKIT Web  |  06_seed_defaults.sql
-- Default grading scale, report-card traits and a first term for every new school.
create or replace function public.bootstrap_school(p_school uuid) returns void language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.grade_scales (school_id, min_score, grade, remark) values
    (p_school, 0, 'F', 'Fail'), (p_school, 40, 'E', 'Pass'), (p_school, 45, 'D', 'Fair'), (p_school, 50, 'C', 'Good'),
    (p_school, 60, 'B', 'Very Good'), (p_school, 70, 'A', 'Excellent') on conflict do nothing;
  insert into public.school_traits (school_id, kind, name, sort) values
    (p_school,'affective','Punctuality',1),(p_school,'affective','Neatness',2),(p_school,'affective','Politeness',3),(p_school,'affective','Honesty',4),
    (p_school,'affective','Cooperation with others',5),(p_school,'affective','Leadership',6),(p_school,'affective','Attentiveness',7),
    (p_school,'psychomotor','Handwriting',1),(p_school,'psychomotor','Games and sports',2),(p_school,'psychomotor','Drawing and painting',3),(p_school,'psychomotor','Musical skills',4)
  on conflict do nothing;
  insert into public.fee_items (school_id, name) values (p_school,'Tuition') on conflict do nothing;
end $$;
revoke execute on function public.bootstrap_school(uuid) from public, anon, authenticated;
