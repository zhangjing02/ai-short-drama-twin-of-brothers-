import fs from "node:fs";
import path from "node:path";

/**
 * Official per-image standard API pricing (USD) for gemini-nano-banana-2.1.
 */
export const IMAGE_PRICING_USD = Object.freeze({
  "1K": 0.0336,
  "2K": 0.0504,
  "4K": 0.113,
});

/**
 * Official output token burn rates per second for gemini-omni-1.2-flash
 * at $12.00 per 1M output tokens (including synchronized native audio).
 */
export const VIDEO_TOKENS_PER_SEC = Object.freeze({
  "360p": 1931,
  "720p": 5792,
  "1080p": 8688,
  "4k": 17376,
});

export const VIDEO_USD_PER_1M_TOKENS = 12.0;

/**
 * Estimate text storyboard breakdown cost (conservative flash-tier estimate).
 */
export function estimateStoryboardCost(charCount = 1000) {
  const approxInputTokens = Math.max(500, Math.ceil(charCount / 2) + 600);
  const approxOutputTokens = 2500;
  // Flash-tier text calls are fractions of a cent per storyboard run
  const usd = (approxInputTokens / 1_000_000) * 0.5 + (approxOutputTokens / 1_000_000) * 3.0;
  return {
    model: "gemini-3.6-flash",
    estimatedUsd: Number(usd.toFixed(4)),
    estimatedOutputTokens: approxOutputTokens,
    summary: `Storyboard breakdown (~${approxInputTokens} in / ~${approxOutputTokens} out tokens) ≈ $${usd.toFixed(4)}`,
  };
}

/**
 * Estimate image generation cost in USD.
 */
export function estimateImageCost(size = "1K") {
  const unitPrice = IMAGE_PRICING_USD[size];
  if (unitPrice === undefined) {
    throw new Error(`Unsupported image size: ${size}`);
  }
  return {
    model: "gemini-nano-banana-2.1",
    estimatedUsd: Number(unitPrice.toFixed(4)),
    estimatedOutputTokens: null,
    summary: `1 image @ ${size} ≈ $${unitPrice.toFixed(4)}`,
  };
}

/**
 * Estimate video generation / edit / upscale cost in USD and output tokens.
 */
export function estimateVideoCost(resolution = "360p", durationSec = 5) {
  const tokensPerSec = VIDEO_TOKENS_PER_SEC[resolution];
  if (tokensPerSec === undefined) {
    throw new Error(`Unsupported video resolution: ${resolution}`);
  }
  const tokens = tokensPerSec * durationSec;
  const usd = (tokens / 1_000_000) * VIDEO_USD_PER_1M_TOKENS;
  return {
    model: "gemini-omni-1.2-flash",
    estimatedUsd: Number(usd.toFixed(4)),
    estimatedOutputTokens: tokens,
    summary: `${durationSec}s @ ${resolution} (${tokens.toLocaleString()} output tokens) ≈ $${usd.toFixed(4)}`,
  };
}

/**
 * Read local cost ledger; returns empty state if missing.
 */
export function readLedger(ledgerPath) {
  if (!fs.existsSync(ledgerPath)) {
    return { version: 1, totalEstimatedUsd: 0, entries: [] };
  }
  const raw = JSON.parse(fs.readFileSync(ledgerPath, "utf8"));
  const entries = Array.isArray(raw.entries) ? raw.entries : [];
  const totalEstimatedUsd = Number(
    entries.reduce((sum, item) => sum + (Number(item.estimatedUsd) || 0), 0).toFixed(4)
  );
  return { version: 1, totalEstimatedUsd, entries };
}

/**
 * Append a completed call record to the local ledger.
 */
export function appendLedgerEntry(ledgerPath, entry) {
  fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  const ledger = readLedger(ledgerPath);
  const nextEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  ledger.entries.push(nextEntry);
  ledger.totalEstimatedUsd = Number(
    ledger.entries.reduce((sum, item) => sum + (Number(item.estimatedUsd) || 0), 0).toFixed(4)
  );
  fs.writeFileSync(ledgerPath, JSON.stringify(ledger, null, 2) + "\n", "utf8");
  return ledger;
}
