-- ---------------------------------------------------------------------------
-- 0016: ninguém reescreve linhas de project_members pelo cliente de sessão.
--
-- A policy members_update_owner deixava o dono trocar user_id/project_id das
-- linhas do próprio projeto: compartilhava sem o plano Completo e colocava o
-- projeto na conta de outra pessoa, sem poder ser removido. O app nunca faz
-- UPDATE nesta tabela; convite e remoção usam service_role (INSERT e DELETE).
--
-- Não corrige linhas já reescritas.
-- ---------------------------------------------------------------------------
drop policy if exists "members_update_owner" on public.project_members;
revoke update on public.project_members from authenticated;
