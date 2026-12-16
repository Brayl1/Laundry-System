-- Credit Ledger interest: an admin sets a daily percentage; every day each customer who owes money
-- gets an interest charge on everything they owe (unpaid orders plus credit). The charge is a normal
-- ledger entry, so it shows in their history, adds to the balance (interest on interest), and can be reversed.

alter table public.settings
  add column ledger_interest_pct numeric(6, 3) not null default 0
    constraint settings_ledger_interest_pct_range check (ledger_interest_pct >= 0 and ledger_interest_pct <= 100);

-- Which day an interest charge is for. One per customer per day, so running the job twice changes nothing.
alter table public.ledger_entries add column interest_for date;
create unique index ledger_entries_one_interest_a_day on public.ledger_entries (customer_id, interest_for)
  where interest_for is not null;

-- Adds today's interest (shop time) for everyone who owes money. Safe to call any number of times a day.
-- Returns how many customers were charged.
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

revoke all on function public.accrue_ledger_interest() from public;
grant execute on function public.accrue_ledger_interest() to authenticated;

-- Run it every day at 00:05 shop time (16:05 UTC). The ledger page also calls it when opened,
-- as a safety net; the one-a-day rule keeps that from double charging.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('ledger-daily-interest', '5 16 * * *', 'select public.accrue_ledger_interest()');
