-- ---------------------------------------------------------------------------
-- 0013 — Uploads persistentes (imagens, vídeos e MP3 do modal Uploads)
--
-- Cada upload é uma linha em public.uploads e um objeto no bucket privado
-- `uploads`, sob o prefixo do dono (<user_id>/<upload_id>.<ext>). O dono lê,
-- cria e apaga apenas os próprios uploads. O bucket é privado e aceita os
-- mesmos tipos que o cliente já valida: imagens PNG/JPEG/WebP, vídeo MP4/WebM
-- e áudio MP3.
-- ---------------------------------------------------------------------------

create type public.upload_kind as enum ('image', 'video', 'audio');

create table public.uploads (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null references public.users(id) on delete cascade,
  kind             public.upload_kind not null,
  label            text not null check (char_length(label) between 1 and 200),
  storage_path     text not null unique,
  mime_type        text not null,
  size_bytes       bigint not null check (size_bytes > 0),
  duration_seconds double precision check (duration_seconds is null or duration_seconds >= 0),
  created_at       timestamptz not null default now(),
  -- o objeto no Storage tem de estar sob o prefixo do próprio dono
  constraint uploads_storage_path_owner
    check (split_part(storage_path, '/', 1) = owner_id::text),
  constraint uploads_mime_matches_kind check (
    (kind = 'image' and mime_type in ('image/png', 'image/jpeg', 'image/webp'))
    or (kind = 'video' and mime_type in ('video/mp4', 'video/webm'))
    or (kind = 'audio' and mime_type = 'audio/mpeg')
  )
);

create index uploads_owner_created_idx on public.uploads(owner_id, created_at desc);

alter table public.uploads enable row level security;

create policy "uploads_select_owner" on public.uploads
for select to authenticated using (owner_id = auth.uid());

create policy "uploads_insert_owner" on public.uploads
for insert to authenticated with check (owner_id = auth.uid());

create policy "uploads_update_owner" on public.uploads
for update to authenticated
using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "uploads_delete_owner" on public.uploads
for delete to authenticated using (owner_id = auth.uid());

revoke all on public.uploads from anon, authenticated;
grant select, insert, update, delete on public.uploads to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'uploads',
  'uploads',
  false,
  52428800,
  array['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/webm', 'audio/mpeg']
)
on conflict (id) do nothing;

-- uploads (privado, dono por prefixo de path)
create policy "upl_select_own" on storage.objects for select to authenticated
using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "upl_insert_own" on storage.objects for insert to authenticated
with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "upl_update_own" on storage.objects for update to authenticated
using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "upl_delete_own" on storage.objects for delete to authenticated
using (bucket_id = 'uploads' and (storage.foldername(name))[1] = auth.uid()::text);
