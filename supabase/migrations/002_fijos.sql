-- Movimientos fijos (arriendo, ahorro, descuentos, ingresos fijos) que se cargan solos cada periodo.

create table if not exists public.recurring_items (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  kind text not null check (kind in ('gasto','ingreso')),
  scope text not null check (scope in ('hogar','personal')),
  category_id uuid references public.categories(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0 and amount < 1e12),
  day_of_month smallint not null check (day_of_month between 1 and 31),
  user_id uuid not null references auth.users(id) on delete cascade,
  description text not null check (char_length(description) between 1 and 120),
  active boolean not null default true,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (kind = 'gasto' or scope = 'personal')
);

alter table public.transactions add column if not exists recurring_id uuid references public.recurring_items(id) on delete set null;
alter table public.transactions add column if not exists recurring_period date;
create unique index if not exists tx_recurring_once on public.transactions(recurring_id, recurring_period) where recurring_id is not null;

drop trigger if exists trg_refs on public.recurring_items;
create trigger trg_refs before insert or update on public.recurring_items for each row execute function public.enforce_member_refs();
-- reutiliza la validación de user_id / categoría
create or replace function public.enforce_member_refs() returns trigger
language plpgsql set search_path = public as $$
declare uid uuid; j jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' and j ? 'created_by' and auth.uid() is not null and coalesce(current_setting('app.recurring', true), '') <> '1' then
    new := jsonb_populate_record(new, jsonb_build_object('created_by', auth.uid()));
  end if;
  if tg_op = 'UPDATE' and j ? 'created_by' and (j->>'created_by') is distinct from (to_jsonb(old)->>'created_by') then
    raise exception 'No permitido';
  end if;
  if tg_op = 'UPDATE' and new.household_id <> old.household_id then
    raise exception 'No permitido';
  end if;
  uid := null;
  if tg_table_name in ('transactions','income_bases','recurring_items') then uid := (j->>'user_id')::uuid;
  elsif tg_table_name = 'investments' then uid := (j->>'owner_id')::uuid;
  end if;
  if uid is not null and not exists(select 1 from public.members where household_id = new.household_id and user_id = uid) then
    raise exception 'El usuario no pertenece al hogar';
  end if;
  if tg_table_name in ('transactions','recurring_items') and (j->>'category_id') is not null
     and not exists(select 1 from public.categories c where c.id = (j->>'category_id')::uuid and c.household_id = new.household_id) then
    raise exception 'Categoría inválida';
  end if;
  if tg_table_name = 'investment_expenses'
     and not exists(select 1 from public.investments i where i.id = (j->>'investment_id')::uuid and i.household_id = new.household_id) then
    raise exception 'Inversión inválida';
  end if;
  return new;
end $$;

alter table public.recurring_items enable row level security;
revoke all on public.recurring_items from anon;
grant select, insert, update, delete on public.recurring_items to authenticated;
drop policy if exists recurring_sel on public.recurring_items;
drop policy if exists recurring_ins on public.recurring_items;
drop policy if exists recurring_upd on public.recurring_items;
drop policy if exists recurring_del on public.recurring_items;
create policy recurring_sel on public.recurring_items for select to authenticated using (public.is_member(household_id));
-- Un ingreso fijo solo lo crea quien lo recibe; un gasto fijo cualquiera del hogar
create policy recurring_ins on public.recurring_items for insert to authenticated
  with check (public.is_member(household_id) and (kind = 'gasto' or user_id = auth.uid()));
create policy recurring_upd on public.recurring_items for update to authenticated
  using (public.is_member(household_id) and (created_by = auth.uid() or user_id = auth.uid()))
  with check (public.is_member(household_id) and (kind = 'gasto' or user_id = auth.uid()));
create policy recurring_del on public.recurring_items for delete to authenticated
  using (public.is_member(household_id) and (created_by = auth.uid() or user_id = auth.uid()));

-- Carga los fijos del periodo [p_start, p_end] una sola vez (idempotente, sirve desde los dos celulares)
create or replace function public.apply_recurring(p_start date, p_end date) returns int
language plpgsql security definer set search_path = public as $$
declare h uuid := public.current_household(); n int := 0; r record; d date; y int; m int; last int;
begin
  if h is null then raise exception 'No autenticado'; end if;
  if p_end < p_start or p_end - p_start > 40 then raise exception 'Periodo inválido'; end if;
  perform set_config('app.recurring', '1', true);
  for r in select * from public.recurring_items where household_id = h and active loop
    -- fecha del fijo dentro del periodo (prueba el mes de inicio y el siguiente)
    d := null;
    foreach y in array array[0, 1] loop
      m := extract(month from (p_start + make_interval(months => y)))::int;
      last := extract(day from (date_trunc('month', p_start + make_interval(months => y)) + interval '1 month - 1 day'))::int;
      if d is null then
        d := make_date(extract(year from (p_start + make_interval(months => y)))::int, m, least(r.day_of_month, last));
        if d < p_start or d > p_end then d := null; end if;
      end if;
    end loop;
    if d is null then continue; end if;
    insert into public.transactions(household_id, kind, scope, category_id, amount, date, user_id, description, created_by, recurring_id, recurring_period)
    values (h, r.kind, r.scope, r.category_id, r.amount, d, r.user_id, r.description, r.created_by, r.id, p_start)
    on conflict (recurring_id, recurring_period) where recurring_id is not null do nothing;
    if found then n := n + 1; end if;
  end loop;
  perform set_config('app.recurring', '', true);
  return n;
end $$;
revoke all on function public.apply_recurring(date, date) from public, anon;
grant execute on function public.apply_recurring(date, date) to authenticated;

-- Categoría Ahorro para hogares existentes (y nuevos)
insert into public.categories(household_id, name, kind, default_scope, icon)
select id, 'Ahorro', 'gasto', 'personal', '🐷' from public.households
on conflict (household_id, kind, name) do nothing;
insert into public.categories(household_id, name, kind, default_scope, icon)
select id, 'Seguridad social', 'gasto', 'personal', '🏥' from public.households
on conflict (household_id, kind, name) do nothing;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.recurring_items;
    exception when duplicate_object then null; end;
  end if;
end $$;

-- Revisión Codex 2: intentos de unión atómicos y nombre validado antes de mirar el código
-- Unirse con código. Devuelve null (sin distinguir el motivo) si el código no sirve.
-- Máximo 5 intentos por hora por usuario.
create or replace function public.join_household(p_code text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if exists(select 1 from public.members where user_id = auth.uid()) then raise exception 'Ya perteneces a un hogar'; end if;
  if p_display_name is null or char_length(trim(p_display_name)) not between 1 and 40 then raise exception 'Nombre inválido'; end if;
  -- Serializa los intentos de un mismo usuario
  perform pg_advisory_xact_lock(hashtext('join:' || auth.uid()::text));
  if (select count(*) from public.join_attempts where user_id = auth.uid() and at > now() - interval '1 hour') >= 5 then
    raise exception 'Demasiados intentos. Espera una hora.';
  end if;
  insert into public.join_attempts(user_id) values (auth.uid());
  select id into h from public.households
   where join_code = upper(trim(p_code)) and join_code_expires_at > now()
   for update;
  if h is null or (select count(*) from public.members where household_id = h) >= 2 then
    return null;
  end if;
  begin
    insert into public.members(household_id, user_id, display_name) values (h, auth.uid(), trim(p_display_name));
  exception when others then
    return null; -- el intento queda registrado
  end;
  -- Un código sirve una sola vez
  update public.households set join_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)), join_code_expires_at = now() where id = h;
  return h;
end $$;

-- Supabase guarda pgcrypto en otro esquema: los códigos se generan sin gen_random_bytes
alter table public.households alter column join_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
create or replace function public.rotate_join_code() returns text
language plpgsql security definer set search_path = public as $$
declare h uuid := public.current_household(); c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
begin
  if h is null then raise exception 'No autenticado'; end if;
  update public.households set join_code = c, join_code_expires_at = now() + interval '7 days' where id = h;
  return c;
end $$;

-- Que la API vea los cambios de inmediato
notify pgrst, 'reload schema';
