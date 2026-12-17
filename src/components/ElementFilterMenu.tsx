"use client";

import React from "react";
import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import {
  Box,
  Check,
  ChevronLeft,
  Filter,
  Folder,
  LayoutGrid,
  MapPin,
  RotateCcw,
  User,
  type LucideIcon,
} from "lucide-react";

import type { ProjectItem } from "@/types";
import { cn } from "@/lib/utils";
import {
  activeElementFilterCount,
  DEFAULT_ELEMENT_FILTERS,
  ELEMENT_KIND_OPTIONS,
  ELEMENT_STATUS_OPTIONS,
  type ElementFilterState,
  type ElementKindFilter,
} from "@/lib/element-filters";

interface ElementFilterMenuProps {
  value: ElementFilterState;
  onChange: (next: ElementFilterState) => void;
  projects: ProjectItem[];
}

const panelClass =
  "z-50 max-h-[min(520px,80vh)] w-60 overflow-y-auto rounded-xl border border-[#4A4A4A] bg-[#242424] p-1.5 text-xs text-[#EDEDED] shadow-2xl shadow-black/70 outline-none custom-scrollbar";
const itemClass =
  "relative flex w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-[#EDEDED] outline-none transition-colors data-[highlighted]:bg-[#333333] data-[disabled]:pointer-events-none data-[disabled]:opacity-40";
const sectionClass = "px-2.5 pb-1 pt-2 text-[11px] font-semibold text-[#8F8F8F]";
const keepMenuOpen = (event: Event) => event.preventDefault();

const KIND_ICONS: Record<ElementKindFilter, LucideIcon> = {
  all: LayoutGrid,
  personagem: User,
  local: MapPin,
  adereco: Box,
};

function RadioOption({
  value,
  label,
  icon: Icon,
  color,
  onSelect,
}: {
  value: string;
  label: string;
  icon?: LucideIcon;
  color?: string;
  onSelect?: (event: Event) => void;
}) {
  return (
    <MenuPrimitive.RadioItem value={value} onSelect={onSelect} className={itemClass}>
      {color ? (
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      ) : (
        Icon && <Icon size={14} aria-hidden className="shrink-0 text-[#8F8F8F]" />
      )}
      <span className="flex-1 truncate">{label}</span>
      <MenuPrimitive.ItemIndicator>
        <Check size={14} aria-hidden className="text-[#3ECF8E]" />
      </MenuPrimitive.ItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

export function ElementFilterMenu({ value, onChange, projects }: ElementFilterMenuProps) {
  const count = activeElementFilterCount(value);
  const set = (patch: Partial<ElementFilterState>) => onChange({ ...value, ...patch });
  const selectedProject = projects.find((project) => project.id === value.projectId);

  return (
    <MenuPrimitive.Root dir="rtl">
      <MenuPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={count > 0 ? `Filtrar, ${count} filtro(s) ativo(s)` : "Filtrar"}
          className="flex items-center gap-1.5 rounded-xl border border-[#4A4A4A] bg-[#242424] px-3 py-1.5 text-xs font-semibold text-[#B5B5B5] transition-colors hover:bg-[#333333] hover:text-white cursor-pointer data-[state=open]:bg-[#333333] data-[state=open]:text-white"
        >
          <Filter size={13} aria-hidden />
          <span className="hidden sm:inline">Filtrar</span>
          {count > 0 && (
            <span
              aria-hidden
              className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[#3ECF8E] px-1 text-[10px] font-bold leading-none text-[#1C1C1C]"
            >
              {count}
            </span>
          )}
        </button>
      </MenuPrimitive.Trigger>

      <MenuPrimitive.Portal>
        <MenuPrimitive.Content
          align="end"
          sideOffset={8}
          collisionPadding={12}
          className={panelClass}
        >
          <div dir="ltr">
            {/* Projeto */}
            <MenuPrimitive.Sub>
              <MenuPrimitive.SubTrigger className={itemClass}>
                <Folder size={14} aria-hidden className="shrink-0 text-[#8F8F8F]" />
                <span className="flex-1 truncate">
                  {selectedProject ? selectedProject.name : "Todos os projetos"}
                </span>
                <ChevronLeft size={14} aria-hidden className="shrink-0 text-[#8F8F8F]" />
              </MenuPrimitive.SubTrigger>
              <MenuPrimitive.Portal>
                <MenuPrimitive.SubContent
                  align="start"
                  sideOffset={6}
                  collisionPadding={12}
                  className={cn(panelClass, "w-56")}
                >
                  <div dir="ltr">
                    <div className={sectionClass}>Projeto</div>
                    <MenuPrimitive.RadioGroup
                      value={value.projectId}
                      onValueChange={(next) => set({ projectId: next })}
                    >
                      <RadioOption
                        value="all"
                        label="Todos os projetos"
                        icon={LayoutGrid}
                        onSelect={keepMenuOpen}
                      />
                      {projects.map((project) => (
                        <RadioOption
                          key={project.id}
                          value={project.id}
                          label={project.name}
                          icon={Folder}
                          onSelect={keepMenuOpen}
                        />
                      ))}
                    </MenuPrimitive.RadioGroup>
                  </div>
                </MenuPrimitive.SubContent>
              </MenuPrimitive.Portal>
            </MenuPrimitive.Sub>

            {/* Estado */}
            <div className={sectionClass}>Estado</div>
            <MenuPrimitive.RadioGroup
              value={value.status}
              onValueChange={(next) => set({ status: next as ElementFilterState["status"] })}
            >
              {ELEMENT_STATUS_OPTIONS.map((option) => (
                <RadioOption
                  key={option.value}
                  value={option.value}
                  label={option.label}
                  color={option.color}
                  onSelect={keepMenuOpen}
                />
              ))}
            </MenuPrimitive.RadioGroup>

            {/* Tipo */}
            <div className={sectionClass}>Tipo</div>
            <MenuPrimitive.RadioGroup
              value={value.kind}
              onValueChange={(next) => set({ kind: next as ElementKindFilter })}
            >
              {ELEMENT_KIND_OPTIONS.map((option) => (
                <RadioOption
                  key={option.value}
                  value={option.value}
                  label={option.label}
                  icon={KIND_ICONS[option.value]}
                  onSelect={keepMenuOpen}
                />
              ))}
            </MenuPrimitive.RadioGroup>

            <div className="my-1 h-px bg-[#3A3A3A]" />
            <MenuPrimitive.Item
              disabled={count === 0}
              onSelect={() => onChange({ ...DEFAULT_ELEMENT_FILTERS })}
              className={itemClass}
            >
              <RotateCcw size={13} aria-hidden className="shrink-0 text-[#8F8F8F]" />
              <span className="flex-1">Limpar filtros</span>
            </MenuPrimitive.Item>
          </div>
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}
