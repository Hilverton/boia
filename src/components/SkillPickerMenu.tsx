"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { Film, Image as ImageIcon, Loader2, Search, X } from "lucide-react";

import { cn } from "@/lib/utils";
import type { Skill } from "@/types";

export interface SkillPickerMenuProps {
  skills: Skill[];
  loading: boolean;
  error: string | null;
  query: string;
  onQueryChange: (value: string) => void;
  onRetry: () => void;
  onPick: (skill: Skill) => void;
  onClose: () => void;
  /** The `/` menu already carries the query in the textarea, so it has no search box. */
  showSearch: boolean;
  highlighted: number;
  onHighlightChange: (index: number) => void;
  onSearchKeyDown?: (event: React.KeyboardEvent<HTMLInputElement>) => void;
}

/** Reusable list of the user's skills, used by the composer's button and `/` menu. */
export function SkillPickerMenu({
  skills,
  loading,
  error,
  query,
  onQueryChange,
  onRetry,
  onPick,
  onClose,
  showSearch,
  highlighted,
  onHighlightChange,
  onSearchKeyDown,
}: SkillPickerMenuProps) {
  const needle = query.trim().toLowerCase();
  const filtered = React.useMemo(
    () =>
      needle.length === 0
        ? skills
        : skills.filter((skill) => skill.name.toLowerCase().includes(needle)),
    [skills, needle],
  );

  return (
    <div
      role="listbox"
      aria-label="Skills"
      className="absolute bottom-full left-0 mb-2 w-80 max-w-[calc(100vw-2rem)] rounded-xl border border-[#3A3A3A] bg-[#242424] p-1.5 shadow-2xl z-50 animate-in fade-in slide-in-from-bottom-2 duration-150"
    >
      <div className="flex items-center justify-between px-2 pb-1.5 pt-1 text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
        <span>Skills{skills.length > 0 ? ` (${skills.length})` : ""}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar lista de skills"
          className="flex h-5 w-5 items-center justify-center rounded hover:bg-[#333333] hover:text-white cursor-pointer"
        >
          <X size={12} />
        </button>
      </div>

      {showSearch && (
        <div className="relative flex items-center px-0.5 pb-1.5">
          <Search size={13} className="absolute left-2.5 text-[#666666]" />
          <input
            type="text"
            value={query}
            onChange={(event) => {
              onQueryChange(event.target.value);
              onHighlightChange(0);
            }}
            onKeyDown={onSearchKeyDown}
            placeholder="Buscar skill por nome..."
            aria-label="Buscar skill por nome"
            className="h-7 w-full pl-8 pr-7 rounded-lg border border-[#4A4A4A] bg-[#1C1C1C] text-xs text-white placeholder-[#666666] focus:outline-none focus:border-[#3ECF8E]"
          />
          {query && (
            <button
              type="button"
              onClick={() => onQueryChange("")}
              aria-label="Limpar busca de skills"
              className="absolute right-2 text-[#666666] hover:text-white cursor-pointer"
            >
              <X size={12} />
            </button>
          )}
        </div>
      )}

      <div className="max-h-64 overflow-y-auto pr-0.5">
        {loading && skills.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-[#8F8F8F]">
            <Loader2 size={13} className="animate-spin" />
            Carregando skills…
          </div>
        ) : error ? (
          <div className="px-2 py-5 text-center text-xs text-[#8F8F8F]">
            <p>Não foi possível carregar as skills.</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 rounded-lg border border-[#4A4A4A] px-2.5 py-1 font-semibold text-[#EDEDED] hover:border-[#3ECF8E]/50 hover:bg-[#333333] cursor-pointer"
            >
              Tentar novamente
            </button>
          </div>
        ) : skills.length === 0 ? (
          <div className="px-2 py-5 text-center text-xs text-[#8F8F8F]">
            <p>Você ainda não tem skills</p>
            <Link
              href="/skills"
              className="mt-1 inline-block font-semibold text-[#3ECF8E] hover:underline"
            >
              Criar uma skill
            </Link>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-2 py-5 text-center text-xs text-[#8F8F8F]">
            Nenhuma skill encontrada para “{query.trim()}”.
          </div>
        ) : (
          filtered.map((skill, index) => {
            const video = skill.outputType === "video";
            return (
              <button
                key={skill.id}
                type="button"
                role="option"
                aria-selected={index === highlighted}
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => onHighlightChange(index)}
                onClick={() => onPick(skill)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer",
                  index === highlighted
                    ? "bg-[#3ECF8E]/15 text-white"
                    : "hover:bg-[#333333] text-[#EDEDED]",
                )}
              >
                {skill.coverUrl ? (
                  <Image
                    src={skill.coverUrl}
                    alt=""
                    width={48}
                    height={32}
                    className="shrink-0 rounded object-cover"
                  />
                ) : (
                  <span className="flex h-8 w-12 shrink-0 items-center justify-center rounded bg-[#333333] text-[#8F8F8F]">
                    {video ? <Film size={14} /> : <ImageIcon size={14} />}
                  </span>
                )}
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-xs font-semibold">{skill.name}</span>
                  <span className="truncate text-[10px] text-[#8F8F8F]">
                    {video ? "Vídeo" : "Imagem"}
                    {skill.materials.length > 0
                      ? ` · ${skill.materials.length} ${
                          skill.materials.length === 1 ? "material" : "materiais"
                        }`
                      : " · sem materiais"}
                  </span>
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
