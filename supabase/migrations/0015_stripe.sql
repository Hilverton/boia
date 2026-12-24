-- ---------------------------------------------------------------------------
-- 0015 — Stripe (assinaturas com cartão, no lugar da Kiwify)
--
-- subscriptions.customer_id guarda o id do cliente no Stripe (cus_...). Nullable:
-- as linhas manuais (manual:...) e as assinaturas da Kiwify antigas não têm.
-- Usado para reaproveitar o cliente no checkout, abrir o portal e conferir se há
-- assinatura viva. Só o servidor escreve (service_role).
--
-- Nenhuma policy nem grant novo: o select de subscriptions já vale para a linha
-- do próprio usuário, e a coluna herda o grant de tabela de 0014.
-- ---------------------------------------------------------------------------

alter table public.subscriptions add column if not exists customer_id text;

create index if not exists subscriptions_customer_id_idx on public.subscriptions(customer_id);
