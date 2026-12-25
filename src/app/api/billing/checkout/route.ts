import { NextResponse } from "next/server";
import * as z from "zod";

import { siteOrigin } from "@/lib/auth-confirm";
import { startCheckout } from "@/lib/billing/checkout-flow";
import { storedSubscriptions } from "@/lib/billing/customers";
import { PLAN_KEYS } from "@/lib/billing/plans";
import { createStripeCheckoutPort, createStripeClient, stripeConfigFromEnv } from "@/lib/billing/stripe";
import { requireUser } from "@/lib/dal";
import { logError } from "@/lib/safe-log";
import { apiBillingMessages } from "@/i18n/messages/api-billing";
import { getMessages } from "@/i18n/server";

const NO_STORE = { "Cache-Control": "private, no-store" };

const checkoutSchema = z.object({ plan: z.enum(PLAN_KEYS) });

function jsonError(error: string, status: number, code?: string) {
  return NextResponse.json(code ? { error, code } : { error }, { status, headers: NO_STORE });
}

/**
 * Inicia a assinatura de um plano no Stripe (só cartão). Devolve a URL do checkout.
 * Recusa com 409 quando já há assinatura viva: confere no Stripe, porque o webhook pode atrasar.
 */
export async function POST(request: Request) {
  const t = await getMessages(apiBillingMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  // Exigir JSON força o preflight CORS para quem chama de outro site, como nas outras rotas POST.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    return jsonError(t.invalidData, 415);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError(t.invalidData, 400);
  }
  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidData, 400);
  const { plan } = parsed.data;

  const config = stripeConfigFromEnv(process.env);
  const priceId = config.prices[plan];
  const origin = process.env.SITE_URL ? siteOrigin(process.env.SITE_URL) : null;
  if (!config.secretKey || !priceId || !origin) return jsonError(t.notConfigured, 503);

  try {
    const stored = await storedSubscriptions(user.userId);
    const port = createStripeCheckoutPort(createStripeClient(config.secretKey));
    const outcome = await startCheckout(port, {
      priceId,
      userId: user.userId,
      email: user.email ?? null,
      origin,
      storedCustomerIds: [...new Set(stored.map((row) => row.customerId))],
    });
    if (outcome.kind === "already_subscribed") {
      return jsonError(t.alreadySubscribed, 409, "already_subscribed");
    }
    return NextResponse.json({ url: outcome.url }, { headers: NO_STORE });
  } catch (error) {
    logError("billing checkout: failed", error);
    return jsonError(t.checkoutFailed, 500);
  }
}
