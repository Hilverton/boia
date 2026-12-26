"use client";

import React from "react";
import {
  ArrowRight,
  AtSign,
  ChevronDown,
  ExternalLink,
  Lock,
  Paperclip,
  Sparkles,
  Star,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { useBilling } from "@/components/billing/BillingProvider";
import { useMessages } from "@/i18n/client";
import { billingMessages } from "@/i18n/messages/app-billing";
import { helpPricingMessages } from "@/i18n/messages/app-help-pricing";

// Icons are keyed by the feature id, which is the same in every locale.
const FEATURE_ICONS: Record<string, LucideIcon> = {
  uploads: Paperclip,
  elements: AtSign,
  skills: Sparkles,
  favorites: Star,
};

interface HelpPricingViewProps {
  onOpenConfig: () => void;
}

export function HelpPricingView({ onOpenConfig }: HelpPricingViewProps) {
  const t = useMessages(helpPricingMessages);
  // Nomes, preços e recursos vêm do mesmo texto que a tela de assinatura usa.
  const billing = useMessages(billingMessages);
  const { openPlans } = useBilling();
  const plans = [
    { key: "essencial", features: billing.essencialFeatures },
    { key: "completo", features: billing.completoFeatures },
  ] as const;

  return (
    <div className="max-w-4xl mx-auto space-y-12 pb-36">
      {/* Hero Header */}
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#3ECF8E]/15 text-[#3ECF8E] border border-[#3ECF8E]/30 text-xs font-semibold">
          <Zap size={13} />
          {t.heroBadge}
        </div>
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#FFFFFF] tracking-tight">
          {t.heroTitle}
        </h1>
        <p className="text-sm md:text-base text-[#8F8F8F] max-w-xl mx-auto leading-relaxed">
          {t.heroText}
        </p>
      </div>

      {/* How to Connect Runware */}
      <section aria-labelledby="help-start" className="space-y-4">
        <h2 id="help-start" className="text-base font-bold text-white">
          {t.startTitle}
        </h2>
        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {t.steps.map((step, index) => (
            <li
              key={step.title}
              className="rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5 space-y-2"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3ECF8E]/15 text-[#3ECF8E] font-bold text-xs">
                {index + 1}
              </div>
              <h3 className="font-bold text-sm text-white">{step.title}</h3>
              <p className="text-xs text-[#8F8F8F] leading-relaxed">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Subscription plans */}
      <section aria-labelledby="help-plans" className="space-y-4">
        <div className="space-y-1">
          <h2 id="help-plans" className="text-base font-bold text-white">
            {t.plansTitle}
          </h2>
          <p className="text-xs text-[#8F8F8F] leading-relaxed">{t.plansText}</p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {plans.map(({ key, features }) => (
            <div key={key} className="rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5 space-y-3">
              <h3 className="font-bold text-sm text-white">{billing.planNames[key]}</h3>
              <p className="text-2xl font-extrabold tabular-nums text-[#3ECF8E]">
                {billing.prices[key]}
              </p>
              <ul className="space-y-1 text-xs text-[#8F8F8F]">
                {features.map((feature) => (
                  <li key={feature}>{feature}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={openPlans}
          className="rounded-xl border border-[#4A4A4A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#2E2E2E]"
        >
          {t.plansAction}
        </button>
      </section>

      {/* Providers: WaveSpeed is announced only, nothing to click yet */}
      <section aria-labelledby="help-providers" className="space-y-4">
        <h2 id="help-providers" className="text-base font-bold text-white">
          {t.providersTitle}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#3ECF8E]/30 bg-[#242424] p-5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-white">Runware</h3>
              <span className="rounded-full bg-[#3ECF8E]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#3ECF8E]">
                {t.available}
              </span>
            </div>
            <p className="text-xs text-[#8F8F8F] leading-relaxed">
              {t.runwareText}
            </p>
            <a
              href="https://runware.ai/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3ECF8E] hover:underline"
            >
              {t.openRunware}
              <ExternalLink size={12} />
            </a>
          </div>

          <div
            aria-disabled="true"
            className="rounded-2xl border border-dashed border-[#4A4A4A] bg-[#242424]/50 p-5 space-y-2 cursor-not-allowed select-none"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-[#8F8F8F]">{t.comingSoon}</h3>
              <Lock size={14} className="text-[#666666]" aria-hidden="true" />
            </div>
            <p className="text-xs text-[#666666] leading-relaxed">{t.comingSoonText}</p>
          </div>
        </div>
      </section>

      {/* Studio features */}
      <section aria-labelledby="help-features" className="space-y-4">
        <h2 id="help-features" className="text-base font-bold text-white">
          {t.featuresTitle}
        </h2>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {t.features.map(({ id, title, text }) => {
            const Icon = FEATURE_ICONS[id];
            return (
              <li
                key={id}
                className="flex gap-3 rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5"
              >
                <Icon size={18} className="shrink-0 text-[#3ECF8E]" aria-hidden="true" />
                <div className="space-y-1">
                  <h3 className="font-bold text-sm text-white">{title}</h3>
                  <p className="text-xs text-[#8F8F8F] leading-relaxed">{text}</p>
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {/* FAQ */}
      <section aria-labelledby="help-faq" className="space-y-3">
        <h2 id="help-faq" className="text-base font-bold text-white">
          {t.faqTitle}
        </h2>
        {t.faq.map((item) => (
          <details
            key={item.question}
            className="group rounded-xl border border-[#3A3A3A] bg-[#242424]"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold text-white [&::-webkit-details-marker]:hidden">
              {item.question}
              <ChevronDown
                size={16}
                className="shrink-0 text-[#8F8F8F] transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <p className="px-4 pb-4 text-xs text-[#8F8F8F] leading-relaxed">{item.answer}</p>
          </details>
        ))}
      </section>

      {/* CTA Box */}
      <div className="rounded-2xl border border-[#4A4A4A] bg-gradient-to-r from-[#2E2E2E] to-[#333333] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-base text-white">{t.ctaTitle}</h3>
          <p className="text-xs text-[#8F8F8F]">{t.ctaText}</p>
        </div>

        <button
          onClick={onOpenConfig}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider fire-button shrink-0"
        >
          <span>{t.ctaButton}</span>
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
