import "server-only";

import { logError } from "@/lib/safe-log";
import { createAdminClient } from "@/lib/supabase/admin";

import { readInvoiceHistory, type InvoiceEntry } from "./invoice-history.ts";
import { readRevokedInvoiceIds, readStoredSubscriptions } from "./stored-customers.ts";
import { createStripeClient, createStripeInvoicesPort, stripeConfigFromEnv } from "./stripe.ts";

export type InvoiceHistoryState =
  | { state: "ready"; invoices: InvoiceEntry[] }
  | { state: "unavailable" };

/**
 * Histórico de faturas do usuário logado. Clientes vêm só das linhas salvas do próprio usuário.
 * Sem chave do Stripe, ou com qualquer falha de leitura, devolve "unavailable": o texto do erro
 * não sai daqui (vai só para o log, sem dados do usuário).
 */
export async function loadInvoiceHistory(userId: string): Promise<InvoiceHistoryState> {
  const config = stripeConfigFromEnv(process.env);
  if (!config.secretKey) return { state: "unavailable" };

  try {
    const admin = createAdminClient();
    const [stored, revokedInvoiceIds] = await Promise.all([
      readStoredSubscriptions(admin, userId),
      readRevokedInvoiceIds(admin, userId),
    ]);
    const invoices = await readInvoiceHistory(
      createStripeInvoicesPort(createStripeClient(config.secretKey)),
      { stored, revokedInvoiceIds, planIds: config.prices },
    );
    return { state: "ready", invoices };
  } catch (error) {
    logError("billing history: failed", error);
    return { state: "unavailable" };
  }
}
