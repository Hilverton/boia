"use client";

import { useActionState } from "react";
import { X } from "lucide-react";

import { updateProfile } from "@/actions/auth";
import { useCurrentUser } from "@/components/auth/UserProvider";
import type { ProfileFormState } from "@/lib/validation";

const INPUT =
  "w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-4 py-2.5 text-sm text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E] focus:ring-1 focus:ring-[#3ECF8E] transition-colors";
const LABEL =
  "block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-xs text-red-400">{message}</p>;
}

export function ProfileModal({ onClose }: { onClose: () => void }) {
  const { name, email } = useCurrentUser();
  const [state, action, pending] = useActionState<ProfileFormState, FormData>(
    updateProfile,
    {}
  );
  const errors = state.fieldErrors ?? {};

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="relative w-full max-w-[470px] rounded-2xl border border-[#4A4A4A] bg-[#242424] p-6 shadow-2xl shadow-black/80"
        role="dialog"
        aria-modal="true"
        aria-label="Editar perfil"
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#3A3A3A]">
          <h3 className="text-lg font-bold text-white tracking-tight">Editar perfil</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors"
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <form action={action} className="mt-5 space-y-4">
          <div>
            <label htmlFor="profile-name" className={LABEL}>Nome</label>
            <input
              id="profile-name"
              name="name"
              type="text"
              autoFocus
              required
              maxLength={80}
              defaultValue={name}
              className={INPUT}
            />
            <FieldError message={errors.name} />
          </div>

          <div>
            <label htmlFor="profile-email" className={LABEL}>E-mail</label>
            <input
              id="profile-email"
              name="email"
              type="email"
              required
              maxLength={254}
              defaultValue={email}
              className={INPUT}
            />
            <FieldError message={errors.email} />
          </div>

          <div>
            <label htmlFor="profile-new-password" className={LABEL}>Nova senha</label>
            <input
              id="profile-new-password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              placeholder="Deixe em branco para manter"
              className={INPUT}
            />
            <FieldError message={errors.newPassword} />
          </div>

          <div>
            <label htmlFor="profile-current-password" className={LABEL}>Senha atual</label>
            <input
              id="profile-current-password"
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              placeholder="Necessária para trocar e-mail ou senha"
              className={INPUT}
            />
            <FieldError message={errors.currentPassword} />
          </div>

          {state.error ? (
            <p role="alert" className="text-xs text-red-400">{state.error}</p>
          ) : null}
          {state.success ? (
            <p role="status" className="text-xs text-[#3ECF8E]">{state.success}</p>
          ) : null}

          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#3A3A3A]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={pending}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-[#3ECF8E] hover:bg-[#24B47E] text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all disabled:opacity-60"
            >
              {pending ? "Salvando..." : "Salvar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
