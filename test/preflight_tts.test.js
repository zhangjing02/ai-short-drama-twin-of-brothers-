import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  PROMPT_TEMPLATES,
  runPreflightChecks,
  formatTemplateGuide,
  formatPreflightReport,
} from "../src/preflight.js";
import { runCli } from "../src/cli.js";
import { upsertBibleAsset, initFilmProject } from "../src/bible.js";
import { buildInteractionsTtsInput, extractAudioOutput } from "../scripts/tts-audition.mjs";
import { loadFreeApiKey, loadPreferredFreeApiKey, MODELS } from "../src/config.js";
import {
  createPromptedVoice,
  saveVoiceAlias,
  resolveVoiceSpec,
} from "../src/voices.js";
import { generateStoryboard } from "../src/storyboard.js";

test("preflight detects drawn-weapon mismatch, lighting conflict, walk stagnation, and audio ambiguity", () => {
  const res = runPreflightChecks({
    command: "draft",
    rawPrompt: "Two heroes walking slowly down the market street at midnight",
    prompt:
      "Character (Kou Zhong): holding his drawn curved broadsword slanted across his body, overcast daylight.\n\nShot Action: Two heroes walking slowly down the market street at midnight",
    refs: ["/tmp/kou_zhong-2d-2026-11-19T14-34-35.jpg"],
    resolution: "1080p",
    project: "datang-shuanglong",
  });

  const codes = new Set(res.warnings.map((w) => w.code));
  assert.equal(res.hasHighRisk, true);
  assert.ok(codes.has("weapon-pose-mismatch"));
  assert.ok(codes.has("daylight-night-conflict"));
  assert.ok(codes.has("walk-background-stagnation"));
  assert.ok(codes.has("lipsync-audio-ambiguity"));
  assert.ok(codes.has("high-res-draft-cost"));
  assert.match(formatPreflightReport(res), /高危冲突/);
});

test("preflight passes cleanly when staging, lighting lock, and audio policy match template", () => {
  const res = runPreflightChecks({
    command: "draft",
    rawPrompt:
      'Smooth backward-tracking walking shot down the street as stalls recede behind them. Weapons sheathed at hip; Kou Zhong speaks saying: "Test line" while walking in overcast daylight.',
    prompt:
      'Overcast daylight. Shot Action: Smooth backward-tracking walking shot down the street as stalls recede behind them. Weapons sheathed; Kou Zhong speaks saying: "Test line".',
    refs: ["/tmp/walk-v2-keyframe.jpg", "/tmp/ref-face-kou.jpg"],
    resolution: "360p",
    project: "",
  });

  assert.equal(res.hasHighRisk, false);
  assert.equal(res.warnings.length, 0);
  assert.match(formatPreflightReport(res), /通过/);
});

test("CLI templates and preflight --strict guard protect against wasted video runs", async () => {
  assert.equal(Object.keys(PROMPT_TEMPLATES).length, 4);
  assert.match(formatTemplateGuide("walk"), /Walk & Talk/);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-preflight-"));
  try {
    const dirs = initFilmProject(tmpDir, "demo");
    const weaponImg = path.join(dirs.charactersDir, "kou_zhong-2d-2026-11-19T14-34-35.jpg");
    fs.writeFileSync(weaponImg, "IMG");
    upsertBibleAsset(dirs.bibleFile, "character", "kou_zhong", {
      name: "寇仲",
      promptAnchor: "holding his drawn curved saber",
      referenceImages2d: ["characters/kou_zhong-2d-2026-11-19T14-34-35.jpg"],
    });

    assert.equal(await runCli(["templates", "keyframe"], { baseDir: tmpDir }), 0);

    await assert.rejects(
      () =>
        runCli(
          [
            "draft",
            "Kou Zhong walking in market street calmly with arms folded",
            "--project",
            "demo",
            "--char",
            "kou_zhong",
            "--strict",
            "--yes",
          ],
          { baseDir: tmpDir }
        ),
      /高危防呆拦截/
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("tts-audition helpers build speech_metadata byte offsets and extract steps-based WAV output", () => {
  const turns = buildInteractionsTtsInput([
    { speaker: "KouZhong", style: "calm", text: "世家拿百姓的骨头熬汤" },
  ]);
  assert.equal(turns[0].type, "text");
  assert.equal(turns[0].annotations[0].type, "speech_metadata");
  assert.equal(turns[0].annotations[0].speaker, "KouZhong");
  assert.equal(turns[0].annotations[0].end_index, Buffer.byteLength("世家拿百姓的骨头熬汤", "utf8"));

  const audio = extractAudioOutput({
    steps: [
      { type: "user_input", content: [{ type: "text", text: "hi" }] },
      { type: "model_output", content: [{ type: "audio", mime_type: "audio/wav", data: "QUJD" }] },
    ],
  });
  assert.equal(audio.type, "audio");
  assert.equal(audio.mime_type, "audio/wav");
  assert.equal(audio.data, "QUJD");
});

test("loadPreferredFreeApiKey prefers GEMINI_FREE_API_KEY and falls back to GEMINI_API_KEY", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-keys-"));
  const prevPaid = process.env.GEMINI_API_KEY;
  const prevFree = process.env.GEMINI_FREE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_FREE_API_KEY;
  try {
    const envBoth = path.join(tmpDir, ".env.both");
    fs.writeFileSync(envBoth, "GEMINI_API_KEY=paid_1234\nGEMINI_FREE_API_KEY=free_5678\n");
    assert.equal(loadFreeApiKey(envBoth), "free_5678");
    assert.deepEqual(loadPreferredFreeApiKey(envBoth), {
      apiKey: "free_5678",
      source: "GEMINI_FREE_API_KEY",
    });

    const envPaidOnly = path.join(tmpDir, ".env.paid");
    fs.writeFileSync(envPaidOnly, "GEMINI_API_KEY=paid_1234\n");
    assert.deepEqual(loadPreferredFreeApiKey(envPaidOnly), {
      apiKey: "paid_1234",
      source: "GEMINI_API_KEY",
    });
  } finally {
    if (prevPaid !== undefined) process.env.GEMINI_API_KEY = prevPaid;
    if (prevFree !== undefined) process.env.GEMINI_FREE_API_KEY = prevFree;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("createPromptedVoice handles base_voice case retry and local voice alias resolution", async () => {
  const calls = [];
  const mockAi = {
    voices: {
      create: async (body) => {
        calls.push(body);
        if (body.voice.prompted.base_voice === "enceladus") {
          const err = new Error("INVALID_ARGUMENT: unknown base_voice");
          err.status = 400;
          throw err;
        }
        return {
          id: "voice_xu_custom_01",
          display_name: body.voice.display_name,
          type: "prompted",
          model: "gemini-3.8-voice-design",
          expire_time: "2027-11-25T00:00:00Z",
          sample_audio: { data: "UklGRg==", mime_type: "audio/wav" },
        };
      },
    },
  };

  const created = await createPromptedVoice(mockAi, {
    displayName: "Xu Ziling",
    baseVoice: "enceladus",
    prompt: "calm clear voice",
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].store, true);
  assert.equal(calls[0].voice.type, "prompted");
  assert.equal(calls[1].voice.prompted.base_voice, "Enceladus");
  assert.equal(created.id, "voice_xu_custom_01");
  assert.equal(created.sampleAudio.mime_type, "audio/wav");

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-voices-"));
  try {
    const regPath = path.join(tmpDir, "voices.json");
    saveVoiceAlias(regPath, "xu_ziling", { id: created.id, baseVoice: created.baseVoice });
    assert.equal(resolveVoiceSpec("xu_ziling", regPath, "Achird"), "voice_xu_custom_01");
    assert.equal(resolveVoiceSpec("Fenrir", regPath, "Achird"), "Fenrir");
    assert.equal(resolveVoiceSpec("", regPath, "Achird"), "Achird");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("generateStoryboard falls back to MODELS.text on 503/429 transient errors", async () => {
  const attempted = [];
  const fakePayload = {
    title: "Test",
    era: "Sui",
    visualStyle: "Cinematic",
    characters: [],
    scenes: [],
    shots: [],
  };
  const mockAi = {
    models: {
      generateContent: async ({ model }) => {
        attempted.push(model);
        if (model === "gemini-3.8-flash") {
          const err = new Error("This model is currently experiencing high demand");
          err.status = 503;
          throw err;
        }
        return { text: JSON.stringify(fakePayload), usageMetadata: { totalTokenCount: 120 } };
      },
    },
  };

  const res = await generateStoryboard(mockAi, {
    storyText: "寇仲与徐子陵走在扬州长街上。",
    model: "gemini-3.8-flash",
  });
  assert.deepEqual(attempted, ["gemini-3.8-flash", MODELS.text]);
  assert.equal(res.usedModel, MODELS.text);
  assert.equal(res.storyboard.title, "Test");
});
