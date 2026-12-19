alter table public.trades
  alter column created_by_id set default auth.uid();

alter table public.signals
  alter column created_by_id set default auth.uid();

alter table public.engine_configs
  alter column created_by_id set default auth.uid();

alter table public.broker_connections
  alter column created_by_id set default auth.uid();

alter table public.bridge_commands
  alter column created_by_id set default auth.uid();

alter table public.backtest_runs
  alter column created_by_id set default auth.uid();
