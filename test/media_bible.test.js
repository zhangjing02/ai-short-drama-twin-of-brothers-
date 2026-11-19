import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  initFilmProject,
  upsertBibleAsset,
  buildContinuityContext,
  readBible,
} from "../src/bible.js";
import {
  generateStoryboard,
  estimateStoryboardBudget,
  mergeStoryboardIntoBible,
} from "../src/storyboard.js";
import { generateTransition, extendVideo } from "../src/client.js";
import { probeVideo, extractFrame, stitchVideos } from "../src/media.js";
import { runCli } from "../src/cli.js";

test("bible project init, asset upsert, and continuity context work end-to-end", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-bible-"));
  try {
    const dirs = initFilmProject(tmpDir, "datang-demo", {
      title: "大唐双龙传",
      era: "Late Sui Dynasty (617 AD)",
      visualStyle: "Realistic 3D wuxia cinematic CGI, volumetric lighting",
      colorPalette: "Warm bronze, dusty ochre, indigo night",
    });
    const fakeCharImg = path.join(dirs.charactersDir, "kou_zhong.jpg");
    fs.writeFileSync(fakeCharImg, "MOCK_CHAR");

    upsertBibleAsset(dirs.bibleFile, "character", "kou_zhong", {
      name: "寇仲",
      promptAnchor: "20-year-old agile youth with sharp brows, dark tied hair, bronze-trimmed tunic",
      referenceImages: ["characters/kou_zhong.jpg"],
    });

    const ctx = buildContinuityContext(tmpDir, "datang-demo", {
      characterIds: ["kou_zhong"],
    });
    assert.match(ctx.anchorText, /Late Sui Dynasty/);
    assert.match(ctx.anchorText, /寇仲/);
    assert.deepEqual(ctx.refPaths, [fakeCharImg]);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("storyboard generates structured breakdown, estimates budget, and merges into bible", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-sb-"));
  try {
    const dirs = initFilmProject(tmpDir, "test-story");
    const mockAi = {
      models: {
        async generateContent(req) {
          assert.equal(req.config.responseMimeType, "application/json");
          return {
            text: JSON.stringify({
              title: "扬州初遇",
              era: "617 AD Sui Dynasty",
              visualStyle: "3D realistic wuxia cinema",
              colorPalette: "Rainy slate blue and lantern amber",
              maps: [
                {
                  id: "yangzhou_map",
                  name: "扬州城图",
                  description: "Grand Canal port layout",
                  promptAnchor: "Historical Chinese scroll map of Yangzhou Grand Canal",
                },
              ],
              characters: [
                {
                  id: "kou_zhong",
                  name: "寇仲",
                  role: "Protagonist",
                  promptAnchor: "Young street-smart hero in worn hemp tunic",
                  turnaroundPrompt: "3D character turnaround sheet of young Chinese swordsman",
                },
              ],
              scenes: [
                {
                  id: "yangzhou_dock",
                  name: "扬州码头",
                  location: "Grand Canal",
                  layoutNotes: "Wooden piers and moored grain barges",
                  promptAnchor: "Misty Late Sui Yangzhou canal pier at twilight",
                },
              ],
              shots: [
                {
                  shotId: "S01",
                  sceneId: "yangzhou_dock",
                  characterIds: ["kou_zhong"],
                  shotType: "Wide",
                  cameraMovement: "Slow push-in",
                  durationSec: 5,
                  transitionFromPrev: "cut",
                  videoPrompt: "Wide shot sweeping across misty Yangzhou canal docks at dusk",
                },
                {
                  shotId: "S02",
                  sceneId: "yangzhou_dock",
                  characterIds: ["kou_zhong"],
                  shotType: "Close-up",
                  cameraMovement: "Static",
                  durationSec: 4,
                  transitionFromPrev: "ai_transition",
                  transitionPrompt: "Smooth crane drop from dock mist to hero eyes",
                  videoPrompt: "Close-up on Kou Zhong gripping wooden hilt in rain",
                },
              ],
            }),
          };
        },
      },
    };

    const { storyboard } = await generateStoryboard(mockAi, {
      storyText: "双龙在扬州码头雨夜相遇。",
    });
    const budget = estimateStoryboardBudget(storyboard);
    assert.equal(budget.assetCount, 3);
    assert.equal(budget.shotCount, 2);
    assert.equal(budget.totalDurationSec, 9);
    assert.equal(budget.transitionCount, 1);

    mergeStoryboardIntoBible(dirs.bibleFile, storyboard);
    const updatedBible = readBible(dirs.bibleFile);
    assert.ok(updatedBible.maps.yangzhou_map);
    assert.ok(updatedBible.characters.kou_zhong);
    assert.ok(updatedBible.scenes.yangzhou_dock);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("transition and extend validate duration limits and invoke interactions API", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-trans-"));
  const startImg = path.join(tmpDir, "a.jpg");
  const endImg = path.join(tmpDir, "b.jpg");
  fs.writeFileSync(startImg, "A");
  fs.writeFileSync(endImg, "B");

  const calls = [];
  const mockAi = {
    files: {
      async upload({ file }) {
        return { name: `files/${path.basename(file)}`, uri: `https://example.com/${path.basename(file)}`, mimeType: "image/jpeg", state: "ACTIVE" };
      },
      async download({ downloadPath }) {
        fs.writeFileSync(downloadPath, "MOCK_MP4");
      },
    },
    interactions: {
      async create(req) {
        calls.push(req);
        return { id: `int_${calls.length}`, status: "completed", output_video: { type: "video", uri: "https://example.com/files/abc" } };
      },
    },
  };

  try {
    await assert.rejects(
      () => generateTransition(mockAi, { startImagePath: startImg, endImagePath: endImg, prompt: "morph", duration: 12, outputPath: path.join(tmpDir, "t.mp4") }),
      /Invalid transition duration/
    );

    const tRes = await generateTransition(mockAi, {
      startImagePath: startImg,
      endImagePath: endImg,
      prompt: "Smooth fly-through",
      duration: 4,
      outputPath: path.join(tmpDir, "t.mp4"),
    });
    assert.equal(tRes.request.input.length, 3);
    assert.equal(tRes.request.response_format.duration, "4s");

    const eRes = await extendVideo(mockAi, {
      previousInteractionId: tRes.interaction.id,
      prompt: "Continue panning toward city gate",
      duration: 5,
      outputPath: path.join(tmpDir, "e.mp4"),
    });
    assert.equal(eRes.request.previous_interaction_id, tRes.interaction.id);
    assert.equal(eRes.request.response_format.duration, "5s");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("ffmpeg-static probes, extracts last frame, and stitches real MP4 clips with dissolve transition", () => {
  const sampleA = path.resolve("outputs/drafts/draft-2026-11-18T09-47-04.mp4");
  const sampleB = path.resolve("outputs/edits/edit-2026-11-18T09-49-10.mp4");
  if (!fs.existsSync(sampleA) || !fs.existsSync(sampleB)) {
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-ffmpeg-"));
  try {
    const probeA = probeVideo(sampleA);
    assert.ok(probeA.durationSec > 2.5);
    assert.equal(probeA.width, 640);
    assert.equal(probeA.height, 360);
    assert.equal(probeA.hasAudio, true);

    const frameOut = path.join(tmpDir, "last_frame.jpg");
    extractFrame(sampleA, frameOut, { position: "last" });
    assert.ok(fs.statSync(frameOut).size > 1000);

    const cutOut = path.join(tmpDir, "cut.mp4");
    const cutRes = stitchVideos([sampleA, sampleB], cutOut, { transition: "none", width: 640, height: 360 });
    assert.equal(cutRes.clipCount, 2);
    assert.ok(probeVideo(cutOut).durationSec > 5.5);

    const dissolveOut = path.join(tmpDir, "dissolve.mp4");
    const disRes = stitchVideos([sampleA, sampleB], dissolveOut, {
      transition: "dissolve",
      transitionDuration: 0.5,
      width: 640,
      height: 360,
    });
    assert.equal(disRes.transition, "dissolve");
    const disProbe = probeVideo(dissolveOut);
    assert.ok(disProbe.durationSec > 5.0 && disProbe.durationSec < 6.0);
    assert.equal(disProbe.hasAudio, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("CLI integrates project, asset dry-run, and project context injection", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-cli2-"));
  try {
    await runCli(["project", "init", "wuxia"], { baseDir: tmpDir });
    const biblePath = path.join(tmpDir, "projects", "wuxia", "bible.json");
    const charImg = path.join(tmpDir, "projects", "wuxia", "characters", "hero.jpg");
    fs.writeFileSync(charImg, "HERO_JPG");
    upsertBibleAsset(biblePath, "character", "hero", {
      name: "主角",
      promptAnchor: "Sharp-eyed young warrior",
      concept2dPrompt: "2D live-action portrait of young warrior",
      turnaroundPrompt: "3D turnaround sheet of young warrior",
      referenceImages2d: ["characters/hero.jpg"],
    });

    assert.equal(
      await runCli(["asset", "wuxia", "--type", "character", "--id", "hero", "--mode", "2d", "--dry-run"], { baseDir: tmpDir }),
      0
    );
    assert.equal(
      await runCli(["asset", "wuxia", "--type", "character", "--id", "hero", "--mode", "3d", "--dry-run"], { baseDir: tmpDir }),
      0
    );
    assert.equal(
      await runCli(["draft", "Warrior draws blade", "--project", "wuxia", "--char", "hero", "--dry-run"], {
        baseDir: tmpDir,
      }),
      0
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
