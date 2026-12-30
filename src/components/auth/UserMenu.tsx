"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { CreditCard, LogOut, Receipt } from "lucide-react";

import { logout } from "@/actions/auth";
import { ProfileModal } from "@/components/auth/ProfileModal";
import { useCurrentUser } from "@/components/auth/UserProvider";
import { useBilling } from "@/components/billing/BillingProvider";
import { showSubscriptionEntry } from "@/components/billing/billing-state";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { useMessages } from "@/i18n/client";
import { billingHistoryMessages } from "@/i18n/messages/app-billing";
import { userMenuMessages } from "@/i18n/messages/app-user-menu";

export function UserMenu({ collapsed }: { collapsed: boolean }) {
  const t = useMessages(userMenuMessages);
  const historyT = useMessages(billingHistoryMessages);
  const { name, email } = useCurrentUser();
  const { status, openPlans } = useBilling();
  const showSubscription = showSubscriptionEntry(status);
  const [open, setOpen] = useState(false);
  const [isLogoutConfirmOpen, setIsLogoutConfirmOpen] = useState(false);
  const initial = (name.trim()[0] ?? email[0] ?? "?").toUpperCase();

  const avatar = (
    <div
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#3ECF8E]/16 text-xs font-bold text-[#24B47E]"
      title={collapsed ? `${name} (${email})` : undefined}
      aria-hidden={!collapsed}
    >
      {initial}
    </div>
  );

  const openProfile = () => setOpen(true);

  // Collapsed: icon with a tooltip (the label is not visible there).
  const subscriptionIcon = showSubscription ? (
    <Tooltip content={t.subscription} side="right">
      <button
        type="button"
        onClick={openPlans}
        aria-label={t.subscription}
        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#8F8F8F] transition-colors hover:bg-[#333333] hover:text-white"
      >
        <CreditCard size={15} />
      </button>
    </Tooltip>
  ) : null;

  const historyIcon = showSubscription ? (
    <Tooltip content={historyT.menuEntry} side="right">
      <Link
        href="/app/billing"
        aria-label={historyT.menuEntry}
        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#8F8F8F] transition-colors hover:bg-[#333333] hover:text-white"
      >
        <Receipt size={15} aria-hidden="true" />
      </Link>
    </Tooltip>
  ) : null;

  const logoutButton = (
    <Tooltip content={t.signOut} side={collapsed ? "right" : "top"}>
      <button
        type="button"
        onClick={() => setIsLogoutConfirmOpen(true)}
        aria-label={t.signOut}
        className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#8F8F8F] transition-colors hover:bg-[#333333] hover:text-white"
      >
        <LogOut size={15} />
      </button>
    </Tooltip>
  );

  return (
    <>
    <div className="shrink-0 border-t border-[#3A3A3A] bg-[#242424] p-3">
      <div>
        {!collapsed && showSubscription ? (
          <div className="mb-2 flex flex-col gap-0.5">
            <button
              type="button"
              onClick={openPlans}
              className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-[#B5B5B5] transition-colors hover:bg-[#333333] hover:text-white"
            >
              <CreditCard size={14} aria-hidden="true" />
              {t.subscription}
            </button>
            <Link
              href="/app/billing"
              className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs font-medium text-[#B5B5B5] transition-colors hover:bg-[#333333] hover:text-white"
            >
              <Receipt size={14} aria-hidden="true" />
              {historyT.menuEntry}
            </Link>
          </div>
        ) : null}
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={openProfile}
              aria-label={t.editProfile}
              className="cursor-pointer rounded-full transition-opacity hover:opacity-80"
            >
              {avatar}
            </button>
            {subscriptionIcon}
            {historyIcon}
            {logoutButton}
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={openProfile}
              aria-label={t.editProfile}
              title={t.editProfile}
              className="-m-1 flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-[#333333]"
            >
              {avatar}
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold text-[#EDEDED]">{name}</span>
                <span className="block truncate text-[10px] text-[#666666]">{email}</span>
              </span>
            </button>
            {logoutButton}
          </div>
        )}
      </div>
    </div>
    <AlertDialog open={isLogoutConfirmOpen} onOpenChange={setIsLogoutConfirmOpen}>
      <AlertDialogContent size="sm">
        <AlertDialogHeader>
          <AlertDialogMedia>
            <LogOut size={18} />
          </AlertDialogMedia>
          <AlertDialogTitle>{t.signOutConfirmTitle}</AlertDialogTitle>
          <AlertDialogDescription>{t.signOutConfirmBody}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={() => {
              setIsLogoutConfirmOpen(false);
              void logout();
            }}
          >
            {t.signOut}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    {open
      ? createPortal(<ProfileModal onClose={() => setOpen(false)} />, document.body)
      : null}
    </>
  );
}
