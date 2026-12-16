-- Branding: the web app's name, tagline and main color, set by an admin in Settings → Branding.
-- Separate from the shop info printed on receipts.

alter table public.settings
  add column app_name    text not null default 'Laundry System',
  add column app_tagline text not null default 'Laundry shop management',
  add column brand_color text not null default '#2563eb'
    constraint settings_brand_color_hex check (brand_color ~ '^#[0-9a-fA-F]{6}$');

-- The receipt shop name still had the old placeholder: move it to the new default name.
update public.settings set shop_name = 'Laundry System' where shop_name = 'Laundry POS';
alter table public.settings alter column shop_name set default 'Laundry System';

-- The login and tracking pages show the branding before anyone signs in,
-- so expose only these three fields to everyone.
create or replace function public.get_branding()
returns table (app_name text, app_tagline text, brand_color text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.app_name, s.app_tagline, s.brand_color from public.settings s where s.id = 1;
$$;

revoke all on function public.get_branding() from public;
grant execute on function public.get_branding() to anon, authenticated;
