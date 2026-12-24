"use client";

import { X } from "lucide-react";

import { type BillingCheckoutOption, type BillingStatus } from "@/components/billing/billing-state";
import { DialogContent, DialogDescription, DialogPrimitive, DialogTitle, Dialog } from "@/components/ui/dialog";
import { useMessages } from "@/i18n/client";
import { billingMessages } from "@/i18n/messages/app-billing";

const PLANS: readonly BillingCheckoutOption[] = ["essencial", "completo"];
// O cartão "teste" (R$ 5) só aparece quando o servidor devolve o link; tem as features do essencial.
const TEST_CARD: BillingCheckoutOption = "teste";

function PlanCard({
  plan,
  status,
}: {
  plan: BillingCheckoutOption;
  status: BillingStatus | null;
}) {
  const t = useMessages(billingMessages);
  const name = t.planNames[plan];
  const features = plan === "completo" ? t.completoFeatures : t.essencialFeatures;
  const link = status?.checkout[plan] ?? null;
  const isCurrent = status?.plan === plan;

  return (
    <article
      aria-labelledby={`billing-plan-${plan}`}
      className={`flex flex-col gap-3 rounded-xl border bg-[#1C1C1C] p-4 ${
        isCurrent ? "border-[#3ECF8E]" : "border-[#3A3A3A]"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id={`billing-plan-${plan}`} className="text-sm font-bold text-white">
          {name}
        </h3>
        {isCurrent ? (
          <span className="rounded-full bg-[#3ECF8E]/16 px-2 py-0.5 text-[10px] font-semibold text-[#24B47E]">
            {t.current}
          </span>
        ) : null}
      </div>
      <p className="text-lg font-bold text-[#EDEDED]">{t.prices[plan]}</p>
      <ul aria-label={t.featuresLabel} className="flex flex-col gap-1.5 text-xs text-[#B5B5B5]">
        {features.map((feature) => (
          <li key={feature} className="flex gap-2">
            <span aria-hidden="true" className="text-[#3ECF8E]">
              •
            </span>
            <span>{feature}</span>
          </li>
        ))}
      </ul>
      {link !== null ? (
        <a
          href={link}
          aria-label={`${t.subscribe}: ${name}`}
          className="mt-auto flex w-full items-center justify-center rounded-xl bg-[#3ECF8E] py-2.5 text-sm font-semibold text-[#1C1C1C] transition-colors hover:bg-[#24B47E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3ECF8E]"
        >
          {t.subscribe}
        </a>
      ) : null}
    </article>
  );
}

/** Modal de planos: plano atual, aviso de atraso e os dois planos com link de compra quando houver. */
export function BillingModal({
  open,
  onOpenChange,
  status,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: BillingStatus | null;
}) {
  const t = useMessages(billingMessages);
  const hasCheckout =
    status !== null &&
    (status.checkout.essencial !== null ||
      status.checkout.completo !== null ||
      status.checkout.teste !== null);
  const cards: readonly BillingCheckoutOption[] =
    status !== null && status.checkout.teste !== null ? [...PLANS, TEST_CARD] : PLANS;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby="billing-modal-description">
        <div className="flex items-start justify-between gap-4 border-b border-[#3A3A3A] pb-4">
          <div className="min-w-0">
            <DialogTitle>{t.title}</DialogTitle>
            <DialogDescription id="billing-modal-description" className="mt-1">
              {t.description}
            </DialogDescription>
          </div>
          <DialogPrimitive.Close
            aria-label={t.close}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8F8F8F] transition-colors hover:bg-[#333333] hover:text-[#EDEDED]"
          >
            <X size={18} />
          </DialogPrimitive.Close>
        </div>

        {status?.late ? (
          <div role="status" className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
            <p className="font-semibold">{t.lateTitle}</p>
            <p className="mt-0.5">{t.lateBody}</p>
          </div>
        ) : null}

        <p className="text-xs text-[#B5B5B5]">
          {status?.plan ? t.currentPlan(t.planNames[status.plan]) : t.noPlan}
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          {cards.map((plan) => (
            <PlanCard key={plan} plan={plan} status={status} />
          ))}
        </div>

        {hasCheckout ? null : (
          <p className="text-xs text-[#8F8F8F]">{t.noCheckout}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
