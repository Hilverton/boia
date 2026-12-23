// URL de checkout da Kiwify para cada plano (função pura). A URL base vem do ambiente
// (KIWIFY_CHECKOUT_URL_ESSENCIAL / KIWIFY_CHECKOUT_URL_COMPLETO); aqui só anexamos
// e-mail, nome e sck (id do usuário, para o webhook casar a compra com a conta).

import type { PlanKey } from "./plans.ts";

export const CHECKOUT_ENV: Record<PlanKey, string> = {
  essencial: "KIWIFY_CHECKOUT_URL_ESSENCIAL",
  completo: "KIWIFY_CHECKOUT_URL_COMPLETO",
};

export type CheckoutBuyer = {
  userId: string;
  email?: string | null;
  name?: string | null;
};

/** URL de compra do plano, ou null se a variável estiver ausente, vazia, inválida ou não for https. */
export function checkoutUrl(
  plan: PlanKey,
  buyer: CheckoutBuyer,
  env: Record<string, string | undefined>,
): string | null {
  const raw = env[CHECKOUT_ENV[plan]]?.trim();
  if (!raw) return null;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;

  const email = buyer.email?.trim();
  if (email) url.searchParams.set("email", email);
  const name = buyer.name?.trim();
  if (name) url.searchParams.set("name", name);
  url.searchParams.set("sck", buyer.userId);
  return url.toString();
}
