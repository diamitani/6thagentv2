-- PAL agent backend: business data only. Per-agent working state lives in each
-- workspace's Cloudflare Durable Object (SQLite); files live in R2.
-- orgs == workspaces (the DO instance name is the org id).

create extension if not exists pgcrypto;

-- ---------- tenancy ----------
create table if not exists public.orgs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text unique,
  created_at timestamptz not null default now()
);

create table if not exists public.memberships (
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'rep' check (role in ('owner', 'admin', 'rep')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);

create or replace function public.is_member(p_org uuid, p_roles text[] default array['owner','admin','rep'])
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.memberships m where m.org_id = p_org and m.user_id = auth.uid() and m.role = any(p_roles));
$$;

-- ---------- licenses & seats ----------
create table if not exists public.licenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.orgs(id) on delete cascade,
  tier text not null,
  seats_max int,                        -- null = unlimited (enterprise contract)
  billing_mode text not null default 'byok' check (billing_mode in ('byok', 'credits')),
  status text not null default 'active' check (status in ('trialing', 'active', 'past_due', 'canceled')),
  license_key text not null unique default encode(gen_random_bytes(18), 'hex'),
  price_monthly_cents int,
  discount_code text,
  current_period_end timestamptz,
  external_ref text,                    -- e.g. Stripe subscription id
  created_at timestamptz not null default now()
);
create index if not exists licenses_org_idx on public.licenses(org_id);

create table if not exists public.seats (
  id uuid primary key default gen_random_uuid(),
  license_id uuid not null references public.licenses(id) on delete cascade,
  org_id uuid not null references public.orgs(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  invite_email text,
  invite_token text unique default encode(gen_random_bytes(16), 'hex'),
  status text not null default 'invited' check (status in ('invited', 'active', 'revoked')),
  created_at timestamptz not null default now()
);

-- Enforce the seat cap at the database level.
create or replace function public.enforce_seat_cap() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max int; v_used int;
begin
  if new.status = 'revoked' then return new; end if;
  select seats_max into v_max from public.licenses where id = new.license_id for update;
  if v_max is null then return new; end if;
  select count(*) into v_used from public.seats where license_id = new.license_id and status <> 'revoked' and id <> new.id;
  if v_used >= v_max then raise exception 'seat cap reached (% of %)', v_used, v_max; end if;
  return new;
end $$;
drop trigger if exists seats_cap on public.seats;
create trigger seats_cap before insert or update on public.seats for each row execute function public.enforce_seat_cap();

create or replace function public.license_is_active(p_org_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.licenses l where l.org_id = p_org_id and l.status in ('trialing', 'active')
                 and (l.current_period_end is null or l.current_period_end > now()));
$$;

-- ---------- hidden discount codes ----------
create table if not exists public.discount_codes (
  code text primary key,
  percent_off int check (percent_off between 1 and 100),
  amount_off_cents int,
  applies_to_tiers text[],              -- null = all tiers
  max_redemptions int,
  redemptions int not null default 0,
  expires_at timestamptz,
  hidden boolean not null default true, -- never listed publicly; redeemed only via link/code
  note text,
  created_at timestamptz not null default now()
);

create or replace function public.redeem_discount(p_code text, p_tier text) returns public.discount_codes
language plpgsql security definer set search_path = public as $$
declare d public.discount_codes;
begin
  select * into d from public.discount_codes where code = upper(p_code) for update;
  if not found then raise exception 'invalid code'; end if;
  if d.expires_at is not null and d.expires_at < now() then raise exception 'code expired'; end if;
  if d.max_redemptions is not null and d.redemptions >= d.max_redemptions then raise exception 'code exhausted'; end if;
  if d.applies_to_tiers is not null and not (p_tier = any(d.applies_to_tiers)) then raise exception 'code not valid for tier'; end if;
  update public.discount_codes set redemptions = redemptions + 1 where code = d.code returning * into d;
  return d;
end $$;

-- ---------- prepaid credit ledger (hard stop, never fronted) ----------
-- Balance = sum(amount_cents). Top-ups are positive (only after payment clears),
-- reservations negative, settlements release the unused part of a reservation.
create table if not exists public.credit_ledger (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  kind text not null check (kind in ('topup', 'reserve', 'release', 'adjust', 'refund')),
  amount_cents int not null,
  run_id text,
  payment_ref text,                     -- Stripe payment intent / manual transfer reference
  note text,
  created_at timestamptz not null default now()
);
create index if not exists credit_ledger_org_idx on public.credit_ledger(org_id);
create unique index if not exists credit_ledger_reserve_once on public.credit_ledger(run_id) where kind = 'reserve';
create unique index if not exists credit_ledger_release_once on public.credit_ledger(run_id) where kind = 'release';
create unique index if not exists credit_ledger_payment_once on public.credit_ledger(payment_ref) where kind = 'topup';

create or replace function public.credit_balance(p_org_id uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(amount_cents), 0)::int from public.credit_ledger where org_id = p_org_id;
$$;

create or replace function public.reserve_credits(p_org_id uuid, p_run_id text, p_amount_cents int) returns boolean
language plpgsql security definer set search_path = public as $$
declare v_bal int;
begin
  if p_amount_cents <= 0 then return true; end if;
  perform pg_advisory_xact_lock(hashtext(p_org_id::text));   -- serialize per org
  select coalesce(sum(amount_cents), 0) into v_bal from public.credit_ledger where org_id = p_org_id;
  if v_bal < p_amount_cents then return false; end if;       -- HARD STOP
  insert into public.credit_ledger (org_id, kind, amount_cents, run_id, note)
    values (p_org_id, 'reserve', -p_amount_cents, p_run_id, 'run reservation');
  return true;
end $$;

create or replace function public.settle_credits(p_run_id text, p_actual_cents int) returns void
language plpgsql security definer set search_path = public as $$
declare r public.credit_ledger;
begin
  select * into r from public.credit_ledger where run_id = p_run_id and kind = 'reserve';
  if not found then return; end if;
  if -r.amount_cents > p_actual_cents then
    insert into public.credit_ledger (org_id, kind, amount_cents, run_id, note)
      values (r.org_id, 'release', -r.amount_cents - greatest(p_actual_cents, 0), p_run_id, 'unused reservation')
      on conflict do nothing;
  end if;
end $$;

-- Only call after the payment has actually cleared (webhook or manual confirmation).
create or replace function public.topup_credits(p_org_id uuid, p_amount_cents int, p_payment_ref text, p_note text default null) returns int
language plpgsql security definer set search_path = public as $$
begin
  if p_amount_cents <= 0 then raise exception 'amount must be positive'; end if;
  insert into public.credit_ledger (org_id, kind, amount_cents, payment_ref, note)
    values (p_org_id, 'topup', p_amount_cents, p_payment_ref, p_note) on conflict do nothing;
  return public.credit_balance(p_org_id);
end $$;

-- ---------- usage (mirrors DO run traces for billing/reporting) ----------
create table if not exists public.usage_events (
  id bigint generated always as identity primary key,
  org_id uuid not null references public.orgs(id) on delete cascade,
  run_id text,
  mode text check (mode in ('byok', 'credits')),
  model text,
  input_tokens int,
  output_tokens int,
  cost_cents int,
  created_at timestamptz not null default now()
);

-- ---------- RLS ----------
alter table public.orgs enable row level security;
alter table public.memberships enable row level security;
alter table public.licenses enable row level security;
alter table public.seats enable row level security;
alter table public.discount_codes enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.usage_events enable row level security;

create policy orgs_read on public.orgs for select using (public.is_member(id));
create policy memberships_read on public.memberships for select using (public.is_member(org_id));
create policy memberships_admin on public.memberships for all using (public.is_member(org_id, array['owner','admin'])) with check (public.is_member(org_id, array['owner','admin']));
create policy licenses_read on public.licenses for select using (public.is_member(org_id));
create policy seats_read on public.seats for select using (public.is_member(org_id));
create policy seats_admin on public.seats for all using (public.is_member(org_id, array['owner','admin'])) with check (public.is_member(org_id, array['owner','admin']));
create policy ledger_read on public.credit_ledger for select using (public.is_member(org_id, array['owner','admin']));
create policy usage_read on public.usage_events for select using (public.is_member(org_id, array['owner','admin']));
-- discount_codes: no client policies at all (hidden); service role only.

-- Ledger writes and credit functions are server-only.
revoke execute on function public.reserve_credits(uuid, text, int) from public, anon, authenticated;
revoke execute on function public.settle_credits(text, int) from public, anon, authenticated;
revoke execute on function public.topup_credits(uuid, int, text, text) from public, anon, authenticated;
revoke execute on function public.redeem_discount(text, text) from public, anon, authenticated;
