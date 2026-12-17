"use client";

import React, { useState, useRef, useEffect, useMemo } from "react";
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
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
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
  /** Opens the share modal for this project. */
  onShareProject?: (project: ProjectItem) => void;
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
  onShareProject,
  onArchiveProject,
  mobileOpen = false,
  onCloseMobile,
}: SidebarProps) {
  const [projectSearch, setProjectSearch] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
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
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const filteredProjects = projects.filter((p) =>
    p.name.toLowerCase().includes(projectSearch.toLowerCase())
  );

  const hasBalance = balanceState === "ready" && balance !== null;
  const balanceLabel = hasBalance
    ? `$${balance.toFixed(4)}`
    : balanceState === "loading"
      ? "…"
      : balanceState === "no-key" || balanceState === "invalid"
        ? "Conectar chave"
        : "Indisponível";
  const collapsedBalanceLabel = hasBalance ? `$${balance.toFixed(2)}` : balanceLabel;
  const balanceTooltip = hasBalance ? `Saldo: $${balance.toFixed(4)} USD` : balanceLabel;

  const handleCopyLink = (projectId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const url = `${window.location.origin}/p/${projectId}`;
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

  const handleShare = (project: ProjectItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenMenuId(null);
    onShareProject?.(project);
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
        "fixed left-0 top-0 bottom-0 z-40 flex flex-col border-r border-[#3A3A3A] bg-[#242424]/95 backdrop-blur-md transition-all duration-300",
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
          {/* Official Boia Lifebuoy Icon */}
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#1C1C1C] border border-[#4A4A4A] shadow-md shadow-black/40 overflow-hidden">
            <svg viewBox="0 0 32 32" className="h-6 w-6">
              <path
                fill="#242424"
                d="M7.2 0H24.8C28.78 0 32 3.22 32 7.2V24.8C32 28.78 28.78 32 24.8 32H7.2C3.22 32 0 28.78 0 24.8V7.2C0 3.22 3.22 0 7.2 0Z"
              />
              <path
                fill="#FFFFFF"
                d="M13.67 21.62C13.66 21.61 13.65 21.61 13.63 21.6C14.36 21.91 15.16 22.08 16 22.08C16.82 22.08 17.61 21.92 18.33 21.62L20.65 27.24C19.22 27.83 17.65 28.16 16 28.16C14.35 28.16 12.78 27.83 11.35 27.24ZM20.65 4.76 18.33 10.38C17.61 10.08 16.82 9.92 16 9.92C15.18 9.92 14.39 10.08 13.67 10.38L11.35 4.76C12.78 4.17 14.35 3.84 16 3.84C17.65 3.84 19.22 4.17 20.65 4.76ZM28.16 16C28.16 17.65 27.83 19.22 27.24 20.65L21.62 18.33C21.92 17.61 22.08 16.82 22.08 16C22.08 15.18 21.92 14.39 21.62 13.67L27.24 11.35C27.83 12.78 28.16 14.35 28.16 16ZM4.76 11.35 10.38 13.67C10.08 14.39 9.92 15.18 9.92 16C9.92 16.82 10.08 17.61 10.38 18.33L4.76 20.65C4.17 19.22 3.84 17.65 3.84 16C3.84 14.35 4.17 12.78 4.76 11.35Z"
              />
              <path
                fill="#3ECF8E"
                d="M20.65 4.76C23.63 6 26 8.37 27.24 11.35L21.62 13.67C21 12.19 19.81 11 18.33 10.38L20.65 4.76ZM20.65 27.24 18.33 21.62C19.81 21 21 19.81 21.62 18.33L27.24 20.65C26 23.63 23.63 26 20.65 27.24ZM4.76 11.35C6 8.37 8.37 6 11.35 4.76L13.67 10.38C12.19 11 11 12.19 10.38 13.67L4.76 11.35ZM13.67 21.62 11.35 27.24C8.37 26 6 23.63 4.76 20.65L10.38 18.33C11 19.81 12.19 21 13.67 21.62Z"
              />
            </svg>
          </div>

          {!effectiveCollapsed && (
            <div className="flex flex-col">
              <span className="font-extrabold tracking-tight text-lg text-[#FFFFFF] leading-tight">
                boia
              </span>
              <span className="text-[10px] text-[#8F8F8F] tracking-wider uppercase font-semibold">
                Estúdio IA
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => setCollapsed(!collapsed)}
          className="hidden md:flex h-7 w-7 items-center justify-center rounded-lg border border-[#3A3A3A] text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors cursor-pointer"
          title={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
          aria-label={collapsed ? "Expandir menu lateral" : "Recolher menu lateral"}
        >
          {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
        </button>

        <button
          type="button"
          onClick={closeMobile}
          className="flex md:hidden h-7 w-7 items-center justify-center rounded-lg border border-[#3A3A3A] text-[#8F8F8F] hover:bg-[#333333] hover:text-[#EDEDED] transition-colors cursor-pointer"
          aria-label="Fechar menu"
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
            title={effectiveCollapsed ? "Início" : undefined}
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
            {!effectiveCollapsed && <span>Início</span>}
          </button>

          {/* Minhas gerações */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("gallery");
              closeMobile();
            }}
            title={effectiveCollapsed ? "Minhas gerações" : undefined}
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
            {!effectiveCollapsed && <span>Minhas gerações</span>}
          </button>

          {/* Meus elementos */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("elements");
              closeMobile();
            }}
            title={effectiveCollapsed ? "Meus elementos" : undefined}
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
            {!effectiveCollapsed && <span>Meus elementos</span>}
          </button>

          {/* Skills */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("skills");
              closeMobile();
            }}
            title={effectiveCollapsed ? "Skills" : undefined}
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
            {!effectiveCollapsed && <span>Skills</span>}
          </button>

          {/* Meus favoritos */}
          <button
            onClick={() => {
              onSelectProject(null);
              setActiveTab("favorites");
              closeMobile();
            }}
            title={effectiveCollapsed ? "Meus favoritos" : undefined}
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
            {!effectiveCollapsed && <span>Meus favoritos</span>}
          </button>
        </nav>

        {/* PROJETOS SECTION */}
        <div className="pt-2 border-t border-[#3A3A3A]/80">
          {!effectiveCollapsed ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#8F8F8F]">
                  Projetos ({projects.length})
                </span>
                <button
                  onClick={() => {
                    onCreateProject();
                    closeMobile();
                  }}
                  title="Criar novo projeto"
                  className="flex items-center gap-1 text-[11px] font-bold text-[#3ECF8E] hover:text-[#6EE7B7] transition-colors cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Novo</span>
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
                  placeholder="Buscar projeto..."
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
                            title="Projeto fixado no topo"
                            className="flex items-center text-[#3ECF8E]"
                          >
                            <Pin size={11} />
                          </span>
                        )}

                        {/* Three dots options */}
                        <div className="relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenMenuId(isMenuOpen ? null : p.id);
                            }}
                            className={cn(
                              "p-1 rounded-md text-[#8F8F8F] hover:text-white hover:bg-[#454545] transition-colors opacity-70 md:opacity-0 md:group-hover:opacity-100",
                              isMenuOpen && "opacity-100 bg-[#454545]"
                            )}
                            title="Mais opções do projeto"
                          >
                            <MoreVertical size={13} />
                          </button>

                          {/* Context Menu Dropdown */}
                          {isMenuOpen && (
                            <div
                              ref={menuRef}
                              className="absolute right-0 top-6 z-50 w-48 rounded-xl border border-[#4A4A4A] bg-[#242424] p-1 shadow-xl shadow-black/80 animate-in fade-in"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <button
                                onClick={(e) => handleOpenInNewTab(p, e)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
                              >
                                <ExternalLink size={13} />
                                <span>Abrir em nova aba</span>
                              </button>
                              <button
                                onClick={(e) => handleTogglePin(p, e)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
                              >
                                {p.pinned ? (
                                  <PinOff size={13} />
                                ) : (
                                  <Pin size={13} />
                                )}
                                <span>{p.pinned ? "Desafixar" : "Fixar no topo"}</span>
                              </button>
                              <button
                                onClick={(e) => handleRename(p, e)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
                              >
                                <Edit3 size={13} />
                                <span>Editar nome</span>
                              </button>
                              <button
                                onClick={(e) => handleCopyLink(p.id, e)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
                              >
                                {copiedId === p.id ? (
                                  <>
                                    <Check size={13} className="text-[#3ECF8E]" />
                                    <span className="text-[#3ECF8E]">Copiado!</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={13} />
                                    <span>Copiar link</span>
                                  </>
                                )}
                              </button>
                              <button
                                onClick={(e) => handleDuplicate(p, e)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
                              >
                                <CopyPlus size={13} />
                                <span>Duplicar</span>
                              </button>
                              <button
                                onClick={(e) => handleShare(p, e)}
                                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
                              >
                                <Users size={13} />
                                <span>Compartilhar</span>
                              </button>
                              <div className="my-1 border-t border-[#3A3A3A]" />
                              <AlertDialogTrigger
                                handle={archiveHandle}
                                render={
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setOpenMenuId(null);
                                      handleArchive(p);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#B5B5B5] hover:bg-[#333333] hover:text-white transition-colors"
                                  >
                                    <EyeOff size={13} />
                                    <span>Ocultar</span>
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
                                      handleDelete(p);
                                    }}
                                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-rose-400 hover:bg-rose-500/10 transition-colors"
                                  >
                                    <Trash2 size={13} />
                                    <span>Excluir</span>
                                  </button>
                                }
                              />
                            </div>
                          )}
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
                title="Novo projeto"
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
            title={effectiveCollapsed ? "Gerações negadas" : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs transition-all cursor-pointer",
              activeTab === "denied"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40"
                : "text-[#666666] hover:bg-[#333333]/60 hover:text-[#8F8F8F]"
            )}
          >
            <ShieldAlert size={16} />
            {!effectiveCollapsed && <span>Gerações negadas</span>}
          </button>

          {/* Preços & Como funciona */}
          <button
            onClick={() => {
              setActiveTab("help");
              closeMobile();
            }}
            title={effectiveCollapsed ? "Preços & Como funciona" : undefined}
            className={cn(
              "w-full flex items-center gap-3 px-3 py-2 rounded-xl font-medium text-xs transition-all cursor-pointer",
              activeTab === "help"
                ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40"
                : "text-[#666666] hover:bg-[#333333]/60 hover:text-[#8F8F8F]"
            )}
          >
            <HelpCircle size={16} />
            {!effectiveCollapsed && <span>Preços & Como funciona</span>}
          </button>
        </div>
      </div>

      {/* Runware Balance Card */}
      <div className="p-3 border-t border-[#3A3A3A] shrink-0 bg-[#242424]">
        {!effectiveCollapsed ? (
          <div className="rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] p-3 shadow-inner">
            <div className="flex items-center justify-between text-xs text-[#8F8F8F] mb-1.5">
              <span>Saldo Runware</span>
              <span
                className={
                  balanceState === "ready"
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
                Gerenciar
              </button>
            </div>
            <p className="text-[10px] text-[#666666] mt-1.5">
              Preço de custo real por geração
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
            {collapsedBalanceLabel}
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
              {archiveTarget ? `Ocultar "${archiveTarget.name}"?` : "Ocultar projeto?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              O projeto sai da lista, mas continua em Minhas gerações. Dá para
              mostrar de novo depois.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmArchive}>Ocultar</AlertDialogAction>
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
              {deleteTarget ? `Excluir "${deleteTarget.name}"?` : "Excluir projeto?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              O projeto sai da lista. As gerações dele continuam em Minhas
              gerações.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </aside>
    </>
  );
}
