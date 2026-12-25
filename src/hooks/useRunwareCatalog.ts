"use client";

import { useEffect, useRef, useState } from "react";

import { useLocale } from "@/i18n/client";
import { toUiModel, type UiModel } from "@/lib/runware/model-adapter";
import type { RunwareModel } from "@/types";

const DEBOUNCE_MS = 300;

interface CatalogOptions {
  kind: "image" | "video";
  q: string;
}

interface CatalogResult {
  models: UiModel[];
  loading: boolean;
  error: "unauthenticated" | "unavailable" | null;
}

function isRunwareModel(value: unknown): value is RunwareModel {
  if (typeof value !== "object" || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === "string" &&
    typeof m.air === "string" &&
    typeof m.name === "string" &&
    typeof m.status === "string" &&
    Array.isArray(m.capabilities) &&
    m.capabilities.every((cap) => typeof cap === "string") &&
    (m.outputKind === "image" || m.outputKind === "video" || m.outputKind === "other") &&
    (m.creator === undefined || typeof m.creator === "string")
  );
}

export function useRunwareCatalog({ kind, q }: CatalogOptions): CatalogResult {
  const locale = useLocale();
  const [models, setModels] = useState<UiModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<CatalogResult["error"]>(null);
  const previous = useRef<{ kind: CatalogOptions["kind"]; q: string } | null>(null);

  useEffect(() => {
    const prev = previous.current;
    const trimmed = q.trim();
    const delay =
      prev !== null && prev.kind === kind && prev.q !== trimmed ? DEBOUNCE_MS : 0;
    previous.current = { kind, q: trimmed };

    const controller = new AbortController();
    const query =
      `status=live&kind=${encodeURIComponent(kind)}` +
      (trimmed !== "" ? `&q=${encodeURIComponent(trimmed)}` : "");
    const url = `/api/runware/models?${query}`;

    const load = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setError("unauthenticated");
          return;
        }
        if (!response.ok) {
          setError("unavailable");
          return;
        }

        const payload: unknown = await response.json();
        if (controller.signal.aborted) return;
        const body = payload as Record<string, unknown> | null;
        if (
          body === null ||
          typeof body !== "object" ||
          !Array.isArray(body.models) ||
          typeof body.total !== "number"
        ) {
          setError("unavailable");
          return;
        }

        const received = body.models.filter(isRunwareModel);
        setModels(
          received.flatMap((m) => {
            const ui = toUiModel(m, locale);
            return ui === null ? [] : [ui];
          }),
        );
      } catch {
        if (controller.signal.aborted) return;
        setError("unavailable");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    const timer = setTimeout(() => {
      void load();
    }, delay);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [kind, q, locale]);

  return { models, loading, error };
}
