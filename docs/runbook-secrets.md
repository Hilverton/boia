# Runbook — chaves e segredos (F3)

Escopo: rotação da chave Runware de um usuário (BYOK) e da `service_role` do Supabase. Ver `docs/planning/authentication-plan.md` §7 Fase F.

## 1. Rotação da chave Runware de um usuário

Já é suportada pelo próprio fluxo; não há migração de dados.

1. O usuário abre a configuração da Runware e cola a nova chave (`POST /api/runware/credential`).
2. O servidor valida a chave contra a Runware (`accountManagement/getDetails`); chave inválida → 422, nada é gravado.
3. `save_runware_key` chama `vault.update_secret(secret_id, nova_chave)`: o **mesmo** `secret_id` é reaproveitado e `key_hint` é atualizado. O saldo (`balance_usd`) é atualizado em seguida.
4. A chave antiga deixa de existir no Vault no mesmo instante. Revogue-a também no painel da Runware.

Remover a credencial (`DELETE /api/runware/credential`) apaga a linha e o trigger `delete_vault_secret_on_credential_delete` apaga o segredo do Vault.

Se a Runware responder 401 numa geração, a credencial é marcada `invalid` e o usuário precisa reenviar a chave (mesmo caminho acima).

Verificação após rotação: `select key_hint, status, last_validated_at from runware_credentials where user_id = '<id>'` (nunca `vault.decrypted_secrets` em produção fora de incidente).

## 2. Rotação da `service_role` do Supabase

A `service_role` ignora RLS e só existe no servidor (`SUPABASE_SERVICE_ROLE_KEY`, sem prefixo `NEXT_PUBLIC_`). Gire quando houver suspeita de vazamento (log, commit, máquina comprometida) e em rotina semestral.

1. No dashboard Supabase → Project Settings → API (ou *JWT Keys*): gere a nova secret key / rotacione o JWT secret conforme o tipo de chave do projeto. Rotacionar o JWT secret invalida também as sessões dos usuários e a `anon`/publishable key: avise antes.
2. Atualize `SUPABASE_SERVICE_ROLE_KEY` no ambiente de hospedagem e no `.env.local` de quem opera scripts (`scripts/test-rls.mjs`, limpeza de órfãos).
3. Faça novo deploy/restart para o servidor ler a variável.
4. Smoke: `GET /api/runware/credential` autenticado → 200; uma geração de teste → 200.
5. Revogue a chave antiga no dashboard e confirme que ela recebe 401.
6. Procure a chave antiga em logs/commits: `git log -S'<prefixo da chave>'` e os logs da hospedagem. Se aparecer, trate como incidente.

Regras permanentes: nunca logar chave nem token (ver `src/lib/safe-log.ts`), nunca enviar a `service_role` ao browser, nunca commitar `.env.local`.

## 3. Se a chave de uma credencial vazou

1. Peça ao usuário para revogar a chave na Runware.
2. Marque `runware_credentials.status = 'disabled'` do usuário (bloqueia novas gerações) e depois siga a seção 1 com a chave nova.
