// Aplicação de um evento do Stripe ao acesso. Três partes:
//   - reduceSubscription: função pura. Linha atual + assinatura lida na API + ação -> próxima linha.
//   - processStripeEvent: idempotência, leitura da API e gravação com controle de concorrência.
//   - createSupabaseBillingStore: adaptador do banco (recebe o admin client).
// Este arquivo não importa o admin client nem o SDK do Stripe: quem chama injeta as dependências,
// assim os testes rodam sem rede e sem o módulo `server-only`.

import type { SupabaseClient } from "@supabase/supabase-js";
import type Stripe from "stripe";

import type { Database } from "@/types/database.types";

import type { SubscriptionAction } from "./events.ts";
import { toBillingTask } from "./events.ts";
import type { PlanIds, PlanKey, SubscriptionStatus } from "./plans.ts";
import { REVOKED_STATUSES, resolvePlan, timeOf } from "./plans.ts";
import type { BillingStripe, SubscriptionSnapshot } from "./subscription.ts";

export type SubscriptionRow = {
  subscription_key: string;
  order_id: string | null;
  email: string | null;
  user_id: string | null;
  customer_id: string | null;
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
  /** Usuário existente indicado pelo metadata da assinatura, ou null. Vale só se a linha ainda não tem user_id. */
  linkUserId: string | null;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Assinatura ativa sem plano conhecido, ou sem data de fim do período. Sobe como erro (500):
 * o Stripe reenvia e nada é concedido nem gravado como processado.
 */
export class BillingGrantError extends Error {
  readonly reason: "unknown_price" | "no_access_date";
  constructor(reason: "unknown_price" | "no_access_date") {
    super(`billing: ${reason}`);
    this.name = "BillingGrantError";
    this.reason = reason;
  }
}

type MappedStatus = "active" | "late" | "canceled";

/**
 * Status do Stripe -> status do billing. Null: o evento não escreve nada
 * (incomplete e incomplete_expired ainda não são acesso; desconhecido não se chuta).
 */
export function mapStatus(status: string): MappedStatus | null {
  switch (status) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "paused":
    case "unpaid":
      return "late";
    case "canceled":
      return "canceled";
    default:
      return null;
  }
}

function iso(seconds: number): string {
  return new Date(seconds * 1000).toISOString();
}

function emptyRow(subscriptionKey: string): SubscriptionWrite {
  return {
    subscription_key: subscriptionKey,
    order_id: null,
    email: null,
    user_id: null,
    customer_id: null,
    plan: null,
    status: "active",
    access_until: null,
    revoked_order_ids: [],
  };
}

function toWrite(row: SubscriptionRow): SubscriptionWrite {
  return {
    subscription_key: row.subscription_key,
    order_id: row.order_id,
    email: row.email,
    user_id: row.user_id,
    customer_id: row.customer_id,
    plan: row.plan,
    status: row.status,
    access_until: row.access_until,
    revoked_order_ids: row.revoked_order_ids,
  };
}

/**
 * Próxima linha da assinatura, ou null quando nada muda (não escreve).
 *
 * Regras:
 *  - revoke (estorno total ou chargeback): status refunded/chargeback, access_until = agora,
 *    e a fatura entra em revoked_order_ids. Vale mesmo que a linha já esteja revogada.
 *  - sync/paid: a fatura mais recente (latest_invoice) já revogada bloqueia qualquer evento.
 *    Linha revogada só volta com a fatura paga mais recente, não revogada (action paid).
 *  - active/trialing: plano pelo price id e access_until = fim do período do item.
 *    access_until só avança com a fatura mais recente paga (status "paid" na API, ou o invoice.paid
 *    dela); sem a prova fica a data anterior (null em linha nova). Price id desconhecido lança
 *    BillingGrantError.
 *  - past_due/paused/unpaid: late. access_until nunca aumenta; unpaid vira agora. Plano não muda.
 *  - canceled: canceled, access_until = ended_at. Plano não muda.
 *  - incomplete/incomplete_expired/desconhecido: null.
 *
 * order_id = latest_invoice da API (ou a fatura revogada, se a API não tiver fatura).
 * customer_id vem da assinatura. user_id só é preenchido quando a linha ainda não tem um.
 */
/** Carência de uma renovação aberta e ainda não cobrada. */
export const RENEWAL_GRACE_MS = 24 * 60 * 60 * 1000;

export function reduceSubscription(
  current: SubscriptionRow | null,
  snapshot: SubscriptionSnapshot,
  action: SubscriptionAction,
  ctx: ReduceContext,
): SubscriptionWrite | null {
  const base: SubscriptionWrite = current ? toWrite(current) : emptyRow(snapshot.id);
  const latest = snapshot.latestInvoiceId;
  const withLinks = (next: SubscriptionWrite): SubscriptionWrite => ({
    ...next,
    customer_id: snapshot.customerId ?? next.customer_id,
    user_id: next.user_id ?? ctx.linkUserId,
    order_id: latest ?? next.order_id,
  });

  if (action.type === "revoke") {
    const revoked = base.revoked_order_ids.includes(action.invoiceId)
      ? base.revoked_order_ids
      : [...base.revoked_order_ids, action.invoiceId];
    return withLinks({
      ...base,
      status: action.status,
      access_until: ctx.now.toISOString(),
      plan: base.plan ?? resolvePlan(snapshot.priceId, ctx.planIds),
      revoked_order_ids: revoked,
      order_id: action.invoiceId,
    });
  }

  // Fatura mais recente já revogada: nenhum evento reativa. Estorno e chargeback são pegajosos.
  if (latest !== null && base.revoked_order_ids.includes(latest)) return null;

  const mapped = mapStatus(snapshot.status);
  if (mapped === null) return null;

  // Linha revogada só volta com a fatura paga que é a mais recente (e não revogada, já checado).
  if (current && REVOKED_STATUSES.includes(current.status)) {
    const reactivates = action.type === "paid" && action.invoiceId === latest && mapped === "active";
    if (!reactivates) return null;
  }

  const planFromPrice = resolvePlan(snapshot.priceId, ctx.planIds);
  switch (mapped) {
    case "active": {
      if (planFromPrice === null) throw new BillingGrantError("unknown_price");
      if (snapshot.currentPeriodEnd === null) throw new BillingGrantError("no_access_date");
      // Na renovação o Stripe já mostra active com o período novo antes de cobrar a fatura.
      const periodEnd = iso(snapshot.currentPeriodEnd);
      const paid = snapshot.latestInvoicePaid || (action.type === "paid" && action.invoiceId === latest);
      const advances = snapshot.currentPeriodEnd * 1000 > (timeOf(base.access_until) ?? 0);
      let accessUntil: string | null = periodEnd;
      if (advances && !paid) {
        accessUntil = base.access_until;
        // O Stripe só cobra a renovação cerca de 1 h depois de abrir o período: quem já pagava
        // ganha uma carência ancorada no início do período (não acumula entre eventos).
        const previous = timeOf(base.access_until);
        if (previous !== null && snapshot.currentPeriodStart !== null) {
          const grace = Math.min(
            snapshot.currentPeriodStart * 1000 + RENEWAL_GRACE_MS,
            snapshot.currentPeriodEnd * 1000,
          );
          if (grace > previous) accessUntil = new Date(grace).toISOString();
        }
      }
      return withLinks({
        ...base,
        status: "active",
        plan: planFromPrice,
        access_until: accessUntil,
      });
    }
    case "late":
      return withLinks({
        ...base,
        status: "late",
        plan: base.plan ?? planFromPrice,
        access_until: snapshot.status === "unpaid" ? ctx.now.toISOString() : base.access_until,
      });
    case "canceled":
      return withLinks({
        ...base,
        status: "canceled",
        plan: base.plan ?? planFromPrice,
        access_until: snapshot.endedAt === null ? base.access_until : iso(snapshot.endedAt),
      });
  }
}

export type RecordEventInput = {
  eventKey: string;
  eventType: string;
  orderId: string | null;
  subscriptionKey: string | null;
};

/** Porta de persistência. A implementação do Supabase está mais abaixo. */
export type BillingStore = {
  hasEvent(eventKey: string): Promise<boolean>;
  findSubscription(subscriptionKey: string): Promise<SubscriptionRow | null>;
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
  stripe: BillingStripe;
  planIds: PlanIds;
  now: () => Date;
};

export type ProcessOutcome = "unhandled" | "duplicate" | "processed" | "ignored";

const MAX_ATTEMPTS = 3;

/** user_id do metadata só vale se for um UUID de usuário existente. Qualquer outra coisa: null. */
async function linkUserIdFor(store: BillingStore, metadataUserId: string | null): Promise<string | null> {
  if (metadataUserId === null || !UUID_PATTERN.test(metadataUserId)) return null;
  return (await store.userExists(metadataUserId)) ? metadataUserId : null;
}

/**
 * Lê a linha e, depois, a assinatura na API; reduz e grava com comparação em updated_at.
 * A ordem importa: a API é lida depois da linha, então a foto da API é tão nova quanto
 * qualquer escrita que a linha já mostre. Uma escrita que cai depois da leitura da linha muda
 * updated_at e o CAS falha. Conflito: relê tudo e repete, até MAX_ATTEMPTS. Depois disso, erro.
 */
async function applyToSubscription(
  deps: ProcessDeps,
  subscriptionId: string,
  action: SubscriptionAction,
): Promise<void> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const current = await deps.store.findSubscription(subscriptionId);
    const snapshot = await deps.stripe.retrieveSubscription(subscriptionId);
    const linkUserId = current?.user_id ? null : await linkUserIdFor(deps.store, snapshot.metadataUserId);
    const next = reduceSubscription(current, snapshot, action, {
      now: deps.now(),
      planIds: deps.planIds,
      linkUserId,
    });
    if (next === null) return;

    const result = current
      ? await deps.store.updateSubscription(subscriptionId, current.updated_at, next)
      : await deps.store.insertSubscription(next);
    if (result === "updated" || result === "inserted") return;
  }
  throw new BillingConflictError();
}

/**
 * Aplica um evento. Ordem: tipo não tratado -> "unhandled" (nada é lido nem gravado);
 * event.id já gravado -> "duplicate"; resolve a tarefa (cobrança -> assinatura, na API);
 * aplica à assinatura; só depois grava o evento. Erro (banco, API, preço desconhecido)
 * sobe como exceção e o evento não fica gravado: o Stripe reenvia.
 */
export async function processStripeEvent(deps: ProcessDeps, event: Stripe.Event): Promise<ProcessOutcome> {
  const task = toBillingTask(event);
  if (task === null) return "unhandled";
  if (await deps.store.hasEvent(event.id)) return "duplicate";

  let target: { subscriptionId: string; invoiceId: string | null; action: SubscriptionAction } | null = null;
  if (task.kind === "subscription") {
    target = task;
  } else if (task.kind === "charge") {
    const link = await deps.stripe.chargeSubscription(task.chargeId);
    if (link !== null) {
      target = {
        subscriptionId: link.subscriptionId,
        invoiceId: link.invoiceId,
        action: { type: "revoke", status: task.status, invoiceId: link.invoiceId },
      };
    }
  }

  if (target !== null) await applyToSubscription(deps, target.subscriptionId, target.action);

  await deps.store.recordEvent({
    eventKey: event.id,
    eventType: event.type,
    orderId: target?.invoiceId ?? null,
    subscriptionKey: target?.subscriptionId ?? null,
  });
  return target === null ? "ignored" : "processed";
}

const SUBSCRIPTION_COLUMNS =
  "subscription_key, order_id, email, user_id, customer_id, plan, status, access_until, revoked_order_ids, updated_at";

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
        .select(SUBSCRIPTION_COLUMNS)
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
