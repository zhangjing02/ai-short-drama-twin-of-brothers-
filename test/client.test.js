import { Readable, Writable } from "node:stream";
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  generateImage,
  generateVideoDraft,
  editVideo,
  upscaleVideo,
  validateUpscaleTransition,
} from "../src/client.js";
import { runCli } from "../src/cli.js";
import { readLedger } from "../src/cost.js";
import { readSessions } from "../src/store.js";

function createMockClient() {
  const calls = { uploads: [], interactionsCreate: [], downloads: [] };
  let getCount = 0;

  return {
    calls,
    files: {
      async upload({ file }) {
        calls.uploads.push(file);
        return {
          name: `files/ref_${calls.uploads.length}`,
          uri: `https://generativelanguage.googleapis.com/v1beta/files/ref_${calls.uploads.length}`,
          mimeType: "image/png",
          state: "ACTIVE",
        };
      },
      async get({ name }) {
        return { name, state: "ACTIVE", uri: `https://example.com/${name}` };
      },
      async download({ file, downloadPath }) {
        calls.downloads.push({ file, downloadPath });
        fs.writeFileSync(downloadPath, Buffer.from(`MOCK_VIDEO_FROM_${file}`));
      },
    },
    interactions: {
      async create(request) {
        calls.interactionsCreate.push(request);
        if (request.model === "gemini-nano-banana-2.1") {
          return {
            id: "int_img_001",
            status: "completed",
            output_image: {
              type: "image",
              data: Buffer.from("MOCK_PNG_BYTES").toString("base64"),
            },
          };
        }
        const seq = calls.interactionsCreate.length;
        return {
          id: `int_vid_${seq}_mock`,
          status: "in_progress",
        };
      },
      async get(id) {
        getCount += 1;
        return {
          id,
          status: "completed",
          steps: [
            {
              type: "model_output",
              content: [
                {
                  type: "video",
                  mime_type: "video/mp4",
                  uri: `https://generativelanguage.googleapis.com/v1beta/files/${id}:download?alt=media`,
                },
              ],
            },
          ],
        };
      },
    },
    getPollCount: () => getCount,
  };
}

test("validateUpscaleTransition enforces official 360p/720p rules", () => {
  assert.doesNotThrow(() => validateUpscaleTransition("360p", "1080p"));
  assert.doesNotThrow(() => validateUpscaleTransition("720p", "4k"));
  assert.throws(() => validateUpscaleTransition("360p", "4k"), /Unsupported upscale transition/);
  assert.throws(() => validateUpscaleTransition("1080p", "4k"), /cannot be upscaled/);
});

test("full 4-step workflow executes cleanly against mock GenAI SDK", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-flow-"));
  const ai = createMockClient();

  try {
    const imgOut = path.join(tmpDir, "ref.png");
    const imgRes = await generateImage(ai, {
      prompt: "A lone detective in neon rain",
      size: "2K",
      ratio: "16:9",
      outputPath: imgOut,
    });
    assert.equal(imgRes.interaction.id, "int_img_001");
    assert.equal(fs.readFileSync(imgOut, "utf8"), "MOCK_PNG_BYTES");

    const draftOut = path.join(tmpDir, "draft.mp4");
    const draftRes = await generateVideoDraft(ai, {
      prompt: "Camera slowly pans across detective face",
      refs: [imgOut],
      resolution: "360p",
      duration: 5,
      ratio: "16:9",
      outputPath: draftOut,
      pollOptions: { intervalMs: 1 },
    });
    assert.equal(ai.calls.uploads[0], imgOut);
    assert.equal(draftRes.interaction.status, "completed");
    assert.ok(fs.existsSync(draftOut));

    const editOut = path.join(tmpDir, "edit.mp4");
    const editRes = await editVideo(ai, {
      previousInteractionId: draftRes.interaction.id,
      prompt: "Make the rain heavier and warmer neon glow",
      resolution: "360p",
      duration: 5,
      outputPath: editOut,
      pollOptions: { intervalMs: 1 },
    });
    const editPayload = ai.calls.interactionsCreate.at(-1);
    assert.equal(editPayload.previous_interaction_id, draftRes.interaction.id);
    assert.equal(editPayload.generation_config, undefined);

    const finalOut = path.join(tmpDir, "final.mp4");
    await upscaleVideo(ai, {
      previousInteractionId: editRes.interaction.id,
      sourceResolution: "360p",
      targetResolution: "1080p",
      outputPath: finalOut,
      pollOptions: { intervalMs: 1 },
    });
    const upscalePayload = ai.calls.interactionsCreate.at(-1);
    assert.equal(upscalePayload.previous_interaction_id, editRes.interaction.id);
    assert.equal(upscalePayload.generation_config, undefined);
    assert.equal(upscalePayload.response_format.resolution, "1080p");
    assert.ok(fs.existsSync(finalOut));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("CLI runs end-to-end with --yes, records sessions and ledger, and supports dry-run", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ai-short-film-cli-"));
  const ai = createMockClient();

  try {
    await runCli(["image", "Hero portrait", "--size", "2K", "--yes"], { baseDir: tmpDir, client: ai });
    const imgFile = readSessions(path.join(tmpDir, "workspace", "sessions.json")).items[0].outputPath;

    await runCli(
      ["draft", "Hero turns around", "--ref", imgFile, "--duration", "6", "--yes"],
      { baseDir: tmpDir, client: ai, pollOptions: { intervalMs: 1 } }
    );
    const draftId = readSessions(path.join(tmpDir, "workspace", "sessions.json")).items[1].interactionId;

    const canceled = await runCli(["edit", draftId.slice(0, 10), "Add dramatic thunder"], {
      baseDir: tmpDir,
      client: ai,
      pollOptions: { intervalMs: 1 },
      io: {
        input: Readable.from(["n\n"]),
        output: new Writable({
          write(_chunk, _enc, cb) {
            cb();
          },
        }),
      },
    });
    assert.equal(canceled, 0);
    assert.equal(readLedger(path.join(tmpDir, "workspace", "ledger.json")).entries.length, 2);

    await runCli(["edit", draftId.slice(0, 10), "Add dramatic thunder", "--yes"], {
      baseDir: tmpDir,
      client: ai,
      pollOptions: { intervalMs: 1 },
    });

    const editItem = readSessions(path.join(tmpDir, "workspace", "sessions.json")).items[2];
    assert.equal(editItem.durationSec, 6);

    await runCli(
      ["upscale", editItem.interactionId.slice(0, 10), "--resolution", "1080p", "--yes"],
      { baseDir: tmpDir, client: ai, pollOptions: { intervalMs: 1 } }
    );

    const dryCode = await runCli(["upscale", editItem.interactionId, "--dry-run"], {
      baseDir: tmpDir,
      client: ai,
    });
    assert.equal(dryCode, 0);

    const ledger = readLedger(path.join(tmpDir, "workspace", "ledger.json"));
    assert.equal(ledger.entries.length, 4);
    assert.ok(ledger.totalEstimatedUsd > 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
