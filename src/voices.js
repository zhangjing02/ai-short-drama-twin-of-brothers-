import fs from "node:fs";
import path from "node:path";

/**
 * List available voices (custom stored voices first, then prebuilt catalog voices).
 */
export async function listVoices(ai, { customOnly = false, pageSize = 50 } = {}) {
  const res = await ai.voices.list({ page_size: pageSize });
  const voices = Array.isArray(res?.voices) ? res.voices : [];
  if (customOnly) {
    return voices.filter((v) => v?.type && v.type !== "prebuilt");
  }
  return voices;
}

function buildBaseVoiceCandidates(baseVoice) {
  const clean = String(baseVoice || "").trim();
  if (!clean) return [""];
  const capitalized = clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  const lowered = clean.toLowerCase();
  return [...new Set([clean, capitalized, lowered])];
}

/**
 * Create and persist a custom prompted/remixed voice on Google's voice service.
 * Automatically retries case variants if prebuilt base_voice rejects due to casing.
 */
export async function createPromptedVoice(
  ai,
  {
    displayName,
    prompt,
    baseVoice = "",
    languageCode = "zh-CN",
    gender = "male",
    context = "Conversational",
    description = "",
  }
) {
  if (!prompt || !String(prompt).trim()) {
    throw new Error("createPromptedVoice requires a non-empty prompt");
  }
  const candidates = buildBaseVoiceCandidates(baseVoice);
  let lastErr = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidateBase = candidates[i];
    const body = {
      store: true,
      voice: {
        type: "prompted",
        display_name: displayName || "Custom Voice",
        language_code: languageCode,
        gender,
        context,
        ...(description ? { description } : {}),
        prompted: {
          ...(candidateBase ? { base_voice: candidateBase } : {}),
          input: String(prompt).trim(),
        },
      },
    };
    try {
      const out = await ai.voices.create(body);
      return {
        id: out?.id || "",
        displayName: out?.display_name || displayName || "",
        type: out?.type || "prompted",
        model: out?.model || "",
        expireTime: out?.expire_time || "",
        sampleAudio: out?.sample_audio || null,
        baseVoice: candidateBase,
      };
    } catch (err) {
      lastErr = err;
      const isBadArg =
        err?.status === 400 ||
        err?.statusCode === 400 ||
        /INVALID_ARGUMENT|base_voice/i.test(String(err?.message || ""));
      if (!isBadArg || i === candidates.length - 1) {
        throw err;
      }
    }
  }
  throw lastErr;
}

/**
 * Read local custom voice alias registry; returns empty structure if missing.
 */
export function readVoiceRegistry(registryPath) {
  if (!registryPath || !fs.existsSync(registryPath)) {
    return { version: 1, voices: {} };
  }
  const raw = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  return {
    version: raw?.version || 1,
    voices: raw?.voices && typeof raw.voices === "object" ? raw.voices : {},
  };
}

/**
 * Save or update a character voice alias record in the local registry.
 */
export function saveVoiceAlias(registryPath, alias, record) {
  if (!alias || !String(alias).trim()) {
    throw new Error("saveVoiceAlias requires a non-empty alias");
  }
  const registry = readVoiceRegistry(registryPath);
  registry.voices[alias] = {
    ...record,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(registryPath), { recursive: true });
  fs.writeFileSync(registryPath, JSON.stringify(registry, null, 2) + "\n", "utf8");
  return registry;
}

/**
 * Resolve a speaker voice spec: if it matches an alias in the registry, return its cloud voice ID;
 * otherwise return the literal voice name/ID or fallbackVoice.
 */
export function resolveVoiceSpec(spec, registryPath, fallbackVoice = "") {
  const clean = String(spec || "").trim();
  if (!clean) return fallbackVoice;
  const registry = readVoiceRegistry(registryPath);
  const entry = registry.voices[clean];
  if (entry?.id) {
    return entry.id;
  }
  return clean;
}
