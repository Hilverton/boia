import assert from "node:assert/strict";
import test from "node:test";

import { ELEMENT_STATUSES } from "./elements.ts";

test("element statuses include both review states", () => {
  assert.deepEqual([...ELEMENT_STATUSES], [
    "Sem status",
    "andamento",
    "aprovado",
    "Precisa de revisão",
    "Rejeitado",
  ]);
});
