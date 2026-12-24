import { NextResponse } from "next/server";

import { apiBillingMessages } from "@/i18n/messages/api-billing";
import { getMessages } from "@/i18n/server";
import { getAccess } from "@/lib/billing/access";
import { checkoutUrl } from "@/lib/billing/checkout";
import { isEnforced } from "@/lib/billing/gate";
import type { CurrentAccess } from "@/lib/billing/plans";
import { requireAuthUser } from "@/lib/dal";
import { logError } from "@/lib/safe-log";

const NO_STORE = { "Cache-Control": "no-store" };

/** Situação de assinatura do usuário logado e os links de compra de cada plano. */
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

  const name = typeof user.user_metadata?.name === "string" ? user.user_metadata.name : null;
  const buyer = { userId: user.id, email: user.email, name };

  return NextResponse.json(
    {
      enforced: isEnforced(process.env),
      plan: access.plan,
      late: access.late,
      checkout: {
        essencial: checkoutUrl("essencial", buyer, process.env),
        completo: checkoutUrl("completo", buyer, process.env),
        teste: checkoutUrl("teste", buyer, process.env),
      },
    },
    { headers: NO_STORE },
  );
}
