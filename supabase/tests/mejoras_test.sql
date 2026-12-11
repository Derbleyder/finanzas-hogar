\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin begin execute sql; exception when others then return; end; raise exception 'FALLO: %', msg; end $$;
-- datos del hogar de Pablo (de animales_test)
select set_config('t.vaca', (select id::text from public.investment_units where label='Vaca 3'), false);
select set_config('t.lote', (select investment_id::text from public.investment_units where label='Vaca 3'), false);
select set_config('t.cat', (select c.id::text from public.categories c join public.members m on m.household_id = c.household_id
  where m.user_id = '11111111-1111-1111-1111-111111111111' and c.kind = 'gasto' limit 1), false);

-- presupuesto: cualquiera del hogar lo fija; nunca negativo
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ begin
  update public.categories set monthly_budget = 500000 where id = current_setting('t.cat')::uuid;
  if not found then raise exception 'FALLO: no fija presupuesto'; end if;
  perform pg_temp.expect_error(format($q$ update public.categories set monthly_budget = -1 where id = %L $q$, current_setting('t.cat')), 'presupuesto negativo');
end $$;
reset role;
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
do $$ begin
  update public.categories set monthly_budget = 1 where id = current_setting('t.cat')::uuid;
  if found then raise exception 'FALLO: cambió presupuesto ajeno'; end if;
end $$;
reset role;
do $$ begin if (select monthly_budget from public.categories where id = current_setting('t.cat')::uuid) <> 500000 then raise exception 'FALLO: presupuesto'; end if; end $$;

-- pesajes
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into public.unit_weights(unit_id, date, kg) values (current_setting('t.vaca')::uuid, '2026-11-01', 380), (current_setting('t.vaca')::uuid, '2026-12-01', 410);
do $$ begin
  perform pg_temp.expect_error(format($q$ insert into public.unit_weights(unit_id,date,kg) values (%L,'2026-12-02',0) $q$, current_setting('t.vaca')), 'peso cero');
  insert into public.unit_weights(unit_id,date,kg,created_by) values (current_setting('t.vaca')::uuid,'2026-12-05',412,'22222222-2222-2222-2222-222222222222');
  if exists(select 1 from public.unit_weights where created_by <> auth.uid()) then raise exception 'FALLO: created_by falso'; end if;
  delete from public.unit_weights where date = '2026-12-05';
end $$;
-- próxima aplicación
select public.add_investment_expense(current_setting('t.lote')::uuid, '2026-12-01', 'Vacuna aftosa', 90000, array[current_setting('t.vaca')::uuid], '2027-06-01') as e \gset
select set_config('t.e', :'e', false);
do $$ begin
  perform pg_temp.expect_error(format($q$ select public.add_investment_expense(%L,'2026-12-01','x',1,'{}','2026-11-01') $q$, current_setting('t.lote')), 'próxima en el pasado');
end $$;
reset role;
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
do $$ begin
  if (select count(*) from public.unit_weights) <> 0 then raise exception 'FALLO: ve pesajes ajenos'; end if;
  perform pg_temp.expect_error(format($q$ insert into public.unit_weights(unit_id,date,kg) values (%L,'2026-12-02',100) $q$, current_setting('t.vaca')), 'pesaje en animal ajeno');
  perform pg_temp.expect_error(format($q$ select public.mark_next_done(%L) $q$, current_setting('t.e')), 'marcar hecho ajeno');
end $$;
reset role;
-- Alexandra (mismo hogar) puede marcar hecho, pero no borrar pesajes de Pablo
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.mark_next_done(current_setting('t.e')::uuid);
delete from public.unit_weights;
reset role;
do $$ begin
  if not (select next_done from public.investment_expenses where id = current_setting('t.e')::uuid) then raise exception 'FALLO: no marcó hecho'; end if;
  if (select count(*) from public.unit_weights) <> 2 then raise exception 'FALLO: borró pesajes ajenos'; end if;
end $$;
\echo 'PRUEBAS DE MEJORAS PASARON'
