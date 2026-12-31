import assert from "node:assert/strict";
import test from "node:test";

import { apiBillingMessages } from "../../i18n/messages/api-billing.ts";

import {
  checkAccess,
  denialMessage,
  toolDenial,
  type AccessReads,
  type AccessUser,
} from "./enforce.ts";
import { GATE_ACTIONS, type GateAction } from "./gate.ts";
import type { CurrentAccess, PlanKey } from "./plans.ts";

const T = apiBillingMessages["pt-BR"];
const USER_ID = "11111111-1111-4111-8111-111111111111";
const ON = { BILLING_ENFORCEMENT: "on" };
const OFF = {};

/** Usuário com e-mail confirmado: o caso em que o acesso também casa compras por e-mail. */
const USER: AccessUser = {
  id: USER_ID,
  email: "pessoa@example.com",
  email_confirmed_at: "2026-01-01T00:00:00Z",
  confirmation_sent_at: "2026-01-01T00:00:00Z",
};

/** Leituras falsas que contam as chamadas e podem falhar. */
function fakeReads(options: {
  plan?: PlanKey | null;
  counts?: Partial<Record<GateAction, number>>;
  failAccess?: boolean;
  failCount?: boolean;
}) {
  const calls: string[] = [];
  const seen: AccessUser[] = [];
  const access = async (user: AccessUser): Promise<CurrentAccess> => {
    calls.push("access");
    seen.push(user);
    if (options.failAccess) throw new Error("falha simulada no acesso");
    return { plan: options.plan ?? null, late: false, accessUntil: null };
  };
  const count = async (action: GateAction, userId: string): Promise<number> => {
    calls.push(`count:${action}:${userId}`);
    if (options.failCount) throw new Error("falha simulada na contagem");
    return options.counts?.[action] ?? 0;
  };
  const reads: AccessReads = { access, count };
  return { reads, calls, seen };
}

test("checkAccess: flag desligada libera toda ação sem nenhuma leitura", async () => {
  for (const action of GATE_ACTIONS) {
    const r = fakeReads({ plan: null, failAccess: true });
    const check = await checkAccess({ env: OFF, user: USER, action, reads: r.reads });
    assert.deepEqual(check, { status: "allowed" }, action);
    assert.deepEqual(r.calls, [], action);
  }
});

test("checkAccess: sem plano nega com subscription_required, sem contar", async () => {
  for (const action of GATE_ACTIONS) {
    const r = fakeReads({ plan: null });
    const check = await checkAccess({ env: ON, user: USER, action, reads: r.reads });
    assert.deepEqual(check, { status: "denied", code: "subscription_required" }, action);
    assert.deepEqual(r.calls, ["access"], action);
  }
});

test("checkAccess: essencial no teto de projetos (3) nega; abaixo (2) passa", async () => {
  const atLimit = fakeReads({ plan: "essencial", counts: { project_create: 3 } });
  assert.deepEqual(
    await checkAccess({ env: ON, user: USER, action: "project_create", reads: atLimit.reads }),
    { status: "denied", code: "plan_limit" },
  );
  assert.deepEqual(atLimit.calls, ["access", `count:project_create:${USER_ID}`]);

  const below = fakeReads({ plan: "essencial", counts: { project_create: 2 } });
  assert.deepEqual(
    await checkAccess({ env: ON, user: USER, action: "project_create", reads: below.reads }),
    { status: "allowed" },
  );
});

test("checkAccess: essencial no teto de elementos (15) nega; abaixo (14) passa", async () => {
  const atLimit = fakeReads({ plan: "essencial", counts: { element_create: 15 } });
  assert.deepEqual(
    await checkAccess({ env: ON, user: USER, action: "element_create", reads: atLimit.reads }),
    { status: "denied", code: "plan_limit" },
  );

  const below = fakeReads({ plan: "essencial", counts: { element_create: 14 } });
  assert.deepEqual(
    await checkAccess({ env: ON, user: USER, action: "element_create", reads: below.reads }),
    { status: "allowed" },
  );
});

test("checkAccess: completo passa e não conta recursos", async () => {
  for (const action of ["generate", "project_create", "element_create"] as const) {
    const r = fakeReads({ plan: "completo", counts: { project_create: 99, element_create: 99 } });
    assert.deepEqual(
      await checkAccess({ env: ON, user: USER, action, reads: r.reads }),
      { status: "allowed" },
      action,
    );
    assert.deepEqual(r.calls, ["access"], action);
  }
});

test("checkAccess: essencial pode gerar (sem teto) e não pode o que é do Completo", async () => {
  const r = fakeReads({ plan: "essencial" });
  assert.deepEqual(await checkAccess({ env: ON, user: USER, action: "generate", reads: r.reads }), {
    status: "allowed",
  });
  assert.deepEqual(r.calls, ["access"]);
  assert.deepEqual(
    await checkAccess({ env: ON, user: USER, action: "share", reads: fakeReads({ plan: "essencial" }).reads }),
    { status: "denied", code: "plan_required" },
  );
});

test("checkAccess: falha na leitura do acesso ou da contagem nega (unavailable), nunca libera", async () => {
  assert.deepEqual(
    await checkAccess({
      env: ON,
      user: USER,
      action: "project_create",
      reads: fakeReads({ plan: "completo", failAccess: true }).reads,
    }),
    { status: "unavailable" },
  );
  assert.deepEqual(
    await checkAccess({
      env: ON,
      user: USER,
      action: "element_create",
      reads: fakeReads({ plan: "essencial", failCount: true }).reads,
    }),
    { status: "unavailable" },
  );
});

test("checkAccess: entrega ao acesso o próprio usuário, com os campos de confirmação", async () => {
  const r = fakeReads({ plan: "completo" });
  await checkAccess({ env: ON, user: USER, action: "generate", reads: r.reads });
  assert.equal(r.seen.length, 1);
  assert.equal(r.seen[0], USER);
});

test("denialMessage: textos de apiBillingMessages, com o teto do Essencial", () => {
  assert.equal(denialMessage("subscription_required", "generate", T), T.subscriptionRequired);
  assert.equal(denialMessage("plan_required", "share", T), T.planRequired);
  assert.equal(denialMessage("plan_limit", "project_create", T), T.planLimitProjects(3));
  assert.equal(denialMessage("plan_limit", "element_create", T), T.planLimitElements(15));
});

test("toolDenial: flag desligada não lê o usuário nem o acesso", async () => {
  let lookups = 0;
  const r = fakeReads({ plan: null, failAccess: true });
  const denial = await toolDenial({
    env: OFF,
    userId: USER_ID,
    action: "project_create",
    loadUser: async () => {
      lookups += 1;
      return USER;
    },
    reads: r.reads,
  });
  assert.equal(denial, null);
  assert.equal(lookups, 0);
  assert.deepEqual(r.calls, []);
});

test("toolDenial: o usuário sai de loadUser, pelo id recebido (o do token)", async () => {
  const ids: string[] = [];
  const denial = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "generate",
    loadUser: async (id) => {
      ids.push(id);
      return USER;
    },
    reads: fakeReads({ plan: "completo" }).reads,
  });
  assert.equal(denial, null);
  assert.deepEqual(ids, [USER_ID]);
});

test("toolDenial: usuário que não existe mais nega com não autenticado, sem ler acesso", async () => {
  const r = fakeReads({ plan: "completo" });
  const denial = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "generate",
    loadUser: async () => null,
    reads: r.reads,
  });
  assert.equal(denial, T.notAuthenticated);
  assert.deepEqual(r.calls, []);
});

test("toolDenial: falha ao ler o usuário nega com indisponível, sem ler acesso", async () => {
  const r = fakeReads({ plan: "completo" });
  const denial = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "generate",
    loadUser: async () => {
      throw new Error("falha simulada no Auth");
    },
    reads: r.reads,
  });
  assert.equal(denial, T.unavailable);
  assert.deepEqual(r.calls, []);
});

test("toolDenial: sem assinatura, teto e falha de leitura viram as mensagens da web", async () => {
  const none = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "element_create",
    loadUser: async () => USER,
    reads: fakeReads({ plan: null }).reads,
  });
  assert.equal(none, T.subscriptionRequired);

  const limit = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "element_create",
    loadUser: async () => USER,
    reads: fakeReads({ plan: "essencial", counts: { element_create: 15 } }).reads,
  });
  assert.equal(limit, T.planLimitElements(15));

  const broken = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "project_create",
    loadUser: async () => USER,
    reads: fakeReads({ plan: "essencial", failCount: true }).reads,
  });
  assert.equal(broken, T.unavailable);
});

test("toolDenial: completo, e essencial abaixo do teto, devolve null", async () => {
  const complete = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "project_create",
    loadUser: async () => USER,
    reads: fakeReads({ plan: "completo", counts: { project_create: 50 } }).reads,
  });
  assert.equal(complete, null);

  const below = await toolDenial({
    env: ON,
    userId: USER_ID,
    action: "project_create",
    loadUser: async () => USER,
    reads: fakeReads({ plan: "essencial", counts: { project_create: 2 } }).reads,
  });
  assert.equal(below, null);
});
