"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { LogOut } from "lucide-react";

import { logout } from "@/actions/auth";
import { ProfileModal } from "@/components/auth/ProfileModal";
import { useCurrentUser } from "@/components/auth/UserProvider";
import { useMessages } from "@/i18n/client";
import { userMenuMessages } from "@/i18n/messages/app-user-menu";

export function UserMenu({ collapsed }: { collapsed: boolean }) {
  const t = useMessages(userMenuMessages);
  const { name, email } = useCurrentUser();
  const [open, setOpen] = useState(false);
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

  const logoutButton = (
    <button
      type="submit"
      aria-label={t.signOut}
      title={t.signOut}
      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#8F8F8F] transition-colors hover:bg-[#333333] hover:text-white"
    >
      <LogOut size={15} />
    </button>
  );

  return (
    <>
    <div className="shrink-0 border-t border-[#3A3A3A] bg-[#242424] p-3">
      <form action={logout}>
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
      </form>
    </div>
    {open
      ? createPortal(<ProfileModal onClose={() => setOpen(false)} />, document.body)
      : null}
    </>
  );
}
