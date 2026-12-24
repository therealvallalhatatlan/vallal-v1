-- Shared Ballroom radio: queue, votes, skip quorum, and short-lived presence.
create table if not exists public.castle_music_tracks (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('youtube', 'soundcloud', 'mp3', 'spotify')),
  url text not null,
  normalized_url text not null,
  title text not null check (char_length(title) between 1 and 120),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  submitted_name text not null check (char_length(submitted_name) between 2 and 22),
  status text not null default 'queued'
    check (status in ('queued', 'playing', 'played', 'skipped', 'reference')),
  created_at timestamptz not null default now(),
  played_at timestamptz
);

create unique index if not exists castle_music_active_url_unique
  on public.castle_music_tracks (normalized_url)
  where status in ('queued', 'playing', 'reference');

create index if not exists castle_music_queue_idx
  on public.castle_music_tracks (status, created_at);

create index if not exists castle_music_submitter_idx
  on public.castle_music_tracks (submitted_by, status, created_at desc);

create table if not exists public.castle_music_votes (
  track_id uuid not null references public.castle_music_tracks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  value smallint not null check (value in (-1, 1)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (track_id, user_id)
);

create index if not exists castle_music_votes_track_idx
  on public.castle_music_votes (track_id);

create table if not exists public.castle_music_skip_votes (
  track_id uuid not null references public.castle_music_tracks(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (track_id, user_id)
);

create table if not exists public.castle_music_presence (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null,
  room text not null check (room in ('ballroom')),
  display_name text not null check (char_length(display_name) between 2 and 22),
  last_seen timestamptz not null default now(),
  primary key (user_id, session_id)
);

create index if not exists castle_music_presence_room_seen_idx
  on public.castle_music_presence (room, last_seen desc);

create table if not exists public.castle_music_state (
  room_key text primary key check (room_key = 'ballroom'),
  current_track_id uuid references public.castle_music_tracks(id) on delete set null,
  started_at timestamptz,
  is_playing boolean not null default false,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);

insert into public.castle_music_state (room_key)
values ('ballroom')
on conflict (room_key) do nothing;

alter table public.castle_music_tracks enable row level security;
alter table public.castle_music_votes enable row level security;
alter table public.castle_music_skip_votes enable row level security;
alter table public.castle_music_presence enable row level security;
alter table public.castle_music_state enable row level security;

drop policy if exists "Authenticated users can read castle music tracks" on public.castle_music_tracks;
create policy "Authenticated users can read castle music tracks"
  on public.castle_music_tracks for select to authenticated using (true);

drop policy if exists "Authenticated users can read castle music votes" on public.castle_music_votes;
create policy "Authenticated users can read castle music votes"
  on public.castle_music_votes for select to authenticated using (true);

drop policy if exists "Authenticated users can read castle music skip votes" on public.castle_music_skip_votes;
create policy "Authenticated users can read castle music skip votes"
  on public.castle_music_skip_votes for select to authenticated using (true);

drop policy if exists "Authenticated users can read active castle music presence" on public.castle_music_presence;
create policy "Authenticated users can read active castle music presence"
  on public.castle_music_presence for select to authenticated
  using (last_seen > now() - interval '90 seconds');

drop policy if exists "Authenticated users can read castle music state" on public.castle_music_state;
create policy "Authenticated users can read castle music state"
  on public.castle_music_state for select to authenticated using (true);

grant select on public.castle_music_tracks to authenticated;
grant select on public.castle_music_votes to authenticated;
grant select on public.castle_music_skip_votes to authenticated;
grant select on public.castle_music_presence to authenticated;
grant select on public.castle_music_state to authenticated;

create or replace function public.castle_music_start_next()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state public.castle_music_state%rowtype;
  v_next uuid;
begin
  select * into v_state
  from public.castle_music_state
  where room_key = 'ballroom'
  for update;

  if not found then
    insert into public.castle_music_state (room_key) values ('ballroom')
    on conflict (room_key) do nothing;
    select * into v_state
    from public.castle_music_state
    where room_key = 'ballroom'
    for update;
  end if;

  if v_state.current_track_id is not null and v_state.is_playing then
    return jsonb_build_object(
      'changed', false,
      'track_id', v_state.current_track_id,
      'started_at', v_state.started_at
    );
  end if;

  select t.id into v_next
  from public.castle_music_tracks t
  left join public.castle_music_votes v on v.track_id = t.id
  where t.status = 'queued'
  group by t.id, t.created_at
  order by coalesce(sum(v.value), 0) desc, t.created_at asc
  limit 1;

  if v_next is not null then
    update public.castle_music_tracks
    set status = 'playing'
    where id = v_next and status = 'queued';
  end if;

  update public.castle_music_state
  set current_track_id = v_next,
      started_at = case when v_next is null then null else now() end,
      is_playing = (v_next is not null),
      updated_at = now(),
      version = version + 1
  where room_key = 'ballroom';

  return jsonb_build_object(
    'changed', true,
    'track_id', v_next,
    'started_at', case when v_next is null then null else now() end
  );
end;
$$;

create or replace function public.castle_music_advance_track(
  p_track_id uuid,
  p_user_id uuid,
  p_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state public.castle_music_state%rowtype;
  v_next uuid;
begin
  if not exists (
    select 1 from public.castle_music_presence p
    where p.user_id = p_user_id
      and p.session_id = p_session_id
      and p.room = 'ballroom'
      and p.last_seen > now() - interval '60 seconds'
  ) then
    raise exception 'NOT_IN_BALLROOM';
  end if;

  select * into v_state
  from public.castle_music_state
  where room_key = 'ballroom'
  for update;

  if v_state.current_track_id is distinct from p_track_id or not v_state.is_playing then
    return jsonb_build_object('changed', false, 'track_id', v_state.current_track_id);
  end if;

  update public.castle_music_tracks
  set status = 'played', played_at = now()
  where id = p_track_id and status = 'playing';

  select t.id into v_next
  from public.castle_music_tracks t
  left join public.castle_music_votes v on v.track_id = t.id
  where t.status = 'queued'
  group by t.id, t.created_at
  order by coalesce(sum(v.value), 0) desc, t.created_at asc
  limit 1;

  if v_next is not null then
    update public.castle_music_tracks
    set status = 'playing'
    where id = v_next and status = 'queued';
  end if;

  update public.castle_music_state
  set current_track_id = v_next,
      started_at = case when v_next is null then null else now() end,
      is_playing = (v_next is not null),
      updated_at = now(),
      version = version + 1
  where room_key = 'ballroom';

  return jsonb_build_object('changed', true, 'track_id', v_next);
end;
$$;

create or replace function public.castle_music_cast_skip_vote(
  p_track_id uuid,
  p_user_id uuid,
  p_session_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_state public.castle_music_state%rowtype;
  v_active_count integer := 0;
  v_vote_count integer := 0;
  v_required integer := 1;
  v_next uuid;
  v_skipped boolean := false;
begin
  if not exists (
    select 1 from public.castle_music_presence p
    where p.user_id = p_user_id
      and p.session_id = p_session_id
      and p.room = 'ballroom'
      and p.last_seen > now() - interval '60 seconds'
  ) then
    raise exception 'NOT_IN_BALLROOM';
  end if;

  select * into v_state
  from public.castle_music_state
  where room_key = 'ballroom'
  for update;

  if v_state.current_track_id is distinct from p_track_id or not v_state.is_playing then
    raise exception 'TRACK_NOT_PLAYING';
  end if;

  insert into public.castle_music_skip_votes (track_id, user_id)
  values (p_track_id, p_user_id)
  on conflict (track_id, user_id) do nothing;

  select count(distinct p.user_id)::integer into v_active_count
  from public.castle_music_presence p
  where p.room = 'ballroom'
    and p.last_seen > now() - interval '60 seconds';

  select count(distinct sv.user_id)::integer into v_vote_count
  from public.castle_music_skip_votes sv
  join public.castle_music_presence p
    on p.user_id = sv.user_id
   and p.room = 'ballroom'
   and p.last_seen > now() - interval '60 seconds'
  where sv.track_id = p_track_id;

  v_required := greatest(1, floor(greatest(v_active_count, 1) / 2.0)::integer + 1);

  if v_vote_count >= v_required then
    update public.castle_music_tracks
    set status = 'skipped', played_at = now()
    where id = p_track_id and status = 'playing';

    select t.id into v_next
    from public.castle_music_tracks t
    left join public.castle_music_votes v on v.track_id = t.id
    where t.status = 'queued'
    group by t.id, t.created_at
    order by coalesce(sum(v.value), 0) desc, t.created_at asc
    limit 1;

    if v_next is not null then
      update public.castle_music_tracks
      set status = 'playing'
      where id = v_next and status = 'queued';
    end if;

    update public.castle_music_state
    set current_track_id = v_next,
        started_at = case when v_next is null then null else now() end,
        is_playing = (v_next is not null),
        updated_at = now(),
        version = version + 1
    where room_key = 'ballroom';

    v_skipped := true;
  end if;

  return jsonb_build_object(
    'skipped', v_skipped,
    'active_listeners', v_active_count,
    'skip_votes', v_vote_count,
    'required_votes', v_required,
    'next_track_id', case when v_skipped then v_next else v_state.current_track_id end
  );
end;
$$;

revoke all on function public.castle_music_start_next() from public, anon, authenticated;
revoke all on function public.castle_music_advance_track(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.castle_music_cast_skip_vote(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.castle_music_start_next() to service_role;
grant execute on function public.castle_music_advance_track(uuid, uuid, uuid) to service_role;
grant execute on function public.castle_music_cast_skip_vote(uuid, uuid, uuid) to service_role;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'castle_music_tracks') then
      alter publication supabase_realtime add table public.castle_music_tracks;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'castle_music_votes') then
      alter publication supabase_realtime add table public.castle_music_votes;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'castle_music_skip_votes') then
      alter publication supabase_realtime add table public.castle_music_skip_votes;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'castle_music_presence') then
      alter publication supabase_realtime add table public.castle_music_presence;
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'castle_music_state') then
      alter publication supabase_realtime add table public.castle_music_state;
    end if;
  end if;
end;
$$;
