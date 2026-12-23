"use client";

import { useBilling } from "@/components/billing/BillingProvider";
import { useMessages } from "@/i18n/client";
import { billingMessages } from "@/i18n/messages/app-billing";

/** Aviso de pagamento atrasado para o estúdio. Não aparece sem atraso. */
export function BillingLateNotice() {
  const t = useMessages(billingMessages);
  const { status, openPlans } = useBilling();
  if (!status?.late) return null;

  return (
    <div
      role="status"
      className="mb-6 flex items-start gap-3 rounded-xl border border-amber-500/30 bg-[#2E2E2E] px-4 py-3 text-xs text-amber-200 shadow-lg shadow-black/40"
    >
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{t.lateTitle}</p>
        <p className="mt-0.5">{t.lateBody}</p>
      </div>
      <button
        type="button"
        onClick={openPlans}
        className="shrink-0 cursor-pointer rounded-lg border border-amber-500/40 px-2.5 py-1 font-semibold text-amber-100 transition-colors hover:bg-amber-500/15"
      >
        {t.lateAction}
      </button>
    </div>
  );
}
