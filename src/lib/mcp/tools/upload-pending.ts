// Chave provisória do envio por link. O arquivo chega aqui pela URL assinada e só vira upload depois
// que `complete_upload` confere os bytes. A chave sai do servidor (userId e uploadId do ticket), nunca
// do cliente. Na R2 a chave completa é `uploads/pending/<userId>/<uploadId>`: o dono deve expirar o
// prefixo `uploads/pending/` por regra de lifecycle.

/** Prefixo dos provisórios dentro do bucket lógico `uploads` (a chave R2 começa em `uploads/pending/`). */
export const PENDING_PREFIX = "pending";

/** Caminho do provisório dentro do bucket `uploads`. Os dois ids já são UUID validados pelo ticket. */
export function pendingUploadPath(userId: string, uploadId: string): string {
  return `${PENDING_PREFIX}/${userId}/${uploadId}`;
}
