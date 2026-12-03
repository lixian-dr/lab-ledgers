-- Laboratory Ledgers — database schema (Supabase / PostgreSQL)
-- Every school is a workspace. Staff join with the school's code and are approved by an admin.
-- Roles: admin (manage settings, labs, staff), staff (add/edit entries), viewer (read and print only).

create extension if not exists pgcrypto with schema extensions;

create table public.schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  settings jsonb not null default '{}'::jsonb,
  join_code text not null unique default upper(substr(encode(extensions.gen_random_bytes(6),'hex'),1,8)),
  created_at timestamptz not null default now()
);

create table public.members (
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text not null default '',
  role text not null default 'staff' check (role in ('admin','staff','viewer')),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (school_id, user_id)
);
create index members_user_idx on public.members(user_id);

create table public.labs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null,
  dept text not null default '',
  sup text not null default '',
  mgr text not null default '',
  sort int not null default 0,
  created_at timestamptz not null default now()
);
create index labs_school_idx on public.labs(school_id);

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  lab_id uuid not null references public.labs(id) on delete cascade,
  ledger text not null check (ledger in ('logbook','procurement','inspection','store','loan','broken')),
  data jsonb not null default '{}'::jsonb,
  seq bigint not null default (extract(epoch from clock_timestamp())*1000)::bigint,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  updated_at timestamptz not null default now()
);
create index entries_lab_ledger_idx on public.entries(lab_id, ledger);
create index entries_school_idx on public.entries(school_id);

create table public.entry_history (
  id bigint generated always as identity primary key,
  school_id uuid not null references public.schools(id) on delete cascade,
  entry_id uuid not null,
  lab_id uuid,
  ledger text,
  action text not null,
  data jsonb,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index entry_history_entry_idx on public.entry_history(entry_id);
create index entry_history_school_idx on public.entry_history(school_id, changed_at desc);

-- ---------- helper functions ----------
create or replace function public.my_role(sid uuid) returns text
language sql stable security definer set search_path = public as $$
  select role from public.members where school_id = sid and user_id = auth.uid() and active
$$;

create or replace function public.is_member(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.members where school_id = sid and user_id = auth.uid() and active)
$$;

create or replace function public.can_write(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(sid) in ('admin','staff'), false)
$$;

create or replace function public.is_admin(sid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.my_role(sid) = 'admin', false)
$$;

-- create a school: caller becomes its first admin; three default laboratories
create or replace function public.create_school(p_name text, p_full_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; em text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if coalesce(trim(p_name),'') = '' then raise exception 'School name is required'; end if;
  select email into em from auth.users where id = auth.uid();
  insert into schools(name, settings) values (trim(p_name), jsonb_build_object(
    'hdr1','PRESIDENT''S OFFICE','hdr2','REGIONAL ADMINISTRATION AND LOCAL GOVERNMENT','pecode','','currency','TZS'))
    returning id into sid;
  insert into members(school_id,user_id,full_name,email,role,active) values (sid,auth.uid(),coalesce(p_full_name,''),coalesce(em,''),'admin',true);
  insert into labs(school_id,name,dept,sort) values
    (sid,'Chemistry Laboratory','Chemistry',1),(sid,'Biology Laboratory','Biology',2),(sid,'Physics Laboratory','Physics',3);
  return sid;
end $$;

-- ask to join a school with its code; an admin must approve
create or replace function public.join_school(p_code text, p_full_name text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; em text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  select id into sid from schools where join_code = upper(trim(p_code));
  if sid is null then raise exception 'No school has that code'; end if;
  select email into em from auth.users where id = auth.uid();
  insert into members(school_id,user_id,full_name,email,role,active)
    values (sid,auth.uid(),coalesce(p_full_name,''),coalesce(em,''),'staff',false)
    on conflict (school_id,user_id) do nothing;
  return sid;
end $$;

create or replace function public.new_join_code(sid uuid) returns text
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not public.is_admin(sid) then raise exception 'Only an admin can do this'; end if;
  c := upper(substr(encode(extensions.gen_random_bytes(6),'hex'),1,8));
  update schools set join_code = c where id = sid;
  return c;
end $$;

create or replace function public.set_my_name(sid uuid, p_full_name text) returns void
language sql security definer set search_path = public as $$
  update members set full_name = coalesce(trim(p_full_name),'') where school_id = sid and user_id = auth.uid()
$$;
revoke all on function public.set_my_name(uuid,text) from public, anon;
grant execute on function public.set_my_name(uuid,text) to authenticated;

-- keep at least one active admin
create or replace function public.guard_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (tg_op = 'DELETE' and old.role = 'admin' and old.active)
     or (tg_op = 'UPDATE' and old.role = 'admin' and old.active and (new.role <> 'admin' or not new.active)) then
    if (select count(*) from members where school_id = old.school_id and role = 'admin' and active and user_id <> old.user_id) = 0 then
      raise exception 'A school must keep at least one active admin';
    end if;
  end if;
  return coalesce(new, old);
end $$;
create trigger members_guard before update or delete on public.members for each row execute function public.guard_last_admin();

-- entries: stamp the editor, keep history
create or replace function public.entries_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now(); new.updated_by := auth.uid();
  if tg_op = 'UPDATE' then new.created_by := old.created_by; new.created_at := old.created_at; new.school_id := old.school_id; end if;
  if not exists(select 1 from labs where id = new.lab_id and school_id = new.school_id) then
    raise exception 'Laboratory does not belong to this school';
  end if;
  return new;
end $$;
create trigger entries_stamp before insert or update on public.entries for each row execute function public.entries_stamp();

create or replace function public.entries_log() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into entry_history(school_id,entry_id,lab_id,ledger,action,data,changed_by) values (old.school_id,old.id,old.lab_id,old.ledger,'deleted',old.data,auth.uid());
    return old;
  end if;
  insert into entry_history(school_id,entry_id,lab_id,ledger,action,data,changed_by)
    values (new.school_id,new.id,new.lab_id,new.ledger,case when tg_op='INSERT' then 'added' else 'edited' end,new.data,auth.uid());
  return new;
end $$;
create trigger entries_log after insert or update or delete on public.entries for each row execute function public.entries_log();

-- ---------- row level security ----------
alter table public.schools enable row level security;
alter table public.members enable row level security;
alter table public.labs enable row level security;
alter table public.entries enable row level security;
alter table public.entry_history enable row level security;

create policy schools_read on public.schools for select to authenticated using (public.is_member(id));
create policy schools_update on public.schools for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));

create policy members_read on public.members for select to authenticated using (user_id = (select auth.uid()) or public.is_member(school_id));
create policy members_update on public.members for update to authenticated using (public.is_admin(school_id)) with check (public.is_admin(school_id));
create policy members_delete on public.members for delete to authenticated using (public.is_admin(school_id) or user_id = (select auth.uid()));

create policy labs_read on public.labs for select to authenticated using (public.is_member(school_id));
create policy labs_write on public.labs for all to authenticated using (public.is_admin(school_id)) with check (public.is_admin(school_id));

create policy entries_read on public.entries for select to authenticated using (public.is_member(school_id));
create policy entries_insert on public.entries for insert to authenticated with check (public.can_write(school_id));
create policy entries_update on public.entries for update to authenticated using (public.can_write(school_id)) with check (public.can_write(school_id));
create policy entries_delete on public.entries for delete to authenticated using (public.can_write(school_id));

create policy history_read on public.entry_history for select to authenticated using (public.is_member(school_id));

revoke all on function public.create_school(text,text) from public, anon;
revoke all on function public.join_school(text,text) from public, anon;
revoke all on function public.new_join_code(uuid) from public, anon;
grant execute on function public.create_school(text,text), public.join_school(text,text), public.new_join_code(uuid) to authenticated;

-- live updates for other staff
alter publication supabase_realtime add table public.entries, public.labs, public.members, public.schools;

-- ---------- one registration per school (added 2026-12-03) ----------
-- "Kinzudi Secondary School", "KINZUDI SS" and "Shule ya Sekondari Kinzudi" all count as the same school.
create or replace function public.school_key(n text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(
           regexp_replace(lower(coalesce(n,'')), '\m(secondary|sekondari|school|schools|shule|ya|the|high|s\.s\.?|ss|sec)\M', ' ', 'g'),
         '[^a-z0-9]', '', 'g')
$$;
alter table public.schools add column name_key text generated always as (public.school_key(name)) stored;
create index schools_name_key_idx on public.schools(name_key);
-- create_school (above) is replaced by a version that takes an advisory lock on the key and
-- raises 'SCHOOL_EXISTS' when the name is already registered; see supabase migration
-- "block_duplicate_school_names". A trigger (schools_name_guard) stops renaming a school to a taken name.
