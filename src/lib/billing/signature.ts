// Assinatura do webhook da Kiwify (docs: api-reference/webhooks/receiving).
//
// `signature` é HMAC-SHA1 em hexadecimal minúsculo (40 caracteres) do corpo
// cru da requisição, com o token do webhook como chave. Não há data nem ID de
// entrega: a assinatura prova a origem e a integridade do corpo, não protege
// contra replay (isso é papel da deduplicação em billing_events).

import { createHmac, timingSafeEqual } from "node:crypto";

const SIGNATURE_PATTERN = /^[0-9a-f]{40}$/;

/** HMAC-SHA1 hex do corpo cru. Não valida nada: use verifySignature. */
export function computeSignature(token: string, rawBody: Uint8Array): string {
  return createHmac("sha1", token).update(rawBody).digest("hex");
}

/**
 * Confere a assinatura em tempo constante. Token vazio ou ausente, assinatura
 * ausente ou fora do formato (40 hex minúsculos) recusam sem calcular nada.
 */
export function verifySignature(args: {
  token: string | undefined | null;
  rawBody: Uint8Array;
  signature: string | undefined | null;
}): boolean {
  const { token, rawBody, signature } = args;
  if (!token || !signature) return false;
  if (!SIGNATURE_PATTERN.test(signature)) return false;

  const expected = Buffer.from(computeSignature(token, rawBody), "hex");
  const received = Buffer.from(signature, "hex");
  return received.length === expected.length && timingSafeEqual(received, expected);
}
