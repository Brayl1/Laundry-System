-- Branding logo: an admin uploads a PNG; it replaces the droplet icon everywhere, including the login page.

alter table public.settings add column logo_path text;

-- Public bucket: the logo is shown before sign-in. PNG only, up to 1 MB. Only an admin can add or remove one.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 1048576, array['image/png'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "admin read branding" on storage.objects for select to authenticated
  using (bucket_id = 'branding' and public.is_admin());
create policy "admin add branding" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.is_admin() and lower(storage.extension(name)) = 'png');
create policy "admin remove branding" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and public.is_admin());

-- The return type changes, so the function is replaced rather than altered.
drop function public.get_branding();
create function public.get_branding()
returns table (app_name text, app_tagline text, brand_color text, logo_path text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.app_name, s.app_tagline, s.brand_color, s.logo_path from public.settings s where s.id = 1;
$$;

revoke all on function public.get_branding() from public;
grant execute on function public.get_branding() to anon, authenticated;
