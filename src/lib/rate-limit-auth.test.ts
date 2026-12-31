import assert from "node:assert/strict";
import test from "node:test";

import { allowAuthAttempt, AUTH_LIMITS, clientIp } from "./rate-limit-auth.ts";

const headers = (values: Record<string, string>) => new Headers(values);

test("clientIp: X-Real-IP, depois o último item de X-Forwarded-For", () => {
  assert.equal(clientIp(headers({ "x-real-ip": "203.0.113.9", "x-forwarded-for": "1.1.1.1" })), "203.0.113.9");
  // O primeiro item é o que o cliente mandou; o proxy acrescenta no fim.
  assert.equal(clientIp(headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(headers({ "x-forwarded-for": "2001:DB8::1" })), "2001:db8::1");
});

test("clientIp: valor que não é IP é ignorado", () => {
  for (const value of ["", "unknown", "1.1.1.1:80", "<script>", "1.1.1.1,", "a".repeat(5000)]) {
    assert.equal(clientIp(headers({ "x-forwarded-for": value })), null, value.slice(0, 20));
  }
  assert.equal(clientIp(headers({})), null);
});

test("sem IP não há balde comum: e-mails diferentes não se bloqueiam", () => {
  for (let i = 0; i < 50; i += 1) {
    assert.equal(allowAuthAttempt("login", headers({}), `noip${i}@example.com`), true);
  }
});

test("IP barrado não gasta a cota do e-mail de outra pessoa; a janela reabre", () => {
  const attacker = headers({ "x-real-ip": "203.0.113.200" });
  const victim = "victim-budget@example.com";
  const { ip } = AUTH_LIMITS.login;
  for (let i = 0; i < ip.limit; i += 1) allowAuthAttempt("login", attacker, `x${i}@example.com`, () => 0);
  for (let i = 0; i < 50; i += 1) {
    assert.equal(allowAuthAttempt("login", attacker, victim, () => 0), false);
  }
  assert.equal(allowAuthAttempt("login", headers({ "x-real-ip": "203.0.113.201" }), victim, () => 0), true);
  assert.equal(allowAuthAttempt("login", attacker, victim, () => ip.windowMs), true);
});

test("o mesmo e-mail com outra caixa ou espaços gasta a mesma cota", () => {
  const variants = ["case@example.com", "CASE@Example.com", "  Case@example.COM  "];
  const attempt = (i: number) =>
    allowAuthAttempt("signup", headers({}), variants[i % variants.length], () => 0);
  for (let i = 0; i < AUTH_LIMITS.signup.email.limit; i += 1) assert.equal(attempt(i), true);
  for (let i = 0; i < variants.length; i += 1) assert.equal(attempt(i), false, variants[i]);
});
