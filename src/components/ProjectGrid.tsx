"use client";

import React from "react";
import { Folder, Plus, Lock } from "lucide-react";

import { ProjectItem } from "@/types";

interface ProjectGridProps {
  projects: ProjectItem[];
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
}

/**
 * The project shelf of the home page: a card per project, showing its cover.
 * The first tile is the "create" shortcut, as in the reference layout.
 */
export function ProjectGrid({ projects, onSelectProject, onCreateProject }: ProjectGridProps) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      <button
        type="button"
        onClick={onCreateProject}
        className="group relative flex aspect-[4/3] flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border border-dashed border-[#283456] bg-[#0A1022]/60 text-[#97A1BC] transition-colors hover:border-[#FF5500]/60 hover:text-white cursor-pointer"
      >
        <span className="flex h-9 w-9 items-center justify-center rounded-full border border-[#283456] bg-[#111A31] transition-colors group-hover:border-[#FF5500]/50 group-hover:bg-[#FF5500]/10">
          <Plus size={16} className="text-[#FF5500]" />
        </span>
        <span className="text-[11px] font-medium">Criar novo projeto</span>
      </button>

      {projects.map((project) => (
        <button
          key={project.id}
          type="button"
          onClick={() => onSelectProject(project.id)}
          className="group relative flex aspect-[4/3] flex-col overflow-hidden rounded-2xl border border-[#1B2540] bg-[#0F172C] text-left transition-all hover:border-[#283456] hover:bg-[#111A31] cursor-pointer"
        >
          <div className="relative flex-1 w-full overflow-hidden bg-[#060A16]">
            {project.coverUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={project.coverUrl}
                alt=""
                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center">
                <Folder size={22} className="text-[#283456]" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#060A16] via-transparent to-transparent opacity-70" />
            {project.pinned && (
              <span
                title="Projeto fixado"
                className="absolute left-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-[#060A16]/80 text-[#FF5500]"
              >
                <Lock size={10} className="rotate-45" />
              </span>
            )}
          </div>

          <div className="flex items-center justify-between gap-2 px-2.5 py-2">
            <span className="truncate text-[11px] font-medium text-[#EDF1FA]">{project.name}</span>
            {project.isPrivate && (
              <Lock size={10} className="shrink-0 text-[#66708E]" aria-label="Projeto privado" />
            )}
          </div>
        </button>
      ))}
    </div>
  );
}
