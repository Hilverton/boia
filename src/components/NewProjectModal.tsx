"use client";

import React from "react";
import { X } from "lucide-react";
import { useMessages } from "@/i18n/client";
import { newProjectMessages } from "@/i18n/messages/app-new-project";

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (name: string, isPrivate: boolean) => void;
  /** When set, the modal renames this project instead of creating one. */
  renaming?: { id: string; name: string } | null;
  onRename?: (id: string, newName: string) => void;
}

export function NewProjectModal({
  isOpen,
  onClose,
  onCreate,
  renaming,
  onRename,
}: NewProjectModalProps) {
  const t = useMessages(newProjectMessages);
  const isRenaming = Boolean(renaming);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const input = e.currentTarget.elements.namedItem("projectName");
    const finalName = (input instanceof HTMLInputElement ? input.value : "").trim();
    if (isRenaming && renaming) {
      if (!finalName || !onRename) return;
      onRename(renaming.id, finalName);
    } else {
      // Fallback name stored as the project's name: a data value, kept in Portuguese on purpose.
      onCreate(finalName || "Novo projeto", true);
    }
    onClose();
  };

  const title = isRenaming ? t.renameTitle : t.newTitle;
  const submitLabel = isRenaming ? t.save : t.create;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-150">
      <div
        className="relative w-full max-w-[470px] rounded-2xl border border-[#4A4A4A] bg-[#242424] p-6 shadow-2xl shadow-black/80"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-4 border-b border-[#3A3A3A]">
          <h3 className="text-lg font-bold text-[#FFFFFF] tracking-tight">
            {title}
          </h3>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors"
            aria-label={t.close}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5">
              {t.nameLabel}
            </label>
            <input
              key={renaming?.id ?? "new"}
              type="text"
              name="projectName"
              autoFocus
              defaultValue={renaming?.name ?? ""}
              placeholder={t.namePlaceholder}
              maxLength={80}
              className="w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-4 py-2.5 text-sm text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E] focus:ring-1 focus:ring-[#3ECF8E] transition-colors"
            />
          </div>

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#3A3A3A]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl text-xs font-bold bg-[#3ECF8E] hover:bg-[#24B47E] text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all"
            >
              {submitLabel}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
