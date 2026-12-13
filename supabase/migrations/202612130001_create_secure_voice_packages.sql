create sequence if not exists public.voice_packages_serial_seq start 1;

create table if not exists public.voice_packages (
  id uuid primary key default gen_random_uuid(),
  serial_number integer not null unique default nextval('public.voice_packages_serial_seq'),
  title text not null default 'Karácsonyi üzenet',
  token_hash text not null unique,
  blob_url text not null,
  content_type text not null default 'audio/mpeg',
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists voice_packages_created_at_idx on public.voice_packages (created_at desc);

alter table public.voice_packages enable row level security;
revoke all on public.voice_packages from anon, authenticated;
grant all on public.voice_packages to service_role;
