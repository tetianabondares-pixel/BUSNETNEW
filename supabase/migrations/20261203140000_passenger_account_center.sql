create table if not exists public.saved_passengers (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  first_name text not null check (char_length(btrim(first_name)) between 1 and 80),
  last_name text not null check (char_length(btrim(last_name)) between 1 and 80),
  birth_date date check (birth_date is null or birth_date <= current_date),
  consent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists saved_passengers_user_idx
  on public.saved_passengers(user_id);

alter table public.saved_passengers enable row level security;

drop policy if exists "saved passengers own select" on public.saved_passengers;
create policy "saved passengers own select" on public.saved_passengers
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "saved passengers own insert" on public.saved_passengers;
create policy "saved passengers own insert" on public.saved_passengers
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "saved passengers own update" on public.saved_passengers;
create policy "saved passengers own update" on public.saved_passengers
  for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "saved passengers own delete" on public.saved_passengers;
create policy "saved passengers own delete" on public.saved_passengers
  for delete to authenticated using (user_id = auth.uid());

revoke all on public.saved_passengers from anon, authenticated;
grant select, delete on public.saved_passengers to authenticated;
grant insert (user_id, first_name, last_name, birth_date, consent_at)
  on public.saved_passengers to authenticated;
grant update (first_name, last_name, birth_date, updated_at)
  on public.saved_passengers to authenticated;

create table if not exists public.support_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  booking_id uuid references public.bookings(id) on delete set null,
  topic text not null
    check (topic in ('question', 'error', 'trip_info', 'cancellation', 'other')),
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  status text not null default 'new'
    check (status in ('new', 'in_progress', 'resolved')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists support_requests_user_idx
  on public.support_requests(user_id, created_at desc);
create index if not exists support_requests_status_idx
  on public.support_requests(status);

alter table public.support_requests enable row level security;

drop policy if exists "support requests own select" on public.support_requests;
create policy "support requests own select" on public.support_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "support requests own insert" on public.support_requests;
create policy "support requests own insert" on public.support_requests
  for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'new'
    and (
      booking_id is null
      or exists (
        select 1 from public.bookings b
        where b.id = booking_id and b.passenger_id = auth.uid()
      )
    )
  );

drop policy if exists "support requests admin update" on public.support_requests;
create policy "support requests admin update" on public.support_requests
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.support_requests from anon, authenticated;
grant select on public.support_requests to authenticated;
grant insert (user_id, booking_id, topic, message)
  on public.support_requests to authenticated;
grant update (status, updated_at) on public.support_requests to authenticated;

create table if not exists public.account_deletion_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'new'
    check (status in ('new', 'in_progress', 'resolved', 'rejected')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists account_deletion_one_open_idx
  on public.account_deletion_requests(user_id)
  where status in ('new', 'in_progress');

alter table public.account_deletion_requests enable row level security;

drop policy if exists "account deletion own select" on public.account_deletion_requests;
create policy "account deletion own select" on public.account_deletion_requests
  for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists "account deletion own insert" on public.account_deletion_requests;
create policy "account deletion own insert" on public.account_deletion_requests
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'new');

drop policy if exists "account deletion admin update" on public.account_deletion_requests;
create policy "account deletion admin update" on public.account_deletion_requests
  for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.account_deletion_requests from anon, authenticated;
grant select on public.account_deletion_requests to authenticated;
grant insert (user_id) on public.account_deletion_requests to authenticated;
grant update (status, updated_at) on public.account_deletion_requests to authenticated;
