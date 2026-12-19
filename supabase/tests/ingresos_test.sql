\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin begin execute sql; exception when others then return; end; raise exception 'FALLO: %', msg; end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare sal uuid; com uuid; begin
  select id into sal from public.categories where name = 'Salario' and household_id = public.current_household();
  select id into com from public.categories where name = 'Comisiones' and household_id = public.current_household();
  if (select default_scope from public.categories where id = sal) <> 'hogar' then raise exception 'FALLO: Salario no es del hogar'; end if;
  if com is null then raise exception 'FALLO: falta Comisiones'; end if;
  perform public.add_transaction('ingreso','hogar',sal,3750000,'2026-12-15','11111111-1111-1111-1111-111111111111','Nómina: salario básico');
  perform public.add_transaction('ingreso','personal',com,420000,'2026-12-15','11111111-1111-1111-1111-111111111111','Extras del desprendible');
  if (select count(*) from public.transactions where kind='ingreso' and scope='hogar' and amount=3750000) <> 1 then raise exception 'FALLO: ingreso hogar'; end if;
  -- ingresos ajenos siguen prohibidos
  perform pg_temp.expect_error($q$ select public.add_transaction('ingreso','hogar',null,1,'2026-12-15','22222222-2222-2222-2222-222222222222') $q$, 'ingreso a nombre de otro');
end $$;
reset role;
\echo 'PRUEBAS DE INGRESOS PASARON'
