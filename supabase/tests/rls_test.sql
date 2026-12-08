-- Pruebas de seguridad (RLS). Cada bloque debe terminar sin errores; los fallos se lanzan con RAISE.
\set ON_ERROR_STOP 1
insert into auth.users values
 ('11111111-1111-1111-1111-111111111111','andres@x.co'),
 ('22222222-2222-2222-2222-222222222222','ella@x.co'),
 ('33333333-3333-3333-3333-333333333333','intruso@x.co'),
 ('44444444-4444-4444-4444-444444444444','cuarto@x.co');

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;

-- 1. Andrés crea hogar
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select public.create_household('Casa','Andrés') as h \gset
reset role;
select join_code from public.households where id = :'h' \gset
select set_config('t.h', :'h', false);
select set_config('t.code', :'join_code', false);

-- 2. Ella se une con el código
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select public.join_household(:'join_code','Ella');
reset role;

-- 3. Un cuarto usuario no puede unirse (máximo 2)
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin
  begin perform public.join_household((select 'X'), 'Cuarto'); raise exception 'FALLO: código inválido aceptado'; exception when others then if sqlerrm like 'FALLO%' then raise; end if; end;
end $$;
reset role;
-- cuarto usuario con código válido: rechazado por máximo 2
select pg_temp.as_user('44444444-4444-4444-4444-444444444444');
do $$ begin
  begin perform public.join_household(current_setting('t.code'), 'Cuarto'); raise exception 'FALLO: tercer integrante aceptado'; exception when others then if sqlerrm like 'FALLO%' then raise; end if; end;
end $$;
reset role;

-- Ella registra gastos e ingreso
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.transactions(household_id,kind,scope,amount,date,user_id) values (:'h','gasto','hogar',200000,'2026-11-05','22222222-2222-2222-2222-222222222222');
insert into public.income_bases(household_id,user_id,amount,effective_from) values (:'h','22222222-2222-2222-2222-222222222222',3000000,'2026-01-01');
reset role;

-- 4. Andrés ve lo que registró ella (sincronización)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin if (select count(*) from public.transactions) <> 1 then raise exception 'FALLO: Andrés no ve el gasto'; end if; end $$;
reset role;

-- 5. El intruso no ve nada y no puede escribir
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin
  if (select count(*) from public.transactions) <> 0 then raise exception 'FALLO: intruso ve transacciones'; end if;
  if (select count(*) from public.households) <> 0 then raise exception 'FALLO: intruso ve hogares'; end if;
  if (select count(*) from public.members) <> 0 then raise exception 'FALLO: intruso ve miembros'; end if;
  if (select count(*) from public.categories) <> 0 then raise exception 'FALLO: intruso ve categorías'; end if;
end $$;
do $$ begin
  begin
    insert into public.transactions(household_id,kind,scope,amount,date,user_id) select id,'gasto','hogar',1,'2026-11-01','33333333-3333-3333-3333-333333333333' from public.households limit 1;
  exception when others then null; end;
end $$;
update public.transactions set amount = 1;
delete from public.transactions;
reset role;
do $$ begin if (select amount from public.transactions limit 1) <> 200000 then raise exception 'FALLO: intruso modificó datos'; end if; end $$;
select pg_temp.as_user('33333333-3333-3333-3333-333333333333');
do $$ begin
  begin
    insert into public.transactions(household_id,kind,scope,amount,date,user_id) values (current_setting('t.h')::uuid,'gasto','hogar',1,'2026-11-01','33333333-3333-3333-3333-333333333333');
    raise exception 'FALLO: intruso insertó';
  exception when others then if sqlerrm like 'FALLO%' then raise; end if; end;
end $$;
reset role;

-- 6. Integrante no puede registrar a nombre de alguien externo
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin
    insert into public.transactions(household_id,kind,scope,amount,date,user_id) values (current_setting('t.h')::uuid,'gasto','hogar',1,'2026-11-01','33333333-3333-3333-3333-333333333333');
    raise exception 'FALLO: user_id externo aceptado';
  exception when others then if sqlerrm like 'FALLO%' then raise; end if; end;
  -- valores negativos rechazados
  begin
    insert into public.transactions(household_id,kind,scope,amount,date,user_id) values (current_setting('t.h')::uuid,'gasto','hogar',-5,'2026-11-01','11111111-1111-1111-1111-111111111111');
    raise exception 'FALLO: monto negativo aceptado';
  exception when others then if sqlerrm like 'FALLO%' then raise; end if; end;
  -- no puede cambiar el nombre de su pareja
  update public.members set display_name = 'X' where user_id = '22222222-2222-2222-2222-222222222222';
  if (select display_name from public.members where user_id='22222222-2222-2222-2222-222222222222') <> 'Ella' then raise exception 'FALLO: editó a su pareja'; end if;
  -- no puede cambiar el código del hogar
  begin
    update public.households set join_code = 'AAAA' where id = current_setting('t.h')::uuid;
    raise exception 'FALLO: cambió join_code';
  exception when others then if sqlerrm like 'FALLO%' then raise; end if; end;
end $$;
reset role;

-- 7. anon no ve nada
set role anon;
do $$ begin
  begin perform count(*) from public.transactions; raise exception 'FALLO: anon lee'; exception when insufficient_privilege then null; end;
end $$;
reset role;

-- 8. Inversión y gasto en inversión ajena rechazado
insert into auth.users values ('55555555-5555-5555-5555-555555555555','otro@x.co');
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
select public.create_household('Otra casa','Otro') as h2 \gset
insert into public.investments(household_id,owner_id,type,name,purchase_cost,purchase_date) values (:'h2','55555555-5555-5555-5555-555555555555','ganado','Lote',1000,'2026-01-01') returning id as inv2 \gset
select set_config('t.inv2', :'inv2', false);
reset role;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  begin
    insert into public.investment_expenses(investment_id,household_id,date,concept,amount) values (current_setting('t.inv2')::uuid, current_setting('t.h')::uuid,'2026-01-02','x',1);
    raise exception 'FALLO: gasto en inversión de otro hogar';
  exception when others then if sqlerrm like 'FALLO%' then raise; end if; end;
end $$;
reset role;

\echo 'TODAS LAS PRUEBAS DE SEGURIDAD PASARON'
