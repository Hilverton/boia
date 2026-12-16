"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import {
  AudioWaveform,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  EyeOff,
  Heart,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Sparkles,
  Video,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DEFAULT_GALLERY_FILTERS,
  activeFilterCount,
  formatDayKeyPt,
  localDayKey,
  monthNamePt,
  shiftDayKey,
  type GalleryDayRange,
  type GalleryFilterState,
  type GalleryPeriod,
  type GalleryTypeFilter,
} from "@/lib/gallery-filters";

export interface GalleryModelOption {
  key: string;
  label: string;
}

interface GalleryFilterMenuProps {
  value: GalleryFilterState;
  onChange: (next: GalleryFilterState) => void;
  /** Models present in the loaded generations. */
  models: GalleryModelOption[];
  /** Reference instant for "today" and the future days of the calendar. */
  now: Date;
}

const TYPE_OPTIONS: Array<{ value: GalleryTypeFilter; label: string; icon: LucideIcon }> = [
  { value: "all", label: "Todos", icon: LayoutGrid },
  { value: "image", label: "Imagem", icon: ImageIcon },
  { value: "video", label: "Vídeo", icon: Video },
  { value: "audio", label: "Áudio", icon: AudioWaveform },
];

const PERIOD_OPTIONS: Array<{ value: Exclude<GalleryPeriod, "custom">; label: string }> = [
  { value: "all", label: "Todo o período" },
  { value: "today", label: "Hoje" },
  { value: "7d", label: "Últimos 7 dias" },
  { value: "30d", label: "Últimos 30 dias" },
];

const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

// Radix menus take over arrows, typeahead and Tab. Fields and the calendar keep those keys.
const keepKeysForField = (event: React.KeyboardEvent) => {
  if (event.key !== "Escape") event.stopPropagation();
};

const panelClass =
  "z-50 rounded-2xl border border-[var(--line2)] bg-[var(--panel)] p-1.5 text-xs text-[var(--text)] shadow-2xl shadow-black/60 outline-none";

const itemClass =
  "relative flex w-full cursor-pointer select-none items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text)] outline-none transition-colors data-[highlighted]:bg-[var(--panel3)] data-[highlighted]:ring-1 data-[highlighted]:ring-inset data-[highlighted]:ring-[var(--accent)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50";

const sectionLabelClass = "px-2.5 pb-1 pt-2 text-[11px] font-medium text-[var(--muted)]";

const keepMenuOpen = (event: Event) => event.preventDefault();

function normalizeText(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function CheckBox({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors",
        checked
          ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-ink)]"
          : "border-[var(--line2)] bg-[var(--bg)]",
      )}
    >
      {checked && <Check size={11} strokeWidth={3} />}
    </span>
  );
}

function ToggleTrack({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex h-4 w-7 shrink-0 rounded-full transition-colors",
        checked ? "bg-[var(--accent)]" : "bg-[var(--line2)]",
      )}
    >
      <span
        className={cn(
          "absolute left-0.5 top-0.5 size-3 rounded-full bg-[var(--text)] transition-transform",
          checked && "translate-x-3",
        )}
      />
    </span>
  );
}

function ActivityRow({
  icon: Icon,
  label,
  checked,
  onToggle,
}: {
  icon: LucideIcon;
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <MenuPrimitive.CheckboxItem
      checked={checked}
      onCheckedChange={onToggle}
      onSelect={keepMenuOpen}
      className={itemClass}
    >
      <Icon size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
      <span className="flex-1">{label}</span>
      <CheckBox checked={checked} />
    </MenuPrimitive.CheckboxItem>
  );
}

/** Day grid for a custom period: the first click starts a range, the second ends it. */
function DayCalendar({
  now,
  range,
  rangeActive,
  onPick,
}: {
  now: Date;
  range: GalleryDayRange | null;
  rangeActive: boolean;
  onPick: (range: GalleryDayRange) => void;
}) {
  const todayKey = localDayKey(now);
  const initialKey = range?.start && range.start <= todayKey ? range.start : todayKey;
  const [view, setView] = useState(() => {
    const [y, m] = initialKey.split("-").map(Number);
    return { year: y, month: m - 1 };
  });
  const [focusKey, setFocusKey] = useState(initialKey);
  const [anchor, setAnchor] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const movedByKeyboard = useRef(false);

  const selectedStart = rangeActive && range ? range.start : null;
  const selectedEnd = rangeActive && range ? range.end : null;

  const cells = useMemo(() => {
    const lead = new Date(view.year, view.month, 1).getDay();
    return Array.from({ length: 42 }, (_, i) => {
      const date = new Date(view.year, view.month, 1 - lead + i);
      const key = localDayKey(date);
      return {
        key,
        day: date.getDate(),
        inMonth: date.getMonth() === view.month,
        isFuture: key > todayKey,
        isToday: key === todayKey,
        date,
      };
    });
  }, [view, todayKey]);

  const isCurrentOrFutureMonth =
    view.year > now.getFullYear() ||
    (view.year === now.getFullYear() && view.month >= now.getMonth());

  const moveTo = (key: string) => {
    const clamped = key > todayKey ? todayKey : key;
    const [y, m] = clamped.split("-").map(Number);
    setFocusKey(clamped);
    setView((current) =>
      current.year === y && current.month === m - 1 ? current : { year: y, month: m - 1 },
    );
  };

  const shiftMonth = (delta: number) => {
    setView((current) => {
      const next = new Date(current.year, current.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  };

  const pick = (key: string) => {
    if (anchor === null) {
      onPick({ start: key, end: key });
      setAnchor(key);
    } else {
      onPick({ start: key < anchor ? key : anchor, end: key < anchor ? anchor : key });
      setAnchor(null);
    }
    setFocusKey(key);
  };

  const handleGridKeyDown = (event: React.KeyboardEvent) => {
    const steps: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -7,
      ArrowDown: 7,
    };
    if (event.key === "Escape") return;
    event.stopPropagation();
    if (event.key in steps) {
      event.preventDefault();
      movedByKeyboard.current = true;
      moveTo(shiftDayKey(focusKey, steps[event.key]));
    } else if (event.key === "PageUp" || event.key === "PageDown") {
      event.preventDefault();
      movedByKeyboard.current = true;
      moveTo(shiftDayKey(focusKey, event.key === "PageUp" ? -30 : 30));
    }
  };

  // Focus follows the arrow keys only; opening the menu must not steal focus from the item.
  useEffect(() => {
    if (!movedByKeyboard.current) return;
    movedByKeyboard.current = false;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${focusKey}"]`)?.focus();
  }, [focusKey]);

  return (
    <div className="px-1 pb-1">
      <div className="mb-2 flex items-center justify-between rounded-xl border border-[var(--line2)] bg-[var(--bg)] px-1 py-1">
        <button
          type="button"
          onClick={() => shiftMonth(-1)}
          aria-label="Mês anterior"
          className="flex size-7 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--panel3)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          <ChevronLeft size={14} aria-hidden />
        </button>
        <span className="text-xs font-semibold text-[var(--text)]" aria-live="polite">
          {monthNamePt(view.month)} {view.year}
        </span>
        <button
          type="button"
          onClick={() => shiftMonth(1)}
          disabled={isCurrentOrFutureMonth}
          aria-label="Próximo mês"
          className="flex size-7 items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--panel3)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:cursor-not-allowed disabled:text-[var(--dim)] disabled:hover:bg-transparent"
        >
          <ChevronRight size={14} aria-hidden />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-y-0.5 text-center" role="presentation">
        {WEEKDAYS.map((letter, index) => (
          <span key={`${index}-${letter}`} className="py-1 text-[10px] font-medium text-[var(--dim)]" aria-hidden>
            {letter}
          </span>
        ))}
      </div>

      <div
        ref={gridRef}
        role="group"
        aria-label={`${monthNamePt(view.month)} ${view.year}`}
        onKeyDown={handleGridKeyDown}
        className="grid grid-cols-7 gap-y-0.5"
      >
        {cells.map((cell) => {
          const isStart = cell.key === selectedStart;
          const isEnd = cell.key === selectedEnd;
          const inRange =
            selectedStart !== null &&
            selectedEnd !== null &&
            cell.key >= selectedStart &&
            cell.key <= selectedEnd;
          const label = cell.date.toLocaleDateString("pt-BR", {
            day: "numeric",
            month: "long",
            year: "numeric",
          });
          return (
            <button
              key={cell.key}
              type="button"
              data-day={cell.key}
              disabled={cell.isFuture}
              tabIndex={cell.key === focusKey ? 0 : -1}
              aria-label={label}
              aria-pressed={isStart || isEnd}
              aria-current={cell.isToday ? "date" : undefined}
              onClick={() => pick(cell.key)}
              onFocus={() => setFocusKey(cell.key)}
              className={cn(
                "mx-auto flex size-7 items-center justify-center rounded-md text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]",
                !cell.inMonth && "text-[var(--dim)]",
                cell.inMonth && !cell.isFuture && "text-[var(--text)]",
                cell.isFuture && "cursor-not-allowed text-[var(--line2)]",
                cell.isToday && !isStart && !isEnd && "ring-1 ring-inset ring-[var(--line2)] font-semibold",
                inRange && !isStart && !isEnd && "rounded-none bg-[var(--accent-soft)] w-full mx-0",
                (isStart || isEnd) && "bg-[var(--accent)] font-semibold text-[var(--accent-ink)]",
                !cell.isFuture && !isStart && !isEnd && !inRange && "hover:bg-[var(--panel3)]",
              )}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function GalleryFilterMenu({ value, onChange, models, now }: GalleryFilterMenuProps) {
  const [modelQuery, setModelQuery] = useState("");
  const modelListRef = useRef<HTMLDivElement>(null);

  const count = activeFilterCount(value);
  const set = (patch: Partial<GalleryFilterState>) => onChange({ ...value, ...patch });

  const typeOption = TYPE_OPTIONS.find((option) => option.value === value.type) ?? TYPE_OPTIONS[0];
  const typeSummary = value.type === "all" ? "Todos os tipos" : typeOption.label;

  const modelSummary =
    value.models.length === 0
      ? "Todos os modelos"
      : value.models.length === 1
        ? (models.find((m) => m.key === value.models[0])?.label ?? value.models[0])
        : `${value.models.length} modelos`;

  const periodSummary =
    value.period === "custom"
      ? value.customRange
        ? `${formatDayKeyPt(value.customRange.start)} – ${formatDayKeyPt(value.customRange.end)}`
        : "Período personalizado"
      : (PERIOD_OPTIONS.find((option) => option.value === value.period)?.label ?? "Todo o período");

  const visibleModels = useMemo(() => {
    const query = normalizeText(modelQuery.trim());
    if (!query) return models;
    return models.filter((model) => normalizeText(model.label).includes(query));
  }, [models, modelQuery]);

  const toggleModel = (key: string, checked: boolean) => {
    const next = checked
      ? [...value.models.filter((k) => k !== key), key]
      : value.models.filter((k) => k !== key);
    set({ models: next });
  };

  const resetFilters = () => {
    setModelQuery("");
    onChange({ ...DEFAULT_GALLERY_FILTERS });
  };

  return (
    // dir="rtl" on the Root only: Radix opens every submenu to the left of its row (the sub
    // content side is fixed to the right in LTR). The menus themselves render LTR (dir="ltr"
    // on each Content and SubContent), so text, the calendar grid and the arrows keep their
    // left-to-right order.
    <MenuPrimitive.Root dir="rtl">
      <MenuPrimitive.Trigger asChild>
        <button
          type="button"
          aria-label={count > 0 ? `Filtrar, ${count} ${count === 1 ? "filtro ativo" : "filtros ativos"}` : "Filtrar"}
          className="flex items-center gap-2 rounded-xl border border-[var(--line2)] bg-[var(--panel)] px-3 py-1.5 text-xs font-medium text-[var(--text)] transition-colors hover:bg-[var(--panel2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] data-[state=open]:bg-[var(--panel2)] cursor-pointer"
        >
          <SlidersHorizontal size={14} aria-hidden className="text-[var(--accent)]" />
          Filtrar
          {count > 0 && (
            <span
              aria-hidden
              className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-bold leading-none text-[var(--accent-ink)]"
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
          className={cn(panelClass, "w-56")}
        >
          <div dir="ltr">
          {/* Tipo */}
          <MenuPrimitive.Sub>
            <MenuPrimitive.SubTrigger className={itemClass}>
              <LayoutGrid size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
              <span className="flex-1">{typeSummary}</span>
              <ChevronLeft size={14} aria-hidden className="text-[var(--muted)]" />
            </MenuPrimitive.SubTrigger>
            <MenuPrimitive.Portal>
              <MenuPrimitive.SubContent align="start" sideOffset={6} collisionPadding={12} className={cn(panelClass, "w-44")}>
                <div dir="ltr">
                <div className={sectionLabelClass}>Tipo</div>
                <MenuPrimitive.RadioGroup
                  value={value.type}
                  onValueChange={(next) => set({ type: next as GalleryTypeFilter })}
                >
                  {TYPE_OPTIONS.map((option) => (
                    <MenuPrimitive.RadioItem
                      key={option.value}
                      value={option.value}
                      onSelect={keepMenuOpen}
                      className={itemClass}
                    >
                      <option.icon size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
                      <span className="flex-1">{option.label}</span>
                      <MenuPrimitive.ItemIndicator>
                        <Check size={14} aria-hidden className="text-[var(--accent)]" />
                      </MenuPrimitive.ItemIndicator>
                    </MenuPrimitive.RadioItem>
                  ))}
                </MenuPrimitive.RadioGroup>
                </div>
              </MenuPrimitive.SubContent>
            </MenuPrimitive.Portal>
          </MenuPrimitive.Sub>

          {/* Modelo */}
          <MenuPrimitive.Sub>
            <MenuPrimitive.SubTrigger className={itemClass}>
              <Sparkles size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
              <span className="flex-1 truncate">{modelSummary}</span>
              <ChevronLeft size={14} aria-hidden className="text-[var(--muted)]" />
            </MenuPrimitive.SubTrigger>
            <MenuPrimitive.Portal>
              <MenuPrimitive.SubContent align="start" sideOffset={6} collisionPadding={12} className={cn(panelClass, "w-64")}>
                <div dir="ltr">
                <div className={sectionLabelClass}>Modelos</div>
                <div className="px-1 pb-1.5" onKeyDown={(event) => {
                  keepKeysForField(event);
                  // Arrow down leaves the field for the list, as in a combobox.
                  if (event.key === "ArrowDown") {
                    event.preventDefault();
                    modelListRef.current?.querySelector<HTMLElement>('[role="menuitemcheckbox"]')?.focus();
                  }
                }}>
                  <div className="relative">
                    <Search size={13} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--dim)]" />
                    <input
                      type="search"
                      value={modelQuery}
                      onChange={(event) => setModelQuery(event.target.value)}
                      placeholder="Buscar modelos"
                      aria-label="Buscar modelos"
                      autoComplete="off"
                      className="h-8 w-full rounded-lg border border-[var(--line2)] bg-[var(--bg)] pl-8 pr-2.5 text-xs text-[var(--text)] placeholder:text-[var(--dim)] outline-none transition-colors focus:border-[var(--accent)] focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
                    />
                  </div>
                </div>
                <div ref={modelListRef} className="max-h-72 overflow-y-auto pr-0.5">
                  <MenuPrimitive.CheckboxItem
                    checked={value.models.length === 0}
                    onCheckedChange={() => set({ models: [] })}
                    onSelect={keepMenuOpen}
                    className={itemClass}
                  >
                    <Layers size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
                    <span className="flex-1">Todos os modelos</span>
                    <MenuPrimitive.ItemIndicator>
                      <Check size={14} aria-hidden className="text-[var(--accent)]" />
                    </MenuPrimitive.ItemIndicator>
                  </MenuPrimitive.CheckboxItem>
                  {visibleModels.map((model) => {
                    const checked = value.models.includes(model.key);
                    return (
                      <MenuPrimitive.CheckboxItem
                        key={model.key}
                        checked={checked}
                        onCheckedChange={(next) => toggleModel(model.key, next === true)}
                        onSelect={keepMenuOpen}
                        className={itemClass}
                      >
                        <Layers size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
                        <span className="flex-1 truncate">{model.label}</span>
                        <CheckBox checked={checked} />
                      </MenuPrimitive.CheckboxItem>
                    );
                  })}
                  {visibleModels.length === 0 && (
                    <p className="px-2.5 py-3 text-center text-[11px] text-[var(--muted)]">Nenhum modelo encontrado</p>
                  )}
                </div>
                </div>
              </MenuPrimitive.SubContent>
            </MenuPrimitive.Portal>
          </MenuPrimitive.Sub>

          {/* Período */}
          <MenuPrimitive.Sub>
            <MenuPrimitive.SubTrigger className={itemClass}>
              <CalendarDays size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
              <span className="flex-1 truncate">{periodSummary}</span>
              <ChevronLeft size={14} aria-hidden className="text-[var(--muted)]" />
            </MenuPrimitive.SubTrigger>
            <MenuPrimitive.Portal>
              <MenuPrimitive.SubContent align="start" sideOffset={6} collisionPadding={12} className={cn(panelClass, "w-64")}>
                <div dir="ltr">
                <div className={sectionLabelClass}>Data</div>
                <MenuPrimitive.RadioGroup
                  value={value.period === "custom" ? "" : value.period}
                  onValueChange={(next) => set({ period: next as GalleryPeriod })}
                >
                  {PERIOD_OPTIONS.map((option) => (
                    <MenuPrimitive.RadioItem
                      key={option.value}
                      value={option.value}
                      onSelect={keepMenuOpen}
                      className={itemClass}
                    >
                      <span className="flex-1">{option.label}</span>
                      <MenuPrimitive.ItemIndicator>
                        <Check size={14} aria-hidden className="text-[var(--accent)]" />
                      </MenuPrimitive.ItemIndicator>
                    </MenuPrimitive.RadioItem>
                  ))}
                </MenuPrimitive.RadioGroup>

                <MenuPrimitive.Separator className="my-1.5 h-px bg-[var(--line)]" />
                <div className={sectionLabelClass}>Período personalizado</div>
                <DayCalendar
                  now={now}
                  range={value.customRange}
                  rangeActive={value.period === "custom"}
                  onPick={(range) => set({ period: "custom", customRange: range })}
                />
                </div>
              </MenuPrimitive.SubContent>
            </MenuPrimitive.Portal>
          </MenuPrimitive.Sub>

          {/* Esconder falhas: a switch inside a menu, announced as a checkbox item */}
          <MenuPrimitive.CheckboxItem
            checked={value.hideFailed}
            onCheckedChange={(next) => set({ hideFailed: next === true })}
            onSelect={keepMenuOpen}
            className={itemClass}
          >
            <EyeOff size={14} aria-hidden className="shrink-0 text-[var(--muted)]" />
            <span className="flex-1">Esconder falhas</span>
            <ToggleTrack checked={value.hideFailed} />
          </MenuPrimitive.CheckboxItem>

          <MenuPrimitive.Separator className="my-1.5 h-px bg-[var(--line)]" />

          <MenuPrimitive.Label className={sectionLabelClass}>Atividade</MenuPrimitive.Label>
          <ActivityRow
            icon={Heart}
            label="Curtidos"
            checked={value.liked}
            onToggle={() => set({ liked: !value.liked })}
          />
          <ActivityRow
            icon={Download}
            label="Baixados"
            checked={value.downloaded}
            onToggle={() => set({ downloaded: !value.downloaded })}
          />
          <ActivityRow
            icon={EyeOff}
            label="Não vistos"
            checked={value.unseen}
            onToggle={() => set({ unseen: !value.unseen })}
          />

          {count > 0 && (
            <>
              <MenuPrimitive.Separator className="my-1.5 h-px bg-[var(--line)]" />
              <MenuPrimitive.Item onSelect={() => resetFilters()} className={cn(itemClass, "text-[var(--accent)]")}>
                Limpar filtros
              </MenuPrimitive.Item>
            </>
          )}
          </div>
        </MenuPrimitive.Content>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}
