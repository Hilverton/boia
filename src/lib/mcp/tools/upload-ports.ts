// Portas reais do envio por link: a tabela `uploads` no Supabase e os objetos no R2. Carregadas sob
// demanda, como em `uploads.ts`, para que os módulos puros rodem em `node --test` sem ambiente.

import { createUpload, UPLOAD_COLUMNS, UPLOADS_BUCKET, type UploadRow } from "../../uploads.ts";

import type { UploadPorts } from "./upload-complete.ts";

/** O bucket `uploads` no R2, carregado sob demanda: as credenciais só existem no servidor. */
async function uploadObjects() {
  const { objectStorage } = await import("../../object-storage.ts");
  return objectStorage.from(UPLOADS_BUCKET);
}

export const liveUploadPorts: UploadPorts = {
  async findUpload(userId, uploadId) {
    const { createAdminClient } = await import("../../supabase/admin.ts");
    const { data, error } = await createAdminClient()
      .from("uploads")
      .select(UPLOAD_COLUMNS)
      .eq("id", uploadId)
      .eq("owner_id", userId)
      .maybeSingle();
    if (error) throw error;
    return (data as UploadRow | null) ?? null;
  },

  saveUpload: createUpload,

  async signPending(path, sizeBytes, expiresIn) {
    const { data, error } = await (await uploadObjects()).createSignedUploadUrl(path, { sizeBytes, expiresIn });
    if (error || !data) throw error ?? new Error("signed upload url unavailable");
    return data.signedUrl;
  },

  async headPending(path) {
    const { data, error } = await (await uploadObjects()).head(path);
    if (error) throw error;
    return data?.size ?? null;
  },

  async readPending(path) {
    const { data, error } = await (await uploadObjects()).download(path);
    if (error || !data) throw error ?? new Error("pending upload unavailable");
    return new Uint8Array(await data.arrayBuffer());
  },

  async removePending(path) {
    const { error } = await (await uploadObjects()).remove([path]);
    if (error) throw error;
  },
};
