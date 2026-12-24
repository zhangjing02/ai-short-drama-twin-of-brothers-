---
name: short-film-director
description: >-
  AI 短片导演、剧本分镜拆解与连续性资产管理指南。在撰写或拆解故事脚本、设计人物 3D 造型三视图、
  还原历史舆图与战役布局、编排过场转场动画、或调用本项目 CLI 生产分镜与合成成片时启用。
---

# AI Short Film 导演与资产连续性手册

本规范吸收了开源 AI 影视工作流（如 `project-montage`、`character-continuity-skill`、`StoryGen-Atelier`、`ai-cinematic-pipeline`）的核心实践，并贴合本项目的 `Nano Banana 2.1` + `Gemini Omni 1.2 Flash` + `ffmpeg` 工具链。

---

## 一、生产铁律（先筑基，后拍片）

1. **严禁未建资产直接硬拍长片段**：
   任何故事必须按 **“世界观设定与地理舆图 → 场景/战阵元素布局 → 人物 3D 造型定妆（三视图） → 分镜脚本表 → 360p 试错起草 → 对话精修 → 1080p 导出 → 本地合成”** 推进。
2. **先低后高控制成本**：
   所有动态画面默认先跑 `360p`（`draft` / `edit` / `transition`），用最小消耗验证动作、构图、人物一致性和口型；确认锁定后再 `upscale` 到 `1080p`（或先 `720p` 再升 `4k`）。
3. **每次修改先定调 `bible.json`**：
   角色外貌、武器、时代制式一旦确定，必须把定妆图路径和 `promptAnchor`（固定外貌锚点词）写入 `projects/<name>/bible.json`，后续出镜禁止临时换描述。

---

## 二、三大前期基础资产建造标准

### 1. 历史地理舆图还原 (`maps`)
* **精准锚点**：明确标注朝代/年份、核心山川水系（如长江、淮水、洛水、黄河）、关隘城池相对方位（如扬州、江都、洛阳、长安、瓦岗寨）以及行军路线/势力边界。
* **绘图提示词要点**（配合 `Nano Banana 2.1` 16:9 / 2K-4K）：
  * 区分用途：**鸟瞰地形沙盘（3D topographic war-table map）** 还是 **古风绢本堪舆图（ink & mineral pigment historical scroll map）**；
  * 用 `--thinking high` 让 `Nano Banana 2.1` 严密推理空间方位与地名排版；如有准确地名标注需求，明确写明文字内容与位置。

### 2. 战役与场景元素布局 (`scenes` / `battles`)
* **先搭布景，再放角色**：将战争/大场面拆成可控视觉要素：
  * **地形地貌**：城墙制式（夯土包砖、女墙垛口、护城河）、关隘峡谷、营寨栅栏、水域战船；
  * **兵种与器物**：明确时代甲胄形制（如隋末唐初明光铠、两裆铠、玄甲、步兵长槊、横刀、复合弓、投石机、旗帜纹章配色），避免混入清代或西式奇幻盔甲；
  * **空间机位布局**：定义前景（Foreground）、中景交锋带（Midground）、远景烟尘与天光（Background / Sky），统一镜头主光源色温。

### 3. 人物造型刻画：先 2D 定妆，后 3D 三视图 (`characters`)
* **两阶段定妆流程**：
  1. **2D 写实电影人设（`--mode 2d`）**：先以 `Nano Banana 2.1`（`--size 1K` 或 `2K`，`--ratio 3:4`）出单人写实定妆照，核查“是否人如其貌”（年龄骨相、眼神气场、服饰形制、随身兵器是否贴合原著）。满意后写入 `referenceImages2d`。
  2. **3D 资产三视图（`--mode 3d`）**：2D 造型验收通过后，再带上该 2D 定妆图作参考（CLI 会自动注入 `referenceImages2d`），生成正面、3/4 侧面、背面全身 + 面部特写 + 兵器材质标尺的中性光三视图，写入 `referenceImages`。
  3. 后续所有分镜生成时，通过 `--project <name> --char <id>` 自动注入定妆图与锚点词（`Omni 1.2 Flash` 单次视频最多支持 6 张参考图，推荐 1–2 张主角定妆图 + 1 张当前场景空镜图）。

---

## 三、分镜提示词与过场转场写法

### 1. 视频镜头公式（3–15 秒）
每个镜头提示词建议控制为 **40–90 词具体可拍画面**（避免抽象形容词），按结构组织：
> `[景别与机位] + [主体与外貌动作] + [环境物理细节（风/尘/火光/水波）] + [运镜轨迹（如 slow dolly-in / sweeping aerial pan）] + [光影与色调] + [原生音效/环境声/台词]`

### 2. 四种常用过场方式
* **首尾帧 AI 过场 (`transition`)**：用于“地图沙盘推近变实景城池”、“白昼转入夜战”、“人物眼神切入回忆”（3–10 秒）。
* **尾帧接续 (`extract-frame` → 下一镜 `--ref`)**：用于同一场戏内连续动作切换机位（正反打、近景切全景），用 `extract-frame --pos last` 抽上一镜最后一帧作下一镜锚点。
* **长镜头延展 (`extend`)**：单个复杂动作或连续跟拍超过 15 秒时使用（单次 +3~10 秒，上限 30 秒）。
* **后期剪辑转场 (`stitch`)**：硬切（动作戏节奏）、`fade`（黑场转幕）、`dissolve`（时空跨越抒情）。

---

## 四、CLI 协同命令速查

```bash
# 初始化项目与圣经模板
npm run film -- project init <projectName>

# 依据故事大纲拆出结构化分镜 JSON
npm run film -- storyboard projects/<name>/story.txt --project <name>

# 为 bible.json 中的地图/角色(先2D后3D)/场景生成参考定妆资产图
npm run film -- asset <projectName> --type character --id kou_zhong --mode 2d --size 1K
npm run film -- asset <projectName> --type character --id kou_zhong --mode 3d --size 2K

# 携带项目锚点与定妆图生成 360p 镜头草稿
npm run film -- draft "<镜头动作>" --project <name> --char kouzhong --scene yangzhou_street --duration 5

# 首尾帧过场动画 (3-10s)
npm run film -- transition --start frameA.jpg --end frameB.jpg "<过场描述>" --duration 4

# 抽尾帧 / 带转场拼接成片 (0 API 费用)
npm run film -- extract-frame outputs/finals/shot1.mp4 --pos last
npm run film -- stitch shot1.mp4 shot2.mp4 --transition dissolve --out final.mp4

# 提示词模板查看 & 零费用防呆预检
npm run film -- templates walk
npm run film -- preflight draft "walking down street" --project datang-shuanglong --char kou_zhong --strict

# 独立 3.8 TTS 双人配音试听 & 自定义声线重混 (Audio-First)
node scripts/tts-audition.mjs --remix-alias xu_ziling --base-voice Enceladus --display-name "Xu Ziling" --voice-prompt "..." --save-sample outputs/short-drama/demo/xu-preview.wav
node scripts/tts-audition.mjs gemini-3.8-flash-tts outputs/short-drama/demo/tts.wav --script projects/datang-shuanglong/shorts/shuanglong-zhizhi/zhizhi-colloquial-v3.json --kou-voice Fenrir --xu-voice xu_ziling
```

---

## 五、防呆红线与声音先行守则（实踩复盘）

1. **投拍前必须过 `preflight`**：凡涉及 `--project` 注入人物全身持械图（如出鞘重刀）去拍日常闲逛/茶馆戏，务必先经 `preflight --strict` 检查；命中 `weapon-pose-mismatch` 时，必须先用 `templates keyframe` 生成收刀入鞘关键帧，再配纯脸部裁切图锚定骨相，严禁直接混用持刀立绘开拍。
2. **明确口型或环境音策略**：`draft`/`extend` 提示词必须显式二选一——要嘛指定 `Ambient audio only, NO dialogue` 留静默街景后配独立 TTS，要嘛用引号写清说话人与简短中文台词让模型生成自然口型；禁止留空任由模型自发乱配播音腔。
3. **同景连续优先原镜 `extend`**：室内或同光影连戏禁止拼入另一时段参考图（防“白天进门、室内天黑”）。
4. **独立配音使用 `gemini-3.8-flash-tts`**：通过 `scripts/tts-audition.mjs` 走 Interactions API `speech_metadata` 分轨生成标准 RIFF WAV 音频，禁止在正文里硬写 `KouZhong:` 前缀以免照读；自定义重混声线 ID 统一沉淀于 `projects/datang-shuanglong/voices.json`（可通过 `--kou-voice` / `--xu-voice` 传入别名自动解析），并全部优先走 `GEMINI_FREE_API_KEY`。
