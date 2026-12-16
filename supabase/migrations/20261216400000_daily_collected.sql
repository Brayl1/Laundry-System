-- Overview income fix: each day in report_summary.daily now also carries `collected`, the money actually
-- received that day (order payments plus credit ledger payments), counted on the day it was paid.
-- Before, the Overview only showed the price of orders created that day, so a payment on an older order
-- (or on a customer's credit) never showed as income.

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
      select jsonb_agg(jsonb_build_object('date', d.day, 'income', d.income, 'orders', d.orders, 'collected', d.collected) order by d.day)
      from (
        select day, sum(income) as income, sum(orders) as orders, sum(collected) as collected
        from (
          select to_char((o.created_at at time zone p_tz)::date, 'YYYY-MM-DD') as day,
                 o.subtotal as income, 1 as orders, 0::numeric as collected
          from public.orders o
          where p_start is null or o.created_at >= p_start
          union all
          select to_char((p.created_at at time zone p_tz)::date, 'YYYY-MM-DD'), 0, 0, p.amount
          from public.order_payments p
          where p_start is null or p.created_at >= p_start
          union all
          -- Payments on credit; a "payment" that only reverses a wrong charge is not money received.
          select to_char((e.created_at at time zone p_tz)::date, 'YYYY-MM-DD'), 0, 0, e.amount
          from public.ledger_entries e
          where e.kind = 'payment' and e.reverses_id is null
            and (p_start is null or e.created_at >= p_start)
        ) x
        group by day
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
