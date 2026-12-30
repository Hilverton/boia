"use client";

import { createContext, useContext, useEffect, useState } from "react";

import { DEFAULT_LOCALE, LOCALE_COOKIE, LOCALES, type Locale } from "./config.ts";
import { authLoginMessages } from "./messages/app-auth-login.ts";
import { authSignupMessages } from "./messages/app-auth-signup.ts";
import { landingMessages } from "./messages/app-landing.ts";
import { metadataMessages } from "./messages/app-metadata.ts";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);
const SetLocaleContext = createContext<(locale: Locale) => void>(() => {});

/** The tab title is server metadata, so it is translated here without asking the server again. */
function translateTitle(next: Locale) {
  const titles = [
    LOCALES.map((locale) => [metadataMessages[locale].title, metadataMessages[next].title]),
    LOCALES.map((locale) => [authLoginMessages[locale].pageTitle, authLoginMessages[next].pageTitle]),
    LOCALES.map((locale) => [authSignupMessages[locale].pageTitle, authSignupMessages[next].pageTitle]),
    LOCALES.map((locale) => [landingMessages[locale].meta.title, landingMessages[next].meta.title]),
  ].flat();
  const match = titles.find(([current]) => current === document.title);
  if (match) document.title = match[1];
}

export function LocaleProvider({
  locale: initialLocale,
  children,
}: {
  locale: Locale;
  children: React.ReactNode;
}) {
  const [locale, setLocaleState] = useState(initialLocale);
  // The root <html> is prerendered, so its lang is corrected on the client.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  // Only client state changes: no router refresh or reload, so the page stays as it is.
  // The cookie makes the next server request use the same language.
  const setLocale = (next: Locale) => {
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    setLocaleState(next);
    translateTitle(next);
  };
  return (
    <SetLocaleContext.Provider value={setLocale}>
      <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>
    </SetLocaleContext.Provider>
  );
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

export function useMessages<T>(messages: Record<Locale, T>): T {
  return messages[useLocale()];
}

export function useSetLocale() {
  return useContext(SetLocaleContext);
}
