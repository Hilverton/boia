"use client";

import React, { useEffect, useState } from "react";
import { X, UserPlus, Trash2, Users, Loader2 } from "lucide-react";

import type { ProjectMember } from "@/types";
import { cn } from "@/lib/utils";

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
          setError(data?.error ?? "Não foi possível carregar os participantes.");
          return;
        }
        setMembers(data.members ?? []);
        setCanManage(Boolean(data.canManage));
      } catch {
        if (!cancelled) setError("Não foi possível carregar os participantes.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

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
        setError(data?.error ?? "Não foi possível convidar a pessoa.");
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
      setError("Não foi possível convidar a pessoa.");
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
        setError("Não foi possível remover a pessoa.");
        return;
      }
      setMembers((prev) => prev.filter((item) => item.userId !== member.userId));
    } catch {
      setError("Não foi possível remover a pessoa.");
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
        className="relative w-full max-w-[440px] rounded-2xl border border-[#283456] bg-[#0A1022] p-6 shadow-2xl shadow-black/80"
        role="dialog"
        aria-modal="true"
        aria-label={`Compartilhar ${projectName}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#1B2540]">
          <h3 className="flex items-center gap-2 text-lg font-bold text-[#F2EDE4] tracking-tight">
            <Users size={18} className="text-[#FF5500]" />
            Compartilhar
          </h3>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#97A1BC] hover:bg-[#16203A] hover:text-[#EDF1FA] transition-colors"
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <p className="text-xs text-[#97A1BC]">
            Convide alguém para o projeto <strong className="text-[#EDF1FA]">{projectName}</strong>.
          </p>

          {canManage && (
            <form onSubmit={handleInvite} className="flex gap-2">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e-mail da pessoa"
                autoFocus
                className="flex-1 rounded-xl border border-[#283456] bg-[#060A16] px-3.5 py-2 text-sm text-[#EDF1FA] placeholder-[#66708E] outline-none focus:border-[#FF5500] transition-colors"
              />
              <button
                type="submit"
                disabled={busy || !email.trim()}
                className="flex items-center gap-1.5 rounded-xl bg-[#FF5500] px-3.5 py-2 text-xs font-bold text-white transition-all hover:bg-[#FF6A1A] disabled:opacity-60 disabled:cursor-wait"
              >
                {busy ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <UserPlus size={14} />
                )}
                Convidar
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
              <p className="flex items-center gap-2 py-4 text-xs text-[#97A1BC]">
                <Loader2 size={14} className="animate-spin" />
                Carregando participantes…
              </p>
            ) : members.length === 0 ? (
              <p className="py-4 text-xs text-[#97A1BC]">Ninguém participa ainda.</p>
            ) : (
              members.map((member) => (
                <div
                  key={member.userId}
                  className="flex items-center gap-2.5 rounded-xl border border-[#1B2540] bg-[#0F172C] p-2.5"
                >
                  {member.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={member.avatarUrl}
                      alt=""
                      aria-hidden
                      className="h-8 w-8 shrink-0 rounded-full border border-[#283456] bg-[#060A16] object-cover"
                    />
                  ) : (
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#283456] bg-[#16203A] text-[11px] font-bold text-[#97A1BC]">
                      {(member.name || "?").slice(0, 1).toUpperCase()}
                    </span>
                  )}

                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-[#EDF1FA]">
                      {member.name}
                    </span>
                    <span className="block text-[10px] text-[#97A1BC]">
                      {member.role === "owner" ? "Dono" : "Participante"}
                    </span>
                  </span>

                  {canManage && member.role !== "owner" && (
                    <button
                      type="button"
                      onClick={() => void handleRemove(member)}
                      disabled={busy}
                      className="rounded-lg p-1.5 text-[#97A1BC] transition-colors hover:bg-rose-500/10 hover:text-rose-400 disabled:opacity-50"
                      aria-label={`Remover ${member.name}`}
                      title="Remover do projeto"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="mt-5 flex justify-end pt-4 border-t border-[#1B2540]">
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "px-4 py-2 rounded-xl text-xs font-semibold text-[#97A1BC] transition-colors",
              "hover:bg-[#16203A] hover:text-[#EDF1FA]",
            )}
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
