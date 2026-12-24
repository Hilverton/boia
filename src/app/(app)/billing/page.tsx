import { Suspense } from "react";

import { BillingHistory, BillingHistorySkeleton } from "@/components/billing/BillingHistory";

export default function BillingPage() {
  // Sessão, idioma e faturas são da requisição: ficam atrás do Suspense para o shell prerenderizar.
  return (
    <Suspense fallback={<BillingHistorySkeleton />}>
      <BillingHistory />
    </Suspense>
  );
}
