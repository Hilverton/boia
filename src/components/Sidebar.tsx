"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import {
  Sparkles,
  LayoutGrid,
  BookOpen,
  Key,
  HelpCircle,
  ChevronLeft,
  ChevronRight,
  Plus,
  Star,
  Shapes,
  MoreVertical,
  Search,
  Trash2,
  Edit3,
  Copy,
  CopyPlus,
  ShieldAlert,
  Folder,
  Check,
  ExternalLink,
  EyeOff,
  Pin,
  PinOff,
  Plug,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { formatUsd } from "@/lib/runware/pricing";
import { UserMenu } from "@/components/auth/UserMenu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { ProjectItem } from "@/types";
import { projectPath } from "@/lib/project-routes";
import { useMessages } from "@/i18n/client";
import { sidebarMessages } from "@/i18n/messages/app-sidebar";

export type NavTab =
  | "home"
  | "studio"
  | "gallery"
  | "elements"
  | "skills"
  | "favorites"
  | "denied"
  | "help";

interface SidebarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  collapsed: boolean;
  setCollapsed: (c: boolean) => void;
  openConfigModal: () => void;
  /** Opens the "Conectar IA (MCP)" modal. */
  onOpenMcp: () => void;
  balance: number | null;
  balanceState: "loading" | "ready" | "no-key" | "invalid" | "unauthenticated" | "error";
  projects: ProjectItem[];
  activeProjectId: string | null;
  onSelectProject: (id: string | null) => void;
  onCreateProject: () => void;
  onDeleteProject?: (id: string) => void;
  /** Opens the rename modal for this project. */
  onRenameProject?: (project: ProjectItem) => void;
  /** Pins the project to the top of the list, or unpins it. */
  onTogglePinProject?: (project: ProjectItem, pinned: boolean) => void;
  /** Copies the project, with its generations, into a new one. */
  onDuplicateProject?: (project: ProjectItem) => void;
  /** Hides the project from the list without deleting it. */
  onArchiveProject?: (project: ProjectItem, archived: boolean) => void;
  /** Mobile drawer state (< md). */
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export function Sidebar({
  activeTab,
  setActiveTab,
  collapsed,
  setCollapsed,
  openConfigModal,
  onOpenMcp,
  balance,
  balanceState,
  projects,
  activeProjectId,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onRenameProject,
  onTogglePinProject,
  onDuplicateProject,
  onArchiveProject,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const t = useMessages(sidebarMessages);
  const [projectSearch, setProjectSearch] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // The archive and delete dialogs live outside the project list: the menu that
  // holds their triggers closes on click, which would unmount them.
  const archiveHandle = useMemo(() => AlertDialogPrimitive.createHandle<ProjectItem>(), []);
  const deleteHandle = useMemo(() => AlertDialogPrimitive.createHandle<ProjectItem>(), []);
  // The handle has no payload getter: the target is kept here for the footer buttons.
  const [archiveTarget, setArchiveTarget] = useState<ProjectItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectItem | null>(null);

  // Close context menu when clicking outside
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target as HTMLElement | null;
      // Trigger toggles the menu itself on click; do not close it here.
      if (target?.closest("[data-project-menu-trigger]")) return;
      if (menuRef.current && !menuRef.current.contains(target)) {
        setOpenMenuId(null);
      }
    }
    function closeMenu() {
      setOpenMenuId(null);
    }
    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
    };
  }, []);

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(projectSearch.toLowerCase())
  );
  const openProject = openMenuId
    ? projects.find((p) => p.id === openMenuId) ?? null
    : null;

  const hasBalance = balanceState === "ready" && balance !== null;
  const balanceLabel = hasBalance
    ? formatUsd(balance)
    : balanceState === "loading"
      ? "…"
      : balanceState === "no-key" || balanceState === "invalid"
        ? t.connectKey
        : t.unavailable;
  const isNegative = hasBalance && balance < 0;
  const balanceTooltip = hasBalance ? t.balanceTooltip(formatUsd(balance)) : balanceLabel;

  const handleCopyLink = (projectId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const url = `${window.location.origin}${projectPath(projectId)}`;
    navigator.clipboard.writeText(url);
    setCopiedId(projectId);
    setTimeout(() => {
      setCopiedId(null);
      setOpenMenuId(null);
    }, 1200);
  };

  const handleRename = (project: ProjectItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuId(null);
    onRenameProject?.(project);
  };

  const handleOpenInNewTab = (project: ProjectItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuId(null);
    window.open(projectPath(project.id), "_blank", "noopener,noreferrer");
  };

  const handleTogglePin = (project: ProjectItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuId(null);
    onTogglePinProject?.(project, !project.pinned);
  };

  const handleDuplicate = (project: ProjectItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuId(null);
    onDuplicateProject?.(project);
  };

  const handleArchive = (project: ProjectItem) => {
    setArchiveTarget(project);
    archiveHandle.open(null);
  };

  const handleDelete = (project: ProjectItem) => {
    setDeleteTarget(project);
    deleteHandle.open(null);
  };

  const confirmArchive = () => {
    if (archiveTarget) onArchiveProject?.(archiveTarget, true);
    setArchiveTarget(null);
  };

  const confirmDelete = () => {
    if (deleteTarget && onDeleteProject) onDeleteProject(deleteTarget.id);
    setDeleteTarget(null);
  };

  const effectiveCollapsed = collapsed && !mobileOpen;

  const closeMobile = () => {
    onCloseMobile?.();
  };

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-xs md:hidden"
          onClick={closeMobile}
          aria-hidden="true"
        />
      )}
    <aside
      className={cn(
        "fixed left-0 top-0 bottom-0 z-40 flex flex-col border-r border-[#3A3A3A] bg-[var(--bg)]/95 backdrop-blur-md transition-all duration-300",
        mobileOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
        effectiveCollapsed ? "w-64 md:w-18" : "w-64"
      )}
    >
      {/* Brand Header */}
      <div className="flex h-16 items-center justify-between px-4 border-b border-[#3A3A3A] shrink-0">
        <div
          className="flex items-center gap-3 cursor-pointer select-none"
          onClick={() => {
            onSelectProject(null);
            setActiveTab("home");
            closeMobile();
          }}
        >
          {/* Brand Icon */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/web/brandmark.png"
            alt="Palette Studio"
            className="h-9 w-9 shrink-0 object-contain"
          />

          {!effectiveCollapsed && (
            <div className="flex flex-col">
              <span className="font-extrabold tracking-tight text-lg text-[#FFFFFF] leading-tight">
                Palette Studio
              </span>
              <span className="text-[10px] text-[#8F8F8F] tracking-wider uppercase font-semibold">
                {t.brandSubtitle}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="hidden md:flex h-7 w-7 items-center justify-center rounded-lg border border-[#3A3A3A] text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors cursor-pointer"
          title={collapsed ? t.expandMenu : t.collapseMenu}
          aria-label={collapsed ? t.expandMenu : t.collapseMenu}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>

        <button
          type="button"
          onClick={closeMobile}
          className="flex md:hidden h-7 w-7 items-center justify-center rounded-lg border border-[#3A3A3A] text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors cursor-pointer"
          aria-label={t.closeMenu}
        >
          <X size={14} />
        </button>
      </div>

      {/* Main Scrollable Navigation */}
      <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-4 custom-scrollbar">
        {/* Core Links */}
        <nav className="space-y-1">
          {/* Início (Home) */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("home");
              closeMobile();
            }}
            title={effectiveCollapsed ? t.home : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs md:text-sm transition-all cursor-pointer",
              activeTab === "home"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40 shadow-sm"
                : "text-[#8F8F8F] hover:bg-[#333333]/60 hover:text-[#EDEDED]"
            )}
          >
            <Sparkles
              size={17}
              className={
                activeTab === "home" ? "text-[#3ECF8E]" : "text-[#8F8F8F]"
              }
            />
            {!effectiveCollapsed && <span>{t.home}</span>}
          </button>

          {/* Skills */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("skills");
              closeMobile();
            }}
            title={effectiveCollapsed ? t.skills : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs md:text-sm transition-all cursor-pointer",
              activeTab === "skills"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40 shadow-sm"
                : "text-[#8F8F8F] hover:bg-[#333333]/60 hover:text-[#EDEDED]"
            )}
          >
            <BookOpen
              size={17}
              className={activeTab === "skills" ? "text-[#3ECF8E]" : "text-[#8F8F8F]"}
            />
            {!effectiveCollapsed && <span>{t.skills}</span>}
          </button>

          {/* Minhas gerações */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("gallery");
              closeMobile();
            }}
            title={effectiveCollapsed ? t.myGenerations : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs md:text-sm transition-all cursor-pointer",
              activeTab === "gallery" && activeProjectId === null
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40 shadow-sm"
                : "text-[#8F8F8F] hover:bg-[#333333]/60 hover:text-[#EDEDED]"
            )}
          >
            <LayoutGrid
              size={17}
              className={
                activeTab === "gallery" && activeProjectId === null
                  ? "text-[#3ECF8E]"
                  : "text-[#8F8F8F]"
              }
            />
            {!effectiveCollapsed && <span>{t.myGenerations}</span>}
          </button>

          {/* Meus elementos */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("elements");
              closeMobile();
            }}
            title={effectiveCollapsed ? t.myElements : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs md:text-sm transition-all cursor-pointer",
              activeTab === "elements"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40 shadow-sm"
                : "text-[#8F8F8F] hover:bg-[#333333]/60 hover:text-[#EDEDED]"
            )}
          >
            <Shapes
              size={17}
              className={activeTab === "elements" ? "text-[#3ECF8E]" : "text-[#8F8F8F]"}
            />
            {!effectiveCollapsed && <span>{t.myElements}</span>}
          </button>

          {/* Meus favoritos */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("favorites");
              closeMobile();
            }}
            title={effectiveCollapsed ? t.myFavorites : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs md:text-sm transition-all cursor-pointer",
              activeTab === "favorites"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40 shadow-sm"
                : "text-[#8F8F8F] hover:bg-[#333333]/60 hover:text-[#EDEDED]"
            )}
          >
            <Star
              size={17}
              className={
                activeTab === "favorites"
                  ? "text-[#3ECF8E] fill-[#3ECF8E]"
                  : "text-[#8F8F8F]"
              }
            />
            {!effectiveCollapsed && <span>{t.myFavorites}</span>}
          </button>
        </nav>

        {/* PROJETOS SECTION */}
        <div className="pt-2 border-t border-[#3A3A3A]/80">
          {!effectiveCollapsed ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#8F8F8F]">
                  {t.projectsHeading(projects.length)}
                </span>
                <button
                  onClick={() => {
                    onCreateProject();
                    closeMobile();
                  }}
                  title={t.createProject}
                  className="flex items-center gap-1 text-[11px] font-bold text-[#3ECF8E] hover:text-[#6EE7B7] transition-colors cursor-pointer"
                >
                  <Plus size={14} />
                  <span>{t.newProjectShort}</span>
                </button>
              </div>

              {/* Project Search */}
              <div className="relative px-1">
                <Search
                  size={13}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#666666]"
                />
                <input
                  type="text"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder={t.searchProjects}
                  className="w-full pl-8 pr-2 py-1.5 rounded-lg border border-[#3A3A3A] bg-[#1C1C1C]/90 text-[11px] text-[#EDEDED] placeholder-[#666666] outline-none focus:border-[#3ECF8E]/60 transition-colors"
                />
              </div>

              {/* Projects List */}
              <div className="space-y-0.5 pt-1">
                {filteredProjects.map((p) => {
                  const isActive = activeProjectId === p.id;
                  const isMenuOpen = openMenuId === p.id;

                  return (
                    <div
                      key={p.id}
                      className={cn(
                        "group relative flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-medium transition-all cursor-pointer select-none",
                        isActive
                          ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40 font-semibold"
                          : "text-[#B5B5B5] hover:bg-[#333333]/60 hover:text-white"
                      )}
                      onClick={() => {
                        onSelectProject(p.id);
                        setActiveTab("studio");
                        closeMobile();
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-1">
                        <Folder
                          size={15}
                          className={cn(
                            "shrink-0",
                            isActive ? "text-[#3ECF8E]" : "text-[#666666] group-hover:text-[#B5B5B5]"
                          )}
                        />
                        <span className="truncate">{p.name}</span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {/* Pinned marker */}
                        {p.pinned && (
                          <span
                            title={t.pinnedToTop}
                            className="flex items-center text-[#3ECF8E]"
                          >
                            <Pin size={11} />
                          </span>
                        )}

                        {/* Three dots options */}
                        <div className="relative">
                          <button
                            type="button"
                            data-project-menu-trigger
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isMenuOpen) {
                                setOpenMenuId(null);
                                return;
                              }
                              const rect = e.currentTarget.getBoundingClientRect();
                              const asideRect = e.currentTarget
                                .closest("aside")
                                ?.getBoundingClientRect();
                              const menuWidth = 192;
                              const menuHeight = 290;
                              const sidebarEdge = asideRect ? asideRect.right : rect.right;
                              let left = Math.max(rect.right + 6, sidebarEdge + 8);
                              if (left + menuWidth > window.innerWidth - 8) {
                                left = Math.max(8, window.innerWidth - menuWidth - 8);
                              }
                              const top = Math.min(
                                Math.max(8, rect.top),
                                Math.max(8, window.innerHeight - menuHeight - 8)
                              );
                              setMenuPos({ top, left });
                              setOpenMenuId(p.id);
                            }}
                            className={cn(
                              "p-1 rounded-md text-[#8F8F8F] hover:text-white hover:bg-[#454545] transition-colors opacity-70 md:opacity-0 md:group-hover:opacity-100",
                              isMenuOpen && "opacity-100 bg-[#454545]"
                            )}
                            title={t.projectMoreOptions}
                          >
                            <MoreVertical size={13} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <button
                onClick={onCreateProject}
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#333333] text-[#3ECF8E] hover:bg-[#454545] transition-colors"
                title={t.newProject}
              >
                <Plus size={16} />
              </button>
            </div>
          )}
        </div>

        {/* BOTTOM LINKS */}
        <div className="pt-2 border-t border-[#3A3A3A]/80 space-y-1">
          {/* Gerações negadas */}
          <button
            onClick={() => {
              setActiveTab("denied");
              closeMobile();
            }}
            title={effectiveCollapsed ? t.deniedGenerations : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs transition-all cursor-pointer",
              activeTab === "denied"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40"
                : "text-[#666666] hover:bg-[#333333]/60 hover:text-[#8F8F8F]"
            )}
          >
            <ShieldAlert size={16} />
            {!effectiveCollapsed && <span>{t.deniedGenerations}</span>}
          </button>

          {/* Preços & Como funciona */}
          <button
            onClick={() => {
              setActiveTab("help");
              closeMobile();
            }}
            title={effectiveCollapsed ? t.pricingAndHelp : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs transition-all cursor-pointer",
              activeTab === "help"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40"
                : "text-[#666666] hover:bg-[#333333]/60 hover:text-[#8F8F8F]"
            )}
          >
            <HelpCircle size={16} />
            {!effectiveCollapsed && <span>{t.pricingAndHelp}</span>}
          </button>

          {/* Conectar a IA (MCP): abre o modal com endereço e passos */}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => {
              onOpenMcp();
              closeMobile();
            }}
            title={effectiveCollapsed ? t.connectMcp : undefined}
            className="w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs transition-all cursor-pointer text-[#666666] hover:bg-[#333333]/60 hover:text-[#8F8F8F]"
          >
            <Plug size={16} />
            {!effectiveCollapsed && <span>{t.connectMcp}</span>}
          </button>
        </div>
      </div>

      {/* Runware Balance Card */}
      <div className="p-3 border-t border-[#3A3A3A] shrink-0 bg-[#242424]">
        {!effectiveCollapsed ? (
          <div className="rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] p-3 shadow-inner">
            <div className="flex items-center justify-between text-xs text-[#8F8F8F] mb-1.5">
              <span>{t.runwareBalance}</span>
              <span
                className={
                  isNegative
                    ? "flex h-2 w-2 rounded-full bg-amber-400"
                    : balanceState === "ready"
                    ? "flex h-2 w-2 rounded-full bg-[#3ECF8E] animate-pulse"
                    : balanceState === "no-key" || balanceState === "invalid"
                      ? "flex h-2 w-2 rounded-full bg-[#3ECF8E]"
                      : balanceState === "loading"
                        ? "flex h-2 w-2 rounded-full bg-[#666666] animate-pulse"
                        : "flex h-2 w-2 rounded-full bg-[#666666]"
                }
              />
            </div>
            <div className="flex items-baseline justify-between">
              <div className="flex flex-col">
                <span className="text-base font-bold text-white font-mono">
                  {balanceLabel}
                </span>
              </div>
              <button
                onClick={() => {
                  openConfigModal();
                  closeMobile();
                }}
                className="text-[11px] font-semibold text-[#3ECF8E] hover:text-[#6EE7B7] transition-colors cursor-pointer"
              >
                {t.manageBalance}
              </button>
            </div>
            <p className={`text-[10px] mt-1.5 ${isNegative ? "text-amber-300" : "text-[#666666]"}`}>
              {isNegative ? t.balanceNegative : t.balanceCostNote}
            </p>
          </div>
        ) : (
          <button
            onClick={() => {
              openConfigModal();
              closeMobile();
            }}
            className="flex w-full items-center justify-center py-2 text-xs font-mono font-bold text-[#3ECF8E]"
            title={balanceTooltip}
          >
            {balanceLabel}
          </button>
        )}
      </div>

      <UserMenu collapsed={effectiveCollapsed} />

      {/* The dialogs live outside the list so closing the menu does not unmount them. */}
      <AlertDialog handle={archiveHandle}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia>
              <EyeOff size={18} />
            </AlertDialogMedia>
            <AlertDialogTitle>
              {archiveTarget ? t.hideProjectNamed(archiveTarget.name) : t.hideProjectTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t.hideDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction onClick={confirmArchive}>{t.hideAction}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog handle={deleteHandle}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia>
              <Trash2 size={18} />
            </AlertDialogMedia>
            <AlertDialogTitle>
              {deleteTarget ? t.deleteProjectNamed(deleteTarget.name) : t.deleteProjectTitle}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t.deleteDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              {t.deleteAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
    {openProject &&
      menuPos &&
      createPortal(
        <div
          ref={menuRef}
          style={{ top: menuPos.top, left: menuPos.left, zIndex: 1000 }}
          className="fixed w-48 rounded-xl border border-[#4A4A4A] bg-[#242424] p-1 shadow-xl shadow-black/80 animate-in fade-in"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={(e) => handleOpenInNewTab(openProject, e)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
          >
            <ExternalLink size={13} />
            <span>{t.openInNewTab}</span>
          </button>
          <button
            onClick={(e) => handleTogglePin(openProject, e)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
          >
            {openProject.pinned ? (
              <PinOff size={13} />
            ) : (
              <Pin size={13} />
            )}
            <span>{openProject.pinned ? t.unpin : t.pin}</span>
          </button>
          <button
            onClick={(e) => handleRename(openProject, e)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
          >
            <Edit3 size={13} />
            <span>{t.rename}</span>
          </button>
          <button
            onClick={(e) => handleCopyLink(openProject.id, e)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
          >
            {copiedId === openProject.id ? (
              <>
                <Check size={13} className="text-[#3ECF8E]" />
                <span className="text-[#3ECF8E]">{t.copied}</span>
              </>
            ) : (
              <>
                <Copy size={13} />
                <span>{t.copyLink}</span>
              </>
            )}
          </button>
          <button
            onClick={(e) => handleDuplicate(openProject, e)}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
          >
            <CopyPlus size={13} />
            <span>{t.duplicate}</span>
          </button>
          <div className="my-1 border-t border-[#3A3A3A]" />
          <AlertDialogTrigger
            handle={archiveHandle}
            render={
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId(null);
                  handleArchive(openProject);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
              >
                <EyeOff size={13} />
                <span>{t.hideAction}</span>
              </button>
            }
          />
          <AlertDialogTrigger
            handle={deleteHandle}
            render={
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setOpenMenuId(null);
                  handleDelete(openProject);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <Trash2 size={13} />
                <span>{t.deleteAction}</span>
              </button>
            }
          />
        </div>,
        document.body
      )}
    </>
  );
}
