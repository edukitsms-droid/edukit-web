-- EduKIT Web  |  08_first_owner.sql  (run ONCE, by you, in the Supabase SQL editor)
-- 1) In Supabase > Authentication > Users, click "Add user" and create YOUR login (email + strong password).
-- 2) Replace the email and name below, then run this file. It makes that login the platform owner.
-- 3) Sign in at /login.html, open Security and turn on 2-step login (the owner must use it).
insert into public.profiles (id, role, full_name, email)
select id, 'owner', 'Platform Owner', email from auth.users where lower(email) = lower('edukitsms@gmail.com')
on conflict (id) do nothing;
