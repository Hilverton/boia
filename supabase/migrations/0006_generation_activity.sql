-- ---------------------------------------------------------------------------
-- 0006 — Atividade da geração: baixado e visto
--
-- Acrescenta a cada geração o momento em que o usuário a baixou e o momento em
-- que a viu pela primeira vez (filtros "Baixados" e "Não vistos" da galeria).
--   downloaded_at : null até o download
--   viewed_at     : null até a geração ser aberta
--
-- Gerações que já existem contam como vistas (o backfill usa created_at);
-- só as novas começam como não vistas.
-- ---------------------------------------------------------------------------

alter table public.generations
  add column if not exists downloaded_at timestamptz,
  add column if not exists viewed_at timestamptz;

update public.generations set viewed_at = created_at where viewed_at is null;
