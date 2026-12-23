// Aplicação de um evento da Kiwify ao acesso. Três partes:
//   - reduceSubscription: função pura, sem banco, independente da ordem de chegada.
//   - processKiwifyEvent: idempotência e gravação com controle de concorrência.
//   - createSupabaseBillingStore: adaptador do banco (recebe o admin client).
// Este arquivo não importa o admin client: quem chama injeta o cliente, assim
// os testes rodam sem o módulo `server-only`.

import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/types/database.types";

import type { NormalizedEvent } from "./events.ts";
import { isAccessEventType } from "./events.ts";
import type { PlanIds, PlanKey, SubscriptionStatus } from "./plans.ts";
import { REVOKED_STATUSES, resolvePlan, timeOf } from "./plans.ts";
import type { SaleLookup } from "./sales.ts";
import { logError, sanitizeMessage } from "../safe-log.ts";

export type SubscriptionRow = {
  subscription_key: string;
  order_id: string | null;
  email: string | null;
  user_id: string | null;
  plan: PlanKey | null;
  status: SubscriptionStatus;
  access_until: string | null;
  revoked_order_ids: string[];
  updated_at: string;
};

export type SubscriptionWrite = Omit<SubscriptionRow, "updated_at">;

export type ReduceContext = {
  now: Date;
  planIds: PlanIds;
  /** A venda consultada na Kiwify está estornada ou em chargeback. */
  saleRevoked: boolean;
  /** Usuário existente indicado pelo sck, ou null. */
  linkUserId: string | null;
};

const MAX_ATTEMPTS = 3;

function isRevoked(status: SubscriptionStatus): boolean {
  return REVOKED_STATUSES.includes(status);
}

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/**
 * Próxima linha da assinatura para um evento, ou null quando o evento não muda
 * nada. Regras do brief (billing Kiwify): nunca reativa refunded/chargeback sem
 * um pedido novo não revogado, e nunca aumenta access_until por cancelamento.
 */
export function reduceSubscription(
  current: SubscriptionRow | null,
  event: NormalizedEvent,
  ctx: ReduceContext,
): SubscriptionWrite | null {
  const base: SubscriptionWrite = current
    ? stripUpdatedAt(current)
    : {
        subscription_key: event.subscriptionKey,
        order_id: null,
        email: null,
        user_id: null,
        plan: null,
        status: "active",
        access_until: null,
        revoked_order_ids: [],
      };

  const eventPlan = resolvePlan(event.planId, ctx.planIds);
  const eventUntil = timeOf(event.accessUntil);

  // E-mail e vínculo só preenchem o que está vazio: nunca apagam um valor.
  const withLinks = (next: SubscriptionWrite): SubscriptionWrite => ({
    ...next,
    email: event.email ?? next.email,
    user_id: next.user_id ?? ctx.linkUserId,
  });

  switch (event.eventType) {
    case "order_approved":
    case "subscription_renewed": {
      if (!event.hasSubscription || ctx.saleRevoked) return null;
      if (event.orderId && base.revoked_order_ids.includes(event.orderId)) return null;
      if (!eventPlan || eventUntil === null) return null;

      const baseUntil = timeOf(base.access_until);
      // Depois de revogada, só um pedido novo não revogado reativa, com o novo
      // access_until (não o máximo). Enquanto ativa, vale o maior.
      const until =
        isRevoked(base.status) || baseUntil === null
          ? eventUntil
          : Math.max(baseUntil, eventUntil);
      return withLinks({
        ...base,
        status: "active",
        plan: eventPlan,
        access_until: iso(until),
        order_id: event.orderId ?? base.order_id,
      });
    }

    case "subscription_late": {
      if (!event.hasSubscription || isRevoked(base.status)) return null;
      if (eventUntil === null) return null;
      const baseUntil = timeOf(base.access_until);
      // Aviso de um período anterior (access_until menor que o atual): evento velho.
      if (baseUntil !== null && eventUntil < baseUntil) return null;
      return withLinks({ ...base, status: "late", plan: base.plan ?? eventPlan });
    }

    case "subscription_canceled": {
      if (!event.hasSubscription || isRevoked(base.status)) return null;
      return withLinks({
        ...base,
        status: "canceled",
        access_until: base.access_until ?? (eventUntil === null ? null : iso(eventUntil)),
        plan: base.plan ?? eventPlan,
      });
    }

    case "order_refunded":
    case "chargeback": {
      if (!event.orderId) return null;
      const revokedOrderIds = base.revoked_order_ids.includes(event.orderId)
        ? base.revoked_order_ids
        : [...base.revoked_order_ids, event.orderId];
      return withLinks({
        ...base,
        status: event.eventType === "order_refunded" ? "refunded" : "chargeback",
        access_until: ctx.now.toISOString(),
        plan: base.plan ?? eventPlan,
        revoked_order_ids: revokedOrderIds,
      });
    }

    case "subscription_plan_changed": {
      // Só a troca aplicada muda o plano. Ela também estende access_until até o
      // maior entre o atual e o do payload. Linha revogada troca só o plano:
      // não reativa e não recebe access_until.
      if (event.planChangeStatus !== "applied" || !current || !eventPlan) return null;
      if (isRevoked(base.status)) return withLinks({ ...base, plan: eventPlan });
      const baseUntil = timeOf(base.access_until);
      const until =
        eventUntil === null ? baseUntil : Math.max(baseUntil ?? -Infinity, eventUntil);
      return withLinks({
        ...base,
        plan: eventPlan,
        access_until: until === null ? null : iso(until),
      });
    }

    default:
      return null;
  }
}

function stripUpdatedAt(row: SubscriptionRow): SubscriptionWrite {
  return {
    subscription_key: row.subscription_key,
    order_id: row.order_id,
    email: row.email,
    user_id: row.user_id,
    plan: row.plan,
    status: row.status,
    access_until: row.access_until,
    revoked_order_ids: row.revoked_order_ids,
  };
}

export type RecordEventInput = {
  eventKey: string;
  eventType: string;
  orderId: string | null;
  subscriptionKey: string;
};

/** Porta de persistência. A implementação do Supabase está mais abaixo. */
export type BillingStore = {
  hasEvent(eventKey: string): Promise<boolean>;
  findSubscription(subscriptionKey: string): Promise<SubscriptionRow | null>;
  findSubscriptionsByOrderId(orderId: string): Promise<SubscriptionRow[]>;
  insertSubscription(row: SubscriptionWrite): Promise<"inserted" | "conflict">;
  updateSubscription(
    subscriptionKey: string,
    expectedUpdatedAt: string,
    row: SubscriptionWrite,
  ): Promise<"updated" | "conflict">;
  recordEvent(event: RecordEventInput): Promise<"inserted" | "duplicate">;
  userExists(userId: string): Promise<boolean>;
};

export class BillingConflictError extends Error {
  constructor() {
    super("billing: conflito de concorrência persistente");
    this.name = "BillingConflictError";
  }
}

export type ProcessDeps = {
  store: BillingStore;
  sales: { lookupSale: SaleLookup } | null;
  planIds: PlanIds;
  now: () => Date;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const REVOCATION_EVENT_TYPES: readonly string[] = ["order_refunded", "chargeback"];

/**
 * Lê a linha `key`, aplica o redutor e grava com comparação em updated_at.
 * Conflito: relê e repete, até MAX_ATTEMPTS. Depois disso, erro.
 */
async function writeSubscriptionRow(
  store: BillingStore,
  key: string,
  event: NormalizedEvent,
  ctx: ReduceContext,
): Promise<void> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const current = await store.findSubscription(key);
    const next = reduceSubscription(current, event, ctx);
    if (next === null) return;

    const result = current
      ? await store.updateSubscription(key, current.updated_at, next)
      : await store.insertSubscription(next);
    if (result === "updated" || result === "inserted") return;
    if (attempt === MAX_ATTEMPTS) throw new BillingConflictError();
  }
}

export type GrantGap = "no_subscription" | "plan_unresolved" | "no_access_date";

/**
 * Evento que concede acesso e não pode conceder (F1). Não é gravado em
 * billing_events, para que a entrega seguinte (depois de corrigir a configuração)
 * seja processada. A mensagem tem só tipo do evento e motivo.
 */
export class GrantGapError extends Error {
  eventType: string;
  gap: GrantGap;
  constructor(eventType: string, gap: GrantGap, orderRef?: string) {
    super(orderRef === undefined ? `${eventType}: ${gap}` : `${eventType}: ${gap} order=${orderRef}`);
    this.name = "GrantGapError";
    this.eventType = eventType;
    this.gap = gap;
  }
}

const GRANT_EVENT_TYPES: readonly string[] = ["order_approved", "subscription_renewed"];

/**
 * Referência do pedido para o log (N2). O sanitizador apaga sequências longas: um UUID
 * inteiro sai como [redacted], então vai só o prefixo de 8 caracteres. Id com "@" não vai
 * (um prefixo de e-mail ainda vazaria parte do endereço).
 */
function orderReference(orderId: string | null): string {
  if (orderId === null || orderId === "") return "none";
  if (orderId.includes("@")) return "[redacted]";
  return sanitizeMessage(orderId) === orderId ? orderId : orderId.slice(0, 8);
}

/**
 * Motivo pelo qual um evento que concede acesso não consegue conceder, ou null.
 * Pedido já revogado e venda estornada são ignorados de propósito: não são falha.
 * A consulta à linha só acontece quando já há uma falha candidata.
 */
async function grantGap(
  store: BillingStore,
  event: NormalizedEvent,
  ctx: ReduceContext,
): Promise<GrantGap | null> {
  if (!GRANT_EVENT_TYPES.includes(event.eventType) || ctx.saleRevoked) return null;

  const gap: GrantGap | null = !event.hasSubscription
    ? "no_subscription"
    : !resolvePlan(event.planId, ctx.planIds)
      ? "plan_unresolved"
      : timeOf(event.accessUntil) === null
        ? "no_access_date"
        : null;
  if (gap === null) return null;

  if (event.orderId) {
    const current = await store.findSubscription(event.subscriptionKey);
    if (current?.revoked_order_ids.includes(event.orderId)) return null;
  }
  return gap;
}

/**
 * Aplica um evento. Ordem: se o event_key já existe, não faz nada; consulta a
 * venda (se configurada); aprovação/renovação que não pode conceder falha ou é
 * ignorada (F1, sem gravar o evento); lê a linha; aplica o redutor; grava com
 * comparação em updated_at (conflito: relê e repete, no máximo 3 vezes); só
 * depois grava o evento. Erro de banco ou GrantGapError sobe como exceção
 * (a rota responde 500 e a Kiwify reenvia). Sem Subscription, retorna "ignored".
 */
export async function processKiwifyEvent(
  deps: ProcessDeps,
  event: NormalizedEvent,
): Promise<"duplicate" | "processed" | "ignored"> {
  if (await deps.store.hasEvent(event.eventKey)) return "duplicate";

  let email = event.email;
  let sck = event.sck;
  let saleRevoked = false;

  // Consulta a venda em toda aprovação/renovação (com credenciais configuradas,
  // ou seja, com deps.sales). Nos demais eventos de acesso, só quando falta sck
  // ou e-mail. Falha da API segue sem ela.
  const alwaysConsult = event.eventType === "order_approved" || event.eventType === "subscription_renewed";
  const missingData = !sck || !email;
  if (
    deps.sales &&
    event.orderId &&
    (alwaysConsult || (isAccessEventType(event.eventType) && missingData))
  ) {
    const sale = await deps.sales.lookupSale(event.orderId);
    if (sale) {
      sck = sck ?? sale.sck;
      email = email ?? sale.email;
      saleRevoked = sale.status === "refunded" || sale.status === "chargedback";
    }
  }

  let linkUserId: string | null = null;
  if (sck && UUID_PATTERN.test(sck) && isAccessEventType(event.eventType)) {
    if (await deps.store.userExists(sck)) linkUserId = sck;
  }

  const enriched: NormalizedEvent = { ...event, email, sck };
  const ctx: ReduceContext = {
    now: deps.now(),
    planIds: deps.planIds,
    saleRevoked,
    linkUserId,
  };

  const gap = await grantGap(deps.store, enriched, ctx);
  if (gap === "no_subscription") {
    logError(
      "kiwify webhook: evento de acesso sem assinatura ignorado",
      new GrantGapError(event.eventType, gap, orderReference(event.orderId)),
    );
    return "ignored";
  }
  if (gap !== null) throw new GrantGapError(event.eventType, gap);

  // Linha da assinatura do evento. Em estorno/chargeback, também a linha cujo
  // order_id é o pedido estornado (quando for outra): ela não pode ficar ativa.
  const targets = [event.subscriptionKey];
  if (REVOCATION_EVENT_TYPES.includes(event.eventType) && event.orderId) {
    const byOrder = await deps.store.findSubscriptionsByOrderId(event.orderId);
    for (const row of byOrder) {
      if (!targets.includes(row.subscription_key)) targets.push(row.subscription_key);
    }
  }

  for (const key of targets) {
    // A linha secundária não recebe e-mail nem vínculo do payload: são do pedido
    // que ela ainda não tem, não do evento.
    const isPrimary = key === event.subscriptionKey;
    await writeSubscriptionRow(
      deps.store,
      key,
      isPrimary ? enriched : { ...enriched, email: null, sck: null },
      isPrimary ? ctx : { ...ctx, linkUserId: null },
    );
  }

  await deps.store.recordEvent({
    eventKey: event.eventKey,
    eventType: event.eventType,
    orderId: event.orderId,
    subscriptionKey: event.subscriptionKey,
  });
  return "processed";
}

/** Adaptador do Supabase. Recebe o admin client (service_role). */
export function createSupabaseBillingStore(client: SupabaseClient<Database>): BillingStore {
  return {
    async hasEvent(eventKey) {
      const { data, error } = await client
        .from("billing_events")
        .select("event_key")
        .eq("event_key", eventKey)
        .maybeSingle();
      if (error) throw error;
      return data !== null;
    },

    async findSubscription(subscriptionKey) {
      const { data, error } = await client
        .from("subscriptions")
        .select(
          "subscription_key, order_id, email, user_id, plan, status, access_until, revoked_order_ids, updated_at",
        )
        .eq("subscription_key", subscriptionKey)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        ...data,
        plan: data.plan as PlanKey | null,
        status: data.status as SubscriptionStatus,
      };
    },

    async findSubscriptionsByOrderId(orderId) {
      const { data, error } = await client
        .from("subscriptions")
        .select(
          "subscription_key, order_id, email, user_id, plan, status, access_until, revoked_order_ids, updated_at",
        )
        .eq("order_id", orderId);
      if (error) throw error;
      return data.map((row) => ({
        ...row,
        plan: row.plan as PlanKey | null,
        status: row.status as SubscriptionStatus,
      }));
    },

    async insertSubscription(row) {
      const { error } = await client.from("subscriptions").insert(row);
      if (error?.code === "23505") return "conflict";
      if (error) throw error;
      return "inserted";
    },

    async updateSubscription(subscriptionKey, expectedUpdatedAt, row) {
      const { data, error } = await client
        .from("subscriptions")
        .update(row)
        .eq("subscription_key", subscriptionKey)
        .eq("updated_at", expectedUpdatedAt)
        .select("subscription_key");
      if (error) throw error;
      return data.length === 0 ? "conflict" : "updated";
    },

    async recordEvent(event) {
      const { error } = await client.from("billing_events").insert({
        event_key: event.eventKey,
        event_type: event.eventType,
        order_id: event.orderId,
        subscription_key: event.subscriptionKey,
      });
      if (error?.code === "23505") return "duplicate";
      if (error) throw error;
      return "inserted";
    },

    async userExists(userId) {
      const { data, error } = await client
        .from("users")
        .select("id")
        .eq("id", userId)
        .maybeSingle();
      if (error) throw error;
      return data !== null;
    },
  };
}
