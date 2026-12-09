-- Finanzas Hogar: esquema, seguridad (RLS) y funciones.
-- Ejecutar una sola vez en el SQL Editor de Supabase.

-- (sin dependencias de extensiones)

-- ===================== TABLAS =====================
create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  -- Código de invitación: 64 bits, vence y se puede renovar
  join_code text not null unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)),
  join_code_expires_at timestamptz not null default now() + interval '7 days',
  cycle_start_day smallint not null default 1 check (cycle_start_day in (1,5,10,15,20,25)),
  -- Historial de cambios del día de inicio: [{"day":1,"from":"2000-01-01"}, ...]
  cycle_history jsonb not null default '[{"day":1,"from":"2000-01-01"}]'::jsonb,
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

create table if not exists public.join_attempts (
  user_id uuid not null,
  at timestamptz not null default now()
);
create index if not exists join_attempts_user on public.join_attempts(user_id, at);

-- Hogar del usuario actual (se usa como valor por defecto de household_id)
create or replace function public.current_household() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from public.members where user_id = auth.uid();
$$;

-- Ingreso básico con historial: el reparto de cada periodo usa el último vigente.
create table if not exists public.income_bases (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(14,2) not null check (amount >= 0 and amount < 1e12),
  effective_from date not null,
  created_at timestamptz not null default now(),
  unique (household_id, user_id, effective_from)
);

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  kind text not null check (kind in ('gasto','ingreso')),
  default_scope text not null default 'personal' check (default_scope in ('hogar','personal')),
  icon text not null default '•' check (char_length(icon) <= 8),
  unique (household_id, kind, name)
);

create table if not exists public.investments (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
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
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (status = 'activa' or (sale_price is not null and sale_date is not null))
);

create table if not exists public.investment_expenses (
  id uuid primary key default gen_random_uuid(),
  investment_id uuid not null references public.investments(id) on delete cascade,
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  date date not null,
  concept text not null check (char_length(concept) between 1 and 120),
  amount numeric(14,2) not null check (amount > 0 and amount < 1e12),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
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

-- Máximo 2 integrantes por hogar (con bloqueo de la fila del hogar para evitar carreras)
create or replace function public.enforce_max_members() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from public.households where id = new.household_id for update;
  if (select count(*) from public.members where household_id = new.household_id) >= 2 then
    raise exception 'El hogar ya tiene 2 integrantes';
  end if;
  return new;
end $$;
drop trigger if exists trg_max_members on public.members;
create trigger trg_max_members before insert on public.members
for each row execute function public.enforce_max_members();

-- Valida referencias y fija created_by = usuario actual
create or replace function public.enforce_member_refs() returns trigger
language plpgsql set search_path = public as $$
declare uid uuid; j jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' and j ? 'created_by' and auth.uid() is not null then
    new := jsonb_populate_record(new, jsonb_build_object('created_by', auth.uid()));
  end if;
  if tg_op = 'UPDATE' and j ? 'created_by' and (j->>'created_by') is distinct from (to_jsonb(old)->>'created_by') then
    raise exception 'No permitido';
  end if;
  if tg_op = 'UPDATE' and new.household_id <> old.household_id then
    raise exception 'No permitido';
  end if;
  uid := null;
  if tg_table_name in ('transactions','income_bases') then uid := (j->>'user_id')::uuid;
  elsif tg_table_name = 'investments' then uid := (j->>'owner_id')::uuid;
  end if;
  if uid is not null and not exists(select 1 from public.members where household_id = new.household_id and user_id = uid) then
    raise exception 'El usuario no pertenece al hogar';
  end if;
  if tg_table_name = 'transactions' and (j->>'category_id') is not null
     and not exists(select 1 from public.categories c where c.id = (j->>'category_id')::uuid and c.household_id = new.household_id) then
    raise exception 'Categoría inválida';
  end if;
  if tg_table_name = 'investment_expenses'
     and not exists(select 1 from public.investments i where i.id = (j->>'investment_id')::uuid and i.household_id = new.household_id) then
    raise exception 'Inversión inválida';
  end if;
  return new;
end $$;
do $$ declare t text; begin
  foreach t in array array['transactions','income_bases','investments','investment_expenses','categories'] loop
    execute format('drop trigger if exists trg_refs on public.%I', t);
    execute format('create trigger trg_refs before insert or update on public.%I for each row execute function public.enforce_member_refs()', t);
  end loop;
end $$;

-- ===================== RPC =====================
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
    (h,'Ocio','gasto','personal','🎉'),(h,'Ahorro','gasto','personal','🐷'),(h,'Seguridad social','gasto','personal','🏥'),(h,'Otros','gasto','personal','•'),
    (h,'Salario','ingreso','personal','💼'),(h,'Prima / bono','ingreso','personal','🎁'),
    (h,'Venta inversión','ingreso','personal','📈'),(h,'Otros ingresos','ingreso','personal','➕');
  return h;
end $$;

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

create or replace function public.rotate_join_code() returns text
language plpgsql security definer set search_path = public as $$
declare h uuid := public.current_household(); c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
begin
  if h is null then raise exception 'No autenticado'; end if;
  update public.households set join_code = c, join_code_expires_at = now() + interval '7 days' where id = h;
  return c;
end $$;

-- Cambia el día de inicio del periodo desde la próxima vez que llegue ese día (no reescribe el pasado)
create or replace function public.set_cycle_start(p_day int) returns date
language plpgsql security definer set search_path = public as $$
declare h uuid := public.current_household(); d date := (now() at time zone 'America/Bogota')::date; f date;
begin
  if h is null then raise exception 'No autenticado'; end if;
  if p_day not in (1,5,10,15,20,25) then raise exception 'Día inválido'; end if;
  f := make_date(extract(year from d)::int, extract(month from d)::int, p_day);
  if f < d then f := (f + interval '1 month')::date; end if;
  update public.households
     set cycle_start_day = p_day,
         cycle_history = (select coalesce(jsonb_agg(e), '[]'::jsonb) from jsonb_array_elements(cycle_history) e where (e->>'from')::date < f)
                         || jsonb_build_array(jsonb_build_object('day', p_day, 'from', f))
   where id = h;
  return f;
end $$;

-- Guarda un movimiento y, si viene, actualiza el ingreso básico en la misma transacción
create or replace function public.add_transaction(
  p_kind text, p_scope text, p_category uuid, p_amount numeric, p_date date, p_user uuid,
  p_description text default null, p_basic numeric default null
) returns uuid language plpgsql security invoker set search_path = public as $$
declare id uuid; h uuid := public.current_household();
begin
  if p_basic is not null and (p_basic <= 0 or p_kind <> 'ingreso') then raise exception 'Ingreso básico inválido'; end if;
  insert into public.transactions(household_id, kind, scope, category_id, amount, date, user_id, description, is_basic_income)
  values (h, p_kind, case when p_kind = 'ingreso' then 'personal' else p_scope end, p_category, p_amount, p_date, p_user, p_description, p_basic is not null)
  returning transactions.id into id;
  if p_basic is not null then
    insert into public.income_bases(household_id, user_id, amount, effective_from) values (h, p_user, p_basic, p_date)
    on conflict (household_id, user_id, effective_from) do update set amount = excluded.amount;
  end if;
  return id;
end $$;

revoke all on function public.create_household(text,text) from public, anon;
revoke all on function public.join_household(text,text) from public, anon;
revoke all on function public.rotate_join_code() from public, anon;
revoke all on function public.set_cycle_start(int) from public, anon;
revoke all on function public.add_transaction(text,text,uuid,numeric,date,uuid,text,numeric) from public, anon;
grant execute on function public.create_household(text,text), public.join_household(text,text), public.rotate_join_code(),
  public.set_cycle_start(int), public.add_transaction(text,text,uuid,numeric,date,uuid,text,numeric) to authenticated;

-- ===================== RLS =====================
alter table public.households enable row level security;
alter table public.members enable row level security;
alter table public.join_attempts enable row level security;
alter table public.income_bases enable row level security;
alter table public.categories enable row level security;
alter table public.investments enable row level security;
alter table public.investment_expenses enable row level security;
alter table public.transactions enable row level security;

revoke all on all tables in schema public from anon;
-- Permisos explícitos (no dependen de la opción "Grant API access" de Supabase)
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.income_bases, public.categories, public.investments,
  public.investment_expenses, public.transactions to authenticated;
revoke all on public.join_attempts from authenticated;
-- Hogares y miembros: solo se pueden cambiar ciertas columnas
revoke insert, update, delete on public.households, public.members from authenticated;
grant select on public.households, public.members to authenticated;
grant update (name) on public.households to authenticated;
grant update (display_name, pay_frequency, pay_days) on public.members to authenticated;

drop policy if exists hh_select on public.households;
create policy hh_select on public.households for select to authenticated using (public.is_member(id));
drop policy if exists hh_update on public.households;
create policy hh_update on public.households for update to authenticated using (public.is_member(id)) with check (public.is_member(id));

drop policy if exists m_select on public.members;
create policy m_select on public.members for select to authenticated using (public.is_member(household_id));
drop policy if exists m_update on public.members;
create policy m_update on public.members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Lectura: todo el hogar. Escritura según quién es el dueño del dato.
do $$
declare t text;
begin
  foreach t in array array['income_bases','categories','investments','investment_expenses','transactions'] loop
    execute format('drop policy if exists %1$s_all on public.%1$s', t);
    execute format('drop policy if exists %1$s_sel on public.%1$s', t);
    execute format('drop policy if exists %1$s_ins on public.%1$s', t);
    execute format('drop policy if exists %1$s_upd on public.%1$s', t);
    execute format('drop policy if exists %1$s_del on public.%1$s', t);
    execute format('create policy %1$s_sel on public.%1$s for select to authenticated using (public.is_member(household_id))', t);
  end loop;
end $$;
-- Categorías: cualquiera del hogar
create policy categories_ins on public.categories for insert to authenticated with check (public.is_member(household_id));
create policy categories_upd on public.categories for update to authenticated using (public.is_member(household_id)) with check (public.is_member(household_id));
-- Ingreso básico: cada quien solo el suyo
create policy income_bases_ins on public.income_bases for insert to authenticated with check (public.is_member(household_id) and user_id = auth.uid());
create policy income_bases_upd on public.income_bases for update to authenticated using (user_id = auth.uid()) with check (public.is_member(household_id) and user_id = auth.uid());
create policy income_bases_del on public.income_bases for delete to authenticated using (user_id = auth.uid());
-- Movimientos: cualquiera registra (ej. "pagué la luz por los dos"); solo quien lo creó edita o borra.
-- El ingreso de cada uno solo lo registra la persona que lo recibe.
create policy transactions_ins on public.transactions for insert to authenticated
  with check (public.is_member(household_id) and (kind = 'gasto' or user_id = auth.uid()));
create policy transactions_upd on public.transactions for update to authenticated
  using (created_by = auth.uid()) with check (public.is_member(household_id) and (kind = 'gasto' or user_id = auth.uid()));
create policy transactions_del on public.transactions for delete to authenticated using (created_by = auth.uid());
-- Inversiones: el dueño o quien la creó
create policy investments_ins on public.investments for insert to authenticated with check (public.is_member(household_id));
create policy investments_upd on public.investments for update to authenticated
  using (public.is_member(household_id) and (owner_id = auth.uid() or created_by = auth.uid())) with check (public.is_member(household_id));
create policy investments_del on public.investments for delete to authenticated
  using (public.is_member(household_id) and (owner_id = auth.uid() or created_by = auth.uid()));
create policy investment_expenses_ins on public.investment_expenses for insert to authenticated with check (public.is_member(household_id));
create policy investment_expenses_upd on public.investment_expenses for update to authenticated
  using (created_by = auth.uid()) with check (public.is_member(household_id));
create policy investment_expenses_del on public.investment_expenses for delete to authenticated
  using (created_by = auth.uid() or exists(select 1 from public.investments i where i.id = investment_id and i.owner_id = auth.uid()));

-- Realtime para que el otro celular vea cambios al instante
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.transactions, public.investments, public.investment_expenses,
        public.income_bases, public.households, public.members;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
