import fs from "node:fs";
import path from "node:path";
import { loadApiKey, resolveProxyUrl } from "../src/config.js";
import { createClient } from "../src/client.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const LEDGER_PATH = path.join(REPO_ROOT, "workspace", "ledger.json");
const KNOWN_MODELS_PATH = path.join(REPO_ROOT, "workspace", "known-models.json");

const INTERESTING_MODEL_PATTERN = /(veo|omni|imagen|nano-banana|tts|lyria|gemini-2\.5|gemini-3|gemini-4|audio)/i;

function getShanghaiParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const [year, month, day] = fmt.format(date).split("-").map(Number);
  return { year, month, day, isoDate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` };
}

function summarizeLedger(now = new Date()) {
  if (!fs.existsSync(LEDGER_PATH)) {
    return { totalEstimatedUsd: 0, last24hUsd: 0, last24hCount: 0, monthUsd: 0, totalEntries: 0 };
  }
  const ledger = JSON.parse(fs.readFileSync(LEDGER_PATH, "utf8"));
  const entries = Array.isArray(ledger.entries) ? ledger.entries : [];
  const cutoff24h = now.getTime() - 24 * 3600 * 1000;
  const { year, month } = getShanghaiParts(now);
  const monthPrefix = `${year}-${String(month).padStart(2, "0")}`;

  let last24hUsd = 0;
  let last24hCount = 0;
  let monthUsd = 0;

  for (const item of entries) {
    const usd = Number(item.estimatedUsd) || 0;
    const ts = Date.parse(item.timestamp);
    if (!Number.isNaN(ts)) {
      if (ts >= cutoff24h) {
        last24hUsd += usd;
        last24hCount += 1;
      }
      const itemMonth = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
      }).format(new Date(ts)).slice(0, 7);
      if (itemMonth === monthPrefix) {
        monthUsd += usd;
      }
    }
  }

  return {
    totalEstimatedUsd: Number((ledger.totalEstimatedUsd || 0).toFixed(4)),
    last24hUsd: Number(last24hUsd.toFixed(4)),
    last24hCount,
    monthUsd: Number(monthUsd.toFixed(4)),
    totalEntries: entries.length,
  };
}

async function scanGeminiModels() {
  const envPath = path.join(REPO_ROOT, ".env");
  const apiKey = loadApiKey(envPath);
  if (!apiKey) {
    return { error: "Missing GEMINI_API_KEY", totalModels: 0, newModels: [], highlighted: [] };
  }

  const ai = createClient(apiKey, { proxyUrl: resolveProxyUrl(envPath) });
  const pager = await ai.models.list({ config: { pageSize: 100 } });
  const liveIds = [];
  for await (const m of pager) {
    if (m?.name) liveIds.push(m.name);
  }
  liveIds.sort();

  let previousIds = [];
  if (fs.existsSync(KNOWN_MODELS_PATH)) {
    try {
      const prev = JSON.parse(fs.readFileSync(KNOWN_MODELS_PATH, "utf8"));
      if (Array.isArray(prev.models)) previousIds = prev.models;
    } catch {
      previousIds = [];
    }
  }

  const prevSet = new Set(previousIds);
  const newModels = previousIds.length > 0 ? liveIds.filter((id) => !prevSet.has(id)) : [];
  const highlighted = liveIds.filter((id) => INTERESTING_MODEL_PATTERN.test(id));

  fs.mkdirSync(path.dirname(KNOWN_MODELS_PATH), { recursive: true });
  fs.writeFileSync(
    KNOWN_MODELS_PATH,
    JSON.stringify({ updatedAt: new Date().toISOString(), count: liveIds.length, models: liveIds }, null, 2),
    "utf8"
  );

  return {
    error: null,
    baselineInitialized: previousIds.length === 0,
    totalModels: liveIds.length,
    newModels,
    highlighted,
  };
}

function getCreditCycleNotice(day) {
  const notices = [];
  if (day === 1) {
    notices.push("今天是每月 1 号：若按自然月刷新 Google Developer Program 月度 $10 赠金，请检查是否已可领取。");
  } else if (day >= 29) {
    notices.push("临近月末，即将进入次月 1 号月度窗口。");
  }
  if (day === 18) {
    notices.push("今天是每月 18 号（当前这笔 $10 赠金起始日为 2026-11-18）：请检查订阅周期新月度 $10 赠金是否开放领取。");
  } else if (day >= 15 && day < 18) {
    notices.push(`距离每月 18 号周期日还剩 ${18 - day} 天，可关注下月 $10 赠金状态。`);
  }
  if (notices.length === 0) {
    notices.push("常规工作日（提示：当前已知 11 月 $10 赠金开始日期为 11 月 18 日，同时可关注每月 1 日与 18 日两个潜在领取窗口）。");
  }
  return notices;
}

async function main() {
  const now = new Date();
  const { isoDate, day } = getShanghaiParts(now);
  const ledgerSummary = summarizeLedger(now);
  const modelScan = await scanGeminiModels();
  const creditCycle = getCreditCycleNotice(day);

  console.log(
    JSON.stringify(
      {
        dateAsiaShanghai: isoDate,
        ledgerSummary,
        creditCycle,
        modelScan,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
