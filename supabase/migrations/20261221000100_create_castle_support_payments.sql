create table if not exists public.castle_support_payments (
  id uuid primary key default gen_random_uuid(),
  stripe_checkout_session_id text not null unique,
  stripe_payment_intent_id text not null unique,
  stripe_charge_id text not null unique,
  stripe_balance_transaction_id text not null,
  user_id uuid references auth.users(id) on delete set null,
  currency text not null default 'huf' check (currency = 'huf'),
  gross_amount_minor bigint not null check (gross_amount_minor > 0),
  stripe_fee_amount_minor bigint not null check (stripe_fee_amount_minor >= 0),
  stripe_fee_currency text not null,
  stripe_exchange_rate numeric(24, 12),
  stripe_fee_huf_minor bigint,
  refunded_amount_minor bigint not null default 0 check (refunded_amount_minor >= 0),
  net_amount_minor bigint generated always as (
    case
      when stripe_fee_huf_minor is null then null
      else greatest(gross_amount_minor - stripe_fee_huf_minor - refunded_amount_minor, 0)
    end
  ) stored,
  payment_status text not null default 'paid'
    check (payment_status in ('paid', 'partially_refunded', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists castle_support_payments_user_id_idx
  on public.castle_support_payments(user_id);

create index if not exists castle_support_payments_status_idx
  on public.castle_support_payments(payment_status);

alter table public.castle_support_payments enable row level security;

revoke all on public.castle_support_payments from anon, authenticated;
grant all on public.castle_support_payments to service_role;

create policy "No direct client access to castle support ledger"
  on public.castle_support_payments
  for all
  to anon, authenticated
  using (false)
  with check (false);
