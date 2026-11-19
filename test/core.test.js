import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  parseEnvContent,
  loadApiKey,
  resolveProjectPaths,
  parseScutilProxyOutput,
  resolveProxyUrl,
} from "../src/config.js";
import { estimateImageCost, estimateVideoCost, readLedger, appendLedgerEntry } from "../src/cost.js";
import { appendSessionItem, findSessionById, getSessionLineage } from "../src/store.js";

test("parseEnvContent parses quoted values and skips comments", () => {
  const parsed = parseEnvContent(`
# comment
GEMINI_API_KEY="abc-123"
OTHER='xyz'
EMPTY=
  `);
  assert.equal(parsed.GEMINI_API_KEY, "abc-123");
  assert.equal(parsed.OTHER, "xyz");
  assert.equal(parsed.EMPTY, "");
});

test("loadApiKey falls back to .env when process.env.GEMINI_API_KEY is unset", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-env-"));
  const envPath = path.join(tmpDir, ".env");
  fs.writeFileSync(envPath, "GEMINI_API_KEY=test-key-from-file\n", "utf8");

  const prev = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    assert.equal(loadApiKey(envPath), "test-key-from-file");
  } finally {
    if (prev !== undefined) process.env.GEMINI_API_KEY = prev;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("resolveProjectPaths builds expected workspace subdirectories", () => {
  const paths = resolveProjectPaths("/tmp/demo");
  assert.equal(paths.outputs.images, path.join("/tmp/demo", "outputs", "images"));
  assert.equal(paths.workspace.sessions, path.join("/tmp/demo", "workspace", "sessions.json"));
});

test("cost estimators calculate image and video estimates accurately", () => {
  const img2k = estimateImageCost("2K");
  assert.equal(img2k.estimatedUsd, 0.0504);

  const vid360 = estimateVideoCost("360p", 5);
  assert.equal(vid360.estimatedOutputTokens, 9655);
  assert.equal(vid360.estimatedUsd, 0.1159);

  const vid1080 = estimateVideoCost("1080p", 5);
  assert.equal(vid1080.estimatedOutputTokens, 43440);
  assert.equal(vid1080.estimatedUsd, 0.5213);
});

test("ledger appends and sums estimated USD totals", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-ledger-"));
  const ledgerPath = path.join(tmpDir, "workspace", "ledger.json");

  try {
    assert.equal(readLedger(ledgerPath).totalEstimatedUsd, 0);
    appendLedgerEntry(ledgerPath, { step: "image", estimatedUsd: 0.0504 });
    const updated = appendLedgerEntry(ledgerPath, { step: "draft", estimatedUsd: 0.1159 });
    assert.equal(updated.entries.length, 2);
    assert.equal(updated.totalEstimatedUsd, 0.1663);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("session store supports prefix lookup and traces lineage", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-store-"));
  const sessionsPath = path.join(tmpDir, "workspace", "sessions.json");

  try {
    appendSessionItem(sessionsPath, {
      step: "draft",
      interactionId: "int_abc11111",
      previousInteractionId: null,
      resolution: "360p",
    });
    appendSessionItem(sessionsPath, {
      step: "edit",
      interactionId: "int_abc22222",
      previousInteractionId: "int_abc11111",
      resolution: "360p",
    });
    appendSessionItem(sessionsPath, {
      step: "upscale",
      interactionId: "int_def33333",
      previousInteractionId: "int_abc22222",
      resolution: "1080p",
    });

    assert.equal(findSessionById(sessionsPath, "int_def")?.interactionId, "int_def33333");
    assert.throws(() => findSessionById(sessionsPath, "int_abc"), /Ambiguous/);

    const chain = getSessionLineage(sessionsPath, "int_def33333");
    assert.deepEqual(
      chain.map((item) => item.step),
      ["draft", "edit", "upscale"]
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("parseScutilProxyOutput and resolveProxyUrl detect macOS proxy and honor overrides", () => {
  const sample = `
<dictionary> {
  HTTPEnable : 1
  HTTPPort : 7897
  HTTPProxy : 127.0.0.1
  HTTPSEnable : 1
  HTTPSPort : 7897
  HTTPSProxy : 127.0.0.1
}
`;
  assert.equal(parseScutilProxyOutput(sample), "http://127.0.0.1:7897");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-proxy-"));
  const envPath = path.join(tmpDir, ".env");
  try {
    fs.writeFileSync(envPath, "HTTPS_PROXY=http://127.0.0.1:8888\n", "utf8");
    assert.equal(
      resolveProxyUrl(envPath, { platform: "darwin", readSystemProxy: () => sample }),
      "http://127.0.0.1:8888"
    );

    fs.writeFileSync(envPath, "HTTPS_PROXY=none\n", "utf8");
    assert.equal(
      resolveProxyUrl(envPath, { platform: "darwin", readSystemProxy: () => sample }),
      ""
    );

    fs.unlinkSync(envPath);
    assert.equal(
      resolveProxyUrl(envPath, { platform: "darwin", readSystemProxy: () => sample }),
      "http://127.0.0.1:7897"
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
