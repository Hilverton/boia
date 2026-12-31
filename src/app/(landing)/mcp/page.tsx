import { Suspense } from "react";
import { headers } from "next/headers";
import type { Metadata } from "next";

import { McpConnectPage } from "@/components/mcp/McpConnectPage";
import { LocaleProvider } from "@/i18n/client";
import { mcpMessages } from "@/i18n/messages/app-mcp";
import { getLocale, getMessages } from "@/i18n/server";
import { confirmOrigin } from "@/lib/auth-confirm";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getMessages(mcpMessages);
  return {
    title: t.meta.title,
    description: t.meta.description,
  };
}

/**
 * Endereço do servidor MCP: a origem do site (SITE_URL, a mesma regra do e-mail de confirmação;
 * nunca X-Forwarded-*) + /api/mcp. Sem origem confiável, devolve null e a página não mostra endereço.
 */
function serverUrlFor(host: string | null): string | null {
  const origin = confirmOrigin({
    siteUrl: process.env.SITE_URL,
    isProduction: process.env.NODE_ENV === "production",
    host,
  });
  return origin ? `${origin}/api/mcp` : null;
}

// locale e cabeçalhos vêm da requisição: ficam sob Suspense para não bloquear o prerender.
async function LocalizedMcpPage() {
  const [locale, requestHeaders] = await Promise.all([getLocale(), headers()]);
  return (
    <LocaleProvider locale={locale}>
      <McpConnectPage serverUrl={serverUrlFor(requestHeaders.get("host"))} />
    </LocaleProvider>
  );
}

export default function McpPage() {
  return (
    <Suspense>
      <LocalizedMcpPage />
    </Suspense>
  );
}
