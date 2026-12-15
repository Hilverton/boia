"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  X,
  Copy,
  Check,
  Download,
  Star,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Maximize2,
} from "lucide-react";
import { GenerationItem } from "@/types";
import { cn } from "@/lib/utils";

interface ImageDetailModalProps {
  item: GenerationItem | null;
  /** The list the item was opened from; drives the previous/next arrows. */
  items?: GenerationItem[];
  onSelectItem?: (item: GenerationItem) => void;
  onClose: () => void;
  onRemix: (prompt: string) => void;
  onToggleFavorite: (id: string) => void;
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
}: Omit<ImageDetailModalProps, "item"> & { item: GenerationItem }) {
  const [copied, setCopied] = useState(false);
  const [expanded, setExpanded] = useState(false);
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

  const details: Array<[string, string]> = [
    ["Modelo", item.model],
    ...(item.quality ? ([["Qualidade", item.quality]] as Array<[string, string]>) : []),
    ["Proporção", item.aspectRatio],
    ...(item.dimensions ? ([["Tamanho", item.dimensions.replace("x", "×")]] as Array<[string, string]>) : []),
    ["Custo", `$${item.cost.toFixed(4)} USD`],
    ["Seed", String(item.seed)],
    ["Criado", item.createdAt],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col lg:flex-row bg-[#060A16] animate-in fade-in duration-200"
      role="dialog"
      aria-modal="true"
      aria-label="Detalhes da geração"
    >
      {/* Media area: fills the page, blurred copy of the image as backdrop */}
      <div
        ref={mediaRef}
        className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden bg-[#060A16] p-6 lg:p-10"
      >
        {item.type === "image" && item.imageUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.imageUrl}
            alt=""
            aria-hidden
            className="absolute inset-0 h-full w-full scale-125 object-cover opacity-40 blur-3xl"
          />
        )}
        <div className="absolute inset-0 bg-[#060A16]/50" />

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
            <p className="text-sm text-[#97A1BC]">
              {item.status === "failed"
                ? (item.error ?? "A geração falhou.")
                : item.type === "video"
                  ? "O vídeo ainda está sendo gerado."
                  : "A imagem ainda está sendo gerada."}
            </p>
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.imageUrl}
              alt={item.prompt}
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl shadow-black/60"
            />
          )}
        </div>

        {previous && (
          <button
            type="button"
            onClick={() => onSelectItem?.(previous)}
            className="absolute left-3 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
            aria-label="Anterior"
          >
            <ChevronLeft size={20} />
          </button>
        )}
        {next && (
          <button
            type="button"
            onClick={() => onSelectItem?.(next)}
            className="absolute right-3 top-1/2 -translate-y-1/2 flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
            aria-label="Próxima"
          >
            <ChevronRight size={20} />
          </button>
        )}

        <button
          type="button"
          onClick={handleFullscreen}
          className="absolute bottom-4 right-4 flex h-9 w-9 items-center justify-center rounded-lg bg-black/60 text-white hover:bg-black/80 transition-colors cursor-pointer"
          aria-label="Tela cheia"
          title="Tela cheia"
        >
          <Maximize2 size={16} />
        </button>
      </div>

      {/* Info panel */}
      <aside className="flex w-full lg:w-[360px] shrink-0 max-h-[48vh] lg:max-h-none flex-col gap-3 overflow-y-auto border-t lg:border-t-0 lg:border-l border-[#1B2540] bg-[#0A1022] p-4">
        <div className="flex items-center justify-between">
          <h2 className="truncate text-sm font-bold text-white">{item.model}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#97A1BC] hover:bg-[#16203A] hover:text-white transition-colors cursor-pointer"
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Prompt */}
        <section className="rounded-xl border border-[#1B2540] bg-[#0F172C] p-3.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#97A1BC]">
              Prompt
            </span>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="flex items-center gap-1 text-xs text-[#97A1BC] hover:text-white transition-colors cursor-pointer"
            >
              {copied ? <Check size={12} /> : <Copy size={12} />}
              <span>{copied ? "Copiado!" : "Copiar"}</span>
            </button>
          </div>
          <p
            className={cn(
              "whitespace-pre-wrap break-words text-sm font-medium leading-relaxed text-[#EDF1FA]",
              !expanded && "line-clamp-6",
            )}
          >
            {item.prompt}
          </p>
          {(isLongPrompt || item.prompt.split("\n").length > 6) && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              className="mt-2 flex items-center gap-1 text-xs font-semibold text-[#FF5500] hover:text-[#FF7A2C] transition-colors cursor-pointer"
            >
              {expanded ? "Ver menos" : "Ver tudo"}
              <ChevronDown size={12} className={cn(expanded && "rotate-180")} />
            </button>
          )}
        </section>

        {/* Details */}
        <section className="rounded-xl border border-[#1B2540] bg-[#0F172C] p-3.5">
          <span className="mb-2 block text-[11px] font-semibold uppercase tracking-wider text-[#97A1BC]">
            Detalhes
          </span>
          <dl className="space-y-1.5 text-xs">
            {details.map(([label, value]) => (
              <div key={label} className="flex items-baseline justify-between gap-4">
                <dt className="text-[#97A1BC]">{label}</dt>
                <dd className="text-right font-medium text-white break-all">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {/* Actions */}
        <div className="mt-auto grid grid-cols-[1fr_auto_auto] gap-2 pt-2">
          <button
            type="button"
            onClick={() => {
              onRemix(item.prompt);
              onClose();
            }}
            className="col-span-3 flex h-10 items-center justify-center gap-2 rounded-xl border border-[#283456] bg-[#16203A] text-xs font-bold text-white hover:bg-[#1E2A48] transition-colors cursor-pointer"
          >
            <RefreshCw size={14} />
            Recriar
          </button>

          {mediaUrl ? (
            <a
              href={mediaUrl}
              download={`boia-${item.id}.${item.type === "video" ? "mp4" : "jpg"}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-10 items-center justify-center gap-2 rounded-xl border border-[#283456] bg-[#16203A] text-xs font-bold text-white hover:bg-[#1E2A48] transition-colors"
            >
              <Download size={14} />
              Baixar
            </a>
          ) : (
            <span className="flex h-10 items-center justify-center gap-2 rounded-xl border border-[#1B2540] text-xs font-bold text-[#66708E]">
              <Download size={14} />
              Baixar
            </span>
          )}

          <button
            type="button"
            onClick={() => onToggleFavorite(item.id)}
            className={cn(
              "flex h-10 w-10 items-center justify-center rounded-xl border transition-colors cursor-pointer",
              item.isFavorite
                ? "border-[#FFB01F]/40 bg-[#FFB01F]/20 text-[#FFB01F]"
                : "border-[#283456] bg-[#16203A] text-[#97A1BC] hover:text-white",
            )}
            aria-label={item.isFavorite ? "Remover dos favoritos" : "Favoritar"}
            title="Favoritar"
          >
            <Star size={15} fill={item.isFavorite ? "currentColor" : "none"} />
          </button>
        </div>
      </aside>
    </div>
  );
}
