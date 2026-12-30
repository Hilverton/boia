"use client";

import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import {
  Sparkles,
  Sliders,
  ChevronDown,
  Check,
  Zap,
  X,
  Image as ImageIcon,
  Film,
  AtSign,
  Minus,
  Plus,
  Loader2,
  Search,
  Paperclip,
  WandSparkles,
  Clapperboard,
  Images,
  ArrowLeftRight,
  Music,
  AudioLines,
  Maximize2,
  Minimize2,
} from "lucide-react";
import {
  AspectRatio,
  ElementTag,
  GenerationItem,
  ModelMode,
  ModelQuality,
  Skill,
  UploadItem,
} from "@/types";
import { cn } from "@/lib/utils";
import { PromptHighlight } from "@/components/PromptHighlight";
import { useLocale, useMessages } from "@/i18n/client";
import { composerMessages, type ComposerCopy } from "@/i18n/messages/studio-composer";
import { useRunwareCatalog } from "@/hooks/useRunwareCatalog";
import { useRunwareSchema } from "@/hooks/useRunwareSchema";
import { type UiModel } from "@/lib/runware/model-adapter";
import { estimateConfiguredPrice, formatUsd } from "@/lib/runware/pricing";
import {
  ReferencePicker,
  type PickerSelection,
  type PickerTab,
  type UploadEntry,
  type UploadResult,
} from "@/components/ReferencePicker";
import {
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
} from "@/components/ui/slider";
import { shrinkImage } from "@/lib/image-shrink";
import {
  MAX_ATTACHMENTS,
  MAX_REQUEST_MEDIA_CHARS,
  isImageType,
  totalMediaChars,
} from "@/lib/attachments";
import { imageFactsFromDataUrl } from "@/lib/image-facts";
import {
  audioDataUrlToBlob,
  audioFileError,
  audioReferenceLimit,
  isAudioCandidate,
  readAudioDataUrl,
  readAudioDuration,
} from "@/lib/audio-reference";
import {
  isVideoCandidate,
  readVideoDuration,
  videoFileError,
} from "@/lib/video-reference";
import { validateInputImages } from "@/lib/runware/constraints";
import {
  MAX_FRAME_IMAGES,
  frameImageLimit,
  validateFrameImageCount,
  type FrameSlot,
} from "@/lib/runware/frame-images";
import { extractHandles } from "@/lib/runware/prompt-refs";
import { mediaTagNumbering, remapMediaTags, type MediaCounts } from "@/lib/media-tags";
import { nearestAspectRatio, reachableAspectRatios } from "@/lib/runware/dimensions";
import {
  applySkillPlan,
  attachmentOverflow,
  baseAttachmentIds,
  buildLabelIndex,
  isCurrentApply,
  nextUndoState,
  removeAddedIds,
  rewriteMaterialRefs,
  shouldAttachMaterials,
  shouldConsumeSkill,
} from "@/lib/skill-apply";
import { useBilling } from "@/components/billing/BillingProvider";
import { billingDenialCode, billingErrorText } from "@/components/billing/billing-state";
import { SkillPickerMenu } from "@/components/SkillPickerMenu";
import { Tooltip } from "@/components/ui/tooltip";
import {
  insertHandles,
  applyMention,
  applySlash,
  removeHandle,
  filterMentionCandidates,
  findMentionQuery,
  findSlashQuery,
} from "@/lib/mentions";

interface PoolItem {
  id: string;
  /** Images are shrunk data URLs; videos keep preview URL (plus File for uploads); audio is an MP3 data URL. */
  kind: "image" | "video" | "audio";
  dataUrl: string;
  videoUrl?: string;
  videoFile?: File;
  label: string;
  genId?: string;
  /** Audio or uploaded video: from the file's metadata when it was stored. */
  durationSeconds?: number;
  /** Persisted upload row id when the item lives in the `uploads` bucket (absent for generations/skills). */
  uploadId?: string;
  /** Signed URL of the persisted upload, used for preview and lazy download after reload. */
  url?: string;
  mimeType?: string;
}

/**
 * Popup that opens directly above its trigger. It renders into `document.body`
 * with fixed positioning: the controls row is `overflow-x-auto` (an absolute
 * child would be clipped) and the composer glass has a backdrop filter (a fixed
 * child would be positioned against the glass, not the viewport). It follows the
 * trigger on resize and on any scroll while open. Below `sm` it spans the
 * viewport minus 8px margins. Opening and closing stay with the caller.
 */
function AnchoredMenu({
  anchorRef,
  open,
  className,
  children,
}: {
  anchorRef: React.RefObject<HTMLElement | null>;
  open: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; bottom: number; mobile: boolean } | null>(
    null,
  );

  const reposition = useCallback(() => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const menuWidth = menuRef.current?.offsetWidth ?? 0;
    setPlace({
      // Left edge of the trigger, kept inside the viewport with 8px margins.
      left: Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8)),
      // 8px above the trigger (the former `mb-2`). It never flips below.
      bottom: window.innerHeight - rect.top + 8,
      // Tailwind's `sm` breakpoint: below it the menu spans the viewport.
      mobile: !window.matchMedia("(min-width: 40rem)").matches,
    });
  }, [anchorRef]);

  // Layout effect: the position is known before the first paint.
  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    window.addEventListener("resize", reposition);
    // Capture: a scroll of the controls row does not bubble up to the window.
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, reposition]);

  // Only mounted while open, so `document` is never touched during SSR.
  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={menuRef}
      className={cn("fixed z-30", className)}
      style={
        place === null
          ? { visibility: "hidden" }
          : place.mobile
            ? // `width: auto` overrides the `w-full` of the popup below `sm`.
              { left: 8, right: 8, width: "auto", bottom: place.bottom }
            : { left: place.left, bottom: place.bottom }
      }
    >
      {children}
    </div>,
    document.body,
  );
}

interface PromptComposerProps {
  onGenerate: (
    prompt: string,
    model: UiModel,
    aspect: AspectRatio,
    quality: ModelQuality,
    count: number,
    attachments?: string[],
    video?: { duration?: number; resolution?: string },
    negativePrompt?: string,
    /** Generations picked as video references (their stored media is signed server-side). */
    referenceVideoIds?: string[],
    /** First and last frame, as image data URLs, when the frames mode is active. */
    frameImages?: string[],
    /**
     * Audio references (MP3 data URLs, in order), for models that take audio in video mode. The
     * caller uploads them as files when the generation is sent; they are not in the JSON body.
     */
    referenceAudios?: string[],
    /**
     * Uploaded video references (MP4/WebM Files, in order), for models that take `referenceVideos`.
     * The caller uploads them to `/api/runware/video-upload` when generating.
     */
    referenceVideoFiles?: File[],
  ) => void;
  isGenerating: boolean;
  /** Model the user chose; held by the parent so it survives a change of page. */
  pickedModel: UiModel | null;
  setPickedModel: (model: UiModel | null) => void;
  aspectRatio: AspectRatio;
  setAspectRatio: (ar: AspectRatio) => void;
  quality: ModelQuality;
  setQuality: (q: ModelQuality) => void;
  batchCount: number;
  setBatchCount: (c: number) => void;
  mode: ModelMode;
  setMode: (m: ModelMode) => void;
  elements: ElementTag[];
  generations: GenerationItem[];
  pendingMention: string | null;
  onMentionConsumed: () => void;
  /** A skill picked in the `/skills` screen, waiting to be applied to the composer. */
  pendingSkill?: Skill | null;
  onPendingSkillConsumed?: () => void;
  /** A finished generation the user picked in the gallery to attach as a reference. */
  pendingReference: GenerationItem | null;
  onReferenceConsumed: () => void;
  /** The home page embeds the composer in the flow instead of floating it. */
  inline?: boolean;
  /** One-row layout with the mode rail on the left, as on the home page. */
  compact?: boolean;
  /** Left offset class on desktop when floating beside the sidebar. */
  floatingOffsetClass?: string;
}

/** First frame of the video as a PNG file: the models take images as references. */
async function videoFrameFile(blob: Blob, fileName: string): Promise<File> {
  const url = URL.createObjectURL(blob);
  try {
    const video = document.createElement("video");
    video.preload = "auto";
    video.muted = true;
    video.playsInline = true;
    video.src = url;
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve();
      video.onerror = () => reject(new Error("video decode failed"));
    });
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error("video has no frame");
    }
    // A little into the clip: the first frame is often a fade-in.
    if (Number.isFinite(video.duration) && video.duration > 0.6) {
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
        video.currentTime = 0.5;
      });
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas unavailable");
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const frame = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!frame) throw new Error("frame unavailable");
    return new File([frame], fileName, { type: "image/png" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The media of a finished generation as a file, ready to be shrunk and attached. */
async function generationMediaFile(generation: GenerationItem, copy: ComposerCopy): Promise<File> {
  const source = generation.type === "video" ? generation.videoUrl : generation.imageUrl;
  if (!source) throw new Error("missing media");
  const response = await fetch(source, { credentials: "omit" });
  if (!response.ok) throw new Error("fetch failed");
  const blob = await response.blob();
  const label = generation.prompt.slice(0, 40) || copy.generationLabel;
  if (generation.type === "video") return videoFrameFile(blob, `${label} ${copy.frameSuffix}`);
  return new File([blob], label, { type: blob.type || "image/png" });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === "string"
        ? resolve(reader.result)
        : reject(new Error("unexpected data URL"));
    reader.onerror = () => reject(reader.error ?? new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

const IMAGE_DATA_URL_RE = /^data:image\/(?:png|jpeg|webp);base64,/;

/**
 * Fetches a persisted upload from its signed URL and turns it into the same fields a fresh upload
 * keeps in the pool: an image data URL, a video File, or an audio data URL.
 */
async function materializeUploadItem(item: PoolItem, url: string): Promise<PoolItem> {
  const response = await fetch(url, { credentials: "omit", cache: "no-store" });
  if (!response.ok) throw new Error("upload fetch failed");
  const blob = await response.blob();
  if (item.kind === "image") {
    const typed = blob.type.startsWith("image/")
      ? blob
      : new Blob([await blob.arrayBuffer()], { type: item.mimeType || "image/webp" });
    const dataUrl = await blobToDataUrl(typed);
    if (!IMAGE_DATA_URL_RE.test(dataUrl)) throw new Error("unexpected image data");
    return { ...item, dataUrl, url };
  }
  if (item.kind === "video") {
    const type = blob.type.startsWith("video/") ? blob.type : item.mimeType || "video/mp4";
    const videoFile = new File([blob], item.label || "Vídeo", { type });
    return { ...item, videoFile, videoUrl: item.videoUrl || url, url };
  }
  const typed =
    blob.type === "audio/mpeg"
      ? blob
      : new Blob([await blob.arrayBuffer()], { type: "audio/mpeg" });
  const dataUrl = await readAudioDataUrl(typed);
  return { ...item, dataUrl, url };
}

async function uploadToLibrary(
  file: Blob,
  label: string,
  copy: ComposerCopy,
  durationSeconds?: number,
): Promise<UploadItem> {
  const form = new FormData();
  form.append("file", file, label || "upload");
  form.append("label", label);
  if (durationSeconds !== undefined && Number.isFinite(durationSeconds)) {
    form.append("durationSeconds", String(durationSeconds));
  }
  let response: Response;
  try {
    response = await fetch("/api/uploads", { method: "POST", body: form });
  } catch {
    throw new Error(copy.uploadFailed);
  }
  const payload = (await response.json().catch(() => null)) as {
    upload?: UploadItem;
    error?: unknown;
  } | null;
  if (!response.ok || !payload?.upload) {
    throw new Error(
      typeof payload?.error === "string" ? payload.error : copy.uploadSaveFailed,
    );
  }
  return payload.upload;
}

interface AttachMediaContext {
  copy: ComposerCopy;
  addToPool: (items: PoolItem[]) => void;
  /** `base` undefined appends to the current attachments. */
  attach: (ids: string[], base?: string[]) => void;
  poolItemFor: (genId: string) => PoolItem | undefined;
  constraintError: (dataUrl: string) => string | null;
  setAttaching: React.Dispatch<React.SetStateAction<number>>;
  setAttachError: (message: string | null) => void;
}

/** Stores a generation in the composer pool and attaches it (optionally replacing every other). */
async function storeGenerationInPool(
  generation: GenerationItem,
  ctx: AttachMediaContext,
  constraintError: (dataUrl: string) => string | null,
): Promise<string | null> {
  const known = ctx.poolItemFor(generation.id);
  if (known) return known.id;
  ctx.setAttaching((n) => n + 1);
  try {
    const file = await generationMediaFile(generation, ctx.copy);
    const dataUrl = await shrinkImage(file);
    const violation = constraintError(dataUrl);
    if (violation) {
      ctx.setAttachError(violation);
      return null;
    }
    const id = crypto.randomUUID();
    ctx.addToPool([
      {
        id,
        kind: "image",
        dataUrl,
        label: file.name || generation.prompt.slice(0, 40) || ctx.copy.generationLabel,
        genId: generation.id,
      },
    ]);
    return id;
  } catch {
    ctx.setAttachError(ctx.copy.generatedMediaFailed);
    return null;
  } finally {
    ctx.setAttaching((n) => n - 1);
  }
}

async function attachGeneration(
  generation: GenerationItem,
  ctx: AttachMediaContext,
  replace: boolean,
): Promise<void> {
  const id = await storeGenerationInPool(generation, ctx, ctx.constraintError);
  if (id) ctx.attach([id], replace ? [] : undefined);
}

const ASPECT_RATIOS: { value: AspectRatio; ratioDisplay: string }[] = [
  { value: "1:1", ratioDisplay: "1:1" },
  { value: "16:9", ratioDisplay: "16:9" },
  { value: "9:16", ratioDisplay: "9:16" },
  { value: "4:5", ratioDisplay: "4:5" },
  { value: "5:4", ratioDisplay: "5:4" },
  { value: "3:2", ratioDisplay: "3:2" },
  { value: "2:3", ratioDisplay: "2:3" },
  { value: "4:3", ratioDisplay: "4:3" },
  { value: "3:4", ratioDisplay: "3:4" },
  { value: "21:9", ratioDisplay: "21:9" },
];

/** Outline rectangle matching an aspect ratio (e.g. "16:9" renders wide, "9:16" tall). */
function AspectRatioGlyph({ value, className }: { value: string; className?: string }) {
  const [w, h] = value.split(":").map(Number);
  const ratio = w > 0 && h > 0 ? w / h : 1;
  const boxW = 18;
  const boxH = 14;
  const rectW = ratio >= boxW / boxH ? boxW : boxH * ratio;
  const rectH = ratio >= boxW / boxH ? boxW / ratio : boxH;
  return (
    <svg
      width={boxW}
      height={boxH}
      viewBox={`0 0 ${boxW} ${boxH}`}
      className={className}
      aria-hidden="true"
    >
      <rect
        x={(boxW - rectW) / 2}
        y={(boxH - rectH) / 2}
        width={rectW}
        height={rectH}
        rx={2}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
      />
    </svg>
  );
}

const QUALITIES: { value: ModelQuality; label: string }[] = [
  { value: "1K", label: "1K" },
  { value: "2K", label: "2K" },
  { value: "4K", label: "4K" },
];

/** The pool items of `ids`, in that order; an id the pool does not hold is skipped. */
function poolItemsOf(ids: readonly string[], source: readonly PoolItem[]): PoolItem[] {
  return ids.flatMap((id) => {
    const item = source.find((x) => x.id === id);
    return item ? [item] : [];
  });
}

/**
 * The prompt after the attachments went from `previous` to `next`: its media tags follow their
 * attachments to the new numbers, and the tag of an attachment that left goes with it.
 */
function renumberPromptTags(
  text: string,
  previous: readonly PoolItem[],
  next: readonly PoolItem[],
  elements: ReadonlyMap<string, ElementTag>,
): string {
  return remapMediaTags(
    text,
    mediaTagNumbering(previous),
    mediaTagNumbering(next),
    (handle) => elements.has(handle),
  );
}

export function PromptComposer({
  onGenerate,
  isGenerating,
  pickedModel,
  setPickedModel,
  aspectRatio,
  setAspectRatio,
  quality,
  setQuality,
  batchCount,
  setBatchCount,
  mode,
  setMode,
  elements,
  generations,
  pendingMention,
  onMentionConsumed,
  pendingSkill = null,
  onPendingSkillConsumed,
  pendingReference,
  onReferenceConsumed,
  inline = false,
  compact = false,
  floatingOffsetClass,
}: PromptComposerProps) {
  const t = useMessages(composerMessages);
  const reportBillingDenial = useBilling().reportDenial;
  const locale = useLocale();
  const [mounted, setMounted] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [negativePrompt, setNegativePrompt] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showModelMenu, setShowModelMenu] = useState(false);
  const [showAspectMenu, setShowAspectMenu] = useState(false);
  const [showQualityMenu, setShowQualityMenu] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [showVideoMenu, setShowVideoMenu] = useState(false);
  const [showVideoModeMenu, setShowVideoModeMenu] = useState(false);
  // Video input is either references (images/videos) or the first and last frame.
  const [videoInputMode, setVideoInputMode] = useState<"references" | "frames">("references");
  const [frameIds, setFrameIds] = useState<{ first?: string; last?: string }>({});
  const [framePickerSlot, setFramePickerSlot] = useState<FrameSlot | null>(null);
  // Video options are kept per model: switching model drops them and the schema defaults apply.
  const [videoPick, setVideoPick] = useState<{
    modelId: string;
    duration?: number;
    resolution?: string;
  } | null>(null);
  const [caret, setCaret] = useState(0);
  const [highlighted, setHighlighted] = useState(0);
  const [mentionDismissed, setMentionDismissed] = useState(false);

  // Wrappers of the popups that open above their trigger (see AnchoredMenu).
  const modelAnchorRef = useRef<HTMLDivElement>(null);
  const aspectAnchorRef = useRef<HTMLDivElement>(null);
  const qualityAnchorRef = useRef<HTMLDivElement>(null);
  const videoAnchorRef = useRef<HTMLDivElement>(null);
  const videoModeAnchorRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  // Images attached by upload or paste; sent as reference images with the prompt.
  // Uploads (persisted in Storage, hydrated on load), generations and skill materials in the
  // composer pool; `attachedIds` are the ones sent with the next prompt.
  const [pool, setPool] = useState<PoolItem[]>([]);
  const poolRef = useRef<PoolItem[]>([]);
  const blobUrlsRef = useRef<string[]>([]);
  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
    };
  }, []);
  const [attachedIds, setAttachedIds] = useState<string[]>([]);
  const attachedRef = useRef<string[]>([]);
  // The render-time drop of audio chips (below) changes the state without a handler: the ref follows the committed list.
  useLayoutEffect(() => {
    attachedRef.current = attachedIds;
  }, [attachedIds]);
  const [picker, setPicker] = useState<PickerTab | null>(null);
  const attachments = attachedIds.flatMap((id) => {
    const item = pool.find((x) => x.id === id);
    return item ? [item] : [];
  });
  const [attaching, setAttaching] = useState(0);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  // Skills: loaded on demand and cached in memory for 60 s per mount.
  const [showSkillMenu, setShowSkillMenu] = useState(false);
  const [skillSearch, setSkillSearch] = useState("");
  const [skillHighlighted, setSkillHighlighted] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [skillsLoading, setSkillsLoading] = useState(false);
  const [skillsError, setSkillsError] = useState<string | null>(null);
  const skillsCacheRef = useRef<{ items: Skill[]; loadedAt: number } | null>(null);
  // O modal de planos abre no primeiro 402 de /api/skills desta página; depois só a mensagem inline (N3).
  const billingDenialReportedRef = useRef(false);
  const skillsRequestRef = useRef(0);
  // The applied skill is the one shown in the undo chip.
  const [appliedSkill, setAppliedSkill] = useState<Skill | null>(null);
  const [skillUndo, setSkillUndo] = useState<{
    prompt: string;
    mode: ModelMode;
    /** Only the attachments this skill added: undo removes them and nothing else. */
    addedIds: string[];
  } | null>(null);
  // A skill is being applied: the menu and the submit wait for the download.
  const [applyingSkill, setApplyingSkill] = useState(false);
  // The last apply wins: an apply whose id changed is discarded.
  const applyIdRef = useRef(0);

  useEffect(() => {
    // Deferred by one microtask: the composer only renders on the client, after hydration.
    void Promise.resolve().then(() => setMounted(true));
  }, []);

  // Taller prompt box for reviewing long text.
  const [expanded, setExpanded] = useState(false);

  // Auto-resize textarea
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (expanded) {
      // Leaves room for the composer bars on short screens.
      textarea.style.height = "max(180px, min(60dvh, calc(100dvh - 320px)))";
      return;
    }
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 180)}px`;
  }, [prompt, expanded]);

  // A tag coming from an element card lands at the end of the prompt. The
  // prompt is adjusted during render (the value that arrived is remembered so
  // the same tag is not appended twice); the effect only moves the focus and
  // tells the parent the tag was taken.
  const [consumedMention, setConsumedMention] = useState<string | null>(null);
  if (pendingMention === null && consumedMention !== null) {
    // The parent cleared the tag: the next arrival of the same one is a new request.
    setConsumedMention(null);
  } else if (pendingMention !== null && pendingMention !== consumedMention) {
    setConsumedMention(pendingMention);
    const needsSpace = prompt.length > 0 && !/\s$/.test(prompt);
    setPrompt(`${prompt}${needsSpace ? " " : ""}${pendingMention} `);
    setCaret(prompt.length + (needsSpace ? 1 : 0) + pendingMention.length + 1);
  }

  useEffect(() => {
    if (!mounted || consumedMention === null) return;
    if (textareaRef.current) {
      textareaRef.current.focus();
      const end = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(end, end);
    }
  }, [mounted, consumedMention]);

  const consumedRef = useRef<string | null>(null);
  useEffect(() => {
    if (consumedMention === null) {
      // The parent cleared the tag: the next arrival of the same one is a new request.
      consumedRef.current = null;
      return;
    }
    if (consumedRef.current === consumedMention) return;
    consumedRef.current = consumedMention;
    onMentionConsumed();
  }, [consumedMention, onMentionConsumed]);

  const mentionQuery =
    !mentionDismissed ? findMentionQuery(prompt, caret) : null;
  const mentionText = mentionQuery?.query;
  // `/` is the sibling of `@`: at the start of a word it opens the skills menu.
  const slashQuery = !slashDismissed ? findSlashQuery(prompt, caret) : null;
  const slashActive = slashQuery !== null;
  const skillMenuOpen = showSkillMenu || slashActive;
  const skillQuery = slashActive ? slashQuery.query : skillSearch;
  const skillNeedle = skillQuery.trim().toLowerCase();
  const filteredSkills = skillNeedle
    ? skills.filter((skill) => skill.name.toLowerCase().includes(skillNeedle))
    : skills;

  /** Fetches `/api/skills` once per mount; `force` refreshes a stale cache. */
  const loadSkills = useCallback(async (force = false) => {
    const cached = skillsCacheRef.current;
    if (!force && cached && Date.now() - cached.loadedAt < 60_000) {
      setSkills(cached.items);
      setSkillsError(null);
      return;
    }
    const requestId = ++skillsRequestRef.current;
    setSkillsLoading(true);
    setSkillsError(null);
    try {
      const response = await fetch("/api/skills", { cache: "no-store" });
      if (!response.ok) {
        // A 402 (plano) carries its message and opens the plans modal; other failures keep the generic text.
        const data: unknown = await response.json().catch(() => null);
        if (requestId !== skillsRequestRef.current) return;
        if (billingDenialCode(data) !== null && !billingDenialReportedRef.current) {
          billingDenialReportedRef.current = true;
          reportBillingDenial(data);
        }
        setSkillsError(billingErrorText(data, t.skillsLoadFailed));
        return;
      }
      const payload = (await response.json()) as { skills?: Skill[] };
      const items = Array.isArray(payload.skills) ? payload.skills : [];
      if (requestId !== skillsRequestRef.current) return;
      skillsCacheRef.current = { items, loadedAt: Date.now() };
      setSkills(items);
    } catch {
      if (requestId !== skillsRequestRef.current) return;
      setSkillsError(t.skillsLoadFailed);
    } finally {
      if (requestId === skillsRequestRef.current) setSkillsLoading(false);
    }
  }, [t, reportBillingDenial]);

  /** Reuses the in-memory cache until it is 60 s old, then reloads on open. */
  const ensureSkillsLoaded = useCallback(
    (force = false) => {
      const cached = skillsCacheRef.current;
      if (!force && cached && Date.now() - cached.loadedAt < 60_000) {
        setSkills(cached.items);
        setSkillsError(null);
        return;
      }
      void loadSkills(force);
    },
    [loadSkills],
  );

  useEffect(() => {
    if (slashActive) ensureSkillsLoaded();
  }, [slashActive, ensureSkillsLoaded]);

  const citedHandles = React.useMemo(
    () => extractHandles(prompt),
    [prompt],
  );
  const elementsByHandle = React.useMemo(() => {
    const map = new Map<string, ElementTag>();
    for (const element of elements) {
      if (element.handle) map.set(element.handle, element);
    }
    return map;
  }, [elements]);

  // Real Runware catalog; the hook debounces the search term and filters by kind
  const { models: fetchedModels, loading, error } = useRunwareCatalog({
    kind: mode,
    q: showModelMenu ? modelSearch : "",
  });
  // The hook keeps the previous list while a new request is in flight: never show the other kind
  const models = React.useMemo(
    () => fetchedModels.filter((m) => m.type === mode),
    [fetchedModels, mode],
  );

  // Effective model is derived during render (no setState in an effect). A picked model stays
  // selected while the user searches; the first catalog entry is only the initial default.
  const effectiveModel =
    (pickedModel && pickedModel.type === mode ? pickedModel : null) ?? models[0] ?? null;

  const { schema, loading: schemaLoading } = useRunwareSchema(effectiveModel?.id ?? null);
  // The schema of the effective model is the one that says whether it takes
  // reference images. While it is not loaded there is no answer yet: a freshly
  // mounted composer has no catalog, so `canAttach` would be `false` for lack
  // of information, not because the model refuses references.
  const schemaLoaded = schema !== null;

  // When the model publishes sizes, offer only the ratios the server can actually resolve.
  // Derived in render (no setState in an effect): switching model narrows the list and the
  // selected ratio falls back to the closest offered one until the user picks another.
  const reachable = reachableAspectRatios(schema?.sizes ?? []);
  const offeredAspectRatios = reachable
    ? reachable.map((entry) => ({
        value: entry.aspectRatio,
        label: t.aspectLabels[entry.aspectRatio],
        titles: entry.titles,
      }))
    : ASPECT_RATIOS.map((ar) => ({
        value: ar.value,
        label: t.aspectLabels[ar.value],
        titles: [] as string[],
      }));
  const effectiveAspectRatio =
    reachable && !offeredAspectRatios.some((ar) => ar.value === aspectRatio)
      ? nearestAspectRatio(aspectRatio, offeredAspectRatios.map((ar) => ar.value))
      : aspectRatio;
  const supportsNegativePrompt = schema?.properties?.includes("negativePrompt") ?? false;

  const referenceInput = schema?.request?.inputs?.referenceImages;
  const attachmentLimit = Math.min(referenceInput?.maxItems ?? MAX_ATTACHMENTS, MAX_ATTACHMENTS);
  // Only models that declare a reference image input take image attachments.
  const canAttach = !!referenceInput;
  // Video references are a separate model input: same rules, no byte budget.
  const videoReferenceInput =
    mode === "video" ? schema?.request?.inputs?.referenceVideos : undefined;
  const videoAttachmentLimit = Math.min(
    videoReferenceInput?.maxItems ?? MAX_ATTACHMENTS,
    MAX_ATTACHMENTS,
  );
  const canAttachVideo = !!videoReferenceInput;
  // Audio references: MP3 only, in video mode, when the model declares an audio input.
  const audioLimit = mode === "video" ? audioReferenceLimit(schema?.request?.inputs ?? {}) : null;
  const canAttachAudio = audioLimit !== null;
  const audioAttachmentLimit = audioLimit ?? 0;
  // Audio and video chips leave with a model that stopped taking them. Adjusted during render,
  // like the mention above, and only when a chip must go. Waits for the schema, so a model still
  // loading does not drop chips prematurely.
  if (schemaLoaded && (!canAttachAudio || !canAttachVideo)) {
    const dropped = attachedIds.filter((id) => {
      const kind = pool.find((x) => x.id === id)?.kind;
      return (!canAttachAudio && kind === "audio") || (!canAttachVideo && kind === "video");
    });
    if (dropped.length > 0) {
      const kept = attachedIds.filter((id) => !dropped.includes(id));
      setAttachedIds(kept);
      // The tags of the dropped chips leave the prompt; the other tags keep their numbers.
      setPrompt((current) =>
        renumberPromptTags(
          current,
          poolItemsOf(attachedIds, pool),
          poolItemsOf(kept, pool),
          elementsByHandle,
        ),
      );
    }
  }

  // Frame mode replaces the reference inputs: the model must declare frameImages.
  const frameInput = mode === "video" ? schema?.request?.inputs?.frameImages : undefined;
  const canUseFrames = !!frameInput;
  const frameMode = mode === "video" && canUseFrames && videoInputMode === "frames";
  const frameLimit = frameInput ? frameImageLimit(frameInput) : MAX_FRAME_IMAGES;
  const frameItems = [
    ...(frameIds.first ? [frameIds.first] : []),
    ...(frameIds.first && frameIds.last ? [frameIds.last] : []),
  ].flatMap((id) => {
    const item = pool.find((x) => x.id === id);
    return item ? [item] : [];
  });

  // Media tags (`@image1`, `@video1`, `@audio1`) name the attachments the model takes, numbered as the
  // server receives them (src/lib/media-tags.ts). None in frames mode: its request carries no attachment.
  const mediaLimits: MediaCounts = {
    image: !frameMode && canAttach ? attachmentLimit : 0,
    video: !frameMode && canAttachVideo ? videoAttachmentLimit : 0,
    audio: !frameMode && canAttachAudio ? audioAttachmentLimit : 0,
  };
  // Attachment id -> its tag without the `@`.
  const mediaTags = mediaTagNumbering(attachments, mediaLimits);
  const mediaHandles = new Set(mediaTags.values());
  /** A tag names its attachment unless one of the user's elements has the same handle. */
  const isMediaHandle = (handle: string) =>
    mediaHandles.has(handle) && !elementsByHandle.has(handle);
  const mentionCandidates =
    mentionText === undefined ? [] : filterMentionCandidates(elements, mentionText, 6);
  // The attached references come first in the `@` menu, then the elements.
  const mentionNeedle = (mentionText ?? "").toLowerCase();
  const mediaCandidates = mentionText === undefined
    ? []
    : attachments.flatMap((item) => {
        const handle = mediaTags.get(item.id);
        if (!handle || elementsByHandle.has(handle) || !handle.startsWith(mentionNeedle)) {
          return [];
        }
        return [{
          id: item.id,
          kind: item.kind,
          handle,
          index: Number(handle.slice(item.kind.length)),
          thumb: item.kind === "image" ? item.dataUrl : undefined,
        }];
      });
  const mentionMenuSize = mediaCandidates.length + mentionCandidates.length;
  const showMentionMenu =
    mentionQuery !== null && mentionMenuSize > 0 && !slashActive;
  // The chips row shows the cited elements only: a media tag is not an element, not even a missing one.
  const mentionedHandles = citedHandles.filter((handle) => !isMediaHandle(handle));

  const addToPool = useCallback((items: PoolItem[]) => {
    poolRef.current = [...poolRef.current, ...items];
    setPool(poolRef.current);
  }, []);
  /** Drops pool items that a discarded apply had already downloaded. */
  const discardPoolItems = useCallback((ids: readonly string[]) => {
    if (ids.length === 0) return;
    const dropped = new Set(ids);
    poolRef.current = poolRef.current.filter((item) => !dropped.has(item.id));
    setPool(poolRef.current);
  }, []);
  const setAttached = (ids: string[]) => {
    attachedRef.current = ids;
    setAttachedIds(ids);
  };
  /** Sets the attachments the user removes: the prompt's media tags are renumbered with them. */
  const setAttachedRenumbering = (ids: string[]) => {
    const previous = attachedRef.current;
    setAttached(ids);
    setPrompt((current) =>
      renumberPromptTags(
        current,
        poolItemsOf(previous, poolRef.current),
        poolItemsOf(ids, poolRef.current),
        elementsByHandle,
      ),
    );
  };

  const removeUpload = async (id: string): Promise<string | null> => {
    const item = poolRef.current.find((x) => x.id === id);
    if (!item) return null;
    if (item.uploadId) {
      try {
        const response = await fetch(`/api/uploads/${item.uploadId}`, { method: "DELETE" });
        if (!response.ok && response.status !== 404) {
          const payload = (await response.json().catch(() => null)) as {
            error?: unknown;
          } | null;
          return typeof payload?.error === "string"
            ? payload.error
            : t.deleteUploadFailed;
        }
      } catch {
        return t.deleteUploadFailed;
      }
    }
    // The pool may have changed while the delete request was in flight.
    if (!poolRef.current.some((x) => x.id === id)) return null;
    if (item.videoUrl?.startsWith("blob:")) {
      URL.revokeObjectURL(item.videoUrl);
      blobUrlsRef.current = blobUrlsRef.current.filter((url) => url !== item.videoUrl);
    }
    poolRef.current = poolRef.current.filter((x) => x.id !== id);
    setPool(poolRef.current);
    setAttachedRenumbering(attachedRef.current.filter((attachedId) => attachedId !== id));
    setFrameIds((prev) => {
      if (prev.first !== id && prev.last !== id) return prev;
      const next = { ...prev };
      if (next.first === id) delete next.first;
      if (next.last === id) delete next.last;
      return next;
    });
    return null;
  };

  /** Merges persisted uploads into the pool, preserving any already-materialized media. */
  const mergePersistedUploads = useCallback((uploads: UploadItem[]) => {
    if (uploads.length === 0) return;
    const remoteById = new Map(uploads.map((upload) => [upload.id, upload]));
    let changed = false;
    const next = poolRef.current.map((item) => {
      const remote = remoteById.get(item.id);
      if (!remote) return item;
      const url = remote.url || item.url;
      const mimeType = remote.mimeType || item.mimeType;
      const durationSeconds = remote.durationSeconds ?? item.durationSeconds;
      if (
        url === item.url &&
        mimeType === item.mimeType &&
        durationSeconds === item.durationSeconds
      ) {
        return item;
      }
      changed = true;
      return { ...item, url, mimeType, durationSeconds };
    });
    const additions: PoolItem[] = [];
    for (const upload of uploads) {
      if (poolRef.current.some((item) => item.id === upload.id)) continue;
      additions.push({
        id: upload.id,
        uploadId: upload.id,
        kind: upload.kind,
        dataUrl: "",
        url: upload.url,
        label: upload.label,
        mimeType: upload.mimeType,
        durationSeconds: upload.durationSeconds,
      });
    }
    if (!changed && additions.length === 0) return;
    poolRef.current = [...next, ...additions];
    setPool(poolRef.current);
  }, []);

  /** Loads the signed list of persisted uploads; failures keep the pool as it is. */
  const loadUploads = useCallback(async () => {
    try {
      const response = await fetch("/api/uploads", { cache: "no-store" });
      if (!response.ok) return;
      const payload = (await response.json()) as { uploads?: UploadItem[] };
      if (Array.isArray(payload.uploads)) mergePersistedUploads(payload.uploads);
    } catch {
      // Offline or unauthenticated: the pool keeps what it already has.
    }
  }, [mergePersistedUploads]);

  useEffect(() => {
    void loadUploads();
  }, [loadUploads]);

  useEffect(() => {
    if (picker === "uploads") void loadUploads();
  }, [picker, loadUploads]);

  /**
   * Downloads a persisted upload once, turning it into the data URL or File the generation
   * request needs. Retries with a freshly signed URL when the first fetch fails.
   */
  const ensureItemReady = useCallback(
    async (id: string): Promise<boolean> => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const item = poolRef.current.find((x) => x.id === id);
        if (!item) return false;
        if (
          (item.kind === "image" && item.dataUrl) ||
          (item.kind === "video" && item.videoFile) ||
          (item.kind === "audio" && item.dataUrl)
        ) {
          return true;
        }
        const url = item.url;
        if (!url) {
          if (attempt === 0) {
            await loadUploads();
            continue;
          }
          return false;
        }
        try {
          const ready = await materializeUploadItem(item, url);
          if (!poolRef.current.some((x) => x.id === id)) return false;
          poolRef.current = poolRef.current.map((x) => (x.id === id ? ready : x));
          setPool(poolRef.current);
          return true;
        } catch {
          if (attempt === 0) await loadUploads();
        }
      }
      return false;
    },
    [loadUploads],
  );

  /** Constraint message for a shrunk image, or null when it may be attached. */
  const attachmentConstraintError = useCallback(
    (dataUrl: string): string | null => {
      if (!schema) return null;
      const facts = imageFactsFromDataUrl(dataUrl);
      if (!facts) return null;
      const violations = validateInputImages(
        schema.constraints,
        "referenceImages",
        [facts],
        undefined,
        locale,
      );
      return violations.length > 0
        ? violations.map((violation) => violation.message).join("; ")
        : null;
    },
    [schema, locale],
  );

  /** Same check for the frames input, which has its own size limits. */
  const frameConstraintError = useCallback(
    (dataUrl: string): string | null => {
      if (!schema) return null;
      const facts = imageFactsFromDataUrl(dataUrl);
      if (!facts) return null;
      const violations = validateInputImages(
        schema.constraints,
        "frameImages",
        [facts],
        undefined,
        locale,
      );
      return violations.length > 0
        ? violations.map((violation) => violation.message).join("; ")
        : null;
    },
    [schema, locale],
  );

  /**
   * Persists picked files in `/api/uploads` without attaching them. Images are shrunk and
   * validated first; videos (MP4/WebM) and audio (MP3) are kept with the ready preview fields
   * when `acceptMultiMedia` is true. The server returns the stored id and signed URL.
   */
  const storeFiles = async (
    files: File[],
    validate: (dataUrl: string) => string | null = attachmentConstraintError,
    acceptMultiMedia = false,
  ): Promise<UploadResult> => {
    const images = files.filter((file) => isImageType(file.type));
    const videos = acceptMultiMedia ? files.filter(isVideoCandidate) : [];
    const audios = acceptMultiMedia ? files.filter(isAudioCandidate) : [];
    const items: PoolItem[] = [];
    const videoIds: string[] = [];
    const audioIds: string[] = [];
    let storeError: string | null = null;
    setAttaching((n) => n + images.length);
    for (const file of images) {
      const label = file.name || "Imagem colada";
      try {
        let dataUrl: string;
        try {
          dataUrl = await shrinkImage(file);
        } catch {
          storeError = t.readImagesFailed;
          continue;
        }
        const error = validate(dataUrl);
        if (error) {
          storeError = error;
          continue;
        }
        const blob = audioDataUrlToBlob(dataUrl);
        const upload = await uploadToLibrary(
          new File([blob], label, { type: blob.type }),
          label,
          t,
        );
        items.push({
          id: upload.id,
          uploadId: upload.id,
          kind: "image",
          dataUrl,
          url: upload.url || undefined,
          mimeType: upload.mimeType,
          label: upload.label || label,
        });
      } catch (error) {
        storeError =
          error instanceof Error && error.message
            ? error.message
            : t.saveImageFailed;
      } finally {
        setAttaching((n) => n - 1);
      }
    }
    for (const file of videos) {
      const problem = videoFileError(file, locale);
      if (problem) {
        storeError = problem;
        continue;
      }
      setAttaching((n) => n + 1);
      const label = file.name || "Vídeo";
      try {
        const durationSeconds = await readVideoDuration(file);
        const upload = await uploadToLibrary(file, label, t, durationSeconds);
        let previewUrl = upload.url;
        if (!previewUrl) {
          previewUrl = URL.createObjectURL(file);
          blobUrlsRef.current.push(previewUrl);
        }
        items.push({
          id: upload.id,
          uploadId: upload.id,
          kind: "video",
          dataUrl: "",
          videoUrl: previewUrl,
          videoFile: file,
          url: upload.url || undefined,
          mimeType: upload.mimeType,
          label: upload.label || label,
          durationSeconds: upload.durationSeconds ?? durationSeconds,
        });
        videoIds.push(upload.id);
      } catch (error) {
        storeError =
          error instanceof Error && error.message
            ? error.message
            : t.saveVideoFailed;
      } finally {
        setAttaching((n) => n - 1);
      }
    }
    for (const file of audios) {
      const problem = audioFileError(file, locale);
      if (problem) {
        storeError = problem;
        continue;
      }
      setAttaching((n) => n + 1);
      const label = file.name || "Áudio";
      try {
        let dataUrl: string;
        try {
          dataUrl = await readAudioDataUrl(file);
        } catch {
          storeError = t.readAudioFailed;
          continue;
        }
        const durationSeconds = await readAudioDuration(file);
        const upload = await uploadToLibrary(file, label, t, durationSeconds);
        items.push({
          id: upload.id,
          uploadId: upload.id,
          kind: "audio",
          dataUrl,
          url: upload.url || undefined,
          mimeType: upload.mimeType,
          label: upload.label || label,
          durationSeconds: upload.durationSeconds ?? durationSeconds,
        });
        audioIds.push(upload.id);
      } catch (error) {
        storeError =
          error instanceof Error && error.message
            ? error.message
            : t.saveAudioFailed;
      } finally {
        setAttaching((n) => n - 1);
      }
    }
    addToPool(items);
    // The caller shows the error where the user is looking (composer or picker).
    return { ids: items.map((item) => item.id), videoIds, audioIds, error: storeError };
  };

  // Frame images are in the request only in frames mode, and then no image or audio attachment is
  // sent with them, so they count against the budget only there.
  const frameChars = frameMode
    ? frameItems
        .slice(0, frameLimit)
        .reduce((sum, frame) => sum + frame.dataUrl.length, 0)
    : 0;

  /**
   * Attaches pool items after `base`, within the model counts and the request size limits.
   * Images, videos and audio each have their own count. Only images and frames count against the
   * byte budget: audio is uploaded as a file at generate time, so it is not in the JSON body.
   */
  const attachIds = useCallback(
    (ids: string[], base: string[] = attachedRef.current) => {
      const next = [...base];
      let chars =
        frameChars +
        next.reduce((sum, id) => {
          const attached = poolRef.current.find((x) => x.id === id);
          return attached && attached.kind !== "audio" ? sum + attached.dataUrl.length : sum;
        }, 0);
      let error: string | null = null;
      const kindOf = (id: string) => poolRef.current.find((x) => x.id === id)?.kind;
      for (const id of ids) {
        if (next.includes(id)) continue;
        const item = poolRef.current.find((x) => x.id === id);
        if (!item) continue;
        if (item.kind === "video") {
          if (!canAttachVideo) {
            error = t.noVideoRefs;
            continue;
          }
          const videos = next.filter((attached) => kindOf(attached) === "video").length;
          if (videos >= videoAttachmentLimit) {
            error = t.maxVideos(videoAttachmentLimit);
            break;
          }
          next.push(id);
          continue;
        }
        if (item.kind === "audio") {
          if (!canAttachAudio) {
            error = t.noAudioRefs;
            continue;
          }
          const audios = next.filter((attached) => kindOf(attached) === "audio").length;
          if (audios >= audioAttachmentLimit) {
            error = t.maxAudios(audioAttachmentLimit);
            break;
          }
          next.push(id);
          continue;
        }
        // The pool outlives a model switch: check the current model's limits again.
        const violation = attachmentConstraintError(item.dataUrl);
        if (violation) {
          error = violation;
          continue;
        }
        // Items without a known kind count as images, as before audio existed.
        const images = next.filter((attached) => {
          const attachedKind = kindOf(attached);
          return attachedKind !== "video" && attachedKind !== "audio";
        }).length;
        if (images >= attachmentLimit) {
          error = t.maxImages(attachmentLimit);
          break;
        }
        if (chars + item.dataUrl.length > MAX_REQUEST_MEDIA_CHARS) {
          error = t.imagesTooLarge;
          break;
        }
        next.push(id);
        chars += item.dataUrl.length;
      }
      // Adding attachments can renumber the ones before them (a generated video goes first): the
      // prompt's tags follow their attachments.
      const previous = attachedRef.current;
      setAttached(next);
      setPrompt((current) =>
        renumberPromptTags(
          current,
          poolItemsOf(previous, poolRef.current),
          poolItemsOf(next, poolRef.current),
          elementsByHandle,
        ),
      );
      if (error) setAttachError(error);
      return error;
    },
    [
      attachmentConstraintError,
      attachmentLimit,
      videoAttachmentLimit,
      audioAttachmentLimit,
      canAttachAudio,
      canAttachVideo,
      elementsByHandle,
      frameChars,
      t,
    ],
  );

  // Paste, drop and the file picker attach straight away.
  const addFiles = async (files: File[]) => {
    if (!files.some((file) => isImageType(file.type))) return;
    if (frameMode) {
      setAttachError(null);
      const stored = await storeFiles(files, frameConstraintError);
      const id = stored.ids[0];
      if (id) {
        const slot: FrameSlot =
          !frameIds.first ? "first" : frameLimit > 1 && !frameIds.last ? "last" : "first";
        setFrameIds((prev) => ({ ...prev, [slot]: id }));
      }
      const message = stored.error;
      if (message) setAttachError(message);
      return;
    }
    if (!canAttach) {
      setAttachError(t.noImageRefs);
      return;
    }
    setAttachError(null);
    const stored = await storeFiles(files);
    const attachError = attachIds(stored.ids);
    const message = [stored.error, attachError].filter(Boolean).join(" ");
    if (message) setAttachError(message);
  };

  // A generation picked in the gallery lands in the composer as a reference. The
  // state updates run inside the async callback, never while rendering.
  const handledReferenceRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingReference) {
      // The parent cleared the request: the same generation can be picked again.
      handledReferenceRef.current = null;
      return;
    }
    if (handledReferenceRef.current === pendingReference.id) return;
    // The model schema carries the reference limits: wait for it before attaching.
    if (schemaLoading) return;
    handledReferenceRef.current = pendingReference.id;
    const reference = pendingReference;
    void (async () => {
      setAttachError(null);
      // Frame mode takes still images into the frame slots instead of references.
      if (frameMode) {
        if (reference.type === "video") {
          setAttachError(t.framesImagesOnly);
          onReferenceConsumed();
          return;
        }
        const slot: FrameSlot | null = !frameIds.first
          ? "first"
          : frameLimit > 1 && !frameIds.last
            ? "last"
            : null;
        if (!slot) {
          setAttachError(frameLimit > 1 ? t.framesBothSet : t.framesOnlyFirst);
          onReferenceConsumed();
          return;
        }
        const knownFrame = poolRef.current.find((x) => x.genId === reference.id);
        if (knownFrame) {
          setFrameIds((prev) => ({ ...prev, [slot]: knownFrame.id }));
          onReferenceConsumed();
          return;
        }
        const id = await storeGenerationInPool(
          reference,
          {
            copy: t,
            addToPool,
            attach: (ids, base) => {
              attachIds(ids, base);
            },
            poolItemFor: (genId) => poolRef.current.find((x) => x.genId === genId),
            constraintError: frameConstraintError,
            setAttaching,
            setAttachError,
          },
          frameConstraintError,
        );
        if (id) setFrameIds((prev) => ({ ...prev, [slot]: id }));
        onReferenceConsumed();
        return;
      }
      // The same media picked twice reuses the pool entry already stored.
      const known = poolRef.current.find((x) => x.genId === reference.id);
      if (known) {
        attachIds([known.id], []);
        onReferenceConsumed();
        return;
      }
      if (reference.type === "video") {
        // Models with a video reference input take the clip itself. The others
        // (image models) get a frame of it, which is the only thing they take.
        if (canAttachVideo) {
          if (!reference.videoUrl) {
            setAttachError(t.videoNotReady);
            onReferenceConsumed();
            return;
          }
          const id = crypto.randomUUID();
          addToPool([
            {
              id,
              kind: "video",
              dataUrl: "",
              videoUrl: reference.videoUrl,
              label: reference.prompt.slice(0, 40) || t.videoFallback,
              genId: reference.id,
            },
          ]);
          attachIds([id], []);
          onReferenceConsumed();
          return;
        }
        if (!canAttach) {
          setAttachError(t.noVideoRefs);
          onReferenceConsumed();
          return;
        }
      } else if (!canAttach) {
        setAttachError(t.noImageRefs);
        onReferenceConsumed();
        return;
      }
      await attachGeneration(
        reference,
        {
          copy: t,
          addToPool,
          attach: (ids, base) => {
            attachIds(ids, base);
          },
          poolItemFor: (genId) => poolRef.current.find((x) => x.genId === genId),
          constraintError: attachmentConstraintError,
          setAttaching,
          setAttachError,
        },
        true,
      );
      onReferenceConsumed();
    })();
  }, [
    pendingReference,
    schemaLoading,
    canAttach,
    canAttachVideo,
    frameMode,
    frameIds.first,
    frameIds.last,
    frameLimit,
    onReferenceConsumed,
    addToPool,
    attachIds,
    attachmentConstraintError,
    frameConstraintError,
    t,
  ]);

  const handlePickerConfirm = async (selection: PickerSelection) => {
    if (framePickerSlot) {
      const slot = framePickerSlot;
      setPicker(null);
      setFramePickerSlot(null);
      const uploadId = selection.uploadIds[0];
      if (uploadId) {
        setAttaching((n) => n + 1);
        let ready = false;
        try {
          ready = await ensureItemReady(uploadId);
        } finally {
          setAttaching((n) => n - 1);
        }
        if (!ready) {
          setAttachError(t.loadImageFailed);
          return;
        }
        if (!poolRef.current.some((x) => x.id === uploadId)) return;
        setFrameIds((prev) => ({ ...prev, [slot]: uploadId }));
        return;
      }
      const genId = selection.generationIds[0];
      if (!genId) return;
      const known = poolRef.current.find((x) => x.genId === genId);
      if (known) {
        setFrameIds((prev) => ({ ...prev, [slot]: known.id }));
        return;
      }
      const generation = generations.find((g) => g.id === genId);
      if (!generation) return;
      const id = await storeGenerationInPool(
        generation,
        {
          copy: t,
          addToPool,
          attach: (ids, base) => {
            attachIds(ids, base);
          },
          poolItemFor: (genId) => poolRef.current.find((x) => x.genId === genId),
          constraintError: frameConstraintError,
          setAttaching,
          setAttachError,
        },
        frameConstraintError,
      );
      if (id) setFrameIds((prev) => ({ ...prev, [slot]: id }));
      return;
    }
    setPicker(null);
    let next = prompt;
    for (const handle of mentionedHandles) {
      if (!selection.handles.includes(handle)) next = removeHandle(next, handle);
    }
    // The textarea keeps its caret while the picker is open.
    let position = textareaRef.current?.selectionStart ?? prompt.length;
    let beforeCaret = prompt.slice(0, position);
    for (const handle of mentionedHandles) {
      if (!selection.handles.includes(handle)) beforeCaret = removeHandle(beforeCaret, handle);
    }
    position = beforeCaret.length;
    const inserted = insertHandles(next, selection.handles, position);
    next = inserted.text;
    if (next !== prompt) {
      setPrompt(next);
      setCaret(inserted.caret);
      // Writing the value moves the real caret to the end: put it after the handle.
      setTimeout(() => {
        textareaRef.current?.focus();
        textareaRef.current?.setSelectionRange(inserted.caret, inserted.caret);
      }, 0);
    }
    // Models that take video or audio still receive those picked in the Uploads tab.
    if (!canAttach && !canAttachVideo && !canAttachAudio) return;
    setAttachError(null);

    // Keep only uploads whose kind is accepted by the active model, downloading persisted ones
    // that are not in memory yet (after a reload).
    const ids: string[] = [];
    const failed: string[] = [];
    setAttaching((n) => n + 1);
    try {
      for (const id of selection.uploadIds) {
        const item = poolRef.current.find((x) => x.id === id);
        const kind = item?.kind;
        const accepted =
          kind === "video" ? canAttachVideo : kind === "audio" ? canAttachAudio : canAttach;
        if (!item || !accepted) continue;
        if (await ensureItemReady(id)) ids.push(id);
        else failed.push(item.label);
      }
    } finally {
      setAttaching((n) => n - 1);
    }
    const missing: GenerationItem[] = [];
    for (const genId of canAttach ? selection.generationIds : []) {
      const known = poolRef.current.find((x) => x.genId === genId);
      if (known) ids.push(known.id);
      else {
        const generation = generations.find((g) => g.id === genId);
        if (generation) missing.push(generation);
      }
    }
    const attachError = attachIds(ids, []);
    const failedMessage =
      failed.length > 0 ? t.loadedFailedList(failed.join(", ")) : null;
    const message = [failedMessage, attachError].filter(Boolean).join(" ");
    if (message) setAttachError(message);

    // Generated media is fetched and shrunk like an upload.
    if (missing.length === 0) return;
    for (const generation of missing) {
      await attachGeneration(generation, {
        copy: t,
        addToPool,
        attach: (generationIds, base) => {
          attachIds(generationIds, base);
        },
        poolItemFor: (genId) => poolRef.current.find((x) => x.genId === genId),
        constraintError: attachmentConstraintError,
        setAttaching,
        setAttachError,
      }, false);
    }
  };

  /**
   * Removes what the applied skill added. The attachments that were already
   * there stay, and the ones the user added afterwards stay too: only the
   * skill's own materials are removed.
   */
  const undoAppliedSkill = useCallback(() => {
    setAttached(removeAddedIds(attachedRef.current, skillUndo?.addedIds ?? []));
    setAppliedSkill(null);
    setSkillUndo(null);
  }, [skillUndo]);

  /** Applies a skill: preset prompt, output mode and its materials as attachments. */
  const applySkill = useCallback(
    async (skill: Skill, basePrompt: string = prompt) => {
      // The last apply wins: a newer apply invalidates this one.
      const applyId = ++applyIdRef.current;

      // A skill applied over another one undoes the previous one FIRST, so the
      // snapshot below does not count the materials of the previous skill as
      // pre-existing attachments (they would shift every image number).
      const previousUndo = skillUndo;
      if (previousUndo) {
        undoAppliedSkill();
      }

      const snapshot = {
        prompt: basePrompt,
        mode,
        attachedIds: [...attachedRef.current],
      };
      const plan = applySkillPlan(skill);

      // Close the trigger before the first await: the menu must not stay open
      // while the materials download, or a second Enter would apply again.
      // The `/query` typed to open the menu leaves the textarea right away.
      setPrompt(basePrompt);
      setShowSkillMenu(false);
      setSlashDismissed(true);
      setSkillSearch("");
      setSkillHighlighted(0);
      setApplyingSkill(true);

      const warnings: string[] = [];
      const downloaded: { id: string; label: string }[] = [];
      for (const material of plan.materials) {
        try {
          const response = await fetch(material.url, { credentials: "omit" });
          if (!response.ok) throw new Error("download failed");
          const blob = await response.blob();
          if (!isImageType(blob.type)) throw new Error("unsupported media type");
          const file = new File([blob], material.label, {
            type: blob.type || "image/png",
          });
          const dataUrl = await shrinkImage(file);
          const violation = attachmentConstraintError(dataUrl);
          if (violation) {
            warnings.push(`${material.label}: ${violation}`);
            continue;
          }
          const id = crypto.randomUUID();
          addToPool([{ id, kind: "image", dataUrl, label: material.label }]);
          downloaded.push({ id, label: material.label });
        } catch {
          warnings.push(t.materialLoadFailed(material.label));
        }
        // A newer apply started: this one is discarded, with what it downloaded.
        if (!isCurrentApply(applyId, applyIdRef.current)) {
          discardPoolItems(downloaded.map((item) => item.id));
          return;
        }
      }

      if (!isCurrentApply(applyId, applyIdRef.current)) {
        discardPoolItems(downloaded.map((item) => item.id));
        return;
      }

      // The mode of the skill comes first: the attachment limits of the target
      // model apply to its materials, not to the model of the previous mode.
      setMode(plan.mode);

      // A model that takes no reference image gets no attachment: the prompt
      // still applies, but the user is told the materials were left out.
      // The decision is only taken when the mode does not change: the schema
      // in hand belongs to the model of the current mode, and says nothing
      // about the model of the destination. Without a schema there is no
      // answer yet (a freshly mounted composer has no catalog): the
      // materials are kept and `handleSubmit` is the one that warns.
      if (
        !shouldAttachMaterials({
          schemaLoaded,
          canAttach,
          modeChanges: plan.mode !== mode,
        })
      ) {
        if (downloaded.length > 0) {
          warnings.push(t.materialsNotAttached);
        }
        discardPoolItems(downloaded.map((item) => item.id));
        setPrompt(rewriteMaterialRefs(plan.prompt, {}));
        setCaret(plan.prompt.length);
        setAppliedSkill(skill);
        setSkillUndo(nextUndoState({ previous: previousUndo, snapshot }));
        setAttachError(warnings.length > 0 ? warnings.join(" ") : null);
        setApplyingSkill(false);
        return;
      }

      // Appends to the current attachments and applies the model's own limits.
      const attachError =
        downloaded.length > 0 ? attachIds(downloaded.map((item) => item.id)) : null;
      if (attachError) warnings.push(attachError);

      // A material dropped by the attachment limit has no reference to rewrite.
      // The pre-existing attachments are the ones without the previous skill's
      // materials: those were undone above and must not shift the numbering.
      const beforeIds = baseAttachmentIds({
        snapshotIds: snapshot.attachedIds,
        previousAddedIds: previousUndo?.addedIds ?? [],
      });
      const labelToAttachmentIndex = buildLabelIndex({
        beforeIds,
        afterIds: attachedRef.current,
        downloaded,
      });
      const addedIds = Object.keys(labelToAttachmentIndex).length > 0
        ? attachedRef.current.filter((id) => !beforeIds.includes(id))
        : [];

      // A material the target model refused has no image behind its reference:
      // the user is told instead of generating a prompt with a missing image.
      const droppedLabels = downloaded
        .filter((item) => !(item.label in labelToAttachmentIndex))
        .map((item) => item.label);
      if (droppedLabels.length > 0) {
        warnings.push(t.fewerImagesAccepted(droppedLabels.join(", ")));
      }

      setPrompt(rewriteMaterialRefs(plan.prompt, labelToAttachmentIndex));
      setCaret(plan.prompt.length);
      setAppliedSkill(skill);
      setSkillUndo({ ...nextUndoState({ previous: previousUndo, snapshot }), addedIds });
      setAttachError(warnings.length > 0 ? warnings.join(" ") : null);
      setApplyingSkill(false);
      setTimeout(() => {
        if (textareaRef.current) {
          textareaRef.current.focus();
          const end = textareaRef.current.value.length;
          textareaRef.current.setSelectionRange(end, end);
        }
      }, 0);
    },
    [
      addToPool,
      applyIdRef,
      attachIds,
      attachmentConstraintError,
      canAttach,
      discardPoolItems,
      mode,
      prompt,
      schemaLoaded,
      t,
      skillUndo,
      setAppliedSkill,
      setAttachError,
      setApplyingSkill,
      setCaret,
      setMode,
      setPrompt,
      setShowSkillMenu,
      setSkillHighlighted,
      setSkillSearch,
      setSkillUndo,
      setSlashDismissed,
      undoAppliedSkill,
    ],
  );

  const selectSkill = (skill: Skill) => {
    // The `/query` typed to open the menu is a trigger, not part of the undo state.
    const basePrompt = slashQuery ? applySlash(prompt, slashQuery, caret).text : prompt;
    void applySkill(skill, basePrompt);
  };

  const undoSkill = () => {
    if (!skillUndo) return;
    setPrompt(skillUndo.prompt);
    setCaret(skillUndo.prompt.length);
    setMode(skillUndo.mode);
    setAttached(removeAddedIds(attachedRef.current, skillUndo.addedIds));
    setAppliedSkill(null);
    setSkillUndo(null);
    setAttachError(null);
  };  // A skill coming from the `/skills` screen is applied like one picked in the
  // menu. It is consumed once per value: the parent clears it afterwards, so the
  // next arrival of the same skill is a new request.
  const consumedSkillRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingSkill) {
      consumedSkillRef.current = null;
      return;
    }
    if (!shouldConsumeSkill({ pending: pendingSkill, consumed: consumedSkillRef.current })) {
      return;
    }
    consumedSkillRef.current = pendingSkill.id;
    void applySkill(pendingSkill);
    onPendingSkillConsumed?.();
  }, [pendingSkill, onPendingSkillConsumed, applySkill]);

  const handlePaste = (e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files).filter((file) => isImageType(file.type));
    if (files.length === 0) return;
    // An image on the clipboard is not text: keep the normal paste for everything else.
    e.preventDefault();
    void addFiles(files);
  };

  const handleDrop = (e: React.DragEvent) => {
    setDragging(false);
    const files = Array.from(e.dataTransfer.files).filter((file) => isImageType(file.type));
    if (files.length === 0) return;
    e.preventDefault();
    void addFiles(files);
  };

  // Video options come from the model schema (never from constants).
  const videoSpec = mode === "video" ? (schema?.video ?? null) : null;
  const durationSpec = videoSpec?.duration ?? null;
  const resolutions = videoSpec?.resolutions ?? [];
  const activePick = videoPick && videoPick.modelId === effectiveModel?.id ? videoPick : null;
  // Undefined when the model declares no duration: the model default then applies server-side.
  const videoDuration = durationSpec
    ? Math.min(
        durationSpec.max,
        Math.max(durationSpec.min, activePick?.duration ?? durationSpec.default),
      )
    : undefined;
  const videoResolution =
    resolutions.length > 0
      ? activePick?.resolution && resolutions.includes(activePick.resolution)
        ? activePick.resolution
        : resolutions[0]
      : undefined;

  // Recomputed on every render: model, quality, ratio, batch, duration and resolution.
  const estimate = estimateConfiguredPrice(schema?.pricing ?? null, {
    quality,
    aspectRatio: effectiveAspectRatio,
    resolution: videoResolution,
    durationSeconds: videoDuration,
    count: mode === "video" ? 1 : batchCount,
    prompt: [prompt, negativePrompt.trim()].filter(Boolean).join("\n"),
    references: Math.min(
      attachmentLimit,
      attachments.filter((item) => item.kind === "image").length,
    ),
    resolutionTier: quality,
    modelId: effectiveModel?.id,
  });

  let costLabel: string;
  let costQualifier: string | null = null;
  if (estimate.kind === "unknown") {
    costLabel = schemaLoading ? "…" : "?";
  } else if (estimate.kind === "from") {
    const perSecond = estimate.perSecond === true;
    costLabel = `${formatUsd(estimate.usd)}${perSecond ? "/s" : ""}`;
    costQualifier = "≈";
  } else {
    costLabel = formatUsd(estimate.usd);
    costQualifier = "≈";
  }

  // Group models by company (creator)
  const modelsByCreator = React.useMemo(() => {
    const groups: Record<string, UiModel[]> = {};
    for (const model of models) {
      const creator = model.creator || "";
      if (!groups[creator]) {
        groups[creator] = [];
      }
      groups[creator].push(model);
    }
    return groups;
  }, [models]);

  const handleModeChange = (newMode: ModelMode) => {
    if (newMode === mode) return;
    setMode(newMode);
    setShowModelMenu(false);
    setShowVideoMenu(false);
    setShowVideoModeMenu(false);
    setPickedModel(null);
    if (newMode === "image") setVideoInputMode("references");
  };

  const selectMention = (handle: string) => {
    if (!mentionQuery) return;
    const result = applyMention(prompt, mentionQuery, caret, handle);
    setPrompt(result.text);
    setCaret(result.caret);
    setHighlighted(0);
    setMentionDismissed(true);
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(result.caret, result.caret);
      }
    }, 0);
  };

  /** Cites the option at `index` of the `@` menu: the attached references first, then the elements. */
  const selectMenuOption = (index: number) => {
    const media = mediaCandidates[index];
    if (media) {
      selectMention(media.handle);
      return;
    }
    const candidate = mentionCandidates[index - mediaCandidates.length];
    if (candidate?.handle) selectMention(candidate.handle);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!prompt.trim() || isGenerating || !effectiveModel || attaching > 0) return;
    // A skill still downloading its materials: the prompt is not ready yet.
    if (applyingSkill) return;
    // Video needs the schema first: duration and resolution depend on the model.
    if (mode === "video" && !videoSpec) return;
    const activeFrames = frameMode ? frameItems.slice(0, frameLimit) : [];
    if (frameMode) {
      const countError = validateFrameImageCount(activeFrames.length, frameInput, locale);
      if (countError) {
        setAttachError(countError);
        return;
      }
      for (const frame of activeFrames) {
        const violation = frameConstraintError(frame.dataUrl);
        if (violation) {
          setAttachError(violation);
          return;
        }
      }
    }
    const imageAttachments = attachments.filter((item) => item.kind === "image");
    const videoAttachments = attachments.filter((item) => item.kind === "video");
    // A model switch may drop an input: say so instead of silently sending only part of it.
    if (!frameMode && imageAttachments.length > 0 && !canAttach) {
      setAttachError(t.noImageRefs);
      return;
    }
    if (!frameMode && videoAttachments.length > 0 && !canAttachVideo) {
      setAttachError(t.noVideoRefs);
      return;
    }
    const audioAttachments = attachments.filter((item) => item.kind === "audio");
    if (!frameMode && audioAttachments.length > 0 && !canAttachAudio) {
      setAttachError(t.noAudioRefs);
      return;
    }
    // Frames mode sends no audio. Block the submit and keep the chips, so the audio is never
    // dropped without the user knowing.
    if (frameMode && audioAttachments.length > 0) {
      setAttachError(t.audioInFrames);
      return;
    }
    // More images than the model takes: the extra ones would be cut in
    // silence, leaving the prompt citing images that are not sent.
    const overflow = frameMode
      ? null
      : attachmentOverflow({
          count: imageAttachments.length,
          limit: attachmentLimit,
        }, locale);
    if (overflow) {
      setAttachError(overflow);
      return;
    }
    // The same total the server checks, over exactly what this mode sends in the JSON body (see
    // onGenerate below). Audio is uploaded as files, so it is not part of this total.
    const sentChars = totalMediaChars(
      frameMode ? activeFrames.map((item) => item.dataUrl) : [],
      !frameMode && canAttach && imageAttachments.length > 0
        ? imageAttachments.slice(0, attachmentLimit).map((item) => item.dataUrl)
        : [],
    );
    if (sentChars > MAX_REQUEST_MEDIA_CHARS) {
      setAttachError(t.attachmentsTooLarge);
      return;
    }
    const selectedVideoAttachments =
      !frameMode && canAttachVideo ? videoAttachments.slice(0, videoAttachmentLimit) : [];
    const referenceVideoIds = selectedVideoAttachments.flatMap((item) =>
      item.genId ? [item.genId] : [],
    );
    const referenceVideoFiles = selectedVideoAttachments.flatMap((item) =>
      !item.genId && item.videoFile ? [item.videoFile] : [],
    );
    onGenerate(
      prompt.trim(),
      effectiveModel,
      effectiveAspectRatio,
      quality,
      mode === "video" ? 1 : batchCount,
      !frameMode && canAttach && imageAttachments.length > 0
        ? imageAttachments.slice(0, attachmentLimit).map((item) => item.dataUrl)
        : undefined,
      mode === "video"
        ? {
            ...(videoDuration !== undefined ? { duration: videoDuration } : {}),
            ...(videoResolution ? { resolution: videoResolution } : {}),
          }
        : undefined,
      supportsNegativePrompt && negativePrompt.trim() ? negativePrompt.trim() : undefined,
      referenceVideoIds.length > 0 ? referenceVideoIds : undefined,
      frameMode ? activeFrames.map((item) => item.dataUrl) : undefined,
      // The prompt text is not changed for audio: the server adds the sentence about it.
      !frameMode && canAttachAudio && audioAttachments.length > 0
        ? audioAttachments.slice(0, audioAttachmentLimit).map((item) => item.dataUrl)
        : undefined,
      referenceVideoFiles.length > 0 ? referenceVideoFiles : undefined,
    );
    setPrompt("");
    setAttached([]);
    if (frameMode) setFrameIds({});
    setAttachError(null);
    // The skill was consumed by the generation: no chip, no stale undo.
    setAppliedSkill(null);
    setSkillUndo(null);
    // A sent prompt is empty: no reason to keep the taller box around.
    setExpanded(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    // The skills menu only takes the key when it can act on it: the `/` trigger
    // is active, there is a skill to pick and the user did not press Ctrl/Cmd.
    // Otherwise the key belongs to the mention menu or to the submit.
    const skillPicksKey =
      skillMenuOpen &&
      slashActive &&
      filteredSkills.length > 0 &&
      !e.ctrlKey &&
      !e.metaKey;

    if (skillMenuOpen && !applyingSkill) {
      if (e.key === "ArrowDown" && !showMentionMenu) {
        if (filteredSkills.length === 0) return;
        e.preventDefault();
        setSkillHighlighted((prev) => (prev + 1) % filteredSkills.length);
        return;
      }
      if (e.key === "ArrowUp" && !showMentionMenu) {
        if (filteredSkills.length === 0) return;
        e.preventDefault();
        setSkillHighlighted(
          (prev) => (prev - 1 + filteredSkills.length) % filteredSkills.length,
        );
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && skillPicksKey) {
        e.preventDefault();
        const skill = filteredSkills[skillHighlighted];
        if (skill) selectSkill(skill);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setShowSkillMenu(false);
        setSlashDismissed(true);
        return;
      }
    }
    if (showMentionMenu) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlighted((prev) => (prev + 1) % mentionMenuSize);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlighted(
          (prev) => (prev - 1 + mentionMenuSize) % mentionMenuSize,
        );
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        selectMenuOption(highlighted);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setMentionDismissed(true);
        return;
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
    }
  };

  if (!mounted) {
    return null;
  }

  // Normal picker allows uploading images, videos, and MP3s; frame picker takes only images.
  const pickerMultiMedia = !framePickerSlot;
  const pickerUploads: UploadEntry[] = pool.flatMap((item) =>
    item.genId || (!pickerMultiMedia && item.kind !== "image")
      ? []
      : [
          {
            id: item.id,
            dataUrl: item.dataUrl,
            url: item.url,
            videoUrl: item.videoUrl,
            label: item.label,
            kind: item.kind,
            durationSeconds: item.durationSeconds,
          },
        ],
  );
  const pickerAttachedUploadIds = framePickerSlot
    ? []
    : attachedIds.filter((id) => {
        const item = pool.find((x) => x.id === id);
        return !item?.genId;
      });

  return (
    <div
      className={
        inline
          ? "w-full max-w-[980px]"
          : cn(
              "fixed bottom-3 sm:bottom-6 left-0 right-0 z-30 px-3 sm:px-4 pointer-events-none transition-all duration-300",
              floatingOffsetClass,
            )
      }
      suppressHydrationWarning
      data-dashlane-ignore="true"
      data-form-type="other"
      data-lpignore="true"
      data-1p-ignore="true"
    >
      <div className={inline ? undefined : "mx-auto w-full max-w-[980px] pointer-events-auto"}>
      <div
        onDragOver={(e) => {
          if ((canAttach || frameMode) && Array.from(e.dataTransfer.types).includes("Files")) {
            e.preventDefault();
            setDragging(true);
          }
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={handleDrop}
        className={cn(
          "relative rounded-2xl composer-glass p-3 shadow-2xl transition-all border backdrop-blur-xl bg-[#181818]/90",
          // The compact layout puts the mode rail in a column beside the prompt.
          compact && "flex gap-2",
          dragging ? "border-[#3ECF8E]" : "border-[#4A4A4A]/60",
        )}
        suppressHydrationWarning
        data-dashlane-ignore="true"
      >
        {/* Top bar: Mode Switcher (Imagem vs Vídeo) */}
        {compact ? null : (
        <div className="flex items-center justify-between mb-2 pb-2 border-b border-[#3A3A3A]/60">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => handleModeChange("image")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                mode === "image"
                  ? "bg-[#3ECF8E]/15 text-[#3ECF8E] border border-[#3ECF8E]/30 shadow-sm"
                  : "text-[#8F8F8F] hover:text-white hover:bg-[#333333]"
              )}
            >
              <ImageIcon size={13} />
              <span>{t.modeImage}</span>
            </button>
            <button
              type="button"
              onClick={() => handleModeChange("video")}
              className={cn(
                "flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer",
                mode === "video"
                  ? "bg-[#3ECF8E]/15 text-[#3ECF8E] border border-[#3ECF8E]/30 shadow-sm"
                  : "text-[#8F8F8F] hover:text-white hover:bg-[#333333]"
              )}
            >
              <Film size={13} />
              <span>{t.modeVideo}</span>
            </button>
            <button
              type="button"
              disabled
              className="flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-semibold text-[#666666] cursor-not-allowed"
            >
              <AudioLines size={13} />
              <span>{t.modeAudio}</span>
              <span className="rounded-full border border-[#4A4A4A] bg-[#333333] px-1.5 text-[10px] font-medium text-[#B3B3B3]">
                {t.comingSoon}
              </span>
            </button>
          </div>

          <div className="text-[11px] text-[#666666] font-medium hidden sm:flex items-center gap-1">
            <span>{t.priceTable}</span>
            <span className="text-[#3ECF8E]">{t.noMarkup}</span>
          </div>
        </div>
        )}

        {/* Compact mode rail: image/video side by side, as on the home page */}
        {compact && (
          <div className="flex shrink-0 flex-col gap-1 self-start rounded-xl border border-[#4A4A4A] bg-[#242424]/80 p-1">
            <Tooltip content={t.generateImageTitle} side="right">
              <button
                type="button"
                onClick={() => handleModeChange("image")}
                aria-label={t.generateImageTitle}
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-lg transition-all cursor-pointer",
                  mode === "image"
                    ? "bg-[#3ECF8E]/15 text-[#3ECF8E] border border-[#3ECF8E]/30"
                    : "text-[#8F8F8F] hover:text-white hover:bg-[#333333]"
                )}
              >
                <ImageIcon size={14} />
              </button>
            </Tooltip>
            <Tooltip content={t.generateVideoTitle} side="right">
              <button
                type="button"
                onClick={() => handleModeChange("video")}
                aria-label={t.generateVideoTitle}
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-lg transition-all cursor-pointer",
                  mode === "video"
                    ? "bg-[#3ECF8E]/15 text-[#3ECF8E] border border-[#3ECF8E]/30"
                    : "text-[#8F8F8F] hover:text-white hover:bg-[#333333]"
                )}
              >
                <Film size={14} />
              </button>
            </Tooltip>
            <Tooltip content={t.generateAudioSoonTitle} side="right">
              <button
                type="button"
                disabled
                aria-label={t.generateAudioSoonTitle}
                className="flex w-8 flex-col items-center gap-0.5 rounded-lg py-1 text-[#666666] cursor-not-allowed"
              >
                <AudioLines size={14} />
                <span className="rounded bg-[#333333] px-0.5 text-[8px] font-medium leading-3 text-[#B3B3B3]">
                  {t.comingSoonShort}
                </span>
              </button>
            </Tooltip>
          </div>
        )}

        {/* The rest of the composer: prompt, attachments and controls */}
        <div className={cn("min-w-0", compact && "flex-1")}>

        {/* Cited elements */}
        {mentionedHandles.length > 0 && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            {mentionedHandles.map((handle) => {
              const element = elementsByHandle.get(handle);
              const imageCount = element?.images?.length ?? 0;
              const thumb = element?.avatarUrl ?? element?.images?.[0]?.thumb ?? element?.images?.[0]?.original;
              return (
                <span
                  key={handle}
                  className={cn(
                    "flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium",
                    element
                      ? "border-[#4A4A4A] bg-[#1C1C1C] text-[#EDEDED]"
                      : "border-red-500/40 bg-red-500/10 text-red-300",
                  )}
                >
                  {element && thumb ? (
                    <Image src={thumb} alt="" width={24} height={24} unoptimized className="rounded object-contain" />
                  ) : null}
                  <span>@{handle}</span>
                  {element ? (
                    <span className="text-[#8F8F8F]">
                      · {t.imageCount(imageCount)}
                    </span>
                  ) : (
                    <span>· {t.notFound}</span>
                  )}
                </span>
              );
            })}
          </div>
        )}

        {/* Applied skill: undoing restores prompt, mode and the skill's attachments */}
        {appliedSkill && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="flex items-center gap-1.5 rounded-lg border border-[#3ECF8E]/40 bg-[#3ECF8E]/10 px-2 py-1 text-[11px] font-medium text-[#3ECF8E]">
              {t.skillChip(appliedSkill.name)}
              <button
                type="button"
                onClick={undoSkill}
                aria-label={t.undoSkillAria(appliedSkill.name)}
                title={t.undoSkill}
                className="flex h-4 w-4 items-center justify-center rounded hover:bg-[#3ECF8E]/20 cursor-pointer"
              >
                <X size={11} />
              </button>
            </span>
          </div>
        )}

        {/* Frame mode: first and last frame instead of references */}
        {frameMode && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {(["first", "last"] as const).map((slot) => {
              if (slot === "last" && frameLimit < 2) return null;
              const id = frameIds[slot];
              const item = id ? pool.find((x) => x.id === id) : undefined;
              const label = t.frameSlot[slot];
              const disabled = slot === "last" && !frameIds.first;
              return item ? (
                <div
                  key={slot}
                  className="group relative h-20 w-24 overflow-hidden rounded-lg border border-[#4A4A4A] bg-[#1C1C1C]"
                >
                  <Image
                    src={item.dataUrl}
                    alt={label}
                    fill
                    sizes="96px"
                    className="object-contain"
                  />
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-black/70 px-1 py-0.5 text-center text-[9px] font-semibold uppercase tracking-wide text-white">
                    {label}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFrameIds((prev) =>
                        slot === "first" ? {} : { ...prev, last: undefined },
                      )
                    }
                    className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                    aria-label={t.removeFrame[slot]}
                  >
                    <X size={10} />
                  </button>
                </div>
              ) : (
                <button
                  key={slot}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setFramePickerSlot(slot);
                    setPicker("uploads");
                  }}
                  className="flex h-20 w-24 flex-col items-center justify-center gap-1 rounded-lg border border-dashed border-[#4A4A4A] text-[#8F8F8F] hover:border-[#3ECF8E]/60 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                  title={disabled ? t.chooseFrameFirst : t.chooseFrame[slot]}
                >
                  <ImageIcon size={16} />
                  <span className="px-1 text-center text-[10px] font-medium leading-tight">{label}</span>
                </button>
              );
            })}
            {frameIds.first && frameIds.last && frameLimit > 1 && (
              <button
                type="button"
                onClick={() =>
                  setFrameIds((prev) => ({ first: prev.last, last: prev.first }))
                }
                className="flex h-8 items-center gap-1 rounded-lg border border-[#4A4A4A] bg-[#333333]/70 px-2 text-[11px] font-medium text-[#8F8F8F] hover:border-[#3ECF8E]/50 hover:text-white transition-all cursor-pointer"
                title={t.swapFrames}
                aria-label={t.swapFrames}
              >
                <ArrowLeftRight size={13} />
                <span className="hidden sm:inline">{t.swap}</span>
              </button>
            )}
            {attaching > 0 && (
              <div className="flex h-20 w-24 items-center justify-center rounded-lg border border-dashed border-[#4A4A4A] text-[#8F8F8F]">
                <Loader2 size={14} className="animate-spin" />
              </div>
            )}
            {frameLimit < 2 && (
              <span className="text-[10px] text-[#666666]">
                {t.oneFrameOnly}
              </span>
            )}
          </div>
        )}

        {/* Attached images */}
        {!frameMode && (attachments.length > 0 || attaching > 0) && (
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {attachments.map((item, index) => (
              <div
                key={item.id}
                className="group relative h-14 w-14 overflow-hidden rounded-lg border border-[#4A4A4A] bg-[#1C1C1C]"
              >
                {item.kind === "video" && item.videoUrl ? (
                  <video
                    src={item.videoUrl}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-cover"
                  />
                ) : item.kind === "audio" ? (
                  <div className="flex h-full w-full items-center justify-center bg-[#2E2E2E] text-[#8F8F8F]">
                    <Music size={16} />
                  </div>
                ) : (
                  <Image
                    src={item.dataUrl}
                    alt={t.attachedImageAlt(index + 1)}
                    fill
                    sizes="56px"
                    className="object-contain"
                  />
                )}
                {item.kind === "video" && (
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25 text-white">
                    <Film size={14} />
                  </span>
                )}
                {mediaTags.has(item.id) && (
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-black/70 px-1 text-center text-[9px] font-semibold leading-tight text-[#3ECF8E]">
                    {`@${mediaTags.get(item.id)}`}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setAttachedRenumbering(attachedRef.current.filter((id) => id !== item.id))}
                  className="absolute right-0.5 top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100 cursor-pointer"
                  aria-label={t.removeAttached(item.kind === "video" ? t.wordVideo : item.kind === "audio" ? t.wordAudio : t.wordImage, index + 1)}
                >
                  <X size={10} />
                </button>
              </div>
            ))}
            {Array.from({ length: attaching }).map((_, i) => (
              <div
                key={`loading-${i}`}
                className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-[#4A4A4A] text-[#8F8F8F]"
              >
                <Loader2 size={14} className="animate-spin" />
              </div>
            ))}
          </div>
        )}
        {attachError && <p className="mb-2 px-1 text-[11px] text-red-300">{attachError}</p>}

        {/* Textarea Input */}
        <div className="relative">
          <textarea
            ref={textareaRef}
            rows={1}
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              setCaret(e.target.selectionStart);
              setHighlighted(0);
              setMentionDismissed(false);
              setSlashDismissed(false);
            }}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onKeyUp={(e) => setCaret(e.currentTarget.selectionStart)}
            onClick={(e) => {
              setCaret(e.currentTarget.selectionStart);
              setMentionDismissed(false);
              setSlashDismissed(false);
            }}
            onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
            placeholder={mode === "image" ? t.placeholderImage : t.placeholderVideo}
            autoComplete="off"
            spellCheck={false}
            suppressHydrationWarning
            data-dashlane-ignore="true"
            data-form-type="other"
            data-lpignore="true"
            className={cn(
              "w-full resize-none bg-transparent py-1.5 pl-3 text-sm text-transparent caret-[#EDEDED] selection:text-transparent placeholder-[#666666] focus:outline-none min-h-[46px] leading-relaxed font-sans",
              compact ? "pr-3" : "pr-11",
              !expanded && "max-h-[180px]",
            )}
          />

          <PromptHighlight
            textareaRef={textareaRef}
            text={prompt}
            isKnown={(handle) => elementsByHandle.has(handle) || mediaHandles.has(handle)}
            compact={compact}
          />

          {!compact && (
            <button
              type="button"
              onClick={() => setExpanded((value) => !value)}
              title={expanded ? t.collapsePrompt : t.expandPrompt}
              aria-label={expanded ? t.collapsePrompt : t.expandPrompt}
              className="absolute right-3 top-0 flex h-7 w-7 items-center justify-center rounded-lg text-[#8F8F8F] transition-colors hover:bg-[#333333] hover:text-white focus-visible:outline-2 focus-visible:outline-[#3ECF8E] cursor-pointer"
            >
              {expanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          )}

          {showMentionMenu && (
            <div
              role="listbox"
              aria-label={t.mentionListLabel}
              className={cn(
                "absolute left-0 w-72 max-w-[calc(100vw-2.5rem)] max-h-64 overflow-y-auto rounded-xl border border-[#3A3A3A] bg-[#242424] p-1.5 shadow-2xl z-50 animate-in fade-in slide-in-from-bottom-2 duration-150",
                expanded ? "top-9" : "bottom-full mb-2",
              )}
            >
              {mediaCandidates.map((candidate, index) => (
                <button
                  key={`media-${candidate.id}`}
                  type="button"
                  role="option"
                  aria-selected={index === highlighted}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => selectMenuOption(index)}
                  className={cn(
                    "w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer",
                    index === highlighted
                      ? "bg-[#3ECF8E]/15 text-white"
                      : "hover:bg-[#333333] text-[#EDEDED]",
                  )}
                >
                  {candidate.thumb ? (
                    <Image src={candidate.thumb} alt="" width={28} height={28} unoptimized className="rounded object-contain" />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#333333] text-[#8F8F8F]">
                      {candidate.kind === "video" ? <Film size={14} /> : <Music size={14} />}
                    </span>
                  )}
                  <span className="flex flex-col">
                    <span className="text-xs font-semibold">
                      {t.mediaRefLabel[candidate.kind](candidate.index)}
                    </span>
                    <span className="text-[10px] text-[#8F8F8F]">@{candidate.handle}</span>
                  </span>
                </button>
              ))}
              {mentionCandidates.map((candidate, position) => {
                const index = mediaCandidates.length + position;
                const thumb =
                  candidate.avatarUrl ??
                  candidate.images?.[0]?.thumb ??
                  candidate.images?.[0]?.original;
                const imageCount = candidate.images?.length ?? 0;
                return (
                  <button
                    key={candidate.handle ?? candidate.name}
                    type="button"
                    role="option"
                    aria-selected={index === highlighted}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      if (candidate.handle) selectMention(candidate.handle);
                    }}
                    className={cn(
                      "w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer",
                      index === highlighted
                        ? "bg-[#3ECF8E]/15 text-white"
                        : "hover:bg-[#333333] text-[#EDEDED]",
                    )}
                  >
                    {thumb ? (
                      <Image src={thumb} alt="" width={28} height={28} unoptimized className="rounded object-contain" />
                    ) : (
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-[#333333] text-[11px] font-bold text-[#8F8F8F]">
                        {candidate.name.charAt(0).toUpperCase()}
                      </span>
                    )}
                    <span className="flex flex-col">
                      <span className="text-xs font-semibold">{candidate.name}</span>
                      <span className="text-[10px] text-[#8F8F8F]">
                        @{candidate.handle} · {t.imageCount(imageCount)}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Advanced Negative Prompt — only for models that declare it in their schema */}
        {showAdvanced && supportsNegativePrompt && (
          <div className="mt-2 pt-2 border-t border-[#3A3A3A] px-3 animate-in fade-in duration-200">
            <label className="text-[11px] font-semibold text-[#8F8F8F] block mb-1">
              {t.negativeLabel}
            </label>
            <input
              type="text"
              value={negativePrompt}
              onChange={(e) => setNegativePrompt(e.target.value)}
              placeholder={t.negativePlaceholder}
              autoComplete="off"
              spellCheck={false}
              className="w-full h-8 px-2.5 rounded-lg border border-[#4A4A4A] bg-[#1C1C1C] text-xs text-white placeholder-[#666666] focus:outline-none focus:border-[#3ECF8E]"
            />
          </div>
        )}

        {/* Action Controls Bar */}
        <div
          className={cn(
            "mt-2 flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 border-t border-[#3A3A3A]/80 pt-2.5 px-1",
            // The compact layout keeps everything on one line under the prompt.
            compact && "mt-1.5 pt-1.5",
          )}
        >
          <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-x-auto no-scrollbar [scrollbar-width:none] [&::-webkit-scrollbar]:hidden -mx-1 px-1 -my-1 py-1 [&>*]:shrink-0">
            {!frameMode && (
              <>
                {/* Uploads de referência: imagens, vídeos e áudio MP3 */}
                <Tooltip content={t.tipUploads}>
                  <button
                    type="button"
                    onClick={() => setPicker("uploads")}
                    className="flex items-center justify-center h-8 w-8 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-[#8F8F8F] hover:text-white hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/40 transition-all cursor-pointer"
                    aria-label={t.uploadsAria}
                  >
                    <Paperclip size={15} />
                  </button>
                </Tooltip>

                {/* Elementos (@) */}
                <Tooltip content={t.tipElements}>
                  <button
                    type="button"
                    onClick={() => setPicker("elements")}
                    className="flex items-center justify-center h-8 w-8 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-[#8F8F8F] hover:text-white hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/40 transition-all cursor-pointer"
                    aria-label={t.elementsAria}
                  >
                    <AtSign size={15} />
                  </button>
                </Tooltip>
              </>
            )}

            {/* Skills (preset: prompt, modo e materiais) */}
            <Tooltip content={applyingSkill ? t.tipSkillsApplying : t.tipSkills}>
              <button
                type="button"
                onClick={() => {
                  // A skill still downloading: the menu stays closed until it ends.
                  if (applyingSkill) return;
                  const opening = !showSkillMenu;
                  setShowSkillMenu(opening);
                  setSlashDismissed(false);
                  setShowModelMenu(false);
                  setShowAspectMenu(false);
                  setShowQualityMenu(false);
                  setShowVideoMenu(false);
                  setShowVideoModeMenu(false);
                  if (opening) {
                    setSkillHighlighted(0);
                    ensureSkillsLoaded();
                  }
                }}
                aria-disabled={applyingSkill}
                className="flex items-center justify-center h-8 w-8 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-[#8F8F8F] hover:text-white hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/40 transition-all cursor-pointer aria-disabled:opacity-40 aria-disabled:cursor-default aria-disabled:hover:text-[#8F8F8F] aria-disabled:hover:bg-[#333333]/70 aria-disabled:hover:border-[#4A4A4A]"
                aria-label={t.skillsAria}
                aria-expanded={showSkillMenu}
              >
                <WandSparkles size={15} />
              </button>
            </Tooltip>

            {/* Video input mode: references (images/videos) or first/last frame */}
            {mode === "video" && canUseFrames && (
              <div ref={videoModeAnchorRef}>
                <button
                  type="button"
                  onClick={() => {
                    setShowVideoModeMenu(!showVideoModeMenu);
                    setShowModelMenu(false);
                    setShowAspectMenu(false);
                    setShowQualityMenu(false);
                    setShowVideoMenu(false);
                    setShowSkillMenu(false);
                  }}
                  className="flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-xs font-medium text-[#EDEDED] hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/50 transition-all cursor-pointer"
                  title={t.videoModeTitle}
                  aria-expanded={showVideoModeMenu}
                >
                  {frameMode ? <Clapperboard size={13} /> : <Paperclip size={13} />}
                  <span className="font-semibold">
                    {frameMode ? t.framesLabel : t.referencesLabel}
                  </span>
                  <ChevronDown size={11} className="text-[#8F8F8F]" />
                </button>

                  <AnchoredMenu
                    anchorRef={videoModeAnchorRef}
                    open={showVideoModeMenu}
                    className="w-full sm:w-64 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] p-1.5 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150"
                  >
                    <div className="px-2 py-1 text-[11px] font-semibold text-[#666666] uppercase tracking-wider">
                      {t.videoInputHeader}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setVideoInputMode("references");
                        setShowVideoModeMenu(false);
                        setAttachError(null);
                      }}
                      className={cn(
                        "w-full flex items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer",
                        !frameMode ? "bg-[#3ECF8E]/15 text-white" : "hover:bg-[#333333] text-[#EDEDED]",
                      )}
                    >
                      <Images size={14} className="mt-0.5 shrink-0 text-[#3ECF8E]" />
                      <span className="flex flex-col">
                        <span className="text-xs font-semibold">{t.referencesLabel}</span>
                        <span className="text-[10px] text-[#8F8F8F]">{t.imagesAndVideos}</span>
                      </span>
                      {!frameMode && <Check size={13} className="ml-auto text-[#3ECF8E]" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setVideoInputMode("frames");
                        setShowVideoModeMenu(false);
                        setAttachError(null);
                      }}
                      className={cn(
                        "w-full flex items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors cursor-pointer",
                        frameMode ? "bg-[#3ECF8E]/15 text-white" : "hover:bg-[#333333] text-[#EDEDED]",
                      )}
                    >
                      <Clapperboard size={14} className="mt-0.5 shrink-0 text-[#3ECF8E]" />
                      <span className="flex flex-col">
                        <span className="text-xs font-semibold">{t.framesLabel}</span>
                        <span className="text-[10px] text-[#8F8F8F]">{t.firstAndLastFrame}</span>
                      </span>
                      {frameMode && <Check size={13} className="ml-auto text-[#3ECF8E]" />}
                    </button>
                  </AnchoredMenu>
              </div>
            )}

            {/* Model Selector Pill */}
            <div ref={modelAnchorRef}>
              <Tooltip content={t.chooseModelTitle}>
                <button
                  type="button"
                  onClick={() => {
                    setShowModelMenu(!showModelMenu);
                    setShowAspectMenu(false);
                    setShowQualityMenu(false);
                    setShowSkillMenu(false);
                    setShowVideoModeMenu(false);
                  }}
                  className="flex items-center gap-1.5 h-8 px-2.5 sm:px-3 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-xs font-medium text-[#EDEDED] hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/50 transition-all cursor-pointer"
                >
                  <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#3ECF8E]/20 text-[10px] font-bold text-[#3ECF8E]">
                    {effectiveModel ? effectiveModel.creator.charAt(0) : "?"}
                  </span>
                  <span className="font-semibold max-w-[140px] sm:max-w-none truncate">
                    {effectiveModel ? effectiveModel.name : t.selectModelPill}
                  </span>
                  <ChevronDown size={11} className="shrink-0 text-[#8F8F8F]" />
                </button>
              </Tooltip>

              {/* Model Dropdown */}
                <AnchoredMenu
                  anchorRef={modelAnchorRef}
                  open={showModelMenu}
                  className="w-full sm:w-96 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] p-2 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150 max-h-80 sm:max-h-96 flex flex-col"
                >
                  {/* Dropdown Header */}
                  <div className="px-2 pb-2 text-[11px] font-semibold text-[#666666] uppercase tracking-wider flex items-center justify-between border-b border-[#3A3A3A]">
                    <span>{t.modelsHeader(mode === "image" ? t.modeImage : t.modeVideo)}</span>
                    <span className="font-mono text-[#3ECF8E]">{t.groupedByCompany}</span>
                  </div>

                  {/* Search Input */}
                  <div className="pt-2 pb-1.5 px-0.5">
                    <div className="relative flex items-center">
                      <Search size={13} className="absolute left-2.5 text-[#666666]" />
                      <input
                        type="text"
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        placeholder={t.searchModelsPlaceholder}
                        autoFocus
                        className="w-full h-7 pl-8 pr-7 rounded-lg border border-[#4A4A4A] bg-[#1C1C1C] text-xs text-white placeholder-[#666666] focus:outline-none focus:border-[#3ECF8E]"
                      />
                      {modelSearch && (
                        <button
                          type="button"
                          onClick={() => setModelSearch("")}
                          className="absolute right-2 text-[#666666] hover:text-white"
                        >
                          <X size={12} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Grouped Models List */}
                  <div className="overflow-y-auto flex-1 pr-1 space-y-3 mt-1">
                    {loading && models.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[#8F8F8F] flex items-center justify-center gap-2">
                        <Loader2 size={13} className="animate-spin" />
                        {t.loadingModels}
                      </div>
                    ) : error === "unauthenticated" ? (
                      <div className="py-6 text-center text-xs text-[#8F8F8F]">
                        {t.sessionExpired}
                      </div>
                    ) : error === "unavailable" ? (
                      <div className="py-6 text-center text-xs text-[#8F8F8F]">
                        {t.catalogUnavailable}
                      </div>
                    ) : models.length === 0 ? (
                      <div className="py-6 text-center text-xs text-[#8F8F8F]">
                        {t.noModels}
                      </div>
                    ) : (
                      Object.entries(modelsByCreator).map(([creator, group]) => (
                        <div key={creator} className="space-y-1">
                          {/* Company Section Header */}
                          <div className="flex items-center justify-between px-2 py-1 text-[11px] font-bold text-[#3ECF8E] uppercase tracking-wider bg-[#333333]/70 rounded-md sticky top-0 backdrop-blur-sm border border-[#4A4A4A]/50">
                            <span className="flex items-center gap-1.5">
                              <span className="h-1.5 w-1.5 rounded-full bg-[#3ECF8E]" />
                              {creator || t.otherCreators}
                            </span>
                            <span className="text-[10px] text-[#8F8F8F] lowercase font-normal">
                              {t.modelCount(group.length)}
                            </span>
                          </div>

                          {/* Models in Company */}
                          <div className="space-y-1 pl-1">
                            {group.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => {
                                  setPickedModel(m);
                                  setShowModelMenu(false);
                                  setModelSearch("");
                                }}
                                className={cn(
                                  "w-full flex flex-col items-start px-2.5 py-1.5 rounded-lg text-left transition-all cursor-pointer",
                                  effectiveModel?.id === m.id
                                    ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/40 shadow-sm"
                                    : "hover:bg-[#333333] text-[#EDEDED] border border-transparent"
                                )}
                              >
                                <div className="flex w-full items-center justify-between text-xs font-semibold">
                                  <span>{m.name}</span>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </AnchoredMenu>
            </div>

            {/* Aspect Ratio Selector Pill */}
            <div ref={aspectAnchorRef}>
              <Tooltip content={t.aspectTitle}>
                <button
                  type="button"
                  onClick={() => {
                    setShowAspectMenu(!showAspectMenu);
                    setShowModelMenu(false);
                    setShowQualityMenu(false);
                    setShowSkillMenu(false);
                    setShowVideoModeMenu(false);
                  }}
                  className="flex items-center gap-1.5 h-8 px-2.5 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-xs font-medium text-[#EDEDED] hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/50 transition-all cursor-pointer"
                >
                  <AspectRatioGlyph value={effectiveAspectRatio} className="text-[#8F8F8F]" />
                  <span className="font-mono">{effectiveAspectRatio}</span>
                  <ChevronDown size={11} className="text-[#8F8F8F]" />
                </button>
              </Tooltip>

              {/* Aspect Ratio Dropdown */}
                <AnchoredMenu
                  anchorRef={aspectAnchorRef}
                  open={showAspectMenu}
                  className="w-full sm:w-64 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] p-1.5 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150 max-h-72 overflow-y-auto"
                >
                  <div className="px-2 py-1 text-[11px] font-semibold text-[#666666] uppercase tracking-wider">
                    {t.proportions}
                  </div>
                  {offeredAspectRatios.map((ar) => (
                    <button
                      key={ar.value}
                      type="button"
                      onClick={() => {
                        setAspectRatio(ar.value);
                        setShowAspectMenu(false);
                      }}
                      className={cn(
                        "w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer",
                        effectiveAspectRatio === ar.value
                          ? "bg-[#3ECF8E]/15 text-white"
                          : "hover:bg-[#333333] text-[#EDEDED]"
                      )}
                    >
                      <span className="flex items-center gap-2.5 text-left">
                        <span
                          className={cn(
                            "flex h-4 w-[18px] shrink-0 items-center justify-center",
                            effectiveAspectRatio === ar.value ? "text-white" : "text-[#8F8F8F]"
                          )}
                        >
                          <AspectRatioGlyph value={ar.value} />
                        </span>
                        <span className="flex flex-col">
                          <span>{ar.label}</span>
                          {ar.titles.length > 0 && (
                            <span className="text-[10px] font-normal text-[#666666]">
                              {ar.titles.join(", ")}
                            </span>
                          )}
                        </span>
                      </span>
                      {effectiveAspectRatio === ar.value && (
                        <Check size={13} className="text-[#3ECF8E]" />
                      )}
                    </button>
                  ))}
                </AnchoredMenu>
            </div>

            {/* Quality Selector Pill (Imagem) */}
            {mode === "image" && (
              <div ref={qualityAnchorRef}>
                <Tooltip content={t.qualityTitle}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowQualityMenu(!showQualityMenu);
                      setShowModelMenu(false);
                      setShowAspectMenu(false);
                      setShowSkillMenu(false);
                      setShowVideoModeMenu(false);
                    }}
                    className="flex items-center gap-1 h-8 px-2.5 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-xs font-medium text-[#EDEDED] hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/50 transition-all cursor-pointer"
                  >
                    <span className="font-bold text-[#3ECF8E] font-mono">{quality}</span>
                    <ChevronDown size={11} className="text-[#8F8F8F]" />
                  </button>
                </Tooltip>

                {/* Quality Dropdown */}
                  <AnchoredMenu
                    anchorRef={qualityAnchorRef}
                    open={showQualityMenu}
                    className="w-full sm:w-52 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] p-1.5 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150"
                  >
                    <div className="px-2 py-1 text-[11px] font-semibold text-[#666666] uppercase tracking-wider">
                      {t.resolutionHeader}
                    </div>
                    {QUALITIES.map((q) => (
                      <button
                        key={q.value}
                        type="button"
                        onClick={() => {
                          setQuality(q.value);
                          setShowQualityMenu(false);
                        }}
                        className={cn(
                          "w-full flex flex-col items-start px-2 py-1.5 rounded-lg text-left transition-colors cursor-pointer",
                          quality === q.value
                            ? "bg-[#3ECF8E]/15 text-white"
                            : "hover:bg-[#333333] text-[#EDEDED]"
                        )}
                      >
                        <div className="flex w-full items-center justify-between text-xs font-bold">
                          <span>{q.label}</span>
                          {quality === q.value && <Check size={12} className="text-[#3ECF8E]" />}
                        </div>
                        <span className="text-[10px] text-[#8F8F8F]">{t.qualityDesc[q.value]}</span>
                      </button>
                    ))}
                  </AnchoredMenu>
              </div>
            )}

            {/* Video options (duration / resolution), from the model schema */}
            {mode === "video" && videoSpec && (
              <div ref={videoAnchorRef}>
                <Tooltip content={t.videoOptionsTitle}>
                  <button
                    type="button"
                    onClick={() => {
                      setShowVideoMenu(!showVideoMenu);
                      setShowQualityMenu(false);
                      setShowModelMenu(false);
                      setShowAspectMenu(false);
                      setShowSkillMenu(false);
                      setShowVideoModeMenu(false);
                    }}
                    className="flex items-center gap-1 h-8 px-2.5 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 text-xs font-medium text-[#EDEDED] hover:bg-[#3D3D3D] hover:border-[#3ECF8E]/50 transition-all cursor-pointer"
                  >
                    <span className="font-bold text-[#3ECF8E] font-mono">
                      {[videoDuration !== undefined ? `${videoDuration}s` : null, videoResolution]
                        .filter(Boolean)
                        .join(" · ") || t.standard}
                    </span>
                    <ChevronDown size={11} className="text-[#8F8F8F]" />
                  </button>
                </Tooltip>

                {effectiveModel && (
                  <AnchoredMenu
                    anchorRef={videoAnchorRef}
                    open={showVideoMenu}
                    className="w-full sm:w-60 rounded-xl border border-[#4A4A4A] bg-[#2E2E2E] p-2.5 shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150"
                  >
                    {durationSpec && (
                      <div className="mb-2">
                        <div className="flex items-center justify-between px-0.5 pb-1 text-[11px] font-semibold text-[#666666] tracking-wider">
                          <span className="uppercase">{t.duration}</span>
                          <span className="font-mono text-[#3ECF8E] ">{videoDuration}s</span>
                        </div>
                        <Slider
                          value={videoDuration ?? durationSpec.min}
                          min={durationSpec.min}
                          max={durationSpec.max}
                          step={durationSpec.step}
                          onValueChange={(value) =>
                            setVideoPick({
                              modelId: effectiveModel.id,
                              resolution: activePick?.resolution,
                              duration: value,
                            })
                          }
                        >
                          <SliderControl>
                            <SliderTrack>
                              <SliderIndicator />
                            </SliderTrack>
                            <SliderThumb
                              getAriaLabel={() => t.durationAria}
                              getAriaValueText={(formatted, value) => `${value}s`}
                            />
                          </SliderControl>
                        </Slider>
                        <div className="flex justify-between text-[10px] text-[#8F8F8F] font-mono">
                          <span>{durationSpec.min}s</span>
                          <span>{durationSpec.max}s</span>
                        </div>
                      </div>
                    )}
                    {resolutions.length > 0 && (
                      <div>
                        <div className="px-0.5 pb-1 text-[11px] font-semibold text-[#666666] uppercase tracking-wider">
                          {t.resolutionHeader}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {resolutions.map((r) => (
                            <button
                              key={r}
                              type="button"
                              onClick={() =>
                                setVideoPick({
                                  modelId: effectiveModel.id,
                                  duration: activePick?.duration,
                                  resolution: r,
                                })
                              }
                              className={cn(
                                "px-2 py-1 rounded-lg text-xs font-bold font-mono cursor-pointer transition-colors",
                                videoResolution === r
                                  ? "bg-[#3ECF8E]/15 text-white border border-[#3ECF8E]/50"
                                  : "border border-[#4A4A4A] text-[#EDEDED] hover:bg-[#333333]",
                              )}
                            >
                              {r}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </AnchoredMenu>
                )}
              </div>
            )}

            {/* Batch Count Stepper (Menos / Mais) */}
            {mode === "image" && (
            <Tooltip content={t.batchTitle}>
              <div
                className="flex items-center h-8 rounded-xl border border-[#4A4A4A] bg-[#333333]/70 px-1 text-xs text-[#EDEDED]"
              >
                <button
                  type="button"
                  onClick={() => setBatchCount(Math.max(1, batchCount - 1))}
                  disabled={batchCount <= 1}
                  className="h-6 w-6 flex items-center justify-center rounded-lg hover:bg-[#3D3D3D] disabled:opacity-30 disabled:pointer-events-none text-[#8F8F8F] hover:text-white transition-colors cursor-pointer"
                  aria-label={t.less}
                >
                  <Minus size={11} />
                </button>
                <span className="px-1.5 font-mono text-[11px] font-semibold text-white">
                  {batchCount} <span className="text-[#666666]">/</span> 4
                </span>
                <button
                  type="button"
                  onClick={() => setBatchCount(Math.min(4, batchCount + 1))}
                  disabled={batchCount >= 4}
                  className="h-6 w-6 flex items-center justify-center rounded-lg hover:bg-[#3D3D3D] disabled:opacity-30 disabled:pointer-events-none text-[#8F8F8F] hover:text-white transition-colors cursor-pointer"
                  aria-label={t.more}
                >
                  <Plus size={11} />
                </button>
              </div>
            </Tooltip>
            )}

            {/* Advanced Toggle — only models that declare negativePrompt have a use for it */}
            {supportsNegativePrompt && (
              <Tooltip content={t.advancedTitle}>
                <button
                  type="button"
                  onClick={() => setShowAdvanced(!showAdvanced)}
                  className={cn(
                    "flex items-center justify-center h-8 w-8 rounded-xl border border-[#4A4A4A] text-[#8F8F8F] hover:bg-[#333333] hover:text-white transition-colors cursor-pointer",
                    showAdvanced && "bg-[#333333] text-[#3ECF8E] border-[#3ECF8E]/40"
                  )}
                >
                  <Sliders size={13} />
                </button>
              </Tooltip>
            )}
          </div>

          {/* Botão Oficial: GERAR · preço estimado em USD */}
          <button
            type="button"
            onClick={() => handleSubmit()}
            disabled={!prompt.trim() || isGenerating || !effectiveModel}
            className={cn(
              "flex flex-col items-center justify-center h-10 px-4 rounded-xl font-bold text-xs uppercase tracking-wider fire-button disabled:opacity-40 disabled:pointer-events-none select-none cursor-pointer w-full sm:w-auto sm:min-w-[170px] shrink-0 whitespace-nowrap"
            )}
            title={effectiveModel ? t.generatesBy(effectiveModel.creator) : t.selectAModel}
          >
            {isGenerating ? (
              <div className="flex items-center gap-2">
                <Loader2 size={14} className="animate-spin" />
                <span>{t.generating}</span>
              </div>
            ) : (
              <>
                <div className="flex items-center gap-1.5 leading-none">
                  <Sparkles size={13} />
                  <span className="flex items-center gap-1.5">
                    <span>{t.generate}</span>
                    {costQualifier && (
                      <span className="font-normal normal-case tracking-normal opacity-80">
                        {costQualifier}
                      </span>
                    )}
                    <span
                      title={
                        estimate.kind === "unknown" && !schemaLoading
                          ? t.priceOnRequest
                          : undefined
                      }
                    >
                      {costLabel}
                    </span>
                  </span>
                </div>
                <span className="text-[9px] font-normal tracking-normal text-[#1C1C1C] lowercase mt-0.5">
                  {effectiveModel ? t.byCreator(effectiveModel.creator) : t.selectAModel}
                </span>
              </>
            )}
          </button>
        </div>
        </div>

        {skillMenuOpen && !applyingSkill && (
          <SkillPickerMenu
            skills={skills}
            loading={skillsLoading}
            error={skillsError}
            query={skillQuery}
            onQueryChange={(value) => {
              setSkillSearch(value);
              setSkillHighlighted(0);
            }}
            onRetry={() => void loadSkills(true)}
            onPick={selectSkill}
            onClose={() => {
              setShowSkillMenu(false);
              setSlashDismissed(true);
            }}
            showSearch={!slashActive}
            highlighted={skillHighlighted}
            onHighlightChange={setSkillHighlighted}
            onSearchKeyDown={(e) => {
              if (e.key === "ArrowDown" && filteredSkills.length > 0) {
                e.preventDefault();
                setSkillHighlighted((prev) => (prev + 1) % filteredSkills.length);
              } else if (e.key === "ArrowUp" && filteredSkills.length > 0) {
                e.preventDefault();
                setSkillHighlighted(
                  (prev) => (prev - 1 + filteredSkills.length) % filteredSkills.length,
                );
              } else if (e.key === "Enter" && filteredSkills[skillHighlighted]) {
                e.preventDefault();
                selectSkill(filteredSkills[skillHighlighted]);
              } else if (e.key === "Escape") {
                e.preventDefault();
                setShowSkillMenu(false);
              }
            }}
          />
        )}
      </div>
      </div>

      {picker && (
        <ReferencePicker
          initialTab={picker}
          onClose={() => {
            setPicker(null);
            setFramePickerSlot(null);
          }}
          canAttach={framePickerSlot ? true : canAttach}
          limit={framePickerSlot ? 1 : attachmentLimit}
          videoLimit={pickerMultiMedia && canAttachVideo ? videoAttachmentLimit : null}
          audioLimit={pickerMultiMedia && canAttachAudio ? audioLimit : null}
          allowMultiMedia={pickerMultiMedia}
          showElements={!framePickerSlot}
          uploads={pickerUploads}
          attachedUploadIds={pickerAttachedUploadIds}
          elements={elements}
          mentionedHandles={mentionedHandles}
          generations={generations}
          attachedGenerationIds={
            framePickerSlot
              ? []
              : attachedIds.flatMap((id) => pool.find((x) => x.id === id)?.genId ?? [])
          }
          onUploadFiles={(files) =>
            storeFiles(
              files,
              framePickerSlot ? frameConstraintError : attachmentConstraintError,
              pickerMultiMedia,
            )
          }
          onRemoveUpload={removeUpload}
          onConfirm={(selection) => void handlePickerConfirm(selection)}
        />
      )}
    </div>
  );
}
