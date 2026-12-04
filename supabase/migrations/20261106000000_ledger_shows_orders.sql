-- The Credit Ledger shows unpaid orders automatically, and one payment there settles them.
--
-- An unpaid or part-paid order already keeps its balance (order_balances), and customer_balances already adds a
-- customer's unpaid orders and their manual credit together. Nothing is copied into ledger_entries, so there is
-- still one source for what a customer owes (issue #4). This file adds the payment that works across both:
-- the cashier enters one amount, it pays the oldest unpaid orders first, and anything left pays the manual credit.

create or replace function public.pay_customer_balance(
  p_customer_id uuid,
  p_amount      numeric,
  p_method      public.payment_method,
  p_reference   text default null,
  p_note        text default null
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
    insert into public.order_payments (order_id, amount, method, reference_no, received_by)
    values (r.id, v_pay, p_method::text, case when p_method = 'qr' then nullif(btrim(p_reference), '') end, auth.uid());
    update public.orders set payment_method = p_method where id = r.id and payment_method is null;
    v_orders := v_orders || jsonb_build_object('code', r.code, 'amount', v_pay);
    v_left := v_left - v_pay;
  end loop;

  -- What is left pays the manual credit (old accounts, BR31).
  if v_left > 0 then
    insert into public.ledger_entries (customer_id, kind, amount, note, created_by)
    values (
      p_customer_id, 'payment', v_left,
      coalesce(nullif(btrim(p_note), ''), case when p_method = 'qr' then 'GCash payment' else 'Cash payment' end),
      auth.uid()
    );
    v_credit_paid := v_left;
  end if;

  return jsonb_build_object('orders', v_orders, 'credit', v_credit_paid);
end;
$$;

revoke execute on function public.pay_customer_balance(uuid, numeric, public.payment_method, text, text) from anon, public;
grant execute on function public.pay_customer_balance(uuid, numeric, public.payment_method, text, text) to authenticated;
