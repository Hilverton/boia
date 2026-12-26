import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { connection } from "next/server";

import type { Locale } from "@/i18n/config";
import { billingHistoryMessages, billingMessages } from "@/i18n/messages/app-billing";
import { getLocale } from "@/i18n/server";
import {
  formatInvoiceAmount,
  formatInvoiceDate,
  type InvoiceEntry,
  type InvoiceStatus,
} from "@/lib/billing/invoice-history";
import { loadInvoiceHistory } from "@/lib/billing/invoices";
import { verifySession } from "@/lib/dal";

type HistoryText = (typeof billingHistoryMessages)[Locale];

const STATUS_TONE: Record<InvoiceStatus, string> = {
  paid: "bg-[#3ECF8E]/16 text-[#24B47E]",
  open: "bg-[#F5B84A]/16 text-[#E0A23A]",
  void: "bg-[#333333] text-[#B5B5B5]",
  uncollectible: "bg-[#333333] text-[#B5B5B5]",
  refunded: "bg-[#F06A6A]/16 text-[#F28B8B]",
};

/**
 * Histórico de pagamentos do usuário logado. Sessão, idioma e Stripe são leituras da requisição:
 * a página põe este componente atrás de um Suspense.
 */
export async function BillingHistory() {
  // Mesmo cuidado do layout: o relógio fica fora do shell prerenderizado.
  await connection();
  const { userId } = await verifySession();
  const locale = await getLocale();
  const t = billingHistoryMessages[locale];
  const history = await loadInvoiceHistory(userId);

  return (
    <main className="min-h-screen bg-[#1C1C1C] px-4 py-8 text-[#EDEDED] sm:px-8">
      <div className="mx-auto max-w-4xl">
        <Link
          href="/app"
          className="inline-flex items-center gap-2 text-xs font-medium text-[#B5B5B5] transition-colors hover:text-white"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          {t.back}
        </Link>
        <h1 className="mt-4 text-xl font-semibold">{t.title}</h1>
        <p className="mt-1 text-sm text-[#8F8F8F]">{t.description}</p>

        <div className="mt-6">
          {history.state === "unavailable" ? (
            <p role="status" className="rounded-xl border border-[#3A3A3A] bg-[#242424] p-6 text-sm text-[#B5B5B5]">
              {t.unavailable}
            </p>
          ) : history.invoices.length === 0 ? (
            <p role="status" className="rounded-xl border border-[#3A3A3A] bg-[#242424] p-6 text-sm text-[#B5B5B5]">
              {t.empty}
            </p>
          ) : (
            <InvoiceTable invoices={history.invoices} locale={locale} t={t} />
          )}
        </div>
      </div>
    </main>
  );
}

function InvoiceTable({
  invoices,
  locale,
  t,
}: {
  invoices: InvoiceEntry[];
  locale: Locale;
  t: HistoryText;
}) {
  return (
    <div className="overflow-x-auto rounded-xl border border-[#3A3A3A] bg-[#242424]">
      <table className="w-full min-w-[40rem] border-collapse text-left text-sm">
        <caption className="sr-only">{t.tableCaption}</caption>
        <thead className="border-b border-[#3A3A3A] text-xs text-[#8F8F8F]">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">{t.columns.date}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t.columns.plan}</th>
            <th scope="col" className="px-4 py-3 text-right font-medium">{t.columns.amount}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t.columns.status}</th>
            <th scope="col" className="px-4 py-3 font-medium">{t.columns.documents}</th>
          </tr>
        </thead>
        <tbody>
          {invoices.map((invoice) => (
            <tr key={invoice.id} className="border-b border-[#3A3A3A] last:border-b-0">
              <td className="whitespace-nowrap px-4 py-3">
                <time dateTime={new Date(invoice.createdAt * 1000).toISOString()}>
                  {formatInvoiceDate(invoice.createdAt, locale)}
                </time>
              </td>
              <td className="px-4 py-3">
                {invoice.plan === null ? "—" : billingMessages[locale].planNames[invoice.plan]}
              </td>
              <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">
                {formatInvoiceAmount(invoice.total, invoice.currency, locale)}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONE[invoice.status]}`}
                >
                  {t.statuses[invoice.status]}
                </span>
              </td>
              <td className="whitespace-nowrap px-4 py-3">
                <div className="flex items-center gap-3">
                  <DocumentLink href={invoice.receiptUrl} label={t.receipt} newTab={t.newTab} />
                  <DocumentLink href={invoice.pdfUrl} label={t.pdf} newTab={t.newTab} />
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Link externo só quando a URL é https (ver invoice-history.ts). Sem link, um travessão. */
function DocumentLink({ href, label, newTab }: { href: string | null; label: string; newTab: string }) {
  if (href === null) return <span className="text-[#666666]">—</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-[#3ECF8E] underline-offset-4 transition-colors hover:text-[#24B47E] hover:underline"
    >
      {label}
      <span className="sr-only"> ({newTab})</span>
    </a>
  );
}

/**
 * Enquanto as faturas carregam. Fica sem texto: o idioma só se conhece na requisição, e o shell
 * prerenderizado não pode depender dele.
 */
export function BillingHistorySkeleton() {
  return (
    <div className="min-h-screen bg-[#1C1C1C] px-4 py-8 sm:px-8" aria-hidden="true">
      <div className="mx-auto max-w-4xl motion-safe:animate-pulse">
        <div className="h-4 w-24 rounded bg-[#333333]" />
        <div className="mt-4 h-6 w-56 rounded bg-[#333333]" />
        <div className="mt-6 h-64 rounded-xl border border-[#3A3A3A] bg-[#242424]" />
      </div>
    </div>
  );
}
