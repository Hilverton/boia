"use client";

import { LogOut } from "lucide-react";

import { logout } from "@/actions/auth";
import { useCurrentUser } from "@/components/auth/UserProvider";

export function UserMenu({ collapsed }: { collapsed: boolean }) {
  const { name, email } = useCurrentUser();
  const initial = (name.trim()[0] ?? email[0] ?? "?").toUpperCase();

  const avatar = (
    <div
      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#FF5500]/16 text-xs font-bold text-[#FF6A14]"
      title={collapsed ? `${name} (${email})` : undefined}
      aria-hidden={!collapsed}
    >
      {initial}
    </div>
  );

  const logoutButton = (
    <button
      type="submit"
      aria-label="Sair"
      title="Sair"
      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#97A1BC] transition-colors hover:bg-[#16203A] hover:text-white"
    >
      <LogOut size={15} />
    </button>
  );

  return (
    <div className="shrink-0 border-t border-[#1B2540] bg-[#0A1022] p-3">
      <form action={logout}>
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            {avatar}
            {logoutButton}
          </div>
        ) : (
          <div className="flex items-center gap-2.5">
            {avatar}
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-[#EDF1FA]">{name}</p>
              <p className="truncate text-[10px] text-[#66708E]">{email}</p>
            </div>
            {logoutButton}
          </div>
        )}
      </form>
    </div>
  );
}
