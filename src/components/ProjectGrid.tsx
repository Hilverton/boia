"use client";

import React from "react";
import Image from "next/image";
import { Folder, Plus, Lock } from "lucide-react";

import { useMessages } from "@/i18n/client";
import { projectGridMessages } from "@/i18n/messages/app-project-grid";
import { ProjectItem } from "@/types";

interface ProjectGridProps {
  projects: ProjectItem[];
  loading?: boolean;
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
}

/**
 * The project shelf of the home page: a card per project, showing its cover.
 * The first tile is the "create" shortcut, as in the reference layout.
 */
export function ProjectGrid({
  projects,
  loading = false,
  onSelectProject,
  onCreateProject,
}: ProjectGridProps) {
  const t = useMessages(projectGridMessages);
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      <button
        type="button"
        onClick={onCreateProject}
        className="group relative flex aspect-[4/3] flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed border-[#4A4A4A] bg-[#242424]/60 text-[#8F8F8F] transition-colors hover:border-[#3ECF8E]/60 hover:text-white cursor-pointer"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[#4A4A4A] bg-[#242424] transition-colors group-hover:border-[#3ECF8E]/50 group-hover:bg-[#3ECF8E]/10">
          <Plus size={16} className="text-[#3ECF8E]" />
        </span>
        <span className="text-[11px] font-medium">{t.createNew}</span>
      </button>

      {loading &&
        Array.from({ length: 4 }).map((_, index) => (
          <div
            key={`project-skeleton-${index}`}
            aria-hidden="true"
            className="flex aspect-[4/3] animate-pulse flex-col overflow-hidden rounded-2xl border border-[#3A3A3A] bg-[#2E2E2E]"
          >
            <div className="min-h-0 flex-1 w-full bg-[#1C1C1C]" />
            <div className="flex items-center px-2.5 py-2">
              <div className="h-3 w-2/3 rounded bg-[#3A3A3A]" />
            </div>
          </div>
        ))}

      {!loading &&
        projects.map((project) => (
          <button
            key={project.id}
            type="button"
            onClick={() => onSelectProject(project.id)}
            className="group relative flex aspect-[4/3] flex-col overflow-hidden rounded-2xl border border-[#3A3A3A] bg-[#2E2E2E] text-left transition-all hover:border-[#4A4A4A] hover:bg-[#242424] cursor-pointer"
          >
            <div className="relative flex-1 w-full overflow-hidden bg-[#1C1C1C]">
              {project.coverUrl ? (
                <Image
                  src={project.coverUrl}
                  alt=""
                  fill
                  preload
                  sizes="(max-width: 640px) 100vw, 50vw"
                  className="object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center">
                  <Folder size={22} className="text-[#4A4A4A]" />
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-[#1C1C1C] via-transparent to-transparent opacity-70" />
              {project.pinned && (
                <span
                  title={t.pinnedProject}
                  className="absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#1C1C1C]/80 text-[#3ECF8E]"
                >
                  <Lock size={10} className="rotate-45" />
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 px-2.5 py-2">
              <span className="truncate text-[11px] font-medium text-[#EDEDED]">{project.name}</span>
              {project.isPrivate && (
                <Lock size={10} className="shrink-0 text-[#666666]" aria-label={t.privateProject} />
              )}
            </div>
          </button>
        ))}
    </div>
  );
}
