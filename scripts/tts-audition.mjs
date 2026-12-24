import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { loadPreferredFreeApiKey, resolveProxyUrl } from "../src/config.js";
import { createClient } from "../src/client.js";
import {
  listVoices,
  createPromptedVoice,
  saveVoiceAlias,
  resolveVoiceSpec,
} from "../src/voices.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
export const DEFAULT_TTS_MODEL = "gemini-3.8-flash-tts";
export const DEFAULT_VOICES_FILE = path.join(REPO_ROOT, "projects/datang-shuanglong/voices.json");

const PRESET_SCRIPTS = Object.freeze({
  walk: [
    {
      speaker: "KouZhong",
      style: "calm, soberly reflective, low unhurried tone, slight bitter realism",
      text: "<sigh> 世家拿百姓的骨头熬汤，没权就只能在鼎里挨煮。我争天下，是要攥住那把掀翻破鼎的锤。",
    },
    {
      speaker: "XuZiling",
      style: "cool-headed, gentle yet piercing question, steady walking cadence",
      text: "可古来起兵者，起初哪个不是这么说？我怕鼎底火没熄，坐鼎边的人却换成了你。",
    },
    {
      speaker: "KouZhong",
      style: "steady, sincere and resolute without raising voice",
      text: "正因人心会变，才要你站我身边。哪天眼里真只剩棋局，你一拳砸醒我。",
    },
  ],
  tea: [
    {
      speaker: "XuZiling",
      style: "relaxed teasing, wry amused tone",
      text: "<chuckle> 今趟你又有什么鬼主意？再不是要当盐商了吧？",
    },
    {
      speaker: "KouZhong",
      style: "bold youthful fire, spirited and confident",
      text: "我要当皇帝！我寇仲要争霸天下，建立万世不朽的功业！",
    },
    {
      speaker: "XuZiling",
      style: "soft amused sigh, affectionate deadpan",
      text: "<sigh> 我看你是烧糊涂了吧。",
    },
    {
      speaker: "KouZhong",
      style: "hearty laugh, bright and unbothered",
      text: "<laugh> 立志必须远大！做不成时，打个折扣还是有些儿斤两！",
    },
  ],
});

/**
 * Wrap raw linear PCM bytes in a standard 44-byte RIFF/WAVE header.
 */
export function writeWavFromPcm(pcmBuffer, outPath, sampleRate = 24000, channels = 1, bitDepth = 16) {
  const byteRate = (sampleRate * channels * bitDepth) / 8;
  const blockAlign = (channels * bitDepth) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitDepth, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, Buffer.concat([header, pcmBuffer]));
}

function saveAudioBuffer(buffer, mimeType, outPath) {
  const isRiffWav = buffer.length >= 12 && buffer.subarray(0, 4).toString("ascii") === "RIFF";
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  if (isRiffWav || String(mimeType).includes("wav")) {
    fs.writeFileSync(outPath, buffer);
    return;
  }
  const rateMatch = String(mimeType).match(/rate=(\d+)/i);
  const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
  writeWavFromPcm(buffer, outPath, sampleRate, 1, 16);
}

/**
 * Build structured Turns with speech_metadata annotations for Gemini 3.8 TTS Interactions API.
 */
export function buildInteractionsTtsInput(lines) {
  return lines.map((line) => {
    const cleanText = String(line.text || "").trim();
    return {
      type: "text",
      text: cleanText,
      annotations: [
        {
          type: "speech_metadata",
          speaker: line.speaker,
          ...(line.style ? { style: line.style } : {}),
          start_index: 0,
          end_index: Buffer.byteLength(cleanText, "utf8"),
        },
      ],
    };
  });
}

export function extractAudioOutput(interaction) {
  if (Array.isArray(interaction?.outputs)) {
    const out = interaction.outputs.find((o) => o?.type === "audio");
    if (out) return out;
  }
  if (Array.isArray(interaction?.steps)) {
    for (let i = interaction.steps.length - 1; i >= 0; i -= 1) {
      const step = interaction.steps[i];
      if (step?.type === "model_output" && Array.isArray(step.content)) {
        const audio = step.content.find((c) => c?.type === "audio");
        if (audio) return audio;
      }
    }
  }
  if (interaction?.output_audio) {
    return typeof interaction.output_audio === "string"
      ? { type: "audio", data: interaction.output_audio, mime_type: "audio/wav" }
      : interaction.output_audio;
  }
  return null;
}

async function synthesizeViaInteractions(ai, { model, lines, speakerVoices, apiKey }) {
  const interaction = await ai.interactions.create({
    model,
    input: buildInteractionsTtsInput(lines),
    response_modalities: ["audio"],
    response_format: { type: "audio", mime_type: "audio/wav" },
    generation_config: {
      speech_config: {
        speakers: speakerVoices.map((item) => ({
          speaker: item.speaker,
          voice: item.voice,
          language: "zh-CN",
        })),
      },
    },
  });

  const audioOutput = extractAudioOutput(interaction);
  if (!audioOutput) {
    throw new Error(`No audio output in interaction ${interaction.id || "unknown"}`);
  }
  const mimeType = audioOutput.mime_type || "audio/wav";
  if (audioOutput.data) {
    return { buffer: Buffer.from(audioOutput.data, "base64"), mimeType, interactionId: interaction.id };
  }
  if (audioOutput.uri) {
    const resp = await fetch(audioOutput.uri, {
      headers: apiKey ? { "x-goog-api-key": apiKey } : undefined,
    });
    if (!resp.ok) throw new Error(`Failed to download audio URI: HTTP ${resp.status}`);
    return { buffer: Buffer.from(await resp.arrayBuffer()), mimeType, interactionId: interaction.id };
  }
  throw new Error("Audio output contained neither inline data nor uri");
}

async function synthesizeViaLegacyGenerateContent(ai, { model, lines, speakerVoices }) {
  const transcript = lines
    .map((line) => `${line.speaker}: [${line.style || "natural"}] ${line.text.replace(/<[^>]+>/g, "").trim()}`)
    .join("\n");
  const prompt = `Perform this natural Mandarin Chinese dialogue in everyday film speech (no radio announcer tone):\n\n${transcript}`;

  const resp = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        languageCode: "zh-CN",
        multiSpeakerVoiceConfig: {
          speakerVoiceConfigs: speakerVoices.map((item) => ({
            speaker: item.speaker,
            voiceConfig: { prebuiltVoiceConfig: { voiceName: item.voice } },
          })),
        },
      },
    },
  });

  const parts = resp?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  if (!audioPart) {
    throw new Error("Legacy generateContent did not return inline audio data");
  }
  return {
    buffer: Buffer.from(audioPart.inlineData.data, "base64"),
    mimeType: audioPart.inlineData.mimeType || "audio/L16;rate=24000",
    interactionId: null,
  };
}

function loadDialogueLines({ preset = "walk", scriptPath = "" }) {
  if (scriptPath) {
    const abs = path.isAbsolute(scriptPath) ? scriptPath : path.resolve(REPO_ROOT, scriptPath);
    const parsed = JSON.parse(fs.readFileSync(abs, "utf8"));
    if (!Array.isArray(parsed) || !parsed.length) {
      throw new Error(`Script file must be a non-empty JSON array: ${abs}`);
    }
    return parsed;
  }
  if (!PRESET_SCRIPTS[preset]) {
    throw new Error(`Unknown preset "${preset}". Available: ${Object.keys(PRESET_SCRIPTS).join(", ")}`);
  }
  return PRESET_SCRIPTS[preset];
}

async function handleListVoices(ai, { customOnly = false, voicesFile }) {
  const voices = await listVoices(ai, { customOnly, pageSize: 50 });
  console.log(`=== 云端声线列表 (${voices.length} 条) ===`);
  for (const v of voices) {
    console.log(
      `- ${v.id} | type=${v.type} | name="${v.display_name || ""}" | lang=${v.language_code || "-"} | pitch=${v.pitch || "-"}`
    );
  }
  if (fs.existsSync(voicesFile)) {
    const reg = JSON.parse(fs.readFileSync(voicesFile, "utf8"));
    console.log(`\n=== 本地注册表 (${voicesFile}) ===`);
    console.log(JSON.stringify(reg.voices || {}, null, 2));
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    options: {
      preset: { type: "string", default: "walk" },
      script: { type: "string", default: "" },
      "kou-voice": { type: "string", default: "Fenrir" },
      "xu-voice": { type: "string", default: "Achird" },
      "list-voices": { type: "boolean", default: false },
      "custom-only": { type: "boolean", default: false },
      "remix-alias": { type: "string", default: "" },
      "voice-prompt": { type: "string", default: "" },
      "base-voice": { type: "string", default: "" },
      "display-name": { type: "string", default: "" },
      "save-sample": { type: "string", default: "" },
      "voices-file": { type: "string", default: DEFAULT_VOICES_FILE },
    },
    allowPositionals: true,
  });

  const envPath = path.join(REPO_ROOT, ".env");
  const { apiKey, source } = loadPreferredFreeApiKey(envPath);
  if (!apiKey) {
    throw new Error("Missing GEMINI_FREE_API_KEY / GEMINI_API_KEY in environment or .env");
  }
  console.log(`[API 密钥] TTS 使用 ${source} (末尾 ...${apiKey.slice(-4)})`);

  const ai = createClient(apiKey, { proxyUrl: resolveProxyUrl(envPath) });
  const voicesFile = path.isAbsolute(values["voices-file"])
    ? values["voices-file"]
    : path.resolve(REPO_ROOT, values["voices-file"]);

  if (values["list-voices"]) {
    await handleListVoices(ai, { customOnly: values["custom-only"], voicesFile });
    return;
  }

  if (values["remix-alias"]) {
    if (!values["voice-prompt"]) {
      throw new Error("--remix-alias requires --voice-prompt");
    }
    const created = await createPromptedVoice(ai, {
      displayName: values["display-name"] || values["remix-alias"],
      prompt: values["voice-prompt"],
      baseVoice: values["base-voice"],
      languageCode: "zh-CN",
    });
    let sampleSavedPath = "";
    if (values["save-sample"] && created.sampleAudio?.data) {
      sampleSavedPath = path.isAbsolute(values["save-sample"])
        ? values["save-sample"]
        : path.resolve(REPO_ROOT, values["save-sample"]);
      saveAudioBuffer(
        Buffer.from(created.sampleAudio.data, "base64"),
        created.sampleAudio.mime_type || "audio/wav",
        sampleSavedPath
      );
      console.log(`Saved remix preview sample -> ${sampleSavedPath}`);
    }
    saveVoiceAlias(voicesFile, values["remix-alias"], {
      id: created.id,
      displayName: created.displayName,
      baseVoice: created.baseVoice || values["base-voice"],
      prompt: values["voice-prompt"],
      languageCode: "zh-CN",
      model: created.model,
      expireTime: created.expireTime,
      samplePath: sampleSavedPath ? path.relative(REPO_ROOT, sampleSavedPath) : "",
    });
    console.log(
      `Created & saved voice alias "${values["remix-alias"]}" -> ${created.id} (base=${created.baseVoice || "none"})`
    );
    if (!values.script && !positionals[1]) {
      return;
    }
  }

  const model = positionals[0] || DEFAULT_TTS_MODEL;
  const outArg = positionals[1] || "outputs/short-drama/walking-depth/tts-3.8-audition.wav";
  const outPath = path.isAbsolute(outArg) ? outArg : path.resolve(REPO_ROOT, outArg);
  const lines = loadDialogueLines({ preset: values.preset, scriptPath: values.script });

  const kouVoice = resolveVoiceSpec(values["kou-voice"], voicesFile, "Fenrir");
  const xuVoice = resolveVoiceSpec(values["xu-voice"], voicesFile, "Achird");
  console.log(`[声线解析] KouZhong -> ${kouVoice} | XuZiling -> ${xuVoice}`);

  const speakerVoices = [
    { speaker: "KouZhong", voice: kouVoice },
    { speaker: "XuZiling", voice: xuVoice },
  ];

  const isInteractionsTts = /gemini-3\.8/i.test(model);
  const res = isInteractionsTts
    ? await synthesizeViaInteractions(ai, { model, lines, speakerVoices, apiKey })
    : await synthesizeViaLegacyGenerateContent(ai, { model, lines, speakerVoices });

  saveAudioBuffer(res.buffer, res.mimeType, outPath);
  console.log(
    `Saved TTS audition (${model}, ${res.mimeType}${res.interactionId ? `, ${res.interactionId}` : ""}) -> ${outPath}`
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
