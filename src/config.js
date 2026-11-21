import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const MODELS = Object.freeze({
  image: "gemini-nano-banana-2.1",
  video: "gemini-omni-1.2-flash",
  text: "gemini-3.6-flash",
});

export const IMAGE_SIZES = Object.freeze(["1K", "2K", "4K"]);
export const IMAGE_ASPECT_RATIOS = Object.freeze([
  "1:1",
  "3:2",
  "2:3",
  "4:3",
  "3:4",
  "16:9",
  "9:16",
  "21:9",
  "9:21",
  "1:4",
  "4:1",
  "1:8",
  "8:1",
]);

export const VIDEO_RESOLUTIONS = Object.freeze(["360p", "720p", "1080p", "4k"]);
export const VIDEO_ASPECT_RATIOS = Object.freeze(["16:9", "9:16"]);
export const MIN_VIDEO_SECONDS = 3;
export const MAX_VIDEO_SECONDS = 15;
export const MAX_TRANSITION_SECONDS = 10;
export const MAX_EXTEND_SECONDS = 10;
export const MAX_IMAGE_REFS = 14;
export const MAX_VIDEO_REFS = 6;

/**
 * Resolve project paths relative to a base working directory.
 * Keeping baseDir injectable enables isolated unit testing.
 */
export function resolveProjectPaths(baseDir = process.cwd()) {
  return {
    root: baseDir,
    envFile: path.join(baseDir, ".env"),
    outputs: {
      images: path.join(baseDir, "outputs", "images"),
      drafts: path.join(baseDir, "outputs", "drafts"),
      edits: path.join(baseDir, "outputs", "edits"),
      finals: path.join(baseDir, "outputs", "finals"),
    },
    workspace: {
      dir: path.join(baseDir, "workspace"),
      sessions: path.join(baseDir, "workspace", "sessions.json"),
      ledger: path.join(baseDir, "workspace", "ledger.json"),
    },
  };
}

/**
 * Parse a simple .env file into key-value pairs without mutating unrelated keys.
 */
export function parseEnvContent(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

function loadEnvVar(envFilePath, keyName) {
  if (process.env[keyName]?.trim()) {
    return process.env[keyName].trim();
  }
  if (envFilePath && fs.existsSync(envFilePath)) {
    const parsed = parseEnvContent(fs.readFileSync(envFilePath, "utf8"));
    if (parsed[keyName]?.trim()) {
      return parsed[keyName].trim();
    }
  }
  return "";
}

/**
 * Load GEMINI_API_KEY from process.env first, falling back to local .env.
 */
export function loadApiKey(envFilePath) {
  return loadEnvVar(envFilePath, "GEMINI_API_KEY");
}

/**
 * Load GEMINI_FREE_API_KEY (unbilled AI Studio Free Tier key) if configured.
 */
export function loadFreeApiKey(envFilePath) {
  return loadEnvVar(envFilePath, "GEMINI_FREE_API_KEY");
}

/**
 * Prefer GEMINI_FREE_API_KEY for lightweight text/TTS tasks, falling back to GEMINI_API_KEY.
 */
export function loadPreferredFreeApiKey(envFilePath) {
  const freeKey = loadFreeApiKey(envFilePath);
  if (freeKey) {
    return { apiKey: freeKey, source: "GEMINI_FREE_API_KEY" };
  }
  const paidKey = loadApiKey(envFilePath);
  return { apiKey: paidKey, source: paidKey ? "GEMINI_API_KEY" : "" };
}

/**
 * Parse macOS `scutil --proxy` output and return an HTTP/HTTPS proxy URL if enabled.
 */
export function parseScutilProxyOutput(output) {
  if (!output) return "";
  const readVal = (key) => {
    const match = output.match(new RegExp(`^\\s*${key}\\s*:\\s*(.+)$`, "m"));
    return match ? match[1].trim() : "";
  };

  if (readVal("HTTPSEnable") === "1" && readVal("HTTPSProxy") && readVal("HTTPSPort")) {
    return `http://${readVal("HTTPSProxy")}:${readVal("HTTPSPort")}`;
  }
  if (readVal("HTTPEnable") === "1" && readVal("HTTPProxy") && readVal("HTTPPort")) {
    return `http://${readVal("HTTPProxy")}:${readVal("HTTPPort")}`;
  }
  return "";
}

/**
 * Resolve outbound HTTP(S) proxy URL from process.env, .env, or macOS system proxy.
 * Setting HTTPS_PROXY=none explicitly disables automatic system proxy detection.
 */
export function resolveProxyUrl(envFilePath, { platform = process.platform, readSystemProxy } = {}) {
  const fromEnv =
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    "";
  if (fromEnv.trim()) {
    return fromEnv.trim().toLowerCase() === "none" ? "" : fromEnv.trim();
  }

  if (envFilePath && fs.existsSync(envFilePath)) {
    const parsed = parseEnvContent(fs.readFileSync(envFilePath, "utf8"));
    const fromFile = parsed.HTTPS_PROXY || parsed.HTTP_PROXY || "";
    if (fromFile.trim()) {
      return fromFile.trim().toLowerCase() === "none" ? "" : fromFile.trim();
    }
  }

  if (platform === "darwin") {
    try {
      const output = readSystemProxy
        ? readSystemProxy()
        : execFileSync("scutil", ["--proxy"], { encoding: "utf8", timeout: 1500 });
      return parseScutilProxyOutput(output);
    } catch {
      return "";
    }
  }
  return "";
}
