-- Co-membros de um projeto passam a ver só nome e avatar (nunca o e-mail).
-- Antes: policy users_select_shared_project liberava a linha inteira de public.users.
-- Agora: a policy sai e a leitura dos co-membros passa por uma view restrita a (id, name, avatar_url).

drop policy if exists "users_select_shared_project" on public.users;

-- A view roda com os privilégios do dono (ignora a RLS de public.users) e filtra
-- por is_project_member(), que usa auth.uid(): cada usuário só enxerga os membros
-- dos projetos de que participa.
create or replace view public.project_member_profiles as
select
  pm.project_id,
  pm.user_id,
  pm.role,
  u.name,
  u.avatar_url
from public.project_members pm
join public.users u on u.id = pm.user_id
where public.is_project_member(pm.project_id);

revoke all on public.project_member_profiles from anon, authenticated;
grant select on public.project_member_profiles to authenticated;
