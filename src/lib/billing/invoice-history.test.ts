import assert from "node:assert/strict";
import test from "node:test";

import {
  formatInvoiceAmount,
  formatInvoiceDate,
  httpsUrlOrNull,
  INVOICE_HISTORY_LIMIT,
  planOfInvoice,
  readInvoiceHistory,
  toInvoiceEntries,
  type BillingInvoicesPort,
  type InvoiceLine,
  type InvoiceRecord,
} from "./invoice-history.ts";

const PLAN_IDS = { essencial: "price_essencial_teste", completo: "price_completo_teste" };
const BASE = 1_767_225_600; // 2026-01-01T00:00:00Z, em segundos

function line(overrides: Partial<InvoiceLine> = {}): InvoiceLine {
  return { amount: 2000, priceId: PLAN_IDS.essencial, proration: false, ...overrides };
}

function invoice(overrides: Partial<InvoiceRecord> & { id: string }): InvoiceRecord {
  return {
    createdAt: BASE,
    currency: "brl",
    total: 2000,
    status: "paid",
    receiptUrl: "https://invoice.stripe.com/i/acct_teste/recibo",
    pdfUrl: "https://pay.stripe.com/invoice/teste/pdf",
    lines: [line()],
    ...overrides,
  };
}

/** Porta falsa: devolve as faturas de cada cliente e registra quais clientes foram consultados. */
function fakePort(byCustomer: Record<string, InvoiceRecord[]>) {
  const calls: string[] = [];
  const port: BillingInvoicesPort = {
    async listInvoices(customerId) {
      calls.push(customerId);
      return byCustomer[customerId] ?? [];
    },
  };
  return { port, calls };
}

function view(records: InvoiceRecord[], revoked: string[] = []) {
  return toInvoiceEntries(records, {
    revokedInvoiceIds: new Set(revoked),
    planIds: PLAN_IDS,
  });
}

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

test("status: paid, open, void e uncollectible saem como estão", () => {
  const entries = view([
    invoice({ id: "in_paid", status: "paid", createdAt: BASE + 4 }),
    invoice({ id: "in_open", status: "open", createdAt: BASE + 3 }),
    invoice({ id: "in_void", status: "void", createdAt: BASE + 2 }),
    invoice({ id: "in_unc", status: "uncollectible", createdAt: BASE + 1 }),
  ]);
  assert.deepEqual(
    entries.map((entry) => [entry.id, entry.status]),
    [
      ["in_paid", "paid"],
      ["in_open", "open"],
      ["in_void", "void"],
      ["in_unc", "uncollectible"],
    ],
  );
});

test("status: rascunho, status desconhecido e status ausente ficam de fora", () => {
  const entries = view([
    invoice({ id: "in_draft", status: "draft" }),
    invoice({ id: "in_weird", status: "processing" }),
    invoice({ id: "in_null", status: null }),
    invoice({ id: "in_ok", status: "paid" }),
  ]);
  assert.deepEqual(
    entries.map((entry) => entry.id),
    ["in_ok"],
  );
});

test("rascunho com id revogado continua fora: o estorno não faz rascunho aparecer como reembolsado", () => {
  assert.deepEqual(view([invoice({ id: "in_draft", status: "draft" })], ["in_draft"]), []);
});

test("reembolso: fatura com id em revoked_order_ids aparece como refunded, mesmo paga no Stripe", () => {
  const entries = view(
    [invoice({ id: "in_1", status: "paid" }), invoice({ id: "in_2", status: "paid", createdAt: BASE + 1 })],
    ["in_1"],
  );
  assert.deepEqual(
    entries.map((entry) => [entry.id, entry.status]),
    [
      ["in_2", "paid"],
      ["in_1", "refunded"],
    ],
  );
});

test("reembolso: vale também sobre fatura em aberto ou anulada", () => {
  const entries = view(
    [invoice({ id: "in_open", status: "open" }), invoice({ id: "in_void", status: "void" })],
    ["in_open", "in_void"],
  );
  assert.deepEqual(
    entries.map((entry) => entry.status),
    ["refunded", "refunded"],
  );
});

// ---------------------------------------------------------------------------
// Plano e proração
// ---------------------------------------------------------------------------

test("plano: price id de linha resolvido pelos ids configurados; desconhecido ou ausente vira null", () => {
  assert.equal(planOfInvoice([line({ priceId: PLAN_IDS.essencial })], PLAN_IDS), "essencial");
  assert.equal(planOfInvoice([line({ priceId: PLAN_IDS.completo })], PLAN_IDS), "completo");
  assert.equal(planOfInvoice([line({ priceId: "price_outro_teste" })], PLAN_IDS), null);
  assert.equal(planOfInvoice([line({ priceId: null })], PLAN_IDS), null);
  assert.equal(planOfInvoice([line({ priceId: "" })], {}), null);
});

test("plano: proração de upgrade usa a linha cobrada (positiva), não o crédito do plano antigo", () => {
  const upgrade = [
    line({ amount: -1000, priceId: PLAN_IDS.essencial, proration: true }),
    line({ amount: 4000, priceId: PLAN_IDS.completo, proration: true }),
  ];
  assert.equal(planOfInvoice(upgrade, PLAN_IDS), "completo");
});

test("plano: proração em que só o crédito tem plano conhecido não define o plano", () => {
  const credit = [
    line({ amount: -1000, priceId: PLAN_IDS.essencial, proration: true }),
    line({ amount: 500, priceId: "price_outro_teste", proration: true }),
  ];
  assert.equal(planOfInvoice(credit, PLAN_IDS), null);
});

test("plano: fatura sem proração usa as linhas na ordem, a primeira que resolve", () => {
  const lines = [line({ priceId: null }), line({ priceId: PLAN_IDS.completo })];
  assert.equal(planOfInvoice(lines, PLAN_IDS), "completo");
  const twoPlans = [line({ priceId: PLAN_IDS.essencial }), line({ priceId: PLAN_IDS.completo })];
  assert.equal(planOfInvoice(twoPlans, PLAN_IDS), "essencial");
});

test("plano: lista de linhas vazia vira null", () => {
  assert.equal(planOfInvoice([], PLAN_IDS), null);
});

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

test("links: só https; http, javascript:, data:, relativo, malformado e ausente são descartados", () => {
  assert.equal(httpsUrlOrNull("https://invoice.stripe.com/i/x"), "https://invoice.stripe.com/i/x");
  assert.equal(httpsUrlOrNull("http://invoice.stripe.com/i/x"), null);
  assert.equal(httpsUrlOrNull("javascript:alert(1)"), null);
  assert.equal(httpsUrlOrNull("data:text/html,oi"), null);
  assert.equal(httpsUrlOrNull("/i/x"), null);
  assert.equal(httpsUrlOrNull("https://"), null);
  assert.equal(httpsUrlOrNull(null), null);
});

test("links: link inseguro some da fatura, o resto da fatura continua", () => {
  const [entry] = view([
    invoice({
      id: "in_1",
      receiptUrl: "javascript:alert(1)",
      pdfUrl: "https://pay.stripe.com/invoice/teste/pdf",
    }),
  ]);
  assert.equal(entry.receiptUrl, null);
  assert.equal(entry.pdfUrl, "https://pay.stripe.com/invoice/teste/pdf");
  assert.equal(entry.status, "paid");
});

// ---------------------------------------------------------------------------
// Clientes consultados
// ---------------------------------------------------------------------------

test("sem cliente: nenhuma consulta e lista vazia", async () => {
  const { port, calls } = fakePort({});
  const none = await readInvoiceHistory(port, { stored: [], revokedInvoiceIds: [], planIds: PLAN_IDS });
  assert.deepEqual(none, []);
  assert.deepEqual(calls, []);
});

test("sem cliente: linhas manual: não geram consulta ao Stripe", async () => {
  const { port, calls } = fakePort({ cus_manual: [invoice({ id: "in_m" })] });
  const result = await readInvoiceHistory(port, {
    stored: [{ subscriptionKey: "manual:abc", customerId: "cus_manual" }],
    revokedInvoiceIds: [],
    planIds: PLAN_IDS,
  });
  assert.deepEqual(result, []);
  assert.deepEqual(calls, []);
});

test("clientes: consulta só os clientes das linhas salvas do usuário, sem repetir", async () => {
  const { port, calls } = fakePort({
    cus_a: [invoice({ id: "in_a" })],
    cus_b: [invoice({ id: "in_b", createdAt: BASE + 1 })],
  });
  const result = await readInvoiceHistory(port, {
    stored: [
      { subscriptionKey: "sub_1", customerId: "cus_a" },
      { subscriptionKey: "sub_2", customerId: "cus_b" },
      { subscriptionKey: "sub_3", customerId: "cus_a" },
      { subscriptionKey: "manual:x", customerId: "cus_manual" },
    ],
    revokedInvoiceIds: [],
    planIds: PLAN_IDS,
  });
  assert.deepEqual(calls, ["cus_a", "cus_b"]);
  assert.deepEqual(
    result.map((entry) => entry.id),
    ["in_b", "in_a"],
  );
});

test("revogadas: ids de todas as linhas do usuário marcam a fatura como reembolsada", async () => {
  const { port } = fakePort({ cus_a: [invoice({ id: "in_r", createdAt: BASE })] });
  const [entry] = await readInvoiceHistory(port, {
    stored: [{ subscriptionKey: "sub_1", customerId: "cus_a" }],
    revokedInvoiceIds: ["in_r"],
    planIds: PLAN_IDS,
  });
  assert.equal(entry.status, "refunded");
});

test("erro de uma consulta rejeita a lista inteira", async () => {
  const port: BillingInvoicesPort = {
    async listInvoices(customerId) {
      if (customerId === "cus_b") throw new Error("stripe down");
      return [invoice({ id: "in_a" })];
    },
  };
  await assert.rejects(
    readInvoiceHistory(port, {
      stored: [
        { subscriptionKey: "sub_1", customerId: "cus_a" },
        { subscriptionKey: "sub_2", customerId: "cus_b" },
      ],
      revokedInvoiceIds: [],
      planIds: PLAN_IDS,
    }),
    /stripe down/,
  );
});

// ---------------------------------------------------------------------------
// Limite e ordem
// ---------------------------------------------------------------------------

test("limite: no máximo 100 somando todos os clientes, os 100 mais recentes", async () => {
  const first = Array.from({ length: 100 }, (_, i) => invoice({ id: `in_a_${i}`, createdAt: BASE + i }));
  const second = Array.from({ length: 50 }, (_, i) =>
    invoice({ id: `in_b_${i}`, createdAt: BASE + 100 + i }),
  );
  const { port } = fakePort({ cus_a: first, cus_b: second });

  const result = await readInvoiceHistory(port, {
    stored: [
      { subscriptionKey: "sub_1", customerId: "cus_a" },
      { subscriptionKey: "sub_2", customerId: "cus_b" },
    ],
    revokedInvoiceIds: [],
    planIds: PLAN_IDS,
  });

  assert.equal(INVOICE_HISTORY_LIMIT, 100);
  assert.equal(result.length, 100);
  assert.equal(result[0].id, "in_b_49");
  assert.equal(result[49].id, "in_b_0");
  assert.equal(result[50].id, "in_a_99");
  assert.equal(result[99].id, "in_a_50");
});

test("ordem: da mais recente para a mais antiga; empate desempata pelo id, em ordem decrescente", () => {
  // A entrada vem com o empate em ordem crescente de id: só a ordenação explícita o inverte.
  const entries = view([
    invoice({ id: "in_antiga", createdAt: BASE }),
    invoice({ id: "in_nova", createdAt: BASE + 10 }),
    invoice({ id: "in_a", createdAt: BASE + 5 }),
    invoice({ id: "in_b", createdAt: BASE + 5 }),
  ]);
  assert.deepEqual(
    entries.map((entry) => entry.id),
    ["in_nova", "in_b", "in_a", "in_antiga"],
  );
});

test("duplicata do mesmo id aparece uma vez", () => {
  const entries = view([invoice({ id: "in_1" }), invoice({ id: "in_1" })]);
  assert.equal(entries.length, 1);
});

// ---------------------------------------------------------------------------
// Dado malformado
// ---------------------------------------------------------------------------

test("malformado: moeda fora do formato rejeita a lista inteira, sem filtrar o item", () => {
  assert.throws(() => view([invoice({ id: "in_ok" }), invoice({ id: "in_bad", currency: "real" })]), /currency/);
  assert.throws(() => view([invoice({ id: "in_bad", currency: "" })]), /currency/);
});

test("malformado: total não inteiro seguro ou linha com valor inválido rejeita a lista", () => {
  assert.throws(() => view([invoice({ id: "in_bad", total: 20.5 })]), /total/);
  assert.throws(() => view([invoice({ id: "in_bad", lines: [line({ amount: Number.NaN })] })]), /line amount/);
});

test("malformado: moeda válida sai em maiúsculas", () => {
  const [entry] = view([invoice({ id: "in_1", currency: "brl" })]);
  assert.equal(entry.currency, "BRL");
});

// ---------------------------------------------------------------------------
// Valor e data
// ---------------------------------------------------------------------------

test("valor: Intl no idioma do usuário, com as casas decimais da moeda", () => {
  const brl = formatInvoiceAmount(2000, "BRL", "pt-BR");
  assert.match(brl, /R\$/);
  assert.match(brl, /20,00/);

  const jpy = formatInvoiceAmount(1500, "JPY", "en-US");
  assert.match(jpy, /1,500/);
  assert.doesNotMatch(jpy, /\.00/);
});

test("data: o dia sai em UTC, qualquer que seja o fuso do servidor", () => {
  // Fixa um fuso a oeste de UTC para o teste valer em qualquer máquina.
  const previous = process.env.TZ;
  process.env.TZ = "America/Sao_Paulo";
  try {
    // 2025-12-31T23:30:00Z: em UTC ainda é 31 de dezembro.
    assert.equal(formatInvoiceDate(1_767_223_800, "en-US"), "Dec 31, 2025");
    // 2026-01-01T02:00:00Z: em UTC já é 1 de janeiro; em São Paulo ainda é 31 de dezembro.
    assert.equal(formatInvoiceDate(BASE + 7200, "en-US"), "Jan 1, 2026");
    assert.equal(formatInvoiceDate(BASE, "en-US"), "Jan 1, 2026");
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});
