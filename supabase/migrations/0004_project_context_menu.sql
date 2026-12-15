-- ---------------------------------------------------------------------------
-- 0004 — Menu de contexto do projeto
--
-- Acrescenta ao projeto o que o menu de contexto da sidebar precisa:
--   pinned    : fixa o projeto no topo da lista
--   archived  : esconde o projeto da lista sem apagá-lo ("Ocultar")
--
-- "Excluir" continua usando public.projects.hidden (soft delete de antes).
-- ---------------------------------------------------------------------------

alter table public.projects
  add column if not exists pinned boolean not null default false,
  add column if not exists archived boolean not null default false;

-- A listagem ordena os fixados primeiro; o índice cobre o filtro da sidebar.
create index if not exists projects_pinned_idx
  on public.projects (owner_id, pinned desc, updated_at desc)
  where archived = false and hidden = false;

-- A view de resumo é lida pela listagem da sidebar: precisa devolver os campos novos.
drop view if exists public.project_summaries;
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
-- Compartilhamento: convidar alguém para o projeto
--
-- O dono adiciona membros; um membro pode ver o projeto e seus elementos, mas
-- não editar o projeto nem os membros.
-- ---------------------------------------------------------------------------

create or replace function public.can_manage_project(p_project_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.projects p
    where p.id = p_project_id
      and p.owner_id = auth.uid()
      and not p.hidden
  );
$$;

revoke all on function public.can_manage_project(uuid) from public, anon, authenticated;
grant execute on function public.can_manage_project(uuid) to authenticated;

-- Um membro do projeto pode convidar outras pessoas, mas não o dono (ele já
-- tem acesso total) e não quem não é membro.
drop policy if exists "members_insert_by_owner_or_member" on public.project_members;
create policy "members_insert_by_owner_or_member" on public.project_members
  for insert to authenticated
  with check (
    public.can_manage_project(project_id)
    or (
      public.is_project_member(project_id)
      and role = 'member'
      and user_id <> auth.uid()
    )
  );

drop policy if exists "members_delete_by_owner_or_self" on public.project_members;
create policy "members_delete_by_owner_or_self" on public.project_members
  for delete to authenticated
  using (
    public.can_manage_project(project_id)
    or user_id = auth.uid()
  );

-- O dono do projeto já é protegido pelo trigger protect_project_owner, criado
-- na 0001: remover o dono ou rebaixar o papel dele é recusado pelo banco.
