// URL de checkout da Kiwify para cada plano (função pura). A URL base vem do ambiente
// (KIWIFY_CHECKOUT_URL_ESSENCIAL / KIWIFY_CHECKOUT_URL_COMPLETO / KIWIFY_CHECKOUT_URL_TESTE);
// aqui só anexamos e-mail, nome e sck (id do usuário, para o webhook casar a compra com a conta).
// A opção "teste" não existe fora de produção: em produção devolve null.

import { TEST_PLAN, testPlanEnabled, type PlanKey } from "./plans.ts";

export type CheckoutOption = PlanKey | typeof TEST_PLAN;

export const CHECKOUT_ENV: Record<CheckoutOption, string> = {
  essencial: "KIWIFY_CHECKOUT_URL_ESSENCIAL",
  completo: "KIWIFY_CHECKOUT_URL_COMPLETO",
  [TEST_PLAN]: "KIWIFY_CHECKOUT_URL_TESTE",
};

export type CheckoutBuyer = {
  userId: string;
  email?: string | null;
  name?: string | null;
};

/**
 * URL de compra do plano, ou null se a variável estiver ausente, vazia, inválida ou não for https.
 * A opção "teste" devolve null em produção, mesmo com a variável preenchida.
 */
export function checkoutUrl(
  plan: CheckoutOption,
  buyer: CheckoutBuyer,
  env: Record<string, string | undefined>,
): string | null {
  if (plan === TEST_PLAN && !testPlanEnabled(env)) return null;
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
