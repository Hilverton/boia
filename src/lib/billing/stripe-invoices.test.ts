import assert from "node:assert/strict";
import test from "node:test";

import Stripe from "stripe";

import { INVOICE_HISTORY_LIMIT } from "./invoice-history.ts";
import { createStripeInvoicesPort } from "./stripe.ts";

/**
 * Cliente falso do SDK: `invoices.list` devolve um iterável assíncrono sobre as faturas dadas
 * (como a paginação automática). Conta quantas faturas foram puxadas e registra os parâmetros.
 */
function fakeStripe(items: unknown[], failAfter: number | null = null) {
  const calls: unknown[] = [];
  const state = { pulled: 0 };
  const client = {
    invoices: {
      list(params: unknown) {
        calls.push(params);
        return (async function* () {
          for (const [index, item] of items.entries()) {
            if (failAfter !== null && index === failAfter) throw new Error("stripe down");
            state.pulled += 1;
            yield item;
          }
        })();
      },
    },
  };
  return { client: client as unknown as Stripe, calls, state };
}

function apiInvoice(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    created: 1_767_225_600,
    currency: "brl",
    total: 2000,
    status: "paid",
    hosted_invoice_url: `https://invoice.stripe.com/i/${id}`,
    invoice_pdf: `https://pay.stripe.com/invoice/${id}/pdf`,
    lines: {
      data: [
        {
          amount: 2000,
          pricing: { price_details: { price: "price_essencial_teste", product: "prod_teste" } },
          parent: { invoice_item_details: null, subscription_item_details: null },
        },
      ],
    },
    ...overrides,
  };
}

test("faturas: pede só o cliente informado, com limite 100", async () => {
  const { client, calls } = fakeStripe([apiInvoice("in_1")]);

  await createStripeInvoicesPort(client).listInvoices("cus_teste");

  assert.deepEqual(calls, [{ customer: "cus_teste", limit: INVOICE_HISTORY_LIMIT }]);
  assert.equal(INVOICE_HISTORY_LIMIT, 100);
});

test("faturas: rascunho não conta no teto e a leitura para em 100 faturas", async () => {
  const drafts = Array.from({ length: 5 }, (_, i) => apiInvoice(`in_draft_${i}`, { status: "draft" }));
  const paid = Array.from({ length: 150 }, (_, i) => apiInvoice(`in_${i}`));
  const { client, state } = fakeStripe([...drafts, ...paid]);

  const result = await createStripeInvoicesPort(client).listInvoices("cus_teste");

  assert.equal(result.length, 100);
  assert.equal(result[0].id, "in_0");
  assert.equal(result[99].id, "in_99");
  assert.ok(result.every((record) => !record.id.startsWith("in_draft")));
  // 5 rascunhos + 100 faturas puxadas; a lista não é lida até o fim.
  assert.equal(state.pulled, 105);
});

test("faturas: poucas faturas voltam todas, na ordem da API", async () => {
  const { client } = fakeStripe([apiInvoice("in_2"), apiInvoice("in_1", { status: "void" })]);

  const result = await createStripeInvoicesPort(client).listInvoices("cus_teste");

  assert.deepEqual(
    result.map((record) => [record.id, record.status]),
    [
      ["in_2", "paid"],
      ["in_1", "void"],
    ],
  );
});

test("faturas: preço da linha como id puro ou objeto; proração de item de fatura ou de assinatura", async () => {
  const withLines = apiInvoice("in_mix", {
    lines: {
      data: [
        {
          amount: -500,
          pricing: { price_details: { price: "price_essencial_teste", product: "prod_teste" } },
          parent: {
            invoice_item_details: { proration: true },
            subscription_item_details: null,
          },
        },
        {
          amount: 2000,
          pricing: { price_details: { price: { id: "price_completo_teste" }, product: "prod_teste" } },
          parent: {
            invoice_item_details: null,
            subscription_item_details: { proration: true },
          },
        },
        {
          amount: 0,
          pricing: null,
          parent: null,
        },
      ],
    },
  });
  const { client } = fakeStripe([withLines]);

  const [record] = await createStripeInvoicesPort(client).listInvoices("cus_teste");

  assert.deepEqual(record.lines, [
    { amount: -500, priceId: "price_essencial_teste", proration: true },
    { amount: 2000, priceId: "price_completo_teste", proration: true },
    { amount: 0, priceId: null, proration: false },
  ]);
});

test("faturas: campos de data, moeda, total e links chegam crus; ausentes viram null", async () => {
  const { client } = fakeStripe([
    apiInvoice("in_1", {
      created: 1_767_225_600,
      currency: "usd",
      total: 4900,
      hosted_invoice_url: undefined,
      invoice_pdf: "http://pdf.teste/x",
    }),
  ]);

  const [record] = await createStripeInvoicesPort(client).listInvoices("cus_teste");

  assert.equal(record.createdAt, 1_767_225_600);
  assert.equal(record.currency, "usd");
  assert.equal(record.total, 4900);
  assert.equal(record.receiptUrl, null);
  assert.equal(record.pdfUrl, "http://pdf.teste/x");
});

test("faturas: erro da API sobe para quem chama", async () => {
  const { client } = fakeStripe([apiInvoice("in_1"), apiInvoice("in_2")], 1);

  await assert.rejects(createStripeInvoicesPort(client).listInvoices("cus_teste"), /stripe down/);
});
