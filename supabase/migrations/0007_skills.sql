-- ---------------------------------------------------------------------------
-- 0007 — Skills (receitas reutilizáveis de geração)
--
-- Skills são receitas privadas do dono, no mesmo molde de elements /
-- element_images: tabela + materiais em bucket privado. Reaproveita o trigger
-- set_updated_at e o padrão de RLS/GRANT da 0001.
-- Documento: docs/planning/skills-plan.md seção 3.
-- ---------------------------------------------------------------------------

-- 1. Enum ------------------------------------------------------------------
create type public.skill_output_type as enum ('image', 'video');

-- 2. Tabelas ---------------------------------------------------------------
create table public.skills (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.users(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  summary       text not null check (char_length(summary) between 1 and 120),
  when_to_use   text check (char_length(when_to_use)   <= 200),
  how_to_use    text check (char_length(how_to_use)    <= 200),
  expected_output text check (char_length(expected_output) <= 200),
  output_type   public.skill_output_type not null default 'image',
  preset_prompt text check (char_length(preset_prompt) <= 2000),
  cover_path    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (owner_id, name),
  -- A capa também fica presa ao prefixo <owner_id>/<skill_id>/ (F1).
  constraint skills_cover_path_owner check (
    cover_path is null
    or (split_part(cover_path, '/', 1) = owner_id::text
        and split_part(cover_path, '/', 2) = id::text)
  )
);

create trigger skills_set_updated_at
before update on public.skills
for each row execute function public.set_updated_at();

create index skills_owner_created_idx on public.skills(owner_id, created_at desc);

create table public.skill_materials (   -- até 9 por skill
  id           uuid primary key default gen_random_uuid(),
  skill_id     uuid not null references public.skills(id) on delete cascade,
  label        text not null,           -- nome citável no prompt ("Image1")
  storage_path text not null,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  unique (skill_id, label)
);

create index skill_materials_skill_idx on public.skill_materials(skill_id, sort_order);

-- Caminho do material sempre sob <owner_id>/<skill_id>/ do próprio dono (F1).
-- SECURITY INVOKER: a leitura de public.skills obedece à RLS, então não vira
-- oráculo de existência — quem decide o acesso é a policy de INSERT/UPDATE.
create or replace function public.enforce_skill_material_path()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  v_owner_id uuid;
begin
  select owner_id into v_owner_id from public.skills where id = new.skill_id;
  if v_owner_id is null then
    return new; -- RLS/FK decidem; não revela se a skill alheia existe.
  end if;
  if new.storage_path not like (v_owner_id::text || '/' || new.skill_id::text || '/%') then
    raise exception 'Caminho de material inválido para esta skill';
  end if;
  return new;
end;
$$;

create trigger skill_materials_path
before insert or update of storage_path, skill_id on public.skill_materials
for each row execute function public.enforce_skill_material_path();

-- Máximo 9 materiais por skill, imposto no banco (F2). Conta também quando um
-- UPDATE move a linha para outra skill, e serializa por skill antes de contar.
-- SECURITY INVOKER (F3): a RLS decide o que é visível; a policy WITH CHECK
-- continua sendo a barreira de acesso.
create or replace function public.enforce_skill_materials_limit()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and new.skill_id is not distinct from old.skill_id then
    return new;
  end if;

  -- Trava a skill de destino: dois INSERTs concorrentes não contam 8 cada um.
  perform 1 from public.skills where id = new.skill_id for update;

  if (select count(*) from public.skill_materials where skill_id = new.skill_id) >= 9 then
    raise exception 'Máximo de 9 materiais por skill';
  end if;
  return new;
end;
$$;

create trigger skill_materials_limit
before insert or update of skill_id on public.skill_materials
for each row execute function public.enforce_skill_materials_limit();

-- 3. Helper de RLS (SECURITY DEFINER evita recursão entre policies) --------
create or replace function public.owns_skill(p_skill_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.skills
    where id = p_skill_id and owner_id = auth.uid()
  );
$$;

-- 4. RLS -------------------------------------------------------------------
alter table public.skills         enable row level security;
alter table public.skill_materials enable row level security;

-- skills: dono-only por owner_id (sem acesso anon).
create policy "skills_select" on public.skills
for select to authenticated using (owner_id = auth.uid());

create policy "skills_insert_owner" on public.skills
for insert to authenticated with check (owner_id = auth.uid());

create policy "skills_update_owner" on public.skills
for update to authenticated
using (owner_id = auth.uid()) with check (owner_id = auth.uid());

create policy "skills_delete_owner" on public.skills
for delete to authenticated using (owner_id = auth.uid());

-- skill_materials: dono-only via owns_skill (mesmo molde de element_images).
create policy "skill_materials_select" on public.skill_materials
for select to authenticated using (public.owns_skill(skill_id));

create policy "skill_materials_insert_owner" on public.skill_materials
for insert to authenticated with check (public.owns_skill(skill_id));

create policy "skill_materials_update_owner" on public.skill_materials
for update to authenticated
using (public.owns_skill(skill_id)) with check (public.owns_skill(skill_id));

create policy "skill_materials_delete_owner" on public.skill_materials
for delete to authenticated using (public.owns_skill(skill_id));

-- 5. Grants explícitos -----------------------------------------------------
-- O Supabase concede ALL por padrão em tabelas novas de public. Revogamos
-- tudo e concedemos só CRUD a authenticated, como em elements.
revoke all on public.skills          from anon, authenticated;
revoke all on public.skill_materials from anon, authenticated;

grant select, insert, update, delete on public.skills          to authenticated;
grant select, insert, update, delete on public.skill_materials to authenticated;

-- 5.1 Privilegio das funcoes (F3, mesmo padrao de 0002/0004).
revoke all on function public.owns_skill(uuid) from public, anon, authenticated;
grant execute on function public.owns_skill(uuid) to authenticated;
revoke all on function public.enforce_skill_materials_limit() from public, anon, authenticated;
revoke all on function public.enforce_skill_material_path() from public, anon, authenticated;

-- 6. Storage: bucket privado skills e policies por pasta <uid>/ ------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('skills', 'skills', false, 10485760,
        array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "skill_select_own" on storage.objects for select to authenticated
using (bucket_id = 'skills' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "skill_insert_own" on storage.objects for insert to authenticated
with check (bucket_id = 'skills' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "skill_update_own" on storage.objects for update to authenticated
using (bucket_id = 'skills' and (storage.foldername(name))[1] = auth.uid()::text)
with check (bucket_id = 'skills' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "skill_delete_own" on storage.objects for delete to authenticated
using (bucket_id = 'skills' and (storage.foldername(name))[1] = auth.uid()::text);

-- Fim.
