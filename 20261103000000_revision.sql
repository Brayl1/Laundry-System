-- Revision migration.
--
--   #10  Stop self-signup and stop taking the role from signup data
--   #11  Every read policy requires an active staff account
--   #5   Bring the schema closer to Table 3 (foreign keys, columns, checks)
--   #3   Orders can be saved unpaid or part-paid: payments table (BR18, BR19)
--   #4   One source for customer balances: order_balance and customer_balances (BR20, BR22, BR27, BR31)
--   #6   Stock changes only through stock_movements (BR25)
--   #15  Audit every table BR30 covers, and make the audit log really append-only
--   #12  Indexes so the audit log can be paged and filtered in the database
--   #13  Report numbers are calculated in the database, not in the browser
--   #14  The SMS log is written by the send-sms edge function only
--   #16  Soft deletes for records that an admin can remove
--
-- Apply after 20261102000000_shelf_map.sql. See docs/SCHEMA_MAPPING.md for how each table lines up with Table 3.

-- ======================================================================== #10 sign-up
-- Before: the trigger copied `role` from the sign-up metadata, so anyone holding the public anon key could call
-- supabase.auth.signUp({ ..., options: { data: { role: 'admin' } } }) and become an admin.
-- Now: the role and the active flag are only honoured when the row is created through a trusted path that sets
-- the transaction setting app.creating_staff (admin_create_staff and seed.sql). Any other new auth user gets an
-- inactive cashier profile, which has no rights anywhere (see #11).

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

-- ======================================================================== #5 Table 3 alignment
-- Foreign keys: history is never deleted along with its parent (BR2, BR23, BR30).
alter table public.ledger_entries
  drop constraint ledger_entries_customer_id_fkey,
  add constraint ledger_entries_customer_id_fkey
    foreign key (customer_id) references public.customers (id) on delete restrict;

alter table public.audit_log
  drop constraint audit_log_actor_id_fkey,
  add constraint audit_log_actor_id_fkey
    foreign key (actor_id) references public.profiles (id) on delete restrict;

alter table public.orders
  drop constraint orders_customer_id_fkey,
  add constraint orders_customer_id_fkey
    foreign key (customer_id) references public.customers (id) on delete restrict;

-- Ledger rows: who created them is always known, and only a charge has a due date.
update public.ledger_entries
set created_by = (select id from public.profiles where role = 'admin' order by created_at limit 1)
where created_by is null;
alter table public.ledger_entries alter column created_by set not null;
alter table public.ledger_entries
  add constraint ledger_due_date_only_for_charge check (kind = 'charge' or due_date is null);

comment on table public.ledger_entries is
  'Credit ledger (BR31). Holds only old accounts and credit that is not part of an order in the system. '
  'An unpaid or part-paid order stays an order with a balance (see order_balance); it is never copied here.';

-- Columns that Table 3 lists and the app did not have yet.
alter table public.profiles  add column can_edit_records boolean not null default false;
alter table public.customers add column address text check (address is null or char_length(address) <= 100);
alter table public.machines
  add column machine_type       text not null default 'washer' check (machine_type in ('washer', 'dryer')),
  add column last_serviced_date date;
alter table public.orders
  add column notes      text check (notes is null or char_length(notes) <= 500),
  add column ready_at   timestamptz,
  add column claimed_at timestamptz;

grant update (notes) on public.orders to authenticated;

-- Existing finished orders get the closest time we have.
alter table public.orders disable trigger audit_orders;
update public.orders set ready_at = updated_at where status in ('done', 'claimed') and ready_at is null;
update public.orders set claimed_at = updated_at where status = 'claimed' and claimed_at is null;
alter table public.orders enable trigger audit_orders;

-- ======================================================================== #16 soft delete columns
-- (the triggers that use them are further down)
alter table public.addons         add column deleted_at timestamptz;
alter table public.machines       add column deleted_at timestamptz;
alter table public.supplies       add column deleted_at timestamptz;
alter table public.ledger_entries add column deleted_at timestamptz;

-- A removed machine or supply must not block a new one with the same name.
alter table public.machines drop constraint machines_label_key;
create unique index machines_label_live_key on public.machines (label) where deleted_at is null;
alter table public.supplies drop constraint supplies_name_key;
create unique index supplies_name_live_key on public.supplies (name) where deleted_at is null;

-- ======================================================================== #3 payments (BR18, BR19, BR23)
-- An order has zero, one or many payments. Payments are never edited or deleted.

create table public.payments (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id) on delete restrict,
  received_by  uuid not null references public.profiles (id) on delete restrict default auth.uid(),
  paid_at      timestamptz not null default now(),
  amount       numeric(10, 2) not null check (amount > 0),
  method       public.payment_method not null,
  reference_no text check (reference_no is null or char_length(reference_no) <= 50)
);

create index payments_order_idx on public.payments (order_id, paid_at);
create index payments_paid_at_idx on public.payments (paid_at desc);

alter table public.payments enable row level security;
create policy "staff read payments" on public.payments for select to authenticated using (public.is_staff());
-- Payments are inserted only through create_order and record_payment.
revoke insert, update, delete on public.payments from authenticated, anon;

-- Every order made so far was paid in full when it was created.
insert into public.payments (order_id, received_by, paid_at, amount, method)
select id, cashier_id, created_at, total, payment_method from public.orders;

-- Amount due, paid and balance of an order (Table 4: ORDER_BALANCE).
create view public.order_balance
with (security_invoker = true) as
select
  o.id as order_id,
  o.total as amount_due,
  coalesce(p.paid, 0)::numeric(12, 2) as amount_paid,
  (o.total - coalesce(p.paid, 0))::numeric(12, 2) as balance
from public.orders o
left join (select order_id, sum(amount) as paid from public.payments group by order_id) p on p.order_id = o.id;

-- Same columns as before, in the same order. payment_method is now the method of the latest payment (null when
-- nothing has been paid); amount_paid and balance are new and go last.
create or replace view public.order_details
with (security_invoker = true) as
select
  o.id,
  o.code,
  o.created_at,
  o.customer_type,
  o.customer_id,
  c.name  as customer_name,
  c.phone as customer_phone,
  o.service_type,
  o.weight_kg,
  o.price_per_kg,
  o.subtotal,
  o.total,
  (select pm.method from public.payments pm where pm.order_id = o.id order by pm.paid_at desc, pm.id limit 1) as payment_method,
  o.status,
  o.machine_id,
  m.label as machine_label,
  o.cashier_id,
  pr.display_name as cashier_name,
  coalesce(
    (select jsonb_agg(jsonb_build_object('name', a.name, 'price', a.price) order by a.price)
     from public.order_addons a where a.order_id = o.id),
    '[]'::jsonb
  ) as addons,
  case
    when sb.id is not null
      then sh.name || ', Bin ' || sb.name || coalesce(' · ' || nullif(btrim(o.shelf_note), ''), '')
    else o.shelf_note
  end as shelf_location,
  o.shelf_bin_id,
  o.shelf_note,
  coalesce((select sum(pm.amount) from public.payments pm where pm.order_id = o.id), 0)::numeric(12, 2) as amount_paid,
  (o.total - coalesce((select sum(pm.amount) from public.payments pm where pm.order_id = o.id), 0))::numeric(12, 2) as balance
from public.orders o
left join public.customers  c  on c.id  = o.customer_id
left join public.machines   m  on m.id  = o.machine_id
left join public.profiles   pr on pr.id = o.cashier_id
left join public.shelf_bins sb on sb.id = o.shelf_bin_id
left join public.shelves    sh on sh.id = sb.shelf_id;

-- The method now lives on the payment, not on the order.
alter table public.orders drop column payment_method;

-- payload: { customer_type, customer_id?, service_type, weight_kg, addon_ids: uuid[], machine_id?,
--            payment_method?, amount_paid?, payment_reference? }
-- amount_paid left out means "paid in full". 0 saves the order unpaid; anything between is a part payment (BR18).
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
  v_subtotal     numeric;
  v_total        numeric;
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

  v_subtotal := round(v_weight * v_price, 2);
  v_total    := v_subtotal + v_addons_total;
  v_paid     := round(coalesce(nullif(payload ->> 'amount_paid', '')::numeric, v_total), 2);

  if v_paid < 0 then
    raise exception 'The amount paid cannot be negative';
  end if;
  if v_paid > v_total then
    raise exception 'The amount paid is more than the total';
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
    subtotal, total, machine_id, cashier_id
  ) values (
    'ORD-' || (extract(epoch from clock_timestamp()) * 1000)::bigint,
    (payload ->> 'customer_type')::public.customer_type,
    nullif(payload ->> 'customer_id', '')::uuid,
    v_service,
    v_weight,
    v_price,
    v_subtotal,
    v_total,
    v_machine,
    auth.uid()
  )
  returning * into v_order;

  insert into public.order_addons (order_id, addon_id, name, price)
  select v_order.id, id, name, price
  from public.addons where id = any (v_addon_ids) and active and deleted_at is null;

  if v_paid > 0 then
    insert into public.payments (order_id, received_by, amount, method, reference_no)
    values (v_order.id, auth.uid(), v_paid, v_method, nullif(btrim(payload ->> 'payment_reference'), ''));
  end if;

  return v_order;
end;
$$;

-- A later payment on an order that still has a balance (BR18, BR19).
create or replace function public.record_payment(
  p_order_id  uuid,
  p_amount    numeric,
  p_method    public.payment_method,
  p_reference text default null
)
returns public.payments
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total   numeric;
  v_paid    numeric;
  v_amount  numeric := round(p_amount, 2);
  v_payment public.payments;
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

  select total into v_total from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  select coalesce(sum(amount), 0) into v_paid from public.payments where order_id = p_order_id;
  if v_amount > v_total - v_paid then
    raise exception 'That is more than the balance of this order';
  end if;

  insert into public.payments (order_id, received_by, amount, method, reference_no)
  values (p_order_id, auth.uid(), v_amount, p_method, nullif(btrim(p_reference), ''))
  returning * into v_payment;

  return v_payment;
end;
$$;

revoke execute on function public.record_payment(uuid, numeric, public.payment_method, text) from anon, public;
grant execute on function public.record_payment(uuid, numeric, public.payment_method, text) to authenticated;

-- ======================================================================== #4 one source for customer balances
-- What a customer owes = unpaid balances of their orders + their credit ledger (old accounts).
-- The two never overlap because the ledger has no link to an order and never receives an order's balance.

create view public.customer_balances
with (security_invoker = true) as
select
  c.id as customer_id,
  c.name,
  c.phone,
  coalesce(ob.balance, 0)::numeric(12, 2) as order_balance,
  coalesce(lb.balance, 0)::numeric(12, 2) as credit_balance,
  (greatest(coalesce(ob.balance, 0), 0) + greatest(coalesce(lb.balance, 0), 0))::numeric(12, 2) as total_owed,
  coalesce(lb.entries, 0)::int as entry_count
from public.customers c
left join (
  select o.customer_id, sum(b.balance) as balance
  from public.orders o
  join public.order_balance b on b.order_id = o.id
  where o.customer_id is not null
  group by o.customer_id
) ob on ob.customer_id = c.id
left join (
  select customer_id,
         sum(case kind when 'charge' then amount else -amount end) as balance,
         count(*) as entries
  from public.ledger_entries
  where deleted_at is null
  group by customer_id
) lb on lb.customer_id = c.id;

-- ======================================================================== #6 stock movements (BR25)
-- The stock on hand always equals the sum of its movements. Nobody edits supplies.stock directly any more.

create table public.stock_movements (
  id            uuid primary key default gen_random_uuid(),
  supply_id     uuid not null references public.supplies (id) on delete restrict,
  order_id      uuid references public.orders (id) on delete restrict,
  user_id       uuid not null references public.profiles (id) on delete restrict default auth.uid(),
  movement_type text not null check (movement_type in ('usage', 'restock', 'adjustment')),
  quantity      numeric(12, 2) not null check (quantity <> 0),
  note          text check (note is null or char_length(note) <= 200),
  created_at    timestamptz not null default now(),
  constraint stock_order_only_for_usage check (movement_type = 'usage' or order_id is null),
  constraint stock_usage_needs_order    check (movement_type <> 'usage' or order_id is not null),
  constraint stock_usage_is_negative    check (movement_type <> 'usage' or quantity < 0),
  constraint stock_restock_is_positive  check (movement_type <> 'restock' or quantity > 0)
);

create index stock_movements_supply_idx on public.stock_movements (supply_id, created_at desc);

alter table public.stock_movements enable row level security;
create policy "staff read stock movements" on public.stock_movements for select to authenticated using (public.is_staff());
revoke insert, update, delete on public.stock_movements from authenticated, anon;

-- Today's stock becomes the opening balance, so the sum of the movements matches it from the start.
-- This runs before the trigger below exists, so it does not add the stock a second time.
insert into public.stock_movements (supply_id, user_id, movement_type, quantity, note)
select s.id,
       coalesce(
         (select id from public.profiles where role = 'admin' order by created_at limit 1),
         (select id from public.profiles order by created_at limit 1)
       ),
       'adjustment', s.stock, 'Opening balance'
from public.supplies s
where s.stock > 0;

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

create trigger stock_movements_apply
  after insert on public.stock_movements
  for each row execute function public.apply_stock_movement();

-- Staff can still rename a supply and change its rules, but never its stock.
revoke insert, update on public.supplies from authenticated, anon;
grant insert (name, unit, low_threshold, usage_per_kg) on public.supplies to authenticated;
grant update (name, unit, low_threshold, usage_per_kg) on public.supplies to authenticated;

-- A restock (staff or admin) or an adjustment such as a stock count correction (admin only).
create or replace function public.record_stock_movement(
  p_supply_id uuid,
  p_type      text,
  p_quantity  numeric,
  p_note      text default null
)
returns public.stock_movements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_stock    numeric;
  v_quantity numeric := round(p_quantity, 2);
  v_row      public.stock_movements;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_staff() then
    raise exception 'This account is deactivated';
  end if;
  if p_type not in ('restock', 'adjustment') then
    raise exception 'Use restock or adjustment';
  end if;
  if p_type = 'adjustment' and not public.is_admin() then
    raise exception 'Only admins can adjust stock';
  end if;
  if v_quantity is null or v_quantity = 0 then
    raise exception 'The quantity cannot be zero';
  end if;
  if p_type = 'restock' and v_quantity < 0 then
    raise exception 'A restock must be a positive quantity';
  end if;

  select stock into v_stock from public.supplies where id = p_supply_id and deleted_at is null for update;
  if not found then
    raise exception 'Supply not found';
  end if;
  if v_stock + v_quantity < 0 then
    raise exception 'Stock cannot go below zero';
  end if;

  insert into public.stock_movements (supply_id, user_id, movement_type, quantity, note)
  values (p_supply_id, auth.uid(), p_type, v_quantity, nullif(btrim(p_note), ''))
  returning * into v_row;

  return v_row;
end;
$$;

revoke execute on function public.record_stock_movement(uuid, text, numeric, text) from anon, public;
grant execute on function public.record_stock_movement(uuid, text, numeric, text) to authenticated;

-- The order status trigger, final version. Compared with the previous one:
--   * supplies are deducted by inserting USAGE movements, never by editing supplies.stock (BR25)
--   * ready_at and claimed_at are saved when the status changes (BR4)
-- The machine bookkeeping is unchanged.
create or replace function public.handle_order_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.updated_at := now();

  if new.status in ('done', 'claimed') and old.status not in ('done', 'claimed') then
    new.ready_at := coalesce(new.ready_at, now());
  end if;
  if new.status = 'claimed' and old.status <> 'claimed' then
    new.claimed_at := now();
  end if;

  if new.machine_id is not null then
    if new.status = 'washing' and old.status <> 'washing' then
      update public.machines set status = 'in_use'
      where id = new.machine_id
        and status in ('reserved', 'idle')
        and not exists (
          select 1 from public.orders o
          where o.machine_id = new.machine_id and o.id <> new.id and o.status in ('pending', 'washing')
        );
    elsif new.status = 'pending' and old.status = 'washing' then
      update public.machines set status = 'reserved' where id = new.machine_id and status = 'in_use';
    elsif new.status in ('done', 'claimed') and old.status not in ('done', 'claimed') then
      update public.machines set status = 'idle' where id = new.machine_id and status in ('in_use', 'reserved');
    end if;
  end if;

  -- Starting a wash uses supplies (per kg) and counts one load. Only pending -> washing counts, so reopening a
  -- finished order never double-counts. If a supply runs short, only what is left is recorded.
  if new.status = 'washing' and old.status = 'pending' then
    insert into public.stock_movements (supply_id, order_id, user_id, movement_type, quantity)
    select s.id, new.id, coalesce(auth.uid(), new.cashier_id), 'usage',
           -least(s.stock, round(s.usage_per_kg * new.weight_kg, 2))
    from public.supplies s
    where s.usage_per_kg > 0
      and s.deleted_at is null
      and least(s.stock, round(s.usage_per_kg * new.weight_kg, 2)) > 0;

    if new.machine_id is not null then
      update public.machines set loads_since_service = loads_since_service + 1 where id = new.machine_id;
    end if;
  end if;
  return new;
end;
$$;

-- ======================================================================== #13 report numbers in the database
-- One call replaces loading every order into the browser. Admin only (BR29: revenue reports are for the owner).
-- p_start null means all time. p_tz is the browser's time zone so days and hours match the cashier's clock.

create or replace function public.report_summary(p_start timestamptz default null, p_tz text default 'UTC')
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
    'total_income', (select coalesce(sum(o.total), 0) from public.orders o where p_start is null or o.created_at >= p_start),
    'daily', coalesce((
      select jsonb_agg(jsonb_build_object('date', d.day, 'income', d.income, 'orders', d.orders) order by d.day)
      from (
        select to_char((o.created_at at time zone p_tz)::date, 'YYYY-MM-DD') as day,
               sum(o.total) as income,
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
      from public.payments p where p_start is null or p.paid_at >= p_start
    ),
    'collected', (
      select jsonb_build_object(
        'cash', coalesce(sum(p.amount) filter (where p.method = 'cash'), 0),
        'qr',   coalesce(sum(p.amount) filter (where p.method = 'qr'), 0)
      )
      from public.payments p where p_start is null or p.paid_at >= p_start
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
        select coalesce((select sum(b.balance) from public.order_balance b where b.balance > 0), 0) as o,
               coalesce((select sum(cb.credit_balance) from public.customer_balances cb where cb.credit_balance > 0), 0) as c
      ) a
    )
  );
end;
$$;

revoke execute on function public.report_summary(timestamptz, text) from anon, public;
grant execute on function public.report_summary(timestamptz, text) to authenticated;

-- Customer list: search and page in the database.
create index customers_name_idx on public.customers (lower(name));
create index orders_customer_idx on public.orders (customer_id, created_at desc);

-- ======================================================================== #15 audit coverage (BR30)
-- Nobody can edit, delete or empty these tables, not even through a function.

create or replace function public.forbid_change()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Rows in % can never be edited or deleted', tg_table_name;
end;
$$;

create trigger audit_log_append_only        before update or delete on public.audit_log
  for each row execute function public.forbid_change();
create trigger audit_log_no_truncate        before truncate on public.audit_log
  for each statement execute function public.forbid_change();
create trigger payments_append_only         before update or delete on public.payments
  for each row execute function public.forbid_change();
create trigger stock_movements_append_only  before update or delete on public.stock_movements
  for each row execute function public.forbid_change();

-- #12: paging and filtering on the audit log use these.
create index audit_log_entity_idx  on public.audit_log (entity, created_at desc);
create index audit_log_action_idx  on public.audit_log (action, created_at desc);
create index audit_log_actor_idx   on public.audit_log (actor_id, created_at desc);

-- Same function as before, extended for the new tables and for soft deletes.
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
  v_summary text;
  v_verb    text := case tg_op when 'INSERT' then 'Added' when 'DELETE' then 'Deleted' else 'Edited' end;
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
    -- A soft delete sets deleted_at (see soft_delete()); it is logged as a deletion.
    v_soft := (v_changed ? 'deleted_at') and (v_new ->> 'deleted_at') is not null;
  end if;

  if v_soft then
    v_verb := 'Deleted';
  end if;

  v_summary := case tg_table_name
    when 'orders' then
      case tg_op
        when 'INSERT' then format('Created order %s (PHP %s)', v_row ->> 'code', v_row ->> 'total')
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
    when 'ledger_entries' then
      case
        when tg_op = 'DELETE' or v_soft then format('Deleted ledger %s of PHP %s', v_row ->> 'kind', v_row ->> 'amount')
        when tg_op = 'UPDATE' then format('Edited ledger %s of PHP %s', v_row ->> 'kind', v_row ->> 'amount')
        when v_row ->> 'kind' = 'payment' then format('Recorded payment of PHP %s', v_row ->> 'amount')
        else format('Added credit charge of PHP %s', v_row ->> 'amount')
      end
    when 'payments' then
      format('Recorded %s payment of PHP %s', case v_row ->> 'method' when 'qr' then 'GCash' else 'cash' end, v_row ->> 'amount')
    when 'stock_movements' then
      format(
        'Stock %s of %s: %s',
        v_row ->> 'movement_type',
        coalesce((select s.name from public.supplies s where s.id = (v_row ->> 'supply_id')::uuid), 'a supply'),
        v_row ->> 'quantity'
      )
    when 'customers' then format('%s customer %s', v_verb, v_row ->> 'name')
    when 'machines' then
      case
        when tg_op = 'UPDATE' and not v_soft and v_changed ? 'status'
          then format('Machine %s: %s to %s', v_row ->> 'label', v_old ->> 'status', v_new ->> 'status')
        else format('%s machine %s', v_verb, v_row ->> 'label')
      end
    when 'shelves' then format('%s shelf %s', v_verb, v_row ->> 'name')
    when 'shelf_bins' then format('%s shelf bin %s', v_verb, v_row ->> 'name')
    when 'settings' then 'Changed shop settings'
    when 'addons' then format('%s add-on %s', v_verb, v_row ->> 'name')
    when 'supplies' then format('%s supply %s', case when v_soft then 'Deleted' when tg_op = 'INSERT' then 'Added' when tg_op = 'DELETE' then 'Deleted' else 'Updated' end, v_row ->> 'name')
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
    v_row ->> 'id',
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

create trigger audit_ledger          after insert or update or delete on public.ledger_entries  for each row execute function public.log_audit();
create trigger audit_settings        after insert or update           on public.settings        for each row execute function public.log_audit();
create trigger audit_profiles        after insert or update or delete on public.profiles        for each row execute function public.log_audit();
create trigger audit_customers       after insert or update or delete on public.customers       for each row execute function public.log_audit();
create trigger audit_machines        after insert or update or delete on public.machines        for each row execute function public.log_audit();
create trigger audit_shelves         after insert or update or delete on public.shelves         for each row execute function public.log_audit();
create trigger audit_shelf_bins      after insert or update or delete on public.shelf_bins      for each row execute function public.log_audit();
create trigger audit_payments        after insert                     on public.payments        for each row execute function public.log_audit();
create trigger audit_stock_movements after insert                     on public.stock_movements for each row execute function public.log_audit();

-- ======================================================================== #16 soft deletes
-- A DELETE on these tables is turned into "set deleted_at". The row, its history and every foreign key to it
-- stay. The app lists only rows where deleted_at is null. The audit log records the deletion (see log_audit).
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

create trigger addons_soft_delete         before delete on public.addons         for each row execute function public.soft_delete();
create trigger machines_soft_delete       before delete on public.machines       for each row execute function public.soft_delete();
create trigger supplies_soft_delete       before delete on public.supplies       for each row execute function public.soft_delete();
create trigger ledger_entries_soft_delete before delete on public.ledger_entries for each row execute function public.soft_delete();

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

-- ======================================================================== #14 SMS log
-- Before: the browser wrote its own log lines, so the log could be skipped or faked, and nothing limited sending.
-- Now: only the send-sms edge function (service role) writes the log, and it uses the log to rate-limit.

drop policy "staff add sms log" on public.sms_log;
revoke insert, update, delete on public.sms_log from authenticated, anon;

create index sms_log_sender_idx    on public.sms_log (sent_by, created_at desc);
create index sms_log_recipient_idx on public.sms_log (recipient, created_at desc);

-- ======================================================================== live updates
alter publication supabase_realtime add table public.payments;
