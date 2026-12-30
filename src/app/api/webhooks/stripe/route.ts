// Webhook do Stripe (POST /api/webhooks/stripe).
//
// Ordem: tamanho (413) -> configuração (500) -> assinatura do corpo cru (401) -> aplicação
// ao acesso (500 em falha de banco, da API ou de preço desconhecido: o Stripe reenvia).
// 200 nos demais casos, inclusive tipos não tratados. Nada do corpo, e-mail ou segredo vai
// para o log.

import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { createSupabaseBillingStore, processStripeEvent } from "@/lib/billing/apply";
import { stripeConfigFromEnv, createStripeBillingPort, createStripeClient, verifyStripeEvent } from "@/lib/billing/stripe";
import { readLimitedBody, WEBHOOK_BODY_LIMIT_BYTES } from "@/lib/billing/webhook-body";

export async function POST(request: Request): Promise<Response> {
  const body = await readLimitedBody(request, WEBHOOK_BODY_LIMIT_BYTES);
  if (body === null) return new Response(null, { status: 413 });

  const config = stripeConfigFromEnv(process.env);
  if (!config.secretKey || !config.webhookSecret) {
    logError("stripe webhook: not configured", "STRIPE_SECRET_KEY or STRIPE_WEBHOOK_SECRET missing");
    return new Response(null, { status: 500 });
  }

  const stripe = createStripeClient(config.secretKey);
  const signature = request.headers.get("stripe-signature");
  const event = signature ? verifyStripeEvent(stripe, body, signature, config.webhookSecret) : null;
  if (!event) return new Response(null, { status: 401 });

  try {
    await processStripeEvent(
      {
        store: createSupabaseBillingStore(createAdminClient()),
        stripe: createStripeBillingPort(stripe),
        planIds: config.prices,
        now: () => new Date(),
      },
      event,
    );
  } catch (error) {
    logError("stripe webhook: processing failed", error);
    return new Response(null, { status: 500 });
  }

  return new Response(null, { status: 200 });
}
