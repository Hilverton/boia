// Exclusão de elemento: `delete_element` no MCP e DELETE de `/api/elements/[id]`. A linha vai antes
// dos objetos: se o banco falha, nada se perde; se o Storage falha depois, o elemento já saiu e o
// erro só é registrado. Decisão pura + store injetável. Sem `server-only`.

import type { ElementImageRow, ElementRow } from "../../elements.ts";
import { logError } from "../../safe-log.ts";

import type { ElementStore } from "./element-store.ts";

export type ElementDeleteError =
  | { code: "not-found" }
  | { code: "confirm-mismatch" }
  | { code: "failed" };

export type ElementDeleteOutcome = { ok: true; id: string } | { ok: false; error: ElementDeleteError };

/**
 * Confere o identificador digitado para excluir. Aceita com ou sem `@` na frente, e a comparação
 * é exata: maiúsculas e espaços contam.
 */
export function confirmsHandle(handle: string, typed: string): boolean {
  const bare = typed.startsWith("@") ? typed.slice(1) : typed;
  return bare === handle;
}

/**
 * Exclui o elemento do dono. Com `confirmHandle`, a exclusão só acontece se ele conferir; sem ele
 * (rota web), a exclusão segue direto, como antes.
 */
export async function deleteElement(
  deps: { store: ElementStore },
  userId: string,
  id: string,
  confirmHandle?: string,
): Promise<ElementDeleteOutcome> {
  const { store } = deps;
  const fail = (error: ElementDeleteError): ElementDeleteOutcome => ({ ok: false, error });

  let found: ElementRow | null;
  try {
    found = await store.findOwned(userId, id);
  } catch (error) {
    logError("elements: delete lookup failed", error);
    return fail({ code: "failed" });
  }
  if (!found) return fail({ code: "not-found" });

  if (confirmHandle !== undefined && !confirmsHandle(found.handle, confirmHandle)) {
    return fail({ code: "confirm-mismatch" });
  }

  let images: ElementImageRow[];
  try {
    images = await store.listImages([id]);
  } catch (error) {
    logError("elements: delete images lookup failed", error);
    return fail({ code: "failed" });
  }

  try {
    await store.deleteRow(userId, id);
  } catch (error) {
    logError("elements: delete failed", error);
    return fail({ code: "failed" });
  }

  try {
    await store.removeObjects(
      userId,
      images.map((image) => image.storage_path),
    );
  } catch (error) {
    logError("elements: delete objects failed", error);
  }

  return { ok: true, id };
}
