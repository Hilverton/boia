"use client";

import { Play } from "lucide-react";
import React from "react";

import { ProjectGrid } from "@/components/ProjectGrid";
import { useMessages } from "@/i18n/client";
import { homeMessages } from "@/i18n/messages/app-home";
import { cn } from "@/lib/utils";
import { GenerationItem, ProjectItem } from "@/types";

interface HomeViewProps {
  projects: ProjectItem[];
  generations: GenerationItem[];
  loading: boolean;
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
  loading,
  onSelectProject,
  onCreateProject,
  onSelectGeneration,
  children,
}: HomeViewProps) {
  const t = useMessages(homeMessages);
  // Editorial scenes shown while the user has no ready generations yet.
  const heroFallbacks = [
    { src: "/hero/scene-1.svg", alt: t.heroSunset },
    { src: "/hero/scene-2.svg", alt: t.heroNeonCity },
    { src: "/hero/scene-3.svg", alt: t.heroAurora },
  ];
  // The strip shows what the user made last; failures have nothing to show.
  const recent = generations
    .filter((item) => item.status === "ready" && !item.pending)
    .flatMap((item) => {
      const src = item.type === "video" ? item.videoUrl : item.imageUrl;
      return src ? [{ item, src }] : [];
    })
    .slice(0, 3);
  const fallbacks = heroFallbacks.slice(0, Math.max(0, 3 - recent.length));

  return (
    <div className="flex min-w-0 flex-col gap-10">
      {/* Hero strip: always three images above the headline */}
      <div className="flex justify-center pt-2 sm:pt-6">
        {/* The strip clips at the edges instead of pushing the page wide. */}
        <div className="flex max-w-full items-end gap-2 overflow-hidden px-1">
          {recent.map(({ item, src }, index) => {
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
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={src} alt="" className="h-full w-full object-cover" />
                )}
                {item.type === "video" && (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 text-white">
                    <Play size={14} />
                  </span>
                )}
              </button>
            );
          })}
          {fallbacks.map((fallback, fallbackIndex) => {
            const index = recent.length + fallbackIndex;
            const tall = index % 3 === 1;
            return (
              <div
                key={fallback.src}
                className={cn(
                  "relative shrink-0 overflow-hidden rounded-lg border border-[#3A3A3A] bg-[#1C1C1C]",
                  tall ? "h-32 w-28" : "h-28 w-24",
                )}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={fallback.src}
                  alt={fallback.alt}
                  className="h-full w-full object-cover"
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Headline */}
      <div className="text-center">
        <h2 className="text-3xl md:text-4xl font-bold tracking-tight text-[#FFFFFF]">
          {t.headline}
        </h2>
      </div>

      {/* Composer (the studio one, placed in the flow) */}
      <div className="flex justify-center">{children}</div>

      {/* Project shelf */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-[#EDEDED]">
            {t.myProjects}
          </h3>
          {loading ? (
            <span
              aria-hidden="true"
              className="h-3 w-14 animate-pulse rounded bg-[#333333]"
            />
          ) : (
            <span className="text-[11px] text-[#666666]">
              {t.projectCount(projects.length)}
            </span>
          )}
        </div>
        <ProjectGrid
          projects={projects}
          loading={loading}
          onSelectProject={onSelectProject}
          onCreateProject={onCreateProject}
        />
      </section>
    </div>
  );
}
