import assert from "node:assert/strict";
import test from "node:test";

import { openBillingPage, type BillingTab } from "./billing-actions.ts";

const FALLBACK = "reserva";
const URL_OK = "https://checkout.stripe.test/c/pay/cs_test_1";

/** Aba falsa: o registro das chamadas fica em `log`, na ordem em que acontecem. */
function fakeTab(log: string[]): BillingTab & { closed: boolean } {
  let href = "about:blank";
  const tab: BillingTab & { closed: boolean } = {
    opener: "window-opener",
    closed: false,
    location: {
      get href() {
        return href;
      },
      set href(value: string) {
        href = value;
        log.push(`navigate ${value} opener=${String(tab.opener)}`);
      },
    },
    close() {
      tab.closed = true;
      log.push("close");
    },
  };
  return tab;
}

test("openBillingPage: abre a aba antes do pedido, zera opener e só então navega para a URL", async () => {
  const log: string[] = [];
  const tab = fakeTab(log);
  const error = await openBillingPage({
    openTab: () => {
      log.push("open");
      return tab;
    },
    send: async () => {
      log.push(`send opener=${String(tab.opener)}`);
      return { ok: true, data: { url: URL_OK } };
    },
    assignCurrentTab: (url) => log.push(`assign ${url}`),
    fallbackError: FALLBACK,
  });
  assert.equal(error, null);
  assert.deepEqual(log, ["open", "send opener=null", `navigate ${URL_OK} opener=null`]);
  assert.equal(tab.closed, false);
});

test("openBillingPage: sem aba (pop-up bloqueado) navega a página atual para a URL", async () => {
  const log: string[] = [];
  const error = await openBillingPage({
    openTab: () => null,
    send: async () => {
      log.push("send");
      return { ok: true, data: { url: URL_OK } };
    },
    assignCurrentTab: (url) => log.push(`assign ${url}`),
    fallbackError: FALLBACK,
  });
  assert.equal(error, null);
  assert.deepEqual(log, ["send", `assign ${URL_OK}`]);
});

test("openBillingPage: erro do servidor fecha a aba e devolve a mensagem dele", async () => {
  const log: string[] = [];
  const tab = fakeTab(log);
  const error = await openBillingPage({
    openTab: () => tab,
    send: async () => ({ ok: false, data: { error: "Você já tem uma assinatura.", code: "already_subscribed" } }),
    assignCurrentTab: (url) => log.push(`assign ${url}`),
    fallbackError: FALLBACK,
  });
  assert.equal(error, "Você já tem uma assinatura.");
  assert.equal(tab.closed, true);
  assert.deepEqual(log, ["close"]);
});

test("openBillingPage: erro sem mensagem útil usa a reserva, sempre fechando a aba", async () => {
  const bodies: unknown[] = [null, {}, { error: "   " }, { error: 500 }, "texto"];
  for (const data of bodies) {
    const log: string[] = [];
    const tab = fakeTab(log);
    const error = await openBillingPage({
      openTab: () => tab,
      send: async () => ({ ok: false, data }),
      assignCurrentTab: (url) => log.push(`assign ${url}`),
      fallbackError: FALLBACK,
    });
    assert.equal(error, FALLBACK, JSON.stringify(data));
    assert.equal(tab.closed, true, JSON.stringify(data));
    assert.deepEqual(log, ["close"], JSON.stringify(data));
  }
});

test("openBillingPage: resposta 200 com URL que não é https é recusada, com ou sem aba", async () => {
  const hostile: unknown[] = [
    { url: "http://pay.test/x" },
    { url: "javascript:alert(1)" },
    { url: "data:text/html,oi" },
    { url: "" },
    { url: "pay.test/x" },
    { url: 42 },
    {},
    null,
  ];
  for (const data of hostile) {
    for (const withTab of [true, false]) {
      const log: string[] = [];
      const tab = fakeTab(log);
      const error = await openBillingPage({
        openTab: () => (withTab ? tab : null),
        send: async () => ({ ok: true, data }),
        assignCurrentTab: (url) => log.push(`assign ${url}`),
        fallbackError: FALLBACK,
      });
      const label = `${JSON.stringify(data)} tab=${withTab}`;
      assert.equal(error, FALLBACK, label);
      assert.deepEqual(log, withTab ? ["close"] : [], label);
      assert.equal(tab.closed, withTab, label);
    }
  }
});

test("openBillingPage: falha de rede fecha a aba e devolve a reserva", async () => {
  const log: string[] = [];
  const tab = fakeTab(log);
  const error = await openBillingPage({
    openTab: () => tab,
    send: () => Promise.reject(new TypeError("fetch failed")),
    assignCurrentTab: (url) => log.push(`assign ${url}`),
    fallbackError: FALLBACK,
  });
  assert.equal(error, FALLBACK);
  assert.equal(tab.closed, true);
  assert.deepEqual(log, ["close"]);
});
