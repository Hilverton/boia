// Lógica de `update_assets`: favoritar e/ou mover gerações do próprio usuário. Sem `server-only` e
// sem I/O próprio: o banco entra por `AssetUpdateStore`, para o teste rodar em `node --test`.

import { uniqueIds } from "./pure.ts";

export const MISSING_FIELDS_MESSAGE = "Informe isFavorite, projectId ou ambos.";
export const PROJECT_NOT_FOUND_MESSAGE = "Projeto não encontrado.";
export const GENERATION_NOT_FOUND_MESSAGE = "Geração não encontrada.";

/** Campos do projeto que a decisão de mover lê. */
export type ProjectRow = { owner_id: string; hidden: boolean };

/** Campos que `update_assets` escreve. Só os informados entram. */
export type AssetPatch = { isFavorite?: boolean; projectId?: string };

/** Leitura e escrita que `updateAssets` precisa. A implementação real fica em `assets.ts`. */
export interface AssetUpdateStore {
  /** O projeto com este id, ou null se não existe. */
  findProject(projectId: string): Promise<ProjectRow | null>;
  /**
   * Aplica `patch` em uma única escrita às gerações `ids` do usuário e devolve os ids atualizados.
   * Com `visibleOnly`, as gerações ocultas ficam de fora.
   */
  updateGenerations(input: {
    ids: readonly string[];
    userId: string;
    patch: AssetPatch;
    visibleOnly: boolean;
  }): Promise<string[]>;
}

export type AssetUpdateInput = AssetPatch & { userId: string; ids: readonly string[] };

export type AssetUpdateResult = {
  updated: string[];
  notFound: string[];
  isFavorite?: boolean;
  projectId?: string;
};

export type AssetUpdateOutcome =
  | { ok: true; result: AssetUpdateResult }
  | { ok: false; message: string };

/** Destino de mover: o projeto existe, é do próprio usuário e não está oculto. Ser membro não basta. */
export function canMoveInto(project: ProjectRow | null, userId: string): boolean {
  return project !== null && project.owner_id === userId && project.hidden === false;
}

/**
 * Favorita e/ou move as gerações pedidas. Com `projectId`, o destino é conferido antes de qualquer
 * escrita; destino inexistente, oculto ou de outro usuário responde a mesma mensagem, sem escrever.
 * Erro do banco lança: quem chama responde em pt-BR.
 */
export async function updateAssets(
  store: AssetUpdateStore,
  input: AssetUpdateInput,
): Promise<AssetUpdateOutcome> {
  const { userId, ids, isFavorite, projectId } = input;
  if (isFavorite === undefined && projectId === undefined) {
    return { ok: false, message: MISSING_FIELDS_MESSAGE };
  }

  if (projectId !== undefined) {
    const project = await store.findProject(projectId);
    if (!canMoveInto(project, userId)) return { ok: false, message: PROJECT_NOT_FOUND_MESSAGE };
  }

  const wanted = uniqueIds(ids);
  const patch: AssetPatch = {};
  if (isFavorite !== undefined) patch.isFavorite = isFavorite;
  if (projectId !== undefined) patch.projectId = projectId;

  const updated = await store.updateGenerations({
    ids: wanted,
    userId,
    patch,
    visibleOnly: projectId !== undefined,
  });
  if (updated.length === 0) return { ok: false, message: GENERATION_NOT_FOUND_MESSAGE };

  const updatedSet = new Set(updated);
  const result: AssetUpdateResult = {
    updated,
    notFound: wanted.filter((id) => !updatedSet.has(id)),
  };
  if (isFavorite !== undefined) result.isFavorite = isFavorite;
  if (projectId !== undefined) result.projectId = projectId;
  return { ok: true, result };
}
