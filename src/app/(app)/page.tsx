"use client";

import React, { useEffect, useState } from "react";
import { Sidebar, NavTab } from "@/components/Sidebar";
import { PromptComposer } from "@/components/PromptComposer";
import { MediaGallery } from "@/components/MediaGallery";
import { ImageDetailModal } from "@/components/ImageDetailModal";
import { RunwareConfigModal } from "@/components/RunwareConfigModal";
import { HelpPricingView } from "@/components/HelpPricingView";
import { NewProjectModal } from "@/components/NewProjectModal";
import { DeniedModal } from "@/components/DeniedModal";
import { ElementsView } from "@/components/ElementsView";
import { CreateElementModal } from "@/components/CreateElementModal";
import { useRunwareAccount } from "@/hooks/useRunwareAccount";
import { type UiModel } from "@/lib/runware/model-adapter";
import { suggestElementDescription, suggestElementName } from "@/lib/element-seed";
import {
  AspectRatio,
  ElementTag,
  GenerationItem,
  ModelMode,
  ModelQuality,
  ProjectItem,
} from "@/types";
import {
  Sparkles,
  Key,
  Folder,
  Lock,
  Globe,
  X,
  Plus,
  ArrowLeft,
  ChevronRight,
} from "lucide-react";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function formatCreatedAt(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export default function Home() {
  const [activeTab, setActiveTab] = useState<NavTab>("studio");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [isDeniedModalOpen, setIsDeniedModalOpen] = useState(false);
  const [savingsBannerVisible, setSavingsBannerVisible] = useState(true);

  // Projects & Elements state
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [elements, setElements] = useState<ElementTag[]>([]);
  const [pendingMention, setPendingMention] = useState<string | null>(null);
  const [elementSeed, setElementSeed] = useState<{
    imageUrl: string;
    name: string;
    description: string;
  } | null>(null);

  // Runware state
  const account = useRunwareAccount();

  // Studio state
  const [mode, setMode] = useState<ModelMode>("image");
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>("1:1");
  const [quality, setQuality] = useState<ModelQuality>("1K");
  const [batchCount, setBatchCount] = useState<number>(1);
  const [generations, setGenerations] = useState<GenerationItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<GenerationItem | null>(null);

  // Projects and generations come from the server (the default project is created on first load).
  useEffect(() => {
    let cancelled = false;

    async function loadData() {
      try {
        const [projectsRes, generationsRes, elementsRes] = await Promise.all([
          fetch("/api/projects", { cache: "no-store" }),
          fetch("/api/generations", { cache: "no-store" }),
          fetch("/api/elements", { cache: "no-store" }),
        ]);
        if (cancelled) return;
        if (elementsRes.ok) {
          const data = (await elementsRes.json()) as { elements?: ElementTag[] };
          if (!cancelled && Array.isArray(data.elements)) setElements(data.elements);
        }
        if (projectsRes.ok) {
          const data = (await projectsRes.json()) as { projects?: ProjectItem[] };
          if (!cancelled && Array.isArray(data.projects)) setProjects(data.projects);
        }
        if (generationsRes.ok) {
          const data = (await generationsRes.json()) as { generations?: GenerationItem[] };
          if (!cancelled && Array.isArray(data.generations)) {
            setGenerations(
              data.generations.map((g) => ({ ...g, createdAt: formatCreatedAt(g.createdAt) })),
            );
          }
        }
      } catch {
        // Offline or unauthenticated: the lists stay empty.
      }
    }

    void loadData();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleTabChange = (tab: NavTab) => {
    if (tab === "denied") {
      setIsDeniedModalOpen(true);
      return;
    }
    setActiveTab(tab);
  };

  const handleSelectProject = (id: string | null) => {
    setActiveProjectId(id);
    setActiveTab("studio");
  };

  const handleCreateProject = async (name: string, isPrivate: boolean) => {
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, isPrivate }),
      });
      const data = (await response.json().catch(() => null)) as {
        project?: ProjectItem;
      } | null;
      if (!response.ok || !data?.project) {
        setGenerateError("Não foi possível criar o projeto.");
        return;
      }
      const created = data.project;
      setProjects((prev) => [created, ...prev]);
      setActiveProjectId(created.id);
      setActiveTab("studio");
    } catch {
      setGenerateError("Não foi possível criar o projeto.");
    }
  };

  const reloadProjects = async () => {
    try {
      const response = await fetch("/api/projects", { cache: "no-store" });
      if (!response.ok) return;
      const data = (await response.json()) as { projects?: ProjectItem[] };
      if (Array.isArray(data.projects)) setProjects(data.projects);
    } catch {
      // Offline: the list stays as it is.
    }
  };

  const handleRenameProject = async (id: string, newName: string) => {
    const previous = projects.find((p) => p.id === id)?.name;
    setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, name: newName } : p)));
    try {
      const response = await fetch(`/api/projects/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name: newName }),
      });
      if (response.ok) return;
    } catch {
      // Falls through to the rollback below.
    }
    if (previous !== undefined) {
      setProjects((prev) => prev.map((p) => (p.id === id ? { ...p, name: previous } : p)));
    }
    setGenerateError("Não foi possível renomear o projeto.");
  };

  const handleDeleteProject = async (id: string) => {
    try {
      const response = await fetch(`/api/projects/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setGenerateError("Não foi possível excluir o projeto.");
        return;
      }
    } catch {
      setGenerateError("Não foi possível excluir o projeto.");
      return;
    }
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) setActiveProjectId(null);
    // The server recreates a default project when none is left.
    if (projects.every((p) => p.id === id)) void reloadProjects();
  };

  // Elements are saved on the server. Images picked in the browser are data URLs ("new");
  // images that already live in the Storage come back as signed URLs with a UUID id ("kept").
  const splitElementImages = (elem: ElementTag) => {
    const images = elem.images ?? [];
    return {
      newImages: images.filter((img) => img.original.startsWith("data:")).map((img) => img.original),
      keepImageIds: images.filter((img) => UUID_PATTERN.test(img.id)).map((img) => img.id),
    };
  };

  const saveElement = async (
    elem: ElementTag,
    method: "POST" | "PATCH",
  ): Promise<{ element: ElementTag } | { error: string }> => {
    const { newImages, keepImageIds } = splitElementImages(elem);
    const body = {
      name: elem.name,
      version: elem.version,
      handle: elem.handle,
      kind: elem.kind,
      status: elem.status || "Sem status",
      description: method === "PATCH" ? (elem.description ?? null) : elem.description,
      images: newImages,
      ...(method === "PATCH" ? { keepImageIds } : {}),
    };
    try {
      const response = await fetch(method === "POST" ? "/api/elements" : `/api/elements/${elem.id}`, {
        method,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await response.json().catch(() => null)) as {
        element?: ElementTag;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.element) {
        return {
          error: typeof data?.error === "string" ? data.error : "Não foi possível salvar o elemento.",
        };
      }
      return { element: data.element };
    } catch {
      return { error: "Não foi possível salvar o elemento." };
    }
  };

  const handleCreateElement = async (elemData: ElementTag): Promise<string | null> => {
    const result = await saveElement(elemData, "POST");
    if ("error" in result) return result.error;
    setElements((prev) => [result.element, ...prev]);
    return null;
  };

  const handleUpdateElement = async (updated: ElementTag): Promise<string | null> => {
    const result = await saveElement(updated, "PATCH");
    if ("error" in result) return result.error;
    setElements((prev) => prev.map((el) => (el.id === result.element.id ? result.element : el)));
    return null;
  };

  const handleMakeElement = (item: GenerationItem) => {
    setElementSeed({
      imageUrl: item.imageUrl,
      name: suggestElementName(item.prompt),
      description: suggestElementDescription(item.prompt),
    });
  };

  const handleDeleteElement = async (id: string) => {
    try {
      const response = await fetch(`/api/elements/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setGenerateError("Não foi possível excluir o elemento.");
        return;
      }
    } catch {
      setGenerateError("Não foi possível excluir o elemento.");
      return;
    }
    setElements((prev) => prev.filter((el) => el.id !== id));
  };

  const handleUseElement = (triggerTag: string) => {
    setActiveTab("studio");
    setPendingMention(triggerTag);
  };

  const currentProject = projects.find((p) => p.id === activeProjectId);

  // Filter generations based on active context
  const currentProjectGenerations = activeProjectId
    ? generations.filter((g) => g.projectId === activeProjectId)
    : generations;

  // Real image generation through the server route (the key never reaches the browser).
  const generateImage = async (
    promptText: string,
    model: UiModel,
    aspect: AspectRatio,
    selectedQuality: ModelQuality,
    count: number,
    targetProjectId: string,
  ) => {
    try {
      const response = await fetch("/api/runware/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          modelId: model.id,
          prompt: promptText,
          aspectRatio: aspect,
          quality: selectedQuality,
          count,
          projectId: targetProjectId,
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        error?: unknown;
        detail?: unknown;
        items?: Array<{
          id: string;
          imageUrl: string;
          seed: number | null;
          cost: number | null;
          width: number;
          height: number;
        }>;
      } | null;

      if (!response.ok || !data || !Array.isArray(data.items)) {
        const base =
          typeof data?.error === "string" ? data.error : "Não foi possível gerar a imagem.";
        const detail = typeof data?.detail === "string" && data.detail ? ` ${data.detail}` : "";
        setGenerateError(`${base}${detail}`);
        return;
      }

      const newItems: GenerationItem[] = data.items.map((item) => ({
        id: item.id,
        prompt: promptText,
        model: model.name,
        modelKey: model.id,
        air: model.air,
        aspectRatio: aspect,
        quality: selectedQuality,
        imageUrl: item.imageUrl,
        status: "ready",
        cost: item.cost ?? 0,
        createdAt: "Agora mesmo",
        dimensions: `${item.width}x${item.height}`,
        seed: item.seed ?? 0,
        isFavorite: false,
        type: "image",
        projectId: targetProjectId,
      }));

      setGenerations((prev) => [...newItems, ...prev]);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === targetProjectId
            ? {
                ...p,
                itemsCount: p.itemsCount + newItems.length,
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      );
      account.refresh();
    } catch {
      setGenerateError("Não foi possível gerar a imagem.");
    } finally {
      setIsGenerating(false);
    }
  };

  // Real video generation: the server starts an async task and saves a "generating" row;
  // the polling effect below follows it until it is ready, failed or cancelled.
  const generateVideo = async (
    promptText: string,
    model: UiModel,
    aspect: AspectRatio,
    video: { duration?: number; resolution?: string },
    targetProjectId: string,
  ) => {
    try {
      const response = await fetch("/api/runware/video", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          modelId: model.id,
          prompt: promptText,
          projectId: targetProjectId,
          aspectRatio: aspect,
          ...(video.duration !== undefined ? { duration: video.duration } : {}),
          ...(video.resolution ? { resolution: video.resolution } : {}),
        }),
      });
      const data = (await response.json().catch(() => null)) as {
        error?: unknown;
        detail?: unknown;
        generation?: GenerationItem;
      } | null;

      if (!response.ok || !data?.generation) {
        const base =
          typeof data?.error === "string" ? data.error : "Não foi possível gerar o vídeo.";
        const detail = typeof data?.detail === "string" && data.detail ? ` ${data.detail}` : "";
        setGenerateError(`${base}${detail}`);
        return;
      }

      const created = {
        ...data.generation,
        createdAt: formatCreatedAt(data.generation.createdAt),
      };
      setGenerations((prev) => [created, ...prev]);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === targetProjectId
            ? { ...p, itemsCount: p.itemsCount + 1, updatedAt: new Date().toISOString() }
            : p,
        ),
      );
    } catch {
      setGenerateError("Não foi possível gerar o vídeo.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCancelGeneration = async (id: string) => {
    try {
      const response = await fetch(`/api/generations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cancel: true }),
      });
      if (!response.ok) {
        setGenerateError("Não foi possível cancelar a geração.");
        return;
      }
      setGenerations((prev) =>
        prev.map((g) =>
          g.id === id && g.status === "generating"
            ? { ...g, status: "failed", error: "Geração cancelada." }
            : g,
        ),
      );
    } catch {
      setGenerateError("Não foi possível cancelar a geração.");
    }
  };

  // Follow pending videos. The effect depends on the pending ids only, so it restarts when the
  // set changes; each tick asks the server (which asks Runware) about each pending video.
  const pendingVideoKey = generations
    .filter((g) => g.type === "video" && g.status === "generating" && UUID_PATTERN.test(g.id))
    .map((g) => g.id)
    .sort()
    .join(",");

  useEffect(() => {
    if (!pendingVideoKey) return;
    const ids = pendingVideoKey.split(",");
    let stopped = false;

    async function pollOnce() {
      for (const id of ids) {
        if (stopped) return;
        try {
          const response = await fetch(`/api/generations/${id}`, { cache: "no-store" });
          if (!response.ok || stopped) continue;
          const data = (await response.json()) as { generation?: GenerationItem };
          const next = data.generation;
          if (!next || stopped) continue;
          setGenerations((prev) =>
            prev.map((g) =>
              g.id === id && g.status === "generating"
                ? { ...next, createdAt: formatCreatedAt(next.createdAt) }
                : g,
            ),
          );
          if (next.status !== "generating") {
            setSelectedItem((prev) =>
              prev && prev.id === id ? { ...next, createdAt: formatCreatedAt(next.createdAt) } : prev,
            );
            if (next.status === "ready") account.refresh();
          }
        } catch {
          // Transient failure: the next tick tries again.
        }
      }
    }

    // One tick at a time: the next one is scheduled only after the previous finished, so slow
    // finalizations on the server never pile up.
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(async () => {
        await pollOnce();
        if (!stopped) schedule();
      }, 6000);
    };
    schedule();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
    // `account.refresh` is stable enough for a one-shot refresh; restarting on it would reset the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingVideoKey]);

  const handleGenerate = (
    promptText: string,
    model: UiModel,
    aspect: AspectRatio,
    selectedQuality: ModelQuality,
    count: number,
    imageRef?: string,
    video?: { duration?: number; resolution?: string },
  ) => {
    setIsGenerating(true);
    setGenerateError(null);

    const targetProject = activeProjectId ?? projects[0]?.id ?? null;

    if (model.type === "image") {
      if (!targetProject) {
        setGenerateError("Nenhum projeto disponível ainda. Aguarde o carregamento ou crie um projeto.");
        setIsGenerating(false);
        return;
      }
      void generateImage(promptText, model, aspect, selectedQuality, count, targetProject);
      return;
    }

    if (model.type === "video") {
      if (!targetProject) {
        setGenerateError("Nenhum projeto disponível ainda. Aguarde o carregamento ou crie um projeto.");
        setIsGenerating(false);
        return;
      }
      void generateVideo(
        promptText,
        model,
        aspect,
        video ?? {},
        targetProject,
      );
      return;
    }

  };

  const applyFavorite = (id: string, value: boolean) => {
    setGenerations((prev) =>
      prev.map((item) => (item.id === id ? { ...item, isFavorite: value } : item)),
    );
    setSelectedItem((prev) => (prev && prev.id === id ? { ...prev, isFavorite: value } : prev));
  };

  const handleToggleFavorite = async (id: string) => {
    const current = generations.find((item) => item.id === id);
    const next = !(current?.isFavorite ?? false);
    applyFavorite(id, next);

    // Simulated items (video, Fase 3) are not stored: nothing to persist.
    if (!UUID_PATTERN.test(id)) return;
    try {
      const response = await fetch(`/api/generations/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ isFavorite: next }),
      });
      if (!response.ok) applyFavorite(id, !next);
    } catch {
      applyFavorite(id, !next);
    }
  };

  // The detail view navigates through the list the item was opened from.
  const detailItems =
    activeTab === "favorites"
      ? generations.filter((g) => g.isFavorite)
      : activeTab === "gallery"
        ? generations
        : currentProjectGenerations;

  const handleRemix = (promptText: string) => {
    setActiveTab("studio");
  };

  return (
    <div className="min-h-screen bg-[#060A16] text-[#EDF1FA] flex">
      {/* Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        openConfigModal={() => setIsConfigModalOpen(true)}
        balance={account.balance}
        balanceState={account.state}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={handleSelectProject}
        onCreateProject={() => setIsNewProjectModalOpen(true)}
        onDeleteProject={handleDeleteProject}
        onRenameProject={handleRenameProject}
      />

      {/* Main Content Area */}
      <main
        className={`flex-1 min-h-screen transition-all duration-300 p-6 md:p-8 ${
          sidebarCollapsed ? "ml-18" : "ml-64"
        }`}
      >
        {/* Savings banner (idêntico ao oficial da Boia) */}
        {savingsBannerVisible && activeTab === "studio" && (
          <div className="mb-6 flex items-center justify-between px-4 py-2.5 rounded-xl border border-[#4FD49B]/30 bg-[#4FD49B]/10 text-xs text-[#EDF1FA] animate-in fade-in">
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#4FD49B]/20 text-[#4FD49B] font-bold text-[10px]">
                $
              </span>
              <span>
                Nesses 5 vídeos você economizou <strong className="text-[#4FD49B]">R$ 55,59</strong> em comparação com o Higgsfield.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSavingsBannerVisible(false)}
              className="text-[#97A1BC] hover:text-white p-1 rounded hover:bg-[#4FD49B]/20 transition-colors cursor-pointer"
              title="Fechar aviso"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Top bar with breadcrumbs & Runware status */}
        <header className="flex items-center justify-between pb-6 mb-6 border-b border-[#1B2540]/80">
          <div>
            <h1 className="text-xl md:text-2xl font-bold tracking-tight text-[#F2EDE4] flex items-center gap-2">
              {activeTab === "studio" && (
                <>
                  <Sparkles size={22} className="text-[#FF5500]" />
                  <span>
                    {activeProjectId && currentProject
                      ? `Projeto: ${currentProject.name}`
                      : "Dê vida às suas histórias"}
                  </span>
                </>
              )}
              {activeTab === "gallery" && <span>Minhas Gerações</span>}
              {activeTab === "elements" && <span>Meus Elementos</span>}
              {activeTab === "favorites" && <span>Meus Favoritos</span>}
              {activeTab === "help" && <span>Como funciona & Preços Runware</span>}
            </h1>
            <p className="text-xs text-[#97A1BC] mt-0.5">
              Pague o preço real de cada geração direto na sua conta da Runware, sem margem por cima.
            </p>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setIsConfigModalOpen(true)}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#283456] bg-[#0F172C] hover:bg-[#16203A] text-xs font-medium text-[#EDF1FA] transition-colors cursor-pointer"
              title="Configurar chave da Runware"
            >
              <Key size={13} className="text-[#FF5500]" />
              <span className="hidden sm:inline">
                {account.state === "ready" ? "Chave Runware Conectada" : "Conectar Runware"}
              </span>
              <span className="font-mono text-[#4FD49B] font-bold ml-1">
                {account.state === "ready" && account.balance !== null
                  ? `$${account.balance.toFixed(4)} USD`
                  : account.state === "loading"
                    ? "Saldo…"
                    : account.state === "no-key" || account.state === "invalid"
                      ? "Conectar chave Runware"
                      : "Saldo indisponível"}
              </span>
            </button>
          </div>
        </header>

        {/* Tab Views */}
        {activeTab === "studio" && (
          <div className="space-y-6">
            {/* Active Project Breadcrumb Header */}
            {activeProjectId && currentProject && (
              <div className="flex items-center justify-between rounded-2xl border border-[#283456] bg-[#0A1022] p-4 animate-in fade-in">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#16203A] text-[#FF5500] border border-[#283456]">
                    <Folder size={20} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[#97A1BC]">Projetos /</span>
                      <h2 className="text-base font-bold text-[#F2EDE4]">
                        {currentProject.name}
                      </h2>
                      <span className="flex items-center gap-1 rounded bg-[#16203A] px-2 py-0.5 text-[10px] text-[#97A1BC] border border-[#283456]">
                        {currentProject.isPrivate ? <Lock size={10} /> : <Globe size={10} />}
                        <span>{currentProject.isPrivate ? "Privado" : "Público"}</span>
                      </span>
                    </div>
                    <p className="text-xs text-[#97A1BC] mt-0.5">
                      {currentProjectGenerations.length}{" "}
                      {currentProjectGenerations.length === 1 ? "geração salva" : "gerações salvas"}{" "}
                      neste projeto
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setActiveProjectId(null)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#283456] bg-[#0F172C] hover:bg-[#16203A] text-xs font-semibold text-[#BAC3DA] hover:text-white transition-colors cursor-pointer"
                >
                  <ArrowLeft size={13} />
                  <span>Ver todas as gerações</span>
                </button>
              </div>
            )}

            <MediaGallery
              items={currentProjectGenerations}
              onSelectItem={(item) => setSelectedItem(item)}
              onToggleFavorite={handleToggleFavorite}
              onRemix={handleRemix}
              onCancelGeneration={handleCancelGeneration}
              onMakeElement={handleMakeElement}
            />

            {/* Floating Composer */}
            <PromptComposer
              onGenerate={handleGenerate}
              isGenerating={isGenerating}
              aspectRatio={aspectRatio}
              setAspectRatio={setAspectRatio}
              quality={quality}
              setQuality={setQuality}
              batchCount={batchCount}
              setBatchCount={setBatchCount}
              mode={mode}
              setMode={setMode}
              elements={elements}
              pendingMention={pendingMention}
              onMentionConsumed={() => setPendingMention(null)}
            />
          </div>
        )}

        {activeTab === "gallery" && (
          <MediaGallery
            items={generations}
            onSelectItem={(item) => setSelectedItem(item)}
            onToggleFavorite={handleToggleFavorite}
            onRemix={handleRemix}
            onMakeElement={handleMakeElement}
          />
        )}

        {activeTab === "elements" && (
          <ElementsView
            elements={elements}
            onUseElement={handleUseElement}
            onCreateElement={handleCreateElement}
            onUpdateElement={handleUpdateElement}
            onDeleteElement={handleDeleteElement}
          />
        )}

        {activeTab === "favorites" && (
          <MediaGallery
            items={generations.filter((g) => g.isFavorite)}
            onSelectItem={(item) => setSelectedItem(item)}
            onToggleFavorite={handleToggleFavorite}
            onRemix={handleRemix}
            onMakeElement={handleMakeElement}
          />
        )}

        {activeTab === "help" && (
          <HelpPricingView onOpenConfig={() => setIsConfigModalOpen(true)} />
        )}

        {generateError && (
          <div
            role="alert"
            className="fixed bottom-32 left-1/2 -translate-x-1/2 z-30 w-full max-w-3xl px-4"
          >
            <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-[#0F172C] px-4 py-3 text-xs text-red-300 shadow-2xl shadow-black/60">
              <span className="flex-1 break-words">{generateError}</span>
              <button
                type="button"
                onClick={() => setGenerateError(null)}
                className="rounded-md p-0.5 text-[#97A1BC] hover:text-white transition-colors cursor-pointer"
                aria-label="Fechar aviso"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Lightbox Modal */}
        <ImageDetailModal
          item={selectedItem}
          items={detailItems}
          onSelectItem={(item) => setSelectedItem(item)}
          onClose={() => setSelectedItem(null)}
          onRemix={handleRemix}
          onToggleFavorite={handleToggleFavorite}
        />

        {/* Runware API Config Modal */}
        <RunwareConfigModal
          isOpen={isConfigModalOpen}
          onClose={() => {
            setIsConfigModalOpen(false);
            account.refresh();
          }}
          balance={account.balance}
          balanceState={account.state}
          onChanged={account.refresh}
        />

        {/* New Project Modal */}
        <NewProjectModal
          isOpen={isNewProjectModalOpen}
          onClose={() => setIsNewProjectModalOpen(false)}
          onCreate={handleCreateProject}
        />

        {/* Denied / Hidden Generations Modal */}
        <DeniedModal
          isOpen={isDeniedModalOpen}
          onClose={() => setIsDeniedModalOpen(false)}
        />

        {/* Element creation prefilled from a generation */}
        <CreateElementModal
          isOpen={elementSeed !== null}
          seed={elementSeed}
          onClose={() => setElementSeed(null)}
          onSave={handleCreateElement}
        />
      </main>
    </div>
  );
}
