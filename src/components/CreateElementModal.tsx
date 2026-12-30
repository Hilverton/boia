"use client";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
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
import { useLocale, useMessages } from "@/i18n/client";
import { createElementMessages } from "@/i18n/messages/app-create-element";
import { elementStatusLabel } from "@/lib/element-filters";
import { shrinkImage } from "@/lib/image-shrink";
import { ElementImage, ElementTag } from "@/types";
import {
  Image as ImageIcon,
  Plus,
  RotateCcw,
  Star,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";

const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_IMAGES = 8;
// Base64 characters of images not yet saved; keeps the request under the 10 MB body limit.
const MAX_NEW_IMAGES_CHARS = 9_000_000;

type ElementKind = "personagem" | "local" | "adereco";
type ElementStatus =
  | "Sem status"
  | "andamento"
  | "aprovado"
  | "Precisa de revisão"
  | "Rejeitado";

function validStatus(status: ElementTag["status"] | undefined): ElementStatus {
  return status === "Sem status" ||
    status === "andamento" ||
    status === "aprovado" ||
    status === "Precisa de revisão" ||
    status === "Rejeitado"
    ? status
    : "Sem status";
}

export interface ElementSeed {
  imageUrl: string;
  name: string;
  description: string;
}

interface CreateElementModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Resolves with an error message, or null when saved (the modal then closes). */
  onSave: (element: ElementTag) => Promise<string | null>;
  editingElement?: ElementTag | null;
  onDelete?: (id: string) => void;
  /** Prefills the form from a generation (name, description and first image). */
  seed?: ElementSeed | null;
}

export function CreateElementModal({
  isOpen,
  onClose,
  onSave,
  editingElement,
  onDelete,
  seed,
}: CreateElementModalProps) {
  const t = useMessages(createElementMessages);
  const locale = useLocale();
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [category, setCategory] = useState<ElementKind>(
    editingElement?.kind || "personagem",
  );
  const [name, setName] = useState(editingElement?.name || "");
  const [version, setVersion] = useState(editingElement?.version || "01");
  const [handle, setHandle] = useState(editingElement?.handle || "");
  const [isHandleCustom, setIsHandleCustom] = useState(
    Boolean(editingElement?.handle),
  );
  const [description, setDescription] = useState(
    editingElement?.description || "",
  );
  const [status, setStatus] = useState<ElementStatus>(
    validStatus(editingElement?.status),
  );

  const [images, setImages] = useState<ElementImage[]>(
    editingElement?.images ||
      (editingElement?.avatarUrl
        ? [
            {
              id: "img-0",
              original: editingElement.avatarUrl,
              thumb: editingElement.avatarUrl,
            },
          ]
        : []),
  );
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isDragOver, setIsDragOver] = useState(false);
  const [seedImageState, setSeedImageState] = useState<{
    key: string;
    ok: boolean;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const seedLoadRef = useRef<{ key: string; promise: Promise<string> } | null>(
    null,
  );

  const seedName = seed?.name ?? "";
  const seedDescription = seed?.description ?? "";
  const seedImageUrl = seed?.imageUrl ?? "";
  const seedKey = seed
    ? `${seedImageUrl}|${seedName}|${seedDescription}`
    : null;
  const isLoadingSeedImage =
    seedKey !== null && seedImageState?.key !== seedKey;

  // Sync when editingElement changes
  useEffect(() => {
    if (editingElement) {
      setCategory(editingElement.kind);
      setName(editingElement.name);
      setVersion(editingElement.version || "01");
      setHandle(
        editingElement.handle || editingElement.triggerTag.replace(/^@/, ""),
      );
      setIsHandleCustom(true);
      setDescription(editingElement.description || "");
      setStatus(validStatus(editingElement.status));
      setImages(
        editingElement.images ||
          (editingElement.avatarUrl
            ? [
                {
                  id: "img-0",
                  original: editingElement.avatarUrl,
                  thumb: editingElement.avatarUrl,
                },
              ]
            : []),
      );
      setActiveImageIndex(0);
    } else {
      setCategory("personagem");
      setName(seedName);
      setVersion("01");
      setHandle("");
      setIsHandleCustom(false);
      setDescription(seedDescription);
      setStatus("Sem status");
      setImages([]);
      setActiveImageIndex(0);
    }
    setSeedImageState(null);
    setFormError(null);
  }, [editingElement, isOpen, seedName, seedDescription, seedImageUrl]);

  // Auto-generate handle when name or version changes, unless user edited it
  useEffect(() => {
    if (!isHandleCustom) {
      const cleanName = name
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "") // remove accents
        .replace(/[^\w\s-]/g, "")
        .trim();

      const combined = cleanName
        ? `${cleanName}${version ? version : ""}`.replace(/\s+/g, "")
        : "";
      setHandle(combined);
    }
  }, [name, version, isHandleCustom]);

  // Seed from a generation: load the generated image as the first element image.
  useEffect(() => {
    if (!isOpen || !seedKey || editingElement) return;

    const key = seedKey;
    let cancelled = false;

    let load =
      seedLoadRef.current?.key === key ? seedLoadRef.current.promise : null;
    if (!load) {
      load = fetch(seedImageUrl, { credentials: "omit" })
        .then((response) => {
          if (!response.ok) throw new Error("request failed");
          return response.blob();
        })
        .then(async (blob) => {
          const type = ACCEPTED_IMAGE_TYPES.includes(blob.type)
            ? blob.type
            : "image/png";
          const file = new File([blob], "geracao", { type });
          return shrinkImage(file);
        });
      seedLoadRef.current = { key, promise: load };
    }

    void load
      .then((url) => {
        if (cancelled) return;
        setSeedImageState({ key, ok: true });
        // Keep what the user added while the generated image was loading.
        setImages((prev) =>
          [
            { id: `img-${Date.now()}-seed`, original: url, thumb: url },
            ...prev,
          ].slice(0, MAX_IMAGES),
        );
        setActiveImageIndex(0);
      })
      .catch(() => {
        if (seedLoadRef.current?.key === key) seedLoadRef.current = null;
        if (cancelled) return;
        setSeedImageState({ key, ok: false });
        setFormError(t.seedImageError);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, seedKey, seedImageUrl, editingElement, t]);

  if (!isOpen) return null;

  const handleFileUpload = (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    setFormError(null);

    fileArray.forEach((file, idx) => {
      if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) {
        setFormError(t.invalidImageType);
        return;
      }
      // Shrunk in the browser: the JSON body to the server stays small (limit ~10 MB).
      void shrinkImage(file)
        .then((url) => {
          setImages((prev) =>
            prev.length >= MAX_IMAGES
              ? prev
              : [
                  ...prev,
                  { id: `img-${Date.now()}-${idx}`, original: url, thumb: url },
                ],
          );
        })
        .catch(() => setFormError(t.readImageError));
    });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileUpload(e.dataTransfer.files);
    }
  };

  const handleSetCover = (index: number) => {
    if (index === 0) return;
    setImages((prev) => {
      const target = prev[index];
      const rest = prev.filter((_, i) => i !== index);
      return [target, ...rest];
    });
    setActiveImageIndex(0);
  };

  const handleRemoveImage = (index: number) => {
    setImages((prev) => prev.filter((_, i) => i !== index));
    if (activeImageIndex >= index && activeImageIndex > 0) {
      setActiveImageIndex(activeImageIndex - 1);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const newBytes = images
      .filter((img) => img.original.startsWith("data:"))
      .reduce((sum, img) => sum + img.original.length, 0);
    if (newBytes > MAX_NEW_IMAGES_CHARS) {
      setFormError(
        t.tooManyBytes,
      );
      return;
    }
    setFormError(null);
    const finalHandle = handle.trim() || name.replace(/\s+/g, "") || "elemento";
    const triggerTag = `@${finalHandle}`;
    const avatarUrl = images[0]?.thumb || images[0]?.original || undefined;

    const elementPayload: ElementTag = {
      id: editingElement?.id || `elem-${Date.now()}`,
      name: name.trim() || "Novo elemento",
      version: version.trim() || undefined,
      handle: finalHandle,
      triggerTag,
      kind: category,
      status,
      description: description.trim() || undefined,
      avatarUrl,
      images,
      createdAt: editingElement?.createdAt || new Date().toISOString(),
    };

    setSaving(true);
    const error = await onSave(elementPayload);
    setSaving(false);
    if (error) {
      setFormError(error);
      return;
    }
    onClose();
  };

  const activeImage = images[activeImageIndex];

  const categoryItems = [
    { value: "personagem", label: t.kindCharacter },
    { value: "local", label: t.kindLocations },
    { value: "adereco", label: t.kindObjects },
  ] as const satisfies ReadonlyArray<{ value: ElementKind; label: string }>;

  const statusItems = [
    { value: "Sem status", label: elementStatusLabel("Sem status", locale) },
    { value: "andamento", label: elementStatusLabel("andamento", locale) },
    { value: "aprovado", label: elementStatusLabel("aprovado", locale) },
    { value: "Precisa de revisão", label: elementStatusLabel("Precisa de revisão", locale) },
    { value: "Rejeitado", label: elementStatusLabel("Rejeitado", locale) },
  ] as const satisfies ReadonlyArray<{
    value: ElementStatus;
    label: string;
  }>;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-270 rounded-2xl border border-[#4A4A4A] bg-[#242424] shadow-2xl shadow-black/90 overflow-hidden flex flex-col max-h-[95vh]"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={editingElement ? t.editTitle : t.createTitle}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#3A3A3A] shrink-0">
          <h2 className="text-base font-bold text-[#FFFFFF] tracking-tight">
            {editingElement ? t.editTitle : t.createTitle}
          </h2>
          <button
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors cursor-pointer"
            aria-label={t.close}
          >
            <X size={18} />
          </button>
        </div>

        {/* Modal Body - 2 Columns */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-5 sm:gap-6 lg:min-h-115">
          {/* LEFT COLUMN: Visual Dropzone & Preview (7 cols) */}
          <div className="lg:col-span-7 flex flex-col rounded-2xl border border-[#3A3A3A] bg-[#1C1C1C] p-3.5 overflow-hidden">
            {/* Hidden File Input */}
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*"
              className="hidden"
              onChange={(e) =>
                e.target.files && handleFileUpload(e.target.files)
              }
            />

            {/* Preview Stage / Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={handleDrop}
              className={`relative flex-1 min-h-52 sm:min-h-75 lg:min-h-90 rounded-xl flex items-center justify-center overflow-hidden transition-all select-none ${
                isDragOver
                  ? "border-2 border-dashed border-[#3ECF8E] bg-[#3ECF8E]/10"
                  : "border border-[#3A3A3A]/60 bg-[#141414]"
              }`}
            >
              {activeImage ? (
                <Image
                  src={activeImage.original}
                  alt={name || t.elementFallbackAlt}
                  fill
                  sizes="(max-width: 768px) 100vw, 50vw"
                  className="object-contain"
                />
              ) : isLoadingSeedImage ? (
                <span className="text-xs font-medium text-[#8F8F8F]">
                  {t.loadingImage}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full h-full flex flex-col items-center justify-center gap-3 p-6 text-center cursor-pointer hover:bg-[#262626]/50 transition-colors"
                >
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#333333]/80 text-[#8F8F8F]">
                    <UploadCloud size={26} className="text-[#8F8F8F]" />
                  </div>
                  <span className="text-xs font-medium text-[#8F8F8F]">
                    {t.dropHint}
                  </span>
                </button>
              )}
            </div>

            {/* Bottom Strip: Thumbnails & Action Controls */}
            <div className="mt-3 flex items-center gap-2 pt-2 border-t border-[#3A3A3A]/60">
              {/* Thumbnails list */}
              <div className="flex items-center gap-2 overflow-x-auto max-w-[calc(100%-140px)] py-1">
                {images.map((img, idx) => (
                  <button
                    key={img.id}
                    type="button"
                    onClick={() => setActiveImageIndex(idx)}
                    className={`relative h-11 w-11 shrink-0 rounded-lg overflow-hidden border transition-all cursor-pointer ${
                      activeImageIndex === idx
                        ? "border-[#3ECF8E] ring-2 ring-[#3ECF8E]/40"
                        : "border-[#4A4A4A] opacity-70 hover:opacity-100"
                    }`}
                  >
                    <Image
                      src={img.thumb || img.original}
                      alt=""
                      fill
                      sizes="44px"
                      className="object-cover"
                    />
                    {idx === 0 && (
                      <span className="absolute bottom-0 left-0 right-0 bg-[#3ECF8E]/90 text-[8px] font-bold text-[#1C1C1C] text-center leading-tight">
                        {t.coverBadge}
                      </span>
                    )}
                  </button>
                ))}
              </div>

              {/* Add buttons */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#4A4A4A] bg-[#333333] text-[#8F8F8F] hover:text-white hover:border-[#3ECF8E]/50 transition-all cursor-pointer"
                title={t.addFromComputer}
              >
                <Plus size={16} />
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#4A4A4A] bg-[#333333] text-[#8F8F8F] hover:text-white hover:border-[#3ECF8E]/50 transition-all cursor-pointer"
                title={t.addFromLibrary}
              >
                <ImageIcon size={15} />
              </button>

              {/* Action Buttons for active image */}
              {activeImage && (
                <div className="ml-auto flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleSetCover(activeImageIndex)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#3A3A3A] text-[#8F8F8F] hover:text-[#3ECF8E] hover:bg-[#333333] transition-colors cursor-pointer"
                    title={t.useAsCover}
                  >
                    <Star size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemoveImage(activeImageIndex)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#3A3A3A] text-[#8F8F8F] hover:text-rose-400 hover:bg-[#333333] transition-colors cursor-pointer"
                    title={t.removeImage}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Form Fields (5 cols) */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 flex flex-col justify-between space-y-4"
          >
            <div className="space-y-4">
              {/* Categoria */}
              <div>
                <label className="block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5">
                  {t.category}
                </label>
                <Select
                  value={category}
                  onValueChange={(val) => {
                    if (val) setCategory(val as ElementKind);
                  }}
                  items={categoryItems}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.selectCategory} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {categoryItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>

              {/* Nome */}
              <div>
                <label className="block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5">
                  {t.name}
                </label>
                <input
                  ref={nameInputRef}
                  type="text"
                  autoFocus={!editingElement}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t.namePlaceholder}
                  className="w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3.5 py-2.5 text-xs sm:text-sm text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E] transition-colors"
                  required
                />
              </div>

              {/* Versão */}
              <div>
                <label className="block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5">
                  {t.version}
                </label>
                <input
                  type="text"
                  value={version}
                  onChange={(e) => setVersion(e.target.value)}
                  placeholder={t.versionPlaceholder}
                  className="w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3.5 py-2.5 text-xs sm:text-sm text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E] transition-colors"
                />
              </div>

              {/* ID do elemento */}
              <div>
                <label className="block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5">
                  {t.elementId}
                </label>
                <div className="relative flex items-center rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3 py-1.5 focus-within:border-[#3ECF8E] transition-colors">
                  <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#3ECF8E]/15 text-[#3ECF8E] font-bold text-xs shrink-0 mr-2">
                    @
                  </span>
                  <input
                    type="text"
                    value={handle}
                    onChange={(e) => {
                      setHandle(e.target.value.replace(/\s+/g, ""));
                      setIsHandleCustom(true);
                    }}
                    placeholder={t.handlePlaceholder}
                    className="w-full bg-transparent text-xs sm:text-sm text-[#EDEDED] placeholder-[#666666] outline-none font-mono"
                  />
                  {isHandleCustom && (
                    <button
                      type="button"
                      onClick={() => setIsHandleCustom(false)}
                      className="p-1 rounded text-[#8F8F8F] hover:text-white"
                      title={t.handleReset}
                    >
                      <RotateCcw size={13} />
                    </button>
                  )}
                </div>
                <small className="block text-[11px] text-[#666666] mt-1.5">
                  {t.handleHint}{" "}
                  <strong className="text-[#3ECF8E] font-mono">
                    @{handle || t.handleFallback}
                  </strong>
                </small>
              </div>

              {/* Descrição */}
              <div>
                <label className="block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5">
                  {t.description}
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  placeholder={t.descriptionPlaceholder}
                  className="w-full rounded-xl border border-[#4A4A4A] bg-[#1C1C1C] px-3.5 py-2.5 text-xs sm:text-sm text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E] transition-colors resize-none"
                />
              </div>

              {/* Status */}
              <div>
                <label className="block text-xs font-semibold text-[#8F8F8F] uppercase tracking-wider mb-1.5">
                  {t.status}
                </label>
                <Select
                  value={status}
                  onValueChange={(val) => {
                    if (val) setStatus(val as ElementStatus);
                  }}
                  items={statusItems}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder={t.selectStatus} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      {statusItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Footer Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2 sm:gap-3 pt-4 border-t border-[#3A3A3A] shrink-0">
              {editingElement && onDelete && (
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
                        {t.deleteTitle(editingElement.handle || editingElement.name)}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {t.deleteBody(editingElement.handle || editingElement.name)}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={() => {
                          onDelete(editingElement.id);
                          onClose();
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
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#B5B5B5] hover:text-white hover:bg-[#333333] transition-colors cursor-pointer"
              >
                {t.cancel}
              </button>
              {formError && (
                <span
                  role="alert"
                  className="mr-2 max-w-xs text-xs text-red-300"
                >
                  {formError}
                </span>
              )}
              <button
                type="submit"
                disabled={saving || isLoadingSeedImage}
                className="px-6 py-2 rounded-xl text-xs font-bold bg-[#3ECF8E] hover:bg-[#24B47E] text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                {saving ? t.saving : t.save}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
