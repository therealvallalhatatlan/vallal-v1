-- Secure, private storage for rabbit character face avatars.
-- Files are uploaded and served through the server-side /api/castle/avatar routes.
-- The delete token hash is only readable by the service role.

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'castle-avatars',
  'castle-avatars',
  false,
  1048576,
  ARRAY['image/jpeg', 'image/png', 'image/webp']::text[]
)
ON CONFLICT (id) DO UPDATE
SET
  name = EXCLUDED.name,
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE TABLE IF NOT EXISTS public.castle_avatar_assets (
  filename TEXT PRIMARY KEY
    CHECK (filename ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp)$'),
  delete_token_hash TEXT NOT NULL
    CHECK (delete_token_hash ~ '^[0-9a-f]{64}$'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.castle_avatar_assets ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.castle_avatar_assets FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.castle_avatar_assets TO service_role;

COMMENT ON TABLE public.castle_avatar_assets IS
  'Private server-side ownership records for anonymous castle guest avatar files. Never expose delete token hashes through the Data API.';
COMMENT ON COLUMN public.castle_avatar_assets.delete_token_hash IS
  'SHA-256 hash of a random one-time secret stored only in the uploading browser.';
