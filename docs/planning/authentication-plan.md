# Planejamento: Autenticação do Palette Studio (Supabase Auth)

**Projeto:** Palette Studio (clone do Boia.space)
**Data:** 2026-11-24 · **Reconciliado com o Supabase em 2026-12-11** (v2)
**Documentos relacionados:** `database-plan.md` (fonte de verdade de schema, RLS, Storage e Vault) e `runware-integration-plan.md`
**Objetivo:** autenticação real (login/cadastro) com sessão persistente, habilitando multiusuário e o BYOK seguro (chave Runware por usuário, guardada no Supabase Vault).

> **Divisão de responsabilidade entre os dois planos**
> - Este documento: **fluxos de autenticação, sessão, proteção de rotas, Cache Components, BYOK (fluxo) e ordem de implementação**.
> - `database-plan.md`: **tabelas, policies RLS, Storage, Vault (RPCs), triggers e consultas**. Não duplicar schema aqui; em caso de divergência, o plano de banco vence.
>
> **O que mudou em relação à v1 (Better Auth + Neon + Drizzle):**
>
> | Tema | v1 (descartada) | v2 (vigente) |
> |---|---|---|
> | Identidade e sessão | Better Auth, tabelas `user/session/account/verification` | **Supabase Auth** (`auth.users`) + `@supabase/ssr` |
> | Banco | Neon + Drizzle | **Supabase Postgres** + migrations SQL (`supabase/migrations/`) |
> | Hash de senha | argon2 (`@node-rs/argon2`) | gerenciado pelo Supabase Auth (nenhum pacote) |
> | Rate limit de login | tabela `loginAttempt` | rate limits nativos do Supabase Auth |
> | Chave Runware | AES-256-GCM + `RUNWARE_ENCRYPTION_KEY` | **Supabase Vault** via RPCs `service_role` |
> | Autorização | `WHERE user_id = :uid` na aplicação | **RLS** no banco (`auth.uid()`) + filtro na app como defesa em profundidade |
> | `verifySession()` | `auth.api.getSession()` | `supabase.auth.getUser()` |
> | Rota `/api/auth/[...all]` | handler do Better Auth | **não existe**; usa-se `/auth/confirm` e `/auth/callback` (§5) |
> | Pacotes | `better-auth`, `drizzle-orm`, `postgres`, `@node-rs/argon2` | `@supabase/supabase-js`, `@supabase/ssr` |

---

## 1. Contexto: por que autenticação agora

O plano de integração Runware decidiu pela **Opção 3 (BYOK multiusuário)**. Isso exige responder: *de quem é esta chave Runware?* Sem identidade do usuário, não há como:

- Amarrar uma chave a uma pessoa
- Impedir que um usuário leia as gerações de outro
- Auditar quem gastou o quê
- Decidir se a geração sai da conta do servidor ou da conta do usuário

O app hoje é uma SPA local com **todos os dados em `useState`** (gerações, projetos, elementos). Sem servidor, não há multiusuário.

**Pré-requisito:** a integração Runware (Fases 1-4) deve vir **antes** ou **junto** da auth, porque é a auth que torna o proxy seguro. Ordem na §7.

---

## 2. Restrições do projeto (verificadas no código)

Este é **Next.js 16.4.6** com **Cache Components habilitado**:

```ts
// next.config.ts (já existente)
const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // ...
};
```

> Antes de escrever código de auth, ler o guia correspondente em `node_modules/next/dist/docs/` (regra do `AGENTS.md`: esta versão do Next tem breaking changes).

### 2.1 Consequências diretas

| Regra | Implicação para a auth |
|---|---|
| `cookies()` só pode ser lido **dentro de `<Suspense>`** | A UI autenticada (header com avatar, saldo) fica atrás de uma boundary. Fora dela, é **erro de build**. Vale também para `createServerClient` do Supabase, que lê `cookies()`. |
| `use cache` (público) **não pode** ler `cookies()` | O client do Supabase (que depende de cookies) não pode ser criado dentro de `use cache` puro |
| `use cache: private` **pode** ler `cookies()` | Solução para ler a sessão com cache — o resultado fica **só no browser**, nunca no servidor |
| `use cache` aceita `userId` como argumento | Para cachear no servidor, extraia o `userId` **antes** e passe como argumento; a query dentro não usa cookies (ver nota abaixo) |
| `redirect()` dentro de `use cache: private` | Funciona — o `redirect` lança e não é cacheado |
| `middleware.ts` → **deprecado**, agora é `proxy.ts` | Usar `src/proxy.ts` |
| `export const instant = false` | Escape para rotas que ainda não seguem as regras de cache |

> **Nota (nova, por causa do Supabase):** dentro de um `use cache` normal não há cookies, logo não há sessão do usuário e as policies RLS veriam `anon`. Dados do usuário cacheados no servidor só funcionam com um client que **não dependa da sessão** (por exemplo `service_role` filtrando explicitamente por `userId`, com `cacheTag(userId)`). Como isso contorna o RLS, **o padrão é não cachear dados do usuário no servidor**: ler com o client da sessão (RLS ativo), sem `use cache`. Só usar a exceção para dados caros e comprovadamente seguros (ex.: catálogo de modelos, que é público).

### 2.2 O problema do `src/app/page.tsx` atual

O arquivo é `"use client"` com 471 linhas, todo o estado da aplicação dentro dele. Isso **impede** a leitura de sessão no servidor.

**Opção A — Manter tudo client-side, proteger só as rotas API**
- A página continua `"use client"`
- A sessão é verificada **apenas** nas Route Handlers (`/api/runware/*`) e nas Server Actions
- O client busca o usuário via `GET /api/auth/me`
- **Prós:** mudança mínima, mais rápido
- **Contras:** a página renderiza antes de saber se o usuário está logado (flash); Cache Components fica meio inerte

**Opção B — Migrar para Server Components com boundary**
- `src/app/page.tsx` vira Server Component; estado da UI migra para Client Component filho
- Leitura de sessão no servidor, atrás de `<Suspense>`
- **Prós:** padrão idiomático do Next 16, sem flash
- **Contras:** refatoração grande do arquivo mais crítico

**Recomendação (mantida): Opção A primeiro, B depois.** O proxy (§3, Decisão E) já impede que um visitante deslogado chegue a `/`, então o flash da Opção A é pequeno: a página só renderiza para quem tem sessão.

---

## 3. Decisões de arquitetura

### Decisão A — Autenticação: **Supabase Auth**

Substitui Better Auth. Motivos (detalhados no `database-plan.md` §0):
- Uma única fonte de identidade: `auth.uid()` alimenta o RLS, o Storage e o Vault.
- Sessão, hash de senha, reset de senha, verificação de e-mail, OAuth e rate limit já resolvidos e mantidos pelo provedor.
- Zero tabelas de auth no nosso schema; o perfil vive em `public.users`, espelhado por trigger (`handle_auth_user`).

**Plano B abandonado:** `iron-session` + `bcrypt` foi o plano B da v1; com Supabase não faz sentido manter.

**Métodos de login do MVP:** e-mail + senha. OAuth (Google) e magic link ficam para depois (§10) — o Supabase já suporta, é só configuração.

### Decisão B — Banco de dados: **Supabase Postgres**

Ver `database-plan.md` (schema, RLS, triggers, Storage). Nada de ORM no MVP: `@supabase/supabase-js` com tipos gerados (`supabase gen types`). Drizzle fica opcional e não é necessário para auth.

### Decisão C — Onde a chave Runware fica: **Supabase Vault**

Requisito: a chave do usuário nunca pode ser lida pelo browser.

```
┌─────────────┐   POST /api/runware/generate    ┌──────────────────────┐
│   Browser   │ ───────────────────────────────> │  Next.js server      │
│  (sem chave)│                                  │                      │
└─────────────┘                                  │  1. verifySession()  │
                                                 │  2. rpc read_runware │
                                                 │     _key (service_   │
                                                 │     role, Vault)     │
                                                 │  3. call Runware     │
                                                 └────────┬─────────────┘
                                                          │ Bearer key
                                                          v
                                                 api.runware.ai
```

- A tabela `runware_credentials` guarda só `secret_id`, `key_hint`, `status`, `last_validated_at`, `balance_usd`.
- `save_runware_key` e `read_runware_key` são `SECURITY DEFINER`, com `EXECUTE` apenas para `service_role`. O `userId` passado vem **sempre** de `supabase.auth.getUser()`, nunca do body.
- Sem `RUNWARE_ENCRYPTION_KEY`, sem `src/lib/crypto.ts`. Rotação = `vault.update_secret` no mesmo `secret_id`.
- Caveat (do plano de banco): o texto da chave aparece na memória do servidor durante a chamada à Runware. CSP, logs sem a chave e proteção da `service_role` continuam obrigatórios.
- **Formatos de chave da Runware** (verificar ao implementar): validar com regex antes de salvar, para pegar erro de digitação.

### Decisão D — Sessão: cookies do `@supabase/ssr`

O Supabase mantém `access_token` (JWT curto) + `refresh_token`; o `@supabase/ssr` os guarda em cookies e o proxy os renova a cada request.

- **Revogação / "sair de todos os dispositivos":** `supabase.auth.signOut({ scope: "global" })`. A sessão é validada no servidor de auth por `getUser()`.
- **Duração:** configurada no dashboard do Supabase (JWT expiry, tempo máximo/inatividade da sessão), não em código.
- **Cookies não são `httpOnly` por padrão no `@supabase/ssr`**, porque o `createBrowserClient` precisa lê-los. *(Verificar na versão instalada.)* Isso muda a premissa da v1 ("XSS não lê a sessão"). Consequências e mitigação:
  - Um XSS poderia ler o token de sessão. **CSP rigorosa (Fase F) passa a ser obrigatória, não opcional**, e o prompt do usuário é a principal superfície.
  - Mitigação adicional: fazer **todo** login/cadastro/logout por Server Actions (o `createServerClient` define os cookies no servidor) e **não** usar o browser client para operações de auth; assim dá para restringir as opções do cookie (`sameSite: "lax"`, `secure`, e `httpOnly` se o browser client não for usado para dados).
  - A chave Runware **não** depende disso: ela nunca está em cookie nem no browser, só no Vault.

### Decisão E — Rotas protegidas: `proxy.ts` + DAL

**Duas camadas:**

1. **`src/proxy.ts`** (substitui `middleware.ts`) chama `updateSession` (`src/lib/supabase/proxy.ts`):
   - renova os cookies de sessão em **toda** request que passa por ele;
   - redireciona para `/login` se não houver usuário (checagem otimista);
   - é a **primeira** barreira, não a única.
2. **DAL (`src/lib/dal.ts`)** — checagem segura:
   - `verifySession()` chama `supabase.auth.getUser()` (valida com o servidor de auth, ao contrário de `getSession()`, que só lê o cookie);
   - chamada **dentro** de cada Route Handler, Server Action e função da DAL;
   - é a barreira real. Mais o RLS no banco como terceira camada.

> A doc é explícita: *"Proxy should not be your only line of defense"*.

**Mudança em relação à v1 — `/api/*` agora passa pelo proxy.** Na v1 recomendava-se deixar `/api/*` fora do matcher. Com Supabase, o refresh do token acontece no proxy; se as Route Handlers ficarem de fora, um access token expirado não é renovado e o handler vê o usuário como deslogado. Portanto:
- `/api/*` **entra** no matcher só para **renovar a sessão**;
- o proxy **não redireciona** `/api/*` (devolve a response normal); o 401 vem do `verifySession()` no handler.

```ts
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
```

Rotas públicas (sem redirecionamento): `/login`, `/signup`, `/auth/*` (callbacks), `/v/:slug` (Vitrine, usuário `anon`).

### Decisão F — Cache Components: o padrão correto

Seguindo `authentication-with-cache-components.md` (conferir em `node_modules/next/dist/docs/`):

```ts
// src/lib/supabase/server.ts
import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";

export async function createClient() {
  const cookieStore = await cookies(); // exige <Suspense> acima (Cache Components)
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { cookies: { /* getAll / setAll sobre cookieStore */ } },
  );
}
```

```ts
// src/lib/dal.ts
import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export const verifySession = cache(async () => {
  const supabase = await createClient();
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");
  return { userId: user.id, email: user.email };
});
```

**Ponto crucial:** `cache()` do React deduplica **dentro de um render pass**. Em Server Actions e Route Handlers não deduplica — cada chamada roda (um round-trip ao servidor de auth). Aceitável; evitar chamar `verifySession()` mais de uma vez por handler.

> Route Handlers de `/api/*` não devem usar `redirect("/login")` (devolveriam 307 para um fetch). Prever uma variante `requireUser()` que **lança/retorna 401** para APIs, e `verifySession()` com redirect para páginas e Server Actions de formulário.

**`use cache: private`** para o perfil leve exibido no header:

```ts
export async function getCurrentUser() {
  "use cache: private";
  cacheLife({ stale: 60 });
  const { userId } = await verifySession();
  // ler public.users com o client da sessão (RLS: self)
}
```

Resultado fica **só no browser**. Saldo Runware e demais dados do usuário: ver a nota da §2.1 (sem cache de servidor por padrão).

**Nunca** colocar `email`, chave ou PII em `cacheTag` — as tags são gravadas em texto plano.

### Decisão G — `export const instant = false`

Aplicar nas rotas que ainda não seguem as regras de cache, para o build passar e converter aos poucos. `Math.random()` no prerender é erro de build que o `instant = false` **não** resolve; `page.tsx` só o usa dentro de `handleGenerate` (client, em evento), então está OK — confirmar com `next build` na implementação.

---

## 4. Modelo de dados

**Fonte de verdade: `database-plan.md` §3–§5.** Resumo do que a auth usa:

| Objeto | Origem | Uso na auth |
|---|---|---|
| `auth.users` | Supabase Auth (gerenciado) | identidade, e-mail, metadados (`name`, `avatar_url`) |
| `public.users` | trigger `handle_auth_user` (insert e update em `auth.users`) | perfil lido pela UI (`UserMenu`); RLS: self |
| `public.runware_credentials` | `database-plan.md` §4 | `key_hint`, `status`, `balance_usd` para a UI; escrita só via RPC |
| `vault.secrets` | Supabase Vault | a chave Runware em si |

Não há tabelas de `session`, `account` ou `verification` (v1 §4.1 removida) nem `loginAttempt`.

### 4.1 Onde cada acesso acontece

**Regra da doc de Data Security:** *"only the Data Access Layer should access `process.env`"* e pacotes de banco/segredo **não** são importados fora da DAL.

```
src/lib/supabase/server.ts   → client da sessão (anon key + cookies), server-only
src/lib/supabase/client.ts   → createBrowserClient (anon key), só para componentes client
src/lib/supabase/admin.ts    → client service_role, server-only; ÚNICO uso: RPCs do Vault e jobs
src/lib/supabase/proxy.ts    → updateSession (chamado por src/proxy.ts)
src/lib/dal.ts               → verifySession / requireUser + queries; único lugar que usa supabaseAdmin
src/lib/runware/*.ts         → client Runware (server-only)
src/app/api/**/route.ts      → chama a DAL; nunca importa o admin client direto
```

**Regras de ouro (herdadas do plano de banco):** `service_role` nunca no browser; `anon` key pública é aceitável porque a segurança vem do RLS; `user_id` do body **nunca** decide permissão.

---

## 5. Estrutura de arquivos

```
src/
├── proxy.ts                          # ← NOVO (substitui middleware.ts)
├── app/
│   ├── (auth)/
│   │   ├── layout.tsx                # layout limpo, sem a sidebar do app
│   │   ├── login/page.tsx
│   │   └── signup/page.tsx
│   ├── (app)/
│   │   └── layout.tsx                # shell autenticado (Sidebar + header)
│   ├── auth/
│   │   ├── confirm/route.ts          # verifyOtp (token_hash) — confirmação de e-mail / recovery
│   │   └── callback/route.ts         # exchangeCodeForSession (OAuth/PKCE, futuro)
│   └── api/
│       ├── auth/me/route.ts          # GET usuário atual (Opção A: client busca estado)
│       ├── runware/
│       │   ├── models/route.ts
│       │   ├── schemas/[id]/route.ts
│       │   ├── account/route.ts
│       │   ├── credential/route.ts   # POST salvar chave / DELETE remover
│       │   └── generate/route.ts
│       ├── generations/route.ts
│       ├── projects/route.ts
│       └── elements/route.ts
├── actions/
│   └── auth.ts                       # Server Actions: signup, login, logout (+ reset, futuro)
├── components/
│   ├── auth/
│   │   ├── LoginForm.tsx             # 'use client' + useActionState
│   │   ├── SignupForm.tsx
│   │   └── UserMenu.tsx              # avatar + logout
│   └── ...
├── lib/
│   ├── supabase/ (server, client, admin, proxy)
│   ├── dal.ts
│   ├── validation.ts                 # schemas zod
│   └── runware/ (client, catalog, generate)
├── types/
│   └── database.types.ts             # supabase gen types
supabase/
└── migrations/0001_initial_schema.sql
```

Removidos em relação à v1: `src/lib/auth.ts`, `src/lib/auth-client.ts`, `src/lib/db/*`, `src/lib/crypto.ts`, `api/auth/[...all]`, `api/auth/session`.

**Ponto crítico:** `server.ts` e `admin.ts` são `server-only`; `client.ts` é o único importável por Client Components. O `admin.ts` jamais pode ser alcançado por um import de componente client (vazaria a `service_role`).

---

## 6. Fluxos de autenticação

### 6.1 Cadastro

```
1. Usuário preenche nome/e-mail/senha no <SignupForm>
2. form action → Server Action `signup`
3. Zod valida (name ≥ 2, e-mail válido, senha ≥ 8 + 1 letra + 1 número + 1 especial)
4. supabase.auth.signUp({ email, password, options: { data: { name }, emailRedirectTo } })
5. Trigger handle_auth_user cria public.users
6. MVP ("Confirm email" desligado): sessão criada na hora → redirect /
   Futuro (se ligado): tela "verifique seu e-mail" → link → /auth/confirm (verifyOtp) → /
```

**Por que Server Action:** a senha só passa pelo submit do form; `useActionState` dá loading e erros; `redirect()` roda no servidor; os cookies são definidos no servidor (ver Decisão D).

> A política de senha precisa existir **também** no dashboard do Supabase (comprimento mínimo e requisitos), pois o Zod no client/Server Action não impede chamadas diretas à API do Auth.

### 6.2 Login

```
1. <LoginForm> → Server Action `login`
2. Zod valida formato
3. supabase.auth.signInWithPassword({ email, password })
4. Cookies de sessão gravados pelo createServerClient
5. redirect → /
```

**Enumeração de usuário:** mesma mensagem para "e-mail não existe" e "senha errada" (`Invalid login credentials` → texto genérico em PT). O `signUp` com e-mail já cadastrado também não deve revelar a existência da conta (com "Confirm email" ligado o Supabase já se comporta assim).

**Rate limiting:** usar os limites nativos do Supabase Auth (tentativas de login/sign-up/e-mail por hora e por IP) configurados no dashboard. Não implementar `loginAttempt`. Limites por usuário nas rotas de **geração** (custo) continuam sendo nossa responsabilidade (Fase F).

### 6.3 Logout

```
1. UserMenu → Server Action `logout`
2. supabase.auth.signOut()          # "sair de todos os dispositivos" = scope: "global"
3. redirect → /login
```

### 6.4 Salvar chave Runware (BYOK)

```
1. RunwareConfigModal (client) → POST /api/runware/credential
2. Route Handler: requireUser() → 401 se não autenticado
3. Valida formato da chave (regex)
4. Testa a chave: POST api.runware.ai/v1 { taskType: "accountManagement", operation: "getDetails" }
   - 401 → 422 "Chave inválida"
   - OK → guarda o balance
5. supabaseAdmin.rpc("save_runware_key", { p_user_id: user.id, p_key, p_key_hint })
   (userId vem de getUser(), nunca do body)
6. Atualiza runware_credentials.balance_usd / last_validated_at / status
7. Retorna { keyHint, balance } — nunca a chave
```

Validar antes de salvar evita guardar lixo e dá feedback imediato.

### 6.5 Geração (com BYOK)

```
1. Client → POST /api/runware/generate { prompt, model, projectId, ... }
2. Route Handler:
   a. requireUser()                                   → 401
   b. supabaseAdmin.rpc("read_runware_key", user.id)  → 404 "nenhuma chave configurada"
   c. resolve o projeto: se `projectId` vier, valida que o usuário é membro (RLS/helper) → 403;
      se não vier, cria um "Novo projeto" (generations.project_id é NOT NULL) e usa o id criado
   d. constrói a task a partir do schema do modelo
   e. POST api.runware.ai/v1 com a chave do usuário
   f. polling se async
   g. grava a generation (status "generating" com task_uuid → "ready", image_url como fallback, media_synced=false)
      - se a Runware devolver 401: marca runware_credentials.status = 'invalid' (via admin, na DAL) e responde 422
   h. reenvia a mídia ao bucket privado `generations` (imagem síncrono; vídeo assíncrono) e preenche image_path/media_synced
   i. retorna a GenerationItem (URL assinada gerada na leitura)
3. Client: adiciona à galeria, atualiza saldo
```

O INSERT em `generations` usa o client da sessão (RLS exige `user_id = auth.uid()` e membro do projeto); a `service_role` é usada **só** na leitura da chave.

#### 6.5.1 Retomada de geração (decidido em 2026-12-11)

A request de `generate` pode morrer (timeout, aba fechada), sobretudo em vídeo. A linha em `generations` já existe com `status = 'generating'` e `task_uuid`. Quem conclui é uma rota de retomada:

```
GET /api/generations/[id]/status   (polling do client, com backoff)
1. requireUser(); lê a generation (RLS: só o autor)
2. se status != 'generating' → devolve o estado atual
3. rpc read_runware_key → Runware { taskType: "getResponse", taskUUID: task_uuid }
4. processing → devolve { status: "generating", progress }
   success    → grava image_url/video_url, reenvia ao Storage (imagem síncrono; vídeo conforme o deploy),
                preenche *_path, media_synced, cost_usd, seed; status = 'ready'
   error      → status = 'failed'
5. A operação é idempotente: duas chamadas simultâneas não podem duplicar o reupload
   (reivindicar a linha com update ... where status = 'generating' e media_synced = false).
```

Gerações presas em `generating` há mais que um limite (ex.: 30 min) são marcadas `failed` por job de manutenção (Fase F6).

### 6.6 Saldo

```
GET /api/runware/account
→ requireUser()
→ rpc read_runware_key → accountManagement/getDetails → balance
→ atualiza runware_credentials.balance_usd
→ { balance, credits, brl }
```

---

## 7. Ordem de implementação

### Fase A — Fundação Supabase + auth (sem mexer na UI existente)

| # | Tarefa | Entrega |
|---|---|---|
| A1 | Criar projeto Supabase (e `supabase init` / `supabase start` local) **e conferir o Vault**: habilitado, assinaturas de `vault.create_secret/update_secret/delete_secret`, view `vault.decrypted_secrets` e permissão para a FK `runware_credentials.secret_id → vault.secrets` | projeto + dev local + Vault validado (a migration depende dele) |
| A2 | Dependências | `@supabase/supabase-js`, `@supabase/ssr`, `zod` |
| A3 | `.env.local` + `.env.example` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| A4 | Aplicar `supabase/migrations/0001_initial_schema.sql` | tabelas, RLS, triggers, buckets, Vault |
| A5 | Configurar Auth no dashboard | Site URL `http://localhost:3000`, redirect `http://localhost:3000/**`, "Confirm email" **desligado**, signups abertos, política de senha, rate limits (§11) |
| A6 | `src/lib/supabase/{server,client,admin,proxy}.ts` | clients |
| A7 | `src/lib/dal.ts` | `verifySession()`, `requireUser()` |
| A8 | `supabase gen types` → `src/types/database.types.ts` | tipos |
| A9 | **Teste:** signup → `public.users` criado pelo trigger → `getUser()` retorna o usuário | prova que a base funciona |

**Critério de aceite:** criar usuário, logar, e uma query com a sessão enxerga só as linhas do próprio usuário (RLS); com `anon` não enxerga nada.

### Fase B — UI de login/cadastro

| # | Tarefa |
|---|---|
| B1 | `(auth)/layout.tsx` — layout visual próprio (sem sidebar) |
| B2 | `LoginForm.tsx` com `useActionState` + Server Action `login` |
| B3 | `SignupForm.tsx` + Server Action `signup` |
| B4 | Validação Zod compartilhada em `src/lib/validation.ts` |
| B5 | *(adiado, e-mail desligado no MVP)* `/auth/confirm` (verifyOtp) e telas de "verifique seu e-mail" |
| B6 | Mensagens genéricas para credencial inválida |

**Critério de aceite:** fluxo completo de cadastro e login na UI, com erros inline.

### Fase C — Proteção das rotas

| # | Tarefa |
|---|---|
| C1 | `src/proxy.ts` — `updateSession` + redirect otimista + matcher (inclui `/api/*` só para refresh) |
| C2 | `requireUser()` em todas as Route Handlers de `/api/runware/*` |
| C3 | `verifySession()` nas Server Actions de mutação |
| C4 | `UserMenu.tsx` no header (dentro de `<Suspense>`) |
| C5 | Migrar `page.tsx` para `(app)/layout.tsx` com shell autenticado |

**Critério de aceite:** sem sessão, `POST /api/runware/generate` → 401; com sessão → 200; token expirado é renovado pelo proxy.

### Fase D — BYOK seguro (Vault)

| # | Tarefa |
|---|---|
| D1 | *(movido para A1)* Revalidar o Vault em produção, se o ambiente mudar |
| D2 | `src/app/api/runware/credential/route.ts` — POST/DELETE via RPCs |
| D3 | Validação da chave contra a Runware antes de salvar |
| D4 | `RunwareConfigModal` — conecta ao backend, mostra saldo real, **remove o `localStorage`** |
| D5 | `src/lib/dal.ts` — `getRunwareKey(userId)` (único chamador do RPC) |

**Critério de aceite:** a chave é salva no Vault, não aparece no HTML nem em resposta da API, e `read_runware_key` falha para `authenticated`/`anon`.

### Fase E — Persistência do domínio

| # | Tarefa |
|---|---|
| E1 | CRUD de `generations` (+ rota de retomada `/api/generations/[id]/status`, reupload ao Storage, URLs assinadas) |
| E2 | CRUD de `projects` / `project_members` |
| E3 | CRUD de `elements` + `element_images` + `project_elements` |
| E4 | Migrar `page.tsx` de `useState` para dados do banco |

**Critério de aceite:** recarregar a página mantém tudo. Usuário A não vê os dados do usuário B (verificado por RLS, não só pela app).

### Fase F — Endurecimento

| # | Tarefa |
|---|---|
| F1 | **CSP** (`next.config.ts` → `headers()`) — obrigatória, ver Decisão D |
| F2 | Rate limiting nas rotas de geração (custo!) |
| F3 | Rotação da chave (via `vault.update_secret`) e runbook da `service_role` |
| F4 | Logs sem PII (nunca logar a chave Runware nem tokens) |
| F5 | Testes: matriz de autorização (A não acessa dados de B; `anon` só vê a Vitrine) |
| F6 | Job/Edge Function de limpeza de órfãos no Storage |

---

## 8. Dependências

```bash
npm i @supabase/supabase-js @supabase/ssr zod
npm i -D supabase          # CLI: migrations, gen types, supabase start
```

Removidos da v1: `better-auth`, `drizzle-orm`, `postgres`, `@node-rs/argon2`, `drizzle-kit`. **Verificar versões no momento da instalação** (`npm view <pacote> version`); as versões listadas na v1 não se aplicam.

**Variáveis de ambiente**

| Variável | Onde | Observação |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | client + server | pública |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | client + server | pública; segurança vem do RLS |
| `SUPABASE_SERVICE_ROLE_KEY` | **só servidor** | bypassa RLS; nunca com prefixo `NEXT_PUBLIC_` |
| ~~`BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `DATABASE_URL`, `RUNWARE_ENCRYPTION_KEY`~~ | — | removidas |

---

## 9. Riscos e mitigações

| Risco | Impacto | Mitigação |
|---|---|---|
| **Chave Runware vazada** | 🔴 Crítico | Vault; RPCs só para `service_role`; nunca em resposta de API nem em log; `localStorage` removido |
| **Vazamento da `service_role`** | 🔴 Crítico | Só em `admin.ts` (`server-only`), sem prefixo `NEXT_PUBLIC_`, nunca importada por componente client; segredo só nas envs do deploy |
| Roubo de sessão por XSS | 🔴 Alto | Cookies do `@supabase/ssr` podem não ser `httpOnly` (Decisão D): CSP obrigatória, auth só por Server Actions, sanitizar prompt |
| **IDOR** (A vê gerações de B) | 🔴 Alto | RLS no banco (`auth.uid()`) + filtro por `userId` do `getUser()` na app; `user_id` do body nunca é aceito |
| Policy RLS errada/ausente | 🔴 Alto | `ENABLE ROW LEVEL SECURITY` em toda tabela; testes F5 com clientes `anon` e de outro usuário |
| Proxy não renova token em `/api/*` | 🟡 Médio | Incluir `/api/*` no matcher só para refresh (Decisão E) |
| Brute force no login | 🟡 Médio | Rate limits nativos do Supabase Auth; mensagem genérica |
| Custo descontrado (geração em massa) | 🟡 Médio | Rate limiting por usuário em `/api/runware/generate`; opcionalmente cota diária |
| `getSession()` usado no servidor por engano | 🟡 Médio | Só `getUser()` no servidor; revisar em code review |
| Cache Components × sessão | 🟡 Médio | `use cache: private` para o perfil; sem cache de servidor para dados do usuário (§2.1) |
| Dependência do Supabase (lock-in, cota, disponibilidade) | 🟡 Médio | Schema em SQL versionado em `supabase/migrations/`; Postgres portável; Auth e Vault são os pontos de acoplamento |
| Mídia órfã no Storage | 🟢 Baixo | Job de limpeza (F6) |
| Migração do `page.tsx` quebrar a UI | 🟢 Baixo | Fazer por último (Fase E), com a UI já estável |

---

## 10. O que este plano NÃO faz

- **Não implementa OAuth/Google nem magic link** — fica para depois (configuração no Supabase + `/auth/callback`).
- **Não implementa 2FA** — o Supabase tem MFA; fora do MVP.
- **Não implementa a recuperação de senha na UI** — o Supabase envia o e-mail; falta a tela e a rota `/auth/confirm` de recovery. SMTP próprio (Resend/Postmark) é recomendado para produção (o SMTP padrão tem limite baixo).
- **Não migra os projetos/elementos mockados** — Fase E.
- **Não faz a integração Runware** — isso é o `runware-integration-plan.md`.
- **Não define o schema** — isso é o `database-plan.md`.

---

## 11. Perguntas em aberto

Respondidas pela mudança de stack:
- ~~Qual provedor de banco?~~ → **Supabase** (confirmado).

Decididas em 2026-12-11:

| # | Pergunta | Decisão | Consequência |
|---|---|---|---|
| 1 | Verificação de e-mail obrigatória? | **Não** | Desligar "Confirm email" no Supabase; o cadastro cria a sessão na hora (§6.1, ramo "desligado"). Sem SMTP no MVP. `/auth/confirm` e a tela "verifique seu e-mail" ficam para quando o e-mail for ligado (reset de senha também depende disso). Risco: contas com e-mail digitado errado ou de terceiros; compensar com os rate limits do Auth e, se necessário, CAPTCHA. |
| 2 | Cadastro aberto ou por convite? | **Aberto** | Signups públicos habilitados. Qualquer pessoa cria conta e usa a própria chave Runware (BYOK), então não há custo de geração para nós. Os rate limits de signup do Auth passam a ser a principal defesa contra abuso; sem e-mail verificado, considerar CAPTCHA (Turnstile/hCaptcha) em `/signup`. |
| 3 | Deploy alvo | **Ainda não definido** | Não bloqueia a Fase A. Bloqueia a Fase E (reupload da mídia e polling de vídeo, ver `database-plan.md` §6): decidir antes de E1. Até lá, projetar o `generate` sem depender de conexão longa (polling por `taskUUID`). |
| 4 | Supabase em nuvem ou self-hosted? | **Nuvem** | Usar o projeto hospedado; `supabase start` só para dev local. Conferir Vault e policies de Storage no plano/região escolhido (D1). |
| 5 | Migrar mocks ou começar vazio? | **Começar vazio** | Sem script de seed/migração dos dados mockados. Os mocks saem do `page.tsx` na Fase E; a UI precisa de estados vazios decentes (sem projetos, sem gerações, sem elementos). |
| 6 | Redirect URLs | **Só local por enquanto** | Site URL `http://localhost:3000`; redirect URLs `http://localhost:3000/**`. Adicionar preview e produção quando o deploy (item 3) for definido. |

Ainda em aberto (não bloqueia a Fase A):
- Deploy alvo (item 3), a decidir antes da Fase E.
- Provedor de SMTP e CAPTCHA, a decidir quando o e-mail de verificação/reset for ligado ou se houver abuso de signup.

---

## 12. Resumo das decisões

| Tema | Decisão |
|---|---|
| Autenticação | **Supabase Auth** (e-mail + senha no MVP) via `@supabase/ssr` |
| Banco | **Supabase Postgres**; schema e RLS em `database-plan.md` |
| Sessão | Cookies do `@supabase/ssr` renovados pelo `proxy.ts`; validação com `getUser()`; revogação global via `signOut({ scope: "global" })` |
| Hash de senha / rate limit | Gerenciados pelo Supabase Auth (configurar no dashboard) |
| Chave Runware | **Supabase Vault** (`secret_id`), RPCs só `service_role`, `userId` sempre de `getUser()` |
| Autorização | **RLS** (`auth.uid()`) + filtro na app em profundidade |
| Validação | Zod, schemas compartilhados entre client e server (e política de senha também no Supabase) |
| Proteção de rota | `proxy.ts` (otimista, renova sessão, inclui `/api/*` só para refresh) + DAL (`verifySession`/`requireUser`) + RLS |
| Cache Components | `use cache: private` para o perfil; sem cache de servidor para dados do usuário |
| Mídia | Bucket privado + URL assinada (ver plano de banco) |
| UI | Opção A primeiro (client-side), migração para Server Components depois |
| Ordem | Supabase + fundação → UI → proteção → BYOK (Vault) → persistência → endurecimento |
