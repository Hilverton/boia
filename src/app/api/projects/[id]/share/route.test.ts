import assert from "node:assert/strict";
import test from "node:test";

import { NEXT_HEADERS_STUB, stubModules } from "../../../../../lib/testing/module-stubs.ts";

const PROJECT = "3f2b7c1e-8a4d-4e5f-9b6a-1c2d3e4f5a6b";
const OWNER = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";

const state = globalThis as typeof globalThis & {
  testUser?: { userId: string } | null;
  testRole?: string | null;
  testDeletes?: Record<string, string>[];
};

// Banco falso: a consulta de participação devolve testRole; cada DELETE é registrado.
const ADMIN_STUB = `
export function createAdminClient() {
  return {
    from() {
      const filters = {};
      let deleting = false;
      const query = {
        select: () => query,
        delete: () => { deleting = true; return query; },
        eq: (column, value) => { filters[column] = value; return query; },
        maybeSingle: async () => ({ data: globalThis.testRole ? { role: globalThis.testRole } : null }),
        then: (resolve) => {
          if (deleting) globalThis.testDeletes.push(filters);
          resolve({ error: null });
        },
      };
      return query;
    },
  };
}
`;

stubModules({
  "next/headers": NEXT_HEADERS_STUB,
  "@/lib/supabase/admin": ADMIN_STUB,
  "@/lib/dal": `
    export async function requireUser() { return globalThis.testUser; }
    export async function requireAccess() { return globalThis.testUser; }
  `,
});

const { DELETE } = await import("./route.ts");

async function remove(caller: string, role: string | null, target: string) {
  state.testUser = { userId: caller };
  state.testRole = role;
  state.testDeletes = [];
  const request = new Request(`https://app.test/api/projects/${PROJECT}/share`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ userId: target }),
  });
  const response = await DELETE(request, { params: Promise.resolve({ id: PROJECT }) });
  return { status: response.status, deletes: state.testDeletes };
}

test("DELETE share: membro não remove outro membro nem o dono (403, nada apagado)", async () => {
  for (const target of [OTHER, OWNER]) {
    assert.deepEqual(await remove(MEMBER, "member", target), { status: 403, deletes: [] });
  }
});

test("DELETE share: membro sai do projeto (o próprio userId)", async () => {
  assert.deepEqual(await remove(MEMBER, "member", MEMBER), {
    status: 200,
    deletes: [{ project_id: PROJECT, user_id: MEMBER }],
  });
});

test("DELETE share: o dono remove um membro", async () => {
  assert.deepEqual(await remove(OWNER, "owner", OTHER), {
    status: 200,
    deletes: [{ project_id: PROJECT, user_id: OTHER }],
  });
});

test("DELETE share: quem não participa recebe 404 e nada é apagado", async () => {
  assert.deepEqual(await remove(OTHER, null, OTHER), { status: 404, deletes: [] });
});
