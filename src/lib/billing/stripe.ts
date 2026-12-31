// Fronteira com o SDK do Stripe: configuração do ambiente, cliente, verificação do
// webhook e a porta de leitura (BillingStripe) implementada sobre o cliente.
// O restante do billing não importa o SDK; a forma da assinatura fica em subscription.ts.

import Stripe from "stripe";

import type { CheckoutPort, CustomerRef } from "./checkout-flow.ts";
import type { BillingInvoicesPort, InvoiceRecord } from "./invoice-history.ts";
import { INVOICE_HISTORY_LIMIT } from "./invoice-history.ts";
import type { PlanIds } from "./plans.ts";
import { planIdsFromEnv } from "./plans.ts";
import type { BillingStripe } from "./subscription.ts";
import { idOf, isLive, snapshotOf } from "./subscription.ts";

/** Tempo máximo de uma chamada à API. O webhook não pode ficar preso esperando o Stripe. */
const API_TIMEOUT_MS = 10_000;

export type StripeConfig = {
  /** STRIPE_SECRET_KEY aparada, ou null quando ausente. */
  secretKey: string | null;
  /** STRIPE_WEBHOOK_SECRET aparada, ou null quando ausente. */
  webhookSecret: string | null;
  /** Price ids dos planos (STRIPE_PRICE_ESSENCIAL / STRIPE_PRICE_COMPLETO). */
  prices: PlanIds;
};

export function stripeConfigFromEnv(env: Record<string, string | undefined>): StripeConfig {
  return {
    secretKey: env.STRIPE_SECRET_KEY?.trim() || null,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET?.trim() || null,
    prices: planIdsFromEnv(env),
  };
}

export function createStripeClient(secretKey: string): Stripe {
  return new Stripe(secretKey, { timeout: API_TIMEOUT_MS });
}

/**
 * Confere a assinatura do webhook sobre o corpo cru e devolve o evento, ou null
 * quando a assinatura não bate, falta ou o corpo não é um evento válido. Não loga nada.
 */
export function verifyStripeEvent(
  client: Stripe,
  rawBody: Uint8Array,
  signature: string,
  webhookSecret: string,
): Stripe.Event | null {
  try {
    return client.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch {
    return null;
  }
}

/**
 * Há assinatura viva no cliente do Stripe (ver isLive). Lê todas as páginas da lista e
 * para na primeira viva. Erro da API sobe: quem chama decide (não libera por falha).
 */
export async function hasLiveSubscription(client: Stripe, customerId: string): Promise<boolean> {
  for await (const subscription of client.subscriptions.list({
    customer: customerId,
    status: "all",
    limit: 100,
  })) {
    if (isLive(snapshotOf(subscription))) return true;
  }
  return false;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * Porta de checkout (checkout-flow.ts) sobre o cliente. Listagens leem todas as páginas
 * (limit 100 por página). Erro da API sobe: quem chama decide.
 */
export function createStripeCheckoutPort(client: Stripe): CheckoutPort {
  return {
    async listCustomersByEmail(email) {
      const found: CustomerRef[] = [];
      for await (const customer of client.customers.list({ email, limit: 100 })) {
        found.push({ id: customer.id, metadataUserId: stringOrNull(customer.metadata?.user_id) });
      }
      return found;
    },

    async createCustomer({ email, userId, idempotencyKey }) {
      const customer = await client.customers.create(
        { ...(email === null ? {} : { email }), metadata: { user_id: userId } },
        { idempotencyKey },
      );
      return customer.id;
    },

    // Mesmo nome da função do módulo: propriedade de objeto não cria vínculo local.
    hasLiveSubscription: (customerId) => hasLiveSubscription(client, customerId),

    async createSession(params) {
      const session = await client.checkout.sessions.create(params);
      return { id: session.id, url: session.url };
    },

    async listOpenSessions(customerId) {
      const ids: string[] = [];
      for await (const session of client.checkout.sessions.list({
        customer: customerId,
        status: "open",
        limit: 100,
      })) {
        ids.push(session.id);
      }
      return ids;
    },

    async expireSession(sessionId) {
      await client.checkout.sessions.expire(sessionId);
    },
  };
}

/**
 * Porta de faturas (invoice-history.ts) sobre o cliente. Uma lista por cliente, da mais recente
 * para a mais antiga. Rascunho não conta no teto; para ao chegar em INVOICE_HISTORY_LIMIT.
 * Erro da API sobe: quem chama decide.
 */
export function createStripeInvoicesPort(client: Stripe): BillingInvoicesPort {
  return {
    async listInvoices(customerId) {
      const found: InvoiceRecord[] = [];
      for await (const invoice of client.invoices.list({
        customer: customerId,
        limit: INVOICE_HISTORY_LIMIT,
      })) {
        if (invoice.status === "draft") continue;
        found.push(invoiceRecordOf(invoice));
        if (found.length === INVOICE_HISTORY_LIMIT) break;
      }
      return found;
    },
  };
}

/** Campos da fatura que o histórico usa. lines.data é a página de linhas embutida na fatura (sem paginar). */
function invoiceRecordOf(invoice: Stripe.Invoice): InvoiceRecord {
  return {
    id: invoice.id,
    createdAt: invoice.created,
    currency: invoice.currency,
    total: invoice.total,
    status: invoice.status,
    receiptUrl: invoice.hosted_invoice_url ?? null,
    pdfUrl: invoice.invoice_pdf ?? null,
    lines: invoice.lines.data.map((line) => ({
      amount: line.amount,
      priceId: idOf(line.pricing?.price_details?.price),
      proration:
        line.parent?.invoice_item_details?.proration === true ||
        line.parent?.subscription_item_details?.proration === true,
    })),
  };
}

export function createStripeBillingPort(client: Stripe): BillingStripe {
  return {
    async retrieveSubscription(subscriptionId) {
      // latest_invoice expandida: o status dela é a prova de pagamento que o acesso exige.
      return snapshotOf(
        await client.subscriptions.retrieve(subscriptionId, { expand: ["latest_invoice"] }),
      );
    },

    async chargeSubscription(chargeId) {
      const charge = await client.charges.retrieve(chargeId);
      const paymentIntentId = idOf(charge.payment_intent);
      if (paymentIntentId === null) return null;

      // A fatura não vem do PaymentIntent nem da cobrança: liga-se pelas faturas pagas
      // com esse pagamento. A assinatura fica em invoice.parent.subscription_details.
      const payments = await client.invoicePayments.list({
        payment: { type: "payment_intent", payment_intent: paymentIntentId },
        status: "paid",
        limit: 10,
      });
      for (const payment of payments.data) {
        const invoiceId = idOf(payment.invoice);
        if (invoiceId === null) continue;
        const invoice = await client.invoices.retrieve(invoiceId);
        const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
        if (subscriptionId !== null) return { invoiceId, subscriptionId };
      }
      return null;
    },
  };
}
