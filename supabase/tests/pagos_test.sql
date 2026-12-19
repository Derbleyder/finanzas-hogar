\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin begin execute sql; exception when others then return; end; raise exception 'FALLO: %', msg; end $$;
-- Alexandra (2222) le paga a Pablo (1111)
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
insert into public.settlements(from_user, to_user, amount, date, note) values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111',450000,'2026-12-05','Arriendo');
do $$ begin
  perform pg_temp.expect_error($q$ insert into public.settlements(from_user,to_user,amount,date) values ('22222222-2222-2222-2222-222222222222','22222222-2222-2222-2222-222222222222',1,'2026-12-05') $q$, 'pago a sí misma');
  perform pg_temp.expect_error($q$ insert into public.settlements(from_user,to_user,amount,date) values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111',0,'2026-12-05') $q$, 'pago cero');
  perform pg_temp.expect_error($q$ insert into public.settlements(from_user,to_user,amount,date) values ('22222222-2222-2222-2222-222222222222','55555555-5555-5555-5555-555555555555',1,'2026-12-05') $q$, 'pago a alguien de otro hogar');
end $$;
reset role;
-- Pablo lo ve, no lo puede borrar (no lo creó)
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin if (select count(*) from public.settlements) <> 1 then raise exception 'FALLO: no ve el pago'; end if; end $$;
delete from public.settlements;
reset role;
do $$ begin if (select count(*) from public.settlements) <> 1 then raise exception 'FALLO: borró pago ajeno'; end if; end $$;
-- Otro hogar: no ve ni registra pagos en este hogar
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
do $$ begin
  if (select count(*) from public.settlements) <> 0 then raise exception 'FALLO: ve pagos ajenos'; end if;
  perform pg_temp.expect_error($q$ insert into public.settlements(from_user,to_user,amount,date) values ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111',1,'2026-12-05') $q$, 'registrar pago de otros');
end $$;
reset role;
\echo 'PRUEBAS DE PAGOS PASARON'
