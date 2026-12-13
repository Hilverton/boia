"use client";

import { useEffect, useState } from "react";

import type { RunwareModelSchema } from "@/types";

type SchemaError = "unauthenticated" | "not-found" | "unavailable" | null;

interface SchemaState {
  id: string;
  schema: RunwareModelSchema | null;
  loading: boolean;
  error: SchemaError;
}

interface SchemaResult {
  schema: RunwareModelSchema | null;
  loading: boolean;
  error: SchemaError;
}

/** Successful responses only: unknown ids and failures never create entries. */
const schemaCache = new Map<string, RunwareModelSchema>();

function isRunwareModelSchema(value: unknown): value is RunwareModelSchema {
  if (typeof value !== "object" || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.id === "string" &&
    typeof s.air === "string" &&
    typeof s.name === "string" &&
    (s.pricing === null || typeof s.pricing === "object") &&
    Array.isArray(s.modes) &&
    Array.isArray(s.constraints) &&
    Array.isArray(s.sizes) &&
    Array.isArray(s.properties)
  );
}

export function useRunwareSchema(id: string | null): SchemaResult {
  const [state, setState] = useState<SchemaState | null>(null);

  useEffect(() => {
    if (id === null) return;

    const controller = new AbortController();
    const cached = schemaCache.get(id);
    if (cached !== undefined) {
      void Promise.resolve().then(() => {
        if (controller.signal.aborted) return;
        setState({ id, schema: cached, loading: false, error: null });
      });
      return () => controller.abort();
    }

    const load = async () => {
      try {
        const response = await fetch(`/api/runware/schemas/${encodeURIComponent(id)}`, {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setState({ id, schema: null, loading: false, error: "unauthenticated" });
          return;
        }
        if (response.status === 404) {
          setState({ id, schema: null, loading: false, error: "not-found" });
          return;
        }
        if (!response.ok) {
          setState({ id, schema: null, loading: false, error: "unavailable" });
          return;
        }

        const payload: unknown = await response.json();
        if (controller.signal.aborted) return;
        if (!isRunwareModelSchema(payload)) {
          setState({ id, schema: null, loading: false, error: "unavailable" });
          return;
        }

        schemaCache.set(id, payload);
        setState({ id, schema: payload, loading: false, error: null });
      } catch {
        if (controller.signal.aborted) return;
        setState({ id, schema: null, loading: false, error: "unavailable" });
      }
    };

    void load();
    return () => controller.abort();
  }, [id]);

  if (id === null) {
    return { schema: null, loading: false, error: null };
  }

  const active = state?.id === id ? state : null;
  return {
    schema: active?.schema ?? null,
    loading: active?.loading ?? true,
    error: active?.error ?? null,
  };
}
