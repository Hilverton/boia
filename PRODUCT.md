# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Usuário principal: quem produz vídeos, filmes e narrativas com IA e precisa que personagens, locações e objetos se mantenham consistentes de uma geração para outra. O trabalho é gerar imagens e vídeos, reaproveitar referências e organizar a produção por projeto.

## Product Purpose

Palette Studio é um estúdio de imagem e vídeo com IA com assinatura, em que cada usuário usa a própria chave da Runware. A assinatura paga o acesso ao Palette Studio; cada geração é cobrada à parte, direto na conta Runware do usuário. Existe para que uma produção narrativa seja feita com consistência, organizada em projetos e pagando o custo real de cada geração.

## Positioning

A combinação de quatro coisas:

- **Consistência:** Elementos (personagens, locações, objetos) citáveis com `@` no prompt.
- **Receitas:** Skills reutilizáveis, com prompt, materiais de exemplo e guia de uso, para repetir um resultado.
- **Trabalho em projetos:** projetos compartilháveis e galeria para organizar a produção.
- **Preço real (BYOK):** a cobrança das gerações vai direto para a conta Runware do usuário, sem créditos intermediários. A assinatura do estúdio é separada.

## Operating Context

- Áreas do app: início, projetos, galeria, favoritos, elementos, skills, ajuda/preços e histórico de pagamentos, além de login, cadastro e a página pública de apresentação (`/`; o app fica em `/app`).
- O composer é onde o trabalho acontece: modelo, proporção, resolução, referências (imagem, vídeo, áudio), primeiro e último quadro, menções a elementos e aplicação de skills.
- Referências vêm de uploads, elementos, gerações anteriores e curtidos.
- Elementos têm status de produção: sem status, em andamento, aprovado, precisa de revisão, rejeitado.

## Capabilities and Constraints

- Geração de imagem e vídeo pela API Runware, com catálogo de modelos e preços vindos da própria Runware. O usuário precisa de uma chave Runware.
- Assinaturas pelo Stripe, em dois planos: Essencial (até 3 projetos e 15 elementos) e Completo (sem esses limites, com skills e compartilhamento). Gerar e criar exigem um plano ativo. O bloqueio só vale com `BILLING_ENFORCEMENT=on`.
- Contas e dados no Supabase (Auth, Postgres com RLS, Vault para a chave). Arquivos (imagens, vídeos, áudios, materiais) no Cloudflare R2: bucket privado, acesso só pelo servidor, com URLs assinadas.
- Next.js 16 com Cache Components; ver `AGENTS.md` antes de escrever código.
- Interface em português do Brasil (padrão), inglês (`en-US`) e espanhol (`es-ES`), com tradução em `src/i18n/`. A landing (`/`) ainda tem o texto fixo em pt-BR.
- A tela de ajuda anuncia WaveSpeed como "Em breve"; não há integração registrada.

## Brand Commitments

- Nome: Palette Studio.
- Assinatura em uso no título da página: "gere mais, gaste menos".
- Logotipos em `public/brand/web/` (`primary-logo.png`, `stacked-logo.png`, `wordmark.png`, `brandmark.png`).
- O Boia.space foi ponto de partida e é só referência interna: o Palette Studio tem identidade própria e não precisa se parecer com ele.

## Evidence on Hand

- Ilustrações de abertura em `public/hero/`.
- Planos técnicos em `docs/planning/` e runbook em `docs/runbook-secrets.md`.
- Preços reais dos modelos são exibidos a partir da Runware.
- Não há no repositório depoimentos, métricas de uso, estudos de caso ou benchmarks. Não inventar.

## Product Principles

1. Consistência da produção vem primeiro: o que o usuário criou (elementos, referências, skills) deve ser fácil de reaproveitar.
2. O custo é transparente: mostrar o preço real, nunca um número inventado ou aproximado como se fosse exato.
3. O projeto é a unidade de trabalho: gerações e materiais devem continuar encontráveis e compartilháveis.
4. A chave e o conteúdo são do usuário: nenhum atalho que exponha um ou outro.
5. Texto novo de interface nasce preparado para tradução.

## Accessibility & Inclusion

- Meta: WCAG 2.2 AA (contraste, teclado, foco visível, redução de movimento).
- Interface disponível em pt-BR, en-US e es-ES.
