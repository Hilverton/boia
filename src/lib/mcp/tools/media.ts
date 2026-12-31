import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import * as z from "zod";

import { downloadPublicMedia } from "../../media-import.ts";
import { MAX_UPLOAD_BYTES, uploadRejection } from "../../media-import-pure.ts";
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
  signUploadTicket,
  UPLOAD_TICKET_TTL_S,
  uploadCommand,
} from "../../upload-ticket.ts";
import type { McpContext } from "../types.ts";

import { errorResult, okResult, WRITE } from "./_shared.ts";
import { completeUpload, type UploadPorts } from "./upload-complete.ts";
import { pendingUploadPath } from "./upload-pending.ts";
import { liveUploadPorts } from "./upload-ports.ts";

/** `import_media` baixa um link público: escreve um upload novo e fala com a internet. */
const IMPORT_ANNOTATIONS: ToolAnnotations = {
  readOnlyHint: false,
  destructiveHint: false,
  openWorldHint: true,
};

const IMPORT_RATE_LIMIT = 10;
/** Envios por usuário e por minuto em cada ferramenta de envio: `create_upload` e `complete_upload` têm contadores separados. */
const UPLOAD_RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;
const UNAVAILABLE = "Envio por link indisponível no momento.";
const UPLOAD_LIMITED = "Muitos envios em pouco tempo. Tente novamente em instantes.";
/** Teto do ticket que `complete_upload` aceita: no pior caso (rótulo de 200 letras em UTF-8) passa de 1,3 mil. */
const TICKET_MAX_CHARS = 2048;

/**
 * Ferramentas de mídia: `import_media` (link público) e o envio por link, em duas etapas:
 * `create_upload` reserva o envio e devolve um curl para a URL assinada do R2; `complete_upload`
 * confere o arquivo que chegou e o grava. `ports` liga as duas ao Supabase e ao R2 (os testes trocam).
 */
export function registerMediaTools(
  server: McpServer,
  ctx: McpContext,
  ports: UploadPorts = liveUploadPorts,
): void {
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
        "Reserva um envio de arquivo local aos uploads do usuário e gera um comando curl que o envia direto ao armazenamento, sem passar pelo servidor. Informe sizeBytes com o tamanho exato do arquivo em bytes (1 até 25 MB): o armazenamento recusa qualquer outro tamanho. Troque <ARQUIVO> pelo caminho do arquivo no comando. Depois do curl, chame complete_upload com o ticket. No Windows PowerShell, use curl.exe no lugar de curl no comando: ali curl é alias de outro comando. O link vale 600 s. Devolve assetId (o mesmo id que o upload terá em list_assets), command, ticket e expiresInSeconds. filename é só o rótulo do upload.",
      inputSchema: {
        filename: z.string().max(255).optional(),
        sizeBytes: z.number().int().min(1).max(MAX_UPLOAD_BYTES),
      },
      annotations: WRITE,
    },
    async ({ filename, sizeBytes }) => {
      const limited = rateLimit({
        key: `mcp-create-upload:${ctx.userId}`,
        limit: UPLOAD_RATE_LIMIT,
        windowMs: RATE_WINDOW_MS,
      });
      if (!limited.ok) return errorResult(UPLOAD_LIMITED);

      const key = deriveUploadTicketKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (!key) {
        logError("mcp create_upload: ticket key unavailable", new Error("chave de ticket ausente"));
        return errorResult(UNAVAILABLE);
      }

      // O id e o caminho do provisório saem do servidor: o cliente só diz o tamanho e o rótulo.
      const uploadId = crypto.randomUUID();
      const exp = Math.floor(Date.now() / 1000) + UPLOAD_TICKET_TTL_S;
      const ticket = signUploadTicket(
        { userId: ctx.userId, uploadId, label: cleanUploadLabel(filename), sizeBytes, exp },
        key,
      );
      try {
        const signedUrl = await ports.signPending(
          pendingUploadPath(ctx.userId, uploadId),
          sizeBytes,
          UPLOAD_TICKET_TTL_S,
        );
        return okResult({
          assetId: uploadId,
          command: uploadCommand(signedUrl),
          ticket,
          expiresInSeconds: UPLOAD_TICKET_TTL_S,
        });
      } catch (error) {
        logError("mcp create_upload: signing failed", error);
        return errorResult(UNAVAILABLE);
      }
    },
  );

  server.registerTool(
    "complete_upload",
    {
      title: "Concluir envio de arquivo",
      description:
        "Confere o arquivo que o comando de create_upload enviou e o grava como upload do usuário. Chame depois do curl, com o ticket devolvido por create_upload, antes do prazo de expiresInSeconds. Devolve assetId, kind e label; o arquivo aparece em list_assets com scope \"uploads\". Chamar de novo com o mesmo ticket devolve o mesmo upload, sem gravar outro.",
      inputSchema: {
        ticket: z.string().min(1).max(TICKET_MAX_CHARS),
      },
      annotations: WRITE,
    },
    async ({ ticket }) => {
      const limited = rateLimit({
        key: `mcp-complete-upload:${ctx.userId}`,
        limit: UPLOAD_RATE_LIMIT,
        windowMs: RATE_WINDOW_MS,
      });
      if (!limited.ok) return errorResult(UPLOAD_LIMITED);

      const key = deriveUploadTicketKey(process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (!key) {
        logError("mcp complete_upload: ticket key unavailable", new Error("chave de ticket ausente"));
        return errorResult(UNAVAILABLE);
      }
      const result = await completeUpload(
        { ticket, userId: ctx.userId, key, nowS: Math.floor(Date.now() / 1000) },
        ports,
      );
      if (!result.ok) return errorResult(result.message);
      return okResult({ assetId: result.assetId, kind: result.kind, label: result.label });
    },
  );
}
