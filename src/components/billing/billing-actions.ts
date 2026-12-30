// Fluxo de checkout e de portal do Stripe: abre a página em nova aba. Sem React: as dependências
// de navegador entram por parâmetro, então a ordem das chamadas pode ser testada.

import { billingErrorText, parseBillingUrl } from "./billing-state.ts";

/** Resposta de uma chamada POST da cobrança: `ok` vem do status HTTP; `data` é o JSON (ou null). */
export type BillingResponse = { ok: boolean; data: unknown };

/** Aba aberta com window.open("", "_blank"): só o que o fluxo usa. */
export type BillingTab = {
  opener: unknown;
  location: { href: string };
  close: () => void;
};

/** POST JSON na mesma origem. Falha de rede lança; resposta sem JSON vira `data: null`. */
export async function postBilling(path: string, body?: unknown): Promise<BillingResponse> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const data: unknown = await response.json().catch(() => null);
  return { ok: response.ok, data };
}

/**
 * Abre a página do Stripe retornada por `send`. A aba é aberta antes do pedido (dentro do clique),
 * senão o navegador bloqueia o pop-up. Com aba aberta: opener = null e location = url.
 * Sem aba (pop-up bloqueado): navega a página atual. Erro: fecha a aba e devolve a mensagem.
 * Devolve null em sucesso, ou o texto do erro para mostrar com role="alert".
 */
export async function openBillingPage({
  send,
  openTab,
  assignCurrentTab,
  fallbackError,
}: {
  send: () => Promise<BillingResponse>;
  openTab: () => BillingTab | null;
  assignCurrentTab: (url: string) => void;
  fallbackError: string;
}): Promise<string | null> {
  const tab = openTab();
  if (tab) tab.opener = null;

  let response: BillingResponse;
  try {
    response = await send();
  } catch {
    tab?.close();
    return fallbackError;
  }

  if (!response.ok) {
    tab?.close();
    return billingErrorText(response.data, fallbackError);
  }

  const url = parseBillingUrl(response.data);
  if (url === null) {
    tab?.close();
    return fallbackError;
  }

  if (tab) {
    tab.location.href = url;
  } else {
    assignCurrentTab(url);
  }
  return null;
}
