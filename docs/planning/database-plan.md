# Plano de Banco de Dados — Palette Studio (Supabase)

> Versão 2.0 · 2026-11-28
> SQL executável: `supabase/migrations/0001_initial_schema.sql`
> Documentos relacionados: `authentication-plan.md`, `runware-integration-plan.md`

---

## 0. O que mudou em relação à v1 (e ao plano de autenticação)

A v1 já tinha o nome "Supabase" no título, mas ainda carregava decisões de um stack diferente. Com a confirmação do Supabase, estes são os ajustes obrigatórios:

| Tema | Antes | Agora | Por quê |
|------|-------|-------|---------|
| Autenticação | Better Auth (tabelas `user`, `session`, `account`, `verification`, argon2, cookie próprio) | **Supabase Auth** (`auth.users`) + `@supabase/ssr` | O Supabase já resolve sessão, hash, OAuth, reset e rate limit. Manter as duas camadas duplica estado e cria dois donos da identidade. |
| Banco | Neon + Drizzle | **Supabase Postgres** + SQL migrations (Drizzle opcional) | RLS, Storage e `auth.uid()` são SQL; o client gerado pelo Supabase tipa tudo. |
| Segurança | Filtros `WHERE user_id = :uid` na aplicação | **Row Level Security** no banco + filtros na app | No Supabase, qualquer cliente (browser ou servidor com a chave `anon`) está sujeito às policies. O filtro na app passa a ser defesa em profundidade. |
| `users` | "Espelho" via trigger de insert | `public.users` = *profiles*, espelhado em insert **e update** de `auth.users`, com `SECURITY DEFINER` | Nome/avatar do provider precisam acompanhar alterações feitas no próprio Supabase Auth. |
| Chave Runware | Só no `authentication-plan.md` | Tabela `runware_credentials` + **Supabase Vault** (`secret_id`) | BYOK é parte do domínio; o Vault centraliza rotação e remove a chave mestra das envs de deploy. |
| Mídia | `image_url` "pública no Storage" | ✅ **Decidido:** buckets **privados** + `image_path` + URLs assinadas | Contradição: bucket privado não tem URL pública estável. Caminho no banco, URL gerada na leitura. |
| Vitrine | `published` + `slug` sem policy | Policies explícitas para `anon` + helper `is_project_public()` | Sem policy, `anon` não vê nada mesmo com `published = true`. |
| Independência de projeto | `project_members` com `owner` | Trigger cria a linha `owner` automaticamente + trava remoção | Uniformiza `is_project_member()` e evita projeto sem dono na tabela de membros. |
| Recursão de RLS | Não tratada | Helpers `SECURITY DEFINER` | Policy de `projects` que consulta `project_members`, que por sua vez consulta `projects`, gera recursão infinita — erro clássico no Supabase. |

> **Reconciliado (2026-12-11):** `docs/planning/authentication-plan.md` foi reescrito (v2) para Supabase Auth + Vault. Divisão: o plano de auth cobre fluxos, sessão, proteção de rotas e ordem de implementação; este documento é a fonte de verdade de schema, RLS, Storage e Vault.

---

## 1. Como o Supabase se encaixa na aplicação

```
 Browser (Next.js) ──@supabase/ssr (cookie httpOnly)──> Supabase Auth (auth.users)
        │                                                     │ trigger
        │                                                     ▼
        │                                            public.users (profiles)
        │
        ├── Server Component / Route Handler ──createClient()──> PostgREST ──> public.*
        │                                                          │  RLS com auth.uid()
        │                                                          ▼
        │                                                   Storage (storage.objects)
        │
        └── Runware proxy (Route Handler) ──chave descriptografada──> api.runware.ai
```

Regras de ouro:

1. **Nunca** usar a `service_role` key no browser ou em código client. Ela bypassa RLS.
2. A chave `anon` é pública e pode ir no bundle; a segurança vem das policies, não do segredo.
3. `auth.uid()` é a única fonte confiável de identidade. `user_id` que vem do body de uma request **nunca** é aceito para decidir permissão.
4. No servidor, usar `supabase.auth.getUser()` (valida no servidor de auth), não `getSession()` (lê apenas o cookie).
5. Toda tabela em `public` com dados de usuário: `ENABLE ROW LEVEL SECURITY`.

---

## 2. Regras de negócio mapeadas (mantidas)

| Tela | Visão global | Visão por projeto |
|------|-------------|-------------------|
| Minhas gerações | todas as gerações do usuário | gerações onde `generation.project_id = :id` |
| Meus favoritos | gerações com `is_favorite = true` | favoritas do projeto |
| Meus elementos | todos os elementos do usuário | elementos via `project_elements` |
| Duplicar elemento | — | insere linha em `project_elements` apontando ao mesmo `element_id` |

> **Decisão (2026-11-28):** manter a policy atual — apenas o autor lê suas próprias gerações. Membros do mesmo projeto **não** veem as gerações uns dos outros. Não adicionar `OR is_project_member(...)` à policy de SELECT.

---

## 3. Modelo de dados

### 3.1 Diagrama de entidades

```mermaid
erDiagram
    auth_users {
        uuid id PK
        text email
        jsonb raw_user_meta_data
    }

    users {
        uuid id PK,FK "→ auth.users"
        text email
        text name
        text avatar_url
        timestamptz created_at
        timestamptz updated_at
    }

    projects {
        uuid id PK
        uuid owner_id FK
        text name
        text cover_path
        boolean is_private
        boolean published
        text slug UK
        boolean hidden
        timestamptz created_at
        timestamptz updated_at
    }

    project_members {
        uuid id PK
        uuid project_id FK
        uuid user_id FK
        project_role role
        timestamptz joined_at
    }

    generations {
        uuid id PK
        uuid user_id FK
        uuid project_id FK
        generation_type type
        text prompt
        text negative_prompt
        text model_key
        text air
        text aspect_ratio
        text quality
        jsonb params
        generation_status status
        text task_uuid
        text image_path
        text video_path
        text image_url
        text video_url
        text dimensions
        bigint seed
        numeric cost_usd
        numeric cost_brl
        boolean is_favorite
        boolean hidden
        timestamptz created_at
        timestamptz updated_at
    }

    elements {
        uuid id PK
        uuid owner_id FK
        text name
        text version
        text handle
        text trigger_tag
        element_kind kind
        element_status status
        text description
        timestamptz created_at
        timestamptz updated_at
    }

    element_images {
        uuid id PK
        uuid element_id FK
        text storage_path
        text thumb_path
        boolean is_cover
        integer sort_order
        timestamptz created_at
    }

    project_elements {
        uuid id PK
        uuid project_id FK
        uuid element_id FK
        uuid added_by FK
        timestamptz added_at
    }

    runware_credentials {
        uuid id PK
        uuid user_id FK,UK
        uuid secret_id FK "→ vault.secrets"
        text key_hint
        credential_status status
        timestamptz last_validated_at
        numeric balance_usd
        timestamptz created_at
        timestamptz updated_at
    }

    auth_users ||--|| users : "espelha (trigger)"
    users ||--o{ projects : "é dono de"
    users ||--o{ project_members : "participa de"
    projects ||--o{ project_members : "tem membros"
    projects ||--o{ generations : "contém"
    users ||--o{ generations : "gerou"
    users ||--o{ elements : "é dono de"
    elements ||--o{ element_images : "tem imagens"
    elements ||--o{ project_elements : "está em projetos via"
    projects ||--o{ project_elements : "tem elementos via"
    users ||--o{ project_elements : "adicionou"
    users ||--|| runware_credentials : "BYOK (1:1)"
```

### 3.2 Convenções adotadas

| Convenção | Regra |
|-----------|-------|
| PK | `uuid primary key default gen_random_uuid()` (nativo no Postgres do Supabase) |
| FK para auth | `references auth.users(id) on delete cascade` — apagar o usuário apaga seus dados |
| FK interna | `references public.<tabela>(id) on delete cascade` |
| Datas | `timestamptz not null default now()`; `updated_at` via trigger `set_updated_at()` |
| Nomenclatura | `snake_case` no banco; conversão para `camelCase` na camada de acesso (os tipos atuais do app usam `imageUrl`, `createdAt`, `costBrl`) |
| Enums | `project_role`, `generation_type`, `generation_status`, `element_kind`, `element_status`, `credential_status` — viram unions TypeScript com `supabase gen types` |
| Mídia | Colunas `*_path` guardam o **caminho no Storage**; `*_url` guarda URL externa (Runware) quando o arquivo não é reenviado ao Supabase |
| `cover_path` | Substitui `cover_url`: se vazio, a view `project_summaries` deriva da primeira geração |

---

## 4. Tabelas detalhadas

### `public.users` (profiles)

Espelho de `auth.users`, mantido por trigger em `INSERT` e `UPDATE OF email, raw_user_meta_data`.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK/FK → `auth.users` | Mesmo ID do JWT (`sub`) |
| `email` | `text` UNIQUE | Pode ser nulo se o usuário entrar só por telefone |
| `name` | `text not null default ''` | `raw_user_meta_data->>'name'`, com fallback para `full_name` e para o prefixo do e-mail |
| `avatar_url` | `text` | `raw_user_meta_data->>'avatar_url'` |
| `created_at` / `updated_at` | `timestamptz` | — |

> `runware_balance_usd` **sai daqui** e passa para `runware_credentials.balance_usd` — o saldo pertence à chave, não ao perfil. Evita duas fontes de verdade.

### `public.projects`

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK | — |
| `owner_id` | `uuid` FK → `users` | Quem criou |
| `name` | `text not null` (1–120 chars) | — |
| `cover_path` | `text` | Objeto no bucket `generations` (opcional) |
| `is_private` | `bool not null default true` | Privado por padrão |
| `published` | `bool not null default false` | Publicado na Vitrine |
| `slug` | `text` UNIQUE | URL `/v/:slug`; gerado na publicação |
| `hidden` | `bool not null default false` | Projeto ocultado (não aparece na Vitrine) |
| `created_at` / `updated_at` | `timestamptz` | `updated_at` é atualizado por trigger a cada nova geração |

**Constraint:** `CHECK (NOT published OR NOT is_private)` — publicar torna o projeto necessariamente público.

### `public.project_members`

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK | — |
| `project_id` | `uuid` FK → `projects` | — |
| `user_id` | `uuid` FK → `users` | — |
| `role` | `project_role` | `owner` \| `member` |
| `joined_at` | `timestamptz` | — |

**Constraints:** `UNIQUE(project_id, user_id)`. Trigger `add_project_owner` insere a linha `owner` junto com o projeto; trigger `protect_project_owner` impede remover ou rebaixar o dono. A remoção do `owner` só é bloqueada enquanto o projeto existe, para não impedir `DELETE` de projeto/usuário em cascade.

> **Regra:** só o `owner` pode apagar o projeto, publicar na Vitrine e gerenciar membros.

### `public.generations`

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK | — |
| `user_id` | `uuid` FK → `users` | Quem gerou |
| `project_id` | `uuid` FK → `projects` | Sempre preenchido (cria "Novo projeto" se nada selecionado) |
| `type` | `generation_type` | `image` \| `video` |
| `prompt` / `negative_prompt` | `text` | — |
| `model_key` | `text` | ID interno/catálogo |
| `air` | `text` | AIR tag (`google:nano-banana@2.1`) |
| `aspect_ratio` | `text` | `1:1`, `16:9`… (hint, não imposição) |
| `quality` | `text` | Rótulo do modelo (`1K`, `1.5K`, `768p`…). **Não é enum**: a Runware define as opções por modelo |
| `params` | `jsonb` | Modo, duração, resolução e `settings` enviados à Runware; permite reproduzir/refazer a geração |
| `status` | `generation_status` | `generating` \| `ready` \| `failed` |
| `task_uuid` | `text` | `taskUUID` da Runware, para `getResponse` |
| `image_path` / `video_path` | `text` | **Fonte canônica**: caminho no bucket privado `generations` |
| `image_url` / `video_url` | `text` | URL externa da Runware, usada só como fallback até o reupload terminar |
| `media_synced` | `bool default false` | `true` quando a mídia canônica já está no Storage; guia o job de limpeza |
| `dimensions` | `text` | Ex.: `1376x768` |
| `seed` | `bigint` | — |
| `cost_usd` | `numeric(12,6)` | Custo real via `includeCost` |
| `cost_brl` | `numeric(12,2)` | — |
| `is_favorite` / `hidden` | `bool` | Favorito / "Gerações negadas" |
| `created_at` / `updated_at` | `timestamptz` | — |

**Constraints:** `image_path`/`video_path` devem começar com `<user_id>/` (impede apontar para o objeto de outro usuário e expô-lo pela policy da Vitrine).

**Índices:** `(user_id, created_at desc)`, `(project_id, created_at desc)`, parcial `(user_id, created_at desc) WHERE is_favorite`, parcial em `task_uuid`.

### `public.elements`

O elemento pertence ao **usuário**, nunca ao projeto — a duplicação é só uma linha na pivô.

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK | — |
| `owner_id` | `uuid` FK → `users` | — |
| `name` | `text` | Ex.: "Beto" |
| `version` | `text default '01'` | Nova versão = novo elemento (`02`) |
| `handle` | `text` | `beto01` |
| `trigger_tag` | `text` | `@beto01` (campo que faltava na v1 e existe no `ElementTag`) |
| `kind` | `element_kind` | `personagem` \| `local` \| `adereco` |
| `status` | `element_status` | `Sem status` \| `andamento` \| `aprovado` |
| `description` | `text` | Descrição enviada ao modelo |
| `created_at` / `updated_at` | `timestamptz` | — |

**Constraint:** `UNIQUE(owner_id, handle)`.

### `public.element_images`

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK | — |
| `element_id` | `uuid` FK → `elements` | — |
| `storage_path` / `thumb_path` | `text` | Objetos no bucket `elements` |
| `is_cover` | `bool` | — |
| `sort_order` | `integer default 0` | — |
| `created_at` | `timestamptz` | — |

**Constraint:** índice único parcial `WHERE is_cover` — só uma capa por elemento.

### `public.project_elements` (pivô)

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK | — |
| `project_id` | `uuid` FK → `projects` | — |
| `element_id` | `uuid` FK → `elements` | — |
| `added_by` | `uuid` FK → `users` | — |
| `added_at` | `timestamptz` | — |

**Constraint:** `UNIQUE(project_id, element_id)`.

> **Correção de segurança:** a v1 dizia "membro do projeto pode inserir". Na prática, só faz sentido um membro adicionar um elemento que **possui** — senão ele referencia o elemento privado de outro usuário. A policy de INSERT exige `is_project_member(project_id) AND owns_element(element_id)`.

### `public.runware_credentials` (novo)

| Coluna | Tipo | Descrição |
|--------|------|-----------|
| `id` | `uuid` PK | — |
| `user_id` | `uuid` FK → `users`, **UNIQUE** | 1:1 com o usuário (BYOK) |
| `secret_id` | `uuid` FK → `vault.secrets`, UNIQUE | Segredo no Vault; a tabela nunca guarda a chave |
| `key_hint` | `text` | Últimos 4 chars para o UI (`...a3f9`) |
| `status` | `credential_status` | `active` \| `invalid` \| `disabled` |
| `last_validated_at` | `timestamptz` | Última validação contra a Runware |
| `balance_usd` | `numeric(14,6)` | Saldo em cache (atualizado por `accountManagement/getDetails`) |
| `created_at` / `updated_at` | `timestamptz` | — |

> ✅ **Decidido: Supabase Vault.** O servidor grava via `public.save_runware_key(user_id, key, hint)` (que chama `vault.create_secret`/`update_secret`) e lê via `public.read_runware_key(user_id)` — ambas `SECURITY DEFINER` e com `EXECUTE` concedido **apenas a `service_role`**. O browser nunca chama essas funções e nunca recebe a chave. A rotação é `vault.update_secret` no mesmo `secret_id`, sem migrar dados. A tabela é somente-leitura para `authenticated` (RLS por dono). Pré-requisito: Vault habilitado no projeto e assinaturas conferidas na versão instalada.

---

## 5. Row Level Security

### 5.1 Helpers `SECURITY DEFINER` (quebram a recursão)

| Função | Retorno | Uso |
|--------|---------|-----|
| `is_project_owner(p_project_id)` | `boolean` | dono direto |
| `is_project_member(p_project_id)` | `boolean` | dono **ou** linha em `project_members` |
| `is_project_public(p_project_id)` | `boolean` | `published AND NOT is_private AND NOT hidden` |
| `owns_element(p_element_id)` | `boolean` | dono do elemento |
| `can_see_element(p_element_id)` | `boolean` | dono, ou elemento em projeto do usuário, ou em projeto público |
| `shares_project_with(p_user_id)` | `boolean` | outro usuário com projeto em comum |

Todas com `SECURITY DEFINER SET search_path = public` e `STABLE`. **Não** usar `SECURITY INVOKER`, senão a policy da tabela chamada entra em recursão.

### 5.2 Matriz de policies

| Tabela | SELECT | INSERT | UPDATE | DELETE |
|--------|--------|--------|--------|--------|
| `users` | self, ou membro com projeto em comum, ou autor de projeto público (`anon`) | via trigger de auth | self (`id = auth.uid()`) | via cascade de `auth.users` |
| `projects` | dono, membro **ou** público | `owner_id = auth.uid()` | dono (com `WITH CHECK` preservando `owner_id`) | dono |
| `project_members` | membro/dono do projeto | dono do projeto (`WITH CHECK`) | dono | dono; trigger protege a linha `owner` |
| `generations` | `user_id = auth.uid()` **ou** geração em projeto público e não oculta | `user_id = auth.uid()` e membro do projeto | autor | autor |
| `elements` | `can_see_element(id)` | `owner_id = auth.uid()` | dono | dono |
| `element_images` | `can_see_element(element_id)` | `owns_element(element_id)` | dono | dono |
| `project_elements` | membro/dono, dono do elemento ou projeto público | membro **e** dono do elemento | — | membro e (dono do elemento ou `added_by = auth.uid()`) |
| `runware_credentials` | `user_id = auth.uid()` | via RPC `save_runware_key` (service_role) | via RPC | via RPC (trigger apaga o segredo no Vault) |

### 5.3 Cuidados específicos do Supabase

- `auth.uid()` retorna `NULL` para `anon` → as policies com `= auth.uid()` negam automaticamente.
- `FOR UPDATE` SEMPRE com `WITH CHECK`, senão o usuário muda `owner_id`/`user_id` e "transfere" o registro.
- `REVOKE ALL ON public.runware_credentials FROM anon`; `authenticated` tem **apenas SELECT** (escrita via RPC com `service_role`).
- **Grants por coluna:** o Supabase concede `ALL` por padrão; a migration revoga tudo e concede o mínimo. `anon` lê de `users` só `id, name, avatar_url` (sem e-mail) e de `generations` só colunas públicas (sem custo, seed, `task_uuid`, `user_id`, URLs da Runware). `authenticated` só atualiza `users.name/avatar_url`. Consequência: **não usar `select *`** em `users` (como `anon`), `generations` (como `anon`) e `runware_credentials` — listar colunas.
- Membros de um mesmo projeto veem só nome e avatar uns dos outros, pela view `project_member_profiles` (migration `0003`). A policy `users_select_shared_project` foi removida: o e-mail nunca é exposto a co-membros.
- `service_role` bypassa RLS **por design** — usar só no servidor Next.js e em jobs de manutenção. É obrigatório para os RPCs do Vault.
- As funções `save_runware_key` e `read_runware_key` recebem o `user_id` **do servidor**, depois de `supabase.auth.getUser()` — nunca do body da request.
- Realtime: se alguma tabela for publicada em `supabase_realtime`, as policies de SELECT continuam valendo. Publicar somente `projects`, `generations` e `project_elements`.

---

## 6. Supabase Storage

| Bucket | Acesso | Conteúdo | Limite |
|--------|--------|----------|--------|
| `generations` | Privado | Imagens e vídeos gerados | 50 MB |
| `elements` | Privado | Fotos de referência | 10 MB |
| `avatars` | Público | Fotos de perfil | 5 MB |

**Convenção de path:** `<user_id>/<uuid>.<ext>` — o primeiro segmento é sempre o dono. As policies usam `(storage.foldername(name))[1] = auth.uid()::text`.

- **Leitura privada:** `createSignedUrl(path, 3600)` no servidor, ou policy de SELECT para o dono.
- **Vitrine:** policy `gen_public_vitrine_read` cruza `storage.objects.name` com `generations.image_path` **ou `video_path`** de projetos publicados — assim o cliente `anon` consegue exibir as mídias sem vazar os privados.
- **Avatares:** bucket público; escrita só no próprio diretório.
- ✅ **Mídia da Runware — decidido: opção B.** O Route Handler baixa o `imageURL`/`videoURL` retornado pela Runware, reenvia ao bucket privado e grava `image_path`/`video_path` com `media_synced = true`. `image_url`/`video_url` ficam apenas como fallback transitório enquanto o upload não termina. Imagens: reupload síncrono no `POST /api/runware/generate`. Vídeo: manter a URL externa até o reupload assíncrono (ou até a publicação na Vitrine), para não estourar timeout em serverless. Usar stream, nunca carregar o arquivo inteiro em memória.
- **Limpeza:** apagar uma linha **não** apaga o objeto do Storage. Prever job/Edge Function que remove órfãos, usando `image_path`/`storage_path`/`thumb_path` como fonte e o índice parcial `generations_pending_upload_idx` para acompanhar os pendentes.

---

## 7. Consultas-chave (client Supabase)

As policies filtram automaticamente; os filtros explícitos continuam como defesa em profundidade e clareza de intenção.

```ts
// "Minhas gerações" (global) — RLS já restringe ao auth.uid()
const { data } = await supabase
  .from("generations")
  .select("*")
  .order("created_at", { ascending: false });

// Por projeto
const { data } = await supabase
  .from("generations")
  .select("*")
  .eq("project_id", projectId)
  .order("created_at", { ascending: false });

// Favoritos (global)
const { data } = await supabase
  .from("generations")
  .select("*")
  .eq("is_favorite", true)
  .order("created_at", { ascending: false });

// Meus elementos (global) — imagens incluídas; RLS já filtra por owner_id
const { data } = await supabase
  .from("elements")
  .select("*, element_images!left(storage_path, thumb_path, is_cover, sort_order)")
  .order("updated_at", { ascending: false });

// Meus elementos (por projeto)
const { data } = await supabase
  .from("project_elements")
  .select("added_at, elements(*, element_images(storage_path))")
  .eq("project_id", projectId)
  .order("added_at", { ascending: false });

// Duplicar elemento — uma linha, sem copiar o elemento
const { error } = await supabase
  .from("project_elements")
  .upsert(
    { project_id: novoProjectId, element_id: elementId, added_by: userId },
    { onConflict: "project_id,element_id", ignoreDuplicates: true },
  );

// Vitrine (anon) — policy is_project_public faz o filtro; a view traz as contagens
const { data } = await supabase
  .from("project_summaries")
  .select("id, name, slug, effective_cover_path, generation_count, element_count")
  .eq("published", true)
  .eq("slug", slug)
  .single();

// Mídia privada — URL assinada gerada no servidor (TTL 1h)
const { data: signed } = await supabaseServer.storage
  .from("generations")
  .createSignedUrl(generation.image_path!, 3600);

// BYOK — RPCs do Vault com service_role, userId vindo de getUser()
const { data: key } = await supabaseAdmin.rpc("read_runware_key", { p_user_id: userId });
const { data: secretId } = await supabaseAdmin.rpc("save_runware_key", {
  p_user_id: userId,
  p_key: keyFromForm,
  p_key_hint: keyFromForm.slice(-4),
});
```

> `supabaseAdmin` (service_role) existe só no servidor. Nunca chamar `read_runware_key` a partir de um Client Component.

Para contagens (`itemsCount` no `ProjectItem` atual) usar a view `public.project_summaries` com `security_invoker = true` — ela respeita as mesmas policies.

---

## 8. Integração com Next.js 16

| Item | Definição |
|------|-----------|
| Pacotes | `@supabase/supabase-js`, `@supabase/ssr` (remover do escopo: `better-auth`, `drizzle-orm`, `postgres`, `@node-rs/argon2`) |
| Env | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SERVICE_ROLE_KEY` (servidor; obrigatório para os RPCs do Vault). `RUNWARE_ENCRYPTION_KEY` **não é mais necessária**. |
| `src/lib/supabase/server.ts` | `createServerClient` com `cookies()` de `next/headers` (dentro de `<Suspense>` por causa do Cache Components) |
| `src/lib/supabase/client.ts` | `createBrowserClient` para componentes client |
| `src/lib/supabase/proxy.ts` | `updateSession` — renova o cookie; chamado por `src/proxy.ts` (o `middleware.ts` está deprecado no Next 16) |
| DAL | `verifySession()` → `supabase.auth.getUser()`; `redirect('/login')` se ausente. Continua sendo a barreira real, o proxy é só otimista |
| Tipos | `npx supabase gen types typescript --linked > src/types/database.types.ts`; criar `type Db = Database` e adaptar `GenerationItem`/`ProjectItem`/`ElementTag` (snake_case → camelCase) |
| Migrations | `supabase/migrations/0001_initial_schema.sql`; dev local com `supabase start` + `supabase db reset` |
| Cache Components | `use cache: private` para sessão; `use cache` + `cacheTag(userId)` para dados do usuário. Nunca colocar e-mail/chave em `cacheTag` |

> O projeto de autenticação ainda é client-side (`page.tsx` com `useState`). A migração para o banco continua na Fase E daquele plano; o contrato de dados acima é o destino final.

---

## 9. Triggers e manutenção

| Trigger | Quando | Efeito |
|---------|--------|--------|
| `handle_auth_user` | `AFTER INSERT` ou `UPDATE OF email, raw_user_meta_data` em `auth.users` | Upsert em `public.users` |
| `set_updated_at` | `BEFORE UPDATE` em todas as tabelas com `updated_at` | `NEW.updated_at = now()` |
| `add_project_owner` | `AFTER INSERT` em `projects` | Insere `project_members(role = 'owner')` |
| `protect_project_owner` | `BEFORE UPDATE/DELETE` em `project_members` | Impede remover/rebaixar o dono |
| `touch_project_on_generation` | `AFTER INSERT` em `generations` | Atualiza `projects.updated_at` |

---

## 10. Decisões registradas

1. **Membros veem gerações uns dos outros?** ✅ **Não.** Policy de SELECT mantida com `user_id = auth.uid()` — ver §10.1.
2. **Mídia da Runware:** ✅ **Opção B** — reenviar ao bucket privado; `image_path`/`video_path` são a fonte canônica — ver §10.2.
3. **Chave Runware:** ✅ **Supabase Vault** — `secret_id` na tabela, RPCs restritos a `service_role` — ver §10.3.
4. **`is_private` + `published`:** mantidas as duas colunas com `CHECK (NOT published OR NOT is_private)`, para casar com `ProjectItem.isPrivate` da UI.
5. **Limpeza de Storage órfão:** Edge Function agendada vs. job manual. *(em aberto)*
6. **Atualizar o corpo de `authentication-plan.md`** para Supabase — ✅ feito (v2, 2026-12-11).

### 10.1 Decisão 1 — visibilidade das gerações

A policy de SELECT de `generations` continua `user_id = auth.uid()`, sem cláusula `OR is_project_member(...)`. Mesmo dentro de um projeto compartilhado, cada membro vê apenas as próprias gerações. A exceção é a Vitrine: gerações não ocultas de projetos publicados ficam visíveis para `anon` via `is_project_public(project_id)`.

### 10.2 Decisão 2 — mídia da Runware

A API devolve `imageURL`/`videoURL` hospedados pela Runware. Guardar só essa URL quebra o modelo de privacidade: ela não passa pelo RLS, vaza por histórico/referrer/log e para de funcionar se a Runware mudar ou expurgar o arquivo. Com o reenvio ao bucket privado `generations`, passam a valer RLS, URLs assinadas com expiração, controle de retenção/backup e a policy da Vitrine (que cruza `storage.objects.name` com `generations.image_path`). O custo é latência no generate, storage/egress e risco de timeout em vídeo grande no serverless.

Fluxo adotado: gravar a linha com `image_url`/`video_url` como fallback e `media_synced = false`; baixar no servidor com stream; reenviar ao Storage; preencher `image_path`/`video_path` e marcar `media_synced = true`. Imagens de forma síncrona na própria rota de geração; vídeo de forma assíncrona (ou só na publicação na Vitrine). O fallback garante que uma geração já paga não seja perdida se o upload falhar. Atenção ao job de limpeza de órfãos no Storage.

### 10.3 Decisão 3 — Supabase Vault

A chave do usuário nunca vai para o browser nem fica em texto plano nas tabelas. A tabela `runware_credentials` guarda apenas `secret_id`, `key_hint`, `status`, `last_validated_at` e `balance_usd`. Os RPCs `save_runware_key` e `read_runware_key` são `SECURITY DEFINER` com `EXECUTE` concedido somente a `service_role`; o servidor obtém o `userId` de `supabase.auth.getUser()` antes de chamá-los. A rotação é `vault.update_secret(secret_id, nova_chave)` — o mesmo ID, sem migração de dados — e a remoção da credencial dispara um trigger que apaga o segredo do Vault.

Caveat: o plaintext continua aparecendo na memória do Next.js no momento da chamada à Runware; o Vault resolve gestão e rotação de segredo, não a confidencialidade em runtime. CSP, ausência de logs da chave e proteção da `service_role` continuam obrigatórios. Confirmar disponibilidade do Vault no plano/região e no Supabase local, além das assinaturas exatas das funções `vault.*`.

---

### 10.4 Decisões de 2026-12-11

- **Custo só em USD no MVP.** `cost_brl` permanece na tabela, mas fica `NULL`; a UI exibe USD. Conversão para BRL fica para depois (definir fonte da taxa).
- **E-mail entre co-membros de projeto:** decidido em 2026-12-15 que co-membros veem só nome e avatar (view `project_member_profiles`, migration `0003`); o e-mail não é exposto.
- **Retomada de geração:** a linha em `generations` nasce `generating` com `task_uuid`; a rota `/api/generations/[id]/status` conclui (ver `authentication-plan.md` §6.5.1).
- **Projeto padrão:** `generate` sem `projectId` cria um "Novo projeto" (`project_id` continua `NOT NULL`).

## 11. Resumo das decisões

| Decisão | Justificativa |
|---------|---------------|
| Supabase Auth como única fonte de identidade | Evita dois sistemas de sessão; `auth.uid()` alimenta o RLS |
| `public.users` como profiles espelhados | Dados extras do domínio sem mexer em `auth.users` |
| RLS em todas as tabelas + helpers `SECURITY DEFINER` | Segurança no banco e sem recursão de policies |
| `element` pertence ao usuário; `project_elements` é a pivô | Duplicar = 1 INSERT, sem copiar dados |
| `generation.project_id` obrigatório | Toda geração fica em um projeto |
| `hidden` em `generations` | "Gerações negadas" sem deletar dado |
| `slug` em `projects` | URLs públicas `/v/:slug` com policy para `anon` |
| Buckets privados + `*_path` + signed URLs | Bucket privado não tem URL pública estável |
| `runware_credentials` + Supabase Vault (`secret_id`) | BYOK com rotação no Vault e sem chave mestra nas envs |
| Mídia gerada no bucket privado + URLs assinadas | RLS vale também para as mídias; Vitrine controlada por policy |
| View `project_summaries` | `itemsCount` da UI sem desnormalizar |
