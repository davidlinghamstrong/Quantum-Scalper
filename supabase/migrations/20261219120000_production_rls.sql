create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(public.current_profile_role() = 'admin', false);
$$;

alter table public.profiles enable row level security;
alter table public.trades enable row level security;
alter table public.signals enable row level security;
alter table public.engine_configs enable row level security;
alter table public.broker_connections enable row level security;
alter table public.bridge_commands enable row level security;
alter table public.backtest_runs enable row level security;

drop policy if exists "profiles_self_select" on public.profiles;
create policy "profiles_self_select" on public.profiles
  for select to authenticated using (id = (select auth.uid()) or public.is_admin());

drop policy if exists "profiles_self_update" on public.profiles;
create policy "profiles_self_update" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()) and role = public.current_profile_role());

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update" on public.profiles
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'trades',
    'signals',
    'engine_configs',
    'broker_connections',
    'bridge_commands',
    'backtest_runs'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_select', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_insert', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_update', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_owner_delete', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_admin_all', table_name);

    execute format(
      'create policy %I on public.%I for select to authenticated using (created_by_id = (select auth.uid()) or public.is_admin())',
      table_name || '_owner_select', table_name
    );
    execute format(
      'create policy %I on public.%I for insert to authenticated with check (created_by_id = (select auth.uid()) or public.is_admin())',
      table_name || '_owner_insert', table_name
    );
    execute format(
      'create policy %I on public.%I for update to authenticated using (created_by_id = (select auth.uid()) or public.is_admin()) with check (created_by_id = (select auth.uid()) or public.is_admin())',
      table_name || '_owner_update', table_name
    );
    execute format(
      'create policy %I on public.%I for delete to authenticated using (created_by_id = (select auth.uid()) or public.is_admin())',
      table_name || '_owner_delete', table_name
    );
  end loop;
end;
$$;
