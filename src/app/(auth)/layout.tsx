import { Suspense } from "react";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { LocaleProvider } from "@/i18n/client";
import { getLocale } from "@/i18n/server";

async function LocalizedContent({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  return (
    <LocaleProvider locale={locale}>
      <LocaleSwitcher className="absolute top-4 right-4" />
      {children}
    </LocaleProvider>
  );
}

export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-6">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/web/primary-logo.png" alt="Palette Studio" className="h-12 w-auto" />
      </div>
      <Suspense>
        <LocalizedContent>{children}</LocalizedContent>
      </Suspense>
    </main>
  );
}
