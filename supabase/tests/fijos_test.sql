\set ON_ERROR_STOP 1
-- Requiere haber corrido rls_test.sql (usa sus usuarios y hogar "Casa")
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin begin execute sql; exception when others then return; end; raise exception 'FALLO: %', msg; end $$;

select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into public.recurring_items(kind,scope,amount,day_of_month,user_id,description) values
 ('gasto','hogar',1500000,5,'11111111-1111-1111-1111-111111111111','Arriendo'),
 ('gasto','personal',300000,31,'11111111-1111-1111-1111-111111111111','Ahorro');
do $$ begin
  perform pg_temp.expect_error($q$ insert into public.recurring_items(kind,scope,amount,day_of_month,user_id,description) values ('ingreso','personal',1,1,'22222222-2222-2222-2222-222222222222','x') $q$, 'ingreso fijo ajeno');
end $$;
reset role;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.recurring_items(kind,scope,amount,day_of_month,user_id,description) values ('ingreso','personal',3000000,15,'22222222-2222-2222-2222-222222222222','Salario');
-- ella aplica fijos de febrero: 3 movimientos, ahorro el 28
do $$ begin
  if public.apply_recurring('2027-02-01','2027-02-28') <> 3 then raise exception 'FALLO: no aplicó 3'; end if;
end $$;
reset role;
-- él aplica de nuevo: no duplica
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  if public.apply_recurring('2027-02-01','2027-02-28') <> 0 then raise exception 'FALLO: duplicó'; end if;
  if (select date from public.transactions where description = 'Ahorro' and date >= '2027-02-01') <> '2027-02-28' then raise exception 'FALLO: día 31 en febrero'; end if;
  -- periodo que cruza mes (25 ene - 24 feb): arriendo día 5 cae en febrero
  perform public.apply_recurring('2027-01-25','2027-02-24');
  if not exists(select 1 from public.transactions where description='Arriendo' and date='2027-02-05' and recurring_period='2027-01-25') then raise exception 'FALLO: ciclo cruzado'; end if;
  -- no puede borrar el fijo de ella
  delete from public.recurring_items where description = 'Salario';
end $$;
reset role;
do $$ begin
  if not exists(select 1 from public.recurring_items where description='Salario') then raise exception 'FALLO: borró fijo ajeno'; end if;
  if (select created_by from public.transactions where description='Arriendo' limit 1) <> '11111111-1111-1111-1111-111111111111' then raise exception 'FALLO: created_by del fijo'; end if;
end $$;
-- intruso no ve fijos ni puede aplicarlos
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin
  if (select count(*) from public.recurring_items) <> 0 then raise exception 'FALLO: intruso ve fijos'; end if;
  perform pg_temp.expect_error($q$ select public.apply_recurring('2027-02-01','2027-02-28') $q$, 'intruso aplicó');
end $$;
reset role;
-- intentos con nombre inválido se rechazan antes de mirar el código
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin perform pg_temp.expect_error($q$ select public.join_household('X', '') $q$, 'nombre vacío aceptado'); end $$;
reset role;
\echo 'PRUEBAS DE FIJOS PASARON'
