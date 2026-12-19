-- Categorías Pensión, Parafiscales, Gym, Seguros y Educación para todos los hogares (y para los nuevos)
insert into public.categories(household_id, name, kind, default_scope, icon)
select id, 'Pensión', 'gasto', 'personal', '👴' from public.households
on conflict (household_id, kind, name) do nothing;
insert into public.categories(household_id, name, kind, default_scope, icon)
select id, 'Parafiscales', 'gasto', 'personal', '🧾' from public.households
on conflict (household_id, kind, name) do nothing;
insert into public.categories(household_id, name, kind, default_scope, icon)
select id, 'Gym', 'gasto', 'personal', '🏋️' from public.households
on conflict (household_id, kind, name) do nothing;
insert into public.categories(household_id, name, kind, default_scope, icon)
select id, 'Seguros', 'gasto', 'personal', '🛡️' from public.households
on conflict (household_id, kind, name) do nothing;
insert into public.categories(household_id, name, kind, default_scope, icon)
select id, 'Educación', 'gasto', 'personal', '🎓' from public.households
on conflict (household_id, kind, name) do nothing;

-- Hogares creados después también las reciben
create or replace function public.seed_extra_categories() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.categories(household_id, name, kind, default_scope, icon)
  values (new.id, 'Pensión', 'gasto', 'personal', '👴'), (new.id, 'Parafiscales', 'gasto', 'personal', '🧾'), (new.id, 'Gym', 'gasto', 'personal', '🏋️'), (new.id, 'Seguros', 'gasto', 'personal', '🛡️'), (new.id, 'Educación', 'gasto', 'personal', '🎓')
  on conflict (household_id, kind, name) do nothing;
  return new;
end $$;
revoke all on function public.seed_extra_categories() from public, anon, authenticated;
drop trigger if exists trg_seed_extra_categories on public.households;
create trigger trg_seed_extra_categories after insert on public.households for each row execute function public.seed_extra_categories();

notify pgrst, 'reload schema';
