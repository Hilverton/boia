"use client";

import {
  Box,
  Check,
  Film,
  LayoutGrid,
  MapPin,
  Maximize2,
  Music,
  Search,
  Trash2,
  Upload,
  Users,
  X,
} from "lucide-react";
import Image from "next/image";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AUDIO_REFERENCE_MIME,
  audioFileError,
  formatAudioDuration,
  isAudioCandidate,
} from "@/lib/audio-reference";
import {
  VIDEO_REFERENCE_ACCEPT,
  formatVideoDuration,
  isVideoCandidate,
  videoFileError,
} from "@/lib/video-reference";
import { cn } from "@/lib/utils";
import type { ElementTag, GenerationItem } from "@/types";

export type PickerTab = "uploads" | "elements" | "generations" | "liked";
type SortOrder = "recent" | "name";
type UploadKindFilter = "all" | "image" | "video" | "audio";

const SORT_ITEMS = [
  { value: "recent", label: "Mais recentes" },
  { value: "name", label: "Por nome" },
] as const satisfies ReadonlyArray<{ value: SortOrder; label: string }>;

const UPLOAD_KIND_FILTERS: Array<{ id: UploadKindFilter; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "image", label: "Imagens" },
  { id: "video", label: "Vídeos" },
  { id: "audio", label: "Áudio" },
];

export interface UploadEntry {
  id: string;
  dataUrl: string;
  /** Signed URL of a persisted upload; available before the file is downloaded into memory. */
  url?: string;
  videoUrl?: string;
  label: string;
  kind: "image" | "video" | "audio";
  /** Read from the file's metadata when it was stored; absent when the browser could not tell. */
  durationSeconds?: number;
}

export interface PickerSelection {
  uploadIds: string[];
  generationIds: string[];
  handles: string[];
}

/** What storing picked files gives back: all ids, plus the video and audio ids among them. */
export interface UploadResult {
  ids: string[];
  videoIds: string[];
  audioIds: string[];
  error: string | null;
}

interface ReferencePickerProps {
  initialTab: PickerTab;
  onClose: () => void;
  /** False when the model takes no reference images: only the @ elements tab is useful. */
  canAttach: boolean;
  /** Most images (uploads + generations) the model accepts. */
  limit: number;
  /** Most video files the model accepts, or null/undefined when it takes no video references. */
  videoLimit?: number | null;
  /** Most audio files the model accepts, or null/undefined when it takes no audio. */
  audioLimit?: number | null;
  /** True lets the Uploads tab accept images, videos, and MP3s regardless of the active model. */
  allowMultiMedia?: boolean;
  /** False hides the @ elements tab (frame slots take a single image). */
  showElements?: boolean;
  uploads: UploadEntry[];
  attachedUploadIds: string[];
  elements: ElementTag[];
  mentionedHandles: string[];
  generations: GenerationItem[];
  attachedGenerationIds: string[];
  /** Persists picked files (images, videos, MP3s) and returns their ids. */
  onUploadFiles: (files: File[]) => Promise<UploadResult>;
  /** Deletes the upload from the account; resolves with an error message or null on success. */
  onRemoveUpload: (id: string) => Promise<string | null>;
  onConfirm: (selection: PickerSelection) => void;
}

const TABS: Array<{ id: PickerTab; label: string }> = [
  { id: "uploads", label: "Uploads" },
  { id: "elements", label: "Elementos" },
  { id: "generations", label: "Gerações" },
  { id: "liked", label: "Curtidos" },
];

const KIND_FILTERS: Array<{
  id: "all" | ElementTag["kind"];
  label: string;
  icon: React.ComponentType<{ size?: number }>;
}> = [
  { id: "all", label: "Todos", icon: LayoutGrid },
  { id: "personagem", label: "Personagens", icon: Users },
  { id: "local", label: "Locais", icon: MapPin },
  { id: "adereco", label: "Adereços", icon: Box },
];

const KIND_LABEL: Record<ElementTag["kind"], string> = {
  personagem: "Personagem",
  local: "Local",
  adereco: "Adereço",
};

function toggled<T>(set: Set<T>, value: T): Set<T> {
  const next = new Set(set);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
}

/** Splits the ids of the uploads into image, video, and audio counts. */
function countUploadKinds(
  ids: Iterable<string>,
  kindById: ReadonlyMap<string, UploadEntry["kind"]>,
) {
  let image = 0;
  let video = 0;
  let audio = 0;
  for (const id of ids) {
    const kind = kindById.get(id);
    if (kind === "audio") audio += 1;
    else if (kind === "video") video += 1;
    else image += 1;
  }
  return { image, video, audio };
}

function Tile({
  selected,
  disabled,
  onClick,
  actions,
  children,
  label,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  actions?: React.ReactNode;
  children: React.ReactNode;
  label: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-xl border bg-[#2E2E2E] text-left transition-all",
        selected
          ? "border-[#3ECF8E] ring-1 ring-[#3ECF8E]"
          : "border-[#3A3A3A] hover:border-[#4A4A4A]",
      )}
    >
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-pressed={selected}
        className="flex w-full flex-col text-left cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
      >
        <div className="relative aspect-square w-full bg-[#1C1C1C]">
          {children}
          <span
            className={cn(
              "absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full border text-white",
              selected
                ? "border-[#3ECF8E] bg-[#3ECF8E]"
                : "border-white/40 bg-black/40 opacity-0 group-hover:opacity-100",
            )}
          >
            {selected && <Check size={12} />}
          </span>
        </div>
        <div className="min-h-9.5 px-2 py-1.5 text-[11px] leading-tight text-[#8F8F8F]">
          {label}
        </div>
      </button>
      {actions ? (
        <div className="absolute right-2 top-2 z-10 flex flex-col gap-1.5 opacity-100 transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function ReferencePicker({
  initialTab,
  onClose,
  canAttach,
  limit,
  videoLimit = null,
  audioLimit = null,
  allowMultiMedia = false,
  showElements = true,
  uploads,
  attachedUploadIds,
  elements,
  mentionedHandles,
  generations,
  attachedGenerationIds,
  onUploadFiles,
  onRemoveUpload,
  onConfirm,
}: ReferencePickerProps) {
  const [tab, setTab] = useState<PickerTab>(initialTab);
  const [previewUpload, setPreviewUpload] = useState<UploadEntry | null>(null);
  const [selUploads, setSelUploads] = useState(
    () => new Set(attachedUploadIds),
  );
  const [selGens, setSelGens] = useState(() => new Set(attachedGenerationIds));
  const [selHandles, setSelHandles] = useState(() => new Set(mentionedHandles));
  const [kind, setKind] = useState<"all" | ElementTag["kind"]>("all");
  const [uploadKind, setUploadKind] = useState<UploadKindFilter>("all");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortOrder>("recent");
  const [notice, setNotice] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (previewUpload) setPreviewUpload(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, previewUpload]);

  // In multi-media mode (normal Uploads tab), images, videos, and MP3s can always be uploaded
  // to the account's uploads, while selection stays gated to the kinds the active model accepts.
  const videoOffered = allowMultiMedia && videoLimit !== null;
  const audioOffered = allowMultiMedia && audioLimit !== null;
  const uploadsOpen = allowMultiMedia || canAttach || videoOffered || audioOffered;
  const uploadAccept = allowMultiMedia
    ? `image/png,image/jpeg,image/webp,${VIDEO_REFERENCE_ACCEPT},${AUDIO_REFERENCE_MIME}`
    : "image/png,image/jpeg,image/webp";

  const uploadKindMap = useMemo(() => {
    const map = new Map<string, UploadEntry["kind"]>();
    for (const u of uploads) map.set(u.id, u.kind);
    return map;
  }, [uploads]);

  const kindSupported = (itemKind: UploadEntry["kind"]): boolean => {
    if (itemKind === "audio") return audioOffered;
    if (itemKind === "video") return videoOffered;
    return canAttach;
  };

  const selectedKinds = countUploadKinds(selUploads, uploadKindMap);
  const imageCount = selectedKinds.image + selGens.size;
  const videoCount = selectedKinds.video;
  const audioCount = selectedKinds.audio;
  const total = selUploads.size + selGens.size + selHandles.size;

  const tryAdd = (addKind: UploadEntry["kind"]): boolean => {
    if (addKind === "audio") {
      if (!audioOffered) {
        setNotice("Este modelo não aceita áudio MP3 como referência.");
        return false;
      }
      const max = audioLimit ?? 0;
      if (audioCount >= max) {
        setNotice(`Máximo de ${max} áudios para este modelo.`);
        return false;
      }
    } else if (addKind === "video") {
      if (!videoOffered) {
        setNotice("Este modelo não aceita vídeos como referência.");
        return false;
      }
      const max = videoLimit ?? 0;
      if (videoCount >= max) {
        setNotice(`Máximo de ${max} vídeos para este modelo.`);
        return false;
      }
    } else {
      if (!canAttach) {
        setNotice("Este modelo não aceita imagens de referência.");
        return false;
      }
      if (imageCount >= limit) {
        setNotice(`Máximo de ${limit} imagens para este modelo.`);
        return false;
      }
    }
    setNotice(null);
    return true;
  };

  const toggleUpload = (id: string) => {
    const itemKind = uploadKindMap.get(id) ?? "image";
    if (!selUploads.has(id) && !tryAdd(itemKind)) {
      return;
    }
    setSelUploads((prev) => toggled(prev, id));
  };
  const toggleGeneration = (id: string) => {
    if (!selGens.has(id) && !tryAdd("image")) return;
    setSelGens((prev) => toggled(prev, id));
  };

  const handleRemoveUpload = async (id: string) => {
    const error = await onRemoveUpload(id);
    if (error) {
      setNotice(error);
      return;
    }
    setSelUploads((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setPreviewUpload((current) => (current?.id === id ? null : current));
  };

  const handleFiles = async (files: File[]) => {
    const images =
      allowMultiMedia || canAttach
        ? files.filter((file) => file.type.startsWith("image/"))
        : [];
    // Video and audio are checked here so refused files explain why instead of vanishing.
    const videos: File[] = [];
    let videoNotice: string | null = null;
    if (allowMultiMedia) {
      for (const file of files) {
        if (!isVideoCandidate(file)) continue;
        const problem = videoFileError(file);
        if (problem) videoNotice = problem;
        else videos.push(file);
      }
    }
    const audios: File[] = [];
    let audioNotice: string | null = null;
    if (allowMultiMedia) {
      for (const file of files) {
        if (!isAudioCandidate(file)) continue;
        const problem = audioFileError(file);
        if (problem) audioNotice = problem;
        else audios.push(file);
      }
    }
    const accepted = [...images, ...videos, ...audios];
    if (accepted.length === 0) {
      const msg = [videoNotice, audioNotice].filter(Boolean).join(" ");
      if (msg) setNotice(msg);
      return;
    }
    setUploading(true);
    try {
      const { ids, videoIds, audioIds, error } = await onUploadFiles(accepted);
      const newVideo = new Set(videoIds);
      const newAudio = new Set(audioIds);
      const knownKinds = new Map(uploadKindMap);
      for (const id of ids) {
        if (newAudio.has(id)) knownKinds.set(id, "audio");
        else if (newVideo.has(id)) knownKinds.set(id, "video");
        else knownKinds.set(id, "image");
      }

      const videoMax = videoLimit ?? 0;
      const audioMax = audioLimit ?? 0;
      const newImages = ids.length - videoIds.length - audioIds.length;
      const unsupportedNotes: string[] = [];
      if (newImages > 0 && !canAttach) {
        unsupportedNotes.push("Imagem salva nos seus uploads; este modelo não aceita imagens.");
      }
      if (videoIds.length > 0 && !videoOffered) {
        unsupportedNotes.push("Vídeo salvo nos seus uploads; este modelo não aceita vídeos.");
      }
      if (audioIds.length > 0 && !audioOffered) {
        unsupportedNotes.push("Áudio salvo nos seus uploads; este modelo não aceita áudio MP3.");
      }

      const imageOver = canAttach && imageCount + newImages > limit;
      const videoOver = videoOffered && videoCount + videoIds.length > videoMax;
      const audioOver = audioOffered && audioCount + audioIds.length > audioMax;
      const limitNotice = [
        imageOver ? `Máximo de ${limit} imagens para este modelo.` : null,
        videoOver ? `Máximo de ${videoMax} vídeos para este modelo.` : null,
        audioOver ? `Máximo de ${audioMax} áudios para este modelo.` : null,
      ]
        .filter(Boolean)
        .join(" ");
      const message = [error, videoNotice, audioNotice, ...unsupportedNotes, limitNotice]
        .filter(Boolean)
        .join(" ");
      if (message) setNotice(message);
      setSelUploads((prev) => {
        const next = new Set(prev);
        const counts = countUploadKinds(next, knownKinds);
        let curImages = counts.image + selGens.size;
        let curVideos = counts.video;
        let curAudio = counts.audio;
        for (const id of ids) {
          if (newAudio.has(id)) {
            if (!audioOffered || curAudio >= audioMax) continue;
            curAudio += 1;
          } else if (newVideo.has(id)) {
            if (!videoOffered || curVideos >= videoMax) continue;
            curVideos += 1;
          } else {
            if (!canAttach || curImages >= limit) continue;
            curImages += 1;
          }
          next.add(id);
        }
        return next;
      });
    } finally {
      setUploading(false);
    }
  };

  const needle = search.trim().toLowerCase();

  const visibleElements = useMemo(() => {
    const list = elements.filter(
      (el) =>
        el.handle &&
        (kind === "all" || el.kind === kind) &&
        (!needle ||
          el.name.toLowerCase().includes(needle) ||
          el.handle.toLowerCase().includes(needle)),
    );
    return sort === "name"
      ? [...list].sort((a, b) => a.name.localeCompare(b.name))
      : list;
  }, [elements, kind, needle, sort]);

  const readyImages = useMemo(
    () =>
      generations.filter(
        (g) =>
          g.type === "image" &&
          g.status === "ready" &&
          g.imageUrl &&
          !g.pending,
      ),
    [generations],
  );
  const generationList = useMemo(() => {
    const base =
      tab === "liked" ? readyImages.filter((g) => g.isFavorite) : readyImages;
    const filtered = needle
      ? base.filter((g) => g.prompt.toLowerCase().includes(needle))
      : base;
    return sort === "name"
      ? [...filtered].sort((a, b) => a.prompt.localeCompare(b.prompt))
      : filtered;
  }, [readyImages, tab, needle, sort]);

  // Show kind filter pills whenever multi-media uploads are enabled.
  const kindFilterShown = allowMultiMedia;
  const visibleUploads = useMemo(() => {
    const byKind = uploads.filter(
      (u) =>
        (allowMultiMedia || u.kind === "image") &&
        (!kindFilterShown || uploadKind === "all" || u.kind === uploadKind),
    );
    const filtered = needle
      ? byKind.filter((u) => u.label.toLowerCase().includes(needle))
      : byKind;
    return sort === "name"
      ? [...filtered].sort((a, b) => a.label.localeCompare(b.label))
      : filtered;
  }, [uploads, needle, sort, uploadKind, allowMultiMedia, kindFilterShown]);

  const tabs = showElements ? TABS : TABS.filter((item) => item.id !== "elements");

  const renderUploadActions = (item: UploadEntry) => (
    <>
      <button
        type="button"
        onClick={() => setPreviewUpload(item)}
        title="Visualizar"
        aria-label={`Visualizar ${item.label}`}
        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm transition-colors hover:bg-[#3ECF8E] hover:text-[#1C1C1C]"
      >
        <Maximize2 size={12} />
      </button>
      <button
        type="button"
        onClick={() => void handleRemoveUpload(item.id)}
        title="Excluir upload"
        aria-label={`Excluir ${item.label}`}
        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full bg-black/70 text-white backdrop-blur-sm transition-colors hover:bg-red-500"
      >
        <Trash2 size={12} />
      </button>
    </>
  );

  // Portal: the composer is positioned with a transform, which would otherwise make this
  // "fixed" overlay relative to the composer instead of the viewport.
  return createPortal(
    <>
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Escolher referências"
        className="flex h-[min(720px,92vh)] sm:h-[min(720px,88vh)] w-full max-w-260 flex-col overflow-hidden rounded-2xl border border-[#4A4A4A] bg-[#242424] shadow-2xl"
      >
        {/* Tabs + search */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 border-b border-[#3A3A3A] px-3 sm:px-4 py-3">
          <div
            className="flex items-center gap-1 overflow-x-auto max-w-full"
            role="tablist"
          >
            {tabs.map((item) => {
              // Uploads opens for audio alone; generations and liked only ever hold images.
              const disabled =
                item.id === "uploads"
                  ? !uploadsOpen
                  : !canAttach && item.id !== "elements";
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.id}
                  disabled={disabled}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "rounded-full px-4 py-1.5 text-sm font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40",
                    tab === item.id
                      ? "bg-[#EDEDED] text-[#1C1C1C]"
                      : "text-[#8F8F8F] hover:text-white",
                  )}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <label className="relative min-w-0 flex-1 sm:w-52 sm:flex-none">
              <Search
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#666666]"
              />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={tab === "elements" ? "Buscar elemento" : "Buscar"}
                className="h-8 w-full rounded-lg border border-[#4A4A4A] bg-[#1C1C1C] pl-8 pr-2 text-xs text-white placeholder-[#666666] focus:border-[#3ECF8E] focus:outline-none"
              />
            </label>
            <Select
              value={sort}
              onValueChange={(val) => {
                if (val) setSort(val as SortOrder);
              }}
              items={SORT_ITEMS}
            >
              <SelectTrigger
                size="sm"
                aria-label="Ordenar"
                className="w-36 shrink-0"
              >
                <SelectValue placeholder="Ordenar" />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectGroup>
                  {SORT_ITEMS.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <button
              type="button"
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-[#8F8F8F] hover:bg-[#333333] hover:text-white cursor-pointer"
              aria-label="Fechar"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {!canAttach && (
          <p className="border-b border-[#3A3A3A] bg-[#3ECF8E]/10 px-4 py-2 text-xs text-[#A7F3D0]">
            {videoOffered && audioOffered
              ? "Este modelo não aceita imagens de referência: use vídeos ou áudio MP3 na aba Uploads ou cite elementos como texto."
              : videoOffered
                ? "Este modelo não aceita imagens de referência: use vídeos na aba Uploads ou cite elementos como texto."
                : audioOffered
                  ? "Este modelo não aceita imagens de referência: use áudio MP3 na aba Uploads ou cite elementos como texto."
                  : "Este modelo não aceita imagens de referência: só dá para citar elementos como texto."}
          </p>
        )}

        {/* Body */}
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          {tab === "elements" && (
            <nav className="flex w-full sm:w-44 shrink-0 sm:flex-col gap-1 overflow-x-auto border-b sm:border-b-0 sm:border-r border-[#3A3A3A] p-2 sm:p-3">
              {KIND_FILTERS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setKind(id)}
                  className={cn(
                    "flex shrink-0 sm:w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs sm:text-sm cursor-pointer",
                    kind === id
                      ? "bg-[#333333] text-white"
                      : "text-[#8F8F8F] hover:bg-[#2A2A2A] hover:text-white",
                  )}
                >
                  <Icon size={14} />
                  {label}
                </button>
              ))}
            </nav>
          )}

          <div
            className={cn(
              "min-w-0 flex-1 overflow-y-auto p-4",
              dragging && "bg-[#3ECF8E]/5",
            )}
            onDragOver={(e) => {
              if (
                tab === "uploads" &&
                uploadsOpen &&
                Array.from(e.dataTransfer.types).includes("Files")
              ) {
                e.preventDefault();
                setDragging(true);
              }
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              setDragging(false);
              if (tab !== "uploads" || !uploadsOpen) return;
              e.preventDefault();
              void handleFiles(Array.from(e.dataTransfer.files));
            }}
          >
            {tab === "uploads" && kindFilterShown && (
              <div
                role="group"
                aria-label="Tipo de arquivo"
                className="mb-3 flex flex-wrap gap-1.5"
              >
                {UPLOAD_KIND_FILTERS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={uploadKind === id}
                    onClick={() => setUploadKind(id)}
                    className={cn(
                      "rounded-full px-3 py-1 text-xs font-medium cursor-pointer transition-colors",
                      uploadKind === id
                        ? "bg-[#333333] text-white"
                        : "text-[#8F8F8F] hover:bg-[#2A2A2A] hover:text-white",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {tab === "uploads" && uploadsOpen && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept={uploadAccept}
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleFiles(Array.from(e.target.files ?? []));
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="flex aspect-square min-h-37.5 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#4A4A4A] px-2 text-center text-[#8F8F8F] hover:border-[#3ECF8E]/60 hover:text-white cursor-pointer"
                  >
                    <Upload size={20} />
                    <span className="text-sm font-medium">
                      {uploading ? "Carregando…" : "Carregar mídia"}
                    </span>
                    <span className="text-[11px] text-[#666666]">
                      {allowMultiMedia
                        ? "Imagens, vídeos, MP3 ou arraste aqui"
                        : "ou arraste aqui"}
                    </span>
                  </button>
                  {visibleUploads.map((item) => {
                    const unsupported = !kindSupported(item.kind);
                    const unsupportedText = "Não aceito neste modelo";
                    if (item.kind === "audio") {
                      return (
                        <Tile
                          key={item.id}
                          selected={selUploads.has(item.id)}
                          disabled={unsupported}
                          onClick={() => toggleUpload(item.id)}
                          actions={renderUploadActions(item)}
                          label={
                            <>
                              <span className="block truncate text-[#EDEDED]">
                                {item.label}
                              </span>
                              <span className="block truncate text-[#666666]">
                                {unsupported
                                  ? unsupportedText
                                  : (formatAudioDuration(item.durationSeconds) ?? "Áudio MP3")}
                              </span>
                            </>
                          }
                        >
                          <span className="absolute inset-0 flex items-center justify-center text-[#8F8F8F]">
                            <Music size={32} />
                          </span>
                        </Tile>
                      );
                    }
                    if (item.kind === "video") {
                      return (
                        <Tile
                          key={item.id}
                          selected={selUploads.has(item.id)}
                          disabled={unsupported}
                          onClick={() => toggleUpload(item.id)}
                          actions={renderUploadActions(item)}
                          label={
                            <>
                              <span className="block truncate text-[#EDEDED]">
                                {item.label}
                              </span>
                              <span className="block truncate text-[#666666]">
                                {unsupported
                                  ? unsupportedText
                                  : (formatVideoDuration(item.durationSeconds) ?? "Vídeo")}
                              </span>
                            </>
                          }
                        >
                          {item.videoUrl || item.url ? (
                            <video
                              src={item.videoUrl || item.url}
                              muted
                              playsInline
                              preload="metadata"
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 text-white">
                            <Film size={24} />
                          </span>
                        </Tile>
                      );
                    }
                    return (
                      <Tile
                        key={item.id}
                        selected={selUploads.has(item.id)}
                        disabled={unsupported}
                        onClick={() => toggleUpload(item.id)}
                        actions={renderUploadActions(item)}
                        label={
                          <>
                            <span className="line-clamp-2 break-all">
                              {item.label}
                            </span>
                            {unsupported && (
                              <span className="block text-[#666666]">
                                {unsupportedText}
                              </span>
                            )}
                          </>
                        }
                      >
                        <Image
                          src={item.dataUrl || item.url || ""}
                          alt={item.label}
                          fill
                          sizes="160px"
                          className="object-contain"
                        />
                      </Tile>
                    );
                  })}
                </>
              )}

              {tab === "elements" &&
                visibleElements.map((el) => {
                  const handle = el.handle as string;
                  const thumb =
                    el.avatarUrl ??
                    el.images?.[0]?.thumb ??
                    el.images?.[0]?.original;
                  return (
                    <Tile
                      key={el.id}
                      selected={selHandles.has(handle)}
                      onClick={() =>
                        setSelHandles((prev) => toggled(prev, handle))
                      }
                      label={
                        <>
                          <span className="block truncate">
                            {KIND_LABEL[el.kind]} · {el.name}
                          </span>
                          <span className="block truncate text-sm font-semibold text-[#EDEDED]">
                            @{handle}
                          </span>
                        </>
                      }
                    >
                      {thumb ? (
                        <Image
                          src={thumb}
                          alt={el.name}
                          fill
                          sizes="160px"
                          className="object-contain"
                        />
                      ) : null}
                    </Tile>
                  );
                })}

              {(tab === "generations" || tab === "liked") &&
                generationList.map((item) => (
                  <Tile
                    key={item.id}
                    selected={selGens.has(item.id)}
                    onClick={() => toggleGeneration(item.id)}
                    label={<span className="line-clamp-2">{item.prompt}</span>}
                  >
                    <Image
                      src={item.imageUrl}
                      alt={item.prompt}
                      fill
                      sizes="160px"
                      className="object-contain"
                    />
                  </Tile>
                ))}
            </div>

            {tab === "elements" && visibleElements.length === 0 && (
              <p className="py-10 text-center text-sm text-[#666666]">
                {elements.length === 0
                  ? "Você ainda não criou elementos."
                  : "Nenhum elemento encontrado."}
              </p>
            )}
            {(tab === "generations" || tab === "liked") &&
              generationList.length === 0 && (
                <p className="py-10 text-center text-sm text-[#666666]">
                  Nada aqui ainda.
                </p>
              )}
            {tab === "uploads" && uploadsOpen && visibleUploads.length === 0 && (
              <p className="pt-4 text-center text-xs text-[#666666]">
                {allowMultiMedia
                  ? "Os arquivos enviados ficam salvos na sua conta."
                  : "As imagens enviadas ficam salvas na sua conta."}
              </p>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#3A3A3A] px-4 py-3">
          <p className="text-xs text-[#8F8F8F]">
            <strong className="text-white">{total} selecionados</strong>
            <span className="ml-2">
              {notice ??
                "Selecione os recursos e confirme. Fechar mantém as referências atuais."}
            </span>
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-[#4A4A4A] px-4 text-sm font-medium text-[#EDEDED] hover:bg-[#333333] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() =>
                onConfirm({
                  uploadIds: [...selUploads],
                  generationIds: [...selGens],
                  handles: [...selHandles],
                })
              }
              className="h-9 rounded-lg bg-[#3ECF8E] px-4 text-sm font-semibold text-[#1C1C1C] hover:bg-[#24B47E] cursor-pointer"
            >
              Adicionar selecionados ({total})
            </button>
          </div>
        </div>
      </div>
    </div>

    {previewUpload && (
      <div
        className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setPreviewUpload(null);
        }}
      >
        <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#4A4A4A] bg-[#242424] shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-[#3A3A3A] px-4 py-3">
            <span className="min-w-0 truncate text-sm font-semibold text-white">
              {previewUpload.label}
            </span>
            <button
              type="button"
              onClick={() => setPreviewUpload(null)}
              aria-label="Fechar visualização"
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#8F8F8F] hover:bg-[#333333] hover:text-white"
            >
              <X size={16} />
            </button>
          </div>
          <div className="relative h-[min(70vh,640px)] w-full bg-[#1C1C1C]">
            {previewUpload.kind === "image" ? (
              <Image
                src={previewUpload.dataUrl || previewUpload.url || ""}
                alt={previewUpload.label}
                fill
                sizes="90vw"
                className="object-contain"
              />
            ) : previewUpload.kind === "video" ? (
              previewUpload.videoUrl || previewUpload.url ? (
                <video
                  src={previewUpload.videoUrl || previewUpload.url}
                  controls
                  autoPlay
                  playsInline
                  className="h-full w-full object-contain"
                />
              ) : null
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6">
                <Music size={48} className="text-[#8F8F8F]" />
                <audio
                  src={previewUpload.dataUrl || previewUpload.url}
                  controls
                  className="w-full max-w-md"
                />
              </div>
            )}
          </div>
        </div>
      </div>
    )}
    </>,
    document.body,
  );
}
