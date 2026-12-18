"use client";

import { Play } from "lucide-react";
import Image from "next/image";
import React from "react";

import { ProjectGrid } from "@/components/ProjectGrid";
import { cn } from "@/lib/utils";
import { GenerationItem, ProjectItem } from "@/types";

interface HomeViewProps {
  projects: ProjectItem[];
  generations: GenerationItem[];
  onSelectProject: (id: string) => void;
  onCreateProject: () => void;
  onSelectGeneration: (item: GenerationItem) => void;
  children?: React.ReactNode;
}

/**
 * The home page: a strip of the latest generations, the headline, the composer
 * and the project shelf. The composer is passed in so the home page keeps the
 * same generation flow as the studio.
 */
export function HomeView({
  projects,
  generations,
  onSelectProject,
  onCreateProject,
  onSelectGeneration,
  children,
}: HomeViewProps) {
  // The strip shows what the user made last; failures have nothing to show.
  const recent = generations
    .filter((item) => item.status === "ready" && !item.pending)
    .slice(0, 12);

  return (
    <div className="flex min-w-0 flex-col gap-10">
      {/* Recent strip */}
      {recent.length > 0 && (
        <div className="flex justify-center pt-24 sm:pt-40 md:pt-20">
          {/* The strip clips at the edges instead of pushing the page wide. */}
          <div className="flex max-w-full items-end gap-2 overflow-hidden px-1">
            {recent.map((item, index) => {
              const src = item.type === "video" ? item.videoUrl : item.imageUrl;
              if (!src) return null;
              // The middle of the strip is the one the eye lands on.
              const tall = index % 3 === 1;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectGeneration(item)}
                  title={item.prompt}
                  className={cn(
                    "group relative shrink-0 overflow-hidden rounded-lg border border-[#3A3A3A] bg-[#1C1C1C] transition-all hover:border-[#3ECF8E]/50 cursor-pointer",
                    tall ? "h-32 w-28" : "h-28 w-24",
                  )}
                >
                  {item.type === "video" ? (
                    <video
                      src={src}
                      muted
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <Image
                      src={src}
                      alt=""
                      fill
                      quality={100}
                      sizes="120px"
                      className="object-cover"
                    />
                  )}
                  {item.type === "video" && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                      <Play size={14} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Headline */}
      <div className="-mt-6 text-center">
        <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-[#FFFFFF]">
          Dê vida às suas histórias
        </h2>
      </div>

      {/* Composer (the studio one, placed in the flow) */}
      <div className="flex justify-center">{children}</div>

      {/* Project shelf */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#EDEDED]">
            Meus projetos
          </h3>
          <span className="text-[11px] text-[#666666]">
            {projects.length} {projects.length === 1 ? "projeto" : "projetos"}
          </span>
        </div>
        <ProjectGrid
          projects={projects}
          onSelectProject={onSelectProject}
          onCreateProject={onCreateProject}
        />
      </section>
    </div>
  );
}
