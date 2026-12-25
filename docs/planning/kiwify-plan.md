# Plano: Kiwify como provedor de pagamentos

**Premissa a confirmar:** o usuário paga uma assinatura pelo acesso ao estúdio. A geração continua sendo cobrada na conta Runware dele (BYOK, sem créditos). Vender créditos exigiria outro plano.

## Planos

Apenas mensal, sem trial neste primeiro momento.

| Plano | Preço | Skills | Projetos | Elementos | Compartilhamento |
|---|---|---|---|---|---|
| Essencial | R$ 20/mês | Não | Limitado (até 3) | Limitado (até 15) | Não |
| Completo | R$ 50/mês | Sim (incl. skills próprias) | Ilimitado | Ilimitado | Sim |

## Decisões (22/12/2026)
- Sem assinatura ativa: gerar e criar ficam bloqueados; galeria, projetos e downloads continuam abertos.
- Usuários atuais não ganham acesso gratuito.
- Membro de projeto compartilhado precisa da própria assinatura para gerar; ver o projeto é livre.
- Acima do limite do plano (ou downgrade): nada é apagado nem travado; só a criação é bloqueada.
- Vínculo da compra: `sck` ou e-mail confirmado. O cadastro passa a exigir confirmação de e-mail (ligar no painel do Supabase).
- Limite de projetos conta só os visíveis (não arquivados nem excluídos); desarquivar passa pelo limite.

## Antes de ligar `BILLING_ENFORCEMENT=on`
1. Aplicar `supabase/migrations/0014_billing.sql` e rodar `npm run test:rls`.
2. Supabase: ligar "Confirm email", configurar SMTP próprio, incluir `<origem>/auth/confirm` nas Redirect URLs (sem curinga) e definir `SITE_URL`.
3. Kiwify: criar produto, planos, API Key e webhook (`/api/webhooks/kiwify`, incluindo troca de plano); preencher as variáveis `KIWIFY_*` de `.env.example`.
4. Capturar payloads reais e confirmar: `Subscription` no `order_approved`, `order_id` novo a cada cobrança (chave de idempotência), `subscription_id` no estorno, campos de cliente e `sck`.
5. Compra real barata seguida de reembolso, numa URL pública.

## Fluxo
1. O botão "Assinar" abre `pay.kiwify.com.br/<id>?email=…&name=…&sck=<userId>`.
2. A Kiwify envia um webhook para `POST /api/webhooks/kiwify`.
3. O servidor valida, grava o evento e atualiza o acesso; as rotas de geração consultam esse acesso.

## Etapas
1. **Painel Kiwify:** criar produto e planos, API Key e webhook com token longo. Capturar payloads reais, porque a documentação não traz o formato completo (cliente e rastreamento).
2. **Banco (`0014_billing.sql`):** `billing_events` (chave única para idempotência) e `subscriptions` (e-mail, `user_id` opcional, status, `access_until`). Só o servidor escreve; o usuário lê apenas a própria linha.
3. **Webhook:** HMAC-SHA1 do corpo bruto contra `?signature=`, comparação em tempo constante, limite de tamanho, 401 se inválido e resposta em menos de 40 s.
4. **Eventos:** `order_approved` e `subscription_renewed` liberam; `subscription_late` avisa; `subscription_canceled` mantém até `access_until`; `order_refunded` e `chargeback` cortam na hora.
5. **Vínculo da compra:** por `sck` ou por e-mail **confirmado**. Quem compra antes de ter conta recebe o acesso ao confirmar o e-mail. Verificar se o cadastro hoje exige confirmação.
6. **Bloqueio:** um `requireAccess()` em `src/lib/dal.ts`, usado em `api/runware/generate`, `api/runware/video` e na recriação de gerações.
7. **Interface:** status do plano, botão de assinar e aviso de pagamento atrasado, em pt-BR, en-US e es-ES.
8. **Reconciliação:** confirmar vendas com `GET /v1/sales/{id}` (token OAuth em cache, limite de 100 chamadas por minuto).

## Riscos
- A assinatura do webhook não tem data: eventos podem ser reenviados ou chegar fora de ordem. Deduplicar e nunca deixar um evento antigo sobrescrever um estado mais novo.
- A API não tem endpoint de assinaturas: `access_until` vem só do webhook, e o cancelamento é feito no painel da Kiwify.
- O payload traz CPF e telefone: não gravar o corpo bruto nem registrá-lo em log (LGPD).
- Não há sandbox: testar com "Testar Webhook" e uma compra real barata, seguida de reembolso, numa URL pública.

## Verificação e entrega
- Testes com o vetor oficial de assinatura, cada evento, duplicados e ordem trocada; RLS com `npm run test:rls`.
- Variáveis só no servidor: `KIWIFY_WEBHOOK_TOKEN`, `KIWIFY_CLIENT_ID`, `KIWIFY_CLIENT_SECRET`, `KIWIFY_ACCOUNT_ID`.
- Confirmar no painel a validade do `client_secret`: a documentação fala em 96 horas.
- Ordem: banco e webhook, depois bloqueio, depois interface; cada fatia via soho, com revisão de segurança. O bloqueio entra desligado por uma flag até os testes reais passarem.

Fontes: [webhooks](https://docs.kiwify.com.br/api-reference/webhooks/receiving.md), [assinaturas](https://docs.kiwify.com.br/api-reference/webhooks/subscription-events.md), [vendas](https://docs.kiwify.com.br/api-reference/sales/single.md), [OAuth](https://docs.kiwify.com.br/api-reference/auth/oauth.md), [URL do checkout](https://ajuda.kiwify.com.br/pt-br/article/como-preencher-os-campos-do-checkout-pela-url-de7ezo/)
