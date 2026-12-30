"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { X, UserPlus, Trash2, Users, Loader2 } from "lucide-react";

import type { ProjectMember } from "@/types";
import { cn } from "@/lib/utils";
import { useBilling } from "@/components/billing/BillingProvider";
import { useMessages } from "@/i18n/client";
import { shareProjectMessages } from "@/i18n/messages/app-share-project";

interface ShareProjectModalProps {
  isOpen: boolean;
  projectId: string | null;
  projectName: string;
  onClose: () => void;
}

/**
 * The list of participants is loaded when the modal opens. The key on the
 * inner component remounts it for each project, so the load happens on mount
 * instead of in an effect.
 */
export function ShareProjectModal(props: ShareProjectModalProps) {
  if (!props.isOpen || !props.projectId) return null;
  return <ShareProjectDialog key={props.projectId} {...props} />;
}

function ShareProjectDialog({
  projectId,
  projectName,
  onClose,
}: ShareProjectModalProps) {
  const t = useMessages(shareProjectMessages);
  const reportBillingDenial = useBilling().reportDenial;
  const [members, setMembers] = useState<ProjectMember[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The list is fetched on mount. The state updates happen in the async
  // callback, not synchronously in the effect body.
  useEffect(() => {
    let cancelled = false;

    void (async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/share`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => null)) as {
          members?: ProjectMember[];
          canManage?: boolean;
          error?: string;
        } | null;
        if (cancelled) return;
        if (!response.ok || !data) {
          setError(data?.error ?? t.loadError);
          return;
        }
        setMembers(data.members ?? []);
        setCanManage(Boolean(data.canManage));
      } catch {
        if (!cancelled) setError(t.loadError);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId, t]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = email.trim().toLowerCase();
    if (!target || busy) return;

    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/share`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: target }),
      });
      const data = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        reportBillingDenial(data);
        setError(data?.error ?? t.inviteError);
        return;
      }
      setEmail("");
      // The list is reloaded so the new member shows up with its profile.
      const list = await fetch(`/api/projects/${projectId}/share`, {
        cache: "no-store",
      });
      const listData = (await list.json().catch(() => null)) as {
        members?: ProjectMember[];
      } | null;
      setMembers(listData?.members ?? []);
    } catch {
      setError(t.inviteError);
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async (member: ProjectMember) => {
    if (busy || member.role === "owner") return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/share`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ userId: member.userId }),
      });
      if (!response.ok) {
        setError(t.removeError);
        return;
      }
      setMembers((prev) => prev.filter((item) => item.userId !== member.userId));
    } catch {
      setError(t.removeError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-[440px] rounded-2xl border border-[#4A4A4A] bg-[#242424] p-6 shadow-2xl shadow-black/80"
        role="dialog"
        aria-modal="true"
        aria-label={t.dialogLabel(projectName)}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#3A3A3A]">
          <h3 className="flex items-center gap-2 text-lg font-bold text-[#FFFFFF] tracking-tight">
            <Users size={18} className="text-[#3ECF8E]" />
            {t.title}
          </h3>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors"
            aria-label={t.close}
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <p className="text-xs text-[#8F8F8F]">
            {t.inviteLead} <strong className="text-[#EDEDED]">{projectName}</strong>{t.inviteEnd}
          </p>

          {canManage && (
            <form onSubmit={handleInvite} className="flex gap-2">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={t.emailPlaceholder}
                autoFocus
                className="flex-1 rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3.5 py-2 text-sm text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E] transition-colors"
              />
              <button
                type="submit"
                disabled={busy || !email.trim()}
                className="flex items-center gap-1.5 rounded-xl bg-[#3ECF8E] px-3.5 py-2 text-xs font-bold text-[#1C1C1C] transition-all hover:bg-[#24B47E] disabled:opacity-60 disabled:cursor-wait"
              >
                {busy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <UserPlus size={14} />
                )}
                {t.invite}
              </button>
            </form>
          )}

          {error && (
            <p role="alert" className="text-xs text-red-300">
              {error}
            </p>
          )}

          <div className="max-h-64 space-y-1.5 overflow-y-auto">
            {loading ? (
              <p className="flex items-center gap-2 py-4 text-xs text-[#8F8F8F]">
                <Loader2 size={14} className="animate-spin" />
                {t.loading}
              </p>
            ) : members.length === 0 ? (
              <p className="py-4 text-xs text-[#8F8F8F]">{t.empty}</p>
            ) : (
              members.map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center gap-2.5 rounded-xl border border-[#3A3A3A] bg-[#2E2E2E] p-2.5"
                >
                  {member.avatarUrl ? (
                    <Image
                      src={member.avatarUrl}
                      alt=""
                      aria-hidden
                      width={32}
                      height={32}
                      unoptimized
                      className="shrink-0 rounded-full border border-[#4A4A4A] bg-[#1C1C1C] object-cover"
                    />
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#4A4A4A] bg-[#333333] text-[11px] font-bold text-[#8F8F8F]">
                      {(member.name || "?").slice(0, 1).toUpperCase()}
                    </span>
                  )}

                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[#EDEDED]">
                      {member.name}
                    </span>
                    <span className="block text-[10px] text-[#8F8F8F]">
                      {member.role === "owner" ? t.owner : t.member}
                    </span>
                  </span>

                  {canManage && member.role !== "owner" && (
                    <button
                      type="button"
                      onClick={() => void handleRemove(member)}
                      disabled={busy}
                      className="rounded-lg p-1.5 text-[#8F8F8F] transition-colors hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-50"
                      aria-label={t.removeMemberLabel(member.name)}
                      title={t.removeFromProject}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="mt-5 flex justify-end pt-4 border-t border-[#3A3A3A]">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-semibold text-[#8F8F8F] transition-colors",
              "hover:bg-[#333333] hover:text-[#EDEDED]",
            )}
          >
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}
