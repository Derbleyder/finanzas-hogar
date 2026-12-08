-- Pruebas de seguridad (RLS). Cualquier fallo se lanza con RAISE 'FALLO: ...'.
\set ON_ERROR_STOP 1
insert into auth.users values
 ('11111111-1111-1111-1111-111111111111','andres@x.co'),
 ('22222222-2222-2222-2222-222222222222','ella@x.co'),
 ('33333333-3333-3333-3333-333333333333','intruso@x.co'),
 ('44444444-4444-4444-4444-444444444444','cuarto@x.co'),
 ('55555555-5555-5555-5555-555555555555','otro@x.co');

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin
  begin execute sql; exception when others then return; end;
  raise exception 'FALLO: %', msg;
end $$;

-- 1. Andrés crea hogar
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_household('Casa','Andrés') as h \gset
select set_config('t.h', :'h', false);
-- código de 16 caracteres que vence
select join_code from public.households \gset
select set_config('t.code_old', :'join_code', false);
do $$ begin if length(current_setting('t.h')) = 0 then raise exception 'FALLO'; end if; end $$;
reset role;
do $$ begin if (select length(join_code) from public.households limit 1) <> 16 then raise exception 'FALLO: código corto'; end if; end $$;

-- 2. Código inválido: devuelve null sin decir por qué
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin if public.join_household('AAAAAAAAAAAAAAAA','X') is not null then raise exception 'FALLO: código falso aceptado'; end if; end $$;
-- límite de intentos (ya lleva 1; 4 más y el 6.º se bloquea)
do $$ begin
  for i in 1..4 loop perform public.join_household('BBBB','X'); end loop;
  perform pg_temp.expect_error($q$ select public.join_household('CCCC','X') $q$, 'sin límite de intentos');
end $$;
reset role;

-- 3. Ella se une con el código correcto; luego el código ya no sirve
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.join_household(:'join_code','Ella') is not null as unido \gset
reset role;
do $$ begin if not exists(select 1 from public.members where user_id='22222222-2222-2222-2222-222222222222') then raise exception 'FALLO: Ella no se unió'; end if; end $$;
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin if public.join_household(current_setting('t.code_old', true), 'Cuarto') is not null then raise exception 'FALLO: tercer integrante'; end if; end $$;
reset role;
-- tercer integrante con código vigente: rechazado por máximo 2
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.rotate_join_code() as code2 \gset
reset role;
select set_config('t.code2', :'code2', false);
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin if public.join_household(current_setting('t.code2'), 'Cuarto') is not null then raise exception 'FALLO: tercer integrante con código vigente'; end if; end $$;
reset role;

-- 4. Inserción SIN household_id (como hace la app): se llena sola
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.transactions(kind,scope,amount,date,user_id) values ('gasto','hogar',200000,'2026-11-05','22222222-2222-2222-2222-222222222222');
insert into public.income_bases(user_id,amount,effective_from) values ('22222222-2222-2222-2222-222222222222',3000000,'2026-01-01');
-- created_by no se puede falsificar
insert into public.transactions(kind,scope,amount,date,user_id,created_by) values ('gasto','hogar',1000,'2026-11-06','22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111');
reset role;
do $$ begin
  if exists(select 1 from public.transactions where amount = 1000 and created_by <> '22222222-2222-2222-2222-222222222222') then raise exception 'FALLO: created_by falsificado'; end if;
  if exists(select 1 from public.transactions where household_id is null) then raise exception 'FALLO'; end if;
end $$;

-- 5. Andrés ve lo de ella pero no puede borrarlo ni cambiar su básico
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  if (select count(*) from public.transactions) <> 2 then raise exception 'FALLO: Andrés no ve los gastos'; end if;
  delete from public.transactions;
  update public.income_bases set amount = 1;
  perform pg_temp.expect_error($q$ insert into public.income_bases(user_id,amount,effective_from) values ('22222222-2222-2222-2222-222222222222',1,'2026-02-01') $q$, 'básico ajeno');
  perform pg_temp.expect_error($q$ insert into public.transactions(kind,scope,amount,date,user_id) values ('ingreso','personal',5,'2026-11-01','22222222-2222-2222-2222-222222222222') $q$, 'ingreso a nombre de la pareja');
  -- sí puede registrar un gasto que pagó ella
  insert into public.transactions(kind,scope,amount,date,user_id) values ('gasto','hogar',50000,'2026-11-07','22222222-2222-2222-2222-222222222222');
end $$;
reset role;
do $$ begin
  if (select count(*) from public.transactions) <> 3 then raise exception 'FALLO: Andrés borró gastos de ella'; end if;
  if (select amount from public.income_bases limit 1) <> 3000000 then raise exception 'FALLO: Andrés cambió el básico de ella'; end if;
end $$;

-- 6. RPC add_transaction atómica con básico
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.add_transaction('ingreso','personal',null,3500000,'2026-11-30','11111111-1111-1111-1111-111111111111','Nómina',7000000);
do $$ begin
  perform pg_temp.expect_error($q$ select public.add_transaction('gasto','hogar',null,10,'2026-11-30','11111111-1111-1111-1111-111111111111',null,5) $q$, 'básico en gasto');
  perform pg_temp.expect_error($q$ select public.add_transaction('gasto','hogar',null,-10,'2026-11-30','11111111-1111-1111-1111-111111111111') $q$, 'monto negativo');
  if (select amount from public.income_bases where user_id = auth.uid()) <> 7000000 then raise exception 'FALLO: básico no guardado'; end if;
end $$;
-- set_cycle_start no reescribe historia
select public.set_cycle_start(25);
do $$ begin
  if jsonb_array_length((select cycle_history from public.households)) <> 2 then raise exception 'FALLO: historial de ciclo'; end if;
  perform pg_temp.expect_error($q$ select public.set_cycle_start(7) $q$, 'día inválido');
  perform pg_temp.expect_error($q$ update public.households set join_code = 'X' $q$, 'cambió join_code');
  perform pg_temp.expect_error($q$ update public.households set cycle_history = '[]' $q$, 'cambió historial');
  perform pg_temp.expect_error($q$ update public.members set household_id = gen_random_uuid() $q$, 'cambió de hogar');
  update public.members set display_name = 'X' where user_id = '22222222-2222-2222-2222-222222222222';
  update public.households set name = 'Casa nueva';
end $$;
reset role;
do $$ begin
  if (select display_name from public.members where user_id='22222222-2222-2222-2222-222222222222') <> 'Ella' then raise exception 'FALLO: editó a su pareja'; end if;
  if (select name from public.households where id = current_setting('t.h')::uuid) <> 'Casa nueva' then raise exception 'FALLO: no pudo renombrar'; end if;
end $$;

-- 7. Intruso: no ve ni toca nada
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin
  if (select count(*) from public.transactions) + (select count(*) from public.households) + (select count(*) from public.members)
     + (select count(*) from public.categories) + (select count(*) from public.income_bases) <> 0 then raise exception 'FALLO: intruso ve datos'; end if;
  update public.transactions set amount = 1; delete from public.transactions;
  perform pg_temp.expect_error(format($q$ insert into public.transactions(household_id,kind,scope,amount,date,user_id) values (%L,'gasto','hogar',1,'2026-11-01','33333333-3333-3333-3333-333333333333') $q$, current_setting('t.h')), 'intruso insertó');
  perform pg_temp.expect_error($q$ select public.rotate_join_code() $q$, 'intruso rotó código');
end $$;
reset role;
do $$ begin if (select count(*) from public.transactions where amount = 1) > 0 then raise exception 'FALLO: intruso modificó'; end if; end $$;

-- 8. anon no lee
set role anon;
do $$ begin perform pg_temp.expect_error('select count(*) from public.transactions', 'anon lee'); end $$;
reset role;

-- 9. Gasto en inversión de otro hogar rechazado
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select public.create_household('Otra casa','Otro') as h2 \gset
insert into public.investments(owner_id,type,name,purchase_cost,purchase_date) values ('55555555-5555-5555-5555-555555555555','ganado','Lote',1000,'2026-01-01') returning id as inv2 \gset
reset role;
select set_config('t.inv2', :'inv2', false);
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  perform pg_temp.expect_error(format($q$ insert into public.investment_expenses(investment_id,date,concept,amount) values (%L,'2026-01-02','x',1) $q$, current_setting('t.inv2')), 'gasto en inversión ajena');
  perform pg_temp.expect_error(format($q$ insert into public.investment_expenses(investment_id,household_id,date,concept,amount) values (%L,%L,'2026-01-02','x',1) $q$, current_setting('t.inv2'), current_setting('t.h')), 'gasto cruzado');
end $$;
reset role;

\echo 'TODAS LAS PRUEBAS DE SEGURIDAD PASARON'
