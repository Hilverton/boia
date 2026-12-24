"use client";

import { useCallback, useRef, useState } from "react";
import { X } from "lucide-react";

import { openBillingPage, postBilling, type BillingResponse } from "@/components/billing/billing-actions";
import { canSubscribe, type BillingPlan, type BillingStatus } from "@/components/billing/billing-state";
import { DialogContent, DialogDescription, DialogPrimitive, DialogTitle, Dialog } from "@/components/ui/dialog";
import { useMessages } from "@/i18n/client";
import { billingMessages } from "@/i18n/messages/app-billing";

const PLANS: readonly BillingPlan[] = ["essencial", "completo"];

const checkoutRequest = (plan: BillingPlan) => () => postBilling("/api/billing/checkout", { plan });
const portalRequest = () => postBilling("/api/billing/portal");

/** Um pedido de checkout ou de portal por vez: enquanto roda, os botões ficam desabilitados. */
function useBillingPage() {
  const t = useMessages(billingMessages);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async (send: () => Promise<BillingResponse>) => {
      if (inFlight.current) return;
      inFlight.current = true;
      setPending(true);
      setError(null);
      try {
        setError(
          await openBillingPage({
            send,
            openTab: () => window.open("", "_blank"),
            assignCurrentTab: (url) => window.location.assign(url),
            fallbackError: t.requestError,
          }),
        );
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [t.requestError],
  );

  return { pending, error, run };
}

function PlanCard({
  plan,
  status,
  pending,
  onSubscribe,
}: {
  plan: BillingPlan;
  status: BillingStatus | null;
  pending: boolean;
  onSubscribe: (plan: BillingPlan) => void;
}) {
  const t = useMessages(billingMessages);
  const name = t.planNames[plan];
  const features = plan === "essencial" ? t.essencialFeatures : t.completoFeatures;
  const isCurrent = status?.plan === plan;
  const showSubscribe = status !== null && canSubscribe(status, plan);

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
      {showSubscribe ? (
        <button
          type="button"
          disabled={pending}
          onClick={() => onSubscribe(plan)}
          aria-label={`${t.subscribe}: ${name} (${t.newTab})`}
          className="mt-auto flex w-full cursor-pointer items-center justify-center rounded-xl bg-[#3ECF8E] py-2.5 text-sm font-semibold text-[#1C1C1C] transition-colors hover:bg-[#24B47E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3ECF8E] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {t.subscribe}
        </button>
      ) : null}
    </article>
  );
}

/**
 * Modal de planos: plano atual, aviso de atraso, planos à venda para assinar e, com assinatura
 * no Stripe, o botão do portal (troca de plano e cancelamento).
 */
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
  const { pending, error, run } = useBillingPage();
  const manage = status?.manage === true;
  const hasCheckout = status !== null && (status.checkout.essencial || status.checkout.completo);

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
          {PLANS.map((plan) => (
            <PlanCard
              key={plan}
              plan={plan}
              status={status}
              pending={pending}
              onSubscribe={(chosen) => void run(checkoutRequest(chosen))}
            />
          ))}
        </div>

        {error ? (
          <p role="alert" className="text-xs text-red-300">
            {error}
          </p>
        ) : null}

        {manage ? (
          <section className="flex flex-col gap-2 border-t border-[#3A3A3A] pt-4 text-xs">
            <p id="billing-manage-body" className="text-[#B5B5B5]">
              {t.manageBody}
            </p>
            <button
              type="button"
              disabled={pending}
              onClick={() => void run(portalRequest)}
              aria-label={`${t.manageAction} (${t.newTab})`}
              aria-describedby="billing-manage-body"
              className="flex w-full cursor-pointer items-center justify-center rounded-xl bg-[#3ECF8E] py-2.5 text-sm font-semibold text-[#1C1C1C] transition-colors hover:bg-[#24B47E] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3ECF8E] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {t.manageAction}
            </button>
          </section>
        ) : null}

        {manage || hasCheckout ? null : (
          <p className="text-xs text-[#8F8F8F]">{t.noCheckout}</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
