import assert from "node:assert/strict";
import test from "node:test";

import {
  readRevokedInvoiceIds,
  readStoredSubscriptions,
  STORED_SUBSCRIPTIONS_LIMIT,
} from "./stored-customers.ts";

type Row = { subscription_key: string; customer_id: string | null; updated_at: string };
type Step = [string, unknown[]];

/**
 * Cadeia falsa do PostgREST: registra cada passo da consulta e aplica o limit ao resultado, como
 * o banco faria. Os outros filtros ficam por conta do banco: o teste confere o que é pedido.
 */
function fakeClient(rows: Row[], error: Error | null = null) {
  const steps: Step[] = [];
  const chain = {
    from(table: string) {
      steps.push(["from", [table]]);
      return chain;
    },
    select(columns: string) {
      steps.push(["select", [columns]]);
      return chain;
    },
    eq(column: string, value: unknown) {
      steps.push(["eq", [column, value]]);
      return chain;
    },
    not(column: string, operator: string, value: unknown) {
      steps.push(["not", [column, operator, value]]);
      return chain;
    },
    order(column: string, options: unknown) {
      steps.push(["order", [column, options]]);
      return chain;
    },
    limit(count: number) {
      steps.push(["limit", [count]]);
      return Promise.resolve({ data: error ? null : rows.slice(0, count), error });
    },
  };
  return { client: chain as unknown as Parameters<typeof readStoredSubscriptions>[0], steps };
}

function stripeRow(index: number): Row {
  return {
    subscription_key: `sub_${index}`,
    customer_id: `cus_${index}`,
    // sub_1 é o mais novo: a data cai conforme o índice sobe.
    updated_at: `2026-06-${String(8 - index).padStart(2, "0")}T00:00:00.000Z`,
  };
}

test("assinaturas salvas: pede no banco no máximo 5, da mais recente, sem manuais nem sem cliente", async () => {
  const rows = [1, 2, 3, 4, 5, 6, 7].map(stripeRow);
  const { client, steps } = fakeClient(rows);

  const result = await readStoredSubscriptions(client, "user-1");

  assert.equal(STORED_SUBSCRIPTIONS_LIMIT, 5);
  assert.deepEqual(
    result.map((row) => row.subscriptionKey),
    ["sub_1", "sub_2", "sub_3", "sub_4", "sub_5"],
  );
  assert.deepEqual(steps, [
    ["from", ["subscriptions"]],
    ["select", ["subscription_key, customer_id"]],
    ["eq", ["user_id", "user-1"]],
    ["not", ["customer_id", "is", null]],
    ["not", ["subscription_key", "like", "manual:%"]],
    ["order", ["updated_at", { ascending: false }]],
    ["limit", [5]],
  ]);
});

test("assinaturas salvas: linha sem customer_id não entra no resultado", async () => {
  const rows = [stripeRow(1), { ...stripeRow(2), customer_id: null }, stripeRow(3)];
  const { client } = fakeClient(rows);

  const result = await readStoredSubscriptions(client, "user-1");

  assert.deepEqual(result, [
    { subscriptionKey: "sub_1", customerId: "cus_1" },
    { subscriptionKey: "sub_3", customerId: "cus_3" },
  ]);
});

test("assinaturas salvas: erro do banco sobe para quem chama", async () => {
  const { client } = fakeClient([], new Error("db down"));

  await assert.rejects(readStoredSubscriptions(client, "user-1"), /db down/);
});

/** Cadeia falsa para a leitura de revogadas: termina em eq, como a consulta real. */
function fakeRevokedClient(rows: { revoked_order_ids: string[] }[], error: Error | null = null) {
  const steps: Step[] = [];
  const chain = {
    from(table: string) {
      steps.push(["from", [table]]);
      return chain;
    },
    select(columns: string) {
      steps.push(["select", [columns]]);
      return chain;
    },
    eq(column: string, value: unknown) {
      steps.push(["eq", [column, value]]);
      return Promise.resolve({ data: error ? null : rows, error });
    },
  };
  return { client: chain as unknown as Parameters<typeof readRevokedInvoiceIds>[0], steps };
}

test("faturas revogadas: lê revoked_order_ids só das linhas do próprio usuário, sem teto", async () => {
  const { client, steps } = fakeRevokedClient([
    { revoked_order_ids: ["in_1"] },
    { revoked_order_ids: [] },
    { revoked_order_ids: ["in_1", "in_2"] },
  ]);

  const result = await readRevokedInvoiceIds(client, "user-1");

  assert.deepEqual(result, ["in_1", "in_2"]);
  assert.deepEqual(steps, [
    ["from", ["subscriptions"]],
    ["select", ["revoked_order_ids"]],
    ["eq", ["user_id", "user-1"]],
  ]);
});

test("faturas revogadas: erro do banco sobe para quem chama", async () => {
  const { client } = fakeRevokedClient([], new Error("db down"));

  await assert.rejects(readRevokedInvoiceIds(client, "user-1"), /db down/);
});
