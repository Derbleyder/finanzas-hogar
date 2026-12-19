-- Animales (o unidades) dentro de una inversión: historial, tratamientos a una o varias, y venta individual.

create table if not exists public.investment_units (
  id uuid primary key default gen_random_uuid(),
  investment_id uuid not null references public.investments(id) on delete cascade,
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 60),          -- ej: "Lucero" o "Arete 023"
  notes text check (char_length(notes) <= 300),
  status text not null default 'activa' check (status in ('activa','vendida','baja')),
  sale_price numeric(14,2) check (sale_price >= 0 and sale_price < 1e12),
  sale_date date,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (status <> 'vendida' or (sale_price is not null and sale_date is not null))
);
create index if not exists inv_units_inv on public.investment_units(investment_id);
-- Crías: cada cría es un animal independiente (en el mismo lote o como inversión aparte) pero guarda quién es su madre
alter table public.investment_units add column if not exists mother_id uuid references public.investment_units(id) on delete set null;
alter table public.investment_units add column if not exists born_date date;
create index if not exists inv_units_mother on public.investment_units(mother_id);

-- Un gasto/tratamiento aplicado a uno o varios animales (sin filas = todo el lote)
create table if not exists public.investment_expense_units (
  expense_id uuid not null references public.investment_expenses(id) on delete cascade,
  unit_id uuid not null references public.investment_units(id) on delete cascade,
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  primary key (expense_id, unit_id)
);
create index if not exists ieu_unit on public.investment_expense_units(unit_id);

-- Valor 0 permitido = solo seguimiento (ej. revisión sin costo)
alter table public.investment_expenses drop constraint if exists investment_expenses_amount_check;
alter table public.investment_expenses add constraint investment_expenses_amount_check check (amount >= 0 and amount < 1e12);

create or replace function public.enforce_unit_refs() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'investment_units' then
    if tg_op = 'INSERT' and auth.uid() is not null then new.created_by := auth.uid(); end if;
    if tg_op = 'UPDATE' and (new.created_by <> old.created_by or new.investment_id <> old.investment_id or new.household_id <> old.household_id) then
      raise exception 'No permitido';
    end if;
    if not exists(select 1 from public.investments i where i.id = new.investment_id and i.household_id = new.household_id) then
      raise exception 'Inversión inválida';
    end if;
    if new.mother_id is not null and (new.mother_id = new.id or not exists(
         select 1 from public.investment_units m where m.id = new.mother_id
           and m.household_id = new.household_id and m.mother_id is distinct from new.id)) then
      raise exception 'Madre inválida';
    end if;
  else -- investment_expense_units: gasto y animal deben ser de la misma inversión y hogar
    if not exists(select 1 from public.investment_expenses e join public.investment_units u on u.investment_id = e.investment_id
                  where e.id = new.expense_id and u.id = new.unit_id and e.household_id = new.household_id and u.household_id = new.household_id) then
      raise exception 'Animal inválido';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists trg_unit_refs on public.investment_units;
create trigger trg_unit_refs before insert or update on public.investment_units for each row execute function public.enforce_unit_refs();
drop trigger if exists trg_unit_refs on public.investment_expense_units;
create trigger trg_unit_refs before insert or update on public.investment_expense_units for each row execute function public.enforce_unit_refs();

alter table public.investment_units enable row level security;
alter table public.investment_expense_units enable row level security;
revoke all on public.investment_units, public.investment_expense_units from anon;
grant select, insert, update, delete on public.investment_units to authenticated;
grant select, insert, delete on public.investment_expense_units to authenticated;

drop policy if exists units_sel on public.investment_units;
drop policy if exists units_ins on public.investment_units;
drop policy if exists units_upd on public.investment_units;
drop policy if exists units_del on public.investment_units;
create policy units_sel on public.investment_units for select to authenticated using (public.is_member(household_id));
create policy units_ins on public.investment_units for insert to authenticated with check (public.is_member(household_id));
create policy units_upd on public.investment_units for update to authenticated
  using (public.is_member(household_id) and (created_by = auth.uid() or exists(select 1 from public.investments i where i.id = investment_id and i.owner_id = auth.uid())))
  with check (public.is_member(household_id));
create policy units_del on public.investment_units for delete to authenticated
  using (public.is_member(household_id) and (created_by = auth.uid() or exists(select 1 from public.investments i where i.id = investment_id and i.owner_id = auth.uid())));

drop policy if exists ieu_sel on public.investment_expense_units;
drop policy if exists ieu_ins on public.investment_expense_units;
drop policy if exists ieu_del on public.investment_expense_units;
create policy ieu_sel on public.investment_expense_units for select to authenticated using (public.is_member(household_id));
create policy ieu_ins on public.investment_expense_units for insert to authenticated
  with check (public.is_member(household_id) and exists(select 1 from public.investment_expenses e where e.id = expense_id and e.created_by = auth.uid()));
create policy ieu_del on public.investment_expense_units for delete to authenticated
  using (public.is_member(household_id) and exists(select 1 from public.investment_expenses e where e.id = expense_id and e.created_by = auth.uid()));

-- Registra un gasto/tratamiento y lo asigna a varios animales en una sola transacción
create or replace function public.add_investment_expense(p_investment uuid, p_date date, p_concept text, p_amount numeric, p_units uuid[] default '{}')
returns uuid language plpgsql security invoker set search_path = public as $$
declare id uuid; u uuid;
begin
  insert into public.investment_expenses(investment_id, date, concept, amount) values (p_investment, p_date, p_concept, p_amount)
  returning investment_expenses.id into id;
  foreach u in array coalesce(p_units, '{}') loop
    insert into public.investment_expense_units(expense_id, unit_id) values (id, u);
  end loop;
  return id;
end $$;
revoke all on function public.add_investment_expense(uuid, date, text, numeric, uuid[]) from public, anon;
grant execute on function public.add_investment_expense(uuid, date, text, numeric, uuid[]) to authenticated;

-- Registrar una cría como inversión nueva, atada a su madre (todo o nada).
-- p_mother: animal madre; o p_mother_inv: inversión de ganado de una sola vaca aún sin animales (se crea su ficha).
create or replace function public.add_cria(p_name text, p_born date, p_cost numeric, p_owner uuid, p_notes text, p_mother uuid default null, p_mother_inv uuid default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare inv uuid; m uuid := p_mother; mname text;
begin
  if m is null then
    select name into mname from public.investments where id = p_mother_inv and type = 'ganado';
    if mname is null then raise exception 'Madre inválida'; end if;
    select id into m from public.investment_units where investment_id = p_mother_inv order by created_at limit 1;
    if m is null then
      insert into public.investment_units(investment_id, label) values (p_mother_inv, left(mname, 60)) returning id into m;
    end if;
  end if;
  insert into public.investments(type, name, purchase_cost, purchase_date, owner_id, details, notes, status, sale_costs)
    values ('ganado', p_name, coalesce(p_cost, 0), p_born, p_owner, jsonb_build_object('origen', 'cría'), p_notes, 'activa', 0)
    returning id into inv;
  insert into public.investment_units(investment_id, label, mother_id, born_date) values (inv, left(p_name, 60), m, p_born);
  return inv;
end $$;
revoke all on function public.add_cria(text, date, numeric, uuid, text, uuid, uuid) from public, anon;
grant execute on function public.add_cria(text, date, numeric, uuid, text, uuid, uuid) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.investment_units, public.investment_expense_units;
    exception when duplicate_object then null; end;
  end if;
end $$;

-- Que la API vea los cambios de inmediato
notify pgrst, 'reload schema';
