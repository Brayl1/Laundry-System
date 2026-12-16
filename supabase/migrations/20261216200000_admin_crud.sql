-- Admin CRUD: edit and delete customers, rename and delete staff.

-- ---------------------------------------------------------------- customers
create or replace view public.customer_stats
with (security_invoker = true) as
select
  c.id,
  c.name,
  c.phone,
  c.created_at,
  count(o.id)::int                  as order_count,
  coalesce(sum(o.subtotal), 0)      as total_spent,
  max(o.created_at)                 as last_order_at,
  c.address
from public.customers c
left join public.orders o on o.customer_id = c.id
group by c.id;

create policy "admin update customers" on public.customers for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- Orders and ledger entries point at the customer with "on delete restrict",
-- so only a customer with no history can be deleted.
create policy "admin delete customers" on public.customers for delete to authenticated
  using (public.is_admin());

-- ---------------------------------------------------------------- staff
create or replace function public.admin_rename_staff(p_id uuid, p_display_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can manage staff';
  end if;
  if coalesce(trim(p_display_name), '') = '' then
    raise exception 'Enter a name';
  end if;
  update public.profiles set display_name = trim(p_display_name) where id = p_id;
  if not found then
    raise exception 'Staff member not found';
  end if;
end;
$$;

-- Removes the account for good. Someone who has taken orders or appears in the audit log
-- keeps their account (history must stay readable): deactivate them instead.
create or replace function public.admin_delete_staff(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can manage staff';
  end if;
  if p_id = auth.uid() then
    raise exception 'You cannot delete your own account';
  end if;
  if not exists (select 1 from public.profiles where id = p_id) then
    raise exception 'Staff member not found';
  end if;
  begin
    delete from auth.users where id = p_id;
  exception when foreign_key_violation then
    raise exception 'This staff member has orders or history, so the account cannot be deleted. Deactivate it instead.';
  end;
end;
$$;

revoke all on function public.admin_rename_staff(uuid, text) from public;
revoke all on function public.admin_delete_staff(uuid) from public;
grant execute on function public.admin_rename_staff(uuid, text) to authenticated;
grant execute on function public.admin_delete_staff(uuid) to authenticated;
