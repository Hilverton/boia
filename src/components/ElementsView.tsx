"use client";

import { CreateElementModal } from "@/components/CreateElementModal";
import { ElementFilterMenu } from "@/components/ElementFilterMenu";
import { useLocale, useMessages } from "@/i18n/client";
import { elementsViewMessages } from "@/i18n/messages/app-elements-view";
import {
  applyElementFilters,
  DEFAULT_ELEMENT_FILTERS,
  elementKindOptions,
  elementStatusColor,
  elementStatusLabel,
  type ElementFilterState,
} from "@/lib/element-filters";
import { ElementTag } from "@/types";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Search,
  Sparkles,
  Tag
} from "lucide-react";
import Image from "next/image";
import { useState } from "react";

interface ElementsViewProps {
  elements: ElementTag[];
  onUseElement: (triggerTag: string) => void;
  /** Resolve with an error message, or null on success. */
  onCreateElement: (elem: ElementTag) => Promise<string | null>;
  onUpdateElement?: (elem: ElementTag) => Promise<string | null>;
  onDeleteElement?: (id: string) => void;
}

type ElementsViewMessages = (typeof elementsViewMessages)["pt-BR"];

// Singular card labels; the chip labels come from elementKindOptions.
function getKindLabel(t: ElementsViewMessages, kind: string) {
  switch (kind) {
    case "personagem":
      return t.kindCharacter;
    case "local":
      return t.kindLocation;
    case "adereco":
      return t.kindObject;
    default:
      return t.kindFallback;
  }
}

function ElementCard({
  item,
  onOpen,
  onUseElement,
}: {
  item: ElementTag;
  onOpen: () => void;
  onUseElement: (triggerTag: string) => void;
}) {
  const t = useMessages(elementsViewMessages);
  const locale = useLocale();
  const [index, setIndex] = useState(0);
  const cardImages = item.images?.length
    ? item.images.map((img) => img.original)
    : item.avatarUrl
      ? [item.avatarUrl]
      : [];
  const safeIndex = Math.min(index, Math.max(cardImages.length - 1, 0));

  return (
    <div
      onClick={onOpen}
      className="group relative cursor-pointer overflow-hidden rounded-2xl border border-[#3A3A3A] bg-[#242424] shadow-md transition-all duration-300 hover:-translate-y-1 hover:border-[#4A4A4A] hover:shadow-2xl hover:shadow-black/70 flex flex-col justify-between"
    >
      {/* Card Thumbnail Area */}
      <div className="relative aspect-square w-full overflow-hidden bg-[#1C1C1C]">
        {cardImages.length > 0 ? (
          <Image
            src={cardImages[safeIndex]}
            alt={item.name}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1280px) 33vw, 20vw"
            className="object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-[#141414] text-2xl font-bold text-[#3ECF8E]">
            {item.name.charAt(0)}
          </div>
        )}

        {/* Quick Tag Button overlay on hover */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onUseElement(item.triggerTag);
          }}
          className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 p-1.5 rounded-lg bg-black/70 backdrop-blur-md text-[#3ECF8E] hover:text-[#1C1C1C] hover:bg-[#3ECF8E] transition-all cursor-pointer"
          title={t.insertTag}
        >
          <Tag size={12} />
        </button>

        {cardImages.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIndex(
                  (safeIndex - 1 + cardImages.length) % cardImages.length,
                );
              }}
              className="absolute left-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-1.5 rounded-full bg-black/70 backdrop-blur-md text-white hover:bg-[#3ECF8E] transition-all cursor-pointer"
              aria-label={t.previousImage}
            >
              <ChevronLeft size={14} />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setIndex((safeIndex + 1) % cardImages.length);
              }}
              className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-1.5 rounded-full bg-black/70 backdrop-blur-md text-white hover:bg-[#3ECF8E] transition-all cursor-pointer"
              aria-label={t.nextImage}
            >
              <ChevronRight size={14} />
            </button>
            <span className="absolute bottom-2 right-2 rounded-md bg-black/70 backdrop-blur-md px-1.5 py-0.5 text-[10px] font-semibold text-white">
              {safeIndex + 1}/{cardImages.length}
            </span>
          </>
        )}
      </div>

      {/* Card Footer Info (Exactly matching Boia screenshot) */}
      <div className="p-3">
        <span className="text-[11px] text-[#8F8F8F] font-medium block truncate">
          {getKindLabel(t, item.kind)} • {item.triggerTag}
        </span>
        <h4 className="text-sm font-bold text-[#FFFFFF] truncate mt-0.5 group-hover:text-[#3ECF8E] transition-colors">
          {item.name}
        </h4>
        <div className="mt-1.5 flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: elementStatusColor(item.status) }}
          />
          <span className="text-[10px] text-[#8F8F8F] truncate">
            {elementStatusLabel(item.status, locale)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function ElementsView({
  elements,
  onUseElement,
  onCreateElement,
  onUpdateElement,
  onDeleteElement,
}: ElementsViewProps) {
  const t = useMessages(elementsViewMessages);
  const locale = useLocale();
  const [filters, setFilters] = useState<ElementFilterState>({
    ...DEFAULT_ELEMENT_FILTERS,
  });
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingElement, setEditingElement] = useState<ElementTag | null>(null);

  const filtered = applyElementFilters(elements, filters, searchQuery);

  const handleOpenCreate = () => {
    setEditingElement(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (el: ElementTag) => {
    setEditingElement(el);
    setIsModalOpen(true);
  };

  // The modal stays open until the server answers; an error is shown inside it.
  const handleSave = async (saved: ElementTag): Promise<string | null> => {
    const error =
      editingElement && onUpdateElement
        ? await onUpdateElement(saved)
        : await onCreateElement(saved);
    if (error) return error;
    setIsModalOpen(false);
    setEditingElement(null);
    return null;
  };

  return (
    <div className="space-y-6 animate-in fade-in pb-24">
      {/* Filter Chips & Action Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4">
        {/* Chips */}
        <div className="flex flex-wrap items-center gap-1.5 max-w-full p-1 rounded-xl bg-[#242424] border border-[#3A3A3A]">
          {elementKindOptions(locale).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() =>
                setFilters((prev) => ({ ...prev, kind: option.value }))
              }
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                filters.kind === option.value
                  ? "bg-[#3D3D3D] text-white shadow-sm"
                  : "text-[#8F8F8F] hover:text-white hover:bg-[#333333]/50"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {/* Search & Action Controls */}
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 min-w-0 sm:flex-initial">
            <Search
              size={13}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#666666]"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full sm:w-56 pl-8 pr-3 py-1.5 rounded-xl border border-[#4A4A4A] bg-[#242424] text-xs text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E]/70 transition-colors"
            />
          </div>

          <ElementFilterMenu value={filters} onChange={setFilters} />

          <button
            type="button"
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#3ECF8E] hover:bg-[#24B47E] text-xs font-bold text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all cursor-pointer"
          >
            <Plus size={15} />
            <span>{t.addNew}</span>
          </button>
        </div>
      </div>

      {/* Elements Grid matching boia.space cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-4">
        {filtered.map((item) => (
          <ElementCard
            key={item.id}
            item={item}
            onOpen={() => handleOpenEdit(item)}
            onUseElement={onUseElement}
          />
        ))}
      </div>

      {filtered.length === 0 && (
        <div className="py-20 text-center rounded-2xl border border-dashed border-[#3A3A3A] bg-[#242424]/40 p-8 my-6">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#333333] text-[#8F8F8F] mb-3">
            <Sparkles size={22} className="text-[#3ECF8E]" />
          </div>
          <h3 className="text-sm font-bold text-[#FFFFFF]">
            {t.emptyTitle}
          </h3>
          <p className="text-xs text-[#8F8F8F] mt-1 max-w-sm mx-auto">
            {t.emptyBody}
          </p>
        </div>
      )}

      {/* Modal matching user screenshot */}
      <CreateElementModal
        isOpen={isModalOpen}
        onClose={() => {
          setIsModalOpen(false);
          setEditingElement(null);
        }}
        onSave={handleSave}
        editingElement={editingElement}
        onDelete={onDeleteElement}
      />
    </div>
  );
}
