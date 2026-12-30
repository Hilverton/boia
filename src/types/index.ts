export type AspectRatio =
  | "1:1"
  | "16:9"
  | "9:16"
  | "4:5"
  | "5:4"
  | "3:2"
  | "2:3"
  | "4:3"
  | "3:4"
  | "21:9";

export type ModelMode = "image" | "video";

export type ModelQuality = "1K" | "2K" | "4K";

export interface ModelSizeMap {
  [quality: string]: {
    [aspectRatio: string]: [number, number];
  };
}

export interface AIModel {
  id: string;
  name: string;
  air: string;
  creator: string;
  provider: "Runware" | "Sjinn" | string;
  type: ModelMode;
  status: "live" | "preview" | "beta";
  costPerGen: number; // in USD
  costBrl: number; // in BRL (calculated with current exchange rate)
  description: string;
  badge?: string;
  caps?: string[];
  promptMax?: number;
  negativePrompt?: boolean;
  sizes?: ModelSizeMap;
}

export type ReferenceMediaKind = "image" | "video" | "audio";

export type ReferenceOrigin = "element" | "attachment";

/** Um arquivo persistido no modal Uploads (imagem, vídeo ou MP3). */
export interface UploadItem {
  id: string;
  kind: ReferenceMediaKind;
  label: string;
  /** Signed URL used for preview and lazy download; never stored in the database. */
  url: string;
  mimeType: string;
  durationSeconds?: number;
  createdAt: string;
}

/** A media item the prompt was built from: an element image or an uploaded file. */
export interface GenerationReference {
  /** Element handle (`@name`) or the file name for an attachment. */
  label: string;
  kind: ReferenceMediaKind;
  origin: ReferenceOrigin;
  /**
   * Storage path of the media, under the owner's `<userId>/` prefix. The panel
   * signs it on read; the signed URL itself is never stored.
   */
  path?: string;
  /** Signed URL, filled in when the generation is read. */
  url?: string;
  /** Widens the type so it satisfies a JSON column's index signature. */
  [key: string]: string | undefined;
}

export interface GenerationItem {
  id: string;
  prompt: string;
  negativePrompt?: string;
  model: string;
  modelKey?: string;
  air?: string;
  aspectRatio: AspectRatio;
  quality?: ModelQuality;
  imageUrl: string;
  videoUrl?: string;
  /** Storage path of the image, when the file was synced to the bucket. */
  imagePath?: string;
  /** Storage path of the video, when the file was synced to the bucket. */
  videoPath?: string;
  status: "ready" | "generating" | "failed";
  progress?: number;
  /** Client-only placeholder shown while an image request is still running (not saved yet). */
  pending?: boolean;
  error?: string;
  cost: number;
  costBrl?: number;
  createdAt: string;
  dimensions: string;
  seed: number;
  isFavorite?: boolean;
  /** True once the user downloaded the media. */
  isDownloaded?: boolean;
  /** True once the user opened the generation's detail view. */
  isViewed?: boolean;
  type: ModelMode;
  projectId?: string;
  folderId?: string;
  /** Media the prompt was built from, in the order the model received them. */
  references?: GenerationReference[];
}

export interface ProjectMember {
  userId: string;
  name: string;
  avatarUrl?: string;
  role: "owner" | "member";
}

export interface ProjectItem {
  id: string;
  name: string;
  isPrivate: boolean;
  /** Fixed to the top of the sidebar list. */
  pinned?: boolean;
  /** Hidden from the sidebar list but not deleted. */
  archived?: boolean;
  coverUrl?: string;
  itemsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ElementImage {
  id: string;
  original: string;
  thumb?: string;
}

export interface ElementTag {
  id: string;
  name: string;
  version?: string;
  handle?: string; // e.g. "Rick01"
  kind: "personagem" | "local" | "adereco";
  status:
    | "Sem status"
    | "andamento"
    | "aprovado"
    | "Precisa de revisão"
    | "Rejeitado"
    | "";
  triggerTag: string; // e.g. "@Rick01"
  avatarUrl?: string;
  images?: ElementImage[];
  description?: string;
  createdAt?: string;
}

/** One example material of a skill; `label` is the name cited in the prompt. */
export interface SkillMaterial {
  id: string;
  label: string;
  /** Signed URL; the raw storage path never leaves the server. */
  url: string;
  sortOrder: number;
}

/** A reusable generation recipe, private to its owner. */
export interface Skill {
  id: string;
  name: string;
  summary: string;
  whenToUse: string | null;
  howToUse: string | null;
  expectedOutput: string | null;
  outputType: "image" | "video";
  presetPrompt: string | null;
  /** Signed URL of the 16:9 cover, or null. */
  coverUrl: string | null;
  materials: SkillMaterial[];
  createdAt: string;
  updatedAt: string;
}

// ---- Runware public catalog (see src/lib/runware/catalog.ts) ----

export type RunwareModelStatus = "live" | "deprecated" | "coming-soon";

export interface RunwareModel {
  id: string;
  air: string;
  name: string;
  status: RunwareModelStatus | string;
  capabilities: string[];
  creator?: string;
  architecture?: string;
  /** Output kind derived from capabilities; "other" = audio, text, 3D, tooling. */
  outputKind: ModelMode | "other";
}

export interface PricingRate {
  amount: number;
  unit: string;
  display: string;
  /** Variant the rate applies to, e.g. "720p". */
  label?: string;
  /** Rate applies only from the Nth unit on. */
  after?: number;
  [extra: string]: unknown;
}

export interface PricingSample {
  configuration: string;
  price: number;
  [extra: string]: unknown;
}

export interface ModelPricing {
  currency: string;
  /** "token" means `amount` is per token, not per output. */
  basis?: string;
  rates?: PricingRate[];
  /** Fallbacks when `rates` is absent. */
  measured?: PricingSample[];
  examples?: PricingSample[];
  [extra: string]: unknown;
}

/** One declarative constraint from the schema's `x-constraints`. */
export interface Constraint {
  operation: string;
  parameters: string[];
  scope?: string;
  minimum?: number;
  maximum?: number;
  /** Applies only when this condition holds (e.g. `{ absent: [...] }`). */
  when?: Record<string, unknown>;
  [extra: string]: unknown;
}

export interface ModelModeInfo {
  id: string;
  inputs: string[];
  frames?: string[];
  frameCount?: number;
  [extra: string]: unknown;
}

export interface ModelSizeOption {
  title: string;
  width: number;
  height: number;
}

/** Video-specific request constraints declared by a model's public schema. */
export interface VideoSchema {
  duration: { min: number; max: number; default: number; step: number } | null;
  resolutions: string[];
}

export interface ModelInputSpec {
  type: "array" | "string";
  minItems?: number;
  maxItems?: number;
}

export interface ModelRequestSpec {
  /** properties.inputs.properties: nome do input -> spec. {} se o modelo não declara inputs. */
  inputs: Record<string, ModelInputSpec>;
  /** nomes em properties.settings.properties ([] se ausente) */
  settings: string[];
  /** enum de properties.settings.properties.quality, ou null se não existe */
  settingsQuality: string[] | null;
  /** nomes em properties.providerSettings.properties ([] se ausente) */
  providerSettings: string[];
  /** properties.resolution.enum ([] se ausente) */
  resolutions: string[];
  /** properties.outputFormat.enum ([] se ausente) */
  outputFormats: string[];
  /** properties.deliveryMethod.enum ([] se ausente) e seu default (null se ausente) */
  deliveryMethods: string[];
  defaultDelivery: string | null;
  /** properties.positivePrompt.description, ou null */
  promptDescription: string | null;
}

export interface RunwareModelSchema {
  id: string;
  air: string;
  name: string;
  pricing: ModelPricing | null;
  modes: ModelModeInfo[];
  constraints: Constraint[];
  /** Fixed width/height pairs the model accepts, when it restricts them. */
  sizes: ModelSizeOption[];
  /** Names of the request properties the model accepts. */
  properties: string[];
  /** Duration/resolution constraints, or null when the model has no video schema. */
  video: VideoSchema | null;
  /** Everything needed to build the model's request payload from its schema. */
  request: ModelRequestSpec;
}

/** Real account balance returned by `GET /api/runware/account` (USD). */
export interface RunwareAccount {
  balance: number;
}
