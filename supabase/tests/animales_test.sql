\set ON_ERROR_STOP 1
create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', u, false); execute 'set role authenticated'; end $$;
create or replace function pg_temp.expect_error(sql text, msg text) returns void language plpgsql as $$
begin begin execute sql; exception when others then return; end; raise exception 'FALLO: %', msg; end $$;

select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
insert into public.investments(owner_id,type,name,purchase_cost,purchase_date) values ('11111111-1111-1111-1111-111111111111','ganado','Lote 10 vacas',30000000,'2026-11-01') returning id as lote \gset
select set_config('t.lote', :'lote', false);
insert into public.investment_units(investment_id,label) select :'lote', 'Vaca ' || g from generate_series(1,10) g;
-- vitaminas a 3 vacas de una
select public.add_investment_expense(:'lote', '2026-11-10', 'Vitaminas', 105000, (select array_agg(id) from (select id from public.investment_units order by label limit 3) x)) as e1 \gset
select public.add_investment_expense(:'lote', '2026-11-12', 'Revisión', 0) as e2 \gset
do $$ begin
  if (select count(*) from public.investment_expense_units) <> 3 then raise exception 'FALLO: no asignó a 3'; end if;
end $$;
select set_config('t.vaca', (select id::text from public.investment_units limit 1), false);
reset role;
-- otro hogar
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
do $$ begin
  if (select count(*) from public.investment_units) + (select count(*) from public.investment_expense_units) <> 0 then raise exception 'FALLO: ve animales ajenos'; end if;
  perform pg_temp.expect_error(format($q$ insert into public.investment_units(investment_id,label) values (%L,'X') $q$, current_setting('t.lote')), 'animal en lote ajeno');
end $$;
insert into public.investments(owner_id,type,name,purchase_cost,purchase_date) values ('55555555-5555-5555-5555-555555555555','ganado','Otro',1,'2026-01-01') returning id as otro \gset
select set_config('t.otro', :'otro', false);
do $$ begin
  perform pg_temp.expect_error(format($q$ select public.add_investment_expense(%L,'2026-11-10','x',1,array[%L]::uuid[]) $q$, current_setting('t.otro'), current_setting('t.vaca')), 'gasto con animal ajeno');
end $$;
reset role;
-- todo o nada: si un animal es inválido, el gasto no queda
do $$ begin if exists(select 1 from public.investment_expenses where concept = 'x' and amount = 1) then raise exception 'FALLO: gasto quedó a medias'; end if; end $$;
-- Alexandra ve pero no borra animales de Pablo
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ begin
  if (select count(*) from public.investment_units) <> 10 then raise exception 'FALLO: no ve los animales'; end if;
  delete from public.investment_units;
  perform pg_temp.expect_error(format($q$ select public.add_investment_expense(%L,'2026-11-10','x',-1) $q$, current_setting('t.lote')), 'negativo');
end $$;
reset role;
do $$ begin if (select count(*) from public.investment_units) <> 10 then raise exception 'FALLO: borró animales ajenos'; end if; end $$;
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ begin
  perform pg_temp.expect_error($q$ update public.investment_units set status='vendida' where label='Vaca 1' $q$, 'venta sin precio');
  update public.investment_units set status='vendida', sale_price=4000000, sale_date='2026-12-01' where label='Vaca 1';
end $$;
reset role;
-- crías: madre del mismo lote, no ajena, no ella misma
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
do $$ declare m uuid; c uuid; begin
  select id into m from public.investment_units where label='Vaca 2';
  insert into public.investment_units(investment_id,label,mother_id,born_date) values (current_setting('t.lote')::uuid,'Tapete',m,'2026-11-20') returning id into c;
  insert into public.investment_units(investment_id,label,mother_id) values (current_setting('t.lote')::uuid,'Carmen',m);
  perform pg_temp.expect_error(format($q$ update public.investment_units set mother_id=id where id=%L $q$, c), 'madre de sí misma');
  perform pg_temp.expect_error(format($q$ update public.investment_units set mother_id=%L where id=%L $q$, c, m), 'ciclo madre-cría');
  if (select count(*) from public.investment_units where mother_id=m) <> 2 then raise exception 'FALLO: crías'; end if;
end $$;
reset role;
select set_config('t.madre', (select id::text from public.investment_units where label='Vaca 2'), false);
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
do $$ begin
  perform pg_temp.expect_error(format($q$ insert into public.investment_units(investment_id,label,mother_id) values (%L,'Y',%L) $q$, current_setting('t.otro'), current_setting('t.madre')), 'madre ajena');
end $$;
reset role;
-- cría como inversión aparte, atada a una madre de otro lote
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
do $$ declare inv uuid; begin
  inv := public.add_cria('Lucerito', '2026-12-01', 120000, '22222222-2222-2222-2222-222222222222', null, current_setting('t.madre')::uuid);
  if (select purchase_cost from public.investments where id = inv) <> 120000 then raise exception 'FALLO: costo de parto'; end if;
  if (select mother_id::text from public.investment_units where investment_id = inv) <> current_setting('t.madre') then raise exception 'FALLO: relación madre'; end if;
  perform pg_temp.expect_error($q$ select public.add_cria('X','2026-12-01',0,'22222222-2222-2222-2222-222222222222',null,null,null) $q$, 'cría sin madre');
end $$;
reset role;
select pg_temp.as_user('55555555-5555-5555-5555-555555555555');
do $$ begin
  perform pg_temp.expect_error(format($q$ select public.add_cria('Y','2026-12-01',0,'55555555-5555-5555-5555-555555555555',null,%L) $q$, current_setting('t.madre')), 'cría con madre ajena');
  perform pg_temp.expect_error(format($q$ select public.add_cria('Y','2026-12-01',0,'55555555-5555-5555-5555-555555555555',null,null,%L) $q$, current_setting('t.lote')), 'cría con inversión madre ajena');
end $$;
reset role;
do $$ begin if exists(select 1 from public.investments where name = 'Y') then raise exception 'FALLO: cría a medias'; end if; end $$;
\echo 'PRUEBAS DE ANIMALES PASARON'
