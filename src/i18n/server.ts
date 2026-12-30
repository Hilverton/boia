import "server-only";

import { cookies, headers } from "next/headers";

import { LOCALE_COOKIE, resolveLocale, type Locale } from "./config.ts";

/** Request-time only: call it in Route Handlers, Server Actions or under Suspense. */
export async function getLocale(): Promise<Locale> {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);
  return resolveLocale(cookieStore.get(LOCALE_COOKIE)?.value, headerList.get("accept-language"));
}

export async function getMessages<T>(messages: Record<Locale, T>): Promise<T> {
  return messages[await getLocale()];
}
