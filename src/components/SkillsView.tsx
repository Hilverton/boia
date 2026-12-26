"use client";

import {
  CreateSkillModal,
  type SkillFormValues,
} from "@/components/CreateSkillModal";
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
import { Play, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { useMessages } from "@/i18n/client";
import { skillsViewMessages } from "@/i18n/messages/app-skills-view";

import type { Skill } from "@/types";

interface SkillsViewProps {
  skills: Skill[];
  loading: boolean;
  /** The list could not be read: the grid is replaced by the error. */
  error: string | null;
  /** An action failed (delete, save): the grid stays and the banner shows. */
  actionError?: string | null;
  onDismissActionError?: () => void;
  onRetry: () => void;
  /** Resolves with an error message, or null on success. */
  onCreateSkill: (values: SkillFormValues) => Promise<string | null>;
  /** The id of the skill being edited, so the PATCH goes to the right row. */
  editingSkillId: string | null;
  onUpdateSkill: (
    values: SkillFormValues,
    id: string,
  ) => Promise<string | null>;
  onDeleteSkill?: (id: string) => void;
  /** Sends the skill to the composer. */
  onUseSkill: (skill: Skill) => void;
  /** Tells the parent which skill the modal is editing. */
  onEditingSkillChange?: (skill: Skill | null) => void;
}

function SkillCard({
  skill,
  onOpen,
  onUse,
  onRequestDelete,
}: {
  skill: Skill;
  onOpen: () => void;
  onUse: () => void;
  onRequestDelete: () => void;
}) {
  const t = useMessages(skillsViewMessages);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);

  return (
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-[#3A3A3A] bg-[#242424] shadow-md transition-all duration-300 hover:-translate-y-1 hover:border-[#4A4A4A] hover:shadow-2xl hover:shadow-black/70">
      <button
        type="button"
        onClick={onOpen}
        className="relative aspect-video w-full overflow-hidden bg-[#1C1C1C] text-left cursor-pointer"
      >
        {skill.coverUrl ? (
          <Image
            src={skill.coverUrl}
            alt={skill.name}
            fill
            sizes="(max-width: 640px) 100vw, 33vw"
            className="object-cover"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[#141414] text-2xl font-bold text-[#3ECF8E]">
            {skill.name.charAt(0)}
          </div>
        )}
      </button>

      <div className="flex flex-1 flex-col p-3">
        <span className="block truncate text-[11px] font-medium text-[#8F8F8F]">
          {skill.outputType === "video" ? t.outputVideo : t.outputImage}
          {skill.materials.length > 0
            ? ` • ${t.materialsCount(skill.materials.length)}`
            : ""}
        </span>
        <h4 className="mt-0.5 truncate text-sm font-bold text-[#FFFFFF] transition-colors group-hover:text-[#3ECF8E]">
          {skill.name}
        </h4>
        {skill.summary && (
          <p className="mt-1 line-clamp-2 text-[11px] text-[#8F8F8F]">
            {skill.summary}
          </p>
        )}

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={onUse}
            className="flex items-center gap-1.5 rounded-xl bg-[#3ECF8E] px-3 py-1.5 text-xs font-bold text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all cursor-pointer hover:bg-[#24B47E]"
          >
            <Play size={13} />
            {t.use}
          </button>
          <button
            type="button"
            onClick={onOpen}
            className="rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] px-3 py-1.5 text-xs font-semibold text-[#B5B5B5] transition-colors cursor-pointer hover:bg-[#333333] hover:text-white"
          >
            {t.edit}
          </button>
          <button
            type="button"
            onClick={() => setIsDeleteOpen(true)}
            className="ml-auto flex h-8 w-8 items-center justify-center rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] text-[#8F8F8F] transition-colors cursor-pointer hover:text-rose-400"
            title={t.deleteSkill}
            aria-label={t.deleteSkillLabel(skill.name)}
          >
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      <AlertDialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia>
              <Trash2 size={18} />
            </AlertDialogMedia>
            <AlertDialogTitle>{t.deleteConfirmTitle(skill.name)}</AlertDialogTitle>
            <AlertDialogDescription>
              {t.deleteConfirmBody}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                onRequestDelete();
                setIsDeleteOpen(false);
              }}
            >
              {t.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function SkillsView({
  skills,
  loading,
  error,
  actionError,
  onDismissActionError,
  onRetry,
  onCreateSkill,
  editingSkillId,
  onUpdateSkill,
  onDeleteSkill,
  onUseSkill,
  onEditingSkillChange,
}: SkillsViewProps) {
  const t = useMessages(skillsViewMessages);
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSkill, setEditingSkill] = useState<Skill | null>(null);

  const filtered = skills.filter((skill) => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return true;
    return (
      skill.name.toLowerCase().includes(query) ||
      skill.summary.toLowerCase().includes(query) ||
      (skill.presetPrompt ?? "").toLowerCase().includes(query)
    );
  });

  const handleOpenCreate = () => {
    setEditingSkill(null);
    onEditingSkillChange?.(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (skill: Skill) => {
    setEditingSkill(skill);
    onEditingSkillChange?.(skill);
    setIsModalOpen(true);
  };

  // The modal stays open until the server answers; the error is shown inside it.
  const handleSave = async (
    values: SkillFormValues,
  ): Promise<string | null> => {
    const failure =
      editingSkill && editingSkillId
        ? await onUpdateSkill(values, editingSkillId)
        : await onCreateSkill(values);
    if (failure) return failure;
    setIsModalOpen(false);
    setEditingSkill(null);
    onEditingSkillChange?.(null);
    return null;
  };

  return (
    <div className="space-y-6 animate-in fade-in pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        <div className="relative flex-1 min-w-0 sm:flex-initial">
          <Search
            size={13}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-[#666666]"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={t.searchPlaceholder}
            aria-label={t.searchLabel}
            className="w-full sm:w-64 pl-8 pr-3 py-1.5 rounded-xl border border-[#4A4A4A] bg-[#242424] text-xs text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E]/70 transition-colors"
          />
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          disabled={loading}
          className="flex shrink-0 items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#3ECF8E] hover:bg-[#24B47E] text-xs font-bold text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
        >
          <Plus size={15} />
          <span>{t.createSkill}</span>
        </button>
      </div>

      {loading && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, index) => (
            <div
              key={index}
              className="animate-pulse overflow-hidden rounded-2xl border border-[#3A3A3A] bg-[#242424]"
            >
              <div className="aspect-video w-full bg-[#141414]" />
              <div className="space-y-2 p-3">
                <div className="h-2 w-1/3 rounded bg-[#333333]" />
                <div className="h-3 w-2/3 rounded bg-[#333333]" />
                <div className="h-7 w-full rounded-xl bg-[#333333]" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Load error: the list could not be read, so the grid is replaced. */}
      {!loading && error && (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-2xl border border-red-500/30 bg-[#242424] p-8 text-center"
        >
          <p className="text-sm text-red-300">{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] px-4 py-1.5 text-xs font-semibold text-[#B5B5B5] transition-colors cursor-pointer hover:bg-[#333333] hover:text-white"
          >
            {t.retry}
          </button>
        </div>
      )}

      {/* Action error (delete, save): the grid stays and the banner shows. */}
      {!loading && !error && actionError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-2xl border border-red-500/30 bg-[#242424] px-4 py-3 text-xs text-red-300"
        >
          <span className="flex-1 break-words">{actionError}</span>
          {onDismissActionError && (
            <button
              type="button"
              onClick={onDismissActionError}
              className="rounded-md px-1.5 py-0.5 text-[#8F8F8F] transition-colors cursor-pointer hover:text-white"
              aria-label={t.dismissErrorLabel}
            >
              {t.close}
            </button>
          )}
        </div>
      )}

      {!loading && !error && filtered.length === 0 && (
        <div className="my-6 rounded-2xl border border-dashed border-[#3A3A3A] bg-[#242424]/40 p-8 py-20 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#333333] text-[#8F8F8F]">
            <Sparkles size={22} className="text-[#3ECF8E]" />
          </div>
          <h3 className="text-sm font-bold text-[#FFFFFF]">
            {skills.length === 0
              ? t.emptyTitle
              : t.noResultsTitle}
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-xs text-[#8F8F8F]">
            {skills.length === 0
              ? t.emptyBody
              : t.noResultsBody}
          </p>
          {skills.length === 0 && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="mx-auto mt-4 flex items-center gap-1.5 rounded-xl bg-[#3ECF8E] px-4 py-1.5 text-xs font-bold text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all cursor-pointer hover:bg-[#24B47E]"
            >
              <Plus size={15} />
              <span>{t.createSkill}</span>
            </button>
          )}
        </div>
      )}

      {!loading && !error && filtered.length > 0 && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {filtered.map((skill) => (
            <SkillCard
              key={skill.id}
              skill={skill}
              onOpen={() => handleOpenEdit(skill)}
              onUse={() => onUseSkill(skill)}
              onRequestDelete={() => onDeleteSkill?.(skill.id)}
            />
          ))}
        </div>
      )}

      <CreateSkillModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingSkill(null);
          onEditingSkillChange?.(null);
        }}
        onSave={handleSave}
        editingSkill={editingSkill}
        onDelete={onDeleteSkill}
      />
    </div>
  );
}
