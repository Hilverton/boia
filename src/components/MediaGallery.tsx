"use client";

import React, { useState } from "react";
import { Star, Download, Copy, Check, Sparkles, Filter, Ratio, Zap, UserPlus, Play, ImagePlus } from "lucide-react";
import { GenerationItem } from "@/types";
import { cn } from "@/lib/utils";

/** Every row of the gallery has this height; each card's width follows its own aspect ratio. */
const ROW_HEIGHT_PX = 280;

/** Width / height of a card: real dimensions first, then the chosen aspect ratio. */
function cardRatio(item: GenerationItem): number {
  const size = /^(\d+)x(\d+)$/.exec(item.dimensions ?? "");
  if (size) {
    const ratio = Number(size[1]) / Number(size[2]);
    if (Number.isFinite(ratio) && ratio > 0) return ratio;
  }
  const known: Record<string, number> = { "16:9": 16 / 9, "9:16": 9 / 16, "4:5": 4 / 5 };
  if (item.aspectRatio && known[item.aspectRatio]) return known[item.aspectRatio];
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
}

export function MediaGallery({
  items: allItems,
  onSelectItem,
  onToggleFavorite,
  onUseAsReference,
  onCancelGeneration,
  onMakeElement,
}: MediaGalleryProps) {
  // Counters and totals cover finished generations only. A generation in progress shows its
  // placeholder until it turns ready (the card then shows the result) or fails (it leaves the list).
  const items = allItems.filter((item) => item.status === "ready");
  const [filter, setFilter] = useState<"all" | "favorites">("all");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const filteredItems = allItems.filter((item) => {
    if (item.status === "failed") return false;
    if (filter === "favorites") return item.status === "ready" && item.isFavorite;
    return true;
  });

  const handleCopy = (e: React.MouseEvent, item: GenerationItem) => {
    e.stopPropagation();
    navigator.clipboard.writeText(item.prompt);
    setCopiedId(item.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="w-full pb-36">
      {/* Top Filter Chips */}
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <div className="flex items-center gap-1.5 p-1 rounded-xl bg-[#0F172C] border border-[#1B2540]">
          <button
            onClick={() => setFilter("all")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-semibold transition-all",
              filter === "all"
                ? "bg-[#1E2A48] text-white shadow-sm"
                : "text-[#97A1BC] hover:text-white"
            )}
          >
            Todas ({items.length})
          </button>
          <button
            onClick={() => setFilter("favorites")}
            className={cn(
              "px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all",
              filter === "favorites"
                ? "bg-[#1E2A48] text-[#FFB01F] shadow-sm"
                : "text-[#97A1BC] hover:text-white"
            )}
          >
            <Star size={12} fill={filter === "favorites" ? "currentColor" : "none"} />
            Favoritas ({items.filter((i) => i.isFavorite).length})
          </button>
        </div>

        <div className="text-xs text-[#97A1BC] font-mono">
          Total gerado: <strong className="text-white">${items.reduce((acc, i) => acc + i.cost, 0).toFixed(4)}</strong>
        </div>
      </div>

      {/* Empty State */}
      {filteredItems.length === 0 && (
        <div className="py-20 text-center rounded-2xl border border-dashed border-[#1B2540] bg-[#0A1022]/40 p-8 my-6">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#16203A] text-[#97A1BC] mb-3">
            <Sparkles size={22} className="text-[#FF5500]" />
          </div>
          <h3 className="text-sm font-bold text-[#F2EDE4]">Nenhuma geração encontrada</h3>
          <p className="text-xs text-[#97A1BC] mt-1 max-w-sm mx-auto">
            {filter === "favorites"
              ? "Você ainda não favoritou nenhuma geração. Clique na estrela de qualquer imagem para salvá-la aqui."
              : "Nenhuma geração encontrada neste filtro ou projeto. Digite um prompt no Estúdio para gerar."}
          </p>
        </div>
      )}

      {/* Justified rows: same height everywhere, width follows the aspect ratio. The trailing
          spacer keeps the last row from stretching. */}
      <div className="flex flex-wrap gap-3 after:grow-[100] after:content-['']">
        {filteredItems.map((item) => {
          const ratio = cardRatio(item);
          return (
          <div
            key={item.id}
            style={{
              height: ROW_HEIGHT_PX,
              flexGrow: ratio,
              flexBasis: ratio * ROW_HEIGHT_PX,
              maxWidth: "100%",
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
              if (!item.pending && item.status === "ready") onSelectItem(item);
            }}
            className="group relative min-w-0 cursor-pointer overflow-hidden rounded-2xl border border-[#1B2540] bg-[#0F172C] shadow-lg transition-all duration-300 hover:-translate-y-1 hover:border-[#283456] hover:shadow-2xl hover:shadow-black/70"
          >
            {/* Image Container */}
            <div className="relative h-full w-full overflow-hidden bg-[#060A16]">
              {item.status !== "ready" || (item.type === "image" && !item.imageUrl) ? (
                <div
                  className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#0A1022] px-4 text-center"
                >
                  {item.status === "generating" ? (
                    <>
                      <div className="h-6 w-6 animate-spin rounded-full border-2 border-[#283456] border-t-[#FF5500]" />
                      <span className="text-xs font-semibold text-white">
                        Gerando {item.type === "video" ? "vídeo" : "imagem"}…{typeof item.progress === "number" ? ` ${Math.round(item.progress)}%` : ""}
                      </span>
                      {onCancelGeneration && !item.pending && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onCancelGeneration(item.id);
                          }}
                          title="A Runware pode cobrar mesmo assim pelo vídeo já iniciado."
                          className="rounded-lg border border-[#283456] px-2.5 py-1 text-[11px] font-semibold text-[#97A1BC] hover:bg-[#16203A] hover:text-white transition-colors cursor-pointer"
                        >
                          Cancelar
                        </button>
                      )}
                    </>
                  ) : (
                    <span className="text-xs text-red-300">{item.error ?? "A geração falhou."}</span>
                  )}
                </div>
              ) : item.type === "video" && item.videoUrl ? (
                <video
                  src={item.videoUrl}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  className="h-full w-full object-cover"
                />
              ) : (
              <img
                src={item.imageUrl}
                alt={item.prompt}
                className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
              />
              )}

              {/* Play icon: centered on video previews, hidden while the preview plays */}
              {item.type === "video" && item.status === "ready" && item.videoUrl && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center transition-opacity duration-200 group-hover:opacity-0">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm border border-white/20">
                    <Play size={20} fill="currentColor" className="ml-0.5" />
                  </span>
                </div>
              )}

              {/* Top badges */}
              <div className="absolute top-2.5 left-2.5 right-2.5 flex items-center justify-between pointer-events-none">
                <span className="flex items-center gap-1 rounded-lg bg-[#060A16]/80 backdrop-blur-md px-2 py-0.5 text-[11px] font-semibold text-white border border-white/10">
                  <Zap size={11} className="text-[#FF5500]" />
                  {item.model}
                </span>

                {!item.pending && (
                  <span className="rounded-lg bg-[#060A16]/80 backdrop-blur-md px-2 py-0.5 text-[11px] font-mono font-bold text-[#4FD49B] border border-white/10">
                    ${item.cost.toFixed(3)}
                  </span>
                )}
              </div>

              {/* Hover Overlay */}
              {!item.pending && (
              <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex flex-col justify-end p-4">
                <p className="text-xs text-[#EDF1FA] line-clamp-2 mb-3 leading-relaxed drop-shadow-md">
                  {item.prompt}
                </p>

                <div className="flex items-center justify-between pt-2 border-t border-white/15">
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={(e) => handleCopy(e, item)}
                      className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors"
                      title="Copiar prompt"
                    >
                      {copiedId === item.id ? <Check size={14} /> : <Copy size={14} />}
                    </button>

                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(item.id);
                      }}
                      className={cn(
                        "p-1.5 rounded-lg transition-colors",
                        item.isFavorite
                          ? "bg-[#FFB01F]/30 text-[#FFB01F]"
                          : "bg-white/10 hover:bg-white/20 text-white"
                      )}
                      title="Favoritar"
                    >
                      <Star size={14} fill={item.isFavorite ? "currentColor" : "none"} />
                    </button>

                    {onUseAsReference && item.status === "ready" && (item.imageUrl || item.videoUrl) && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onUseAsReference(item);
                        }}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-[#FF5500] text-white transition-colors"
                        title={
                          item.type === "video"
                            ? "Usar o vídeo como referência (ou um quadro dele)"
                            : "Usar como referência"
                        }
                        aria-label="Usar como referência"
                      >
                        <ImagePlus size={14} />
                      </button>
                    )}

                    {onMakeElement && item.type === "image" && item.status === "ready" && item.imageUrl && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onMakeElement(item);
                        }}
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-[#FF5500] text-white transition-colors"
                        title="Tornar elemento"
                        aria-label="Tornar elemento"
                      >
                        <UserPlus size={14} />
                      </button>
                    )}
                  </div>

                  <span className="text-[10px] text-[#97A1BC]">
                    {item.aspectRatio} · {item.createdAt}
                  </span>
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
