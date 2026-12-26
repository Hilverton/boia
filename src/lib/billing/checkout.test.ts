import assert from "node:assert/strict";
import test from "node:test";

import { buildCheckoutParams, returnUrl } from "./checkout.ts";

const USER = "11111111-1111-4111-8111-111111111111";
const ORIGIN = "https://boia.exemplo.test";
const BASE = { priceId: "price_essencial", userId: USER, origin: ORIGIN };

test("checkout: assinatura, só cartão, uma linha de preço, id do usuário nos dois lugares", () => {
  const params = buildCheckoutParams({ ...BASE, customerId: "cus_1" });

  assert.equal(params.mode, "subscription");
  assert.deepEqual(params.allowed_payment_method_types, ["card"]);
  assert.equal("payment_method_types" in params, false);
  assert.deepEqual(params.line_items, [{ price: "price_essencial", quantity: 1 }]);
  assert.equal(params.client_reference_id, USER);
  assert.deepEqual(params.subscription_data, { metadata: { user_id: USER } });
});

test("checkout: URLs de retorno saem da origem de SITE_URL", () => {
  const params = buildCheckoutParams({ ...BASE, customerId: "cus_1" });
  assert.equal(params.success_url, `${ORIGIN}/app`);
  assert.equal(params.cancel_url, `${ORIGIN}/app`);
  assert.equal(returnUrl(ORIGIN), `${ORIGIN}/app`);
});

test("checkout: sempre leva o cliente resolvido e nunca customer_email", () => {
  const params = buildCheckoutParams({ ...BASE, customerId: "cus_1" });
  assert.equal(params.customer, "cus_1");
  assert.equal("customer_email" in params, false);
});
