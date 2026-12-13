"use client";

import { useCallback, useEffect, useState } from "react";

type AccountState = "loading" | "ready" | "no-key" | "invalid" | "unauthenticated" | "error";

interface AccountResult {
  state: AccountState;
  balance: number | null;
}

const LOADING: AccountResult = { state: "loading", balance: null };

export function useRunwareAccount() {
  const [result, setResult] = useState<AccountResult>(LOADING);
  const [requestId, setRequestId] = useState(0);

  const refresh = useCallback(() => {
    setResult(LOADING);
    setRequestId((n) => n + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();

    const load = async () => {
      try {
        const response = await fetch("/api/runware/account", { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.status === 401) {
          setResult({ state: "unauthenticated", balance: null });
          return;
        }
        if (response.status === 404) {
          setResult({ state: "no-key", balance: null });
          return;
        }
        if (response.status === 422) {
          setResult({ state: "invalid", balance: null });
          return;
        }
        if (!response.ok) {
          setResult({ state: "error", balance: null });
          return;
        }

        const payload: unknown = await response.json();
        if (controller.signal.aborted) return;
        const balance =
          typeof payload === "object" && payload !== null
            ? (payload as Record<string, unknown>).balance
            : undefined;
        if (typeof balance !== "number" || !Number.isFinite(balance)) {
          setResult({ state: "error", balance: null });
          return;
        }

        setResult({ state: "ready", balance });
      } catch {
        if (controller.signal.aborted) return;
        setResult({ state: "error", balance: null });
      }
    };

    void load();
    return () => controller.abort();
  }, [requestId]);

  return { state: result.state, balance: result.balance, refresh };
}
