-- Payment QR codes (admin panel > Payment QR).
--
-- The admin adds the shop's QR codes (GCash, Maya, a bank) with a name and a picture, and can rename one, replace
-- its picture, turn it off or remove it. At the counter, choosing QR shows the active codes; the cashier picks the
-- one the customer will scan and it appears full size. Each QR payment keeps which code it went to, so the money can
-- be matched with each account. The payment method itself stays 'cash' or 'qr', so reports and old rows still work.

-- ---------------------------------------------------------------- the QR codes
create table public.qr_accounts (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 40),
  image_path text not null check (char_length(image_path) <= 300),
  active     boolean not null default true,
  sort       int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create unique index qr_accounts_name_key on public.qr_accounts (lower(btrim(name))) where deleted_at is null;

alter table public.qr_accounts enable row level security;
create policy "staff read qr accounts" on public.qr_accounts for select to authenticated using (public.is_staff());
create policy "admin write qr accounts" on public.qr_accounts for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Removing a code keeps the row, so old payments still show which code they went to (issue #16).
create trigger qr_accounts_soft_delete before delete on public.qr_accounts for each row execute function public.soft_delete();
create trigger audit_qr_accounts after insert or update on public.qr_accounts for each row execute function public.log_audit();

-- ---------------------------------------------------------------- which code a payment went to
alter table public.order_payments
  add column qr_account_id uuid references public.qr_accounts (id) on delete restrict,
  add constraint order_payments_qr_only check (qr_account_id is null or method = 'qr');

create index order_payments_qr_idx on public.order_payments (qr_account_id) where qr_account_id is not null;

-- A QR payment may name an active code that has not been removed. None at all is allowed, for shops that have not
-- added their codes yet, and for payments made before this file.
create or replace function public.check_qr_account(p_id uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if p_id is null then
    return null;
  end if;
  perform 1 from public.qr_accounts where id = p_id and active and deleted_at is null;
  if not found then
    raise exception 'That QR code is no longer available. Choose another one';
  end if;
  return p_id;
end;
$$;

revoke execute on function public.check_qr_account(uuid) from anon, public;
grant execute on function public.check_qr_account(uuid) to authenticated;

-- ---------------------------------------------------------------- pictures
-- Public bucket: a payment QR is meant to be shown and scanned. Only an admin can add, replace or remove a picture.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-qr', 'payment-qr', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "staff read payment qr" on storage.objects for select to authenticated
  using (bucket_id = 'payment-qr' and public.is_staff());
create policy "admin add payment qr" on storage.objects for insert to authenticated
  with check (bucket_id = 'payment-qr' and public.is_admin());
create policy "admin change payment qr" on storage.objects for update to authenticated
  using (bucket_id = 'payment-qr' and public.is_admin()) with check (bucket_id = 'payment-qr' and public.is_admin());
create policy "admin remove payment qr" on storage.objects for delete to authenticated
  using (bucket_id = 'payment-qr' and public.is_admin());

-- ---------------------------------------------------------------- payments name the code
-- Same functions as before, plus the QR code. The old versions are dropped so a call is never ambiguous.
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
  v_qr           uuid := nullif(payload ->> 'qr_account_id', '')::uuid;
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

  if v_paid > 0 and v_method = 'qr' then
    v_qr := public.check_qr_account(v_qr);
  else
    v_qr := null;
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
    insert into public.order_payments (order_id, amount, method, qr_account_id, reference_no, received_by)
    values (
      v_order.id, v_paid, v_method::text, v_qr,
      case when v_method = 'qr' then nullif(btrim(payload ->> 'payment_reference'), '') end,
      auth.uid()
    );
  end if;

  return v_order;
end;
$$;

drop function public.record_payment(uuid, numeric, public.payment_method, text);

create or replace function public.record_payment(
  p_order_id  uuid,
  p_amount    numeric,
  p_method    public.payment_method,
  p_reference text default null,
  p_qr_account_id uuid default null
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
  v_qr      uuid;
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

  v_qr := case when p_method = 'qr' then public.check_qr_account(p_qr_account_id) end;

  -- Lock the order so two tills cannot overpay it at the same time.
  perform 1 from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;
  select balance into v_balance from public.order_balances where order_id = p_order_id;
  if v_amount > v_balance then
    raise exception 'That is more than the balance of this order';
  end if;

  insert into public.order_payments (order_id, amount, method, qr_account_id, reference_no, received_by)
  values (p_order_id, v_amount, p_method::text, v_qr, case when p_method = 'qr' then nullif(btrim(p_reference), '') end, auth.uid())
  returning * into v_row;

  -- The method shown on the order is the one used at the counter; an order saved unpaid takes the first one.
  update public.orders set payment_method = p_method where id = p_order_id and payment_method is null;

  return v_row;
end;
$$;

revoke execute on function public.record_payment(uuid, numeric, public.payment_method, text, uuid) from anon, public;
grant execute on function public.record_payment(uuid, numeric, public.payment_method, text, uuid) to authenticated;

drop function public.pay_customer_balance(uuid, numeric, public.payment_method, text, text);

create or replace function public.pay_customer_balance(
  p_customer_id uuid,
  p_amount      numeric,
  p_method      public.payment_method,
  p_reference   text default null,
  p_note        text default null,
  p_qr_account_id uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_left        numeric := round(p_amount, 2);
  v_owed        numeric;
  v_pay         numeric;
  v_orders      jsonb := '[]'::jsonb;
  v_credit_paid numeric := 0;
  r             record;
  v_qr          uuid;
  v_qr_name     text;
begin
  if auth.uid() is null then
    raise exception 'Not authenticated';
  end if;
  if not public.is_staff() then
    raise exception 'This account is deactivated';
  end if;
  if v_left is null or v_left <= 0 then
    raise exception 'The amount must be greater than zero';
  end if;
  if p_method is null then
    raise exception 'Choose a payment method';
  end if;

  if p_method = 'qr' then
    v_qr := public.check_qr_account(p_qr_account_id);
    select name into v_qr_name from public.qr_accounts where id = v_qr;
  end if;

  -- Lock the customer and their orders so two tills cannot pay the same balance twice.
  perform 1 from public.customers where id = p_customer_id for update;
  if not found then
    raise exception 'Customer not found';
  end if;
  perform 1 from public.orders where customer_id = p_customer_id for update;

  select coalesce(total_owed, 0) into v_owed from public.customer_balances where customer_id = p_customer_id;
  if v_left > coalesce(v_owed, 0) then
    raise exception 'That is more than this customer owes (PHP %)', coalesce(v_owed, 0);
  end if;

  -- Oldest unpaid order first (BR18 to BR20). Each order gets an ordinary payment row, as at the counter.
  for r in
    select o.id, o.code, b.balance
    from public.orders o
    join public.order_balances b on b.order_id = o.id
    where o.customer_id = p_customer_id and b.balance > 0
    order by o.created_at, o.id
  loop
    exit when v_left <= 0;
    v_pay := least(v_left, r.balance);
    insert into public.order_payments (order_id, amount, method, qr_account_id, reference_no, received_by)
    values (r.id, v_pay, p_method::text, v_qr, case when p_method = 'qr' then nullif(btrim(p_reference), '') end, auth.uid());
    update public.orders set payment_method = p_method where id = r.id and payment_method is null;
    v_orders := v_orders || jsonb_build_object('code', r.code, 'amount', v_pay);
    v_left := v_left - v_pay;
  end loop;

  -- What is left pays the manual credit (old accounts, BR31).
  if v_left > 0 then
    insert into public.ledger_entries (customer_id, kind, amount, note, created_by)
    values (
      p_customer_id, 'payment', v_left,
      coalesce(nullif(btrim(p_note), ''), case when p_method = 'qr' then coalesce(v_qr_name, 'QR') || ' payment' else 'Cash payment' end),
      auth.uid()
    );
    v_credit_paid := v_left;
  end if;

  return jsonb_build_object('orders', v_orders, 'credit', v_credit_paid);
end;
$$;

revoke execute on function public.pay_customer_balance(uuid, numeric, public.payment_method, text, text, uuid) from anon, public;
grant execute on function public.pay_customer_balance(uuid, numeric, public.payment_method, text, text, uuid) to authenticated;

-- ---------------------------------------------------------------- audit log lines
-- Same as before, plus clear lines for the QR codes, and QR payments name the code instead of always 'GCash'.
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
             case v_row ->> 'method'
               when 'qr' then coalesce((select q.name from public.qr_accounts q where q.id = nullif(v_row ->> 'qr_account_id', '')::uuid), 'QR')
               else 'cash' end, v_row ->> 'amount',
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
    when 'qr_accounts' then
      case
        when v_soft or tg_op = 'INSERT' then format('%s payment QR %s', v_verb, v_row ->> 'name')
        when v_changed ? 'name' then format('Renamed payment QR %s to %s', v_old ->> 'name', v_new ->> 'name')
        when v_changed ? 'image_path' then format('Replaced the picture of payment QR %s', v_row ->> 'name')
        when v_changed ? 'active' then format('Turned payment QR %s %s', v_row ->> 'name',
                                              case when (v_new ->> 'active')::boolean then 'on' else 'off' end)
        else format('Edited payment QR %s', v_row ->> 'name')
      end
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
