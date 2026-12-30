import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { UserProvider } from "@/components/auth/UserProvider";
import { BillingProvider } from "@/components/billing/BillingProvider";
import { verifySession } from "@/lib/dal";
import { createClient } from "@/lib/supabase/server";
import { LocaleProvider } from "@/i18n/client";
import { landingMessages } from "@/i18n/messages/app-landing";
import { metadataMessages } from "@/i18n/messages/app-metadata";
import { getLocale, getMessages } from "@/i18n/server";

export async function generateMetadata(): Promise<Metadata> {
  // The tab title is the landing page's, on every /app route.
  const [{ description }, landing] = await Promise.all([getMessages(metadataMessages), getMessages(landingMessages)]);
  return { title: landing.meta.title, description };
}

// Second line of defense behind src/proxy.ts: verifies the session on the auth
// server and loads the profile (RLS: a user reads only their own row).
async function AuthGate({ children }: { children: React.ReactNode }) {
  // The session check reads the clock (token expiry). Opting into request time first keeps
  // that Date.now() out of the prerender, which Cache Components would otherwise reject.
  await connection();

  const { userId, email } = await verifySession();

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("users")
    .select("name")
    .eq("id", userId)
    .maybeSingle();

  const address = email ?? "";
  const locale = await getLocale();
  const name = profile?.name || address.split("@")[0] || metadataMessages[locale].accountFallback;

  return (
    <LocaleProvider locale={locale}>
      <UserProvider user={{ name, email: address }}>
        <BillingProvider>{children}</BillingProvider>
      </UserProvider>
    </LocaleProvider>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  // cookies() (used by the Supabase client) must run behind a Suspense boundary.
  return (
    <Suspense fallback={<div className="min-h-screen" />}>
      <AuthGate>{children}</AuthGate>
    </Suspense>
  );
}
