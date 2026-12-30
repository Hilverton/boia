"use client";

import { useLocale, useMessages } from "@/i18n/client";
import { splitMentions } from "@/lib/mentions";
import { referenceLabelText } from "@/lib/reference-labels";
import { imageDetailMessages } from "@/i18n/messages/studio-image-detail";
import { downloadName } from "@/lib/download";
import { formatCreatedAt } from "@/lib/gallery-filters";
import { formatUsd } from "@/lib/runware/pricing";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";
import { GenerationItem, GenerationReference } from "@/types";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Maximize2,
  Paperclip,
  RefreshCw,
  Star,
  User,
  Volume2,
  X,
} from "lucide-react";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

interface ImageDetailModalProps {
  item: GenerationItem | null;
  /** The list the item was opened from; drives the previous/next arrows. */
  items?: GenerationItem[];
  onSelectItem?: (item: GenerationItem) => void;
  onClose: () => void;
  /** "Recriar": receives the whole item so the parent can re-send its generation. */
  onRemix: (item: GenerationItem) => void;
  onToggleFavorite: (id: string) => void;
  /** Called after the file was saved to the device. */
  onDownloaded?: (item: GenerationItem) => void;
}

const REFERENCE_ICONS = {
  image: ImageIcon,
  video: Film,
  audio: Volume2,
} as const;

function ReferenceRow({ reference }: { reference: GenerationReference }) {
  const t = useMessages(imageDetailMessages);
  const locale = useLocale();
  const Icon = REFERENCE_ICONS[reference.kind];
  const isElement = reference.origin === "element";

  return (
    <li className="flex items-center gap-2.5">
      {/* Only an image is a picture. A video or audio URL is a file next/image cannot decode,
          so those rows always show their kind icon. */}
      {reference.kind === "image" && reference.url ? (
        <Tooltip
          side="right"
          className="border-none bg-transparent p-0 shadow-2xl"
          content={
            <Image
              src={reference.url}
              alt=""
              width={320}
              height={320}
              className="max-h-72 w-auto rounded-lg border border-[#3A3A3A] bg-[#1C1C1C] object-contain"
            />
          }
        >
          <Image
            src={reference.url}
            alt=""
            aria-hidden
            width={36}
            height={36}
            className="shrink-0 rounded-lg border border-[#4A4A4A] bg-[#1C1C1C] object-cover cursor-zoom-in"
          />
        </Tooltip>
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#4A4A4A] bg-[#1C1C1C] text-[#666666]">
          <Icon size={14} />
        </span>
      )}

      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium text-white">
          {referenceLabelText(reference.label, locale)}
        </span>
        <span className="flex items-center gap-1.5 text-[10px] text-[#8F8F8F]">
          <Icon size={10} />
          {t.referenceKind[reference.kind]}
          <span className="text-[#666666]">·</span>
          {isElement ? <User size={10} /> : <Paperclip size={10} />}
          {isElement ? t.element : t.attachment}
        </span>
      </span>
    </li>
  );
}

export function ImageDetailModal({ item, ...rest }: ImageDetailModalProps) {
  if (!item) return null;
  // The key resets the local state (expanded prompt, copied) whenever another item opens.
  return <DetailView key={item.id} item={item} {...rest} />;
}

function DetailView({
  item,
  items = [],
  onSelectItem,
  onClose,
  onRemix,
  onToggleFavorite,
  onDownloaded,
}: Omit<ImageDetailModalProps, "item"> & { item: GenerationItem }) {
  const t = useMessages(imageDetailMessages);
  const locale = useLocale();
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const mediaRef = useRef<HTMLDivElement>(null);

  const index = items.findIndex((g) => g.id === item.id);
  const previous = index > 0 ? items[index - 1] : null;
  const next = index >= 0 && index < items.length - 1 ? items[index + 1] : null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.fullscreenElement) onClose();
      else if (event.key === "ArrowLeft" && previous) onSelectItem?.(previous);
      else if (event.key === "ArrowRight" && next) onSelectItem?.(next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, onSelectItem, previous, next]);

  const mediaUrl = item.type === "video" ? item.videoUrl : item.imageUrl;
  const isLongPrompt = item.prompt.length > 220;
  // The references list already shows each handle's thumbnail: the prompt only needs the chip color.
  // An element reference's label carries the `@` prefix (see reference-request.ts); an attachment's
  // label is its file name, never a prompt handle.
  const referenceHandles = new Set(
    (item.references ?? []).flatMap((reference) =>
      reference.label.startsWith("@") ? [reference.label.slice(1)] : [],
    ),
  );
  const isKnownHandle = (handle: string) => referenceHandles.has(handle);
  // "Recriar" re-sends a finished image or video; a row still generating or failed cannot be re-sent.
  const canRecreate =
    (item.type === "image" || item.type === "video") &&
    item.status === "ready";

  const handleCopyPrompt = () => {
    void navigator.clipboard.writeText(item.prompt);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleFullscreen = () => {
    const element = mediaRef.current;
    if (!element) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void element.requestFullscreen?.();
  };

  const handleDownload = async () => {
    if (!mediaUrl || downloading) return;
    setDownloading(true);
    setDownloadError(null);
    try {
      // The server answers with Content-Disposition: attachment, so the browser
      // downloads the file instead of opening it in a new tab.
      const response = await fetch(`/api/generations/${item.id}/download`);
      if (!response.ok) {
        throw new Error("download failed");
      }
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = downloadName(item.id, item.type);
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
      onDownloaded?.(item);
    } catch {
      setDownloadError(t.downloadFailed);
    } finally {
      setDownloading(false);
    }
  };

  const details: Array<[string, string]> = [
    [t.model, item.model],
    ...(item.quality
      ? ([[t.quality, item.quality]] as Array<[string, string]>)
      : []),
    [t.aspectRatio, item.aspectRatio],
    ...(item.dimensions
      ? ([[t.size, item.dimensions.replace("x", "×")]] as Array<
          [string, string]
        >)
      : []),
    [t.cost, `${formatUsd(item.cost)} USD`],
    [t.seed, String(item.seed)],
    [t.created, formatCreatedAt(item.createdAt, locale)],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col lg:flex-row bg-[#1C1C1C] animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label={t.dialogLabel}
    >
      {/* Media area: fills the page, blurred copy of the image as backdrop */}
      <div
        ref={mediaRef}
        className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-[#1C1C1C] p-3 sm:p-6 lg:p-10"
      >
        <div className="absolute inset-0 bg-[#1C1C1C]/50" />

        <div className="relative flex h-full w-full items-center justify-center">
          {item.type === "video" && item.videoUrl ? (
            <video
              src={item.videoUrl}
              controls
              autoPlay
              loop
              playsInline
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl shadow-black/60"
            />
          ) : item.type === "video" || !item.imageUrl ? (
            <p className="text-sm text-[#8F8F8F]">
              {item.status === "failed"
                ? (item.error ?? t.generationFailed)
                : item.type === "video"
                  ? t.videoGenerating
                  : t.imageGenerating}
            </p>
          ) : (
            <Image
              src={item.imageUrl}
              alt={item.prompt}
              fill
              sizes="100vw"
              quality={100}
              className="rounded-lg object-contain"
            />
          )}
        </div>

        {previous && (
          <button
            type="button"
            onClick={() => onSelectItem?.(previous)}
            className="absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
            aria-label={t.previous}
          >
            <ChevronLeft size={20} />
          </button>
        )}
        {next && (
          <button
            type="button"
            onClick={() => onSelectItem?.(next)}
            className="absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
            aria-label={t.next}
          >
            <ChevronRight size={20} />
          </button>
        )}

        <button
          type="button"
          onClick={handleFullscreen}
          className="absolute bottom-4 right-4 flex h-9 w-9 items-center justify-center rounded-lg bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
          aria-label={t.fullscreen}
          title={t.fullscreen}
        >
          <Maximize2 size={16} />
        </button>
      </div>

      {/* Info panel */}
      <aside className="flex w-full lg:w-[360px] shrink-0 max-h-[48vh] lg:max-h-none flex-col gap-3 overflow-y-auto border-t lg:border-t-0 lg:border-l border-[#3A3A3A] bg-[#242424] p-4">
        <div className="flex items-center justify-between">
          <h2 className="truncate text-sm font-bold text-white">
            {item.model}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#8F8F8F] hover:bg-[#333333] hover:text-white transition-colors cursor-pointer"
            aria-label={t.close}
          >
            <X size={18} />
          </button>
        </div>

        {/* Prompt */}
        <section className="rounded-xl border border-[#3A3A3A] bg-[#2E2E2E] p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#8F8F8F]">
              {t.promptLabel}
            </span>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="flex items-center gap-1 text-xs text-[#8F8F8F] hover:text-white transition-colors cursor-pointer"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              <span>{copied ? t.copied : t.copy}</span>
            </button>
          </div>
          <p
            className={cn(
              "whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-[#EDEDED]",
              !expanded && "line-clamp-6",
            )}
          >
            {splitMentions(item.prompt, isKnownHandle).map((segment, index) =>
              segment.mention ? (
                <span
                  key={index}
                  className="rounded-sm bg-[#3ECF8E]/15 text-[#3ECF8E] shadow-[0_0_0_2px_rgba(62,207,142,0.15)]"
                >
                  {segment.text}
                </span>
              ) : (
                segment.text
              ),
            )}
          </p>
          {(isLongPrompt || item.prompt.split("\n").length > 6) && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="mt-2 flex items-center gap-1 text-xs font-semibold text-[#3ECF8E] hover:text-[#6EE7B7] transition-colors cursor-pointer"
            >
              {expanded ? t.showLess : t.showAll}
              <ChevronDown size={12} className={cn(expanded && "rotate-180")} />
            </button>
          )}
        </section>

        {/* References: the media the prompt was built from */}
        {item.references && item.references.length > 0 && (
          <section className="rounded-xl border border-[#3A3A3A] bg-[#2E2E2E] p-3.5">
            <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-[#8F8F8F]">
              {t.references(item.references.length)}
            </span>
            <ul className="space-y-2">
              {item.references.map((reference, index) => (
                <ReferenceRow
                  key={`${reference.label}-${index}`}
                  reference={reference}
                />
              ))}
            </ul>
          </section>
        )}

        {/* Details */}
        <section className="rounded-xl border border-[#3A3A3A] bg-[#2E2E2E] p-3.5">
          <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-[#8F8F8F]">
            {t.details}
          </span>
          <dl className="space-y-1.5 text-xs">
            {details.map(([label, value]) => (
              <div
                key={label}
                className="flex items-baseline justify-between gap-4"
              >
                <dt className="text-[#8F8F8F]">{label}</dt>
                <dd className="text-right font-medium text-white break-all">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Actions */}
        <div className="mt-auto grid grid-cols-[1fr_auto_auto] gap-2 pt-2">
          {canRecreate && (
            <button
              type="button"
              onClick={() => {
                onRemix(item);
                onClose();
              }}
              className="col-span-3 flex h-10 items-center justify-center gap-2 rounded-xl border border-[#4A4A4A] bg-[#333333] text-xs font-bold text-white hover:bg-[#3D3D3D] transition-colors cursor-pointer"
            >
              <RefreshCw size={14} />
              {t.recreate}
            </button>
          )}

          {downloadError && (
            <span
              role="alert"
              className="col-span-3 text-right text-[10px] text-red-300"
            >
              {downloadError}
            </span>
          )}

          {mediaUrl ? (
            <button
              type="button"
              onClick={() => void handleDownload()}
              disabled={downloading}
              className="flex h-10 items-center justify-center gap-2 rounded-xl border border-[#4A4A4A] bg-[#333333] text-xs font-bold text-white hover:bg-[#3D3D3D] transition-colors disabled:opacity-60 disabled:cursor-wait"
            >
              <Download size={14} />
              {downloading ? t.downloading : t.download}
            </button>
          ) : (
            <span className="flex h-10 items-center justify-center gap-2 rounded-xl border border-[#3A3A3A] text-xs font-bold text-[#666666]">
              <Download size={14} />
              {t.download}
            </span>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(item.id)}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-xl border transition-colors cursor-pointer",
              item.isFavorite
                ? "border-[#F5BA4F]/40 bg-[#F5BA4F]/20 text-[#F5BA4F]"
                : "border-[#4A4A4A] bg-[#333333] text-[#8F8F8F] hover:text-white",
            )}
            aria-label={item.isFavorite ? t.removeFavorite : t.favorite}
            title={t.favorite}
          >
            <Star size={15} fill={item.isFavorite ? "currentColor" : "none"} />
          </button>
        </div>
      </aside>
    </div>
  );
}
