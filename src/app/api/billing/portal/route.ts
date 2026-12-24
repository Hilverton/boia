import { NextResponse } from "next/server";

import { siteOrigin } from "@/lib/auth-confirm";
import { returnUrl } from "@/lib/billing/checkout";
import { storedSubscriptions } from "@/lib/billing/customers";
import { createStripeClient, stripeConfigFromEnv } from "@/lib/billing/stripe";
import { requireUser } from "@/lib/dal";
import { logError } from "@/lib/safe-log";
import { apiBillingMessages } from "@/i18n/messages/api-billing";
import { getMessages } from "@/i18n/server";

const NO_STORE = { "Cache-Control": "private, no-store" };

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: NO_STORE });
}

/** Abre o portal de gerenciamento do Stripe para o cliente do usuário. Devolve a URL. */
export async function POST() {
  const t = await getMessages(apiBillingMessages);
  const user = await requireUser();
  if (!user) return jsonError(t.notAuthenticated, 401);

  let stored;
  try {
    stored = await storedSubscriptions(user.userId);
  } catch (error) {
    logError("billing portal: stored subscriptions failed", error);
    return jsonError(t.portalFailed, 500);
  }
  const customerId = stored[0]?.customerId ?? null;
  if (customerId === null) return jsonError(t.noCustomer, 404);

  const config = stripeConfigFromEnv(process.env);
  const origin = process.env.SITE_URL ? siteOrigin(process.env.SITE_URL) : null;
  // Contrato do portal: só 200, 401, 404 e 500. Sem configuração, falha como 500.
  if (!config.secretKey || !origin) return jsonError(t.portalFailed, 500);

  try {
    const session = await createStripeClient(config.secretKey).billingPortal.sessions.create({
      customer: customerId,
      return_url: returnUrl(origin),
    });
    return NextResponse.json({ url: session.url }, { headers: NO_STORE });
  } catch (error) {
    logError("billing portal: failed", error);
    return jsonError(t.portalFailed, 500);
  }
}
