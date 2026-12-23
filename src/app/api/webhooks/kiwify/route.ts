// Webhook da Kiwify (POST /api/webhooks/kiwify).
//
// Ordem: tamanho (413) -> assinatura do corpo cru (401) -> JSON e formato (400)
// -> aplicação ao acesso. 500 em falha de banco ou em aprovação sem como conceder
// (GrantGapError, F1): a Kiwify reenvia e o evento não fica dedupado. Sem assinatura: 200.
// Nada do corpo, nem e-mail, CPF ou token, vai para o log.

import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { createSupabaseBillingStore, processKiwifyEvent } from "@/lib/billing/apply";
import { createKiwifySales } from "@/lib/billing/sales";
import { parseWebhookBody, readLimitedBody, WEBHOOK_BODY_LIMIT_BYTES } from "@/lib/billing/events";
import { planIdsFromEnv } from "@/lib/billing/plans";
import { verifySignature } from "@/lib/billing/signature";

// Consulta à API só é possível com as três credenciais. Sem elas, o webhook
// segue só com os dados do próprio payload.
function salesFromEnv() {
  const clientId = process.env.KIWIFY_CLIENT_ID;
  const clientSecret = process.env.KIWIFY_CLIENT_SECRET;
  const accountId = process.env.KIWIFY_ACCOUNT_ID;
  if (!clientId || !clientSecret || !accountId) return null;
  return createKiwifySales({ clientId, clientSecret, accountId });
}

export async function POST(request: Request): Promise<Response> {
  const body = await readLimitedBody(request, WEBHOOK_BODY_LIMIT_BYTES);
  if (body === null) return new Response(null, { status: 413 });

  const signature = new URL(request.url).searchParams.get("signature");
  const authentic = verifySignature({
    token: process.env.KIWIFY_WEBHOOK_TOKEN,
    rawBody: body,
    signature,
  });
  if (!authentic) return new Response(null, { status: 401 });

  const event = parseWebhookBody(body);
  if (!event) return new Response(null, { status: 400 });

  try {
    const sales = salesFromEnv();
    await processKiwifyEvent(
      {
        store: createSupabaseBillingStore(createAdminClient()),
        sales,
        planIds: planIdsFromEnv(process.env),
        now: () => new Date(),
      },
      event,
    );
  } catch (error) {
    logError("kiwify webhook: processing failed", error);
    return new Response(null, { status: 500 });
  }

  return new Response(null, { status: 200 });
}
