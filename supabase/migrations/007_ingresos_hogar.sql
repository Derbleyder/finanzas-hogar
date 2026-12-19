-- Ingresos del hogar vs personales:
--   hogar    = salario básico de nómina (lo que cuentan como ingreso del hogar)
--   personal = primas, comisiones, horas extra, bonos y otros (de quien los recibe)
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'public.transactions'::regclass and contype = 'c'
           and pg_get_constraintdef(oid) ilike '%gasto%' and pg_get_constraintdef(oid) ilike '%scope%' loop
    execute format('alter table public.transactions drop constraint %I', c);
  end loop;
end $$;

create or replace function public.add_transaction(
  p_kind text, p_scope text, p_category uuid, p_amount numeric, p_date date, p_user uuid,
  p_description text default null, p_basic numeric default null
) returns uuid language plpgsql security invoker set search_path = public as $$
declare id uuid; h uuid := public.current_household();
begin
  if p_basic is not null and (p_basic <= 0 or p_kind <> 'ingreso') then raise exception 'Ingreso básico inválido'; end if;
  insert into public.transactions(household_id, kind, scope, category_id, amount, date, user_id, description, is_basic_income)
  values (h, p_kind, p_scope, p_category, p_amount, p_date, p_user, p_description, p_basic is not null)
  returning transactions.id into id;
  if p_basic is not null then
    insert into public.income_bases(household_id, user_id, amount, effective_from) values (h, p_user, p_basic, p_date)
    on conflict (household_id, user_id, effective_from) do update set amount = excluded.amount;
  end if;
  return id;
end $$;

-- Salario = ingreso del hogar (también los ya registrados); categorías para lo personal
update public.categories set default_scope = 'hogar' where kind = 'ingreso' and name = 'Salario';
update public.transactions t set scope = 'hogar' from public.categories c
 where t.category_id = c.id and t.kind = 'ingreso' and c.name = 'Salario' and t.scope <> 'hogar';
insert into public.categories(household_id, name, kind, default_scope, icon)
select h.id, x.name, 'ingreso', 'personal', x.icon from public.households h,
  (values ('Comisiones', '💰'), ('Horas extra', '⏱️'), ('Primas', '🎁')) as x(name, icon)
on conflict (household_id, kind, name) do nothing;

create or replace function public.seed_income_categories() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.categories(household_id, name, kind, default_scope, icon)
  values (new.id, 'Comisiones', 'ingreso', 'personal', '💰'), (new.id, 'Horas extra', 'ingreso', 'personal', '⏱️'), (new.id, 'Primas', 'ingreso', 'personal', '🎁')
  on conflict (household_id, kind, name) do nothing;
  return new;
end $$;
revoke all on function public.seed_income_categories() from public, anon, authenticated;
drop trigger if exists trg_seed_income_categories on public.households;
create trigger trg_seed_income_categories after insert on public.households for each row execute function public.seed_income_categories();

-- Hogares nuevos: Salario nace como ingreso del hogar
create or replace function public.salario_hogar() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.kind = 'ingreso' and new.name = 'Salario' then new.default_scope := 'hogar'; end if;
  return new;
end $$;
drop trigger if exists trg_salario_hogar on public.categories;
create trigger trg_salario_hogar before insert on public.categories for each row execute function public.salario_hogar();

notify pgrst, 'reload schema';
