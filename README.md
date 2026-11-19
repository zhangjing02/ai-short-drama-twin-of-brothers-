# AI Short Film 工作流实验台

基于官方 `@google/genai` SDK 与项目内置 `ffmpeg-static` 搭建的短片生产 CLI，串接 **Gemini 文本拆镜**、**Nano Banana 2.1（生图与 3D 资产定妆）** 与 **Gemini Omni 1.2 Flash（视频起草、过场动画、对话精修、高清导出）**，遵循 **“基础资产锁定 → 剧本拆镜 → 360p 起草 → 对话微调 → 1080p 导出 → 本地合成”** 流程控制生成质量与费用。

## 环境准备（换机同步三步启动）

1. **Node.js >= 24.0.0**（已验证 `v24.18.0`）。
2. **安装依赖**：`npm install`（如遇网络环境下载 `ffmpeg-static` 二进制较慢，可先执行 `FFMPEG_BINARIES_URL=https://registry.npmmirror.com/-/binary/ffmpeg-static npm install`）。
3. **配置密钥与代理**：`cp .env.example .env`，在 `.env` 中填入你的 Paid Tier `GEMINI_API_KEY`（`.env` 已被 `.gitignore` 严格忽略，不会提交到仓库）；网络代理默认自动解析系统代理，也可在 `.env` 设置 `HTTPS_PROXY`。

## 完整命令流程

```bash
# 1. 初始化故事项目与资产圣经 (0 费用)
npm run film -- project init datang-shuanglong

# 2. 用剧本/大纲自动拆出结构化分镜 JSON 并同步资产至 bible.json
npm run film -- storyboard projects/datang-shuanglong/story.txt --project datang-shuanglong

# 3. 为地图 / 战役布局 / 人物 3D 三视图生成 2K 资产图并自动回填圣经引用
npm run film -- asset datang-shuanglong --type character --id kou_zhong --size 2K

# 4. 带着角色与场景连续性锚点起草 360p 镜头视频
npm run film -- draft "镜头推近，寇仲拔刀凝视雨夜码头" --project datang-shuanglong --char kou_zhong --scene yangzhou_canal_night --duration 5

# 5. 多轮对话精修 (360p) / 镜头延展 (3-10s) / 首尾帧过场动画 (3-10s)
npm run film -- edit <interactionId前缀> "调整为暖色火光逆光，雨水更密集"
npm run film -- extend <interactionId前缀> "镜头继续向后拉远露出整条长街" --duration 4
npm run film -- transition --start frameA.jpg --end frameB.jpg "沙盘城市缓缓化为实景洛阳城楼" --duration 4

# 6. 定稿升格导出 (360p -> 1080p，或 720p -> 4k)
npm run film -- upscale <interactionId前缀> --resolution 1080p

# 7. 本地抽帧与带转场拼接成片 (0 API 费用)
npm run film -- extract-frame outputs/finals/shot1.mp4 --pos last
npm run film -- stitch shot1.mp4 shot2.mp4 --transition dissolve --transition-duration 0.5 --out final_film.mp4

# 8. 查看本地账本花费与版本链路 (0 费用)
npm run film -- status [--id <interactionId前缀>]

# 9. 启动交互式 3D 军事地形沙盘 (Three.js 本地服务，支持自由旋转/俯冲/机位导出 PNG)
npm run sandtable
```

## 内置防护与规范

* **预算确认**：所有调用 API 的命令默认先输出预估费用并等待 `y` 确认（可加 `--dry-run` 零费用预览完整 Payload，或 `--yes` 跳过交互）。
* **单步超分校验**：拦截 `360p -> 4k` 等服务端不支持的单步跃迁；`transition` 与 `extend` 自动校验 `3..10s` 时长约束。
* **导演规范 Skill**：项目专属规则沉淀于 [.agents/skills/short-film-director/SKILL.md](file:///Users/apple/Desktop/ai-short-film/.agents/skills/short-film-director/SKILL.md)。
