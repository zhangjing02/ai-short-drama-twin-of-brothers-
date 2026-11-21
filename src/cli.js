#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import {
  MODELS,
  loadApiKey,
  loadPreferredFreeApiKey,
  resolveProjectPaths,
  resolveProxyUrl,
} from "./config.js";
import {
  estimateImageCost,
  estimateVideoCost,
  estimateStoryboardCost,
  readLedger,
  appendLedgerEntry,
} from "./cost.js";
import { appendSessionItem, findSessionById, getSessionLineage, readSessions } from "./store.js";
import {
  createClient,
  validateImageOptions,
  validateVideoOptions,
  validateUpscaleTransition,
  generateImage,
  generateVideoDraft,
  editVideo,
  upscaleVideo,
  generateTransition,
  extendVideo,
} from "./client.js";
import {
  initFilmProject,
  readBible,
  getBibleSection,
  upsertBibleAsset,
  buildContinuityContext,
  resolveFilmProjectPaths,
} from "./bible.js";
import {
  generateStoryboard,
  estimateStoryboardBudget,
  mergeStoryboardIntoBible,
} from "./storyboard.js";
import { extractFrame, stitchVideos, SUPPORTED_TRANSITIONS } from "./media.js";
import {
  formatPreflightReport,
  formatTemplateGuide,
  runPreflightChecks,
} from "./preflight.js";

const HELP_TEXT = `
ai-short-film — Nano Banana 2.1 + Gemini Omni 1.2 Flash 短片生产工作流 CLI

一、故事筹备与资产搭建:
  project init <name>                      初始化故事项目目录与 bible.json 圣经
  storyboard <故事文本或路径> --project <name> 拆解剧本为分镜 JSON，自动同步角色/地图/场景定义
  asset <project> --type <map|character|scene> --id <id>
                                           为圣经资产生成 2K/4K 定妆三视图/舆图/场景概念图并自动回填引用

二、分镜视频生成与精修 (支持 --project <name> --char <ids> --scene <id> --map <id> 自动锁定连续性):
  image "<提示词>"                         Nano Banana 2.1 生图/改图
  draft "<提示词>"                         Omni 1.2 Flash 起草视频 (默认 360p / 5s)
  edit <interactionId前缀> "<修改指令>"    多轮对话微调 (默认继承父镜头参数)
  transition --start <图A> --end <图B> "<过场描述>"  首尾帧过场动画 (3-10s)
  extend <interactionId前缀> "<延续描述>"  镜头尾端续写延长 (3-10s，上限 30s)
  upscale <interactionId前缀> --resolution <1080p|720p|4k>  高清重绘导出

三、本地剪辑与工具 (0 API 费用):
  extract-frame <video.mp4> [--pos last|first]       抽取首帧或尾帧供下一镜头衔接
  stitch <v1.mp4> <v2.mp4> ... [--transition fade|dissolve|none]  多镜头转场拼接为完整成片
  templates [walk|dialogue|keyframe|action]          查看导演标准提示词模板
  preflight <draft|image|extend|transition> "<词>"   零费用执行一致性与防呆预检
  status [--id <interactionId前缀>]                  查看本地累计预估费用与历史链路

常用参数:
  --ref <path>          传入本地参考图（可重复指定）
  --project <name>      关联项目名称，自动注入 bible.json 风格与资产参考图
  --char <id1,id2>      指定从 bible.json 注入的角色 ID（可多次传入或逗号分隔）
  --scene <id>          指定从 bible.json 注入的场景/战阵 ID
  --map <id>            指定从 bible.json 注入的舆图 ID
  --type <map|character|scene>  asset 资产类型
  --mode <2d|3d>        character 资产生成模式（2d: 写实定妆概念图；3d: 三视图资产）
  --size <1K|2K|4K>     image / asset 分辨率（默认 2K）
  --resolution <res>    视频分辨率（draft/edit/transition/extend 默认 360p，upscale 默认 1080p）
  --duration <3..15>    视频时长秒数（transition/extend 限 3..10s）
  --ratio <aspect>      画幅比例（image 支持 1:1..21:9..8:1 等；video 支持 16:9 / 9:16）
  --thinking <level>    image / asset 思考深度: minimal | medium | high
  --out <path>          自定义输出路径
  --strict              遇高危防呆冲突直接拦截，拒绝提交 API 请求
  --dry-run             零费用检查参数、防呆预检、请求 Payload 与预算预估
  --yes, -y             跳过运行前的费用确认
  --help, -h            显示帮助
`;

function formatTimestampTag() {
  return new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
}

function buildDefaultOutputPath(dir, prefix, ext) {
  return path.join(dir, `${prefix}-${formatTimestampTag()}.${ext}`);
}

function splitMultiList(values = []) {
  const result = [];
  for (const raw of values) {
    for (const part of String(raw).split(",")) {
      const trimmed = part.trim();
      if (trimmed && !result.includes(trimmed)) result.push(trimmed);
    }
  }
  return result;
}

function dedupePaths(paths) {
  const seen = new Set();
  const out = [];
  for (const p of paths) {
    const resolved = path.resolve(p);
    if (!seen.has(resolved)) {
      seen.add(resolved);
      out.push(p);
    }
  }
  return out;
}

function enrichWithProjectContext(baseDir, values, rawPrompt) {
  const charIds = splitMultiList(values.char);
  if (!values.project) {
    if (charIds.length || values.scene || values.map) {
      throw new Error("--char / --scene / --map 必须搭配 --project <name> 使用。");
    }
    return { prompt: rawPrompt, refs: values.ref };
  }
  const ctx = buildContinuityContext(baseDir, values.project, {
    characterIds: charIds,
    sceneId: values.scene || "",
    mapId: values.map || "",
  });
  const combinedPrompt = ctx.anchorText ? `${ctx.anchorText}\n\nShot Action: ${rawPrompt}` : rawPrompt;
  const combinedRefs = dedupePaths([...ctx.refPaths, ...values.ref]);
  return { prompt: combinedPrompt, refs: combinedRefs };
}

async function confirmBudgetOrAbort({ estimate, currentTotalUsd, yes, io }) {
  console.log(`\n[费用预估] ${estimate.summary}`);
  console.log(`[本地累计] 历史估算已花费: $${currentTotalUsd.toFixed(4)}`);
  if (yes) return true;

  const rl = readline.createInterface({
    input: io?.input || process.stdin,
    output: io?.output || process.stdout,
  });
  try {
    const answer = await rl.question("确认发起此次 API 请求吗？(y/N): ");
    return answer.trim().toLowerCase() === "y" || answer.trim().toLowerCase() === "yes";
  } finally {
    rl.close();
  }
}

function handleStatus(paths, targetId) {
  const ledger = readLedger(paths.workspace.ledger);
  const { items } = readSessions(paths.workspace.sessions);

  console.log(
    `本地累计估算花费: $${ledger.totalEstimatedUsd.toFixed(4)}（共 ${ledger.entries.length} 次调用）`
  );
  if (targetId) {
    const chain = getSessionLineage(paths.workspace.sessions, targetId);
    if (!chain.length) {
      console.log(`未找到匹配的记录: ${targetId}`);
      return;
    }
    console.log(`\n版本链路 (${chain.length} 步):`);
    for (const node of chain) {
      console.log(
        `  [${node.step}] ${node.interactionId} | ${node.resolution || node.size || "-"} | ${node.outputPath}`
      );
    }
    return;
  }

  if (!items.length) {
    console.log("暂无本地生成记录。");
    return;
  }
  console.log("\n最近记录:");
  for (const item of items.slice(-10)) {
    const parentNote = item.previousInteractionId
      ? ` <- ${item.previousInteractionId.slice(0, 12)}`
      : "";
    console.log(
      `  ${item.interactionId} | ${item.step.padEnd(10)} | ${(item.resolution || item.size || "-").padEnd(5)}${parentNote} | ${item.outputPath}`
    );
  }
}

async function executeWithBudget({
  paths,
  step,
  model,
  estimate,
  outputPath,
  payload,
  preflight,
  strict = false,
  dryRun,
  yes,
  io,
  sessionMeta,
  runRequest,
  doneLabel,
}) {
  if (dryRun) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          command: step,
          model,
          estimate,
          outputPath,
          ...(preflight ? { preflight } : {}),
          payload,
        },
        null,
        2
      )
    );
    return 0;
  }

  if (preflight?.warnings?.length) {
    console.log(`\n${formatPreflightReport(preflight)}`);
    if (strict && preflight.hasHighRisk) {
      throw new Error("命中 --strict 高危防呆拦截，请按上述建议修改参考图或提示词后再运行。");
    }
  }

  const ledger = readLedger(paths.workspace.ledger);
  const confirmed = await confirmBudgetOrAbort({
    estimate,
    currentTotalUsd: ledger.totalEstimatedUsd,
    yes,
    io,
  });
  if (!confirmed) {
    console.log("已取消本次请求。");
    return 0;
  }

  const res = await runRequest();
  appendSessionItem(paths.workspace.sessions, {
    step,
    model,
    interactionId: res.interaction.id,
    ...sessionMeta,
    outputPath: res.outputPath,
  });
  appendLedgerEntry(paths.workspace.ledger, {
    step,
    interactionId: res.interaction.id,
    ...estimate,
  });
  console.log(`${doneLabel}: ${res.outputPath}`);
  console.log(`Interaction ID: ${res.interaction.id}`);
  return 0;
}

function handleProjectCommand(baseDir, positionals) {
  const sub = positionals[1];
  const name = positionals[2];
  if (sub !== "init" || !name) {
    throw new Error("用法: project init <projectName>");
  }
  const dirs = initFilmProject(baseDir, name);
  console.log(`项目已初始化: ${dirs.dir}`);
  console.log(`圣经文件: ${dirs.bibleFile}`);
  return 0;
}

async function handleStoryboardCommand({ baseDir, paths, values, positionals, getClient, io }) {
  const sourceArg = positionals.slice(1).join(" ").trim();
  if (!sourceArg) {
    throw new Error('storyboard 用法: storyboard <故事文件或文本> [--project <name>] [--out <json>]');
  }
  const storyText = fs.existsSync(sourceArg) ? fs.readFileSync(sourceArg, "utf8") : sourceArg;
  const model = values.model || MODELS.text;
  const estimate = estimateStoryboardCost(storyText.length);
  const projectDirs = values.project ? resolveFilmProjectPaths(baseDir, values.project) : null;
  const outputPath =
    values.out ||
    (projectDirs
      ? path.join(projectDirs.storyboardsDir, `storyboard-${formatTimestampTag()}.json`)
      : buildDefaultOutputPath(paths.workspace.dir, "storyboard", "json"));

  if (values["dry-run"]) {
    console.log(
      JSON.stringify(
        {
          dryRun: true,
          command: "storyboard",
          model,
          estimate,
          outputPath,
          storyLength: storyText.length,
          project: values.project || null,
        },
        null,
        2
      )
    );
    return 0;
  }

  const ledger = readLedger(paths.workspace.ledger);
  const confirmed = await confirmBudgetOrAbort({
    estimate,
    currentTotalUsd: ledger.totalEstimatedUsd,
    yes: values.yes,
    io,
  });
  if (!confirmed) {
    console.log("已取消本次请求。");
    return 0;
  }

  const existingBible = projectDirs && fs.existsSync(projectDirs.bibleFile)
    ? readBible(projectDirs.bibleFile)
    : null;
  const { storyboard } = await generateStoryboard(getClient(), {
    storyText,
    existingBible,
    model,
  });

  const budget = estimateStoryboardBudget(storyboard);
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(
    outputPath,
    JSON.stringify({ ...storyboard, budgetEstimate: budget }, null, 2) + "\n",
    "utf8"
  );

  if (projectDirs && fs.existsSync(projectDirs.bibleFile)) {
    mergeStoryboardIntoBible(projectDirs.bibleFile, storyboard);
    console.log(`已同步资产定义至圣经: ${projectDirs.bibleFile}`);
  }
  appendLedgerEntry(paths.workspace.ledger, {
    step: "storyboard",
    interactionId: path.basename(outputPath),
    ...estimate,
  });

  console.log(`分镜脚本已生成: ${outputPath}`);
  console.log(
    `拆解结果: ${budget.assetCount} 项基础资产, ${budget.shotCount} 个镜头 (${budget.totalDurationSec}s, 含 ${budget.transitionCount} 个 AI 过场)`
  );
  console.log(
    `全流程参考预算: 资产2K $${budget.estimatedAssets2KUsd} + 360p草稿 $${budget.estimatedDraft360pUsd} + 1080p终稿 $${budget.estimatedFinal1080pUsd}`
  );
  return 0;
}

async function handleAssetCommand({ baseDir, paths, values, positionals, getClient, io }) {
  const projectName = positionals[1];
  const assetType = values.type;
  const assetId = values.id;
  if (!projectName || !assetType || !assetId) {
    throw new Error("asset 用法: asset <projectName> --type <map|character|scene> --id <assetId>");
  }

  const dirs = resolveFilmProjectPaths(baseDir, projectName);
  const bible = readBible(dirs.bibleFile);
  const section = getBibleSection(assetType);
  const asset = bible[section]?.[assetId];
  if (!asset) {
    throw new Error(`在 ${dirs.bibleFile} 的 ${section} 中未找到 "${assetId}"。`);
  }

  const mode = values.mode || (assetType === "character" && asset.concept2dPrompt ? "2d" : "3d");
  let basePrompt = asset.promptAnchor;
  if (assetType === "character") {
    if (mode === "2d") {
      basePrompt = asset.concept2dPrompt || asset.promptAnchor || asset.turnaroundPrompt;
    } else if (mode === "3d") {
      basePrompt = asset.turnaroundPrompt || asset.promptAnchor;
    } else {
      throw new Error(`Invalid --mode "${mode}". Expected "2d" or "3d".`);
    }
  }
  if (!basePrompt) {
    throw new Error(`资产 "${assetId}" 缺少可用的提示词描述。`);
  }

  const styleLines = [
    bible.visualStyle ? `Style: ${bible.visualStyle}` : "",
    bible.era ? `Era: ${bible.era}` : "",
    bible.colorPalette ? `Palette: ${bible.colorPalette}` : "",
  ].filter(Boolean);
  const fullPrompt = [...styleLines, basePrompt].join("\n");

  const size = values.size || "2K";
  const ratio = values.ratio || (assetType === "character" && mode === "2d" ? "3:4" : "16:9");
  const thinkingLevel = values.thinking || (assetType === "map" ? "high" : undefined);

  let effectiveRefs = [...values.ref];
  if (
    assetType === "character" &&
    mode === "3d" &&
    effectiveRefs.length === 0 &&
    Array.isArray(asset.referenceImages2d)
  ) {
    effectiveRefs = asset.referenceImages2d
      .map((rel) => (path.isAbsolute(rel) ? rel : path.join(dirs.dir, rel)))
      .filter((abs) => fs.existsSync(abs));
  }
  validateImageOptions({ size, ratio, refs: effectiveRefs });

  const folderBySection = {
    maps: dirs.mapsDir,
    characters: dirs.charactersDir,
    scenes: dirs.battlesDir,
  };
  const filePrefix = assetType === "character" ? `${assetId}-${mode}` : assetId;
  const outputPath =
    values.out || buildDefaultOutputPath(folderBySection[section], filePrefix, "jpg");

  return executeWithBudget({
    paths,
    step: "asset",
    model: MODELS.image,
    estimate: estimateImageCost(size),
    outputPath,
    dryRun: values["dry-run"],
    yes: values.yes,
    io,
    doneLabel: "圣经资产图已生成",
    payload: {
      project: projectName,
      assetType,
      assetId,
      mode,
      model: MODELS.image,
      prompt: fullPrompt,
      refs: effectiveRefs,
      response_format: { type: "image", aspect_ratio: ratio, image_size: size },
      ...(thinkingLevel ? { thinking_level: thinkingLevel } : {}),
    },
    sessionMeta: {
      previousInteractionId: null,
      project: projectName,
      assetType,
      assetId,
      mode,
      prompt: fullPrompt,
      refs: effectiveRefs,
      size,
      ratio,
    },
    runRequest: async () => {
      const res = await generateImage(getClient(), {
        prompt: fullPrompt,
        refs: effectiveRefs,
        size,
        ratio,
        thinkingLevel,
        outputPath,
        preserveExplicitPath: Boolean(values.out),
      });
      const relPath = path.relative(dirs.dir, res.outputPath);
      const refField = assetType === "character" && mode === "2d" ? "referenceImages2d" : "referenceImages";
      const prevRefs = Array.isArray(asset[refField]) ? asset[refField] : [];
      upsertBibleAsset(dirs.bibleFile, assetType, assetId, {
        [refField]: [...prevRefs.filter((p) => p !== relPath), relPath],
      });
      console.log(`已自动回填参考图路径至 bible.json (${refField}): ${relPath}`);
      return res;
    },
  });
}

function handleMediaCommand({ command, baseDir, paths, values, positionals, deps }) {
  if (command === "extract-frame") {
    const videoPath = positionals[1];
    if (!videoPath) {
      throw new Error("extract-frame 用法: extract-frame <video.mp4> [--pos last|first] [--out img.jpg]");
    }
    const pos = values.pos || "last";
    const outputPath =
      values.out || buildDefaultOutputPath(paths.outputs.images, `frame-${pos}`, "jpg");
    const extractor = deps.extractFrame || extractFrame;
    const res = extractor(videoPath, outputPath, { position: pos });
    console.log(`抽帧完成 (${res.position} @ ${res.seekSec.toFixed(2)}s): ${res.outputPath}`);
    return 0;
  }

  if (command === "stitch") {
    const inputs = positionals.slice(1);
    if (!inputs.length) {
      throw new Error(
        `stitch 用法: stitch <v1.mp4> <v2.mp4> ... [--transition ${SUPPORTED_TRANSITIONS.join("|")}] [--out final.mp4]`
      );
    }
    const transition = values.transition || "none";
    const transitionDuration = Number.parseFloat(values["transition-duration"] ?? "0.5");
    const outputPath =
      values.out || buildDefaultOutputPath(paths.outputs.finals, "stitched-film", "mp4");
    const stitcher = deps.stitchVideos || stitchVideos;
    const res = stitcher(inputs, outputPath, { transition, transitionDuration });
    console.log(
      `合成完成 (${res.clipCount} 段, 转场: ${res.transition}, 约 ${res.estimatedDurationSec}s): ${res.outputPath}`
    );
    return 0;
  }

  return null;
}

/**
 * Execute parsed CLI command. Dependencies can be injected for automated testing.
 */
export async function runCli(argv = process.argv.slice(2), deps = {}) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      ref: { type: "string", multiple: true, default: [] },
      project: { type: "string" },
      char: { type: "string", multiple: true, default: [] },
      scene: { type: "string" },
      map: { type: "string" },
      type: { type: "string" },
      mode: { type: "string" },
      model: { type: "string" },
      start: { type: "string" },
      end: { type: "string" },
      pos: { type: "string" },
      transition: { type: "string" },
      "transition-duration": { type: "string" },
      size: { type: "string" },
      resolution: { type: "string" },
      duration: { type: "string" },
      ratio: { type: "string" },
      thinking: { type: "string" },
      id: { type: "string" },
      out: { type: "string" },
      strict: { type: "boolean", default: false },
      "dry-run": { type: "boolean", default: false },
      yes: { type: "boolean", short: "y", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });

  const command = positionals[0];
  if (!command || values.help || command === "help") {
    console.log(HELP_TEXT.trim());
    return 0;
  }

  const baseDir = deps.baseDir || process.cwd();
  const paths = resolveProjectPaths(baseDir);

  if (command === "status") {
    handleStatus(paths, values.id || positionals[1]);
    return 0;
  }
  if (command === "templates") {
    console.log(formatTemplateGuide(positionals[1]));
    return 0;
  }
  if (command === "preflight") {
    const targetCmd = positionals[1] || "draft";
    const rawPrompt = positionals.slice(2).join(" ").trim();
    if (!rawPrompt) {
      throw new Error('preflight 用法: preflight <draft|image|extend|transition> "提示词" [--project ...] [--char ...]');
    }
    const { prompt, refs } = values.project
      ? enrichWithProjectContext(baseDir, values, rawPrompt)
      : { prompt: rawPrompt, refs: values.ref };
    const result = runPreflightChecks({
      command: targetCmd,
      prompt,
      rawPrompt,
      refs,
      resolution: values.resolution || "360p",
      project: values.project || "",
    });
    console.log(formatPreflightReport(result));
    if (values.strict && result.hasHighRisk) {
      throw new Error("命中 --strict 高危防呆拦截。");
    }
    return 0;
  }
  if (command === "project") {
    return handleProjectCommand(baseDir, positionals);
  }
  if (command === "extract-frame" || command === "stitch") {
    return handleMediaCommand({ command, baseDir, paths, values, positionals, deps });
  }

  const getClient = ({ preferFree = false } = {}) => {
    if (deps.client) return deps.client;
    const proxyUrl = resolveProxyUrl(paths.envFile);
    if (proxyUrl) console.log(`[网络代理] ${proxyUrl}`);
    if (preferFree) {
      const { apiKey, source } = loadPreferredFreeApiKey(paths.envFile);
      if (source) console.log(`[API 密钥] 使用 ${source} (末尾 ...${apiKey.slice(-4)})`);
      return createClient(apiKey, { proxyUrl });
    }
    return createClient(loadApiKey(paths.envFile), { proxyUrl });
  };
  const pollHandlers = {
    ...deps.pollOptions,
    onPoll: (cur) => console.log(`  [轮询] ${cur.id} 状态: ${cur.status}`),
  };

  if (command === "storyboard") {
    return handleStoryboardCommand({
      baseDir,
      paths,
      values,
      positionals,
      getClient: () => getClient({ preferFree: true }),
      io: deps.io,
    });
  }
  if (command === "asset") {
    return handleAssetCommand({ baseDir, paths, values, positionals, getClient, io: deps.io });
  }

  if (command === "image") {
    const rawPrompt = positionals.slice(1).join(" ").trim();
    if (!rawPrompt) throw new Error('image 命令需要提供提示词，例如: image "..."');
    const { prompt, refs } = enrichWithProjectContext(baseDir, values, rawPrompt);
    const size = values.size || "2K";
    const ratio = values.ratio || "16:9";
    validateImageOptions({ size, ratio, refs });
    const outputPath = values.out || buildDefaultOutputPath(paths.outputs.images, "img", "jpg");
    const preflight = runPreflightChecks({
      command: "image",
      prompt,
      rawPrompt,
      refs,
      resolution: size,
      project: values.project || "",
    });

    return executeWithBudget({
      paths,
      step: "image",
      model: MODELS.image,
      estimate: estimateImageCost(size),
      outputPath,
      preflight,
      strict: values.strict,
      dryRun: values["dry-run"],
      yes: values.yes,
      io: deps.io,
      doneLabel: "图片已保存",
      payload: {
        model: MODELS.image,
        prompt,
        refs,
        response_format: { type: "image", aspect_ratio: ratio, image_size: size },
        ...(values.thinking ? { thinking_level: values.thinking } : {}),
      },
      sessionMeta: { previousInteractionId: null, prompt, refs, size, ratio },
      runRequest: () =>
        generateImage(getClient(), {
          prompt,
          refs,
          size,
          ratio,
          thinkingLevel: values.thinking,
          outputPath,
          preserveExplicitPath: Boolean(values.out),
        }),
    });
  }

  if (command === "draft") {
    const rawPrompt = positionals.slice(1).join(" ").trim();
    if (!rawPrompt) throw new Error('draft 命令需要提供视频提示词，例如: draft "..."');
    const { prompt, refs } = enrichWithProjectContext(baseDir, values, rawPrompt);
    const resolution = values.resolution || "360p";
    const durationSec = Number.parseInt(values.duration ?? "5", 10);
    const ratio = values.ratio || "16:9";
    validateVideoOptions({ resolution, duration: durationSec, ratio, refs });
    const outputPath = values.out || buildDefaultOutputPath(paths.outputs.drafts, "draft", "mp4");
    const preflight = runPreflightChecks({
      command: "draft",
      prompt,
      rawPrompt,
      refs,
      resolution,
      project: values.project || "",
    });

    return executeWithBudget({
      paths,
      step: "draft",
      model: MODELS.video,
      estimate: estimateVideoCost(resolution, durationSec),
      outputPath,
      preflight,
      strict: values.strict,
      dryRun: values["dry-run"],
      yes: values.yes,
      io: deps.io,
      doneLabel: "视频草稿已保存",
      payload: {
        model: MODELS.video,
        prompt,
        refs,
        background: true,
        response_format: {
          type: "video",
          resolution,
          duration: `${durationSec}s`,
          aspect_ratio: ratio,
          delivery: "uri",
        },
      },
      sessionMeta: { previousInteractionId: null, prompt, refs, resolution, durationSec, ratio },
      runRequest: () => {
        console.log("正在提交异步视频草稿任务，将自动轮询直到完成...");
        return generateVideoDraft(getClient(), {
          prompt,
          refs,
          resolution,
          duration: durationSec,
          ratio,
          outputPath,
          pollOptions: pollHandlers,
        });
      },
    });
  }

  if (command === "transition") {
    const rawPrompt = positionals.slice(1).join(" ").trim();
    if (!values.start || !values.end || !rawPrompt) {
      throw new Error('transition 用法: transition --start <图A> --end <图B> "<过场描述>"');
    }
    const resolution = values.resolution || "360p";
    const durationSec = Number.parseInt(values.duration ?? "4", 10);
    const ratio = values.ratio || "16:9";
    const outputPath =
      values.out || buildDefaultOutputPath(paths.outputs.drafts, "transition", "mp4");
    const refs = [values.start, values.end];
    validateVideoOptions({ resolution, duration: durationSec, ratio, refs });
    const preflight = runPreflightChecks({
      command: "transition",
      prompt: rawPrompt,
      rawPrompt,
      refs,
      resolution,
    });

    return executeWithBudget({
      paths,
      step: "transition",
      model: MODELS.video,
      estimate: estimateVideoCost(resolution, durationSec),
      outputPath,
      preflight,
      strict: values.strict,
      dryRun: values["dry-run"],
      yes: values.yes,
      io: deps.io,
      doneLabel: "过场动画已保存",
      payload: {
        model: MODELS.video,
        startImagePath: values.start,
        endImagePath: values.end,
        prompt: rawPrompt,
        response_format: {
          type: "video",
          resolution,
          duration: `${durationSec}s`,
          aspect_ratio: ratio,
          delivery: "uri",
        },
      },
      sessionMeta: {
        previousInteractionId: null,
        prompt: rawPrompt,
        refs,
        resolution,
        durationSec,
        ratio,
      },
      runRequest: () => {
        console.log("正在提交首尾帧过场动画任务...");
        return generateTransition(getClient(), {
          startImagePath: values.start,
          endImagePath: values.end,
          prompt: rawPrompt,
          resolution,
          duration: durationSec,
          ratio,
          outputPath,
          pollOptions: pollHandlers,
        });
      },
    });
  }

  if (command === "edit") {
    const targetQuery = positionals[1];
    const prompt = positionals.slice(2).join(" ").trim();
    if (!targetQuery || !prompt) {
      throw new Error('edit 命令用法: edit <interactionId或前缀> "修改指令"');
    }
    const parent = findSessionById(paths.workspace.sessions, targetQuery);
    const parentId = parent?.interactionId || targetQuery;
    const resolution = values.resolution || parent?.resolution || "360p";
    const durationSec =
      values.duration !== undefined ? Number.parseInt(values.duration, 10) : parent?.durationSec || 5;
    const ratio = values.ratio || parent?.ratio || "16:9";
    validateVideoOptions({ resolution, duration: durationSec, ratio, refs: values.ref });
    const outputPath = values.out || buildDefaultOutputPath(paths.outputs.edits, "edit", "mp4");
    const preflight = runPreflightChecks({
      command: "edit",
      prompt,
      rawPrompt: prompt,
      refs: values.ref,
      resolution,
    });

    return executeWithBudget({
      paths,
      step: "edit",
      model: MODELS.video,
      estimate: estimateVideoCost(resolution, durationSec),
      outputPath,
      preflight,
      strict: values.strict,
      dryRun: values["dry-run"],
      yes: values.yes,
      io: deps.io,
      doneLabel: "修改版视频已保存",
      payload: {
        model: MODELS.video,
        previous_interaction_id: parentId,
        prompt,
        refs: values.ref,
        response_format: {
          type: "video",
          resolution,
          duration: `${durationSec}s`,
          aspect_ratio: ratio,
          delivery: "uri",
        },
      },
      sessionMeta: {
        previousInteractionId: parentId,
        prompt,
        refs: values.ref,
        resolution,
        durationSec,
        ratio,
      },
      runRequest: () => {
        console.log(`正在基于 ${parentId} 提交对话修改任务...`);
        return editVideo(getClient(), {
          previousInteractionId: parentId,
          prompt,
          refs: values.ref,
          resolution,
          duration: durationSec,
          ratio,
          outputPath,
          pollOptions: pollHandlers,
        });
      },
    });
  }

  if (command === "extend") {
    const targetQuery = positionals[1];
    const prompt = positionals.slice(2).join(" ").trim();
    if (!targetQuery || !prompt) {
      throw new Error('extend 命令用法: extend <interactionId或前缀> "续写内容"');
    }
    const parent = findSessionById(paths.workspace.sessions, targetQuery);
    const parentId = parent?.interactionId || targetQuery;
    const resolution = values.resolution || parent?.resolution || "360p";
    const durationSec = Number.parseInt(values.duration ?? "5", 10);
    const ratio = values.ratio || parent?.ratio || "16:9";
    validateVideoOptions({ resolution, duration: durationSec, ratio, refs: [] });
    const outputPath = values.out || buildDefaultOutputPath(paths.outputs.edits, "extend", "mp4");
    const preflight = runPreflightChecks({
      command: "extend",
      prompt,
      rawPrompt: prompt,
      refs: [],
      resolution,
    });

    return executeWithBudget({
      paths,
      step: "extend",
      model: MODELS.video,
      estimate: estimateVideoCost(resolution, durationSec),
      outputPath,
      preflight,
      strict: values.strict,
      dryRun: values["dry-run"],
      yes: values.yes,
      io: deps.io,
      doneLabel: "续写镜头已保存",
      payload: {
        model: MODELS.video,
        previous_interaction_id: parentId,
        prompt,
        response_format: {
          type: "video",
          resolution,
          duration: `${durationSec}s`,
          aspect_ratio: ratio,
          delivery: "uri",
        },
      },
      sessionMeta: {
        previousInteractionId: parentId,
        prompt,
        resolution,
        durationSec,
        ratio,
      },
      runRequest: () => {
        console.log(`正在基于 ${parentId} 续写 ${durationSec}s 镜头...`);
        return extendVideo(getClient(), {
          previousInteractionId: parentId,
          prompt,
          resolution,
          duration: durationSec,
          ratio,
          outputPath,
          pollOptions: pollHandlers,
        });
      },
    });
  }

  if (command === "upscale") {
    const targetQuery = positionals[1];
    if (!targetQuery) {
      throw new Error("upscale 命令用法: upscale <interactionId或前缀> [--resolution 1080p|720p|4k]");
    }
    const parent = findSessionById(paths.workspace.sessions, targetQuery);
    const parentId = parent?.interactionId || targetQuery;
    const targetResolution = values.resolution || "1080p";
    const durationSec =
      values.duration !== undefined ? Number.parseInt(values.duration, 10) : parent?.durationSec || 5;
    validateUpscaleTransition(parent?.resolution, targetResolution);
    const outputPath =
      values.out || buildDefaultOutputPath(paths.outputs.finals, `final-${targetResolution}`, "mp4");

    return executeWithBudget({
      paths,
      step: "upscale",
      model: MODELS.video,
      estimate: estimateVideoCost(targetResolution, durationSec),
      outputPath,
      dryRun: values["dry-run"],
      yes: values.yes,
      io: deps.io,
      doneLabel: "高清成片已保存",
      payload: {
        model: MODELS.video,
        previous_interaction_id: parentId,
        sourceResolution: parent?.resolution || "unknown",
        input: `Upscale and re-render this exact video at ${targetResolution}, preserving the exact motion, framing, subject details, lighting, and audio.`,
        response_format: { type: "video", resolution: targetResolution, delivery: "uri" },
      },
      sessionMeta: {
        previousInteractionId: parentId,
        resolution: targetResolution,
        durationSec,
        ratio: parent?.ratio || values.ratio || "16:9",
      },
      runRequest: () => {
        console.log(`正在将 ${parentId} 升格导出为 ${targetResolution}...`);
        return upscaleVideo(getClient(), {
          previousInteractionId: parentId,
          sourceResolution: parent?.resolution,
          targetResolution,
          outputPath,
          pollOptions: pollHandlers,
        });
      },
    });
  }

  throw new Error(`未知命令 "${command}"，运行 --help 查看可用命令。`);
}

function isMainModule() {
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  runCli().catch((err) => {
    console.error(`\n[错误] ${err.message}`);
    process.exitCode = 1;
  });
}
