-- Fixes for the open review issues, built on top of 20261104100000_paper_alignment.sql.
--
--   #10  Stop self-signup and stop taking the role from signup data
--   #11  Every read policy requires an active staff account
--   #3   Orders can be saved unpaid or part-paid; later payments only through record_payment (BR18, BR19)
--   #4   One source for what a customer owes: customer_balances (BR20, BR22, BR31)
--   #6   Stock changes only through stock_movements, and the stock always equals their sum (BR25)
--   #15  Audit every table BR30 covers; audit_log, order_payments and stock_movements are append-only
--   #12  Indexes so the audit log can be paged and filtered in the database
--   #13  Report numbers are calculated in the database (report_summary)
--   #14  Only the send-sms edge function writes sms_log
--   #16  Soft deletes for master data, reversing entries for the credit ledger, no ON DELETE that rewrites history
--   #5   Columns from Table 3 that were still missing (profiles.can_edit_records, customers.address, orders.notes)
--
-- Nothing in this file pauses an audit trigger.

-- ======================================================================== #10 sign-up
-- Before: handle_new_user copied `role` from the sign-up metadata, so anyone with the public anon key could call
-- supabase.auth.signUp({ ..., options: { data: { role: 'admin' } } }) and become an admin.
-- Now: the role and the active flag are only honoured when the row is created through a trusted path that sets
-- the transaction setting app.creating_staff (admin_create_staff and seed.sql). Any other new auth user gets an
-- inactive cashier profile, which has no rights anywhere (see #11). Sign-up is also off in config.toml.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trusted boolean := coalesce(current_setting('app.creating_staff', true), '') = 'on';
begin
  insert into public.profiles (id, username, display_name, role, active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data ->> 'display_name', split_part(new.email, '@', 1)),
    case
      when v_trusted then coalesce((new.raw_user_meta_data ->> 'role')::public.user_role, 'cashier')
      else 'cashier'
    end,
    v_trusted
  );
  return new;
end;
$$;

create or replace function public.admin_create_staff(
  p_username     text,
  p_display_name text,
  p_password     text,
  p_role         public.user_role
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id       uuid := gen_random_uuid();
  v_username text := lower(trim(p_username));
  v_name     text := trim(p_display_name);
  v_email    text;
begin
  if not public.is_admin() then
    raise exception 'Only admins can manage staff';
  end if;
  if v_username !~ '^[a-z0-9._-]{3,32}$' then
    raise exception 'Username must be 3-32 characters: letters, numbers, dot, dash or underscore';
  end if;
  if v_name = '' then
    raise exception 'Display name is required';
  end if;
  if length(p_password) < 6 then
    raise exception 'Password must be at least 6 characters';
  end if;
  if exists (select 1 from public.profiles where username = v_username) then
    raise exception 'That username is already taken';
  end if;

  v_email := v_username || '@laundry.local';

  -- Mark this transaction as a trusted staff creation so the profile trigger honours the role.
  perform set_config('app.creating_staff', 'on', true);

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated',
    v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}',
    jsonb_build_object('username', v_username, 'display_name', v_name, 'role', p_role),
    now(), now(), '', '', '', ''
  );

  insert into auth.identities (
    id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
  ) values (
    gen_random_uuid(), v_id, v_id::text,
    jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true),
    'email', now(), now(), now()
  );

  perform set_config('app.creating_staff', 'off', true);
end;
$$;

-- Accounts that already signed themselves up are not touched here, because the database cannot tell them apart from
-- real staff. Check Admin > Staff after upgrading and deactivate any account nobody created (see README).

-- ======================================================================== #11 read policies
-- Before: most "staff read ..." policies were `using (true)`, so any signed-in user, including a deactivated
-- account or a fresh sign-up, could read orders, customers, prices and staff names.
-- A person can always read their own profile so the app can tell a deactivated user why they are blocked.

drop policy "staff read profiles" on public.profiles;
create policy "staff read profiles" on public.profiles for select to authenticated
  using (public.is_staff() or id = auth.uid());

drop policy "staff read settings" on public.settings;
create policy "staff read settings" on public.settings for select to authenticated using (public.is_staff());

drop policy "staff read addons" on public.addons;
create policy "staff read addons" on public.addons for select to authenticated using (public.is_staff());

drop policy "staff read machines" on public.machines;
create policy "staff read machines" on public.machines for select to authenticated using (public.is_staff());

drop policy "staff read customers" on public.customers;
create policy "staff read customers" on public.customers for select to authenticated using (public.is_staff());

drop policy "staff read orders" on public.orders;
create policy "staff read orders" on public.orders for select to authenticated using (public.is_staff());

drop policy "staff read order addons" on public.order_addons;
create policy "staff read order addons" on public.order_addons for select to authenticated using (public.is_staff());

drop policy "staff read supplies" on public.supplies;
create policy "staff read supplies" on public.supplies for select to authenticated using (public.is_staff());

-- ======================================================================== #5 columns from Table 3

alter table public.profiles  add column can_edit_records boolean not null default false;
alter table public.customers add column address text check (address is null or char_length(address) <= 100);
alter table public.orders    add column notes text check (notes is null or char_length(notes) <= 500);
grant update (notes) on public.orders to authenticated;

-- ======================================================================== #16 history is never deleted
-- Foreign keys: a parent that other records point to can no longer be deleted, and deleting it never
-- cascades into or blanks out history. Master data is soft-deleted instead (triggers further down).

alter table public.orders
  drop constraint orders_customer_id_fkey,
  add constraint orders_customer_id_fkey foreign key (customer_id) references public.customers (id) on delete restrict,
  drop constraint orders_machine_id_fkey,
  add constraint orders_machine_id_fkey foreign key (machine_id) references public.machines (id) on delete restrict;

alter table public.order_addons
  drop constraint order_addons_order_id_fkey,
  add constraint order_addons_order_id_fkey foreign key (order_id) references public.orders (id) on delete restrict,
  drop constraint order_addons_addon_id_fkey,
  add constraint order_addons_addon_id_fkey foreign key (addon_id) references public.addons (id) on delete restrict;

alter table public.ledger_entries
  drop constraint ledger_entries_customer_id_fkey,
  add constraint ledger_entries_customer_id_fkey foreign key (customer_id) references public.customers (id) on delete restrict;

alter table public.order_machine_uses
  drop constraint order_machine_uses_order_id_fkey,
  add constraint order_machine_uses_order_id_fkey foreign key (order_id) references public.orders (id) on delete restrict;

alter table public.stock_movements
  drop constraint stock_movements_order_id_fkey,
  add constraint stock_movements_order_id_fkey foreign key (order_id) references public.orders (id) on delete restrict;

alter table public.audit_log
  drop constraint audit_log_actor_id_fkey,
  add constraint audit_log_actor_id_fkey foreign key (actor_id) references public.profiles (id) on delete restrict;

alter table public.addons   add column deleted_at timestamptz;
alter table public.machines add column deleted_at timestamptz;
alter table public.supplies add column deleted_at timestamptz;

-- A removed machine or supply must not block a new one with the same name.
alter table public.machines drop constraint machines_label_key;
create unique index machines_label_live_key on public.machines (label) where deleted_at is null;
alter table public.supplies drop constraint supplies_name_key;
create unique index supplies_name_live_key on public.supplies (name) where deleted_at is null;

-- ======================================================================== #3 unpaid and part-paid orders (BR18, BR19)
-- Before: the orders_first_payment trigger always inserted a payment of the full price, so an order could not be
-- saved unpaid or part-paid, and create_order always needed a payment method.
-- Now: create_order takes amount_paid. Left out = paid in full (as before), 0 = unpaid, anything between = part paid.
-- orders.payment_method is the method used at the counter, or null when nothing was paid then.

drop trigger orders_first_payment on public.orders;
drop function public.record_first_payment();

alter table public.orders alter column payment_method drop not null;

-- Payments are written only by create_order and record_payment, never edited or deleted.
drop policy "staff record payments" on public.order_payments;
revoke insert, update, delete on public.order_payments from authenticated, anon;
create index order_payments_created_idx on public.order_payments (created_at desc);

-- payload: { customer_type, customer_id?, service_type, weight_kg, addon_ids: uuid[], machine_id?,
--            payment_method?, amount_paid?, payment_reference? }
create or replace function public.create_order(payload jsonb)
returns public.orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_price        numeric;
  v_weight       numeric := (payload ->> 'weight_kg')::numeric;
  v_service      public.service_type := (payload ->> 'service_type')::public.service_type;
  v_addon_ids    uuid[] := coalesce(
    (select array_agg(value::uuid) from jsonb_array_elements_text(payload -> 'addon_ids')),
    '{}'
  );
  v_addons_total numeric;
  v_machine      uuid := nullif(payload ->> 'machine_id', '')::uuid;
  v_method       public.payment_method := nullif(payload ->> 'payment_method', '')::public.payment_method;
  v_wash         numeric;
  v_price_total  numeric;
  v_paid         numeric;
  v_order        public.orders;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_staff() then
    raise exception 'This account is deactivated';
  end if;
  if v_weight is null or v_weight <= 0 then
    raise exception 'Weight must be greater than zero';
  end if;

  select price_per_kg into v_price from public.settings where id = 1;

  select coalesce(sum(price), 0) into v_addons_total
  from public.addons where id = any (v_addon_ids) and active and deleted_at is null;

  v_wash        := round(v_weight * v_price, 2);
  v_price_total := v_wash + v_addons_total;
  v_paid        := round(coalesce(nullif(payload ->> 'amount_paid', '')::numeric, v_price_total), 2);

  if v_paid < 0 then
    raise exception 'The amount paid cannot be negative';
  end if;
  if v_paid > v_price_total then
    raise exception 'The amount paid is more than the price';
  end if;
  if v_paid > 0 and v_method is null then
    raise exception 'Choose a payment method';
  end if;

  if v_machine is not null then
    -- Lock the machine so two tills cannot hand it to different orders.
    perform 1 from public.machines where id = v_machine and status = 'idle' and deleted_at is null for update;
    if not found then
      raise exception 'That washer was just taken. Go back and choose another one';
    end if;
    update public.machines set status = 'reserved' where id = v_machine;
  elsif v_service = 'self-service' then
    raise exception 'Choose a washer for self-service orders';
  end if;

  insert into public.orders (
    code, customer_type, customer_id, service_type, weight_kg, price_per_kg,
    wash_amount, subtotal, payment_method, machine_id, cashier_id
  ) values (
    'ORD-' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
    (payload ->> 'customer_type')::public.customer_type,
    nullif(payload ->> 'customer_id', '')::uuid,
    v_service,
    v_weight,
    v_price,
    v_wash,
    v_price_total,
    case when v_paid > 0 then v_method end,
    v_machine,
    auth.uid()
  )
  returning * into v_order;

  insert into public.order_addons (order_id, addon_id, name, price)
  select v_order.id, id, name, price
  from public.addons where id = any (v_addon_ids) and active and deleted_at is null;

  if v_paid > 0 then
    insert into public.order_payments (order_id, amount, method, reference_no, received_by)
    values (
      v_order.id, v_paid, v_method::text,
      case when v_method = 'qr' then nullif(btrim(payload ->> 'payment_reference'), '') end,
      auth.uid()
    );
  end if;

  return v_order;
end;
$$;

-- A later payment on an order that still has a balance: a part payment, the rest of an unpaid order, or the
-- storage charge at pickup (BR18 to BR20). The balance includes the storage charge, as in order_balances.
create or replace function public.record_payment(
  p_order_id  uuid,
  p_amount    numeric,
  p_method    public.payment_method,
  p_reference text default null
)
returns public.order_payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance numeric;
  v_amount  numeric := round(p_amount, 2);
  v_row     public.order_payments;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_staff() then
    raise exception 'This account is deactivated';
  end if;
  if v_amount is null or v_amount <= 0 then
    raise exception 'The amount must be greater than zero';
  end if;
  if p_method is null then
    raise exception 'Choose a payment method';
  end if;

  -- Lock the order so two tills cannot overpay it at the same time.
  perform 1 from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  select balance into v_balance from public.order_balances where order_id = p_order_id;
  if v_amount > v_balance then
    raise exception 'That is more than the balance of this order';
  end if;

  insert into public.order_payments (order_id, amount, method, reference_no, received_by)
  values (p_order_id, v_amount, p_method::text, case when p_method = 'qr' then nullif(btrim(p_reference), '') end, auth.uid())
  returning * into v_row;

  -- The method shown on the order is the one used at the counter; an order saved unpaid takes the first one.
  update public.orders set payment_method = p_method where id = p_order_id and payment_method is null;

  return v_row;
end;
$$;

revoke execute on function public.record_payment(uuid, numeric, public.payment_method, text) from anon, public;
grant execute on function public.record_payment(uuid, numeric, public.payment_method, text) to authenticated;

-- ======================================================================== #4 one source for what a customer owes
-- What a customer owes = the balances of their orders (order_balances, BR20) + their credit ledger.
-- The ledger is only for old accounts and credit that is not an order in the system (BR31). An unpaid or part-paid
-- order stays an order with a balance and is paid through record_payment; it is never copied into the ledger.
-- So a payment on any screen changes exactly one of the two, and this view adds them up once.

comment on table public.ledger_entries is
  'Credit ledger (BR31): old accounts and credit that is not an order in the system. Unpaid orders are not copied '
  'here; their balance is in order_balances. A customer''s total is in customer_balances.';

-- A ledger entry that cancels a wrong one points to it (see reverse_ledger_entry below).
alter table public.ledger_entries
  add column reverses_id uuid references public.ledger_entries (id) on delete restrict;
create unique index ledger_entries_reverses_key on public.ledger_entries (reverses_id) where reverses_id is not null;

create view public.customer_balances
with (security_invoker = true) as
select
  c.id as customer_id,
  c.name,
  c.phone,
  coalesce(ob.balance, 0)::numeric(12, 2) as order_balance,
  coalesce(ob.open_orders, 0)::int        as open_orders,
  coalesce(lb.balance, 0)::numeric(12, 2) as credit_balance,
  coalesce(lb.entries, 0)::int            as entry_count,
  lb.last_entry_at,
  (greatest(coalesce(ob.balance, 0), 0) + greatest(coalesce(lb.balance, 0), 0))::numeric(12, 2) as total_owed,
  case when coalesce(lb.balance, 0) > 0 then nd.next_due end as next_due
from public.customers c
left join (
  select o.customer_id, sum(b.balance) as balance, count(*) as open_orders
  from public.orders o
  join public.order_balances b on b.order_id = o.id
  where o.customer_id is not null and b.balance > 0
  group by o.customer_id
) ob on ob.customer_id = c.id
left join (
  select customer_id,
         sum(case kind when 'charge' then amount else -amount end) as balance,
         count(*) as entries,
         max(created_at) as last_entry_at
  from public.ledger_entries
  group by customer_id
) lb on lb.customer_id = c.id
-- Next due date: payments settle the oldest charges first, so this is the earliest due date among charges that
-- are not fully covered yet. A reversed charge and the entry that reverses it cancel out and are left out.
left join (
  select ch.customer_id, min(ch.due_date) as next_due
  from (
    select e.customer_id, e.due_date,
           sum(e.amount) over (partition by e.customer_id order by e.created_at, e.id) as charged_so_far
    from public.ledger_entries e
    where e.kind = 'charge'
      and not exists (select 1 from public.ledger_entries r where r.reverses_id = e.id)
  ) ch
  left join (
    select e.customer_id, sum(e.amount) as paid
    from public.ledger_entries e
    left join public.ledger_entries orig on orig.id = e.reverses_id
    where e.kind = 'payment' and (orig.id is null or orig.kind <> 'charge')
    group by e.customer_id
  ) pd on pd.customer_id = ch.customer_id
  where ch.due_date is not null and ch.charged_so_far > coalesce(pd.paid, 0)
  group by ch.customer_id
) nd on nd.customer_id = c.id;

-- ======================================================================== #16 ledger corrections
-- A wrong ledger entry is fixed with a reversing entry (the opposite kind, same amount). Both stay in the ledger,
-- so the history and the audit log show what happened. Entries are never edited or deleted.

drop policy "admin delete ledger entries" on public.ledger_entries;
revoke update, delete on public.ledger_entries from authenticated, anon;


create or replace function public.reverse_ledger_entry(p_entry_id uuid, p_note text default null)
returns public.ledger_entries
language plpgsql
security definer
set search_path = public
as $$
declare
  v_entry public.ledger_entries;
  v_row   public.ledger_entries;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reverse ledger entries';
  end if;
  select * into v_entry from public.ledger_entries where id = p_entry_id for update;
  if not found then
    raise exception 'Ledger entry not found';
  end if;
  if v_entry.reverses_id is not null then
    raise exception 'This entry is itself a reversal';
  end if;
  if exists (select 1 from public.ledger_entries where reverses_id = p_entry_id) then
    raise exception 'This entry was already reversed';
  end if;

  insert into public.ledger_entries (customer_id, kind, amount, due_date, note, created_by, reverses_id)
  values (
    v_entry.customer_id,
    case v_entry.kind when 'charge' then 'payment'::public.ledger_kind else 'charge'::public.ledger_kind end,
    v_entry.amount,
    null,
    coalesce(nullif(btrim(p_note), ''), 'Reverses an entry made by mistake'),
    auth.uid(),
    p_entry_id
  )
  returning * into v_row;
  return v_row;
end;
$$;

revoke execute on function public.reverse_ledger_entry(uuid, text) from anon, public;
grant execute on function public.reverse_ledger_entry(uuid, text) to authenticated;

-- ======================================================================== #6 stock only through movements (BR25)
-- Before: "admin write supplies" allowed editing supplies.stock directly, and apply_stock_movement used
-- greatest(stock + quantity, 0), so a wash that needed more than what was left kept the full amount in the movement
-- while the stock stopped at 0. Either way the stock on hand no longer equalled the sum of the movements.
-- Now:
--   * nobody can write supplies.stock; only the movement trigger changes it
--   * a USAGE that needs more than what is left records only what was left (the shop ran out; the low-stock alert
--     already warned). A usage when the stock is already 0 records nothing.
--   * a RESTOCK or an ADJUSTMENT that would make the stock negative is refused
--   * so the stock on hand always equals the sum of its movements

alter table public.stock_movements add column note text check (note is null or char_length(note) <= 200);

-- Existing stock that no movement explains becomes one opening adjustment, so the sums match from here on.
alter table public.stock_movements disable trigger stock_movement_applies;
insert into public.stock_movements (supply_id, user_id, movement_type, quantity, note)
select s.id,
       (select id from public.profiles where role = 'admin' order by created_at limit 1),
       'adjustment',
       s.stock - coalesce(m.total, 0),
       'Opening balance'
from public.supplies s
left join (select supply_id, sum(quantity) as total from public.stock_movements group by supply_id) m on m.supply_id = s.id
where s.stock - coalesce(m.total, 0) <> 0;
alter table public.stock_movements enable trigger stock_movement_applies;

create or replace function public.check_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock numeric;
begin
  select stock into v_stock from public.supplies where id = new.supply_id for update;
  if not found then
    raise exception 'Supply not found';
  end if;
  if new.movement_type = 'usage' then
    if new.quantity >= 0 then
      raise exception 'A usage must be a negative quantity';
    end if;
    new.quantity := -least(-new.quantity, v_stock);
    if new.quantity = 0 then
      return null; -- nothing left to use: no movement
    end if;
  elsif v_stock + new.quantity < 0 then
    raise exception 'Stock cannot go below zero (on hand: %)', v_stock;
  end if;
  return new;
end;
$$;

create trigger stock_movement_checks
  before insert on public.stock_movements
  for each row execute function public.check_stock_movement();

create or replace function public.apply_stock_movement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.supplies set stock = stock + new.quantity where id = new.supply_id;
  return null;
end;
$$;

-- Staff can name a supply and change its rules, never its stock. A new supply starts at 0 and is filled by a restock.
revoke insert, update on public.supplies from authenticated, anon;
grant insert (name, unit, low_threshold, usage_per_kg) on public.supplies to authenticated;
grant update (name, unit, low_threshold, usage_per_kg) on public.supplies to authenticated;

-- ======================================================================== #15 audit coverage (BR30)
-- These tables are history: nobody can edit, delete or empty them, not even an admin in the app.

create or replace function public.forbid_change()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Rows in % can never be edited or deleted', tg_table_name;
end;
$$;

create trigger audit_log_append_only       before update or delete on public.audit_log       for each row execute function public.forbid_change();
create trigger audit_log_no_truncate       before truncate         on public.audit_log       for each statement execute function public.forbid_change();
create trigger order_payments_append_only  before update or delete on public.order_payments  for each row execute function public.forbid_change();
create trigger stock_movements_append_only before update or delete on public.stock_movements for each row execute function public.forbid_change();
create trigger ledger_entries_append_only  before update or delete on public.ledger_entries  for each row execute function public.forbid_change();

-- #12: the audit page pages and filters in the database with these.
create index audit_log_entity_idx on public.audit_log (entity, created_at desc);
create index audit_log_action_idx on public.audit_log (action, created_at desc);
create index audit_log_actor_idx  on public.audit_log (actor_id, created_at desc);

-- Same function as in the paper-alignment migration, extended for the new tables and for soft deletes.
create or replace function public.log_audit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new     jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  v_old     jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  v_row     jsonb := coalesce(v_new, v_old);
  v_changed jsonb := '{}'::jsonb;
  v_soft    boolean := false;
  v_verb    text := case tg_op when 'INSERT' then 'Added' when 'DELETE' then 'Deleted' else 'Edited' end;
  v_summary text;
begin
  if tg_op = 'UPDATE' then
    select coalesce(jsonb_object_agg(n.key, jsonb_build_object('from', v_old -> n.key, 'to', n.value)), '{}'::jsonb)
    into v_changed
    from jsonb_each(v_new) n
    where n.key <> 'updated_at' and (v_old -> n.key) is distinct from n.value;
    -- Nothing but updated_at moved: not worth a log line.
    if v_changed = '{}'::jsonb then
      return null;
    end if;
    -- The stock on hand only moves with a stock movement, which has its own log line.
    if tg_table_name = 'supplies' and v_changed - 'stock' = '{}'::jsonb then
      return null;
    end if;
    -- A soft delete sets deleted_at (see soft_delete()); it is logged as a deletion.
    v_soft := (v_changed ? 'deleted_at') and (v_new ->> 'deleted_at') is not null;
    if v_soft then
      v_verb := 'Deleted';
    end if;
  end if;

  v_summary := case tg_table_name
    when 'orders' then
      case tg_op
        when 'INSERT' then format('Created order %s (PHP %s)', v_row ->> 'code', v_row ->> 'subtotal')
        when 'DELETE' then format('Deleted order %s', v_row ->> 'code')
        else
          case
            when v_changed ? 'status'
              then format('Order %s: %s to %s', v_row ->> 'code', v_old ->> 'status', v_new ->> 'status')
            when v_changed ? 'shelf_bin_id' or v_changed ? 'shelf_note'
              then format(
                'Order %s stored at %s',
                v_row ->> 'code',
                coalesce(
                  (select s.name || ', Bin ' || b.name
                   from public.shelf_bins b join public.shelves s on s.id = b.shelf_id
                   where b.id = nullif(v_new ->> 'shelf_bin_id', '')::uuid),
                  v_new ->> 'shelf_note',
                  'no shelf'
                )
              )
            else format('Edited order %s', v_row ->> 'code')
          end
      end
    when 'order_addons' then
      format('Added %s (PHP %s) to order %s', v_row ->> 'name', v_row ->> 'price',
             coalesce((select o.code from public.orders o where o.id = (v_row ->> 'order_id')::uuid), '?'))
    when 'order_payments' then
      format('Recorded %s payment of PHP %s on order %s',
             case v_row ->> 'method' when 'qr' then 'GCash' else 'cash' end, v_row ->> 'amount',
             coalesce((select o.code from public.orders o where o.id = (v_row ->> 'order_id')::uuid), '?'))
    when 'order_machine_uses' then
      format('%s %s cycle on %s for order %s',
             case when tg_op = 'INSERT' then 'Started' else 'Ended' end,
             v_row ->> 'cycle_type',
             coalesce((select m.label from public.machines m where m.id = (v_row ->> 'machine_id')::uuid), 'a machine'),
             coalesce((select o.code from public.orders o where o.id = (v_row ->> 'order_id')::uuid), '?'))
    when 'ledger_entries' then
      case
        when v_row ->> 'reverses_id' is not null then format('Reversed a ledger entry of PHP %s', v_row ->> 'amount')
        when v_row ->> 'kind' = 'payment' then format('Recorded credit payment of PHP %s', v_row ->> 'amount')
        else format('Added credit charge of PHP %s', v_row ->> 'amount')
      end
    when 'stock_movements' then
      format('Stock %s of %s: %s', v_row ->> 'movement_type',
             coalesce((select s.name from public.supplies s where s.id = (v_row ->> 'supply_id')::uuid), 'a supply'),
             v_row ->> 'quantity')
    when 'customers' then format('%s customer %s', v_verb, v_row ->> 'name')
    when 'machines' then
      case
        when tg_op = 'UPDATE' and not v_soft and v_changed ? 'status'
          then format('Machine %s: %s to %s', v_row ->> 'label', v_old ->> 'status', v_new ->> 'status')
        else format('%s machine %s', v_verb, v_row ->> 'label')
      end
    when 'shelves'    then format('%s shelf %s', v_verb, v_row ->> 'name')
    when 'shelf_bins' then format('%s shelf bin %s', v_verb, v_row ->> 'name')
    when 'settings'   then 'Changed shop settings'
    when 'addons'     then format('%s add-on %s', v_verb, v_row ->> 'name')
    when 'supplies'   then format('%s supply %s', v_verb, v_row ->> 'name')
    when 'profiles' then
      case
        when tg_op = 'INSERT' then format('Created staff account %s (%s)', v_row ->> 'username', v_row ->> 'role')
        when tg_op = 'DELETE' then format('Deleted staff account %s', v_row ->> 'username')
        when v_changed ? 'role' then format('Changed role of %s to %s', v_row ->> 'username', v_new ->> 'role')
        when v_changed ? 'active' then format('%s account %s', case when (v_new ->> 'active')::boolean then 'Reactivated' else 'Deactivated' end, v_row ->> 'username')
        else format('Edited staff account %s', v_row ->> 'username')
      end
    else format('%s %s', initcap(lower(tg_op)), tg_table_name)
  end;

  insert into public.audit_log (actor_id, action, entity, record_id, summary, details)
  values (
    auth.uid(),
    case when v_soft then 'delete' else case tg_op when 'INSERT' then 'create' when 'DELETE' then 'delete' else 'update' end end,
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'order_id'),
    v_summary,
    case tg_op when 'INSERT' then v_new when 'DELETE' then v_old else v_changed end
  );
  return null;
end;
$$;

-- Triggers that already existed are rebuilt where the set of operations changed.
drop trigger audit_ledger   on public.ledger_entries;
drop trigger audit_settings on public.settings;
drop trigger audit_profiles on public.profiles;

create trigger audit_ledger             after insert                     on public.ledger_entries     for each row execute function public.log_audit();
create trigger audit_settings           after insert or update           on public.settings           for each row execute function public.log_audit();
create trigger audit_profiles           after insert or update or delete on public.profiles           for each row execute function public.log_audit();
create trigger audit_customers          after insert or update or delete on public.customers          for each row execute function public.log_audit();
create trigger audit_machines           after insert or update or delete on public.machines           for each row execute function public.log_audit();
create trigger audit_shelves            after insert or update or delete on public.shelves            for each row execute function public.log_audit();
create trigger audit_shelf_bins         after insert or update or delete on public.shelf_bins         for each row execute function public.log_audit();
create trigger audit_order_addons       after insert or update or delete on public.order_addons       for each row execute function public.log_audit();
create trigger audit_order_machine_uses after insert or update or delete on public.order_machine_uses for each row execute function public.log_audit();
create trigger audit_stock_movements    after insert                     on public.stock_movements    for each row execute function public.log_audit();
-- Already there and unchanged: audit_orders, audit_addons, audit_supplies (insert, update, delete), audit_payments (insert).

-- ======================================================================== #16 soft deletes
-- A DELETE on these tables is turned into "set deleted_at". The row, its history and every foreign key to it stay,
-- so old orders keep their machine and add-on. Lists in the app show only rows where deleted_at is null.
-- To bring a row back, an admin clears deleted_at in the SQL editor.

create or replace function public.soft_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  execute format('update public.%I set deleted_at = now() where id = $1 and deleted_at is null', tg_table_name)
  using old.id;
  return null; -- cancels the real DELETE
end;
$$;

create trigger addons_soft_delete   before delete on public.addons   for each row execute function public.soft_delete();
create trigger machines_soft_delete before delete on public.machines for each row execute function public.soft_delete();
create trigger supplies_soft_delete before delete on public.supplies for each row execute function public.soft_delete();

-- A deleted add-on can never be picked again, even if it was still switched on.
create or replace function public.addon_deleted_is_inactive()
returns trigger
language plpgsql
as $$
begin
  if new.deleted_at is not null then
    new.active := false;
  end if;
  return new;
end;
$$;

create trigger addons_deleted_is_inactive before update of deleted_at on public.addons
  for each row execute function public.addon_deleted_is_inactive();

-- A deleted supply is no longer deducted when a wash starts.
create or replace function public.supply_deleted_not_used()
returns trigger
language plpgsql
as $$
begin
  if new.deleted_at is not null then
    new.usage_per_kg := 0;
  end if;
  return new;
end;
$$;

create trigger supplies_deleted_not_used before update of deleted_at on public.supplies
  for each row execute function public.supply_deleted_not_used();

-- ======================================================================== #13 report numbers in the database
-- One call replaces loading every order into the browser. Admin only (BR29: revenue reports are for the owner).
-- p_start null means all time. p_tz is the browser's time zone so days and hours match the cashier's clock.
-- Income = the price of the orders made in the range (orders.subtotal, before the storage charge).
-- Collected = the payments received in the range, by method.

create or replace function public.report_summary(p_start timestamptz default null, p_tz text default 'Asia/Manila')
returns jsonb
language plpgsql
stable
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can view reports';
  end if;

  return jsonb_build_object(
    'total_orders', (select count(*) from public.orders o where p_start is null or o.created_at >= p_start),
    'total_weight', (select coalesce(sum(o.weight_kg), 0) from public.orders o where p_start is null or o.created_at >= p_start),
    'total_income', (select coalesce(sum(o.subtotal), 0) from public.orders o where p_start is null or o.created_at >= p_start),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('date', d.day, 'income', d.income, 'orders', d.orders) order by d.day)
      from (
        select to_char((o.created_at at time zone p_tz)::date, 'YYYY-MM-DD') as day,
               sum(o.subtotal) as income,
               count(*) as orders
        from public.orders o
        where p_start is null or o.created_at >= p_start
        group by 1
      ) d
    ), '[]'::jsonb),
    'payment_counts', (
      select jsonb_build_object(
        'cash', count(*) filter (where p.method = 'cash'),
        'qr',   count(*) filter (where p.method = 'qr')
      )
      from public.order_payments p where p_start is null or p.created_at >= p_start
    ),
    'collected', (
      select jsonb_build_object(
        'cash', coalesce(sum(p.amount) filter (where p.method = 'cash'), 0),
        'qr',   coalesce(sum(p.amount) filter (where p.method = 'qr'), 0)
      )
      from public.order_payments p where p_start is null or p.created_at >= p_start
    ),
    'mix', (
      select jsonb_build_object(
        'walk_in',      count(*) filter (where o.customer_type = 'walk-in'),
        'returning',    count(*) filter (where o.customer_type = 'returning'),
        'self_service', count(*) filter (where o.service_type = 'self-service'),
        'full_service', count(*) filter (where o.service_type = 'full-service')
      )
      from public.orders o where p_start is null or o.created_at >= p_start
    ),
    'heatmap', coalesce((
      select jsonb_agg(jsonb_build_object('day', h.day, 'hour', h.hour, 'count', h.n))
      from (
        select (extract(isodow from o.created_at at time zone p_tz)::int - 1) as day,
               extract(hour from o.created_at at time zone p_tz)::int as hour,
               count(*) as n
        from public.orders o
        where p_start is null or o.created_at >= p_start
        group by 1, 2
      ) h
    ), '[]'::jsonb),
    'outstanding', (
      select jsonb_build_object('orders', a.o, 'credit', a.c, 'total', a.o + a.c)
      from (
        select coalesce((select sum(b.balance) from public.order_balances b where b.balance > 0), 0) as o,
               coalesce((select sum(cb.credit_balance) from public.customer_balances cb where cb.credit_balance > 0), 0) as c
      ) a
    )
  );
end;
$$;

revoke execute on function public.report_summary(timestamptz, text) from anon, public;
grant execute on function public.report_summary(timestamptz, text) to authenticated;

-- Customers and orders are searched and paged in the database.
create index customers_name_idx  on public.customers (lower(name));
create index orders_customer_idx on public.orders (customer_id, created_at desc);

-- ======================================================================== #14 SMS log
-- Before: the browser wrote its own log lines, so the log could be skipped or faked, and nothing limited sending.
-- Now: only the send-sms edge function (service role) writes the log, and it uses the log for its limits.

drop policy "staff add sms log" on public.sms_log;
revoke insert, update, delete on public.sms_log from authenticated, anon;

create index sms_log_sender_idx on public.sms_log (sent_by, created_at desc);
create index sms_log_order_idx  on public.sms_log (order_id, kind, created_at desc);

-- ======================================================================== live updates
alter publication supabase_realtime add table public.order_payments;
