// Checkout de assinatura: escolhe o cliente do Stripe do usuário, recusa quando já há assinatura
// viva e expira as outras sessões abertas desse cliente. Toda chamada ao Stripe passa pela porta
// CheckoutPort, então a lógica é testada com fakes. A implementação real está em stripe.ts.

import type Stripe from "stripe";

import { buildCheckoutParams } from "./checkout.ts";

/** Cliente do Stripe, com o user_id do metadata dele (null quando não há). */
export type CustomerRef = { id: string; metadataUserId: string | null };

export type CheckoutSession = { id: string; url: string | null };

export type CheckoutPort = {
  /** Clientes do Stripe com este e-mail. */
  listCustomersByEmail(email: string): Promise<CustomerRef[]>;
  /** Cria o cliente com o user_id no metadata. A chave de idempotência vai para a criação. */
  createCustomer(input: { email: string | null; userId: string; idempotencyKey: string }): Promise<string>;
  /** Há assinatura viva no cliente (ver isLive em subscription.ts). */
  hasLiveSubscription(customerId: string): Promise<boolean>;
  /** Cria a sessão. Sem chave de idempotência: duas chamadas geram duas sessões. */
  createSession(params: Stripe.Checkout.SessionCreateParams): Promise<CheckoutSession>;
  /** Ids das sessões abertas (status open) do cliente. */
  listOpenSessions(customerId: string): Promise<string[]>;
  expireSession(sessionId: string): Promise<void>;
};

export type CheckoutRequest = {
  priceId: string;
  userId: string;
  /** E-mail do usuário, ou null. Sem ele não há busca por e-mail. */
  email: string | null;
  /** Origem de SITE_URL (https://host[:porta]), sem barra final. */
  origin: string;
  /** Clientes salvos do usuário, do mais recente para o mais antigo, sem repetição. */
  storedCustomerIds: string[];
};

export type CheckoutOutcome = { kind: "already_subscribed" } | { kind: "url"; url: string };

/** Chave da criação do cliente: uma por usuário, então duas abas caem no mesmo cliente. */
export function customerIdempotencyKey(userId: string): string {
  return `billing-customer:${userId}`;
}

/**
 * Inicia o checkout. Ordem: candidatos (salvos + clientes do Stripe com o e-mail e o user_id
 * certos) -> assinatura viva em qualquer candidato = already_subscribed, sem criar nada ->
 * cliente (o primeiro candidato, senão cria) -> sessão -> expira as outras abertas do cliente.
 * Erro em qualquer chamada sobe; se a sessão nova já existe, ela é expirada por melhor esforço.
 */
export async function startCheckout(port: CheckoutPort, request: CheckoutRequest): Promise<CheckoutOutcome> {
  // O webhook pode atrasar, então o salvo não basta: o Stripe é a fonte. Cliente sem user_id
  // no metadata, ou com outro user_id, nunca é adotado nem checado.
  const byEmail = request.email === null ? [] : await port.listCustomersByEmail(request.email);
  const matching = byEmail.filter((customer) => customer.metadataUserId === request.userId).map((customer) => customer.id);
  const candidates = [...new Set([...request.storedCustomerIds, ...matching])];

  for (const customerId of candidates) {
    if (await port.hasLiveSubscription(customerId)) return { kind: "already_subscribed" };
  }

  // Preferência: o salvo, depois o achado pelo e-mail. Só cria se não há nenhum.
  const customerId =
    candidates[0] ??
    (await port.createCustomer({
      email: request.email,
      userId: request.userId,
      idempotencyKey: customerIdempotencyKey(request.userId),
    }));

  const session = await port.createSession(
    buildCheckoutParams({ priceId: request.priceId, userId: request.userId, customerId, origin: request.origin }),
  );
  try {
    if (session.url === null) throw new Error("checkout: session without url");
    await expireOtherOpenSessions(port, customerId, session.id);
    return { kind: "url", url: session.url };
  } catch (error) {
    // A sessão nova não serve a ninguém sem a expiração das outras: some, por melhor esforço.
    await port.expireSession(session.id).catch(() => undefined);
    throw error;
  }
}

async function expireOtherOpenSessions(port: CheckoutPort, customerId: string, keepId: string): Promise<void> {
  const open = await port.listOpenSessions(customerId);
  const others = open.filter((id) => id !== keepId);
  // Tenta todas, mesmo se uma falhar; a falha aparece no fim.
  const results = await Promise.allSettled(others.map((id) => port.expireSession(id)));
  if (results.some((result) => result.status === "rejected")) {
    throw new Error("checkout: could not expire another open session");
  }
}
