-- Finanzas Hogar: esquema, seguridad (RLS) y funciones.
-- Ejecutar una sola vez en el SQL Editor de Supabase.

create extension if not exists pgcrypto;

-- ===================== TABLAS =====================
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  join_code text not null unique default upper(substr(encode(gen_random_bytes(6), 'hex'), 1, 8)),
  cycle_start_day smallint not null default 1 check (cycle_start_day in (1,5,10,15,20,25)),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  pay_frequency text not null default 'mensual' check (pay_frequency in ('mensual','quincenal')),
  pay_days smallint[] not null default '{30}',
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id)
);

-- Ingreso básico con historial: el reparto de cada periodo usa el último vigente.
create table if not exists public.income_bases (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(14,2) not null check (amount >= 0 and amount < 1e12),
  effective_from date not null,
  created_at timestamptz not null default now(),
  unique (household_id, user_id, effective_from)
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  kind text not null check (kind in ('gasto','ingreso')),
  default_scope text not null default 'personal' check (default_scope in ('hogar','personal')),
  icon text not null default '•' check (char_length(icon) <= 8),
  unique (household_id, kind, name)
);

create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('vehiculo','ganado','cdt','acciones','inmueble','otro')),
  name text not null check (char_length(name) between 1 and 80),
  details jsonb not null default '{}'::jsonb,
  purchase_cost numeric(14,2) not null check (purchase_cost >= 0 and purchase_cost < 1e12),
  purchase_date date not null,
  status text not null default 'activa' check (status in ('activa','vendida')),
  sale_price numeric(14,2) check (sale_price >= 0 and sale_price < 1e12),
  sale_costs numeric(14,2) not null default 0 check (sale_costs >= 0),
  sale_date date,
  notes text check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  check (status = 'activa' or (sale_price is not null and sale_date is not null))
);

create table if not exists public.investment_expenses (
  id uuid primary key default gen_random_uuid(),
  investment_id uuid not null references public.investments(id) on delete cascade,
  household_id uuid not null references public.households(id) on delete cascade,
  date date not null,
  concept text not null check (char_length(concept) between 1 and 120),
  amount numeric(14,2) not null check (amount > 0 and amount < 1e12),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households(id) on delete cascade,
  kind text not null check (kind in ('gasto','ingreso')),
  scope text not null check (scope in ('hogar','personal')),
  category_id uuid references public.categories(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0 and amount < 1e12),
  date date not null,
  user_id uuid not null references auth.users(id) on delete cascade, -- quién pagó / quién recibió
  description text check (char_length(description) <= 200),
  is_basic_income boolean not null default false,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (kind = 'gasto' or scope = 'personal')
);

create index if not exists tx_household_date on public.transactions(household_id, date);
create index if not exists invexp_inv on public.investment_expenses(investment_id);

-- ===================== FUNCIONES DE SEGURIDAD =====================
create or replace function public.is_member(h uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.members m where m.household_id = h and m.user_id = auth.uid());
$$;

-- Máximo 2 integrantes por hogar
create or replace function public.enforce_max_members() returns trigger
language plpgsql set search_path = public as $$
begin
  if (select count(*) from public.members where household_id = new.household_id) >= 2 then
    raise exception 'El hogar ya tiene 2 integrantes';
  end if;
  return new;
end $$;
drop trigger if exists trg_max_members on public.members;
create trigger trg_max_members before insert on public.members
for each row execute function public.enforce_max_members();

-- Los usuarios referenciados deben pertenecer al hogar
create or replace function public.enforce_member_refs() returns trigger
language plpgsql set search_path = public as $$
declare uid uuid;
begin
  uid := null;
  if tg_table_name in ('transactions','income_bases') then
    uid := (to_jsonb(new)->>'user_id')::uuid;
  elsif tg_table_name = 'investments' then
    uid := (to_jsonb(new)->>'owner_id')::uuid;
  end if;
  if uid is not null and not exists(select 1 from public.members where household_id = new.household_id and user_id = uid) then
    raise exception 'El usuario no pertenece al hogar';
  end if;
  if tg_table_name = 'transactions' and (to_jsonb(new)->>'category_id') is not null
     and not exists(select 1 from public.categories c where c.id = (to_jsonb(new)->>'category_id')::uuid and c.household_id = new.household_id) then
    raise exception 'Categoría inválida';
  end if;
  if tg_table_name = 'investment_expenses'
     and not exists(select 1 from public.investments i where i.id = (to_jsonb(new)->>'investment_id')::uuid and i.household_id = new.household_id) then
    raise exception 'Inversión inválida';
  end if;
  return new;
end $$;
drop trigger if exists trg_refs_tx on public.transactions;
create trigger trg_refs_tx before insert or update on public.transactions for each row execute function public.enforce_member_refs();
drop trigger if exists trg_refs_ib on public.income_bases;
create trigger trg_refs_ib before insert or update on public.income_bases for each row execute function public.enforce_member_refs();
drop trigger if exists trg_refs_inv on public.investments;
create trigger trg_refs_inv before insert or update on public.investments for each row execute function public.enforce_member_refs();
drop trigger if exists trg_refs_ie on public.investment_expenses;
create trigger trg_refs_ie before insert or update on public.investment_expenses for each row execute function public.enforce_member_refs();

-- Crear hogar (con categorías base) y unirse con código
create or replace function public.create_household(p_name text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if exists(select 1 from public.members where user_id = auth.uid()) then raise exception 'Ya perteneces a un hogar'; end if;
  insert into public.households(name, created_by) values (p_name, auth.uid()) returning id into h;
  insert into public.members(household_id, user_id, display_name) values (h, auth.uid(), p_display_name);
  insert into public.categories(household_id, name, kind, default_scope, icon) values
    (h,'Luz','gasto','hogar','💡'),(h,'Agua','gasto','hogar','🚰'),(h,'Gas','gasto','hogar','🔥'),
    (h,'Internet','gasto','hogar','📶'),(h,'Arriendo','gasto','hogar','🏠'),(h,'Administración','gasto','hogar','🏢'),
    (h,'Mercado','gasto','hogar','🛒'),(h,'Mascotas','gasto','hogar','🐾'),(h,'Transporte','gasto','personal','🚌'),
    (h,'Salud','gasto','personal','🩺'),(h,'Ropa','gasto','personal','👕'),(h,'Celular','gasto','personal','📱'),
    (h,'Ocio','gasto','personal','🎉'),(h,'Otros','gasto','personal','•'),
    (h,'Salario','ingreso','personal','💼'),(h,'Prima / bono','ingreso','personal','🎁'),
    (h,'Venta inversión','ingreso','personal','📈'),(h,'Otros ingresos','ingreso','personal','➕');
  return h;
end $$;

create or replace function public.join_household(p_code text, p_display_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare h uuid;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select id into h from public.households where join_code = upper(trim(p_code));
  if h is null then raise exception 'Código inválido'; end if;
  insert into public.members(household_id, user_id, display_name) values (h, auth.uid(), p_display_name);
  return h;
end $$;

revoke all on function public.create_household(text,text) from public, anon;
revoke all on function public.join_household(text,text) from public, anon;
grant execute on function public.create_household(text,text) to authenticated;
grant execute on function public.join_household(text,text) to authenticated;

-- ===================== RLS =====================
alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.income_bases enable row level security;
alter table public.categories enable row level security;
alter table public.investments enable row level security;
alter table public.investment_expenses enable row level security;
alter table public.transactions enable row level security;

revoke all on all tables in schema public from anon;

drop policy if exists hh_select on public.households;
create policy hh_select on public.households for select to authenticated using (public.is_member(id));
drop policy if exists hh_update on public.households;
create policy hh_update on public.households for update to authenticated using (public.is_member(id)) with check (public.is_member(id));

drop policy if exists m_select on public.members;
create policy m_select on public.members for select to authenticated using (public.is_member(household_id));
drop policy if exists m_update on public.members;
create policy m_update on public.members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['income_bases','categories','investments','investment_expenses','transactions'] loop
    execute format('drop policy if exists %1$s_all on public.%1$s', t);
    execute format('create policy %1$s_all on public.%1$s for all to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id))', t);
  end loop;
end $$;

-- Bloquear cambio de hogar/ids en update de members y households
create or replace function public.lock_cols() returns trigger language plpgsql as $$
begin
  if tg_table_name = 'members' and (new.household_id <> old.household_id or new.user_id <> old.user_id) then
    raise exception 'No permitido';
  end if;
  if tg_table_name = 'households' and (new.created_by <> old.created_by or new.join_code <> old.join_code) then
    raise exception 'No permitido';
  end if;
  return new;
end $$;
drop trigger if exists trg_lock_members on public.members;
create trigger trg_lock_members before update on public.members for each row execute function public.lock_cols();
drop trigger if exists trg_lock_households on public.households;
create trigger trg_lock_households before update on public.households for each row execute function public.lock_cols();

-- Realtime para que el otro celular vea cambios al instante
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.transactions, public.investments, public.investment_expenses, public.income_bases;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
