"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { BillingModal } from "@/components/billing/BillingModal";
import { billingDenialCode, parseBillingStatus, type BillingStatus } from "@/components/billing/billing-state";

type BillingContextValue = {
  /** Estado de GET /api/billing/status, ou null enquanto não carregou (ou se falhou). */
  status: BillingStatus | null;
  /** Abre o modal de planos (entrada do menu, aviso de atraso). */
  openPlans: () => void;
  /** Recebe o corpo de uma resposta com erro; abre o modal se for bloqueio por plano (402). */
  reportDenial: (data: unknown) => void;
};

const BillingContext = createContext<BillingContextValue | null>(null);

export function BillingProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch("/api/billing/status", { cache: "no-store" });
        if (!response.ok) return;
        const parsed = parseBillingStatus(await response.json());
        if (!cancelled && parsed) setStatus(parsed);
      } catch {
        // Sem status: sem entrada de assinatura e sem aviso de atraso. A tela segue normal.
      }
    };
    void load();
    // O checkout abre em outra aba: ao voltar para esta, relê o estado.
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener("focus", load);
      cancelled = true;
    };
  }, []);

  const openPlans = useCallback(() => setOpen(true), []);
  const reportDenial = useCallback((data: unknown) => {
    if (billingDenialCode(data) !== null) setOpen(true);
  }, []);

  const value = useMemo(() => ({ status, openPlans, reportDenial }), [status, openPlans, reportDenial]);

  return (
    <BillingContext.Provider value={value}>
      {children}
      <BillingModal open={open} onOpenChange={setOpen} status={status} />
    </BillingContext.Provider>
  );
}

export function useBilling(): BillingContextValue {
  const value = useContext(BillingContext);
  if (!value) {
    throw new Error("useBilling must be used inside <BillingProvider>");
  }
  return value;
}
