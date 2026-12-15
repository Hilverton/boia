-- ---------------------------------------------------------------------------
-- 0005 — Participantes de um projeto, lidos pelo servidor
--
-- A view public.project_member_profiles (0003) filtra por is_project_member(),
-- que usa auth.uid(). O servidor lê a lista com a service role, onde auth.uid()
-- é null: a view devolvia vazio.
--
-- Esta view devolve os participantes sem filtro de sessão. Quem pode ler é
-- decidido na rota /api/projects/[id]/share, que exige a participação antes de
-- consultar. A view só traz nome e avatar: o e-mail nunca sai daqui.
-- ---------------------------------------------------------------------------

create or replace view public.project_member_directory
with (security_invoker = true)
as
select
  pm.project_id,
  pm.user_id,
  pm.role,
  u.name,
  u.avatar_url
from public.project_members pm
join public.users u on u.id = pm.user_id;

revoke all on public.project_member_directory from anon, authenticated;
grant select on public.project_member_directory to authenticated;
grant select on public.project_member_directory to service_role;
