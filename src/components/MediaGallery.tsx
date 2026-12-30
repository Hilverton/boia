"use client";

import { GalleryFilterMenu } from "@/components/GalleryFilterMenu";
import { useLocale, useMessages } from "@/i18n/client";
import { mediaGalleryMessages } from "@/i18n/messages/studio-gallery";
import {
  DEFAULT_GALLERY_FILTERS,
  activeFilterCount,
  applyGalleryFilters,
  distinctModels,
  type GalleryFilterState,
} from "@/lib/gallery-filters";
import { downloadName } from "@/lib/download";
import { formatUsd } from "@/lib/runware/pricing";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/tooltip";
import { GenerationItem } from "@/types";
import {
  AlertCircle,
  Check,
  Copy,
  Download,
  ImagePlus,
  Loader2,
  Play,
  Sparkles,
  Star,
  UserPlus,
  Zap,
} from "lucide-react";
import Image from "next/image";
import React, { useEffect, useRef, useState } from "react";

/** Every row of the gallery has this height; each card's width follows its own aspect ratio. */
const ROW_HEIGHT_PX = 280;

/** The first cards are above the fold: their images load eagerly and with high priority (LCP). */
const EAGER_CARD_COUNT = 6;

/**
 * Silent card preview. The <video> element (and its metadata download) only exists once the card
 * is near the viewport, so a long gallery does not fetch every mp4 on load. The file itself is
 * untouched: same source, same quality.
 */
function CardVideo({ src }: { src: string }) {
  const holderRef = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const holder = holderRef.current;
    if (!holder || visible) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(holder);
    return () => observer.disconnect();
  }, [visible]);

  return (
    <div ref={holderRef} className="h-full w-full">
      {visible && (
        <video
          src={src}
          muted
          loop
          playsInline
          preload="metadata"
          className="h-full w-full object-cover"
        />
      )}
    </div>
  );
}

/** Width / height of a card: real dimensions first, then the chosen aspect ratio. */
function cardRatio(item: GenerationItem): number {
  const size = /^(\d+)x(\d+)$/.exec(item.dimensions ?? "");
  if (size) {
    const ratio = Number(size[1]) / Number(size[2]);
    if (Number.isFinite(ratio) && ratio > 0) return ratio;
  }
  const known: Record<string, number> = {
    "16:9": 16 / 9,
    "9:16": 9 / 16,
    "4:5": 4 / 5,
  };
  if (item.aspectRatio && known[item.aspectRatio])
    return known[item.aspectRatio];
  const parts = /^(\d+):(\d+)$/.exec(item.aspectRatio ?? "");
  if (parts) return Number(parts[1]) / Number(parts[2]);
  return item.type === "video" ? 16 / 9 : 1;
}

interface MediaGalleryProps {
  items: GenerationItem[];
  onSelectItem: (item: GenerationItem) => void;
  onToggleFavorite: (id: string) => void;
  /** Sends the generated media to the composer as a reference. */
  onUseAsReference?: (item: GenerationItem) => void;
  onCancelGeneration?: (id: string) => void;
  /** Opens the element creation prefilled from a ready image generation. */
  onMakeElement?: (item: GenerationItem) => void;
  /** Called once the download actually starts (marks the generation as downloaded). */
  onDownloaded?: (item: GenerationItem) => void;
  /** Empty-state text when no filter is active (the page can say why it is empty). */
  emptyMessage?: string;
}

export function MediaGallery({
  items: allItems,
  onSelectItem,
  onToggleFavorite,
  onUseAsReference,
  onCancelGeneration,
  onMakeElement,
  onDownloaded,
  emptyMessage,
}: MediaGalleryProps) {
  const t = useMessages(mediaGalleryMessages);
  const locale = useLocale();
  // Counters and totals cover finished generations only. A generation in progress shows its
  // placeholder until it turns ready (the card then shows the result) or fails (its card stays).
  const items = allItems.filter((item) => item.status === "ready");
  const [filters, setFilters] = useState<GalleryFilterState>(
    DEFAULT_GALLERY_FILTERS,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const now = new Date();
  const models = distinctModels(allItems, locale);
  // A model that left the list (another project, a deleted item) must not keep hiding everything.
  const activeFiltersState: GalleryFilterState = {
    ...filters,
    models: filters.models.filter((key) =>
      models.some((model) => model.key === key),
    ),
  };
  const filteredItems = applyGalleryFilters(allItems, activeFiltersState, now);
  const filtersActive = activeFilterCount(activeFiltersState) > 0;

  const handleCopy = (e: React.MouseEvent, item: GenerationItem) => {
    e.stopPropagation();
    navigator.clipboard.writeText(item.prompt);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleDownload = async (e: React.MouseEvent, item: GenerationItem) => {
    e.stopPropagation();
    if (downloadingId) return;
    setDownloadingId(item.id);
    try {
      // The server answers with Content-Disposition: attachment, so the browser
      // downloads the file instead of opening it in a new tab.
      const response = await fetch(`/api/generations/${item.id}/download`);
      if (!response.ok) throw new Error("download failed");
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
      // Silent: the row has no room for an inline error, same tradeoff as the copy button.
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="w-full pb-52 sm:pb-40">
      {/* Top bar: total cost and the Filtrar menu */}
      <div className="flex items-center justify-end mb-6 flex-wrap gap-3">
        <div className="text-xs text-[#8F8F8F] font-mono">
          {t.totalGenerated}{" "}
          <strong className="text-white">
            {formatUsd(items.reduce((acc, i) => acc + i.cost, 0))}
          </strong>
        </div>

        <GalleryFilterMenu
          value={activeFiltersState}
          onChange={setFilters}
          models={models}
          now={now}
        />
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 && (
        <div className="py-20 text-center rounded-2xl border border-dashed border-[#3A3A3A] bg-[#242424]/40 p-8 my-6">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#333333] text-[#8F8F8F] mb-3">
            <Sparkles size={22} className="text-[#3ECF8E]" />
          </div>
          <h3 className="text-sm font-bold text-[#FFFFFF]">
            {filtersActive ? t.emptyFiltered : t.emptyNone}
          </h3>
          <p className="text-xs text-[#8F8F8F] mt-1 max-w-sm mx-auto">
            {filtersActive ? t.emptyFilteredHint : (emptyMessage ?? t.emptyDefault)}
          </p>
        </div>
      )}

      {/* Justified rows: same height everywhere, width follows the aspect ratio. The trailing
          spacer keeps the last row from stretching. */}
      <div className="flex flex-wrap gap-3 after:grow-100 after:content-['']">
        {filteredItems.map((item, index) => {
          const ratio = cardRatio(item);
          const isFailed = item.status === "failed";
          return (
            <div
              key={item.id}
              style={{
                height: ROW_HEIGHT_PX,
                flexGrow: ratio,
                flexBasis: ratio * ROW_HEIGHT_PX,
                maxWidth: "100%",
                // Cards off screen skip layout and paint. Height is fixed, so the reserved size is exact.
                contentVisibility: "auto",
                containIntrinsicSize: `auto ${ROW_HEIGHT_PX}px`,
              }}
              onMouseEnter={(e) => {
                // Silent preview only; the detail modal plays the video normally.
                const video = e.currentTarget.querySelector("video");
                if (video) void video.play().catch(() => {});
              }}
              onMouseLeave={(e) => {
                const video = e.currentTarget.querySelector("video");
                if (video) {
                  video.pause();
                  video.currentTime = 0;
                }
              }}
              onClick={() => {
                if (!item.pending && item.status === "ready")
                  onSelectItem(item);
              }}
              className={cn(
                "group relative min-w-0 overflow-hidden rounded-2xl border border-[#3A3A3A] bg-[#2E2E2E] shadow-lg transition-all duration-300",
                isFailed
                  ? "cursor-default"
                  : "cursor-pointer hover:-translate-y-1 hover:border-[#4A4A4A] hover:shadow-2xl hover:shadow-black/70",
              )}
            >
              {/* Image Container */}
              <div className="relative h-full w-full overflow-hidden bg-[#1C1C1C]">
                {item.status !== "ready" ||
                (item.type === "image" && !item.imageUrl) ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#242424] px-4 text-center">
                    {item.status === "generating" ? (
                      <>
                        <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#4A4A4A] border-t-[#3ECF8E]" />
                        <span className="text-xs font-semibold text-white">
                          {item.type === "video" ? t.generatingVideo : t.generatingImage}
                          {typeof item.progress === "number"
                            ? ` ${Math.round(item.progress)}%`
                            : ""}
                        </span>
                        {onCancelGeneration && !item.pending && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onCancelGeneration(item.id);
                            }}
                            title={t.cancelPaidHint}
                            className="rounded-lg border border-[#4A4A4A] px-2.5 py-1 text-[11px] font-semibold text-[#8F8F8F] hover:bg-[#333333] hover:text-white transition-colors cursor-pointer"
                          >
                            {t.cancel}
                          </button>
                        )}
                      </>
                    ) : (
                      // Failed: the same muted red as the denied list, with the error and no actions.
                      <div className="flex flex-col items-center gap-1.5 border border-dashed border-[#4A4A4A] bg-[#1C1C1C] rounded-xl px-3 py-3 max-w-full">
                        <AlertCircle
                          size={18}
                          aria-hidden
                          className="shrink-0 text-rose-400"
                        />
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-rose-300">
                          {t.failed}
                        </span>
                        <span className="line-clamp-4 wrap-break-word text-[11px] text-rose-300">
                          {item.error ?? t.generationFailed}
                        </span>
                      </div>
                    )}
                  </div>
                ) : item.type === "video" && item.videoUrl ? (
                  <CardVideo src={item.videoUrl} />
                ) : (
                  <Image
                    src={item.imageUrl}
                    alt={item.prompt}
                    fill
                    sizes="(max-width: 640px) 100vw, 33vw"
                    loading={index < EAGER_CARD_COUNT ? "eager" : "lazy"}
                    fetchPriority={index < EAGER_CARD_COUNT ? "high" : "auto"}
                    className="object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                )}

                {/* Play icon: centered on video previews, hidden while the preview plays */}
                {item.type === "video" &&
                  item.status === "ready" &&
                  item.videoUrl && (
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-200 group-hover:opacity-0">
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm border border-white/20">
                        <Play
                          size={20}
                          fill="currentColor"
                          className="ml-0.5"
                        />
                      </span>
                    </div>
                  )}

                {/* Top badges */}
                <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
                  <span className="flex min-w-0 items-center gap-1 rounded-lg bg-[#1C1C1C]/80 backdrop-blur-md px-2 py-0.5 text-[11px] font-semibold text-white border border-white/10">
                    <Zap size={11} className="shrink-0 text-[#3ECF8E]" />
                    <span className="truncate">{item.model}</span>
                  </span>

                  {!item.pending && !isFailed && (
                    <span className="shrink-0 rounded-lg bg-[#1C1C1C]/80 backdrop-blur-md px-2 py-0.5 text-[11px] font-mono font-bold text-[#3ECF8E] border border-white/10">
                      {formatUsd(item.cost)}
                    </span>
                  )}
                </div>

                {/* Hover Overlay: actions need a ready generation */}
                {!item.pending && item.status === "ready" && (
                  <div className="absolute inset-0 bg-linear-to-t from-black/90 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-4">
                    <p className="text-xs text-[#EDEDED] line-clamp-2 mb-3 leading-relaxed drop-shadow-md">
                      {item.prompt}
                    </p>

                    <div className="flex items-center justify-between pt-2 border-t border-white/15">
                      <div className="flex items-center gap-1.5">
                        <Tooltip content={t.copyPrompt}>
                          <button
                            aria-label={t.copyPrompt}
                            onClick={(e) => handleCopy(e, item)}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-[#3ECF8E] text-white hover:text-[#1C1C1C] transition-colors cursor-pointer"
                          >
                            {copiedId === item.id ? (
                              <Check size={14} />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>
                        </Tooltip>

                        <Tooltip content={t.favorite}>
                          <button
                            aria-label={t.favorite}
                            aria-pressed={item.isFavorite}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFavorite(item.id);
                            }}
                            className={cn(
                              "p-1.5 rounded-lg transition-colors cursor-pointer",
                              item.isFavorite
                                ? "bg-[#F5BA4F]/30 text-[#F5BA4F]"
                                : "bg-white/10 hover:bg-[#3ECF8E] text-white hover:text-[#1C1C1C]",
                            )}
                          >
                            <Star
                              size={14}
                              fill={item.isFavorite ? "currentColor" : "none"}
                            />
                          </button>
                        </Tooltip>

                        <Tooltip content={downloadingId === item.id ? t.downloading : t.download}>
                          <button
                            aria-label={downloadingId === item.id ? t.downloading : t.download}
                            onClick={(e) => void handleDownload(e, item)}
                            disabled={downloadingId === item.id}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-[#3ECF8E] text-white hover:text-[#1C1C1C] transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {downloadingId === item.id ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : (
                              <Download size={14} />
                            )}
                          </button>
                        </Tooltip>

                        {onUseAsReference &&
                          item.status === "ready" &&
                          (item.imageUrl || item.videoUrl) && (
                            <Tooltip
                              content={
                                item.type === "video"
                                  ? t.useVideoAsReference
                                  : t.useAsReference
                              }
                            >
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onUseAsReference(item);
                                }}
                                className="p-1.5 rounded-lg bg-white/10 hover:bg-[#3ECF8E] text-white hover:text-[#1C1C1C] transition-colors cursor-pointer"
                                aria-label={t.useAsReference}
                              >
                                <ImagePlus size={14} />
                              </button>
                            </Tooltip>
                          )}

                        {onMakeElement &&
                          item.type === "image" &&
                          item.status === "ready" &&
                          item.imageUrl && (
                            <Tooltip content={t.makeElement}>
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onMakeElement(item);
                                }}
                                className="p-1.5 rounded-lg bg-white/10 hover:bg-[#3ECF8E] text-white hover:text-[#1C1C1C] transition-colors cursor-pointer"
                                aria-label={t.makeElement}
                              >
                                <UserPlus size={14} />
                              </button>
                            </Tooltip>
                          )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
