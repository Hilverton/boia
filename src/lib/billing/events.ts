// Leitura do webhook da Kiwify: corpo limitado, JSON validado e evento
// normalizado. Não loga nada: corpo, e-mail, CPF e token não saem daqui.

import * as z from "zod";

import { normalizeEmail } from "./plans.ts";

export const WEBHOOK_BODY_LIMIT_BYTES = 256 * 1024;

/** Tipos com efeito no acesso. Os demais são gravados em billing_events e não mudam nada. */
export const ACCESS_EVENT_TYPES = [
  "order_approved",
  "subscription_renewed",
  "subscription_late",
  "subscription_canceled",
  "order_refunded",
  "chargeback",
  "subscription_plan_changed",
] as const;

export type NormalizedEvent = {
  /** Chave de idempotência: order_id:webhook_event_type, ou plan_change.id:plan_change.status. */
  eventKey: string;
  eventType: string;
  orderId: string | null;
  /** subscription_id, senão Subscription.id, senão order_id. */
  subscriptionKey: string;
  /** Há objeto Subscription no payload. */
  hasSubscription: boolean;
  /** Id do plano: plan_change.new_plan.id na troca, senão Subscription.plan.id. */
  planId: string | null;
  /** customer_access.access_until, senão next_payment (ISO, UTC). */
  accessUntil: string | null;
  /** Customer.email normalizado (minúsculas). */
  email: string | null;
  /** TrackingParameters.sck, ainda não validado como usuário. */
  sck: string | null;
  planChangeStatus: string | null;
};

const subscriptionSchema = z.object({
  id: z.string().nullish(),
  status: z.string().nullish(),
  next_payment: z.string().nullish(),
  customer_access: z.object({ access_until: z.string().nullish() }).nullish(),
  plan: z.object({ id: z.string().nullish() }).nullish(),
});

const payloadSchema = z.object({
  webhook_event_type: z.string().min(1),
  order_id: z.string().min(1).nullish(),
  subscription_id: z.string().min(1).nullish(),
  Subscription: subscriptionSchema.nullish(),
  Customer: z.object({ email: z.string().nullish() }).nullish(),
  TrackingParameters: z.object({ sck: z.string().nullish() }).nullish(),
  plan_change: z
    .object({
      id: z.string().min(1),
      status: z.string().min(1),
      new_plan: z.object({ id: z.string().nullish() }).nullish(),
    })
    .nullish(),
});

/**
 * Lê o corpo cru até `limit` bytes. Devolve null se passar do limite (o chamador
 * responde 413). Checa Content-Length antes de ler, quando a Kiwify o envia.
 */
export async function readLimitedBody(request: Request, limit: number): Promise<Uint8Array | null> {
  const declared = request.headers.get("content-length");
  if (declared !== null && Number(declared) > limit) return null;
  if (!request.body) return new Uint8Array(0);

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }

  const body = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

/**
 * Corpo cru -> evento normalizado. Devolve null para UTF-8 inválido, JSON
 * inválido, formato fora do esperado ou falta de chave de idempotência.
 */
export function parseWebhookBody(raw: Uint8Array): NormalizedEvent | null {
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw));
  } catch {
    return null;
  }

  const parsed = payloadSchema.safeParse(json);
  if (!parsed.success) return null;
  const data = parsed.data;

  const eventType = data.webhook_event_type;
  const orderId = data.order_id ?? null;
  const planChange = data.plan_change ?? null;

  let eventKey: string | null;
  if (eventType === "subscription_plan_changed") {
    eventKey = planChange ? `${planChange.id}:${planChange.status}` : null;
  } else {
    eventKey = orderId ? `${orderId}:${eventType}` : null;
  }

  const subscription = data.Subscription ?? null;
  const subscriptionKey =
    data.subscription_id ?? subscription?.id ?? orderId ?? null;

  if (!eventKey || !subscriptionKey) return null;

  const sck = data.TrackingParameters?.sck?.trim() || null;
  const planId =
    planChange?.new_plan?.id ?? subscription?.plan?.id ?? null;
  const accessUntil =
    subscription?.customer_access?.access_until ?? subscription?.next_payment ?? null;

  return {
    eventKey,
    eventType,
    orderId,
    subscriptionKey,
    hasSubscription: subscription !== null,
    planId: planId || null,
    accessUntil: accessUntil || null,
    email: normalizeEmail(data.Customer?.email),
    sck,
    planChangeStatus: planChange?.status ?? null,
  };
}

export function isAccessEventType(eventType: string): boolean {
  return (ACCESS_EVENT_TYPES as readonly string[]).includes(eventType);
}
