// Limite de tentativas de login e cadastro, aplicado antes de chamar o Supabase Auth.
// O Supabase vê o IP do servidor do app, então sem isto um cliente gasta a cota de todos.
// Os contadores são os de rate-limit.ts: ficam na memória de cada instância.

import { isIP } from "node:net";

import { rateLimit } from "./rate-limit.ts";

type Budget = { limit: number; windowMs: number };

const MINUTE = 60_000;

/** `pair` é e-mail + IP: com ele, o teto só por e-mail pode ser alto e não trava o dono da conta. */
export const AUTH_LIMITS: Record<"login" | "signup", { ip: Budget; pair?: Budget; email: Budget }> = {
  login: {
    ip: { limit: 30, windowMs: 5 * MINUTE },
    pair: { limit: 10, windowMs: 15 * MINUTE },
    email: { limit: 50, windowMs: 15 * MINUTE },
  },
  signup: {
    ip: { limit: 5, windowMs: 15 * MINUTE },
    email: { limit: 5, windowMs: 15 * MINUTE },
  },
};

/**
 * IP do cliente como o proxy da hospedagem informa: X-Real-IP, ou o ÚLTIMO item de
 * X-Forwarded-For (o que o proxy acrescentou; os anteriores vêm do cliente). Sem proxy na
 * frente, os dois cabeçalhos são do cliente e só o limite por e-mail vale de fato.
 */
export function clientIp(headers: Headers): string | null {
  const candidates = [
    headers.get("x-real-ip"),
    headers.get("x-forwarded-for")?.split(",").at(-1),
  ];
  for (const candidate of candidates) {
    const ip = candidate?.trim().toLowerCase();
    if (ip && isIP(ip)) return ip;
  }
  return null;
}

/**
 * Conta a tentativa e diz se ela pode seguir. O IP vem primeiro: um IP barrado não gasta a cota
 * do e-mail. Sem IP identificável não há balde comum (um cliente travaria todos).
 */
export function allowAuthAttempt(
  action: "login" | "signup",
  headers: Headers,
  email: string,
  now?: () => number,
): boolean {
  const budgets = AUTH_LIMITS[action];
  const ip = clientIp(headers);
  if (ip && !rateLimit({ key: `auth:${action}:ip:${ip}`, ...budgets.ip, now }).ok) return false;
  const address = email.trim().toLowerCase();
  if (ip && budgets.pair) {
    const key = `auth:${action}:pair:${ip}:${address}`;
    if (!rateLimit({ key, ...budgets.pair, now }).ok) return false;
  }
  return rateLimit({ key: `auth:${action}:email:${address}`, ...budgets.email, now }).ok;
}
