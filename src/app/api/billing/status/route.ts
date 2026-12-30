import { NextResponse } from "next/server";

import { apiBillingMessages } from "@/i18n/messages/api-billing";
import { getMessages } from "@/i18n/server";
import { getAccess } from "@/lib/billing/access";
import { storedSubscriptions } from "@/lib/billing/customers";
import { isEnforced } from "@/lib/billing/gate";
import type { CurrentAccess } from "@/lib/billing/plans";
import type { StripeConfig } from "@/lib/billing/stripe";
import { createStripeClient, stripeConfigFromEnv } from "@/lib/billing/stripe";
import { isEnded, snapshotOf } from "@/lib/billing/subscription";
import { requireAuthUser } from "@/lib/dal";
import { logError } from "@/lib/safe-log";

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * Há assinatura do usuário no Stripe que ainda não terminou. Falha de leitura conta como
 * "não" (o botão de gerenciar some; a página segue) e é registrada sem dados do usuário.
 */
async function canManage(userId: string, config: StripeConfig): Promise<boolean> {
  if (!config.secretKey) return false;

  const stored = await storedSubscriptions(userId).catch((error: unknown) => {
    logError("billing status: stored subscriptions failed", error);
    return null;
  });
  if (!stored || stored.length === 0) return false;

  const stripe = createStripeClient(config.secretKey);
  for (const row of stored) {
    try {
      const snapshot = snapshotOf(await stripe.subscriptions.retrieve(row.subscriptionKey));
      if (!isEnded(snapshot)) return true;
    } catch (error) {
      logError("billing status: subscription lookup failed", error);
    }
  }
  return false;
}

/** Situação de assinatura do usuário logado, se os planos têm checkout e se há o que gerenciar. */
export async function GET() {
  const t = await getMessages(apiBillingMessages);
  const user = await requireAuthUser();
  if (!user) {
    return NextResponse.json({ error: t.notAuthenticated }, { status: 401, headers: NO_STORE });
  }

  let access: CurrentAccess;
  try {
    access = await getAccess(user);
  } catch (error) {
    logError("billing status: access failed", error);
    return NextResponse.json(
      { error: t.unavailable, code: "billing_unavailable" },
      { status: 500, headers: NO_STORE },
    );
  }

  const config = stripeConfigFromEnv(process.env);
  const manage = await canManage(user.id, config);

  return NextResponse.json(
    {
      enforced: isEnforced(process.env),
      plan: access.plan,
      late: access.late,
      checkout: {
        essencial: Boolean(config.secretKey && config.prices.essencial),
        completo: Boolean(config.secretKey && config.prices.completo),
      },
      manage,
    },
    { headers: NO_STORE },
  );
}
