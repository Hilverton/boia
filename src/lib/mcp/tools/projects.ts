import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import * as z from "zod";

import { logError } from "../../safe-log.ts";
import type { McpContext } from "../types.ts";

import { errorResult, MCP_LINK_TTL_S, okResult, READ_ONLY, WRITE } from "./_shared.ts";

/** Ferramentas de projetos: `list_projects` e `create_project`. Lógica de `src/app/api/projects/route.ts`. */
export function registerProjectTools(server: McpServer, ctx: McpContext): void {
  server.registerTool(
    "list_projects",
    {
      title: "Listar projetos",
      description:
        "Lista os projetos do usuário e os que foram compartilhados com ele. Garante o projeto padrão.",
      annotations: READ_ONLY,
    },
    async () => {
      const { ensureDefaultProject, signPaths, toProjectItem } = await import(
        "../../generations.ts"
      );
      const { createAdminClient } = await import("../../supabase/admin.ts");
      try {
        await ensureDefaultProject(ctx.userId);

        // Ids dos projetos em que o usuário é membro mas não é dono.
        const { data: memberRows, error: memberError } = await createAdminClient()
          .from("project_members")
          .select("project_id")
          .eq("user_id", ctx.userId);
        if (memberError) logError("mcp list_projects: shared lookup failed", memberError);
        const memberProjects = (memberRows ?? [])
          .map((row) => row.project_id)
          .filter((id): id is string => typeof id === "string");

        let query = createAdminClient()
          .from("project_summaries")
          .select(
            "id, name, is_private, pinned, archived, owner_id, created_at, updated_at, generation_count, effective_cover_path",
          )
          .eq("hidden", false)
          .eq("archived", false);

        if (memberProjects.length > 0) {
          query = query.or(`owner_id.eq.${ctx.userId},id.in.(${memberProjects.join(",")})`);
        } else {
          query = query.eq("owner_id", ctx.userId);
        }

        const { data, error } = await query
          .order("pinned", { ascending: false })
          .order("updated_at", { ascending: false });
        if (error) throw error;

        const rows = (data ?? []).filter(
          (row): row is typeof row & { id: string; name: string; is_private: boolean } =>
            !!row.id && row.name !== null && row.is_private !== null,
        );
        const coverPaths = rows
          .map((row) => row.effective_cover_path)
          .filter((path): path is string => typeof path === "string" && path.length > 0);
        const covers = await signPaths(ctx.userId, coverPaths, MCP_LINK_TTL_S);

        const projects = rows.map((row) =>
          toProjectItem(
            row,
            row.effective_cover_path ? covers.get(row.effective_cover_path) : undefined,
          ),
        );
        return okResult({ projects });
      } catch (error) {
        logError("mcp list_projects: load failed", error);
        return errorResult("Não foi possível carregar os projetos.");
      }
    },
  );

  server.registerTool(
    "create_project",
    {
      title: "Criar projeto",
      description: "Cria um projeto em nome do usuário autenticado.",
      inputSchema: {
        name: z.string().trim().min(1).max(120),
        isPrivate: z.boolean(),
      },
      annotations: WRITE,
    },
    async ({ name, isPrivate }) => {
      const { toProjectItem } = await import("../../generations.ts");
      const { createAdminClient } = await import("../../supabase/admin.ts");
      const { data, error } = await createAdminClient()
        .from("projects")
        .insert({ owner_id: ctx.userId, name, is_private: isPrivate })
        .select("id, name, is_private, created_at, updated_at")
        .single();

      if (error || !data) {
        logError("mcp create_project: create failed", error);
        return errorResult("Não foi possível criar o projeto.");
      }
      return okResult({ project: toProjectItem({ ...data, generation_count: 0 }) });
    },
  );
}
