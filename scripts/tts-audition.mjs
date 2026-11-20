import fs from "node:fs";
import path from "node:path";
import { loadApiKey, resolveProxyUrl } from "../src/config.js";
import { createClient } from "../src/client.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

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

const DEFAULT_DIALOGUE_PROMPT = `Perform this brief Mandarin Chinese dialogue between two spirited young sworn brothers chatting casually inside a rustic teahouse. Use completely natural everyday spoken intonation, genuine emotion, light chuckles, breathing pauses, and colloquial cadence—strictly avoid formal announcer or robotic narration.

XuZiling: [chuckles wryly, relaxed teasing] 今趟你又有什么鬼主意？再不是要当盐商了吧？
KouZhong: [leans in passionately, eyes shining, bold youthful fire] 我要当皇帝！我寇仲要争霸天下，建立万世不朽的功业！
XuZiling: [soft amused sigh] 我看你是烧糊涂了吧。
KouZhong: [bursts into hearty laugh] 立志必须远大！做不成时，打个折扣还是有些儿斤两！`;

async function main() {
  const model = process.argv[2] || "gemini-3.1-flash-tts-preview";
  const outArg = process.argv[3] || "outputs/short-drama/shuanglong-zhizhi/tts-audition-flash.wav";
  const outPath = path.isAbsolute(outArg) ? outArg : path.resolve(REPO_ROOT, outArg);

  const envPath = path.join(REPO_ROOT, ".env");
  const apiKey = loadApiKey(envPath);
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY in environment or .env");
  }

  const ai = createClient(apiKey, { proxyUrl: resolveProxyUrl(envPath) });
  const resp = await ai.models.generateContent({
    model,
    contents: DEFAULT_DIALOGUE_PROMPT,
    config: {
      responseModalities: ["AUDIO"],
      speechConfig: {
        languageCode: "zh-CN",
        multiSpeakerVoiceConfig: {
          speakerVoiceConfigs: [
            {
              speaker: "KouZhong",
              voiceConfig: { prebuiltVoiceConfig: { voiceName: "Fenrir" } }
            },
            {
              speaker: "XuZiling",
              voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } }
            }
          ]
        }
      }
    }
  });

  const parts = resp?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((part) => part.inlineData?.data);
  if (!audioPart) {
    throw new Error("Model did not return inline audio data");
  }

  const mimeType = audioPart.inlineData.mimeType || "audio/L16;rate=24000";
  const buffer = Buffer.from(audioPart.inlineData.data, "base64");
  if (mimeType.includes("wav")) {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, buffer);
  } else {
    const rateMatch = mimeType.match(/rate=(\d+)/i);
    const sampleRate = rateMatch ? Number(rateMatch[1]) : 24000;
    writeWavFromPcm(buffer, outPath, sampleRate, 1, 16);
  }

  console.log(`Saved TTS audition (${model}, ${mimeType}) -> ${outPath}`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
