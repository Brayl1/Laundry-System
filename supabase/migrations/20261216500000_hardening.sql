-- Security hardening from the Supabase advisor.

-- 1. Signed-out visitors may only read the branding and track an order. Everything else needs a staff sign-in.
--    (Trigger functions still fire without EXECUTE; is_admin/is_staff stay callable because policies use them.)
revoke execute on function public.accrue_ledger_interest() from anon;
revoke execute on function public.admin_delete_staff(uuid) from anon;
revoke execute on function public.admin_rename_staff(uuid, text) from anon;
revoke execute on function public.start_drying(uuid, uuid) from anon;
revoke execute on function public.apply_stock_movement() from anon, authenticated;
revoke execute on function public.check_stock_movement() from anon, authenticated;
revoke execute on function public.guard_bin_delete() from anon, authenticated;
revoke execute on function public.handle_new_user() from anon, authenticated;
revoke execute on function public.handle_order_status() from anon, authenticated;
revoke execute on function public.log_audit() from anon, authenticated;
revoke execute on function public.soft_delete() from anon, authenticated;

-- 2. Interest: the nightly job runs with no user; a signed-in caller must be active staff.
create or replace function public.accrue_ledger_interest()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rate  numeric;
  v_today date := (now() at time zone 'Asia/Manila')::date;
  v_count integer;
begin
  if auth.uid() is not null and not public.is_staff() then
    raise exception 'Only staff can add interest';
  end if;
  select ledger_interest_pct into v_rate from public.settings where id = 1;
  if coalesce(v_rate, 0) <= 0 then
    return 0;
  end if;

  insert into public.ledger_entries (customer_id, kind, amount, note, interest_for, created_by)
  select b.customer_id,
         'charge',
         round(b.total_owed * v_rate / 100, 2),
         format('Daily interest %s%% on %s', trim(trailing '.' from trim(trailing '0' from v_rate::text)), '₱' || to_char(b.total_owed, 'FM999G999G990D00')),
         v_today,
         null
  from public.customer_balances b
  where b.total_owed > 0
    and round(b.total_owed * v_rate / 100, 2) >= 0.01
  on conflict (customer_id, interest_for) where interest_for is not null do nothing;

  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- 3. Fixed search_path on the functions that did not have one.
alter function public.storage_fee_for set search_path = public;
alter function public.forbid_change() set search_path = public;
alter function public.addon_deleted_is_inactive() set search_path = public;
alter function public.supply_deleted_not_used() set search_path = public;

-- 4. Indexes for foreign keys used by joins and deletes.
create index if not exists ledger_entries_created_by_idx on public.ledger_entries (created_by);
create index if not exists order_addons_addon_idx on public.order_addons (addon_id);
create index if not exists order_payments_received_by_idx on public.order_payments (received_by);
create index if not exists orders_cashier_idx on public.orders (cashier_id);
create index if not exists orders_machine_idx on public.orders (machine_id);
create index if not exists sms_log_customer_idx on public.sms_log (customer_id);
create index if not exists stock_movements_order_idx on public.stock_movements (order_id);
create index if not exists stock_movements_user_idx on public.stock_movements (user_id);
