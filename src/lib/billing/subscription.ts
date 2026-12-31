// Assinatura como o billing a lê (funções puras, sem o SDK do Stripe). Os tipos são
// estruturais de propósito: o objeto do SDK cabe aqui sem conversão, e os testes montam
// objetos simples, sem rede.

/** Forma mínima da assinatura que o billing lê. */
export type SubscriptionLike = {
  id: string;
  status: string;
  customer: string | { id: string } | null;
  ended_at: number | null;
  latest_invoice: string | { id: string; status?: string | null } | null;
  metadata?: Record<string, string> | null;
  items: {
    data: ReadonlyArray<{
      current_period_start?: number;
      current_period_end: number;
      price: { id: string };
    }>;
  };
};

/**
 * Assinatura como a API a devolve, sem o que não entra na decisão de acesso.
 * Datas em segundos (Unix), como o Stripe envia. `current_period_end` vem do item.
 */
export type SubscriptionSnapshot = {
  id: string;
  customerId: string | null;
  status: string;
  priceId: string | null;
  currentPeriodStart: number | null;
  currentPeriodEnd: number | null;
  endedAt: number | null;
  latestInvoiceId: string | null;
  /** True só quando latest_invoice veio expandida com status "paid". Só um id não prova pagamento. */
  latestInvoicePaid: boolean;
  metadataUserId: string | null;
};

/** Id de um objeto expandido ou de um id puro. Null para ausente. */
export function idOf(value: string | { id: string } | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? value : value.id;
}

export function snapshotOf(subscription: SubscriptionLike): SubscriptionSnapshot {
  const item = subscription.items.data[0] ?? null;
  const invoice = subscription.latest_invoice;
  return {
    id: subscription.id,
    customerId: idOf(subscription.customer),
    status: subscription.status,
    priceId: item?.price.id ?? null,
    currentPeriodStart: item?.current_period_start ?? null,
    currentPeriodEnd: item?.current_period_end ?? null,
    endedAt: subscription.ended_at,
    latestInvoiceId: idOf(invoice),
    latestInvoicePaid: typeof invoice === "object" && invoice?.status === "paid",
    metadataUserId: subscription.metadata?.user_id ?? null,
  };
}

/** Terminada: cancelada, expirada sem pagamento, ou com data de término. */
export function isEnded(snapshot: SubscriptionSnapshot): boolean {
  return (
    snapshot.status === "canceled" ||
    snapshot.status === "incomplete_expired" ||
    snapshot.endedAt !== null
  );
}

/**
 * Assinatura viva para a regra de "já tem assinatura": não terminada e já paga
 * pelo menos uma vez (incomplete ainda espera o primeiro pagamento).
 */
export function isLive(snapshot: SubscriptionSnapshot): boolean {
  return !isEnded(snapshot) && snapshot.status !== "incomplete";
}

/** Porta de leitura do Stripe usada pelo processamento de eventos. Os testes trocam por uma falsa. */
export type BillingStripe = {
  /** Estado atual da assinatura na API. Nunca o estado que veio no evento. */
  retrieveSubscription(subscriptionId: string): Promise<SubscriptionSnapshot>;
  /**
   * Cobrança -> intenção de pagamento -> fatura paga -> assinatura. Null quando a
   * cobrança não pertence a uma assinatura.
   */
  chargeSubscription(chargeId: string): Promise<{ invoiceId: string; subscriptionId: string } | null>;
};
