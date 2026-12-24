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

  if v_state.started_at is null or v_state.started_at > now() - interval '30 seconds' then
    raise exception 'TRACK_NOT_FINISHED';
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
  inner join public.castle_music_presence p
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
