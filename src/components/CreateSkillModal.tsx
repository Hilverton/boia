"use client";

// Modal de criação/edição de uma skill. Coluna esquerda: identidade, prompt
// predefinido e materiais de exemplo. Coluna direita: guia de uso, tipo de
// saída e capa.

import Image from "next/image";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ImagePicker, type PickedImage } from "@/components/ImagePicker";
import {
  SKILL_MATERIALS_MAX,
  SKILL_NAME_MAX,
  SKILL_PROMPT_MAX,
  SKILL_SUMMARY_MAX,
  SKILL_TEXT_MAX,
  counterText,
  emptyToNull,
  findRepeatedLabel,
  isValidMaterialLabel,
  mergePickedMaterials,
  toSkillPatchPayload,
  toSkillPayload,
} from "@/lib/skills-ui";
import type { Skill } from "@/types";
import { Trash2, X } from "lucide-react";
import React, { useMemo, useState } from "react";
import { useMessages } from "@/i18n/client";
import { createSkillMessages } from "@/i18n/messages/app-create-skill";

export interface SkillFormValues {
  name: string;
  summary: string;
  whenToUse: string;
  howToUse: string;
  expectedOutput: string;
  presetPrompt: string;
  outputType: "image" | "video";
  /** Materiais já salvos (id + label + url assinada). */
  keptMaterials: { id: string; label: string; url: string }[];
  /** Materiais novos escolhidos no navegador (data URLs). */
  newMaterials: { label: string; dataUrl: string }[];
  /** Capa: data URL nova, null = remover, undefined = manter. */
  coverDataUrl?: string | null;
}

interface CreateSkillModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Resolves with an error message, or null when saved (the modal then closes). */
  onSave: (values: SkillFormValues) => Promise<string | null>;
  editingSkill?: Skill | null;
  onDelete?: (id: string) => void;
}

function emptyForm(): SkillFormValues {
  return {
    name: "",
    summary: "",
    whenToUse: "",
    howToUse: "",
    expectedOutput: "",
    presetPrompt: "",
    outputType: "image",
    keptMaterials: [],
    newMaterials: [],
  };
}

export function CreateSkillModal({
  isOpen,
  onClose,
  onSave,
  editingSkill,
  onDelete,
}: CreateSkillModalProps) {
  const t = useMessages(createSkillMessages);
  const outputTypeItems = [
    { value: "image", label: t.outputImage },
    { value: "video", label: t.outputVideo },
  ] as const satisfies ReadonlyArray<{ value: "image" | "video"; label: string }>;
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // The form is derived from the skill being edited: it is recomputed on every
  // render, so opening a different skill shows it right away without an effect.
  const [draft, setDraft] = useState<SkillFormValues | null>(null);
  const [draftKey, setDraftKey] = useState<string | null>(null);
  // Identifies the skill (and the open state) the draft belongs to.
  const formKey = editingSkill ? `edit:${editingSkill.id}` : "new";
  const form: SkillFormValues =
    draft && draftKey === formKey
      ? draft
      : editingSkill
        ? {
            name: editingSkill.name,
            summary: editingSkill.summary,
            whenToUse: editingSkill.whenToUse ?? "",
            howToUse: editingSkill.howToUse ?? "",
            expectedOutput: editingSkill.expectedOutput ?? "",
            presetPrompt: editingSkill.presetPrompt ?? "",
            outputType: editingSkill.outputType,
            keptMaterials: editingSkill.materials.map((material) => ({
              id: material.id,
              label: material.label,
              url: material.url,
            })),
            newMaterials: [],
            coverDataUrl: undefined,
          }
        : emptyForm();

  const totalMaterials = form.keptMaterials.length + form.newMaterials.length;

  const repeatedLabel = useMemo(
    () => findRepeatedLabel([...form.keptMaterials, ...form.newMaterials].map((m) => m.label)),
    [form.keptMaterials, form.newMaterials],
  );

  const invalidLabel = useMemo(
    () =>
      [...form.keptMaterials, ...form.newMaterials].find(
        (material) => !isValidMaterialLabel(material.label),
      )?.label ?? null,
    [form.keptMaterials, form.newMaterials],
  );

  const coverPreview = form.coverDataUrl ?? null;
  // The cover already saved on the server: shown until the user removes it.
  const savedCoverUrl =
    form.coverDataUrl === null ? null : (editingSkill?.coverUrl ?? null);

  /**
   * Closing (X, Cancel, overlay or a successful save) drops the draft: the
   * next "Criar skill" must not show the data of the skill saved before.
   */
  const handleClose = () => {
    setDraft(null);
    setDraftKey(null);
    setFormError(null);
    onClose();
  };

  if (!isOpen) return null;

  const setField = <K extends keyof SkillFormValues>(key: K, value: SkillFormValues[K]) => {
    setDraftKey(formKey);
    setDraft({ ...form, [key]: value });
  };

  const updateMaterialLabel = (
    index: number,
    scope: "kept" | "new",
    label: string,
  ) => {
    setDraftKey(formKey);
    setDraft({
      ...form,
      ...(scope === "new"
        ? {
            newMaterials: form.newMaterials.map((material, i) =>
              i === index ? { ...material, label } : material,
            ),
          }
        : {
            keptMaterials: form.keptMaterials.map((material, i) =>
              i === index ? { ...material, label } : material,
            ),
          }),
    });
  };

  const removeMaterial = (index: number, scope: "kept" | "new") => {
    setDraftKey(formKey);
    setDraft({
      ...form,
      ...(scope === "new"
        ? { newMaterials: form.newMaterials.filter((_, i) => i !== index) }
        : { keptMaterials: form.keptMaterials.filter((_, i) => i !== index) }),
    });
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFormError(null);

    if (!form.name.trim()) {
      setFormError(t.nameRequired);
      return;
    }
    if (!form.summary.trim()) {
      setFormError(t.summaryRequired);
      return;
    }
    if (invalidLabel) {
      setFormError(t.invalidLabel(invalidLabel));
      return;
    }
    if (repeatedLabel) {
      setFormError(t.repeatedLabel(repeatedLabel));
      return;
    }
    if (totalMaterials > SKILL_MATERIALS_MAX) {
      setFormError(t.maxMaterials(SKILL_MATERIALS_MAX));
      return;
    }

    setSaving(true);
    const error = await onSave(form);
    setSaving(false);
    if (error) {
      setFormError(error);
      return;
    }
    // Saved: the draft is dropped, so the next open starts from scratch.
    handleClose();
  };

  const fieldClass =
    "w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3.5 py-2.5 text-xs sm:text-sm text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E] transition-colors";
  const labelClass =
    "block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5";
  const counterClass = "text-[11px] text-[#666666] font-mono";

  const materialPickerImages: PickedImage[] = [
    ...form.keptMaterials.map((material) => ({
      id: material.id,
      url: material.url,
      label: material.label,
    })),
    ...form.newMaterials.map((material, index) => ({
      id: `new-${index}`,
      url: material.dataUrl,
      label: material.label,
    })),
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
      onClick={handleClose}
    >
      <div
        className="relative w-full max-w-270 rounded-2xl border border-[#4A4A4A] bg-[#242424] shadow-2xl shadow-black/90 overflow-hidden flex flex-col max-h-[95vh]"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={editingSkill ? t.editSkill : t.createSkill}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#3A3A3A] shrink-0">
          <h2 className="text-base font-bold text-[#FFFFFF] tracking-tight">
            {editingSkill ? t.editSkill : t.createSkill}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors cursor-pointer"
            aria-label={t.close}
          >
            <X size={18} />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 lg:min-h-115"
        >
          {/* LEFT COLUMN: identity, preset prompt and sample materials */}
          <div className="lg:col-span-7 flex flex-col gap-5">
            <div>
              <label className={labelClass} htmlFor="skill-name">
                {t.name}
              </label>
              <input
                id="skill-name"
                type="text"
                autoFocus={!editingSkill}
                value={form.name}
                onChange={(event) => setField("name", event.target.value)}
                placeholder={t.namePlaceholder}
                maxLength={SKILL_NAME_MAX}
                className={fieldClass}
                required
              />
              <span className={counterClass}>
                {counterText(form.name, SKILL_NAME_MAX)}
              </span>
            </div>

            <div>
              <label className={labelClass} htmlFor="skill-summary">
                {t.summary}
              </label>
              <textarea
                id="skill-summary"
                value={form.summary}
                onChange={(event) => setField("summary", event.target.value)}
                rows={3}
                placeholder={t.summaryPlaceholder}
                maxLength={SKILL_SUMMARY_MAX}
                className={`${fieldClass} resize-none`}
                required
              />
              <span className={counterClass}>
                {counterText(form.summary, SKILL_SUMMARY_MAX)}
              </span>
            </div>

            <div className="flex flex-1 flex-col">
              <label className={labelClass} htmlFor="skill-prompt">
                {t.presetPrompt}
              </label>
              <textarea
                id="skill-prompt"
                value={form.presetPrompt}
                onChange={(event) => setField("presetPrompt", event.target.value)}
                placeholder={t.presetPromptPlaceholder}
                maxLength={SKILL_PROMPT_MAX}
                // The field takes the height the materials leave free, so the
                // prompt is the biggest part of the column.
                className={`${fieldClass} min-h-56 flex-1 resize-none`}
              />
              <span className={counterClass}>
                {counterText(form.presetPrompt, SKILL_PROMPT_MAX)}
              </span>
            </div>

            <div>
              <span className={labelClass}>{t.sampleMaterials}</span>
              <p className="mb-2 text-[11px] text-[#666666]">
                {t.sampleMaterialsHint(SKILL_MATERIALS_MAX)}
              </p>
              <ImagePicker
                images={materialPickerImages}
                maxImages={SKILL_MATERIALS_MAX}
                emptyLabel={t.dropSamples}
                addLabel={t.addMaterial}
                alt={t.sampleMaterialAlt}
                onChange={(picked) => {
                  // The picker keeps its own list; the modal keeps the split
                  // between saved (id) and new (data URL) materials.
                  const kept = picked.filter((image) =>
                    form.keptMaterials.some((material) => material.id === image.id),
                  );
                  const fresh = picked.filter(
                    (image) => !form.keptMaterials.some((material) => material.id === image.id),
                  );
                  const keptLabels = form.keptMaterials.map((material) => material.label);
                  setDraftKey(formKey);
                  setDraft({
                    ...form,
                    keptMaterials: kept.map((image) => ({
                      id: image.id ?? "",
                      label:
                        form.keptMaterials.find((material) => material.id === image.id)?.label ??
                        image.label ??
                        "",
                      url: image.url,
                    })),
                    // The materials already in the form keep their label (the
                    // one the user may have edited); only the ones that arrived
                    // now get a new one.
                    newMaterials: mergePickedMaterials(
                      form.newMaterials,
                      fresh.map((image) => image.url),
                      keptLabels,
                    ),
                  });
                }}
                onError={(message) => setFormError(message)}
                // The label row already offers the removal: the corner bin
                // would remove by position and let the other images inherit
                // the label of the removed one.
                hideCornerRemove
                renderLabel={(image, index) => (
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={image.label ?? ""}
                      onChange={(event) => {
                        const isKept = form.keptMaterials.some(
                          (material) => material.id === image.id,
                        );
                        updateMaterialLabel(
                          isKept
                            ? form.keptMaterials.findIndex(
                                (material) => material.id === image.id,
                              )
                            : index - form.keptMaterials.length,
                          isKept ? "kept" : "new",
                          event.target.value,
                        );
                      }}
                      aria-label={t.materialLabelInput}
                      className="w-full min-w-0 rounded bg-black/50 px-1 py-0.5 font-mono text-[10px] text-white outline-none focus:bg-black/80"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const isKept = form.keptMaterials.some(
                          (material) => material.id === image.id,
                        );
                        removeMaterial(
                          isKept
                            ? form.keptMaterials.findIndex(
                                (material) => material.id === image.id,
                              )
                            : index - form.keptMaterials.length,
                          isKept ? "kept" : "new",
                        );
                      }}
                      className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-[#8F8F8F] hover:text-rose-400"
                      title={t.removeMaterial}
                      aria-label={t.removeMaterial}
                    >
                      <Trash2 size={10} />
                    </button>
                  </div>
                )}
              />
              {invalidLabel && (
                <p role="alert" className="mt-2 text-xs text-red-300">
                  {t.invalidLabelHelp(invalidLabel)}
                </p>
              )}
              {repeatedLabel && !invalidLabel && (
                <p role="alert" className="mt-2 text-xs text-red-300">
                  {t.repeatedLabel(repeatedLabel)}
                </p>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: usage guide, output type and cover */}
          <div className="lg:col-span-5 flex flex-col gap-5">
            <div>
              <label className={labelClass} htmlFor="skill-when">
                {t.whenToUse}
              </label>
              <textarea
                id="skill-when"
                value={form.whenToUse}
                onChange={(event) => setField("whenToUse", event.target.value)}
                rows={2}
                placeholder={t.whenToUsePlaceholder}
                maxLength={SKILL_TEXT_MAX}
                className={`${fieldClass} resize-none`}
              />
              <span className={counterClass}>
                {counterText(form.whenToUse, SKILL_TEXT_MAX)}
              </span>
            </div>

            <div>
              <label className={labelClass} htmlFor="skill-how">
                {t.howToUse}
              </label>
              <textarea
                id="skill-how"
                value={form.howToUse}
                onChange={(event) => setField("howToUse", event.target.value)}
                rows={2}
                placeholder={t.howToUsePlaceholder}
                maxLength={SKILL_TEXT_MAX}
                className={`${fieldClass} resize-none`}
              />
              <span className={counterClass}>
                {counterText(form.howToUse, SKILL_TEXT_MAX)}
              </span>
            </div>

            <div>
              <label className={labelClass} htmlFor="skill-expected">
                {t.expectedOutput}
              </label>
              <textarea
                id="skill-expected"
                value={form.expectedOutput}
                onChange={(event) => setField("expectedOutput", event.target.value)}
                rows={2}
                placeholder={t.expectedOutputPlaceholder}
                maxLength={SKILL_TEXT_MAX}
                className={`${fieldClass} resize-none`}
              />
              <span className={counterClass}>
                {counterText(form.expectedOutput, SKILL_TEXT_MAX)}
              </span>
            </div>

            <div>
              <label className={labelClass} htmlFor="skill-output-type">
                {t.outputType}
              </label>
              <Select
                value={form.outputType}
                onValueChange={(val) => {
                  if (val) setField("outputType", val as "image" | "video");
                }}
                items={outputTypeItems}
              >
                <SelectTrigger id="skill-output-type" className="w-full">
                  <SelectValue placeholder={t.selectOutputType} />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {outputTypeItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>

            <div>
              <span className={labelClass}>{t.cover}</span>
              <p className="mb-2 text-[11px] text-[#666666]">
                {t.coverHint}
              </p>
              {coverPreview || savedCoverUrl ? (
                // A capa já existe: só a pré-visualização e o botão de remover.
                <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#3A3A3A] bg-[#141414]">
                  <Image
                    src={coverPreview ?? savedCoverUrl ?? ""}
                    alt={t.coverAlt}
                    fill
                    sizes="(max-width: 768px) 100vw, 50vw"
                    className="object-cover"
                  />
                  {/* The remove button also shows for the cover already saved: the
                      PATCH carries coverDataUrl: null and the route clears it. */}
                  <button
                    type="button"
                    onClick={() => setField("coverDataUrl", null)}
                    className="absolute top-2 right-2 flex h-7 w-7 items-center justify-center rounded-lg bg-black/70 text-[#8F8F8F] hover:text-rose-400 backdrop-blur-md"
                    title={t.removeCover}
                    aria-label={t.removeCover}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ) : (
                <ImagePicker
                  images={[]}
                  maxImages={1}
                  emptyLabel={t.chooseCoverImage}
                  addLabel={t.chooseCover}
                  alt={t.coverAlt}
                  onChange={(picked) => {
                    const first = picked[0];
                    setField("coverDataUrl", first ? first.url : null);
                  }}
                  onError={(message) => setFormError(message)}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-4 border-t border-[#3A3A3A] shrink-0 lg:mt-auto">
              {editingSkill && onDelete && (
                <AlertDialog>
                  <AlertDialogTrigger
                    render={
                      <button
                        type="button"
                        className="mr-auto text-xs font-semibold text-rose-400 hover:text-rose-300 transition-colors cursor-pointer"
                      >
                        {t.delete}
                      </button>
                    }
                  />
                  <AlertDialogContent size="sm">
                    <AlertDialogHeader>
                      <AlertDialogMedia>
                        <Trash2 size={18} />
                      </AlertDialogMedia>
                      <AlertDialogTitle>
                        {t.deleteConfirmTitle(editingSkill.name)}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {t.deleteConfirmBody}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => {
                          onDelete(editingSkill.id);
                          handleClose();
                        }}
                      >
                        {t.delete}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}

              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#B5B5B5] hover:text-white hover:bg-[#333333] transition-colors cursor-pointer"
              >
                {t.cancel}
              </button>
              {formError && (
                <span role="alert" className="mr-2 max-w-xs text-xs text-red-300">
                  {formError}
                </span>
              )}
              <button
                type="submit"
                disabled={saving}
                className="px-6 py-2 rounded-xl text-xs font-bold bg-[#3ECF8E] hover:bg-[#24B47E] text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                {saving ? t.saving : t.save}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}

/** Builds the POST body from the form values. */
export function skillCreateBody(values: SkillFormValues) {
  return toSkillPayload({
    name: values.name,
    summary: values.summary,
    whenToUse: values.whenToUse,
    howToUse: values.howToUse,
    expectedOutput: values.expectedOutput,
    presetPrompt: values.presetPrompt,
    outputType: values.outputType,
    materials: values.newMaterials,
    coverDataUrl: values.coverDataUrl ?? undefined,
  });
}

/** Builds the PATCH body from the form values. */
export function skillPatchBody(values: SkillFormValues) {
  return toSkillPatchPayload({
    name: values.name,
    summary: values.summary,
    whenToUse: values.whenToUse,
    howToUse: values.howToUse,
    expectedOutput: values.expectedOutput,
    presetPrompt: values.presetPrompt,
    outputType: values.outputType,
    keptMaterialIds: values.keptMaterials.map((material) => material.id),
    newMaterials: values.newMaterials,
    coverDataUrl: values.coverDataUrl,
  });
}

/** Empty optional text becomes null; the modal never sends null in a POST. */
export { emptyToNull };
