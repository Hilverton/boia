import assert from "node:assert/strict";
import test from "node:test";

import {
  currentAccess,
  isConfirmedEmail,
  normalizeEmail,
  planIdsFromEnv,
  resolvePlan,
} from "./plans.ts";

const NOW = new Date("2026-12-22T12:00:00.000Z");
const FUTURE = "2027-01-20T03:00:00.000Z";
const PAST = "2026-11-20T03:00:00.000Z";

test("plans: ids vêm do ambiente e vazio conta como ausente", () => {
  assert.deepEqual(
    planIdsFromEnv({ KIWIFY_PLAN_ID_ESSENCIAL: " e-1 ", KIWIFY_PLAN_ID_COMPLETO: "" }),
    { essencial: "e-1" },
  );
  assert.deepEqual(planIdsFromEnv({}), {});
});

test("plans: resolvePlan só casa id configurado e exato", () => {
  const ids = { essencial: "e-1", completo: "c-1" };
  assert.equal(resolvePlan("e-1", ids), "essencial");
  assert.equal(resolvePlan("c-1", ids), "completo");
  assert.equal(resolvePlan("E-1", ids), null);
  assert.equal(resolvePlan("desconhecido", ids), null);
  assert.equal(resolvePlan(null, ids), null);
  assert.equal(resolvePlan(undefined, ids), null);
  assert.equal(resolvePlan("", ids), null);
});

test("plans: sem o id configurado, nenhum plano casa", () => {
  assert.equal(resolvePlan("e-1", {}), null);
  assert.equal(resolvePlan("", {}), null);
});

test("plans: id de teste resolve para essencial fora de produção (development, test e NODE_ENV ausente)", () => {
  for (const env of [
    { NODE_ENV: "development", KIWIFY_PLAN_ID_TESTE: " t-1 " },
    { NODE_ENV: "test", KIWIFY_PLAN_ID_TESTE: "t-1" },
    { KIWIFY_PLAN_ID_TESTE: "t-1" },
  ]) {
    const ids = planIdsFromEnv(env);
    assert.deepEqual(ids, { teste: "t-1" }, JSON.stringify(env));
    assert.equal(resolvePlan("t-1", ids), "essencial", JSON.stringify(env));
    assert.equal(resolvePlan("teste", ids), null, JSON.stringify(env));
  }
});

test("plans: id de teste é ignorado em produção (os ids do webhook saem daqui)", () => {
  const ids = planIdsFromEnv({ NODE_ENV: "production", KIWIFY_PLAN_ID_TESTE: "t-1" });
  assert.deepEqual(ids, {});
  assert.equal(resolvePlan("t-1", ids), null);
});

test("plans: KIWIFY_PLAN_ID_ESSENCIAL continua valendo com o id de teste configurado", () => {
  const ids = planIdsFromEnv({
    NODE_ENV: "development",
    KIWIFY_PLAN_ID_ESSENCIAL: "e-1",
    KIWIFY_PLAN_ID_COMPLETO: "c-1",
    KIWIFY_PLAN_ID_TESTE: "t-1",
  });
  assert.equal(resolvePlan("e-1", ids), "essencial");
  assert.equal(resolvePlan("t-1", ids), "essencial");
  assert.equal(resolvePlan("c-1", ids), "completo");
  assert.equal(resolvePlan("t-2", ids), null);

  const prod = planIdsFromEnv({
    NODE_ENV: "production",
    KIWIFY_PLAN_ID_ESSENCIAL: "e-1",
    KIWIFY_PLAN_ID_TESTE: "t-1",
  });
  assert.equal(resolvePlan("e-1", prod), "essencial");
  assert.equal(resolvePlan("t-1", prod), null);
});

test("plans: id de teste vazio ou só com espaços conta como ausente", () => {
  assert.deepEqual(planIdsFromEnv({ NODE_ENV: "development", KIWIFY_PLAN_ID_TESTE: "   " }), {});
});

test("currentAccess: sem linhas válidas, não há plano", () => {
  assert.deepEqual(currentAccess([], NOW), { plan: null, late: false, accessUntil: null });
  assert.deepEqual(
    currentAccess([{ plan: "essencial", status: "active", access_until: PAST }], NOW),
    { plan: null, late: false, accessUntil: null },
  );
});

test("currentAccess: completo vence essencial", () => {
  const access = currentAccess(
    [
      { plan: "essencial", status: "active", access_until: FUTURE },
      { plan: "completo", status: "active", access_until: "2027-02-20T03:00:00.000Z" },
    ],
    NOW,
  );
  assert.equal(access.plan, "completo");
  assert.equal(access.accessUntil, "2027-02-20T03:00:00.000Z");
});

test("currentAccess: refunded e chargeback não dão acesso, mesmo com data futura", () => {
  for (const status of ["refunded", "chargeback"]) {
    assert.equal(
      currentAccess([{ plan: "completo", status, access_until: FUTURE }], NOW).plan,
      null,
    );
  }
});

test("currentAccess: plano sem id conhecido (null) não dá acesso", () => {
  assert.equal(currentAccess([{ plan: null, status: "active", access_until: FUTURE }], NOW).plan, null);
});

test("currentAccess: atraso aparece como late no plano vigente", () => {
  const access = currentAccess([{ plan: "essencial", status: "late", access_until: FUTURE }], NOW);
  assert.equal(access.plan, "essencial");
  assert.equal(access.late, true);
});

test("currentAccess: access_until igual a agora já não vale", () => {
  assert.equal(
    currentAccess([{ plan: "essencial", status: "active", access_until: NOW.toISOString() }], NOW).plan,
    null,
  );
});

test("isConfirmedEmail: só vale com e-mail e as duas datas de confirmação", () => {
  const sent = "2026-12-01T00:00:00.000Z";
  const confirmed = "2026-12-01T00:05:00.000Z";
  assert.equal(
    isConfirmedEmail({ email: "a@x.com", email_confirmed_at: confirmed, confirmation_sent_at: sent }),
    true,
  );
  // Conta auto-confirmada: não tem confirmation_sent_at.
  assert.equal(
    isConfirmedEmail({ email: "a@x.com", email_confirmed_at: confirmed, confirmation_sent_at: null }),
    false,
  );
  assert.equal(
    isConfirmedEmail({ email: "a@x.com", email_confirmed_at: null, confirmation_sent_at: sent }),
    false,
  );
  assert.equal(
    isConfirmedEmail({ email: null, email_confirmed_at: confirmed, confirmation_sent_at: sent }),
    false,
  );
  assert.equal(isConfirmedEmail({}), false);
});

test("normalizeEmail: minúsculas e sem espaços; vazio vira null", () => {
  assert.equal(normalizeEmail("  Ana@Example.COM "), "ana@example.com");
  assert.equal(normalizeEmail("   "), null);
  assert.equal(normalizeEmail(undefined), null);
});
