// Histórico de faturas do usuário (funções puras, sem rede nem banco). A leitura do Stripe entra
// por uma porta (BillingInvoicesPort); stripe.ts implementa a porta sobre o SDK. Entram só as
// faturas dos clientes salvos do usuário. Rascunhos ficam de fora.

import type { PlanIds, PlanKey } from "./plans.ts";
import { resolvePlan } from "./plans.ts";
import type { StoredSubscription } from "./stored-customers.ts";

/** Teto de faturas mostradas, somando todos os clientes do usuário. */
export const INVOICE_HISTORY_LIMIT = 100;

/** Linha de uma fatura, já lida do SDK. */
export type InvoiceLine = {
  /** Valor em centavos. Pode ser negativo (crédito de proração). */
  amount: number;
  /** Price id da linha (pricing.price_details.price), ou null. */
  priceId: string | null;
  /** Linha de proração (invoice_item_details ou subscription_item_details). */
  proration: boolean;
};

/** Fatura como a porta a entrega. As URLs chegam cruas: a validação é deste módulo. */
export type InvoiceRecord = {
  id: string;
  /** Data de criação em segundos (Unix), como o Stripe envia. */
  createdAt: number;
  currency: string;
  /** Total em unidades menores da moeda (centavos). */
  total: number;
  /** Status do Stripe: draft, open, paid, uncollectible, void, ou outro. */
  status: string | null;
  receiptUrl: string | null;
  pdfUrl: string | null;
  lines: readonly InvoiceLine[];
};

/** Porta de leitura de faturas. Erro sobe: quem chama decide. */
export type BillingInvoicesPort = {
  /** Faturas de um cliente, da mais recente para a mais antiga, sem rascunhos, até INVOICE_HISTORY_LIMIT. */
  listInvoices(customerId: string): Promise<InvoiceRecord[]>;
};

export type InvoiceStatus = "paid" | "open" | "void" | "uncollectible" | "refunded";

export type InvoiceEntry = {
  id: string;
  createdAt: number;
  plan: PlanKey | null;
  total: number;
  currency: string;
  status: InvoiceStatus;
  /** Página do recibo no Stripe. Só https; qualquer outro link vira null. */
  receiptUrl: string | null;
  /** PDF da fatura. Só https; qualquer outro link vira null. */
  pdfUrl: string | null;
};

const CURRENCY_PATTERN = /^[A-Za-z]{3}$/;

/** URL normalizada se for https; null para qualquer outra coisa (http, javascript:, lixo, ausente). */
export function httpsUrlOrNull(value: string | null): string | null {
  if (value === null) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Plano da fatura: o primeiro price id de linha que resolvePlan reconhece. Em fatura com proração,
 * só conta a linha cobrada (valor positivo): o crédito do plano antigo não define o plano.
 */
export function planOfInvoice(lines: readonly InvoiceLine[], planIds: PlanIds): PlanKey | null {
  const charged = lines.filter((line) => line.amount > 0);
  const hasProration = lines.some((line) => line.proration);
  const pool = hasProration && charged.length > 0 ? charged : lines;
  for (const line of pool) {
    const plan = resolvePlan(line.priceId, planIds);
    if (plan !== null) return plan;
  }
  return null;
}

/**
 * Status exibido, ou null (fica de fora). Rascunho e status desconhecido não entram: não se chuta.
 * Fatura com estorno registrado pelo webhook (revoked_order_ids) aparece como reembolsada.
 */
function statusOf(record: InvoiceRecord, revoked: ReadonlySet<string>): InvoiceStatus | null {
  if (record.status === "draft") return null;
  if (revoked.has(record.id)) return "refunded";
  switch (record.status) {
    case "paid":
      return "paid";
    case "open":
      return "open";
    case "void":
      return "void";
    case "uncollectible":
      return "uncollectible";
    default:
      return null;
  }
}

/**
 * Faturas já mapeadas: sem rascunho, sem duplicata, mais recentes primeiro, no máximo
 * INVOICE_HISTORY_LIMIT. Dado malformado (moeda ou valor fora do formato) rejeita a lista inteira:
 * nada de descartar item ruim em silêncio.
 */
export function toInvoiceEntries(
  records: readonly InvoiceRecord[],
  options: { revokedInvoiceIds: ReadonlySet<string>; planIds: PlanIds },
): InvoiceEntry[] {
  for (const record of records) {
    if (!CURRENCY_PATTERN.test(record.currency)) throw new Error("billing: invoice currency");
    if (!Number.isSafeInteger(record.total)) throw new Error("billing: invoice total");
    if (!Number.isFinite(record.createdAt)) throw new Error("billing: invoice date");
    for (const line of record.lines) {
      if (!Number.isSafeInteger(line.amount)) throw new Error("billing: invoice line amount");
    }
  }

  const seen = new Set<string>();
  const entries: InvoiceEntry[] = [];
  for (const record of records) {
    if (seen.has(record.id)) continue;
    seen.add(record.id);
    const status = statusOf(record, options.revokedInvoiceIds);
    if (status === null) continue;
    entries.push({
      id: record.id,
      createdAt: record.createdAt,
      plan: planOfInvoice(record.lines, options.planIds),
      total: record.total,
      currency: record.currency.toUpperCase(),
      status,
      receiptUrl: httpsUrlOrNull(record.receiptUrl),
      pdfUrl: httpsUrlOrNull(record.pdfUrl),
    });
  }

  entries.sort((a, b) => b.createdAt - a.createdAt || compareIdsDesc(a.id, b.id));
  return entries.slice(0, INVOICE_HISTORY_LIMIT);
}

function compareIdsDesc(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? 1 : -1;
}

/**
 * Histórico do usuário: lê as faturas de cada cliente salvo (linhas manual: ficam de fora) e junta
 * tudo. Uma leitura que falha rejeita o conjunto inteiro; quem chama mostra o estado de erro.
 */
export async function readInvoiceHistory(
  port: BillingInvoicesPort,
  input: {
    stored: readonly StoredSubscription[];
    revokedInvoiceIds: readonly string[];
    planIds: PlanIds;
  },
): Promise<InvoiceEntry[]> {
  const customerIds = [
    ...new Set(
      input.stored
        .filter((row) => !row.subscriptionKey.startsWith("manual:"))
        .map((row) => row.customerId),
    ),
  ];
  const batches = await Promise.all(customerIds.map((customerId) => port.listInvoices(customerId)));
  return toInvoiceEntries(batches.flat(), {
    revokedInvoiceIds: new Set(input.revokedInvoiceIds),
    planIds: input.planIds,
  });
}

/** Valor da fatura no idioma do usuário. As casas decimais vêm da própria moeda (JPY 0, BRL 2). */
export function formatInvoiceAmount(total: number, currency: string, locale: string): string {
  const formatter = new Intl.NumberFormat(locale, { style: "currency", currency });
  // A moeda sempre resolve as casas; o 2 é só o tipo ser opcional.
  const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
  return formatter.format(total / 10 ** digits);
}

/** Data da fatura no idioma do usuário. O dia sai em UTC, para não depender do fuso do servidor. */
export function formatInvoiceDate(createdAt: number, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
    new Date(createdAt * 1000),
  );
}
