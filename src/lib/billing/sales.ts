// Cliente da API pública da Kiwify para conferir uma venda (GET /sales/{id}).
// Usado só para completar sck/e-mail e para não conceder acesso a venda já
// estornada. Falha de rede, timeout, 429 ou resposta malformada devolvem null:
// quem chama segue com os dados do webhook. Sem retry em 429.

import * as z from "zod";

import { logError } from "../safe-log.ts";
import { normalizeEmail } from "./plans.ts";

export const KIWIFY_API_BASE = "https://public-api.kiwify.com/v1";
const REQUEST_TIMEOUT_MS = 10_000;
// Renova o token um minuto antes do vencimento para não usar um token no limite.
const TOKEN_MARGIN_MS = 60_000;

export type SaleInfo = {
  status: string;
  sck: string | null;
  email: string | null;
};

export type SaleLookup = (orderId: string) => Promise<SaleInfo | null>;

export type KiwifySalesOptions = {
  clientId: string;
  clientSecret: string;
  accountId: string;
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number;
};

const tokenSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().min(1),
  expires_in: z.coerce.number().int().positive(),
});

const saleSchema = z.object({
  status: z.string().min(1),
  tracking: z.object({ sck: z.string().nullish() }).nullish(),
  customer: z.object({ email: z.string().nullish() }).nullish(),
});

export function createKiwifySales(options: KiwifySalesOptions): { lookupSale: SaleLookup } {
  const doFetch = options.fetch ?? fetch;
  const now = options.now ?? Date.now;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  let cachedToken: { value: string; expiresAt: number } | null = null;

  async function getToken(): Promise<string | null> {
    if (cachedToken && now() < cachedToken.expiresAt) return cachedToken.value;

    const response = await doFetch(`${KIWIFY_API_BASE}/oauth/token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        client_id: options.clientId,
        client_secret: options.clientSecret,
      }).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      logError("kiwify sales: token request failed", `HTTP ${response.status}`);
      return null;
    }

    const parsed = tokenSchema.safeParse(await response.json());
    if (!parsed.success) {
      logError("kiwify sales: token response malformed", "invalid shape");
      return null;
    }
    const { access_token: value, expires_in: expiresIn } = parsed.data;
    cachedToken = { value, expiresAt: now() + expiresIn * 1000 - TOKEN_MARGIN_MS };
    return value;
  }

  async function lookupSale(orderId: string): Promise<SaleInfo | null> {
    try {
      const token = await getToken();
      if (!token) return null;

      const response = await doFetch(
        `${KIWIFY_API_BASE}/sales/${encodeURIComponent(orderId)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            "x-kiwify-account-id": options.accountId,
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(timeoutMs),
        },
      );
      if (response.status === 400 || response.status === 401) {
        // Token recusado: descarta o cache; a próxima consulta pede outro.
        cachedToken = null;
      }
      if (!response.ok) {
        logError("kiwify sales: lookup failed", `HTTP ${response.status}`);
        return null;
      }

      const parsed = saleSchema.safeParse(await response.json());
      if (!parsed.success) {
        logError("kiwify sales: sale response malformed", "invalid shape");
        return null;
      }
      return {
        status: parsed.data.status,
        sck: parsed.data.tracking?.sck?.trim() || null,
        email: normalizeEmail(parsed.data.customer?.email),
      };
    } catch (error) {
      logError("kiwify sales: request error", error);
      return null;
    }
  }

  return { lookupSale };
}
