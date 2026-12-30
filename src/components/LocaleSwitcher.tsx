"use client";

import { Languages } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLocale, useMessages, useSetLocale } from "@/i18n/client";
import { LOCALES, LOCALE_NAMES, type Locale } from "@/i18n/config";
import { localeSwitcherMessages } from "@/i18n/messages/app-locale-switcher";
import { cn } from "@/lib/utils";

export function LocaleSwitcher({ className }: { className?: string }) {
  const locale = useLocale();
  const t = useMessages(localeSwitcherMessages);
  const setLocale = useSetLocale();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t.ariaLabel}
        className={cn(
          "flex h-7.5 w-7.5 items-center justify-center rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] text-[#EDEDED] transition-colors outline-none hover:bg-[#333333] cursor-pointer",
          className
        )}
      >
        <Languages size={14} aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-48">
        <DropdownMenuRadioGroup
          value={locale}
          onValueChange={(value) => {
            if (value && value !== locale) setLocale(value as Locale);
          }}
        >
          <DropdownMenuLabel>{t.ariaLabel}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          {LOCALES.map((value) => (
            <DropdownMenuRadioItem key={value} value={value} lang={value}>
              {LOCALE_NAMES[value]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
