# Plano — Skills (receitas reutilizáveis de geração)

> Versão 1.0 · 2026-12-15 · referência visual: modal "Create skill" (screenshot "skill running hub")
> Documentos relacionados: `database-plan.md`, `runware-integration-plan.md`

---

## 1. Avaliação

### 1.1 O que a referência mostra

O modal "Create skill" tem três blocos:

| Bloco | Campos |
|-------|--------|
| Identidade | Nome (20), Resumo (30), Capa 16:9 (opcional, 10 MB) |
| Guia de uso (coluna direita) | Quando usar, Como usar, Saída esperada (200 cada), Tipo de saída (Imagem/…) |
| Conteúdo | Editor `SKILL.md` com árvore de arquivos, abas Preview/Markdown, Importar, Copiar; Materiais de exemplo (até 9 imagens); Prompt predefinido com referências `@Image1` |

Na referência, uma Skill é um "método" que o produto entrega a um agente conversacional (`SKILL.md`). O prompt predefinido e os materiais de exemplo são a parte determinística: dão ao usuário um ponto de partida que funciona.

### 1.2 O que o Palette Studio tem hoje (e o que muda a avaliação)

- **Não existe conversa nem LLM no app.** O Palette Studio é um estúdio de geração Runware (imagem/vídeo). O `SKILL.md` só tem efeito se algo o interpretar. Esse é o ponto de decisão central (seção 2).
- **"Elementos" é o molde.** Já existe uma biblioteca do usuário com o mesmo formato: tabela + imagens em bucket privado, modal de criação, grade, `@handle` no composer. Skills reaproveitam ~70% do padrão: migration, RLS, upload com validação de magic bytes, rota `/api/*`, `ElementsView`/`CreateElementModal`, menção por `@`/`/`.
- **O composer já sabe "aplicar um preset":** `pendingMention` injeta texto, anexos viram imagens de referência, `mode` troca imagem/vídeo. Aplicar uma skill é compor essas três coisas.
- **Arquivos em comum:** Skills mexem em `Sidebar.tsx` (nav), `CreateElementModal.tsx` (extrair o seletor de imagens) e `ui/alert-dialog.tsx` (confirmar exclusão).

### 1.3 Riscos

| Risco | Mitigação |
|-------|-----------|
| Escopo: copiar o editor de `SKILL.md` com árvore de arquivos, import e preview é grande e sem consumidor | Fase 1 sem editor de arquivos (decisão D1) |
| Colisão de namespaces: `@Elemento` (handle do usuário) vs `@Image1` (material da skill) | Materiais viram anexos; no apply o prompt é reescrito pelo mesmo mecanismo de `reference-plan`/`prompt-refs`. Spike na S4 |
| Upload de imagens inseguro | Reusar `parseDataUrl` (mime + magic bytes + 5 MB); generalizar `lib/elements.ts` para receber o bucket |
| Órfãos no Storage | Incluir bucket `skills` em `storage-orphans` + `cleanup-orphans.mjs` |
| Autorização | RLS dono-only + filtro `owner_id` na rota + casos novos na matriz `test:rls` |
| Custo (Fase 2, LLM) | Só com chave Runware do próprio usuário (BYOK já existe), rate limit por usuário |

---

## 2. Decisões que precisam de resposta

| # | Decisão | Recomendação |
|---|---------|--------------|
| **D1** | O que "usar uma skill" faz? **A)** preset: preenche o composer (prompt, tipo de saída, materiais) sem LLM. **B)** A + um passo de LLM que lê o `SKILL.md` e transforma o pedido do usuário em prompt final | **A na Fase 1**, B na Fase 2. A entrega valor sem depender de LLM e não bloqueia B |
| **D2** | Manter o editor `SKILL.md` + arquivos na Fase 1? | **Não.** Guardar só os campos estruturados. Coluna `content` entra na Fase 2 junto com o consumidor |
| **D3** | Visibilidade | **Privada do dono** (igual a elementos). Compartilhar por projeto fica para depois |
| **D4** | Tipos de saída | Imagem e Vídeo (os dois modos que o app tem). Áudio/3D só quando o app suportar |
| **D5** | Nome da área na UI | "Skills" (rota `/skills`), item na sidebar após "Meus elementos" |

Os limites da referência (nome 20, resumo 30) são apertados para pt-BR; usar nome 40 e resumo 120.

---

## 3. Modelo de dados (migration `0006_skills.sql`)

```sql
create type public.skill_output_type as enum ('image', 'video');

create table public.skills (
  id            uuid primary key default gen_random_uuid(),
  owner_id      uuid not null references public.users(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  summary       text not null check (char_length(summary) between 1 and 120),
  when_to_use   text check (char_length(when_to_use)   <= 200),
  how_to_use    text check (char_length(how_to_use)    <= 200),
  expected_output text check (char_length(expected_output) <= 200),
  output_type   public.skill_output_type not null default 'image',
  preset_prompt text check (char_length(preset_prompt) <= 2000),
  cover_path    text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (owner_id, name)
);

create table public.skill_materials (   -- até 9 por skill
  id           uuid primary key default gen_random_uuid(),
  skill_id     uuid not null references public.skills(id) on delete cascade,
  label        text not null,           -- nome citável no prompt ("Image1")
  storage_path text not null,
  sort_order   integer not null default 0,
  created_at   timestamptz not null default now(),
  unique (skill_id, label)
);
```

- Triggers `set_updated_at`, índice `(owner_id, created_at desc)`.
- RLS ativado nas duas tabelas; helper `owns_skill(uuid)` `SECURITY DEFINER` (mesmo padrão de `owns_element`); `revoke all` de `anon`/`authenticated` e `grant` explícito como em `elements`.
- Bucket privado `skills` (png/jpeg/webp), policies `skill_*_own` por pasta `<uid>/`. Caminho: `<uid>/<skillId>/<uuid>.<ext>`; capa em `<uid>/<skillId>/cover-<uuid>.<ext>`.
- Regenerar `database.types.ts`.

## 4. Backend

- `src/lib/skills.ts`: constantes, colunas, `toSkill()`, assinatura de URLs. Extrair de `lib/elements.ts` os helpers de imagem (`parseDataUrl`, upload com rollback, remoção, assinatura) para `lib/media-upload.ts` com o bucket como parâmetro, e fazer `elements.ts` usá-los (sem mudar comportamento; os testes atuais cobrem).
- `src/lib/skills-validation.ts` (zod, puro e testável): schema de criação/edição, `labels` únicos, máximo 9 materiais.
- Rotas, mesmo contrato das de elementos (`requireUser`, `application/json` obrigatório, `no-store`, erros em pt-BR sem vazar detalhe, `safe-log`):
  - `GET/POST /api/skills`
  - `GET/PATCH/DELETE /api/skills/[id]`
- Tipo `Skill` em `src/types/index.ts`.
- `storage-orphans` / `cleanup-orphans.mjs`: referenciar `skills.cover_path` e `skill_materials.storage_path`.

## 5. Frontend

- Rota `app/(app)/skills/page.tsx` (renderiza `StudioApp`, igual às outras). `AppTab` ganha `"skills"` em `project-routes.ts` (+ teste).
- `SkillsView`: grade de cards (capa, nome, resumo, badge de tipo), busca, criar/editar/excluir (com `AlertDialog`), botão "Usar".
- `CreateSkillModal` seguindo a referência: coluna esquerda (nome, resumo, prompt predefinido, materiais de exemplo com upload até 9), coluna direita (quando usar, como usar, saída esperada, tipo de saída, capa 16:9). Contadores `0/200`. Reaproveitar o seletor de imagens do `CreateElementModal`; extrair o que for comum em vez de duplicar 700 linhas.
- **Composer (aplicar skill):** botão "Skills" e menu por `/` (mesmo mecanismo do `@`: `findMentionQuery` generalizado ou `findSlashQuery` irmão). Ao escolher: define `prompt` = `preset_prompt`, `mode` = `output_type`, baixa os materiais como anexos, mostra um chip "Skill: X ✕" que desfaz. O usuário edita o prompt livremente antes de gerar.
- Estado vazio e erros no padrão das outras telas. UI segue o contrato de design do projeto (revisão de `ui-reviewer`).

## 6. Fases e fatias (soho)

| Fatia | Conteúdo | Depende de | Worker |
|-------|----------|------------|--------|
| **S1** | Migration 0006, RLS, bucket, tipos, casos em `test:rls` | — | implementer + security-reviewer |
| **S2** | `media-upload` extraído, `skills.ts`, validação, rotas, orphans, testes unitários | S1 | implementer + reviewer |
| **S3** | Rota/tab, `SkillsView`, `CreateSkillModal`, item na sidebar | S2 | designer → implementer + ui-reviewer |
| **S4** | Integração no composer (botão, `/`, chip, anexos, mapeamento `@ImageN`) | S2 | implementer + reviewer |

S3 e S4 rodam em paralelo (arquivos distintos, exceto `StudioApp.tsx`: S3 é dono, S4 só consome props).

Aceite da Fase 1 (cada item com comando):
1. `npm test` verde, com testes novos de validação, `project-routes` e do aplicador de skill.
2. `npm run test:rls`: usuário B não lê, altera nem apaga skill/material/objeto do usuário A.
3. `npm run lint` e `npx tsc --noEmit` limpos; `npm run build` ok.
4. Fluxo manual no navegador: criar skill com 2 materiais → aparece em `/skills` → "Usar" preenche o composer (prompt, modo, anexos) → gerar → excluir skill remove os objetos do Storage.

**Fase 2 (só se D1 = B):** coluna `content` + editor Markdown com Preview, passo de LLM (modelo de texto do catálogo Runware, chave BYOK), `generations.skill_id`, limite de uso e compartilhamento por projeto.

## 7. Fora do escopo da Fase 1

Árvore de arquivos/múltiplos `.md`, importar `SKILL.md`, LLM, compartilhamento, marketplace, áudio/3D.
