// Corpo cru do webhook com limite de tamanho (função sem dependências). O Stripe assina os
// bytes exatos, então o corpo não é decodificado nem reescrito antes da verificação.

export const WEBHOOK_BODY_LIMIT_BYTES = 256 * 1024;

/**
 * Lê o corpo cru até `limit` bytes. Devolve null se passar do limite (o chamador
 * responde 413). Confere Content-Length antes de ler, quando o cabeçalho existe.
 */
export async function readLimitedBody(request: Request, limit: number): Promise<Uint8Array | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > limit) return null;
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
