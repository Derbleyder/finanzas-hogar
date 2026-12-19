-- Mejoras: presupuestos por categoría, pesajes por animal y próximas aplicaciones (recordatorios).

-- 1) Presupuesto mensual por categoría (null = sin presupuesto)
alter table public.categories add column if not exists monthly_budget numeric(14,2)
  check (monthly_budget is null or (monthly_budget >= 0 and monthly_budget < 1e12));

-- 2) Pesajes de cada animal
create table if not exists public.unit_weights (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.investment_units(id) on delete cascade,
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  date date not null,
  kg numeric(8,2) not null check (kg > 0 and kg < 5000),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists unit_weights_unit on public.unit_weights(unit_id, date);

create or replace function public.enforce_weight_refs() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then new.created_by := auth.uid(); end if;
  if not exists(select 1 from public.investment_units u where u.id = new.unit_id and u.household_id = new.household_id) then
    raise exception 'Animal inválido';
  end if;
  return new;
end $$;
drop trigger if exists trg_weight_refs on public.unit_weights;
create trigger trg_weight_refs before insert or update on public.unit_weights for each row execute function public.enforce_weight_refs();

alter table public.unit_weights enable row level security;
revoke all on public.unit_weights from anon;
grant select, insert, delete on public.unit_weights to authenticated;
drop policy if exists uw_sel on public.unit_weights;
drop policy if exists uw_ins on public.unit_weights;
drop policy if exists uw_del on public.unit_weights;
create policy uw_sel on public.unit_weights for select to authenticated using (public.is_member(household_id));
create policy uw_ins on public.unit_weights for insert to authenticated with check (public.is_member(household_id));
create policy uw_del on public.unit_weights for delete to authenticated using (public.is_member(household_id) and created_by = auth.uid());

-- 3) Próxima aplicación de un gasto/tratamiento (ej. refuerzo de vacuna) y marca de hecho
alter table public.investment_expenses add column if not exists next_due date;
alter table public.investment_expenses add column if not exists next_done boolean not null default false;

drop function if exists public.add_investment_expense(uuid, date, text, numeric, uuid[]);
create or replace function public.add_investment_expense(p_investment uuid, p_date date, p_concept text, p_amount numeric, p_units uuid[] default '{}', p_next date default null)
returns uuid language plpgsql security invoker set search_path = public as $$
declare id uuid; u uuid;
begin
  if p_next is not null and p_next <= p_date then raise exception 'La próxima fecha debe ser posterior'; end if;
  insert into public.investment_expenses(investment_id, date, concept, amount, next_due) values (p_investment, p_date, p_concept, p_amount, p_next)
  returning investment_expenses.id into id;
  foreach u in array coalesce(p_units, '{}') loop
    insert into public.investment_expense_units(expense_id, unit_id) values (id, u);
  end loop;
  return id;
end $$;
revoke all on function public.add_investment_expense(uuid, date, text, numeric, uuid[], date) from public, anon;
grant execute on function public.add_investment_expense(uuid, date, text, numeric, uuid[], date) to authenticated;

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.unit_weights;
    exception when duplicate_object then null; end;
  end if;
end $$;

-- Cualquiera de los dos puede marcar como hecha una próxima aplicación (solo cambia esa marca)
create or replace function public.mark_next_done(p_expense uuid, p_done boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.investment_expenses set next_done = p_done
   where id = p_expense and next_due is not null and public.is_member(household_id);
  if not found then raise exception 'No permitido'; end if;
end $$;
revoke all on function public.mark_next_done(uuid, boolean) from public, anon;
grant execute on function public.mark_next_done(uuid, boolean) to authenticated;

-- Que la API vea los cambios de inmediato
notify pgrst, 'reload schema';
