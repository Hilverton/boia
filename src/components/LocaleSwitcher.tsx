"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useMessages, useSetLocale } from "@/i18n/client";
import { LOCALES, LOCALE_NAMES, type Locale } from "@/i18n/config";
import { localeSwitcherMessages } from "@/i18n/messages/app-locale-switcher";
import { cn } from "@/lib/utils";

const ITEMS = LOCALES.map((value) => ({ value, label: LOCALE_NAMES[value] }));

export function LocaleSwitcher({ className }: { className?: string }) {
  const locale = useLocale();
  const t = useMessages(localeSwitcherMessages);
  const setLocale = useSetLocale();
  return (
    <Select
      value={locale}
      onValueChange={(value) => {
        if (value && value !== locale) setLocale(value as Locale);
      }}
      items={ITEMS}
    >
      <SelectTrigger aria-label={t.ariaLabel} className={cn("w-40", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {ITEMS.map((item) => (
            <SelectItem key={item.value} value={item.value} lang={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
