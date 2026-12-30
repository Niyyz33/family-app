-- Family app tables. Every table is locked: RLS on, no policies, and no rights for the public or partner logins.
-- Only the "family" edge function (service role, checks the family code) can read or write them.
create table if not exists fam_people (id text primary key, name text not null, color text not null, sort int not null default 0, ask_dinner boolean not null default true,
  off_types text[] not null default '{}', quiet_from text default '22:00', quiet_to text default '07:00');
create table if not exists fam_meals (id uuid primary key default gen_random_uuid(), name text not null, ingredients text[] not null default '{}', quick boolean not null default false);
create table if not exists fam_answers (day date, person text references fam_people on delete cascade, answer text not null check (answer in ('yes','late','no')), at timestamptz not null default now(), primary key (day, person));
create table if not exists fam_plans (day date primary key, meal_id uuid references fam_meals on delete set null, meal_name text, cook text references fam_people on delete set null);
create table if not exists fam_votes (day date, meal_id uuid references fam_meals on delete cascade, person text references fam_people on delete cascade, primary key (day, meal_id, person));
create table if not exists fam_groceries (id uuid primary key, name text not null, aisle text not null, added_by text, added_at timestamptz not null default now(), bought_by text, bought_at timestamptz);
create index if not exists fam_groceries_bought on fam_groceries (bought_at);
create table if not exists fam_shops (id int primary key default 1 check (id = 1), person text, at timestamptz);
create table if not exists fam_cars (id text primary key, name text not null, sort int not null default 0);
create table if not exists fam_bookings (id uuid primary key default gen_random_uuid(), car text not null references fam_cars, person text not null references fam_people on delete cascade,
  starts timestamptz not null, ends timestamptz not null check (ends > starts), note text, status text not null default 'booked' check (status in ('booked','asked','declined','cancelled')),
  asks uuid, created_at timestamptz not null default now());
create table if not exists fam_objections (booking uuid references fam_bookings on delete cascade, person text references fam_people on delete cascade, note text, reply text check (reply in ('keep')), at timestamptz not null default now(), primary key (booking, person));
create index if not exists fam_bookings_ends on fam_bookings (ends);
create table if not exists fam_events (id uuid primary key default gen_random_uuid(), title text not null, kind text not null default 'event' check (kind in ('event','away','birthday','visitor')),
  people text[] not null default '{}', start_day date not null, end_day date not null, start_time text, end_time text, repeat text not null default 'none' check (repeat in ('none','weekly','yearly')), note text, added_by text, check (end_day >= start_day));
create table if not exists fam_house (id text primary key, kind text not null check (kind in ('bin','cleaner')), label text not null, next_day date, every_weeks int not null default 1 check (every_weeks between 1 and 8), sort int not null default 0);
create table if not exists fam_info (id uuid primary key default gen_random_uuid(), label text not null, value text not null);
create table if not exists fam_push_subs (endpoint text primary key, person text not null references fam_people on delete cascade, p256dh text not null, auth text not null, created_at timestamptz not null default now());
create table if not exists fam_sent (key text, person text, at timestamptz not null default now(), primary key (key, person));
create table if not exists fam_outbox (id bigint generated always as identity primary key, person text not null, payload jsonb not null, send_after timestamptz not null, expires_at timestamptz not null);
create table if not exists fam_bad_codes (ip text not null, at timestamptz not null default now());

-- 29 Dec 2026: heads-ups, photos on shopping items, phone calendar links, council bin days, who usually drives which car
create table if not exists fam_notes (id uuid primary key, person text not null references fam_people on delete cascade, text text not null, until timestamptz not null, at timestamptz not null default now());
create table if not exists fam_photos (item uuid primary key references fam_groceries on delete cascade, data text not null check (length(data) < 600000), by text, at timestamptz not null default now());
create table if not exists fam_cal (person text primary key references fam_people on delete cascade, token text not null unique);
create table if not exists fam_settings (key text primary key, value jsonb not null);
alter table fam_cars add column if not exists usual text[] not null default '{}';
alter table fam_house add column if not exists auto boolean not null default false;

-- 30 Dec 2026: a week of dinners is locked in on Saturday and its groceries go on the shopping list
-- have = 'meal id|ingredient' already in the cupboard; for_meals = 'week:meal id' on each shopping item the plan put there
create table if not exists fam_weeks (week date primary key check (extract(isodow from week) = 1), meals uuid[] not null default '{}', have text[] not null default '{}', locked_by text references fam_people on delete set null, locked_at timestamptz);
alter table fam_groceries add column if not exists amount text;
alter table fam_groceries add column if not exists for_meals text[] not null default '{}';
alter table fam_meals add column if not exists method text;

-- Two people booking the same car at the same second: the lock makes the second one wait and then see the clash.
create or replace function fam_book(p_id uuid, p_car text, p_person text, p_starts timestamptz, p_ends timestamptz, p_note text) returns boolean
language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('fam_book'));
  if exists (select 1 from fam_bookings where car = p_car and status = 'booked' and id <> p_id and starts < p_ends and ends > p_starts) then return false; end if;
  insert into fam_bookings (id, car, person, starts, ends, note, status) values (p_id, p_car, p_person, p_starts, p_ends, p_note, 'booked')
    on conflict (id) do update set status = 'booked';
  return true;
end $$;
drop function if exists fam_give_car(uuid,text);
revoke all on function fam_book(uuid,text,text,timestamptz,timestamptz,text) from public, anon, authenticated;
grant execute on function fam_book(uuid,text,text,timestamptz,timestamptz,text) to service_role;
do $$ declare t text; begin
  foreach t in array array['fam_people','fam_meals','fam_answers','fam_plans','fam_votes','fam_groceries','fam_shops','fam_cars','fam_bookings','fam_objections','fam_events','fam_house','fam_info','fam_push_subs','fam_sent','fam_outbox','fam_bad_codes','fam_notes','fam_photos','fam_cal','fam_settings','fam_weeks'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on table %I from anon, authenticated', t);
    execute format('grant all on table %I to service_role', t);
  end loop; end $$;
