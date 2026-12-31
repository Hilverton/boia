"use client";

import { BillingLateNotice } from "@/components/billing/BillingLateNotice";
import { useBilling } from "@/components/billing/BillingProvider";
import { billingErrorText } from "@/components/billing/billing-state";
import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { CreateElementModal } from "@/components/CreateElementModal";
import {
  skillCreateBody,
  skillPatchBody,
  type SkillFormValues,
} from "@/components/CreateSkillModal";
import { DeniedModal } from "@/components/DeniedModal";
import { ElementsView } from "@/components/ElementsView";
import { HelpPricingView } from "@/components/HelpPricingView";
import { HomeView } from "@/components/HomeView";
import { ImageDetailModal } from "@/components/ImageDetailModal";
import { MediaGallery } from "@/components/MediaGallery";
import { NewProjectModal } from "@/components/NewProjectModal";
import { PromptComposer } from "@/components/PromptComposer";
import { RunwareConfigModal } from "@/components/RunwareConfigModal";
import { McpConnectModal } from "@/components/mcp/McpConnectModal";
import { ShareProjectModal } from "@/components/ShareProjectModal";
import { cn } from "@/lib/utils";
import { NavTab, Sidebar } from "@/components/Sidebar";
import { SkillsView } from "@/components/SkillsView";
import { useLocale, useMessages } from "@/i18n/client";
import { studioAppMessages } from "@/i18n/messages/studio-app";
import { generationsMessages } from "@/i18n/messages/app-lib-generations";
import { useRunwareAccount } from "@/hooks/useRunwareAccount";
import {
  suggestElementDescription,
  suggestElementName,
} from "@/lib/element-seed";
import { audioDataUrlToBlob } from "@/lib/audio-reference";
import { formatCreatedAt } from "@/lib/gallery-filters";
import {
  projectIdFromPath,
  projectPath,
  tabFromPath,
  tabPath,
} from "@/lib/project-routes";
import { type UiModel } from "@/lib/runware/model-adapter";
import { formatUsd } from "@/lib/runware/pricing";
import {
  AspectRatio,
  ElementTag,
  GenerationItem,
  ModelMode,
  ModelQuality,
  ProjectItem,
  Skill,
} from "@/types";
import { Key, Menu, Sparkles, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Uploads one reference video (MP4/WebM) as a multipart `file` and resolves to its Storage path.
 * `failedMessage` is the fallback when the server gives no reason.
 */
async function uploadReferenceVideo(file: File, failedMessage: string): Promise<string> {
  let response: Response;
  try {
    const form = new FormData();
    form.append("file", file);
    response = await fetch("/api/runware/video-upload", { method: "POST", body: form });
  } catch {
    throw new Error(failedMessage);
  }
  const data = (await response.json().catch(() => null)) as {
    path?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok || typeof data?.path !== "string") {
    throw new Error(
      typeof data?.error === "string" && data.error ? data.error : failedMessage,
    );
  }
  return data.path;
}

/**
 * Uploads one reference audio (the picker's data URL) as a multipart `file` and resolves to the
 * path the server stored it at. Rejects with the server's `error` message, or the fallback when the
 * server gives none or cannot be reached.
 */
async function uploadReferenceAudio(dataUrl: string, failedMessage: string): Promise<string> {
  let response: Response;
  try {
    const form = new FormData();
    form.append(
      "file",
      new File([audioDataUrlToBlob(dataUrl)], "audio.mp3", { type: "audio/mpeg" }),
    );
    response = await fetch("/api/runware/audio-upload", { method: "POST", body: form });
  } catch {
    throw new Error(failedMessage);
  }
  const data = (await response.json().catch(() => null)) as {
    path?: unknown;
    error?: unknown;
  } | null;
  if (!response.ok || typeof data?.path !== "string") {
    throw new Error(
      typeof data?.error === "string" && data.error ? data.error : failedMessage,
    );
  }
  return data.path;
}

export function StudioApp() {
  const t = useMessages(studioAppMessages);
  const reportBillingDenial = useBilling().reportDenial;
  const locale = useLocale();
  // The section lives in the URL too (/app/galeria, /app/elementos, /app/favoritos, /app/ajuda).
  const activeTab: NavTab = tabFromPath(usePathname());
  const setActiveTab = (
    tab:
      | "home"
      | "studio"
      | "gallery"
      | "elements"
      | "skills"
      | "favorites"
      | "help",
  ) => {
    // Read the live location: an earlier pushState in the same handler is not in this render yet.
    if (tabFromPath(window.location.pathname) === tab) return;
    window.history.pushState(null, "", tabPath(tab));
  };
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isConfigModalOpen, setIsConfigModalOpen] = useState(false);
  const [isMcpModalOpen, setIsMcpModalOpen] = useState(false);
  const [isNewProjectModalOpen, setIsNewProjectModalOpen] = useState(false);
  const [renamingProject, setRenamingProject] = useState<ProjectItem | null>(
    null,
  );
  const [sharingProject, setSharingProject] = useState<ProjectItem | null>(
    null,
  );
  const [isDeniedModalOpen, setIsDeniedModalOpen] = useState(false);

  // Projects & Elements state
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  // True until the first load finishes, so the home shelf shows a skeleton instead of "0 projetos".
  const [homeLoading, setHomeLoading] = useState(true);
  // The open project lives in the URL (/app/projetos/<id>); history.pushState keeps this page mounted.
  const pathname = usePathname();
  const activeProjectId = projectIdFromPath(pathname);
  const setActiveProjectId = (id: string | null) => {
    const target = projectPath(id);
    if (window.location.pathname !== target)
      window.history.pushState(null, "", target);
  };
  const [elements, setElements] = useState<ElementTag[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  // Error of an action (delete, save): shown above the grid, which stays.
  const [skillsActionError, setSkillsActionError] = useState<string | null>(
    null,
  );
  // Skill waiting to be applied in the composer (consumed by the composer in S4).
  const [pendingSkill, setPendingSkill] = useState<Skill | null>(null);
  // Id of the skill being edited, so the PATCH goes to the right row.
  const [editingSkillId, setEditingSkillId] = useState<string | null>(null);
  const [pendingMention, setPendingMention] = useState<string | null>(null);
  // Media picked in the gallery to be attached to the next prompt.
  const [pendingReference, setPendingReference] =
    useState<GenerationItem | null>(null);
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
  const [pickedModel, setPickedModel] = useState<UiModel | null>(null);
  const [generations, setGenerations] = useState<GenerationItem[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<GenerationItem | null>(null);
  // Ids of the items whose "Recriar" request is pending: a second click on the same item does nothing.
  const recreatingIdsRef = useRef(new Set<string>());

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
          const data = (await elementsRes.json()) as {
            elements?: ElementTag[];
          };
          if (!cancelled && Array.isArray(data.elements))
            setElements(data.elements);
        }
        if (projectsRes.ok) {
          const data = (await projectsRes.json()) as {
            projects?: ProjectItem[];
          };
          if (!cancelled && Array.isArray(data.projects))
            setProjects(data.projects);
        }
        if (generationsRes.ok) {
          const data = (await generationsRes.json()) as {
            generations?: GenerationItem[];
          };
          if (!cancelled && Array.isArray(data.generations)) {
            setGenerations(data.generations);
          }
        }
      } catch {
        // Offline or unauthenticated: the lists stay empty.
      } finally {
        if (!cancelled) setHomeLoading(false);
      }
    }

    void loadData();
    return () => {
      cancelled = true;
    };
  }, []);

  // A request was already sent: the effect does not fetch again on its own.
  // The flag is set when the fetch starts (not only when it succeeds), so a
  // failing GET does not loop; it is cleared by "Tentar de novo" and when the
  // section is left.
  const skillsRequestedRef = useRef(false);
  const loadSkills = useCallback(async () => {
    skillsRequestedRef.current = true;
    setSkillsLoading(true);
    setSkillsError(null);
    setSkillsActionError(null);
    try {
      const response = await fetch("/api/skills", { cache: "no-store" });
      const data = (await response.json().catch(() => null)) as {
        skills?: Skill[];
        error?: unknown;
      } | null;
      if (!response.ok) {
        reportBillingDenial(data);
        setSkillsError(
          typeof data?.error === "string"
            ? data.error
            : t.skillsLoadFailed,
        );
        return;
      }
      if (Array.isArray(data?.skills)) setSkills(data.skills);
    } catch {
      setSkillsError(t.skillsLoadFailed);
    } finally {
      setSkillsLoading(false);
    }
  }, [t, reportBillingDenial]);

  // The skills list is fetched when the section opens, however it was reached
  // (URL, refresh, history or the sidebar). The fetch is asynchronous, so the
  // setState happens after the await and the lint rule is satisfied. The effect
  // does not depend on `skillsLoading`: the request flag is what stops the loop
  // when the load fails.
  useEffect(() => {
    if (activeTab !== "skills") return;
    if (skillsRequestedRef.current) return;
    void loadSkills();
  }, [activeTab, loadSkills]);

  // Leaving the section releases the request flag: coming back fetches again.
  useEffect(() => {
    if (activeTab === "skills") return;
    skillsRequestedRef.current = false;
  }, [activeTab]);

  // A project that is not in the user list (deleted, someone else) falls back to the root.
  useEffect(() => {
    if (
      activeProjectId &&
      projects.length > 0 &&
      !projects.some((p) => p.id === activeProjectId)
    ) {
      window.history.replaceState(null, "", "/app");
    }
  }, [activeProjectId, projects]);

  const handleTabChange = (tab: NavTab) => {
    if (tab === "denied") {
      setIsDeniedModalOpen(true);
      return;
    }
    setActiveTab(tab);
    // Opening the section loads the list. The effect above covers the other
    // ways of reaching /skills (URL, refresh, history). The request flag stops
    // a second fetch when the section is already on screen.
    if (tab === "skills" && !skillsRequestedRef.current) {
      void loadSkills();
    }
  };

  const handleSelectProject = (id: string | null) => {
    setActiveProjectId(id);
    // Without a project there is no studio page: the root is the home page.
    setActiveTab(id ? "studio" : "home");
  };

  /** Creates a project on the server and adds it to the list. Null when it fails (the banner says why). */
  const createProject = async (
    name: string,
    isPrivate: boolean,
  ): Promise<ProjectItem | null> => {
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, isPrivate }),
      });
      const data = (await response.json().catch(() => null)) as {
        project?: ProjectItem;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.project) {
        setGenerateError(billingErrorText(data, t.projectCreateFailed));
        reportBillingDenial(data);
        return null;
      }
      const created = data.project;
      setProjects((prev) => [created, ...prev]);
      return created;
    } catch {
      setGenerateError(t.projectCreateFailed);
      return null;
    }
  };

  const openProject = (id: string) => {
    setActiveProjectId(id);
    setActiveTab("studio");
  };

  const handleCreateProject = async (name: string, isPrivate: boolean) => {
    const created = await createProject(name, isPrivate);
    if (created) openProject(created.id);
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
    setProjects((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: newName } : p)),
    );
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
      setProjects((prev) =>
        prev.map((p) => (p.id === id ? { ...p, name: previous } : p)),
      );
    }
    setGenerateError(t.projectRenameFailed);
  };

  const handleDeleteProject = async (id: string) => {
    try {
      const response = await fetch(`/api/projects/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setGenerateError(t.projectDeleteFailed);
        return;
      }
    } catch {
      setGenerateError(t.projectDeleteFailed);
      return;
    }
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) setActiveProjectId(null);
    // The server recreates a default project when none is left.
    if (projects.every((p) => p.id === id)) void reloadProjects();
  };

  /** Pins a project to the top of the list, or unpins it. */
  const handleTogglePinProject = async (
    project: ProjectItem,
    pinned: boolean,
  ) => {
    const previous = projects;
    setProjects((prev) => {
      const next = prev.map((p) =>
        p.id === project.id ? { ...p, pinned } : p,
      );
      // The pinned ones float to the top of the list.
      return pinned
        ? [...next].sort(
            (a, b) => Number(b.pinned ?? false) - Number(a.pinned ?? false),
          )
        : next;
    });
    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pinned }),
      });
      if (response.ok) return;
    } catch {
      // Falls through to the rollback below.
    }
    setProjects(previous);
    setGenerateError(t.projectPinFailed);
  };

  /** Hides a project from the list without deleting it. */
  const handleArchiveProject = async (
    project: ProjectItem,
    archived: boolean,
  ) => {
    const previous = projects;
    setProjects((prev) => prev.filter((p) => p.id !== project.id));
    if (activeProjectId === project.id) setActiveProjectId(null);
    try {
      const response = await fetch(`/api/projects/${project.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ archived }),
      });
      if (response.ok) return;
    } catch {
      // Falls through to the rollback below.
    }
    setProjects(previous);
    setGenerateError(t.projectArchiveFailed);
  };

  /** Copies a project, with its generations, into a new one. */
  const handleDuplicateProject = async (project: ProjectItem) => {
    try {
      const response = await fetch(`/api/projects/${project.id}/duplicate`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => null)) as {
        project?: ProjectItem;
        error?: string;
      } | null;
      if (!response.ok || !data?.project) {
        setGenerateError(data?.error ?? t.projectDuplicateFailed);
        reportBillingDenial(data);
        return;
      }
      setProjects((prev) => [data.project!, ...prev]);
      setGenerateError(null);

      // The copied rows only exist on the server: load them so the copy is not empty
      // until the next full reload.
      const generationsResponse = await fetch(
        `/api/generations?projectId=${data.project.id}`,
        { cache: "no-store" },
      );
      if (!generationsResponse.ok) return;
      const payload = (await generationsResponse.json().catch(() => null)) as {
        generations?: GenerationItem[];
      } | null;
      if (!Array.isArray(payload?.generations)) return;
      setGenerations((prev) => {
        const known = new Set(prev.map((item) => item.id));
        const added = payload.generations!.filter(
          (item) => !known.has(item.id),
        );
        return added.length > 0 ? [...added, ...prev] : prev;
      });
    } catch {
      setGenerateError(t.projectDuplicateFailed);
    }
  };

  // Elements are saved on the server. Images picked in the browser are data URLs ("new");
  // images that already live in the Storage come back as signed URLs with a UUID id ("kept").
  const splitElementImages = (elem: ElementTag) => {
    const images = elem.images ?? [];
    return {
      newImages: images
        .filter((img) => img.original.startsWith("data:"))
        .map((img) => img.original),
      keepImageIds: images
        .filter((img) => UUID_PATTERN.test(img.id))
        .map((img) => img.id),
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
      description:
        method === "PATCH" ? (elem.description ?? null) : elem.description,
      images: newImages,
      ...(method === "PATCH" ? { keepImageIds } : {}),
    };
    try {
      const response = await fetch(
        method === "POST" ? "/api/elements" : `/api/elements/${elem.id}`,
        {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = (await response.json().catch(() => null)) as {
        element?: ElementTag;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.element) {
        reportBillingDenial(data);
        return {
          error:
            typeof data?.error === "string"
              ? data.error
              : t.elementSaveFailed,
        };
      }
      return { element: data.element };
    } catch {
      return { error: t.elementSaveFailed };
    }
  };

  const handleCreateElement = async (
    elemData: ElementTag,
  ): Promise<string | null> => {
    const result = await saveElement(elemData, "POST");
    if ("error" in result) return result.error;
    setElements((prev) => [result.element, ...prev]);
    return null;
  };

  const handleUpdateElement = async (
    updated: ElementTag,
  ): Promise<string | null> => {
    const result = await saveElement(updated, "PATCH");
    if ("error" in result) return result.error;
    setElements((prev) =>
      prev.map((el) => (el.id === result.element.id ? result.element : el)),
    );
    return null;
  };

  const handleMakeElement = (item: GenerationItem) => {
    setElementSeed({
      imageUrl: item.imageUrl,
      name: suggestElementName(item.prompt, locale),
      description: suggestElementDescription(item.prompt),
    });
  };

  const handleDeleteElement = async (id: string) => {
    try {
      const response = await fetch(`/api/elements/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setGenerateError(t.elementDeleteFailed);
        return;
      }
    } catch {
      setGenerateError(t.elementDeleteFailed);
      return;
    }
    setElements((prev) => prev.filter((el) => el.id !== id));
  };

  const handleUseElement = (triggerTag: string) => {
    setActiveTab("studio");
    setPendingMention(triggerTag);
  };

  const saveSkill = async (
    values: SkillFormValues,
    method: "POST" | "PATCH",
    id?: string,
  ): Promise<{ skill: Skill } | { error: string }> => {
    const body =
      method === "PATCH" ? skillPatchBody(values) : skillCreateBody(values);
    try {
      const response = await fetch(
        method === "POST" ? "/api/skills" : `/api/skills/${id}`,
        {
          method,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        },
      );
      const data = (await response.json().catch(() => null)) as {
        skill?: Skill;
        error?: unknown;
      } | null;
      if (!response.ok || !data?.skill) {
        reportBillingDenial(data);
        return {
          error:
            typeof data?.error === "string"
              ? data.error
              : t.skillSaveFailed,
        };
      }
      return { skill: data.skill };
    } catch {
      return { error: t.skillSaveFailed };
    }
  };

  const handleCreateSkill = async (
    values: SkillFormValues,
  ): Promise<string | null> => {
    const result = await saveSkill(values, "POST");
    if ("error" in result) return result.error;
    setSkills((prev) => [result.skill, ...prev]);
    return null;
  };

  const handleUpdateSkill = async (
    values: SkillFormValues,
    id: string,
  ): Promise<string | null> => {
    const result = await saveSkill(values, "PATCH", id);
    if ("error" in result) return result.error;
    setSkills((prev) =>
      prev.map((skill) =>
        skill.id === result.skill.id ? result.skill : skill,
      ),
    );
    return null;
  };

  const handleDeleteSkill = async (id: string) => {
    // A failed delete is an action error: the grid stays and the message shows
    // above it. The load error is a different thing (the list could not be read).
    setSkillsActionError(null);
    try {
      const response = await fetch(`/api/skills/${id}`, { method: "DELETE" });
      if (!response.ok) {
        setSkillsActionError(t.skillDeleteFailed);
        return;
      }
    } catch {
      setSkillsActionError(t.skillDeleteFailed);
      return;
    }
    setSkills((prev) => prev.filter((skill) => skill.id !== id));
  };

  // "Usar" sends the skill to the composer and opens the studio tab.
  const handleUseSkill = (skill: Skill) => {
    setPendingSkill(skill);
    setActiveTab("studio");
  };

  const handleUseAsReference = (item: GenerationItem) => {
    setActiveTab("studio");
    setPendingReference(item);
  };

  const currentProject = projects.find((p) => p.id === activeProjectId);

  // Filter generations based on active context
  const currentProjectGenerations = activeProjectId
    ? generations.filter((g) => g.projectId === activeProjectId)
    : generations;

  // The answer of an image request is the same for a new image and for a recreate: the server saved one
  // "generating" row per image, which joins the gallery and is then followed by the polling effect. A
  // failed answer shows its message in the error banner. The rows count toward the project they belong to.
  const receiveImageResponse = async (
    response: Response,
    projectId: string | undefined,
  ) => {
    const data = (await response.json().catch(() => null)) as {
      error?: unknown;
      detail?: unknown;
      generations?: GenerationItem[];
    } | null;

    if (!response.ok || !data || !Array.isArray(data.generations)) {
      reportBillingDenial(data);
      const base =
        typeof data?.error === "string"
          ? data.error
          : t.imageGenerateFailed;
      const detail =
        typeof data?.detail === "string" && data.detail
          ? ` ${data.detail}`
          : "";
      setGenerateError(`${base}${detail}`);
      return;
    }

    // The server saved one "generating" row per image; the polling effect follows them.
    const created = data.generations;
    setGenerations((prev) => [...created, ...prev]);
    if (projectId) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                itemsCount: p.itemsCount + created.length,
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      );
    }
  };

  // Real image generation through the server route (the key never reaches the browser).
  const generateImage = async (
    promptText: string,
    model: UiModel,
    aspect: AspectRatio,
    selectedQuality: ModelQuality,
    count: number,
    targetProjectId: string,
    attachments?: string[],
    negativePrompt?: string,
  ) => {
    // Placeholders (one per requested image) show up at once until the server confirms the rows.
    const pendingIds = new Set<string>();
    const placeholders: GenerationItem[] = Array.from({ length: count }, () => {
      const id = `pending-${crypto.randomUUID()}`;
      pendingIds.add(id);
      return {
        id,
        prompt: promptText,
        model: model.name,
        modelKey: model.id,
        air: model.air,
        aspectRatio: aspect,
        quality: selectedQuality,
        imageUrl: "",
        status: "generating",
        pending: true,
        cost: 0,
        createdAt: new Date().toISOString(),
        dimensions: "",
        seed: 0,
        type: "image",
        projectId: targetProjectId,
      };
    });
    setGenerations((prev) => [...placeholders, ...prev]);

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
          ...(attachments && attachments.length > 0 ? { attachments } : {}),
          ...(negativePrompt ? { negativePrompt } : {}),
        }),
      });
      await receiveImageResponse(response, targetProjectId);
    } catch {
      setGenerateError(t.imageGenerateFailed);
    } finally {
      setGenerations((prev) => prev.filter((g) => !pendingIds.has(g.id)));
      setIsGenerating(false);
    }
  };

  // The answer of a video request is the same for a new video and for a recreate: the server saved a
  // "generating" row, which joins the gallery and is then followed by the polling effect. A failed
  // answer shows its message in the error banner. The row counts toward the project it belongs to.
  const receiveVideoResponse = async (
    response: Response,
    projectId: string | undefined,
  ) => {
    const data = (await response.json().catch(() => null)) as {
      error?: unknown;
      detail?: unknown;
      generation?: GenerationItem;
    } | null;

    if (!response.ok || !data?.generation) {
      reportBillingDenial(data);
      const base =
        typeof data?.error === "string"
          ? data.error
          : t.videoGenerateFailed;
      const detail =
        typeof data?.detail === "string" && data.detail
          ? ` ${data.detail}`
          : "";
      setGenerateError(`${base}${detail}`);
      return;
    }

    const created = data.generation;
    setGenerations((prev) => [created, ...prev]);
    if (projectId) {
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                itemsCount: p.itemsCount + 1,
                updatedAt: new Date().toISOString(),
              }
            : p,
        ),
      );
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
    attachments?: string[],
    negativePrompt?: string,
    referenceVideoIds?: string[],
    frameImages?: string[],
    referenceAudios?: string[],
    referenceVideoFiles?: File[],
  ) => {
    try {
      // Uploaded videos and audio go up as multipart files before the video request, which carries
      // only their Storage paths.
      let referenceVideoPaths: string[] = [];
      if (referenceVideoFiles && referenceVideoFiles.length > 0) {
        try {
          referenceVideoPaths = await Promise.all(
            referenceVideoFiles.map((file) => uploadReferenceVideo(file, t.videoUploadFailed)),
          );
        } catch (error) {
          setGenerateError(error instanceof Error ? error.message : t.videoUploadFailed);
          return;
        }
      }
      // Each audio goes up as its own file before the generation; the request then carries only the
      // paths. A failed upload stops here: the server's message shows in the banner, no video request.
      let referenceAudioPaths: string[] = [];
      if (referenceAudios && referenceAudios.length > 0) {
        try {
          referenceAudioPaths = await Promise.all(
            referenceAudios.map((dataUrl) => uploadReferenceAudio(dataUrl, t.audioUploadFailed)),
          );
        } catch (error) {
          setGenerateError(error instanceof Error ? error.message : t.audioUploadFailed);
          return;
        }
      }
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
          ...(attachments && attachments.length > 0 ? { attachments } : {}),
          ...(frameImages && frameImages.length > 0 ? { frameImages } : {}),
          ...(referenceVideoIds && referenceVideoIds.length > 0
            ? { referenceVideoIds }
            : {}),
          ...(referenceVideoPaths.length > 0 ? { referenceVideoPaths } : {}),
          ...(referenceAudioPaths.length > 0 ? { referenceAudioPaths } : {}),
          ...(negativePrompt ? { negativePrompt } : {}),
        }),
      });
      await receiveVideoResponse(response, targetProjectId);
    } catch {
      setGenerateError(t.videoGenerateFailed);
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
        setGenerateError(t.cancelFailed);
        return;
      }
      setGenerations((prev) =>
        prev.map((g) =>
          g.id === id && g.status === "generating"
            ? { ...g, status: "failed", error: t.cancelledError }
            : g,
        ),
      );
    } catch {
      setGenerateError(t.cancelFailed);
    }
  };

  // Follow pending images and videos. The effect depends on the pending ids only, so it restarts
  // when the set changes; each tick asks the server (which asks Runware) about each pending item.
  const pendingVideoKey = generations
    .filter((g) => g.status === "generating" && UUID_PATTERN.test(g.id))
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
          const response = await fetch(`/api/generations/${id}`, {
            cache: "no-store",
          });
          if (!response.ok || stopped) continue;
          const data = (await response.json()) as {
            generation?: GenerationItem;
          };
          const next = data.generation;
          if (!next || stopped) continue;
          setGenerations((prev) =>
            prev.map((g) =>
              g.id === id && g.status === "generating" ? next : g,
            ),
          );
          // The server sends the cancel text in the request's language, which may differ from the current one.
          const cancelled = Object.values(generationsMessages).some((m) => m.cancelled === next.error);
          if (next.status === "failed" && !cancelled) {
            // The card leaves the gallery: tell the user why and where the failure is kept.
            setGenerateError(
              t.failedNotice(
                next.type === "video" ? t.kindVideo : t.kindImage,
                next.error ?? t.failedReasonFallback,
              ),
            );
          }
          if (next.status !== "generating") {
            setSelectedItem((prev) => (prev && prev.id === id ? next : prev));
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
  }, [pendingVideoKey, t]);

  const handleGenerate = async (
    promptText: string,
    model: UiModel,
    aspect: AspectRatio,
    selectedQuality: ModelQuality,
    count: number,
    attachments?: string[],
    video?: { duration?: number; resolution?: string },
    negativePrompt?: string,
    referenceVideoIds?: string[],
    frameImages?: string[],
    referenceAudios?: string[],
    referenceVideoFiles?: File[],
  ) => {
    setIsGenerating(true);
    setGenerateError(null);

    let targetProject = activeProjectId ?? projects[0]?.id ?? null;

    // Generating from the home page always starts a new project and opens it.
    if (activeTab === "home") {
      const created = await createProject(t.newProjectName, true);
      if (!created) {
        setIsGenerating(false);
        return;
      }
      targetProject = created.id;
      // Do not pull the user back if they left the home page while it was being created.
      if (tabFromPath(window.location.pathname) === "home") openProject(created.id);
    }

    if (model.type === "image") {
      if (!targetProject) {
        setGenerateError(t.noProject);
        setIsGenerating(false);
        return;
      }
      void generateImage(
        promptText,
        model,
        aspect,
        selectedQuality,
        count,
        targetProject,
        attachments,
        negativePrompt,
      );
      return;
    }

    if (model.type === "video") {
      if (!targetProject) {
        setGenerateError(t.noProject);
        setIsGenerating(false);
        return;
      }
      void generateVideo(
        promptText,
        model,
        aspect,
        video ?? {},
        targetProject,
        attachments,
        negativePrompt,
        referenceVideoIds,
        frameImages,
        referenceAudios,
        referenceVideoFiles,
      );
      return;
    }
  };

  // Viewed / downloaded flags: applied at once, saved without waiting. A failed save is not
  // shown to the user; the flag comes back from the server on the next load.
  const applyGenerationFlags = (
    id: string,
    flags: Partial<Pick<GenerationItem, "isViewed" | "isDownloaded">>,
  ) => {
    setGenerations((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...flags } : item)),
    );
    setSelectedItem((prev) =>
      prev && prev.id === id ? { ...prev, ...flags } : prev,
    );
  };

  const saveGenerationFlag = (id: string, flag: "viewed" | "downloaded") => {
    // Simulated items are not stored: nothing to persist.
    if (!UUID_PATTERN.test(id)) return;
    fetch(`/api/generations/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ [flag]: true }),
    }).catch(() => {});
  };

  // Opening an item in the detail view marks it as seen.
  const handleOpenItem = (item: GenerationItem) => {
    setSelectedItem(item);
    if (item.isViewed) return;
    applyGenerationFlags(item.id, { isViewed: true });
    saveGenerationFlag(item.id, "viewed");
  };

  const handleDownloaded = (item: GenerationItem) => {
    if (item.isDownloaded) return;
    applyGenerationFlags(item.id, { isDownloaded: true });
    saveGenerationFlag(item.id, "downloaded");
  };

  const applyFavorite = (id: string, value: boolean) => {
    setGenerations((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, isFavorite: value } : item,
      ),
    );
    setSelectedItem((prev) =>
      prev && prev.id === id ? { ...prev, isFavorite: value } : prev,
    );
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
  const detailItems = (
    activeTab === "favorites"
      ? generations.filter((g) => g.isFavorite)
      : activeTab === "gallery"
        ? generations
        : currentProjectGenerations
  ).filter((g) => !g.pending && g.status === "ready");

  // "Recriar" on a ready image or video: the server re-sends the item's whole generation as a new row.
  // The composer and the active tab stay as they are; the row joins the item's own project.
  const handleRemix = async (item: GenerationItem) => {
    if (recreatingIdsRef.current.has(item.id)) return;
    recreatingIdsRef.current.add(item.id);
    setGenerateError(null);
    const isImage = item.type === "image";
    try {
      const response = await fetch(`/api/generations/${item.id}/recreate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      if (isImage) {
        await receiveImageResponse(response, item.projectId);
      } else {
        await receiveVideoResponse(response, item.projectId);
      }
    } catch {
      setGenerateError(isImage ? t.imageGenerateFailed : t.videoGenerateFailed);
    } finally {
      recreatingIdsRef.current.delete(item.id);
    }
  };

  return (
    <div className="min-h-screen bg-[#1C1C1C] text-[#EDEDED] flex">
      {/* Sidebar */}
      <Sidebar
        activeTab={activeTab}
        setActiveTab={handleTabChange}
        collapsed={sidebarCollapsed}
        setCollapsed={setSidebarCollapsed}
        openConfigModal={() => setIsConfigModalOpen(true)}
        onOpenMcp={() => setIsMcpModalOpen(true)}
        balance={account.balance}
        balanceState={account.state}
        projects={projects}
        activeProjectId={activeProjectId}
        onSelectProject={handleSelectProject}
        onCreateProject={() => setIsNewProjectModalOpen(true)}
        onDeleteProject={handleDeleteProject}
        onRenameProject={(project) => setRenamingProject(project)}
        onTogglePinProject={(project, pinned) =>
          void handleTogglePinProject(project, pinned)
        }
        onDuplicateProject={(project) => void handleDuplicateProject(project)}
        onArchiveProject={(project, archived) =>
          void handleArchiveProject(project, archived)
        }
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
      />

      {/* Main Content Area */}
      <main
        className={`flex-1 min-w-0 min-h-screen transition-all duration-300 p-4 sm:p-6 md:p-8 ${
          sidebarCollapsed ? "md:ml-18" : "md:ml-64"
        }`}
      >
        {/* Top bar on Home (no page header there) */}
        {activeTab === "home" && (
          <div className="mb-4 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="flex md:hidden h-9 w-9 items-center justify-center rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] text-[#EDEDED] hover:bg-[#333333] cursor-pointer"
              aria-label={t.openMenu}
            >
              <Menu size={18} />
            </button>
            <div className="ml-auto flex items-center gap-3">
              <button
                onClick={() => setIsConfigModalOpen(true)}
                className="flex md:hidden items-center gap-2 px-3 py-1.5 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] hover:bg-[#333333] text-xs font-medium text-[#EDEDED] transition-colors cursor-pointer"
                title={t.configureKey}
              >
                <Key size={13} className="text-[#3ECF8E]" />
                <span className="font-mono text-[#3ECF8E] font-bold">
                  {account.state === "ready" && account.balance !== null
                    ? formatUsd(account.balance)
                    : account.state === "loading"
                      ? t.balanceLoading
                      : account.state === "no-key" || account.state === "invalid"
                        ? t.connect
                        : t.unavailable}
                </span>
              </button>
              <LocaleSwitcher />
            </div>
          </div>
        )}

        {/* Top bar with breadcrumbs & Runware status */}
        {activeTab !== "home" && (
          <header
            // The help page has its own title: only the menu button and the language selector stay.
            className={`flex flex-wrap items-center justify-between gap-3 mb-6 ${
              activeTab === "help" ? "" : "pb-4 sm:pb-6 border-b border-[#3A3A3A]/80"
            }`}
          >
            <div className="flex items-start gap-3 min-w-0 flex-auto">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                className="mt-0.5 flex md:hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] text-[#EDEDED] hover:bg-[#333333] cursor-pointer"
                aria-label={t.openMenu}
              >
                <Menu size={18} />
              </button>
              {activeTab !== "help" && (
                <div className="min-w-0">
                  <h1 className="text-lg sm:text-xl md:text-2xl font-bold tracking-tight text-[#FFFFFF] flex items-center gap-2">
                    {activeTab === "studio" && (
                      <>
                        <Sparkles size={20} className="shrink-0 text-[#3ECF8E]" />
                        <span className="truncate">
                          {activeProjectId && currentProject
                            ? t.projectTitle(currentProject.name)
                            : t.studioTitle}
                        </span>
                      </>
                    )}
                    {activeTab === "skills" && <span>{t.skillsTitle}</span>}
                    {activeTab === "gallery" && <span>{t.galleryTitle}</span>}
                    {activeTab === "elements" && <span>{t.elementsTitle}</span>}
                    {activeTab === "favorites" && <span>{t.favoritesTitle}</span>}
                  </h1>
                </div>
              )}
            </div>

            <div className="ml-auto flex items-center gap-3 shrink-0">
              {activeTab !== "help" && (
                <button
                  onClick={() => setIsConfigModalOpen(true)}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] hover:bg-[#333333] text-xs font-medium text-[#EDEDED] transition-colors cursor-pointer"
                  title={t.configureKey}
                >
                  <Key size={13} className="text-[#3ECF8E]" />
                  <span className="hidden sm:inline">
                    {account.state === "ready"
                      ? t.keyConnected
                      : t.connectRunware}
                  </span>
                  <span
                    className={cn(
                      "font-mono font-bold ml-1",
                      account.balance !== null && account.balance < 0 ? "text-amber-300" : "text-[#3ECF8E]",
                    )}
                  >
                    {account.state === "ready" && account.balance !== null
                      ? `${formatUsd(account.balance)} USD`
                      : account.state === "loading"
                        ? t.balanceLoading
                        : account.state === "no-key" ||
                            account.state === "invalid"
                          ? t.connectKey
                          : t.balanceUnavailable}
                  </span>
                </button>
              )}
              <LocaleSwitcher />
            </div>
          </header>
        )}

        <BillingLateNotice />

        {/* Page-level generation / action error banner */}
        {generateError && (
          <div role="alert" className="mb-6">
            <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-[#2E2E2E] px-4 py-3 text-xs text-red-300 shadow-lg shadow-black/40">
              <span className="flex-1 wrap-break-word">{generateError}</span>
              <button
                type="button"
                onClick={() => setGenerateError(null)}
                className="rounded-md p-0.5 text-[#8F8F8F] hover:text-white transition-colors cursor-pointer"
                aria-label={t.closeNotice}
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Tab Views */}
        {activeTab === "home" && (
          <HomeView
            projects={projects}
            generations={generations}
            loading={homeLoading}
            onSelectProject={handleSelectProject}
            onCreateProject={() => setIsNewProjectModalOpen(true)}
            onSelectGeneration={handleOpenItem}
          >
            <PromptComposer
              inline
              compact
              onGenerate={handleGenerate}
              isGenerating={isGenerating}
              pickedModel={pickedModel}
              setPickedModel={setPickedModel}
              aspectRatio={aspectRatio}
              setAspectRatio={setAspectRatio}
              quality={quality}
              setQuality={setQuality}
              batchCount={batchCount}
              setBatchCount={setBatchCount}
              mode={mode}
              setMode={setMode}
              elements={elements}
              generations={generations}
              pendingMention={pendingMention}
              onMentionConsumed={() => setPendingMention(null)}
              pendingReference={pendingReference}
              onReferenceConsumed={() => setPendingReference(null)}
              pendingSkill={pendingSkill}
              onPendingSkillConsumed={() => setPendingSkill(null)}
            />
          </HomeView>
        )}

        {activeTab === "studio" && (
          <div className="space-y-6">
            <MediaGallery
              items={currentProjectGenerations}
              onSelectItem={handleOpenItem}
              onToggleFavorite={handleToggleFavorite}
              onUseAsReference={handleUseAsReference}
              onCancelGeneration={handleCancelGeneration}
              onMakeElement={handleMakeElement}
              onDownloaded={handleDownloaded}
            />

            {/* Floating Composer */}
            <PromptComposer
              floatingOffsetClass={
                sidebarCollapsed ? "md:left-18" : "md:left-64"
              }
              onGenerate={handleGenerate}
              isGenerating={isGenerating}
              pickedModel={pickedModel}
              setPickedModel={setPickedModel}
              aspectRatio={aspectRatio}
              setAspectRatio={setAspectRatio}
              quality={quality}
              setQuality={setQuality}
              batchCount={batchCount}
              setBatchCount={setBatchCount}
              mode={mode}
              setMode={setMode}
              elements={elements}
              generations={generations}
              pendingMention={pendingMention}
              onMentionConsumed={() => setPendingMention(null)}
              pendingReference={pendingReference}
              onReferenceConsumed={() => setPendingReference(null)}
              pendingSkill={pendingSkill}
              onPendingSkillConsumed={() => setPendingSkill(null)}
            />
          </div>
        )}

        {activeTab === "gallery" && (
          <MediaGallery
            items={generations}
            onSelectItem={handleOpenItem}
            onToggleFavorite={handleToggleFavorite}
            onUseAsReference={handleUseAsReference}
            onMakeElement={handleMakeElement}
            onDownloaded={handleDownloaded}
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

        {activeTab === "skills" && (
          <SkillsView
            skills={skills}
            loading={skillsLoading}
            error={skillsError}
            actionError={skillsActionError}
            onDismissActionError={() => setSkillsActionError(null)}
            onRetry={() => {
              // "Tentar de novo" releases the request flag and fetches once more.
              skillsRequestedRef.current = false;
              void loadSkills();
            }}
            onCreateSkill={handleCreateSkill}
            editingSkillId={editingSkillId}
            onUpdateSkill={handleUpdateSkill}
            onDeleteSkill={handleDeleteSkill}
            onUseSkill={handleUseSkill}
            onEditingSkillChange={(skill) =>
              setEditingSkillId(skill?.id ?? null)
            }
          />
        )}

        {activeTab === "favorites" && (
          <MediaGallery
            items={generations.filter((g) => g.isFavorite)}
            emptyMessage={t.favoritesEmpty}
            onSelectItem={handleOpenItem}
            onToggleFavorite={handleToggleFavorite}
            onUseAsReference={handleUseAsReference}
            onMakeElement={handleMakeElement}
            onDownloaded={handleDownloaded}
          />
        )}

        {activeTab === "help" && (
          <HelpPricingView onOpenConfig={() => setIsConfigModalOpen(true)} />
        )}

        {/* Lightbox Modal */}
        <ImageDetailModal
          item={selectedItem}
          items={detailItems}
          onSelectItem={handleOpenItem}
          onClose={() => setSelectedItem(null)}
          onRemix={handleRemix}
          onToggleFavorite={handleToggleFavorite}
          onDownloaded={handleDownloaded}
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

        {/* Conectar IA (MCP) Modal */}
        <McpConnectModal open={isMcpModalOpen} onOpenChange={setIsMcpModalOpen} />

        {/* New / Rename Project Modal */}
        <NewProjectModal
          isOpen={isNewProjectModalOpen || renamingProject !== null}
          onClose={() => {
            setIsNewProjectModalOpen(false);
            setRenamingProject(null);
          }}
          onCreate={handleCreateProject}
          renaming={
            renamingProject
              ? { id: renamingProject.id, name: renamingProject.name }
              : null
          }
          onRename={handleRenameProject}
        />

        {/* Share Project Modal */}
        <ShareProjectModal
          isOpen={sharingProject !== null}
          projectId={sharingProject?.id ?? null}
          projectName={sharingProject?.name ?? ""}
          onClose={() => setSharingProject(null)}
        />

        {/* Denied / Hidden Generations Modal */}
        <DeniedModal
          isOpen={isDeniedModalOpen}
          onClose={() => setIsDeniedModalOpen(false)}
          failedItems={generations
            .filter((g) => g.status === "failed")
            .map((g) => ({ ...g, createdAt: formatCreatedAt(g.createdAt, locale) }))}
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
