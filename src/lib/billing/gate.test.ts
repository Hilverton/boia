import assert from "node:assert/strict";
import test from "node:test";

import { decideGate, GATE_ACTIONS, isEnforced, limitFor, type GateAction } from "./gate.ts";

const ALL: readonly GateAction[] = GATE_ACTIONS;

test("isEnforced: só o valor exato \"on\" liga o bloqueio", () => {
  assert.equal(isEnforced({ BILLING_ENFORCEMENT: "on" }), true);
  for (const value of [undefined, "", "off", "ON", "on ", "true", "1", "yes"]) {
    assert.equal(isEnforced({ BILLING_ENFORCEMENT: value }), false, `value=${JSON.stringify(value)}`);
  }
  assert.equal(isEnforced({}), false);
});

test("decideGate: flag desligada libera tudo, até sem plano e acima do teto", () => {
  for (const action of ALL) {
    assert.deepEqual(decideGate({ enforced: false, plan: null, action }), { allowed: true }, action);
    assert.deepEqual(
      decideGate({ enforced: false, plan: "essencial", action, count: 999 }),
      { allowed: true },
      action,
    );
  }
});

test("decideGate: sem plano ativo, toda ação protegida devolve subscription_required", () => {
  for (const action of ALL) {
    assert.deepEqual(
      decideGate({ enforced: true, plan: null, action, count: 0 }),
      { allowed: false, code: "subscription_required" },
      action,
    );
  }
});

test("decideGate: gerar vale para qualquer plano ativo, sem teto", () => {
  for (const plan of ["essencial", "completo"] as const) {
    assert.deepEqual(decideGate({ enforced: true, plan, action: "generate" }), { allowed: true });
  }
});

test("decideGate: skills e compartilhar exigem o Completo", () => {
  for (const action of ["skill_read", "skill_write", "share"] as const) {
    assert.deepEqual(decideGate({ enforced: true, plan: "essencial", action }), {
      allowed: false,
      code: "plan_required",
    });
    assert.deepEqual(decideGate({ enforced: true, plan: "completo", action }), { allowed: true });
  }
});

test("decideGate: essencial pode 2 projetos e não pode o 4º (teto 3, contagem inclui arquivados)", () => {
  assert.equal(limitFor("project_create", "essencial"), 3);
  assert.deepEqual(decideGate({ enforced: true, plan: "essencial", action: "project_create", count: 2 }), {
    allowed: true,
  });
  assert.deepEqual(decideGate({ enforced: true, plan: "essencial", action: "project_create", count: 3 }), {
    allowed: false,
    code: "plan_limit",
  });
  assert.deepEqual(decideGate({ enforced: true, plan: "essencial", action: "project_create", count: 4 }), {
    allowed: false,
    code: "plan_limit",
  });
});

test("decideGate: essencial pode 14 elementos e não pode o 15º (teto 15)", () => {
  assert.equal(limitFor("element_create", "essencial"), 15);
  assert.deepEqual(decideGate({ enforced: true, plan: "essencial", action: "element_create", count: 14 }), {
    allowed: true,
  });
  assert.deepEqual(decideGate({ enforced: true, plan: "essencial", action: "element_create", count: 15 }), {
    allowed: false,
    code: "plan_limit",
  });
});

test("decideGate: completo não tem teto de projetos nem de elementos", () => {
  assert.equal(limitFor("project_create", "completo"), null);
  assert.equal(limitFor("element_create", "completo"), null);
  assert.deepEqual(decideGate({ enforced: true, plan: "completo", action: "project_create", count: 10_000 }), {
    allowed: true,
  });
  assert.deepEqual(decideGate({ enforced: true, plan: "completo", action: "element_create", count: 10_000 }), {
    allowed: true,
  });
});

test("decideGate: ação com teto sem contagem não libera (erro de programação)", () => {
  assert.throws(
    () => decideGate({ enforced: true, plan: "essencial", action: "project_create" }),
    /count is required for project_create/,
  );
  assert.throws(() => decideGate({ enforced: true, plan: "essencial", action: "element_create" }));
});

test("decideGate: ações sem teto não exigem contagem", () => {
  assert.deepEqual(decideGate({ enforced: true, plan: "essencial", action: "generate" }), { allowed: true });
});

test("limitFor: sem plano ou ação sem teto devolve null", () => {
  assert.equal(limitFor("project_create", null), null);
  assert.equal(limitFor("generate", "essencial"), null);
  assert.equal(limitFor("skill_read", "essencial"), null);
});
