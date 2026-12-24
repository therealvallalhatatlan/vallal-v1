create or replace function public.castle_music_admin_skip_track(
  p_track_id uuid
)
returns jsonb
language plpgsql
security invoker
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

  if not found
     or v_state.current_track_id is distinct from p_track_id
     or not v_state.is_playing then
    return jsonb_build_object(
      'changed', false,
      'track_id', case when found then v_state.current_track_id else null end
    );
  end if;

  update public.castle_music_tracks
  set status = 'skipped',
      played_at = now()
  where id = p_track_id
    and status = 'playing';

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
    where id = v_next
      and status = 'queued';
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
    'track_id', v_next
  );
end;
$$;

-- The browser cannot call this privileged queue mutation. The server calls it
-- with the service-role client only after checking ADMIN_EMAILS.
revoke all on function public.castle_music_admin_skip_track(uuid) from public, anon, authenticated;
grant execute on function public.castle_music_admin_skip_track(uuid) to service_role;
