import { Suspense } from "react";
import type { Metadata } from "next";

import { LocaleProvider } from "@/i18n/client";
import { billingMessages } from "@/i18n/messages/app-billing";
import { landingMessages } from "@/i18n/messages/app-landing";
import { getLocale, getMessages } from "@/i18n/server";

import { LandingContent } from "./LandingContent";

export async function generateMetadata(): Promise<Metadata> {
  const [t, billing] = await Promise.all([getMessages(landingMessages), getMessages(billingMessages)]);
  return {
    title: t.meta.title,
    description: t.meta.description(billing.prices.essencial),
  };
}

// locale vem da requisição: fica sob Suspense para não bloquear o prerender.
async function LocalizedLanding() {
  const locale = await getLocale();
  return (
    <LocaleProvider locale={locale}>
      <LandingContent />
    </LocaleProvider>
  );
}

export default function ConhecaPage() {
  return (
    <Suspense>
      <LocalizedLanding />
    </Suspense>
  );
}
