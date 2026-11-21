import path from "node:path";

/**
 * Standardized director shot prompt templates (drama-skills / visual-skills inspired).
 * Designed to put staging, camera geometry, lighting lock, and audio/mouth policy ahead of adjectives.
 */
export const PROMPT_TEMPLATES = Object.freeze({
  walk: {
    id: "walk",
    title: "长街漫步对谈模板（Walk & Talk）",
    recommendedDurationSec: 10,
    recommendedResolution: "360p",
    notes: "若主角定妆照带出鞘武器，务必先用 keyframe 或脸部裁切作 --ref，禁止直接混入全身持刀图。",
    template:
      "Start from reference 1 keyframe while keeping faces exactly matching the face references. Smooth unbroken 35mm backward-tracking medium two-shot at steady walking speed down [长街/场景] under [固定光影，如 soft overcast cloudy daylight]. [左角色] keeps weapons fully SHEATHED at hip (never drawn) and performs varied natural habits ([挠头/抱胸/摸鼻]); [右角色] walks calmly beside him. Market stalls, banners, and cobblestones continuously glide and recede backward behind them every second. [音轨与口型二选一: Either '<角色> speaks in Mandarin with clearly visible lip movement saying: \"<台词>\"' OR 'Mouths closed; ambient footsteps only — STRICTLY NO spoken dialogue'].",
  },
  dialogue: {
    id: "dialogue",
    title: "室内同桌固定机位对谈模板（Single-Take Dialogue）",
    recommendedDurationSec: 10,
    recommendedResolution: "360p",
    notes: "避免跨屋/变天穿帮：优先基于白昼或夜色落座首镜做同空间 extend，不复用不同时间段的旧剧照。",
    template:
      "Static 35mm medium two-shot inside the exact same [白昼/夜晚室内名称], keeping identical [室外透光或油盏灯火] with zero scene cuts or time-of-day shift. [左角色] sits on the left and [右角色] on the right across a weathered wooden table holding [茶壶/陶瓷油盏/陶碗]. Maintain strict facial consistency; [说话方] speaks naturally with subtle hand gestures and measured lip motion while [倾听方] reacts with restrained eye movement and subtle head nods. Realistic room tone and cup clinks.",
  },
  keyframe: {
    id: "keyframe",
    title: "改妆与收械桥接关键帧模板（Nano Banana 2.1 Bridge）",
    recommendedDurationSec: null,
    recommendedResolution: "2K",
    notes: "先花 ~$0.05 锁定正确的手持姿势/收刀入鞘/环境光照静态帧，再用该关键帧 + 脸部特写图进 Omni 视频。",
    template:
      "Authentic 35mm live-action Chinese historical cinema still, 16:9 medium two-shot matching the exact faces and costumes from the reference portraits. Weapons MUST be fully sheathed in scabbards at hip (NOT drawn, NOT held in hand); both hands relaxed with [自然起手姿势，如 rubbing back of head / resting on sash]. Set in [具体朝代建筑街道或茶肆], under [统一天光], strictly NO modern buckles, NO glass kerosene lanterns, NO anime styling.",
  },
  action: {
    id: "action",
    title: "动态动作与过场调度模板（Choreography Staging）",
    recommendedDurationSec: 6,
    recommendedResolution: "360p",
    notes: "先确立景别、轴线与物理发力点，避免抽象玄幻词汇导致肢体变形。",
    template:
      "35mm cinema [景别: medium wide / low-angle close-up], [相机运动: steady lateral dolly / slow push-in] following [角色] across [具体地形]. Crisp physical choreography: weight shifts onto lead foot, hemp cloak and hair react dynamically to wind and motion blur, weapon curve and grip match reference strictly. Diffused atmospheric lighting with subtle dust particles and natural foley sound effects (blade whoosh, gravel crunch) — NO music.",
  },
});

const DRAWN_WEAPON_REF_HINTS = [
  /kou_zhong-2d-2026-11-19T14-34-35/i,
  /song_que/i,
];

const DRAWN_WEAPON_CONTEXT_RE = /\b(holding his drawn|drawn curved|broadsword slanted|unsheathed|drawn blade|drawn saber)\b/i;
const CASUAL_WALK_SIT_RE = /\b(walk|walking|stroll|stride|market|street|teahouse|tavern|sit|sitting|sheathed|never draws)\b/i;
const ACTIVE_COMBAT_DRAW_RE = /\b(draw|draws|drawing|slash|swing|duel|combat|fight|attack|strike|parry)\b/i;

const DAYLIGHT_RE = /\b(daylight|overcast|cloudy day|morning light|noon|sunlight|daytime)\b/i;
const NIGHT_RE = /\b(midnight|moonlight|pitch[- ]dark|nighttime)\b|\bat night\b/i;
const INTENTIONAL_TIME_SHIFT_RE = /\b(day[- ]to[- ]night|sunset to night|turns? dark|transition from day)\b/i;

const WALK_MOTION_RE = /\b(walk|walking|stroll|strolling|stride|striding)\b/i;
const BACKGROUND_PARALLAX_RE = /\b(recede|receding|glide backward|tracking|dolly|parallax|move backward|moving behind|past stalls)\b/i;

const EXPLICIT_SILENT_AUDIO_RE = /\b(ambient audio only|no spoken dialogue|no dialogue|strictly no dialogue|no speech|mouths? closed|muted)\b/i;
const EXPLICIT_SPEECH_RE = /("[^"]{2,}"|'[^']{2,}'|「[^」]{2,}」|『[^』]{2,}』|\bspeaks?\b|\bsaying\s*:|\bsays\s*:|\blip movement\b|\btalks?\b)/i;

/**
 * Run zero-cost local preflight consistency & anti-pitfall checks before invoking image/video APIs.
 */
export function runPreflightChecks({
  command = "draft",
  prompt = "",
  rawPrompt = prompt,
  refs = [],
  resolution = "360p",
  project = "",
} = {}) {
  const warnings = [];
  const cleanRaw = String(rawPrompt || "");
  const cleanFull = String(prompt || cleanRaw);
  const refList = Array.isArray(refs) ? refs : [];
  const refBasenames = refList.map((r) => path.basename(String(r)));

  const isVideoCommand = ["draft", "edit", "transition", "extend"].includes(command);

  // 1. 持械锚点与闲逛/日常戏冲突检测
  const hasDrawnRef =
    refList.some((r) => DRAWN_WEAPON_REF_HINTS.some((re) => re.test(String(r)))) ||
    DRAWN_WEAPON_CONTEXT_RE.test(cleanFull);
  if (
    hasDrawnRef &&
    CASUAL_WALK_SIT_RE.test(cleanRaw) &&
    !ACTIVE_COMBAT_DRAW_RE.test(cleanRaw)
  ) {
    warnings.push({
      code: "weapon-pose-mismatch",
      severity: "high",
      title: "持械参考图与日常行走/坐谈镜头冲突",
      detail: `参考上下文/图片 (${refBasenames.join(", ") || "promptAnchor"}) 含出鞘持刀姿态，但当前镜头描写街头步行或室内闲谈且未指定拔刀，模型大概率会照搬“举刀逛街”。`,
      fix: "先用 `image` 生成刀入鞘关键帧（templates keyframe），或改传入裁切后的纯脸部肖像作 --ref，避免直接注入持刀原图。",
    });
  }

  // 2. 昼夜光影自相矛盾检测
  const hasDay = DAYLIGHT_RE.test(cleanFull);
  const hasNight = NIGHT_RE.test(cleanFull);
  if (hasDay && hasNight && !INTENTIONAL_TIME_SHIFT_RE.test(cleanRaw)) {
    warnings.push({
      code: "daylight-night-conflict",
      severity: "high",
      title: "昼夜光影锚点自相矛盾",
      detail: "完整提示词中同时出现白昼（daylight/overcast）与夜晚（night/moonlight）描述，极易造成镜头衔接时突然天黑。",
      fix: "统一整场戏的天气天光词，或显式说明是 day-to-night 转场；同一室内连戏优先基于上镜直接 extend。",
    });
  }

  // 3. 长街步行背景停滞风险检测
  if (isVideoCommand && WALK_MOTION_RE.test(cleanRaw) && !BACKGROUND_PARALLAX_RE.test(cleanRaw)) {
    warnings.push({
      code: "walk-background-stagnation",
      severity: "warn",
      title: "步行镜头缺少背景后退与跟踪约束",
      detail: "提示词包含 walking/stroll，但未明确写明倒退跟拍（backward-tracking）与街道向后延展（recede backward），易出现原地踏步。",
      fix: "参考 `templates walk` 补全 `backward-tracking dolly shot` 与 `street stalls recede backward continuously`。",
    });
  }

  // 4. 口型与自带音频意图未锁定检测
  if (
    ["draft", "extend", "edit"].includes(command) &&
    !EXPLICIT_SILENT_AUDIO_RE.test(cleanRaw) &&
    !EXPLICIT_SPEECH_RE.test(cleanRaw)
  ) {
    warnings.push({
      code: "lipsync-audio-ambiguity",
      severity: "warn",
      title: "未锁定音轨与口型策略",
      detail: "未写明是仅保留环境底噪（Ambient audio only / NO dialogue）还是明确指定哪位角色念哪段台词。",
      fix: "后期配音请显式加 `Ambient audio only, NO dialogue`；若需演出口型，写明角色与双引号内的简短台词。",
    });
  }

  // 5. 缺少任何视觉锚点提醒
  if (command === "draft" && !project && refList.length === 0) {
    warnings.push({
      code: "missing-anchor-refs",
      severity: "warn",
      title: "未传入项目上下文或任何参考图",
      detail: "无 --project 与 --ref 时人物脸型与服饰无法跨镜头复用。",
      fix: "建议加上 `--project <name> --char <id>` 或 `--ref <keyframe.jpg>`。",
    });
  }

  // 6. 草稿直接使用高分辨率成本警报
  if (isVideoCommand && (resolution === "1080p" || resolution === "4k")) {
    warnings.push({
      code: "high-res-draft-cost",
      severity: "warn",
      title: `草稿阶段直接请求 ${resolution} 高耗能规格`,
      detail: `${resolution} 单秒输出 token 数是 360p 的 4.5~9 倍，一旦动作或脸型需重拍会浪费高额额度。`,
      fix: "先用默认 360p 验证动作与口型稳定，确认后再对满意镜头执行 `upscale`。",
    });
  }

  return {
    warnings,
    hasHighRisk: warnings.some((w) => w.severity === "high"),
  };
}

/**
 * Format template list or a single template into readable console instructions.
 */
export function formatTemplateGuide(templateId = "") {
  if (templateId) {
    const key = String(templateId).trim().toLowerCase();
    const tpl = PROMPT_TEMPLATES[key];
    if (!tpl) {
      throw new Error(`未知模板 "${templateId}"，可选: ${Object.keys(PROMPT_TEMPLATES).join(", ")}`);
    }
    return [
      `[${tpl.id}] ${tpl.title}`,
      `建议规格: ${tpl.recommendedResolution}${tpl.recommendedDurationSec ? ` / ${tpl.recommendedDurationSec}s` : ""}`,
      `防坑说明: ${tpl.notes}`,
      `标准模板:\n  ${tpl.template}`,
    ].join("\n");
  }

  return Object.values(PROMPT_TEMPLATES)
    .map(
      (tpl) =>
        `[${tpl.id}] ${tpl.title} (${tpl.recommendedResolution}${tpl.recommendedDurationSec ? ` / ${tpl.recommendedDurationSec}s` : ""})\n  要点: ${tpl.notes}\n  模板: ${tpl.template}`
    )
    .join("\n\n");
}

/**
 * Format preflight check findings for CLI terminal output.
 */
export function formatPreflightReport(result) {
  if (!result || !result.warnings.length) {
    return "[防呆预检] 通过（未发现冲突项）";
  }
  const lines = [`[防呆预检] 发现 ${result.warnings.length} 项注意事项:`];
  for (const w of result.warnings) {
    const tag = w.severity === "high" ? "高危冲突" : "提醒";
    lines.push(`  - [${tag}:${w.code}] ${w.title}`);
    lines.push(`    原因: ${w.detail}`);
    lines.push(`    建议: ${w.fix}`);
  }
  return lines.join("\n");
}
