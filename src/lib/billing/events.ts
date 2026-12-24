// Tradução de um evento do Stripe para a tarefa de billing (função pura, sem rede).
// O evento só diz QUAL assinatura ou cobrança mexer. O estado vem sempre da API,
// no processamento (apply.ts), porque a ordem de chegada não é garantida.
// Nada do corpo, e-mail ou segredo sai daqui.

import type Stripe from "stripe";

import { idOf } from "./subscription.ts";

/**
 * O que fazer com a assinatura.
 *  - sync: lê a assinatura e aplica o mapeamento de status.
 *  - paid: igual a sync, mas informa a fatura paga; só ela reativa uma linha revogada.
 *  - revoke: estorno total (refunded) ou chargeback, com a fatura revogada.
 */
export type SubscriptionAction =
  | { type: "sync" }
  | { type: "paid"; invoiceId: string }
  | { type: "revoke"; status: "refunded" | "chargeback"; invoiceId: string };

/**
 * Tarefa de um evento:
 *  - none: evento tratado sem efeito (estorno parcial, cobrança fora de assinatura, checkout sem assinatura).
 *  - subscription: a assinatura e a ação.
 *  - charge: uma cobrança que precisa ser resolvida até a assinatura (estorno total ou disputa).
 */
export type BillingTask =
  | { kind: "none" }
  | {
      kind: "subscription";
      subscriptionId: string;
      action: SubscriptionAction;
      /** Fatura ligada ao evento, para billing_events.order_id. */
      invoiceId: string | null;
    }
  | { kind: "charge"; chargeId: string; status: "refunded" | "chargeback" };

/**
 * Tarefa do evento, ou null quando o tipo não é tratado (o chamador responde 200
 * sem gravar nada).
 */
export function toBillingTask(event: Stripe.Event): BillingTask | null {
  switch (event.type) {
    case "checkout.session.completed": {
      const subscriptionId = idOf(event.data.object.subscription);
      if (subscriptionId === null) return { kind: "none" };
      return { kind: "subscription", subscriptionId, action: { type: "sync" }, invoiceId: null };
    }

    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      return {
        kind: "subscription",
        subscriptionId: event.data.object.id,
        action: { type: "sync" },
        invoiceId: null,
      };

    case "invoice.paid": {
      const invoice = event.data.object;
      const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
      if (subscriptionId === null) return { kind: "none" };
      return {
        kind: "subscription",
        subscriptionId,
        action: { type: "paid", invoiceId: invoice.id },
        invoiceId: invoice.id,
      };
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object;
      const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
      if (subscriptionId === null) return { kind: "none" };
      return {
        kind: "subscription",
        subscriptionId,
        action: { type: "sync" },
        invoiceId: invoice.id,
      };
    }

    case "charge.refunded": {
      // Só estorno total: o campo refunded do payload é true. Parcial não muda acesso.
      const charge = event.data.object;
      if (charge.refunded !== true) return { kind: "none" };
      return { kind: "charge", chargeId: charge.id, status: "refunded" };
    }

    case "charge.dispute.created": {
      const chargeId = idOf(event.data.object.charge);
      if (chargeId === null) return { kind: "none" };
      return { kind: "charge", chargeId, status: "chargeback" };
    }

    default:
      return null;
  }
}
