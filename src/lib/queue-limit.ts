// Limite de gerações em andamento por usuário. Função pura, sem I/O e sem alias, para rodar em
// `node --test`. As rotas de geração contam as linhas `generating` do usuário e perguntam aqui.

/** Gerações em andamento que um usuário pode ter ao mesmo tempo, por tipo. */
export const MAX_RUNNING = { image: 10, video: 4 } as const;

/**
 * Linhas `generating` mais velhas que isto são geração expirada que ninguém consultou: não contam
 * para o limite, para que não travem o usuário.
 */
export const QUEUE_WINDOW_MS = 30 * 60 * 1000;

/**
 * Mensagem de fila cheia, ou null quando `requested` novas gerações cabem no teto com as `running`
 * que já estão em andamento.
 */
export function queueFullMessage(
  type: "image" | "video",
  running: number,
  requested: number,
): string | null {
  const max = MAX_RUNNING[type];
  if (running + requested <= max) return null;
  const noun = type === "image" ? "imagens" : "vídeos";
  return `Fila cheia: no máximo ${max} ${noun} em geração ao mesmo tempo (${running} em andamento). Aguarde terminar.`;
}
