import type { GenerationItem } from "@/types";
import type { Locale } from "../i18n/config.ts";
import { galleryFilterMessages } from "../i18n/messages/studio-gallery-filter.ts";

/** Kinds the Tipo submenu offers. "audio" matches nothing today: no audio generation exists yet. */
export type GalleryTypeFilter = "all" | "image" | "video" | "audio";

export type GalleryPeriod = "all" | "today" | "7d" | "30d" | "custom";

/** Inclusive range of local calendar days, as "YYYY-MM-DD". */
export interface GalleryDayRange {
  start: string;
  end: string;
}

export interface GalleryFilterState {
  type: GalleryTypeFilter;
  /** Model keys (`modelKey ?? model`) to keep. Empty keeps every model. */
  models: string[];
  period: GalleryPeriod;
  /** Only read when `period` is "custom". */
  customRange: GalleryDayRange | null;
  /** When true, failed generations are hidden. */
  hideFailed: boolean;
  /** Activity flags, combined with AND. */
  liked: boolean;
  downloaded: boolean;
  unseen: boolean;
}

export const DEFAULT_GALLERY_FILTERS: GalleryFilterState = {
  type: "all",
  models: [],
  period: "all",
  customRange: null,
  hideFailed: false,
  liked: false,
  downloaded: false,
  unseen: false,
};

export function modelKeyOf(item: GenerationItem): string {
  return item.modelKey ?? item.model;
}

/** Distinct models among the items, labelled by model name and sorted for the menu. */
export function distinctModels(
  items: GenerationItem[],
  locale: Locale = "pt-BR",
): Array<{ key: string; label: string }> {
  const byKey = new Map<string, string>();
  for (const item of items) {
    const key = modelKeyOf(item);
    if (!byKey.has(key)) byKey.set(key, item.model);
  }
  return [...byKey.entries()]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => a.label.localeCompare(b.label, locale));
}

/** "YYYY-MM-DD" of a date in the local time zone. */
export function localDayKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Day key shifted by a number of calendar days (local time, DST-safe). */
export function shiftDayKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return localDayKey(new Date(y, m - 1, d + days));
}

/** Inclusive day bounds for a period, or null when the period is unbounded. */
export function periodBounds(
  period: GalleryPeriod,
  now: Date,
  customRange: GalleryDayRange | null,
): GalleryDayRange | null {
  const today = localDayKey(now);
  switch (period) {
    case "all":
      return null;
    case "today":
      return { start: today, end: today };
    case "7d":
      // Seven calendar days, today included.
      return { start: shiftDayKey(today, -6), end: today };
    case "30d":
      return { start: shiftDayKey(today, -29), end: today };
    case "custom": {
      if (!customRange) return null;
      const { start, end } = customRange;
      return start <= end ? { start, end } : { start: end, end: start };
    }
  }
}

/** Parses an ISO timestamp into a local day key, or null when it is not a date. */
function itemDayKey(item: GenerationItem): string | null {
  const date = new Date(item.createdAt);
  return Number.isNaN(date.getTime()) ? null : localDayKey(date);
}

/** Pending and generating items are work in progress: they stay visible under any filter. */
function isInProgress(item: GenerationItem): boolean {
  return Boolean(item.pending) || item.status === "generating";
}

/** Keeps the items that match every active filter, in their original order. */
export function applyGalleryFilters(
  items: GenerationItem[],
  state: GalleryFilterState,
  now: Date,
): GenerationItem[] {
  const bounds = periodBounds(state.period, now, state.customRange);

  return items.filter((item) => {
    if (isInProgress(item)) return true;
    if (state.hideFailed && item.status === "failed") return false;
    if (state.type !== "all" && item.type !== state.type) return false;
    if (state.models.length > 0 && !state.models.includes(modelKeyOf(item))) return false;
    if (bounds) {
      const day = itemDayKey(item);
      if (day === null || day < bounds.start || day > bounds.end) return false;
    }
    if (state.liked && !item.isFavorite) return false;
    if (state.downloaded && !item.isDownloaded) return false;
    if (state.unseen && item.isViewed) return false;
    return true;
  });
}

/** Number of filter facets in use, shown as the badge on the Filtrar button. */
export function activeFilterCount(state: GalleryFilterState): number {
  return [
    state.type !== "all",
    state.models.length > 0,
    state.period !== "all",
    state.hideFailed,
    state.liked,
    state.downloaded,
    state.unseen,
  ].filter(Boolean).length;
}

/** Month name for a 0-based index, in the given locale. */
export function monthName(monthIndex: number, locale: Locale = "pt-BR"): string {
  return galleryFilterMessages[locale].monthNames[monthIndex] ?? "";
}

/**
 * Day of a "YYYY-MM-DD" key, for labels: dd/mm/aaaa, or mm/dd/aaaa in en-US.
 * Locale defaults to pt-BR, the order the existing labels were written in.
 */
export function formatDayKey(key: string, locale: Locale = "pt-BR"): string {
  const [y, m, d] = key.split("-");
  return locale === "en-US" ? `${m}/${d}/${y}` : `${d}/${m}/${y}`;
}

/** dd/mm/aaaa of a "YYYY-MM-DD" day key (pt-BR). */
export function formatDayKeyPt(key: string): string {
  return formatDayKey(key, "pt-BR");
}

/**
 * Display text of a stored createdAt. Filters need the raw ISO timestamp, so the
 * state keeps it and only the screen formats it. Non-date text is shown as it is.
 */
export function formatCreatedAt(iso: string, locale: Locale = "pt-BR"): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString(locale, { dateStyle: "short", timeStyle: "short" });
}
