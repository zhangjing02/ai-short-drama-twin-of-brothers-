import fs from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import { ProxyAgent, setGlobalDispatcher } from "undici";
import {
  MODELS,
  IMAGE_SIZES,
  IMAGE_ASPECT_RATIOS,
  VIDEO_RESOLUTIONS,
  VIDEO_ASPECT_RATIOS,
  MIN_VIDEO_SECONDS,
  MAX_VIDEO_SECONDS,
  MAX_TRANSITION_SECONDS,
  MAX_EXTEND_SECONDS,
  MAX_IMAGE_REFS,
  MAX_VIDEO_REFS,
} from "./config.js";

const TERMINAL_FAILED_STATUSES = new Set([
  "failed",
  "cancelled",
  "incomplete",
  "budget_exceeded",
]);

/**
 * Valid single-step upscale transitions supported by gemini-omni-1.2-flash.
 */
export const UPSCALE_TRANSITIONS = Object.freeze({
  "360p": ["720p", "1080p"],
  "720p": ["1080p", "4k"],
});

let configuredProxyUrl = "";

/**
 * Configure Node fetch global dispatcher to route through an HTTP(S) proxy when provided.
 */
export function configureProxy(proxyUrl) {
  if (!proxyUrl || proxyUrl === configuredProxyUrl) return false;
  if (!/^https?:\/\//i.test(proxyUrl)) {
    throw new Error(`Unsupported proxy URL "${proxyUrl}". Expected http:// or https://`);
  }
  setGlobalDispatcher(new ProxyAgent(proxyUrl));
  configuredProxyUrl = proxyUrl;
  return true;
}

export function createClient(apiKey, { proxyUrl = "", apiVersion = "v1beta" } = {}) {
  if (!apiKey) {
    throw new Error(
      "Missing GEMINI_API_KEY. Paste your Paid Tier key into .env or export GEMINI_API_KEY."
    );
  }
  if (proxyUrl) {
    configureProxy(proxyUrl);
  }
  return new GoogleGenAI({ apiKey, httpOptions: { apiVersion } });
}

export function validateImageOptions({ size = "2K", ratio = "16:9", refs = [] }) {
  if (!IMAGE_SIZES.includes(size)) {
    throw new Error(`Invalid image size "${size}". Allowed: ${IMAGE_SIZES.join(", ")}`);
  }
  if (!IMAGE_ASPECT_RATIOS.includes(ratio)) {
    throw new Error(
      `Invalid image aspect ratio "${ratio}". Allowed: ${IMAGE_ASPECT_RATIOS.join(", ")}`
    );
  }
  if (refs.length > MAX_IMAGE_REFS) {
    throw new Error(`Too many reference images (${refs.length}). Max allowed: ${MAX_IMAGE_REFS}`);
  }
  assertFilesExist(refs);
}

export function validateVideoOptions({
  resolution = "360p",
  duration = 5,
  ratio = "16:9",
  refs = [],
}) {
  if (!VIDEO_RESOLUTIONS.includes(resolution)) {
    throw new Error(
      `Invalid video resolution "${resolution}". Allowed: ${VIDEO_RESOLUTIONS.join(", ")}`
    );
  }
  if (!Number.isInteger(duration) || duration < MIN_VIDEO_SECONDS || duration > MAX_VIDEO_SECONDS) {
    throw new Error(
      `Invalid duration "${duration}". Must be an integer from ${MIN_VIDEO_SECONDS} to ${MAX_VIDEO_SECONDS} seconds.`
    );
  }
  if (!VIDEO_ASPECT_RATIOS.includes(ratio)) {
    throw new Error(
      `Invalid video aspect ratio "${ratio}". Allowed: ${VIDEO_ASPECT_RATIOS.join(", ")}`
    );
  }
  if (refs.length > MAX_VIDEO_REFS) {
    throw new Error(`Too many video reference images (${refs.length}). Max allowed: ${MAX_VIDEO_REFS}`);
  }
  assertFilesExist(refs);
}

export function validateUpscaleTransition(sourceResolution, targetResolution) {
  if (!VIDEO_RESOLUTIONS.includes(targetResolution)) {
    throw new Error(
      `Invalid target resolution "${targetResolution}". Allowed: ${VIDEO_RESOLUTIONS.join(", ")}`
    );
  }
  if (!sourceResolution) return;
  const allowedTargets = UPSCALE_TRANSITIONS[sourceResolution];
  if (!allowedTargets) {
    throw new Error(
      `Source resolution "${sourceResolution}" cannot be upscaled further in one step.`
    );
  }
  if (!allowedTargets.includes(targetResolution)) {
    throw new Error(
      `Unsupported upscale transition: ${sourceResolution} -> ${targetResolution}. Allowed from ${sourceResolution}: ${allowedTargets.join(", ")}.`
    );
  }
}

function assertFilesExist(filePaths) {
  for (const filePath of filePaths) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Reference file not found: ${filePath}`);
    }
  }
}

async function waitForFileActive(ai, uploadedFile, { intervalMs = 2000, timeoutMs = 120_000 } = {}) {
  if (!uploadedFile?.name || uploadedFile.state === "ACTIVE" || !uploadedFile.state) {
    return uploadedFile;
  }
  const deadline = Date.now() + timeoutMs;
  let current = uploadedFile;
  while (current.state === "PROCESSING") {
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for uploaded file ${current.name} to become ACTIVE.`);
    }
    await sleep(intervalMs);
    current = await ai.files.get({ name: current.name });
  }
  if (current.state === "FAILED") {
    throw new Error(`Uploaded file processing failed: ${current.name}`);
  }
  return current;
}

export async function uploadReferenceImages(ai, refPaths = []) {
  const imageParts = [];
  for (const filePath of refPaths) {
    const uploaded = await ai.files.upload({ file: filePath });
    const ready = await waitForFileActive(ai, uploaded);
    imageParts.push({
      type: "image",
      uri: ready.uri,
      ...(ready.mimeType ? { mime_type: ready.mimeType } : {}),
    });
  }
  return imageParts;
}

export function buildPromptInput(prompt, imageParts = []) {
  if (!imageParts.length) {
    return prompt || undefined;
  }
  const parts = [];
  if (prompt) {
    parts.push({ type: "text", text: prompt });
  }
  parts.push(...imageParts);
  return parts;
}

/**
 * Extract the primary image or video output block from an interaction response.
 * Falls back to scanning interaction.steps if SDK convenience fields are absent.
 */
export function extractMediaOutput(interaction, kind) {
  const directKey = kind === "image" ? "output_image" : "output_video";
  if (interaction?.[directKey]) {
    return interaction[directKey];
  }
  const steps = Array.isArray(interaction?.steps) ? interaction.steps : [];
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    const step = steps[i];
    if (step?.type === "user_input") break;
    if (step?.type === "model_output" && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === kind) return block;
      }
    }
  }
  return null;
}

export async function pollInteractionUntilDone(
  ai,
  initialInteraction,
  { intervalMs = 5000, timeoutMs = 600_000, onPoll } = {}
) {
  let current = initialInteraction;
  const deadline = Date.now() + timeoutMs;

  while (
    current?.status === "in_progress" ||
    current?.status === "queued" ||
    current?.status === "idle"
  ) {
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out waiting for interaction ${current.id} (last status: ${current.status}).`
      );
    }
    onPoll?.(current);
    await sleep(intervalMs);
    current = await ai.interactions.get(current.id);
  }

  if (TERMINAL_FAILED_STATUSES.has(current?.status)) {
    const detail = current?.errors?.length ? JSON.stringify(current.errors) : "no details";
    throw new Error(`Interaction ${current.id} ended with status "${current.status}": ${detail}`);
  }
  return current;
}

/**
 * Save a media output block (inline base64 or remote Files API URI) to disk.
 */
export async function saveMediaOutput(ai, mediaOutput, outputPath) {
  if (!mediaOutput) {
    throw new Error("Interaction completed without a media output block.");
  }
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  if (mediaOutput.data) {
    fs.writeFileSync(outputPath, Buffer.from(mediaOutput.data, "base64"));
    return outputPath;
  }
  if (mediaOutput.uri) {
    await ai.files.download({
      file: mediaOutput.uri,
      downloadPath: outputPath,
    });
    return outputPath;
  }
  throw new Error("Media output block contains neither inline base64 data nor a file URI.");
}

const IMAGE_MIME_TO_EXT = Object.freeze({
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
});

function resolveImageOutputPath(outputPath, mimeType, preserveExplicitPath) {
  if (preserveExplicitPath || !mimeType) return outputPath;
  const targetExt = IMAGE_MIME_TO_EXT[mimeType.toLowerCase()];
  if (!targetExt) return outputPath;
  const parsed = path.parse(outputPath);
  return parsed.ext.toLowerCase() === targetExt
    ? outputPath
    : path.join(parsed.dir, `${parsed.name}${targetExt}`);
}

export async function generateImage(
  ai,
  { prompt, refs = [], size = "2K", ratio = "16:9", thinkingLevel, outputPath, preserveExplicitPath = false }
) {
  validateImageOptions({ size, ratio, refs });
  const imageParts = await uploadReferenceImages(ai, refs);
  const request = {
    model: MODELS.image,
    input: buildPromptInput(prompt, imageParts),
    response_format: {
      type: "image",
      aspect_ratio: ratio,
      image_size: size,
    },
    ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
  };

  const interaction = await ai.interactions.create(request);
  const media = extractMediaOutput(interaction, "image");
  const finalOutputPath = resolveImageOutputPath(outputPath, media?.mime_type, preserveExplicitPath);
  await saveMediaOutput(ai, media, finalOutputPath);
  return { interaction, outputPath: finalOutputPath, request };
}

async function executeVideoInteraction(ai, request, outputPath, pollOptions) {
  const initial = await ai.interactions.create(request);
  const completed = await pollInteractionUntilDone(ai, initial, pollOptions);
  const media = extractMediaOutput(completed, "video");
  await saveMediaOutput(ai, media, outputPath);
  return { interaction: completed, outputPath, request };
}

export async function generateVideoDraft(
  ai,
  {
    prompt,
    refs = [],
    resolution = "360p",
    duration = 5,
    ratio = "16:9",
    outputPath,
    pollOptions,
  }
) {
  validateVideoOptions({ resolution, duration, ratio, refs });
  const imageParts = await uploadReferenceImages(ai, refs);
  const request = {
    model: MODELS.video,
    input: buildPromptInput(prompt, imageParts),
    background: true,
    response_modalities: ["video"],
    response_format: {
      type: "video",
      resolution,
      duration: `${duration}s`,
      aspect_ratio: ratio,
      delivery: "uri",
    },
  };
  return executeVideoInteraction(ai, request, outputPath, pollOptions);
}

export async function editVideo(
  ai,
  {
    previousInteractionId,
    prompt,
    refs = [],
    resolution = "360p",
    duration = 5,
    ratio = "16:9",
    outputPath,
    pollOptions,
  }
) {
  if (!previousInteractionId) {
    throw new Error("previousInteractionId is required for editing.");
  }
  validateVideoOptions({ resolution, duration, ratio, refs });
  const imageParts = await uploadReferenceImages(ai, refs);
  const request = {
    model: MODELS.video,
    previous_interaction_id: previousInteractionId,
    input: buildPromptInput(prompt, imageParts),
    background: true,
    response_modalities: ["video"],
    response_format: {
      type: "video",
      resolution,
      duration: `${duration}s`,
      aspect_ratio: ratio,
      delivery: "uri",
    },
  };
  return executeVideoInteraction(ai, request, outputPath, pollOptions);
}

export async function upscaleVideo(
  ai,
  {
    previousInteractionId,
    sourceResolution,
    targetResolution = "1080p",
    outputPath,
    pollOptions,
  }
) {
  if (!previousInteractionId) {
    throw new Error("previousInteractionId is required for upscaling.");
  }
  validateUpscaleTransition(sourceResolution, targetResolution);
  const request = {
    model: MODELS.video,
    previous_interaction_id: previousInteractionId,
    input: `Upscale and re-render this exact video at ${targetResolution}, preserving the exact motion, framing, subject details, lighting, and audio.`,
    background: true,
    response_modalities: ["video"],
    response_format: {
      type: "video",
      resolution: targetResolution,
      delivery: "uri",
    },
  };
  return executeVideoInteraction(ai, request, outputPath, pollOptions);
}

/**
 * Generate a 3-10s smooth transition video bridging start and end keyframes.
 */
export async function generateTransition(
  ai,
  {
    startImagePath,
    endImagePath,
    prompt,
    resolution = "360p",
    duration = 4,
    ratio = "16:9",
    outputPath,
    pollOptions,
  }
) {
  if (!startImagePath || !endImagePath) {
    throw new Error("Both startImagePath and endImagePath are required for transition.");
  }
  if (!Number.isInteger(duration) || duration < MIN_VIDEO_SECONDS || duration > MAX_TRANSITION_SECONDS) {
    throw new Error(
      `Invalid transition duration "${duration}". Must be an integer from ${MIN_VIDEO_SECONDS} to ${MAX_TRANSITION_SECONDS} seconds.`
    );
  }
  validateVideoOptions({ resolution, duration, ratio, refs: [startImagePath, endImagePath] });
  const frameParts = await uploadReferenceImages(ai, [startImagePath, endImagePath]);
  const request = {
    model: MODELS.video,
    input: buildPromptInput(prompt, frameParts),
    background: true,
    response_modalities: ["video"],
    response_format: {
      type: "video",
      resolution,
      duration: `${duration}s`,
      aspect_ratio: ratio,
      delivery: "uri",
    },
  };
  return executeVideoInteraction(ai, request, outputPath, pollOptions);
}

/**
 * Extend a previously generated video interaction by 3-10 seconds.
 */
export async function extendVideo(
  ai,
  {
    previousInteractionId,
    prompt,
    resolution = "360p",
    duration = 5,
    ratio = "16:9",
    outputPath,
    pollOptions,
  }
) {
  if (!previousInteractionId) {
    throw new Error("previousInteractionId is required for extending.");
  }
  if (!Number.isInteger(duration) || duration < MIN_VIDEO_SECONDS || duration > MAX_EXTEND_SECONDS) {
    throw new Error(
      `Invalid extend duration "${duration}". Must be an integer from ${MIN_VIDEO_SECONDS} to ${MAX_EXTEND_SECONDS} seconds.`
    );
  }
  validateVideoOptions({ resolution, duration, ratio, refs: [] });
  const request = {
    model: MODELS.video,
    previous_interaction_id: previousInteractionId,
    input: prompt,
    background: true,
    response_modalities: ["video"],
    response_format: {
      type: "video",
      resolution,
      duration: `${duration}s`,
      aspect_ratio: ratio,
      delivery: "uri",
    },
  };
  return executeVideoInteraction(ai, request, outputPath, pollOptions);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
