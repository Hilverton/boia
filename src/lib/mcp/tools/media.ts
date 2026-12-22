import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod";

import { downloadPublicMedia } from "../../media-import.ts";
import { uploadRejection } from "../../media-import-pure.ts";
import { rateLimit } from "../../rate-limit.ts";
import { logError } from "../../safe-log.ts";
import {
  createUpload,
  MAX_UPLOAD_LABEL_LENGTH,
  normalizeUploadLabel,
  validateUploadBytes,
} from "../../uploads.ts";
import {
  cleanUploadLabel,
  deriveUploadTicketKey,
  publicOrigin,
  signUploadTicket,
  UPLOAD_TICKET_TTL_S,
  uploadCommand,
} from "../../upload-ticket.ts";
import type { McpContext } from "../types.ts";

import { errorResult, okResult, WRITE } from "./_shared.ts";

/** `import_media` baixa um link público: escreve um upload novo e fala com a internet. */
const IMPORT_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: true,
};

const IMPORT_RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;

/** Ferramentas de mídia: `import_media` (link público) e `create_upload` (envio por curl). */
export function registerMediaTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "import_media",
    {
      title: "Importar mídia por link",
      description:
        "Baixa uma imagem, vídeo ou áudio de um link público e salva como upload do usuário. Aceita só https na porta 443, sem usuário e senha; endereços privados ou internos são recusados. Limite de 25 MB e 30 s. Devolve assetId, kind e label; o arquivo aparece em list_assets com scope \"uploads\".",
      inputSchema: {
        url: z.string().max(2048),
        label: z.string().max(MAX_UPLOAD_LABEL_LENGTH).optional(),
      },
      annotations: IMPORT_ANNOTATIONS,
    },
    async ({ url, label }) => {
      const limited = rateLimit({
        key: `mcp-import:${ctx.userId}`,
        limit: IMPORT_RATE_LIMIT,
        windowMs: RATE_WINDOW_MS,
      });
      if (!limited.ok) {
        return errorResult("Muitas importações em pouco tempo. Tente novamente em instantes.");
      }

      const download = await downloadPublicMedia(url);
      if (!download.ok) return errorResult(download.message);

      const checked = validateUploadBytes(download.bytes);
      if (!checked.ok) return errorResult(uploadRejection(checked.reason).message);

      try {
        const row = await createUpload(ctx.userId, {
          kind: checked.kind,
          file: checked.file,
          label: normalizeUploadLabel(label, checked.kind),
          durationSeconds: null,
        });
        return okResult({ assetId: row.id, kind: row.kind, label: row.label });
      } catch (error) {
        logError("mcp import_media: save failed", error);
        return errorResult("Não foi possível salvar o arquivo.");
      }
    },
  );

  server.registerTool(
    "create_upload",
    {
      title: "Criar envio de arquivo",
      description:
        "Gera um comando curl para enviar um arquivo local aos uploads do usuário. O link vale 600 s e serve para um único envio. Troque <ARQUIVO> pelo caminho do arquivo. Devolve assetId (o mesmo id que o upload terá em list_assets), command e expiresInSeconds. filename é só o rótulo do upload.",
      inputSchema: {
        filename: z.string().max(255).optional(),
      },
      annotations: WRITE,
    },
    async ({ filename }) => {
      const key = deriveUploadTicketKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (!key) {
        logError("mcp create_upload: ticket key unavailable", new Error("chave de ticket ausente"));
        return errorResult("Envio por link indisponível no momento.");
      }
      const origin = publicOrigin(process.env.NEXT_PUBLIC_SITE_URL || ctx.origin);
      if (origin === null) {
        logError("mcp create_upload: public origin unavailable", new Error("origem pública ausente ou inválida"));
        return errorResult("Envio por link indisponível no momento.");
      }

      const uploadId = crypto.randomUUID();
      const exp = Math.floor(Date.now() / 1000) + UPLOAD_TICKET_TTL_S;
      const ticket = signUploadTicket(
        { userId: ctx.userId, uploadId, label: cleanUploadLabel(filename), exp },
        key,
      );
      return okResult({
        assetId: uploadId,
        command: uploadCommand(origin, ticket),
        expiresInSeconds: UPLOAD_TICKET_TTL_S,
      });
    },
  );
}
