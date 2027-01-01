-- EduKIT Web  |  07_storage.sql
-- Private bucket for school logos and student photos. Files live under "<school_id>/...".
-- Only members of that school can read; only admin / registrar can write; images only, max 1 MB.
-- (On a plain Postgres test database without Supabase Storage this file is skipped.)
do $$ begin
  if to_regclass('storage.buckets') is null then raise notice 'storage schema not found - skipped'; return; end if;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('school-files', 'school-files', false, 1048576, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do update set public = false, file_size_limit = 1048576, allowed_mime_types = excluded.allowed_mime_types;
  drop policy if exists "school files read" on storage.objects;
  drop policy if exists "school files write" on storage.objects;
  drop policy if exists "school files update" on storage.objects;
  execute $p$create policy "school files read" on storage.objects for select to authenticated
    using (bucket_id = 'school-files' and (storage.foldername(name))[1] = (select public.cur_school())::text and (select public.mfa_ok()))$p$;
  execute $p$create policy "school files write" on storage.objects for insert to authenticated
    with check (bucket_id = 'school-files' and (storage.foldername(name))[1] = (select public.cur_school())::text and (select public.has_right('registrar')))$p$;
  execute $p$create policy "school files update" on storage.objects for update to authenticated
    using (bucket_id = 'school-files' and (storage.foldername(name))[1] = (select public.cur_school())::text and (select public.has_right('registrar')))$p$;
end $$;
