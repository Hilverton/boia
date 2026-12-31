import "server-only";

import { NextResponse } from "next/server";
import * as z from "zod";

import { STANDARD_SIZES } from "@/data/models";
import { MAX_REQUEST_MEDIA_CHARS, totalMediaChars, validAttachments } from "@/lib/attachments";
import { imageFactsFromDataUrl } from "@/lib/image-facts";
import { getRunwareKey } from "@/lib/dal";
import { toGenerationItem, type GenerationSource } from "@/lib/generations";
import { rateLimit } from "@/lib/rate-limit";
import { QUEUE_WINDOW_MS, queueFullMessage } from "@/lib/queue-limit";
import { getCatalog, getModelSchema, MODEL_ID_PATTERN } from "@/lib/runware/catalog";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { attachmentImageFacts, validateInputImages } from "@/lib/runware/constraints";
import { pickDimensions } from "@/lib/runware/dimensions";
import {
  buildFrameImageInputs,
  frameImageLabel,
  validateFrameImageCount,
} from "@/lib/runware/frame-images";
import { pickVideoSize } from "@/lib/runware/video-size";
import {
  describeAudioAttachments,
  describeVideoAttachments,
} from "@/lib/runware/prompt-refs";
import { buildReferenceRequest, MAX_PROMPT_HANDLES } from "@/lib/runware/reference-request";
import { classifyPromptHandles } from "@/lib/runware/references";
import {
  removeReferenceObjects,
  uploadReferenceAttachments,
} from "@/lib/runware/reference-storage";
import {
  AUDIO_BUCKET,
  audioTaskInputs,
  gateAudioReferences,
  MAX_AUDIO_REFERENCES,
  missingAudioPaths,
  ownsAudioPaths,
  signAudioReferences,
  type AudioTaskTarget,
} from "@/lib/runware/audio-references";
import {
  MAX_VIDEO_REFERENCES,
  missingVideoPaths,
  ownsVideoPaths,
  signVideoReferences,
  VIDEO_BUCKET,
} from "@/lib/runware/video-reference-uploads";
import { resolveVideoReferences, type ResolvedVideoReference } from "@/lib/runware/video-references";
import { objectStorage } from "@/lib/object-storage";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AspectRatio, GenerationReference, RunwareModel } from "@/types";
import type { PromptHandles } from "@/lib/media-tags";
import { logError } from "@/lib/safe-log";
import { getLocale, getMessages } from "@/i18n/server";
import { apiRunwareGenerateMessages } from "@/i18n/messages/app-api-runware-generate";

const NO_STORE = { "Cache-Control": "private, no-store" };
const ACK_TIMEOUT_MS = 15_000;
const COLUMNS =
  "id, prompt, model_key, air, aspect_ratio, quality, image_path, image_url, video_path, video_url, cost_usd, seed, dimensions, negative_prompt, is_favorite, type, project_id, status, created_at, params";

const aspectRatios = Object.keys(STANDARD_SIZES["1K"]) as [AspectRatio, ...AspectRatio[]];

const videoSchema = z.object({
  modelId: z.string().regex(MODEL_ID_PATTERN),
  prompt: z.string().trim().min(1).max(50000),
  negativePrompt: z.string().trim().max(2000).optional(),
  projectId: z.uuid(),
  aspectRatio: z.enum(aspectRatios),
  duration: z.number().int().min(1).max(600).optional(),
  resolution: z.string().optional(),
  ignoreMissing: z.boolean().optional().default(false),
  attachments: z.array(z.string()).max(8).optional().default([]),
  // First and last frame of the video, as image data URLs.
  frameImages: z.array(z.string()).max(2).optional().default([]),
  // Ids of the caller's own videos, picked in the gallery as references.
  referenceVideoIds: z.array(z.uuid()).max(MAX_VIDEO_REFERENCES).optional().default([]),
  // Storage paths of MP4/WebM files the client uploaded to /api/runware/video-upload.
  referenceVideoPaths: z.array(z.string()).max(MAX_VIDEO_REFERENCES).optional().default([]),
  // Storage paths of MP3s the client uploaded to /api/runware/audio-upload. The file contents are
  // never in this body; the paths are checked against the caller's own folder.
  referenceAudioPaths: z.array(z.string()).max(MAX_AUDIO_REFERENCES).optional().default([]),
});

// A video task can start well after the request, so element image URLs live longer than for images.
const REFERENCE_URL_TTL_S = 3_600;

/**
 * The audio paths of this request, once they are validated as the caller's own. They were uploaded
 * for this request, so every exit removes them, except the two where Runware may still fetch them:
 * an accepted task, and an acknowledgement that timed out (the task may already be running).
 */
interface AudioGrant {
  paths: string[];
  keep: boolean;
}

function jsonError(error: string, status: number, detail?: string) {
  return NextResponse.json(detail ? { error, detail } : { error }, {
    status,
    headers: NO_STORE,
  });
}

function log(message: string, error: unknown): void {
  logError(message, error);
}

/**
 * Cria a geração de vídeo do usuário (uma tarefa assíncrona). Mesmo comportamento para a rota
 * `POST /api/runware/video` e para a ferramenta MCP `generate`. Os áudios e vídeos reenviados para
 * esta request saem do Storage em qualquer saída, exceto quando a Runware pode ainda buscá-los.
 */
export async function createVideoGeneration(userId: string, body: unknown): Promise<Response> {
  const grant: AudioGrant = { paths: [], keep: false };
  try {
    return await createVideo(userId, body, grant);
  } finally {
    if (!grant.keep) await removeReferenceObjects(grant.paths);
  }
}

async function createVideo(userId: string, body: unknown, grant: AudioGrant): Promise<Response> {
  const t = await getMessages(apiRunwareGenerateMessages);
  const locale = await getLocale();
  const limited = rateLimit({ key: `video:${userId}`, limit: 12, windowMs: 60_000 });
  if (!limited.ok) {
    return NextResponse.json(
      { error: t.rateLimited },
      {
        status: 429,
        headers: { ...NO_STORE, "Retry-After": String(limited.retryAfterS) },
      },
    );
  }

  const parsed = videoSchema.safeParse(body);
  if (!parsed.success) return jsonError(t.invalidGenerationData, 400);

  const { projectId, modelId, prompt, negativePrompt, aspectRatio, ignoreMissing, attachments } =
    parsed.data;
  const referenceVideoIds = parsed.data.referenceVideoIds;
  const referenceVideoPaths = parsed.data.referenceVideoPaths;
  const referenceAudioPaths = parsed.data.referenceAudioPaths;
  const frameImages = parsed.data.frameImages;

  // A path outside the caller's own folder is refused before anything else is read or removed.
  // Only paths that pass these checks are ever handed to the cleanup.
  if (!ownsAudioPaths(userId, referenceAudioPaths)) {
    return jsonError(t.audioPathInvalid, 400);
  }
  if (!ownsVideoPaths(userId, referenceVideoPaths)) {
    return jsonError(t.videoPathInvalid, 400);
  }
  grant.paths = [...referenceAudioPaths, ...referenceVideoPaths];

  // Images and frame images share one budget: the body carries both. Audio is only a path.
  if (totalMediaChars(attachments, frameImages) > MAX_REQUEST_MEDIA_CHARS) {
    return jsonError(t.attachmentsTooLarge, 413);
  }
  if (!validAttachments(attachments)) return jsonError(t.invalidAttachments, 400);
  if (!validAttachments(frameImages)) return jsonError(t.invalidFrames, 400);
  // `@image1`-style tags name the attachments of this request; the other handles are elements. Frames
  // take no references, so with frames every handle is an element.
  let promptHandles: PromptHandles;
  try {
    promptHandles = await classifyPromptHandles({
      userId,
      prompt,
      counts: frameImages.length > 0
        ? { image: 0, video: 0, audio: 0 }
        : {
            image: attachments.length,
            video: referenceVideoIds.length + referenceVideoPaths.length,
            audio: referenceAudioPaths.length,
          },
    });
  } catch (error) {
    log("runware video: handle lookup failed", error);
    return jsonError(t.generationFailed, 500);
  }
  if (promptHandles.elements.length > MAX_PROMPT_HANDLES) {
    return jsonError(t.tooManyPromptElements, 422);
  }

  const { data: project, error: projectError } = await createAdminClient()
    .from("projects")
    .select("id")
    .eq("id", projectId)
    .eq("owner_id", userId)
    .eq("hidden", false)
    .maybeSingle();
  if (projectError) {
    log("runware video: project lookup failed", projectError);
    return jsonError(t.generationFailed, 500);
  }
  if (!project) return jsonError(t.projectNotFound, 404);

  let model: RunwareModel | undefined;
  try {
    model = (await getCatalog()).find((m) => m.id === modelId);
  } catch (error) {
    log("runware video: catalog unavailable", error);
    return jsonError(t.generationFailed, 502);
  }
  if (!model || !model.air || model.outputKind !== "video" || model.status !== "live") {
    return jsonError(t.modelNotFound, 404);
  }

  // Fila: os vídeos em geração do usuário, mais o pedido agora, não passam do teto. Feito antes do
  // schema, dos uploads de referência e de qualquer linha ou chamada à Runware. Os áudios já
  // validados saem do Storage pelo `finally` de createVideoGeneration. Sem lock no banco: duas
  // requisições simultâneas podem passar um pouco do teto. Aceito.
  const { count: running, error: queueError } = await createAdminClient()
    .from("generations")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("type", "video")
    .eq("status", "generating")
    .gt("created_at", new Date(Date.now() - QUEUE_WINDOW_MS).toISOString());
  if (queueError || running === null) {
    log("runware video: queue lookup failed", queueError ?? new Error("no count"));
    return jsonError(t.generationFailed, 500);
  }
  const queueFull = queueFullMessage("video", running, 1);
  if (queueFull) return jsonError(queueFull, 429);

  let schema;
  try {
    schema = await getModelSchema(modelId);
  } catch (error) {
    log("runware video: schema unavailable", error);
    return jsonError(t.generationFailed, 502);
  }

  // A schema that does not declare negativePrompt ignores the value silently.
  const negativeForTask =
    schema.properties.includes("negativePrompt") && negativePrompt ? negativePrompt : undefined;

  const video = schema.video;
  if (!video) return jsonError(t.modelNoVideo, 400);

  // Frame inputs and reference inputs are alternatives: a request that mixes them
  // would depend on model-specific x-modes this route does not select from.
  const frameInput = schema.request.inputs.frameImages;
  const useFrames = frameImages.length > 0;
  let frameDimensions: string | null = null;
  if (useFrames) {
    if (
      attachments.length > 0 ||
      referenceVideoIds.length > 0 ||
      referenceVideoPaths.length > 0
    ) {
      return jsonError(t.chooseRefsOrFrames, 422);
    }
    if (!frameInput) return jsonError(t.modelNoFrames, 422);
    const countError = validateFrameImageCount(frameImages.length, frameInput, locale);
    if (countError) return jsonError(countError, 422);
    const facts = attachmentImageFacts(frameImages, imageFactsFromDataUrl);
    const violations = validateInputImages(schema.constraints, "frameImages", facts, undefined, locale);
    if (violations.length > 0) {
      return jsonError(
        t.frameOutOfBounds,
        422,
        violations.map((violation) => violation.message).join("; "),
      );
    }
    const first = facts[0];
    if (first?.width !== undefined && first.height !== undefined) {
      frameDimensions = `${first.width}x${first.height}`;
    }
  }

  // Audio: the model must take it, and each object must exist. Frames do not block it: a model can
  // take a first frame together with its audio. A missing object would give Runware a dead URL.
  let audioTarget: AudioTaskTarget | null = null;
  if (referenceAudioPaths.length > 0) {
    const gate = gateAudioReferences(schema.request.inputs, referenceAudioPaths.length, locale);
    if (!gate.ok) return jsonError(gate.error, 422);
    audioTarget = gate.target;

    let missing: string[];
    try {
      missing = await missingAudioPaths(referenceAudioPaths, objectStorage.from(AUDIO_BUCKET));
    } catch (error) {
      log("runware video: audio lookup failed", error);
      return jsonError(t.audioLookupFailed, 500);
    }
    if (missing.length > 0) return jsonError(t.audioNotFound, 422);
  }

  // Uploaded videos: the model must take reference videos, stay within maxItems, and each object
  // must exist before any image upload or Storage signing for this request.
  if (!useFrames && referenceVideoPaths.length > 0) {
    const limits = schema.request.inputs.referenceVideos;
    if (!limits) return jsonError(t.modelNoReferenceVideos, 422);
    if (
      limits.maxItems !== undefined &&
      referenceVideoIds.length + referenceVideoPaths.length > limits.maxItems
    ) {
      return jsonError(t.tooManyReferenceVideos, 422);
    }
    let missingVideos: string[];
    try {
      missingVideos = await missingVideoPaths(referenceVideoPaths, objectStorage.from(VIDEO_BUCKET));
    } catch (error) {
      log("runware video: video upload lookup failed", error);
      return jsonError(t.videoLookupFailed, 500);
    }
    if (missingVideos.length > 0) return jsonError(t.videoNotFound, 422);
  }

  // Duration comes from the schema; a model that declares none gets the model default.
  const durationSpec = video.duration;
  let duration: number | undefined;
  if (durationSpec) {
    duration = parsed.data.duration ?? durationSpec.default;
    if (duration < durationSpec.min || duration > durationSpec.max) {
      return jsonError(t.invalidDuration, 400);
    }
  }

  // A schema that declares `resolution` uses it exclusively; otherwise the
  // chosen aspect ratio is resolved into width/height from the published sizes.
  const resolutions = video.resolutions;
  let resolution: string | undefined;
  let width: number | undefined;
  let height: number | undefined;
  let useSize = false;
  if (resolutions.length > 0) {
    resolution = parsed.data.resolution ?? resolutions[0];
    if (!resolutions.includes(resolution)) {
      return jsonError(t.invalidResolution, 400);
    }
    // A bare `resolution` ignores the chosen aspect ratio (it follows the input media, else the
    // model default). When the model also publishes sizes for that resolution, send those instead.
    const sized = pickVideoSize(schema.sizes, resolution, aspectRatio);
    if (sized) {
      [width, height] = sized;
      useSize = true;
    }
  } else {
    [width, height] = pickDimensions(schema.sizes, aspectRatio, "1K");
  }

  const credential = await getRunwareKey(userId);
  if (!credential) return jsonError(t.noKeyConfigured, 404);

  let positivePrompt = prompt;
  let referenceUrls: string[] = [];
  let referenceList: GenerationReference[] = [];

  // The attachments are uploaded before the reference plan is built: the
  // generation row keeps the Storage paths so the panel can show the previews.
  let attachmentPaths: string[] = [];
  if (attachments.length > 0) {
    try {
      attachmentPaths = await uploadReferenceAttachments(userId, attachments);
    } catch (error) {
      logError(
        "runware video: reference upload failed",
        error,
      );
      return jsonError(t.attachmentsSaveFailed, 500);
    }
  }

  // Frames are stored the same way so the panel can show what the video started
  // and ended on. The task itself gets the data URL, as the attachments do.
  let framePaths: string[] = [];
  if (useFrames) {
    try {
      framePaths = await uploadReferenceAttachments(userId, frameImages);
    } catch (error) {
      logError("runware video: frame upload failed", error);
      await removeReferenceObjects(attachmentPaths);
      return jsonError(t.framesSaveFailed, 500);
    }
  }
  // The objects this request uploaded itself. The audio is not here: it came from the upload
  // endpoint, and the cleanup in createVideoGeneration covers it.
  const uploadedObjects = [...attachmentPaths, ...framePaths];

  // Runware takes audio only as a URL, so each file goes to the task as a signed Storage URL.
  let audioUrls: string[] = [];
  if (referenceAudioPaths.length > 0) {
    const signed = await signAudioReferences(userId, referenceAudioPaths, REFERENCE_URL_TTL_S);
    if (!signed) {
      await removeReferenceObjects(uploadedObjects);
      return jsonError(t.audioPrepareFailed, 500);
    }
    audioUrls = signed;
  }

  if (
    !useFrames &&
    (promptHandles.elements.length > 0 || promptHandles.media.length > 0 || attachments.length > 0)
  ) {
    const references = await buildReferenceRequest({
      userId,
      prompt,
      attachments,
      attachmentPaths,
      spec: schema.request,
      constraints: schema.constraints,
      ignoreMissing,
      urlTtlSeconds: REFERENCE_URL_TTL_S,
      locale,
      promptHandles,
    });
    if (!references.ok) {
      await removeReferenceObjects(uploadedObjects);
      return jsonError(references.error, references.status, references.detail);
    }
    positivePrompt = references.positivePrompt;
    referenceUrls = references.referenceUrls;
    referenceList = references.references;
    const limits = schema.request.inputs.referenceImages;
    if (referenceUrls.length > 0 && limits) {
      if (limits.minItems !== undefined && referenceUrls.length < limits.minItems) {
        await removeReferenceObjects(uploadedObjects);
        return jsonError(t.modelNeedsMinImages(limits.minItems), 422);
      }
      if (limits.maxItems !== undefined && referenceUrls.length > limits.maxItems) {
        await removeReferenceObjects(uploadedObjects);
        return jsonError(t.tooManyReferenceImages, 422);
      }
    }
  }

  if (useFrames) {
    framePaths.forEach((path, index) => {
      referenceList.push({
        path,
        kind: "image",
        origin: "attachment",
        label: frameImageLabel(index),
      });
    });
  }

  referenceAudioPaths.forEach((path, index) => {
    referenceList.push({
      path,
      kind: "audio",
      origin: "attachment",
      label: `Áudio ${index + 1}`,
    });
  });

  // Videos picked as references are the caller's own generations: the URL comes
  // from Storage (signed) or the stored remote URL, never from the request body.
  let referenceVideos: ResolvedVideoReference[] = [];
  let uploadedVideoUrls: string[] = [];
  if (!useFrames && (referenceVideoIds.length > 0 || referenceVideoPaths.length > 0)) {
    const limits = schema.request.inputs.referenceVideos;
    if (!limits) {
      await removeReferenceObjects(uploadedObjects);
      return jsonError(t.modelNoReferenceVideos, 422);
    }
    if (referenceVideoIds.length > 0) {
      const resolved = await resolveVideoReferences(userId, referenceVideoIds, locale);
      if (!resolved.ok) {
        await removeReferenceObjects(uploadedObjects);
        return jsonError(resolved.error, resolved.status);
      }
      referenceVideos = resolved.videos;
    }
    if (
      limits.maxItems !== undefined &&
      referenceVideos.length + referenceVideoPaths.length > limits.maxItems
    ) {
      await removeReferenceObjects(uploadedObjects);
      return jsonError(t.tooManyReferenceVideos, 422);
    }
    if (referenceVideoPaths.length > 0) {
      const signedVideos = await signVideoReferences(
        userId,
        referenceVideoPaths,
        REFERENCE_URL_TTL_S,
      );
      if (!signedVideos) {
        await removeReferenceObjects(uploadedObjects);
        return jsonError(t.videoPrepareFailed, 500);
      }
      uploadedVideoUrls = signedVideos;
      referenceVideoPaths.forEach((path, index) => {
        referenceList.push({
          path,
          kind: "video",
          origin: "attachment",
          label: `Vídeo ${referenceVideos.length + index + 1}`,
        });
      });
    }
    positivePrompt += describeVideoAttachments(referenceVideos.length + uploadedVideoUrls.length);
  }
  if (referenceAudioPaths.length > 0) {
    positivePrompt += describeAudioAttachments(referenceAudioPaths.length);
  }

  const allReferenceVideoUrls = [
    ...referenceVideos.map((video) => video.url),
    ...uploadedVideoUrls,
  ];
  const frameTaskInputs = useFrames ? buildFrameImageInputs(frameImages, frameInput) : [];

  const taskUUID = crypto.randomUUID();
  const task = {
    taskType: "videoInference",
    taskUUID,
    model: model.air,
    positivePrompt,
    ...(negativeForTask !== undefined ? { negativePrompt: negativeForTask } : {}),
    ...(referenceUrls.length > 0 ||
    allReferenceVideoUrls.length > 0 ||
    frameTaskInputs.length > 0 ||
    audioUrls.length > 0
      ? {
          inputs: {
            ...(referenceUrls.length > 0 ? { referenceImages: referenceUrls } : {}),
            ...(allReferenceVideoUrls.length > 0
              ? { referenceVideos: allReferenceVideoUrls }
              : {}),
            ...(frameTaskInputs.length > 0 ? { frameImages: frameTaskInputs } : {}),
            // `referenceAudios` (list) or `audio` (one URL), as the model's schema declares it.
            ...(audioTarget && audioUrls.length > 0 ? audioTaskInputs(audioTarget, audioUrls) : {}),
          },
        }
      : {}),
    ...(duration !== undefined ? { duration } : {}),
    // Frame inputs define the size: width/height are forbidden alongside them.
    ...(useFrames
      ? resolution
        ? { resolution }
        : {}
      : resolution && !useSize
        ? { resolution }
        : { width, height }),
    numberResults: 1,
    outputType: "URL",
    includeCost: true,
    deliveryMethod: "async",
  };

  const params = {
    ...(duration !== undefined ? { duration } : {}),
    ...(resolution ? { resolution } : {}),
    ...(!useFrames && width !== undefined ? { width, height } : {}),
    ...(referenceList.length > 0 ? { references: referenceList } : {}),
    // Video references are the user's own rows; the ids are enough to trace them back.
    ...(referenceVideos.length > 0
      ? { referenceVideoIds: referenceVideos.map((video) => video.id) }
      : {}),
  };

  // The row exists before the task is dispatched: a task that Runware accepted (and bills) is
  // never left without a taskUUID to poll, even if the acknowledgement times out.
  const { data: inserted, error: insertError } = await createAdminClient()
    .from("generations")
    .insert({
      user_id: userId,
      project_id: projectId,
      type: "video",
      prompt,
      negative_prompt: negativeForTask ?? null,
      model_key: modelId,
      air: model.air,
      aspect_ratio: aspectRatio,
      quality: resolution ?? null,
      params,
      status: "generating",
      task_uuid: taskUUID,
      dimensions: useFrames
        ? frameDimensions
        : width !== undefined
          ? `${width}x${height}`
          : null,
    })
    .select(COLUMNS)
    .single();

  if (insertError || !inserted) {
    log("runware video: persist failed", insertError ?? new Error("no row returned"));
    await removeReferenceObjects(uploadedObjects);
    return jsonError(t.registerVideoFailed, 500);
  }

  async function discardRow(): Promise<void> {
    const { error } = await createAdminClient()
      .from("generations")
      .delete()
      .eq("id", inserted!.id)
      .eq("user_id", userId)
      .eq("status", "generating");
    if (error) log("runware video: discard failed", error);
  }

  try {
    // With deliveryMethod "async" the first call only acknowledges the task.
    await runwareFetch(credential.key, [task], ACK_TIMEOUT_MS);
  } catch (error) {
    const ambiguous =
      error instanceof RunwareApiError &&
      (error.status === 504 || (error.status >= 500 && error.detail === undefined));
    if (ambiguous) {
      // Timeout or a bare 5xx/network failure: the task may have been accepted and billed, so
      // the row stays and the polling decides (it expires on its own if Runware never knew it).
      log("runware video: acknowledgement unresolved", error);
    } else {
      // Definitive refusal: nothing was dispatched, so the placeholder row and the uploads made for
      // it go away. The audio goes too, through the cleanup in createVideoGeneration.
      await discardRow();
      await removeReferenceObjects(uploadedObjects);
      if (error instanceof RunwareApiError) {
        if (error.status === 401) return jsonError(t.invalidKey, 422);
        log("runware video: dispatch failed", error);
        return jsonError(t.generationFailed, 502, error.detail);
      }
      log("runware video: dispatch failed", error);
      return jsonError(t.generationFailed, 502);
    }
  }
  // Accepted, or possibly accepted: Runware may still fetch the audio, so it must stay.
  grant.keep = true;

  const { error: touchError } = await createAdminClient()
    .from("projects")
    .update({ updated_at: new Date().toISOString() })
    .eq("id", projectId)
    .eq("owner_id", userId);
  if (touchError) log("runware video: project touch failed", touchError);

  const generation = toGenerationItem(inserted as GenerationSource, new Map<string, string>(), undefined, locale);
  // A generation paid for but not yet resolved must survive a page reload.
  return NextResponse.json({ generation }, { status: 202, headers: NO_STORE });
}
