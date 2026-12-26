// Parâmetros do checkout e do portal do Stripe (funções puras, sem rede).
// Assinatura, só cartão, uma linha de preço. O id do usuário vai em client_reference_id e no
// metadata da assinatura: o webhook lê dali. As URLs de retorno saem de SITE_URL, nunca do
// cabeçalho da requisição.

import type Stripe from "stripe";

export type CheckoutInput = {
  /** Price id do plano no Stripe. */
  priceId: string;
  userId: string;
  /** Cliente do Stripe do usuário, já resolvido por checkout-flow.ts. Sempre vai em customer. */
  customerId: string;
  /** Origem de SITE_URL (https://host[:porta]), sem barra final. */
  origin: string;
};

/** URL de retorno do checkout e do portal: a home da aplicação (/app). */
export function returnUrl(origin: string): string {
  return `${origin}/app`;
}

export function buildCheckoutParams(input: CheckoutInput): Stripe.Checkout.SessionCreateParams {
  return {
    mode: "subscription",
    // Só cartão: payment_method_types saiu do SDK v23; allowed_payment_method_types filtra o conjunto.
    allowed_payment_method_types: ["card"],
    // Sempre o cliente, nunca customer_email: sem ele, cada checkout criaria um cliente novo.
    customer: input.customerId,
    line_items: [{ price: input.priceId, quantity: 1 }],
    client_reference_id: input.userId,
    subscription_data: { metadata: { user_id: input.userId } },
    success_url: returnUrl(input.origin),
    cancel_url: returnUrl(input.origin),
  };
}
