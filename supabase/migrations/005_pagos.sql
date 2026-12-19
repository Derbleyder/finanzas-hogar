-- Pagos entre la pareja para cruzar cuentas del hogar (ej. ella le paga a él su parte del arriendo).
-- No son gastos: solo saldan lo que uno le debe al otro.
create table if not exists public.settlements (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null default public.current_household() references public.households(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  amount numeric(14,2) not null check (amount > 0 and amount < 1e12),
  date date not null,
  note text check (char_length(note) <= 120),
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  check (from_user <> to_user)
);
create index if not exists settlements_hh on public.settlements(household_id, date);

create or replace function public.enforce_settlement_refs() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then
    new.created_by := auth.uid();
    if auth.uid() not in (new.from_user, new.to_user) then raise exception 'Solo quien paga o quien recibe puede registrar el pago'; end if;
  end if;
  if (select count(*) from public.members m where m.household_id = new.household_id and m.user_id in (new.from_user, new.to_user)) <> 2 then
    raise exception 'Integrante inválido';
  end if;
  return new;
end $$;
drop trigger if exists trg_settlement_refs on public.settlements;
create trigger trg_settlement_refs before insert or update on public.settlements for each row execute function public.enforce_settlement_refs();

alter table public.settlements enable row level security;
revoke all on public.settlements from anon;
grant select, insert, delete on public.settlements to authenticated;
drop policy if exists st_sel on public.settlements;
drop policy if exists st_ins on public.settlements;
drop policy if exists st_del on public.settlements;
create policy st_sel on public.settlements for select to authenticated using (public.is_member(household_id));
create policy st_ins on public.settlements for insert to authenticated with check (public.is_member(household_id));
create policy st_del on public.settlements for delete to authenticated using (public.is_member(household_id) and created_by = auth.uid());

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.settlements;
    exception when duplicate_object then null; end;
  end if;
end $$;

notify pgrst, 'reload schema';
