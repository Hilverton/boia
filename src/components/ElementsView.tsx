"use client";

import React, { useState } from "react";
import { ElementTag } from "@/types";
import {
  Plus,
  UploadCloud,
  Search,
  Filter,
  Tag,
  CheckCircle2,
  Lock,
  ChevronRight,
  ChevronLeft,
  Sparkles,
} from "lucide-react";
import { CreateElementModal } from "@/components/CreateElementModal";

interface ElementsViewProps {
  elements: ElementTag[];
  onUseElement: (triggerTag: string) => void;
  /** Resolve with an error message, or null on success. */
  onCreateElement: (elem: ElementTag) => Promise<string | null>;
  onUpdateElement?: (elem: ElementTag) => Promise<string | null>;
  onDeleteElement?: (id: string) => void;
}

const KIND_LABELS: Record<string, string> = {
  personagem: "Personagem",
  local: "Locação",
  adereco: "Objeto",
};

function getKindLabel(kind: string) {
  return KIND_LABELS[kind] ?? "Elemento";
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
        <img
          src={cardImages[safeIndex]}
          alt={item.name}
          className="h-full w-full object-contain"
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
        title="Inserir tag no prompt"
      >
        <Tag size={12} />
      </button>

      {cardImages.length > 1 && (
        <>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIndex((safeIndex - 1 + cardImages.length) % cardImages.length);
            }}
            className="absolute left-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 p-1.5 rounded-full bg-black/70 backdrop-blur-md text-white hover:bg-[#3ECF8E] transition-all cursor-pointer"
            aria-label="Imagem anterior"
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
            aria-label="Próxima imagem"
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
        {getKindLabel(item.kind)} • {item.triggerTag}
      </span>
      <h4 className="text-sm font-bold text-[#FFFFFF] truncate mt-0.5 group-hover:text-[#3ECF8E] transition-colors">
        {item.name}
      </h4>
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
  const [activeTab, setActiveTab] = useState<"todos" | "personagens" | "locacoes" | "objetos">("todos");
  const [searchQuery, setSearchQuery] = useState("");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingElement, setEditingElement] = useState<ElementTag | null>(null);

  const filterMap: Record<string, string | null> = {
    todos: null,
    personagens: "personagem",
    locacoes: "local",
    objetos: "adereco",
  };

  const targetKind = filterMap[activeTab];

  const filtered = elements.filter((el) => {
    const matchesKind = targetKind ? el.kind === targetKind : true;
    const matchesSearch =
      el.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      el.triggerTag.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (el.description && el.description.toLowerCase().includes(searchQuery.toLowerCase()));
    return matchesKind && matchesSearch;
  });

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
          {(
            [
              { key: "todos", label: "Todos" },
              { key: "personagens", label: "Personagens" },
              { key: "locacoes", label: "Locações" },
              { key: "objetos", label: "Objetos" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                activeTab === tab.key
                  ? "bg-[#3D3D3D] text-white shadow-sm"
                  : "text-[#8F8F8F] hover:text-white hover:bg-[#333333]/50"
              }`}
            >
              {tab.label}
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
              placeholder="Buscar..."
              className="w-full sm:w-56 pl-8 pr-3 py-1.5 rounded-xl border border-[#4A4A4A] bg-[#242424] text-xs text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E]/70 transition-colors"
            />
          </div>

          <button
            type="button"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#4A4A4A] bg-[#242424] text-xs font-semibold text-[#B5B5B5] hover:text-white hover:bg-[#333333] transition-colors cursor-pointer"
          >
            <Filter size={13} />
            <span className="hidden sm:inline">Filtrar</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] hover:bg-[#333333] text-xs font-semibold text-[#B5B5B5] hover:text-white transition-all cursor-pointer"
          >
            <UploadCloud size={14} />
            <span>Importar</span>
          </button>

          <button
            type="button"
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-[#3ECF8E] hover:bg-[#24B47E] text-xs font-bold text-[#1C1C1C] shadow-lg shadow-[#3ECF8E]/25 transition-all cursor-pointer"
          >
            <Plus size={15} />
            <span>Adicionar novo</span>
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
          <h3 className="text-sm font-bold text-[#FFFFFF]">Nenhum elemento encontrado</h3>
          <p className="text-xs text-[#8F8F8F] mt-1 max-w-sm mx-auto">
            Clique em &quot;Adicionar novo&quot; para cadastrar personagens, cenários ou objetos de referência consistente.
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
