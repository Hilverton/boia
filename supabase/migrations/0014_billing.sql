-- ---------------------------------------------------------------------------
-- 0014 — Billing Kiwify (assinaturas e eventos de webhook)
--
-- billing_events: uma linha por evento recebido (idempotência pela event_key).
-- Sem corpo bruto, CPF, telefone ou e-mail: só o necessário para auditoria.
--
-- subscriptions: o acesso pago de cada assinatura (ou compra avulsa). Só o
-- servidor escreve (service_role, via createAdminClient). O usuário lê apenas
-- a própria linha. Nenhum cliente de sessão grava aqui.
--
-- Também fecha o bypass dos limites do plano: o cliente de sessão deixa de
-- conseguir inserir em projects, project_members, elements e skills, e de
-- atualizar projects. Todas essas escritas passam pelo servidor (admin client),
-- conferido por grep antes da migração. Ver docs/planning/kiwify-plan.md.
-- ---------------------------------------------------------------------------

-- 1. Tabelas ---------------------------------------------------------------
create table public.billing_events (
  id               bigint generated always as identity primary key,
  event_key        text not null unique,
  event_type       text not null,
  order_id         text,
  subscription_key text,
  received_at      timestamptz not null default now()
);

create table public.subscriptions (
  id                uuid primary key default gen_random_uuid(),
  subscription_key  text not null unique,
  order_id          text,
  email             text,
  user_id           uuid references auth.users(id) on delete set null,
  plan              text check (plan is null or plan in ('essencial', 'completo')),
  status            text not null
                    check (status in ('active', 'late', 'canceled', 'refunded', 'chargeback')),
  access_until      timestamptz,
  revoked_order_ids text[] not null default '{}',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index subscriptions_user_id_idx on public.subscriptions(user_id);
create index subscriptions_email_idx on public.subscriptions(email);

create trigger subscriptions_set_updated_at
before update on public.subscriptions
for each row execute function public.set_updated_at();

-- 2. RLS -------------------------------------------------------------------
alter table public.billing_events enable row level security;
alter table public.subscriptions  enable row level security;

-- subscriptions: o usuário lê só a própria linha. Nenhuma policy de escrita.
create policy "subscriptions_select_own" on public.subscriptions
for select to authenticated using (user_id = auth.uid());

-- billing_events: nenhuma policy. Só service_role (que ignora RLS) acessa.

-- 3. Grants: sem escrita para anon/authenticated ----------------------------
revoke all on public.billing_events from anon, authenticated;
revoke all on public.subscriptions  from anon, authenticated;
grant select on public.subscriptions to authenticated;

-- 4. Fecha o bypass dos limites --------------------------------------------
-- Sem estas policies, o INSERT/UPDATE pelo cliente de sessão é recusado
-- (42501). As rotas do app já gravam com service_role, então nada muda para
-- o usuário. Policies de SELECT, DELETE e de elements/skills UPDATE ficam.
drop policy if exists "projects_insert_owner" on public.projects;
drop policy if exists "projects_update_owner" on public.projects;
drop policy if exists "members_insert_owner" on public.project_members;
drop policy if exists "members_insert_by_owner_or_member" on public.project_members;
drop policy if exists "elements_insert_owner" on public.elements;
drop policy if exists "skills_insert_owner" on public.skills;
