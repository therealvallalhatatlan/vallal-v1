create table if not exists public.voice_package_replies (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.voice_packages(id) on delete cascade,
  storage_path text not null unique,
  content_type text not null,
  duration_seconds integer not null check (duration_seconds between 1 and 90),
  file_size_bytes bigint not null check (file_size_bytes between 1 and 4194304),
  status text not null default 'new' check (status in ('new', 'listened', 'archived')),
  created_at timestamptz not null default now(),
  listened_at timestamptz
);

create unique index if not exists voice_package_replies_one_per_package_idx
  on public.voice_package_replies (package_id);

create index if not exists voice_package_replies_created_at_idx
  on public.voice_package_replies (created_at desc);

alter table public.voice_package_replies enable row level security;
revoke all on public.voice_package_replies from anon, authenticated;
grant all on public.voice_package_replies to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'voice-package-replies',
  'voice-package-replies',
  false,
  4194304,
  array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg']
)
on conflict (id) do update
set public = false,
    file_size_limit = 4194304,
    allowed_mime_types = array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'];
