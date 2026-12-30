-- Palette Studio — schema inicial (Supabase Postgres)
-- Aplicar com: supabase db push  (ou colar no SQL Editor)
-- Documento: docs/planning/database-plan.md
--
-- PRÉ-REQUISITO: habilitar o Vault no projeto (Dashboard > Integrations > Vault).
-- No Supabase local, seguir a doc de Vault/pgsodium da versão instalada.
-- As assinaturas de vault.create_secret / update_secret / delete_secret e o nome
-- da view vault.decrypted_secrets devem ser conferidos antes de executar.

-- gen_random_uuid() é nativo no Postgres do Supabase; pgcrypto não é necessário.

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
create type public.project_role      as enum ('owner', 'member');
create type public.generation_type   as enum ('image', 'video');
create type public.generation_status as enum ('generating', 'ready', 'failed');
create type public.element_kind      as enum ('personagem', 'local', 'adereco');
create type public.element_status    as enum ('Sem status', 'andamento', 'aprovado');
create type public.credential_status as enum ('active', 'invalid', 'disabled');

-- ---------------------------------------------------------------------------
-- 2. Funções genéricas
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 3. Tabelas
-- ---------------------------------------------------------------------------

-- 3.1 profiles (espelho de auth.users)
create table public.users (
  id         uuid primary key references auth.users(id) on delete cascade,
  email      text unique,
  name       text not null default '',
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

-- 3.2 projects
create table public.projects (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 120),
  cover_path text,
  is_private boolean not null default true,
  published  boolean not null default false,
  slug       text unique,
  hidden     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_published_is_public check (not published or not is_private)
);

create trigger projects_set_updated_at
before update on public.projects
for each row execute function public.set_updated_at();

create index projects_published_slug_idx on public.projects(slug) where published;

-- 3.3 project_members
create table public.project_members (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id    uuid not null references public.users(id) on delete cascade,
  role       public.project_role not null default 'member',
  joined_at  timestamptz not null default now(),
  unique (project_id, user_id)
);

create index project_members_user_idx on public.project_members(user_id);

-- 3.4 generations
create table public.generations (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.users(id) on delete cascade,
  project_id      uuid not null references public.projects(id) on delete cascade,
  type            public.generation_type not null default 'image',
  prompt          text not null,
  negative_prompt text,
  model_key       text not null,
  air             text,
  aspect_ratio    text,
  quality         text,          -- rótulo livre do modelo ('1K', '1.5K', '768p'...)
  params          jsonb not null default '{}'::jsonb,  -- modo, duração, resolução, settings enviados à Runware
  status          public.generation_status not null default 'generating',
  task_uuid       text,
  image_path      text,
  video_path      text,
  image_url       text,
  video_url       text,
  media_synced    boolean not null default false,
  dimensions      text,
  seed            bigint,
  cost_usd        numeric(12, 6),
  cost_brl        numeric(12, 2),
  is_favorite     boolean not null default false,
  hidden          boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- o objeto no Storage tem de estar sob o prefixo do próprio autor (<user_id>/...)
  constraint generations_image_path_owner check (image_path is null or split_part(image_path, '/', 1) = user_id::text),
  constraint generations_video_path_owner check (video_path is null or split_part(video_path, '/', 1) = user_id::text)
);

create trigger generations_set_updated_at
before update on public.generations
for each row execute function public.set_updated_at();

create index generations_user_created_idx on public.generations(user_id, created_at desc);
create index generations_project_created_idx on public.generations(project_id, created_at desc);
create index generations_favorites_idx on public.generations(user_id, created_at desc) where is_favorite;
create index generations_task_uuid_idx on public.generations(task_uuid) where task_uuid is not null;
create index generations_pending_upload_idx on public.generations(created_at)
  where status = 'ready' and media_synced = false;

-- 3.5 elements
create table public.elements (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.users(id) on delete cascade,
  name        text not null,
  version     text not null default '01',
  handle      text not null,
  trigger_tag text not null,
  kind        public.element_kind not null default 'personagem',
  status      public.element_status not null default 'Sem status',
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (owner_id, handle)
);

create trigger elements_set_updated_at
before update on public.elements
for each row execute function public.set_updated_at();

-- 3.6 element_images
create table public.element_images (
  id          uuid primary key default gen_random_uuid(),
  element_id  uuid not null references public.elements(id) on delete cascade,
  storage_path text not null,
  thumb_path  text,
  is_cover    boolean not null default false,
  sort_order  integer not null default 0,
  created_at  timestamptz not null default now()
);

create unique index element_images_one_cover_idx
on public.element_images(element_id) where is_cover;

create index element_images_element_idx on public.element_images(element_id, sort_order);

-- 3.7 project_elements (pivô)
create table public.project_elements (
  id         uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  element_id uuid not null references public.elements(id) on delete cascade,
  added_by   uuid not null references public.users(id) on delete cascade,
  added_at   timestamptz not null default now(),
  unique (project_id, element_id)
);

create index project_elements_element_idx on public.project_elements(element_id);

-- 3.8 runware_credentials (BYOK via Supabase Vault)
-- Pré-requisito: Vault habilitado no projeto (Dashboard > Integrations > Vault).
-- Conferir as assinaturas exatas de vault.create_secret / update_secret / delete_secret
-- na versão do seu projeto antes de executar.
create table public.runware_credentials (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null unique references public.users(id) on delete cascade,
  secret_id         uuid unique references vault.secrets(id) on delete set null,
  key_hint          text,
  status            public.credential_status not null default 'active',
  last_validated_at timestamptz,
  balance_usd       numeric(14, 6),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create trigger runware_credentials_set_updated_at
before update on public.runware_credentials
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. Sincronização auth.users -> public.users
-- ---------------------------------------------------------------------------
create or replace function public.handle_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public, auth
as $$
begin
  insert into public.users (id, email, name, avatar_url)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data->>'name',
      new.raw_user_meta_data->>'full_name',
      split_part(new.email, '@', 1),
      ''
    ),
    new.raw_user_meta_data->>'avatar_url'
  )
  on conflict (id) do update set
    email      = excluded.email,
    name       = coalesce(nullif(excluded.name, ''), public.users.name),
    avatar_url = coalesce(excluded.avatar_url, public.users.avatar_url);

  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_auth_user();

create trigger on_auth_user_updated
after update of email, raw_user_meta_data on auth.users
for each row execute function public.handle_auth_user();

-- DELETE é tratado pelo FK public.users.id -> auth.users(id) ON DELETE CASCADE.

-- ---------------------------------------------------------------------------
-- 5. Triggers de domínio
-- ---------------------------------------------------------------------------
create or replace function public.add_project_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.project_members (project_id, user_id, role)
  values (new.id, new.owner_id, 'owner');
  return new;
end;
$$;

create trigger projects_add_owner
after insert on public.projects
for each row execute function public.add_project_owner();

create or replace function public.protect_project_owner()
returns trigger
language plpgsql
as $$
begin
  -- Remoção em cascata (o projeto já foi apagado) é permitida; remoção direta do dono não.
  if tg_op = 'DELETE' and old.role = 'owner'
     and exists (select 1 from public.projects where id = old.project_id) then
    raise exception 'Não é possível remover o dono do projeto';
  end if;
  if tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner' then
    raise exception 'Não é possível rebaixar o dono do projeto';
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger project_members_protect_owner
before update or delete on public.project_members
for each row execute function public.protect_project_owner();

create or replace function public.touch_project_on_generation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.projects set updated_at = now() where id = new.project_id;
  return new;
end;
$$;

create trigger generations_touch_project
after insert on public.generations
for each row execute function public.touch_project_on_generation();

-- ---------------------------------------------------------------------------
-- 6. Helpers de RLS (SECURITY DEFINER evita recursão entre policies)
-- ---------------------------------------------------------------------------
create or replace function public.is_project_owner(p_project_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.projects
    where id = p_project_id and owner_id = auth.uid()
  );
$$;

create or replace function public.is_project_member(p_project_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.projects
      where id = p_project_id and owner_id = auth.uid()
    )
    or exists (
      select 1 from public.project_members
      where project_id = p_project_id and user_id = auth.uid()
    );
$$;

create or replace function public.is_project_public(p_project_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.projects
    where id = p_project_id
      and published and not is_private and not hidden
  );
$$;

create or replace function public.owns_element(p_element_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.elements
    where id = p_element_id and owner_id = auth.uid()
  );
$$;

create or replace function public.can_see_element(p_element_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select
    exists (
      select 1 from public.elements
      where id = p_element_id and owner_id = auth.uid()
    )
    or exists (
      select 1
      from public.project_elements pe
      join public.project_members mine
        on mine.project_id = pe.project_id and mine.user_id = auth.uid()
      where pe.element_id = p_element_id
    )
    or exists (
      select 1
      from public.project_elements pe
      join public.projects p on p.id = pe.project_id
      where pe.element_id = p_element_id
        and p.published and not p.is_private and not p.hidden
    );
$$;

create or replace function public.shares_project_with(p_user_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.project_members mine
    join public.project_members other on other.project_id = mine.project_id
    where mine.user_id = auth.uid() and other.user_id = p_user_id
  );
$$;

-- ---------------------------------------------------------------------------
-- 6.1 Vault — RPCs de credencial
-- Execução restrita a service_role: o browser NUNCA chama estas funções.
-- O userId é passado pelo servidor após supabase.auth.getUser().
-- ---------------------------------------------------------------------------

-- Grava/atualiza o segredo no Vault e devolve o secret_id.
create or replace function public.save_runware_key(
  p_user_id  uuid,
  p_key      text,
  p_key_hint text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_secret_id uuid;
begin
  if p_user_id is null or nullif(p_key, '') is null then
    raise exception 'user_id e chave são obrigatórios';
  end if;

  select secret_id into v_secret_id
  from public.runware_credentials
  where user_id = p_user_id;

  if v_secret_id is null then
    v_secret_id := vault.create_secret(p_key, 'runware:' || p_user_id::text);
  else
    perform vault.update_secret(v_secret_id, p_key);
  end if;

  -- upsert: cobre também a linha órfã (secret_id nulo após delete externo no Vault)
  insert into public.runware_credentials (user_id, secret_id, key_hint, status, last_validated_at)
  values (p_user_id, v_secret_id, p_key_hint, 'active', now())
  on conflict (user_id) do update set
    secret_id         = excluded.secret_id,
    key_hint          = excluded.key_hint,
    status            = 'active',
    last_validated_at = now(),
    updated_at        = now();

  return v_secret_id;
end;
$$;

-- Lê o segredo descriptografado. Só o servidor (service_role) pode executar.
create or replace function public.read_runware_key(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_secret_id uuid;
  v_secret    text;
begin
  if p_user_id is null then
    raise exception 'user_id é obrigatório';
  end if;

  select secret_id into v_secret_id
  from public.runware_credentials
  where user_id = p_user_id and status = 'active';

  if v_secret_id is null then
    return null;
  end if;

  select decrypted_secret into v_secret
  from vault.decrypted_secrets
  where id = v_secret_id;

  return v_secret;
end;
$$;

-- Remove o segredo do Vault quando a credencial é apagada (inclusive por cascade).
create or replace function public.delete_vault_secret_on_credential_delete()
returns trigger
language plpgsql
security definer
set search_path = public, vault
as $$
begin
  if old.secret_id is not null then
    perform vault.delete_secret(old.secret_id);
  end if;
  return old;
end;
$$;

create trigger runware_credentials_cleanup_vault
after delete on public.runware_credentials
for each row execute function public.delete_vault_secret_on_credential_delete();

revoke all on function public.save_runware_key(uuid, text, text) from public, anon, authenticated;
revoke all on function public.read_runware_key(uuid) from public, anon, authenticated;
revoke all on function public.delete_vault_secret_on_credential_delete() from public, anon, authenticated;
grant execute on function public.save_runware_key(uuid, text, text) to service_role;
grant execute on function public.read_runware_key(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 7. View de resumo (itemsCount da UI)
-- ---------------------------------------------------------------------------
create view public.project_summaries
with (security_invoker = true)
as
select
  p.*,
  coalesce(
    p.cover_path,
    (
      select g.image_path
      from public.generations g
      where g.project_id = p.id and g.image_path is not null and not g.hidden
      order by g.created_at asc
      limit 1
    )
  ) as effective_cover_path,
  (select count(*) from public.generations g where g.project_id = p.id and not g.hidden) as generation_count,
  (select count(*) from public.project_elements pe where pe.project_id = p.id) as element_count
from public.projects p;

-- ---------------------------------------------------------------------------
-- 8. RLS
-- ---------------------------------------------------------------------------
alter table public.users                enable row level security;
alter table public.projects             enable row level security;
alter table public.project_members      enable row level security;
alter table public.generations          enable row level security;
alter table public.elements             enable row level security;
alter table public.element_images       enable row level security;
alter table public.project_elements     enable row level security;
alter table public.runware_credentials  enable row level security;

-- 8.1 users
create policy "users_select_self" on public.users
for select to authenticated using (id = auth.uid());

create policy "users_select_shared_project" on public.users
for select to authenticated using (public.shares_project_with(id));

create policy "users_select_public_authors" on public.users
for select to anon using (
  exists (
    select 1 from public.projects p
    where p.owner_id = users.id and p.published and not p.is_private and not p.hidden
  )
);

create policy "users_update_self" on public.users
for update to authenticated
using (id = auth.uid()) with check (id = auth.uid());

-- 8.2 projects
create policy "projects_select" on public.projects
for select using (
  owner_id = auth.uid()
  or public.is_project_member(id)
  or public.is_project_public(id)
);

create policy "projects_insert_owner" on public.projects
for insert to authenticated with check (owner_id = auth.uid());

create policy "projects_update_owner" on public.projects
for update to authenticated
using (public.is_project_owner(id)) with check (owner_id = auth.uid());

create policy "projects_delete_owner" on public.projects
for delete to authenticated using (public.is_project_owner(id));

-- 8.3 project_members
create policy "members_select" on public.project_members
for select using (public.is_project_member(project_id));

create policy "members_insert_owner" on public.project_members
for insert to authenticated
with check (public.is_project_owner(project_id));

create policy "members_update_owner" on public.project_members
for update to authenticated
using (public.is_project_owner(project_id)) with check (public.is_project_owner(project_id));

create policy "members_delete_owner" on public.project_members
for delete to authenticated using (public.is_project_owner(project_id));

-- 8.4 generations
create policy "generations_select" on public.generations
for select using (
  user_id = auth.uid()
  or (
    not hidden
    and public.is_project_public(project_id)
  )
);

create policy "generations_insert" on public.generations
for insert to authenticated
with check (user_id = auth.uid() and public.is_project_member(project_id));

create policy "generations_update_author" on public.generations
for update to authenticated
using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "generations_delete_author" on public.generations
for delete to authenticated using (user_id = auth.uid());

-- 8.5 elements
create policy "elements_select" on public.elements
for select using (public.can_see_element(id));

create policy "elements_insert_owner" on public.elements
for insert to authenticated with check (owner_id = auth.uid());

create policy "elements_update_owner" on public.elements
for update to authenticated
using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "elements_delete_owner" on public.elements
for delete to authenticated using (owner_id = auth.uid());

-- 8.6 element_images
create policy "element_images_select" on public.element_images
for select using (public.can_see_element(element_id));

create policy "element_images_insert_owner" on public.element_images
for insert to authenticated with check (public.owns_element(element_id));

create policy "element_images_update_owner" on public.element_images
for update to authenticated
using (public.owns_element(element_id)) with check (public.owns_element(element_id));

create policy "element_images_delete_owner" on public.element_images
for delete to authenticated using (public.owns_element(element_id));

-- 8.7 project_elements
create policy "project_elements_select" on public.project_elements
for select using (
  public.is_project_member(project_id)
  or public.owns_element(element_id)
  or public.is_project_public(project_id)
);

create policy "project_elements_insert" on public.project_elements
for insert to authenticated
with check (public.is_project_member(project_id) and public.owns_element(element_id));

create policy "project_elements_delete" on public.project_elements
for delete to authenticated using (
  public.is_project_member(project_id)
  and (
    public.owns_element(element_id)
    or added_by = auth.uid()
  )
);

-- 8.8 runware_credentials — escrita somente via RPC (service_role)
create policy "credentials_select_owner" on public.runware_credentials
for select to authenticated using (user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- 9. Grants explícitos
-- O Supabase concede ALL por padrão em tabelas novas de public. Revogamos tudo
-- (inclui TRUNCATE, que ignora RLS) e concedemos só o necessário, por coluna
-- onde há dado sensível. RLS continua sendo a barreira por linha.
-- ---------------------------------------------------------------------------
revoke all on public.users               from anon, authenticated;
revoke all on public.projects            from anon, authenticated;
revoke all on public.project_members     from anon, authenticated;
revoke all on public.generations         from anon, authenticated;
revoke all on public.elements            from anon, authenticated;
revoke all on public.element_images      from anon, authenticated;
revoke all on public.project_elements    from anon, authenticated;
revoke all on public.runware_credentials from anon, authenticated;
revoke all on public.project_summaries   from anon, authenticated;

-- anon (Vitrine): só colunas públicas. Sem e-mail, custo, seed, task_uuid, user_id, URLs da Runware.
grant select (id, name, avatar_url) on public.users to anon;
grant select on public.projects to anon;
grant select (id, project_id, type, prompt, model_key, air, aspect_ratio, quality,
              status, image_path, video_path, dimensions, hidden, created_at, updated_at)
  on public.generations to anon;
-- necessário para a contagem em project_summaries (a view roda com os privilégios do invoker)
grant select (id, project_id, element_id) on public.project_elements to anon;
grant select on public.project_summaries to anon;

-- authenticated
grant select on public.users to authenticated;
grant update (name, avatar_url) on public.users to authenticated;   -- e-mail só muda via Supabase Auth
grant select, insert, update, delete on public.projects         to authenticated;
grant select, insert, update, delete on public.project_members  to authenticated;
grant select, insert, update, delete on public.generations      to authenticated;
grant select, insert, update, delete on public.elements         to authenticated;
grant select, insert, update, delete on public.element_images   to authenticated;
grant select, insert, delete         on public.project_elements to authenticated;
grant select on public.project_summaries to authenticated;
-- Credenciais: leitura do próprio registro; escrita só via save_runware_key / read_runware_key (service_role)
grant select (id, user_id, key_hint, status, last_validated_at, balance_usd, created_at, updated_at)
  on public.runware_credentials to authenticated;

-- ---------------------------------------------------------------------------
-- 10. Storage: buckets e policies
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('generations', 'generations', false, 52428800,
   array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'video/mp4', 'video/webm']),
  ('elements', 'elements', false, 10485760,
   array['image/png', 'image/jpeg', 'image/webp']),
  ('avatars', 'avatars', true, 5242880,
   array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- generations (privado, dono por prefixo de path)
create policy "gen_select_own" on storage.objects for select to authenticated
using (bucket_id = 'generations' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "gen_insert_own" on storage.objects for insert to authenticated
with check (bucket_id = 'generations' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "gen_update_own" on storage.objects for update to authenticated
using (bucket_id = 'generations' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'generations' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "gen_delete_own" on storage.objects for delete to authenticated
using (bucket_id = 'generations' and (storage.foldername(name))[1] = auth.uid()::text);

-- Vitrine: leitura anônima apenas de mídia de projetos publicados
create policy "gen_public_vitrine_read" on storage.objects for select to anon, authenticated
using (
  bucket_id = 'generations'
  and exists (
    select 1
    from public.generations g
    join public.projects p on p.id = g.project_id
    where (g.image_path = storage.objects.name or g.video_path = storage.objects.name)
      and not g.hidden
      and p.published and not p.is_private and not p.hidden
  )
);

-- elements (privado, dono por prefixo de path)
create policy "elem_select_own" on storage.objects for select to authenticated
using (bucket_id = 'elements' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "elem_insert_own" on storage.objects for insert to authenticated
with check (bucket_id = 'elements' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "elem_update_own" on storage.objects for update to authenticated
using (bucket_id = 'elements' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'elements' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "elem_delete_own" on storage.objects for delete to authenticated
using (bucket_id = 'elements' and (storage.foldername(name))[1] = auth.uid()::text);

-- avatars (público para leitura, escrita só no próprio diretório)
create policy "avatar_public_read" on storage.objects for select
using (bucket_id = 'avatars');

create policy "avatar_insert_own" on storage.objects for insert to authenticated
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "avatar_update_own" on storage.objects for update to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "avatar_delete_own" on storage.objects for delete to authenticated
using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);

-- ---------------------------------------------------------------------------
-- 11. Realtime (opcional — descomentar se quiser atualizações ao vivo)
-- ---------------------------------------------------------------------------
-- alter publication supabase_realtime add table public.projects;
-- alter publication supabase_realtime add table public.generations;
-- alter publication supabase_realtime add table public.project_elements;

-- Fim.
