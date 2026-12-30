import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Bricolage_Grotesque, Inter } from "next/font/google";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { LocaleProvider } from "@/i18n/client";
import { authLayoutMessages } from "@/i18n/messages/app-auth-layout";
import { landingMessages } from "@/i18n/messages/app-landing";
import { getLocale, getMessages } from "@/i18n/server";

// Mesmas famílias da landing, para a entrada do estúdio ter a mesma voz.
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-auth-display", display: "swap" });
const text = Inter({ subsets: ["latin"], variable: "--font-auth-text", display: "swap" });

// The tab title is the landing page's, on every /app route.
export async function generateMetadata(): Promise<Metadata> {
  const { meta } = await getMessages(landingMessages);
  return { title: meta.title };
}

async function LocalizedContent({ children }: { children: React.ReactNode }) {
  const locale = await getLocale();
  const t = await getMessages(authLayoutMessages);
  return (
    <LocaleProvider locale={locale}>
      <LocaleSwitcher className="absolute top-4 right-4" />
      <Link
        href="/"
        aria-label={t.homeLabel}
        className="mb-10 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--accent)]"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/web/primary-logo.png" alt="Palette Studio" className="h-10 w-auto" />
      </Link>
      {children}
    </LocaleProvider>
  );
}

async function PanelText() {
  const t = await getMessages(authLayoutMessages);
  return (
    <div>
      <p className="max-w-[14ch] text-5xl font-semibold leading-[1.05] tracking-tight text-balance font-[family-name:var(--font-auth-display)]">
        {t.title}
      </p>
      <p className="mt-4 max-w-[36ch] text-base">{t.text}</p>
    </div>
  );
}

/** Artes de elementos do estúdio; decorativas, por isso sem texto alternativo. */
function PanelArt() {
  const frame = "w-full rounded-xl object-cover aspect-video";
  return (
    <div className="grid grid-cols-2 gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/landing/personagem.jpg" alt="" width={800} height={450} className={`${frame} col-span-2`} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/landing/locacao.jpg" alt="" width={800} height={450} className={frame} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/landing/objeto.jpg" alt="" width={800} height={450} className={frame} />
    </div>
  );
}

export default function AuthLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <div
      className={`${display.variable} ${text.variable} grid min-h-screen grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] font-[family-name:var(--font-auth-text)]`}
    >
      <aside className="m-3 hidden items-center justify-center rounded-2xl bg-[var(--accent)] p-10 text-[var(--accent-ink)] lg:flex">
        {/* A largura segue a altura da janela, para texto e artes caberem juntos sem sobra nas telas largas. */}
        <div className="flex w-full max-w-[clamp(26rem,calc((100vh-22rem)*1.18),48rem)] flex-col gap-8">
          <Suspense>
            <PanelText />
          </Suspense>
          <PanelArt />
        </div>
      </aside>
      <main className="relative flex flex-col items-center justify-center px-4 py-20">
        <Suspense>
          <LocalizedContent>{children}</LocalizedContent>
        </Suspense>
      </main>
    </div>
  );
}
