create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'user' check (role in ('admin', 'user')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null,
  direction text not null check (direction in ('long', 'short')),
  status text not null default 'open' check (status in ('open', 'closed')),
  mode text not null default 'paper' check (mode in ('paper', 'live')),
  lots numeric not null,
  entry_price numeric not null,
  stop_loss numeric,
  take_profit numeric,
  exit_price numeric,
  pnl numeric not null default 0,
  r_multiple numeric not null default 0,
  risk_amount numeric not null default 0,
  confidence numeric,
  reason text,
  exit_reason text check (exit_reason in ('take_profit', 'stop_loss', 'manual', 'engine', 'broker')),
  opened_at timestamptz,
  closed_at timestamptz,
  broker_position_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.signals (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  symbol text not null,
  timeframe text,
  direction text not null check (direction in ('long', 'short')),
  confidence numeric not null,
  price numeric,
  spread_pips numeric,
  acted boolean not null default false,
  blocked_by text,
  reason text,
  components jsonb,
  session text,
  data_source text,
  evaluated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.engine_configs (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  label text default 'Scalping desk',
  instruments text[] not null default array['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD'],
  timeframe text not null default 'M1' check (timeframe in ('M1', 'M5', 'M15')),
  mode text not null default 'paper' check (mode in ('paper', 'live')),
  armed boolean not null default false,
  kill_switch boolean not null default false,
  starting_balance numeric not null default 10000,
  risk_per_trade_pct numeric not null default 0.5,
  fixed_lots numeric not null default 0.01,
  tp_profit_usd numeric not null default 1,
  daily_loss_cap_pct numeric not null default 3,
  max_open_positions integer not null default 3,
  max_trades_per_day integer not null default 0,
  min_confidence numeric not null default 68,
  max_spread_pips numeric not null default 1.8,
  atr_stop_mult numeric not null default 1.2,
  reward_ratio numeric not null default 1.8,
  cooldown_minutes integer not null default 15,
  sessions text[] not null default array['london', 'newyork'],
  cycle_lock_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.broker_connections (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  provider text not null default 'metaapi' check (provider in ('metaapi', 'local')),
  status text not null default 'unconfigured' check (status in ('unconfigured', 'provisioning', 'deployed', 'error')),
  account_id text,
  region text default 'new-york',
  login text,
  server text,
  account_name text,
  balance numeric,
  equity numeric,
  currency text,
  leverage numeric,
  is_demo boolean,
  last_sync timestamptz,
  error_message text,
  bridge_token text,
  last_seen timestamptz,
  agent_version numeric not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.bridge_commands (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  bridge_id text not null,
  type text not null check (type in ('account_info', 'candles', 'price', 'place_order', 'close_position', 'positions')),
  payload jsonb,
  status text not null default 'pending' check (status in ('pending', 'dispatched', 'done', 'error', 'expired')),
  result jsonb,
  error text,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.backtest_runs (
  id uuid primary key default gen_random_uuid(),
  created_by_id uuid not null references auth.users(id) on delete cascade,
  label text not null,
  symbols text[],
  timeframe text,
  bars numeric,
  data_source text,
  status text not null default 'complete' check (status in ('complete', 'failed')),
  params jsonb,
  metrics jsonb,
  equity jsonb[],
  trades jsonb[],
  started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();
