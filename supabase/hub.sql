-- Выполнить один раз в Supabase → SQL Editor
create table if not exists public.saves (
  user_id uuid not null references auth.users(id) on delete cascade,
  game_id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, game_id)
);
alter table public.saves enable row level security;
create policy "own saves select" on public.saves for select using (auth.uid() = user_id);
create policy "own saves insert" on public.saves for insert with check (auth.uid() = user_id);
create policy "own saves update" on public.saves for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own saves delete" on public.saves for delete using (auth.uid() = user_id);
-- При конфликте побеждает более новая запись: не даём перезаписать свежий сейв старым
create or replace function public.saves_keep_newer() returns trigger language plpgsql as $$
begin
  if new.updated_at < old.updated_at then return null; end if;
  return new;
end $$;
create trigger saves_keep_newer before update on public.saves
  for each row execute function public.saves_keep_newer();
