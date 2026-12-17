-- KME Support: customers, tickets and comments. The rules that matter are enforced here,
-- so they hold even if someone calls the database without the app.

create table if not exists public.support_customers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  email text not null default '',
  company text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  number bigint generated always as identity,
  customer_id uuid not null references public.support_customers (id),
  subject text not null check (length(trim(subject)) > 0),
  description text not null check (length(trim(description)) > 0),
  kind text not null check (kind in ('Ticket', 'Complaint', 'Service request')),
  priority text not null check (priority in ('Low', 'Normal', 'High', 'Urgent')),
  status text not null default 'Open' check (status in ('Open', 'In progress', 'Waiting on customer', 'Resolved', 'Closed')),
  assignee uuid references public.profiles (id),
  created_by uuid references public.profiles (id),
  created_at timestamptz not null default now(),
  due_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolution text,
  reopened int not null default 0
);
create index if not exists support_tickets_status_idx on public.support_tickets (status);
create index if not exists support_tickets_customer_idx on public.support_tickets (customer_id);

create table if not exists public.support_comments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null references public.support_tickets (id) on delete cascade,
  author_id uuid references public.profiles (id),
  body text not null check (length(trim(body)) > 0),
  internal boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists support_comments_ticket_idx on public.support_comments (ticket_id);

-- Hours allowed by priority. Complaints never get longer than 24.
create or replace function public.support_sla(kind text, priority text) returns interval
language sql immutable as
$$ select make_interval(hours => case when kind = 'Complaint' then least(24, h) else h end)
   from (select case priority when 'Urgent' then 4 when 'High' then 8 when 'Normal' then 24 else 72 end as h) x $$;

create or replace function public.support_ticket_guard() returns trigger
language plpgsql as
$$
declare ok boolean;
begin
  if tg_op = 'INSERT' then
    new.status := 'Open';
    new.created_by := auth.uid();
    new.created_at := now();
    new.due_at := new.created_at + public.support_sla(new.kind, new.priority);
    new.resolved_at := null; new.resolution := null; new.reopened := 0;
    return new;
  end if;

  if old.status = 'Closed' then raise exception 'A closed ticket cannot be changed.'; end if;
  new.number := old.number; new.customer_id := old.customer_id; new.created_by := old.created_by; new.created_at := old.created_at;
  new.reopened := old.reopened;

  if new.status <> old.status then
    ok := (old.status, new.status) in (('Open','In progress'), ('In progress','Waiting on customer'), ('In progress','Resolved'),
                                       ('Waiting on customer','In progress'), ('Resolved','Closed'), ('Resolved','In progress'));
    if not ok then raise exception 'A % ticket cannot move to %.', lower(old.status), lower(new.status); end if;
    if old.status = 'Open' and new.status = 'In progress' and new.assignee is null then
      raise exception 'Assign the ticket to someone before starting work.';
    end if;
    if new.status = 'Resolved' then
      if nullif(trim(coalesce(new.resolution, '')), '') is null then raise exception 'Write what was done to resolve it.'; end if;
      new.resolved_at := now();
    end if;
    if old.status = 'Resolved' and new.status = 'In progress' then
      new.resolved_at := null; new.reopened := old.reopened + 1; new.due_at := now() + public.support_sla(new.kind, new.priority);
    end if;
  elsif new.priority <> old.priority or new.kind <> old.kind then
    -- The clock keeps running from when the ticket was raised.
    new.due_at := old.created_at + public.support_sla(new.kind, new.priority);
  else
    new.due_at := old.due_at;
  end if;
  if new.status not in ('Resolved', 'Closed') then new.resolved_at := null; end if;
  if new.status <> 'Resolved' and new.status <> 'Closed' and old.status <> 'Resolved' then new.resolution := old.resolution; end if;
  return new;
end
$$;
drop trigger if exists support_ticket_guard on public.support_tickets;
create trigger support_ticket_guard before insert or update on public.support_tickets
  for each row execute function public.support_ticket_guard();

create or replace function public.support_comment_guard() returns trigger
language plpgsql as
$$
begin
  new.author_id := auth.uid();
  new.created_at := now();
  if (select status from public.support_tickets where id = new.ticket_id) = 'Closed' then
    raise exception 'A closed ticket cannot take new comments.';
  end if;
  return new;
end
$$;
drop trigger if exists support_comment_guard on public.support_comments;
create trigger support_comment_guard before insert on public.support_comments
  for each row execute function public.support_comment_guard();

alter table public.support_customers enable row level security;
alter table public.support_tickets enable row level security;
alter table public.support_comments enable row level security;

-- Staff can read, add and edit. Nobody can delete, and comments cannot be edited.
do $$
declare t text;
begin
  foreach t in array array['support_customers', 'support_tickets'] loop
    execute format('drop policy if exists "staff read" on public.%I', t);
    execute format('create policy "staff read" on public.%I for select to authenticated using (public.is_staff())', t);
    execute format('drop policy if exists "staff add" on public.%I', t);
    execute format('create policy "staff add" on public.%I for insert to authenticated with check (public.is_staff())', t);
    execute format('drop policy if exists "staff edit" on public.%I', t);
    execute format('create policy "staff edit" on public.%I for update to authenticated using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;
drop policy if exists "staff read" on public.support_comments;
create policy "staff read" on public.support_comments for select to authenticated using (public.is_staff());
drop policy if exists "staff add" on public.support_comments;
create policy "staff add" on public.support_comments for insert to authenticated with check (public.is_staff());

grant select, insert, update on public.support_customers, public.support_tickets to authenticated;
grant select, insert on public.support_comments to authenticated;

-- Live updates: let other people's browsers hear about changes (only if the realtime publication exists).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.support_customers, public.support_tickets, public.support_comments;
  end if;
exception when duplicate_object then null;
end $$;
