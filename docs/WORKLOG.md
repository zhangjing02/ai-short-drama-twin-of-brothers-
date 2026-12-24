# 工作记录文档 (WORKLOG)

* **日期**: 2026-11-18
* **任务阶段**:
  1. 完成第一阶段基础 CLI 搭建与端到端真实验证（累计估算花费 `$0.4854`）。
  2. 完成 GitHub AI 影视工作流调研并武装全套前期制作与后期剪辑工具，同步建好《大唐双龙传》前期基础资产底座。

## 第二阶段：工具链武装升级清单

1. **安装内置 `ffmpeg-static` (`^5.3.0`)**
   * 通过 `FFMPEG_BINARIES_URL=https://registry.npmmirror.com/-/binary/ffmpeg-static` 安装至项目本地 `node_modules`，避免破坏用户全局 Homebrew 路径。
   * 新增 [media.js](file:///Users/apple/Desktop/ai-short-film/src/media.js)：实现 `probeVideo`、`extractFrame`（首/尾帧抽取）及 `stitchVideos`（多镜头自动统一分辨率/帧率/48kHz 立体声，支持硬切与 `xfade` + `acrossfade` 交叉转场合成）。
2. **项目圣经与资产连续性系统（[bible.js](file:///Users/apple/Desktop/ai-short-film/src/bible.js)）**
   * 管理 `projects/<name>/bible.json`（涵盖 `maps` 地理舆图、`scenes` 战阵/场景布局、`characters` 人物 3D 造型）。
   * 实现 `buildContinuityContext`，使 `image` / `draft` 支持 `--project` / `--char` / `--scene` / `--map` 自动注入外观锚点词与定妆图。
   * 实现 CLI `asset` 命令：生成圣经资产图后自动将相对路径回填写入 `bible.json`。
3. **剧本拆镜与预算引擎（[storyboard.js](file:///Users/apple/Desktop/ai-short-film/src/storyboard.js)）**
   * 使用 `gemini-3.6-flash` + JSON Schema (`responseJsonSchema`) 将故事拆解为结构化角色/地图/场景定义与分镜表，输出整片全流程预估预算，并支持一键并入 `bible.json`。
4. **过场动画与镜头延展（[client.js](file:///Users/apple/Desktop/ai-short-film/src/client.js) / [cli.js](file:///Users/apple/Desktop/ai-short-film/src/cli.js)）**
   * 补全 `generateTransition`（首尾帧 3–10s 插值过场）与 `extendVideo`（基于 `previous_interaction_id` 续写 3–10s），并统一抽取 `executeVideoInteraction` 公共逻辑。
5. **专属导演 Skill 与《大唐双龙传》起步骨架**
   * 写入 [.agents/skills/short-film-director/SKILL.md](file:///Users/apple/Desktop/ai-short-film/.agents/skills/short-film-director/SKILL.md)。
   * 初始化 [projects/datang-shuanglong/bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json) 与 [projects/datang-shuanglong/README.md](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/README.md)，预置隋末中原与洛阳沙盘舆图、扬州运河夜色/洛阳冷兵器战阵布局，以及寇仲、徐子陵 3D 三视图造型圣经。

## 第三阶段（2026-11-19）：《大唐双龙传》写实电影 CG 与 2D 先行资产档案建立

1. **CLI `--mode 2d|3d` 支持**（[cli.js](file:///Users/apple/Desktop/ai-short-film/src/cli.js)、[bible.js](file:///Users/apple/Desktop/ai-short-film/src/bible.js)）
   * 新增 `--mode 2d` 与 `--mode 3d` 模式：角色先出 `3:4` 写实电影 2D 定妆照并记录到 `referenceImages2d`；后续切到 `--mode 3d` 时会自动继承 `referenceImages2d` 作为参考图，确保 2D 转 3D 人脸与服饰零漂移。
2. **完成历史地理与原著人物外貌/兵器考据，更新 [projects/datang-shuanglong/bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json)**
   * 总基调锁定为**写实电影级 CG（Live-action photorealistic historical Chinese wuxia cinema CGI）**。
   * `maps` 补充 `suimo_grand_map_2d`（2D 古风绢本历史舆图）与 `suimo_sandtable_3d`（3D 军事地形沙盘），涵盖 617–618 年真实割据势力与小说飞马牧场、江都、宋阀等重点。
   * `characters` 依据黄易原著扩充至 24 位主要人物（含双龙、正道红颜、魔门两派六道、三大宗师、门阀皇室与割据群雄），精准刻画外貌特征、服饰材质与专属兵器（如婠婠白衣赤足+天魔缎带/双斩、徐子陵空手九字真言、宇文化及高瘦古挫、毕玄月泉矛等；暂按原著三大宗师“散人宁道奇”对应“五行散人”待用户确认）。

3. **升级交互式 3D 军事地形沙盘（Three.js WebGL）与“天刀宋缺”重绘**
   * 新增 [sandtable-server.js](file:///Users/apple/Desktop/ai-short-film/src/sandtable-server.js)、[web/sandtable/](file:///Users/apple/Desktop/ai-short-film/web/sandtable/index.html) 及 [sandtable-data.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/sandtable-data.json)，实现大尺度隋末 3D 地形沙盘（覆盖横断山、秦岭、太行、大巴山/神农架、川蜀盆地、关中平原、黄河/长江/运河等水系、14 座关隘城池模型及 4 条战役推演线），支持 360° 自由旋转、滚轮俯冲查看微缩城防细节、点击弹出历史与原著双线情报、预设机位飞跃及一键导出纯净 3D 机位底图保存至 `projects/datang-shuanglong/maps/`。
   * 依据原著卷二十六修正 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json) 宋缺设定并完成两轮迭代：初版纠偏胡须重甲与直剑问题（`characters/song_que-2d-2026-11-19T02-42-34.jpg`）；第二轮采纳导演审片反馈，剔除“半拔刀摆拍”与偏儒雅的文士词汇，强化“冷酷狂傲、隐带煞气的南霸天刀尊”锐利骨相、利落收腕武袍与“长刀完全归鞘、双手负后回眸压迫感”，重绘定稿 `characters/song_que-2d-2026-11-19T03-13-32.jpg` 并通过审片。
4. **2D 历史舆图局部手术式微调定稿（`suimo_grand_map_2d-v3.jpg`）**
   * 基于初版 `suimo_grand_map_2d-2026-11-19T02-07-31.jpg` 进行两步高推理等级（`2K`, `thinking: high`）图生图局部修复：替换左上角现代玻璃煤油灯为隋唐陶瓷注油明火灯盏、清理全部错乱假字与陕北误标“洛水”、纠正“五陵→五岭”、将“飞马牧场”东迁至川鄂交界秦巴/神农架山谷并完整补回“河北”与“黄河”墨书题字，定稿图已更新写入 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json)。
5. **逐人物精细打磨第 1 位：寇仲三时期跨年龄/境遇演进 2D 图谱**
   * **20岁基准定稿 (`kou_zhong`)**：基于初版人脸消除现代方形皮带扣替换为古青铜玉环革带，将兵器重塑为云纹圆盘护手弯月宽背宝刀“井中月”（`characters/kou_zhong-2d-v2.jpg`）。
   * **三期同脸衍生**：以 `kou_zhong-2d-v2.jpg` 为统一人脸锚点（`--ref`），分别生成 16 岁扬州街头混混期 `kou_zhong_youth`（清瘦少年的破麻衣补丁装与码头背景，`characters/kou_zhong_youth-2d-2026-11-19T05-34-53.jpg`）及 25 岁巅峰统帅期 `kou_zhong_commander`（棱角沉毅、浅疤微沧桑、明光双镜铠+绯红披风+井中月，`characters/kou_zhong_commander-2d-2026-11-19T05-35-23.jpg`），均已写入 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json)。
6. **逐人物精细打磨第 2 位：徐子陵“市井泥腿子野性痞骨 + 仙风道骨”三时期图谱定稿**
   * 淘汰首版偏白净偶像感的远景试样（`characters/xu_ziling-2d-2026-11-19T05-51-10.jpg`），重写三阶段设定并定脸 20 岁基准图 `characters/xu_ziling-2d-2026-11-19T06-04-51.jpg`（浅麦粗砺肤质、歪襟水洗麻衣、单手插腰带散漫痞笑并存竹林清气）。
   * 以此为统一 `--ref` 人脸锚点衍生 **16岁扬州混混期** `xu_ziling_youth`（瘦骨野性乱发补丁衣，`characters/xu_ziling_youth-2d-2026-11-19T06-07-17.jpg`）与 **25岁隐士大宗师期** `xu_ziling_master`（细雨松崖青竹簪、深松青宽袍麻绳腰系、仙风道骨外象下仍留一丝散淡痞韵，`characters/xu_ziling_master-2d-2026-11-19T06-07-49.jpg`），全套已写入 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json)。
7. **全部剩余 20 位主要人物分 4 批生成、全量审片自检与收官定稿**
   * **第 1 批（宗师与核心红颜/亲友 · 5人）**：`ning_daoqi`（散人宁道奇，全身草鞋布衣）、`bi_xuan`（武尊毕玄，狼裘铜甲月泉矛）、`fu_junchuo`（傅君婥）、`shi_qingxuan`（石青璇，古竹竖箫）及 `wanwan`（婠婠，初版赤足白衣已出后**主动原地微调神态至 v2** 点出天魔圣女妖魅狡黠，`characters/wanwan-2d-v2.jpg`）。
   * **第 2 批（名门千金、才女与公子 · 5人）**：`song_yuzhi`（宋玉致）、`shang_xiufang`（尚秀芳）、`hou_xibai`（侯希白，墨梅折扇）、`shen_luoyan`（沈落雁，羽扇竹简）及 `li_xiuning`（李秀宁，**主动消除桌面背景玻璃灯罩穿帮并重绘替换为青铜高足油盏至 v2**，`characters/li_xiuning-2d-v2.jpg`）。
   * **第 3 批（魔门双尊与影子宿敌 · 4人）**：`shi_zhixuan`（邪王石之轩）、`zhu_yuyan`（阴后祝玉妍）、`yang_xuyan`（影子刺客杨虚彦）及 `yuwen_huaji`（宇文化及），均一次通过审片。
   * **第 4 批（李唐皇室与天下群雄 · 6人）**：`li_shimin`（李世民）、`li_jiancheng`（李建成）、`li_yuanji`（李元吉）、`li_mi`（李密）、`wang_shichong`（王世充）及 `dou_jiande`（窦建德，**主动移除腰间现代方形金属皮带扣并替换为暗铁圆环粗麻绳结至 v2**，`characters/dou_jiande-2d-v2.jpg`）。
   * 至此全剧圣经 `characters` 共计 28 个造型条目（覆盖 24 位原著主要人物及双龙各自 3 个时代演进形象）**2D 写实电影级定妆照已 100% 收官定稿**。
8. **采纳导演深度审片反馈，重构升级 5 位核心角色至定稿并全量同步 GitHub**
   * `ning_daoqi`（散人宁道奇）：摒弃初版枯瘦苦老农感，改为“鹤发红颜、清奇50余岁精气神”立大江苔石负手，保留干净素道袍与编织草鞋（`characters/ning_daoqi-2d-2026-11-19T07-07-05.jpg`）。
   * `bi_xuan`（武尊毕玄）：剔除屈膝下蹲动作，改用极限低角度强仰拍 + 笔直如铁塔站姿与冷冽俯视眼风，重建草原宗师窒息威压（`characters/bi_xuan-2d-2026-11-19T07-07-32.jpg`）。
   * `wanwan`（婠婠）：重构猫系媚眼、丰润红唇与轻纱微露香肩尤物身段，并保持全身夜雨青石赤足、天魔飘带与双斩不减（`characters/wanwan-2d-2026-11-19T07-08-10.jpg`）。
   * `shang_xiufang`（尚秀芳）：彻底推翻端坐高髻贵妇形象，改绘 23 岁倾城名伶清灵仙髻+桃绯叠翠蝉翼舞衣披帛立于夜水画舫栏前，并**主动二次原地擦除背后凭空悬浮琵琶穿帮至 v2**（`characters/shang_xiufang-2d-v2.jpg`）。
   * `hou_xibai`（侯希白）：改立倚石栏垂柳下、增暗竹金银织锦并精准呈现墨笔仕女折扇与眉间那一丝深情犹疑感（`characters/hou_xibai-2d-2026-11-19T07-09-23.jpg`）。
   * 同步更新 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json) 并推送 GitHub 仓库。
9. **最终拔高 `尚秀芳` 与 `侯希白` 选角格调并同步远端**
   * `shang_xiufang`：去除“小家碧玉”甜感，升级为盛唐牡丹级绝代倾城大美人——朱砂花钿、流苏金凤步摇高唐双髻、孔雀宝蓝配金丝朱红大袖长袍与流金披帛立画舫栏前（`characters/shang_xiufang-2d-2026-11-19T07-24-51.jpg`）。
   * `hou_xibai`：经查阅原著第九卷第三章《因祸得福》原文描写，彻底去除偶像化小鲜肉感，按“身型高挺笔直匀称、儒生打扮、蓄在唇上浓黑而文雅的小胡子、锐目射出温柔神色兼骄傲与不可逾越距离感、背悬细篾竹笠手摇水墨折扇”重铸；随后针对初版面部微显沧桑问题原地年轻化并强化剑眉星目英气完成定稿（`characters/hou_xibai-2d-v2.jpg`）。（累计估算总花费 `$2.2326`）。

10. **侯希白第六轮重塑：去沧桑、加英气、纠正“忠于原著”失实，定稿白衣无笠版**（累计估算总花费 `$2.4342`）
   * 原文核对（网络摘录，非原书）：「身型高挺笔直匀称，相貌英俊，头顶竹笠，却是儒生打扮……手摇折扇」；**原文无玉簪、无具体衣色**。此前提示词中的玉簪、青灰月白道袍轮廓均为我方自行设计，却标为“忠于原著”，已纠正。
   * 迭代对比（均存于 `characters/`）：
     | 版本 | 文件 | 结论 |
     |---|---|---|
     | 去沧桑加英气 | `hou_xibai-2d-2026-11-19T08-41-38.jpg` | 满意度提升，神态偏拘谨 |
     | 放松神态 | `…T08-46-06.jpg` | **脸部基准（后续 --ref 均锁此脸）** |
     | 月白暗花圆领袍+大笠 | `…T08-53-07.jpg` | 偏柔、笠过大，否决 |
     | 墨靛素袍+深色小笠 | `…T08-57-36.jpg` | 过暗、笠像官帽，否决 |
     | **纯白素面长衫、无笠、黑巾束发** | `…T09-00-51.jpg` | **导演正式定稿入档**（`referenceImages2d` 已收敛为唯一首选锚点） |
   * 设计决策（导演）：以“侯希白＝白衣、飘逸出尘”为准，**不戴竹笠**（与原文“头顶竹笠”有出入，已在 `role` 中注明）；去簪，黑巾束发；白衣素面无花纹无镶边。
   * 圣经入档对齐：将 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json) 中 `hou_xibai.referenceImages2d` 收敛为单一正式定稿 `["characters/hou_xibai-2d-2026-11-19T09-00-51.jpg"]`（保留磁盘历史稿件供溯源），并同步修订 `promptAnchor` 与 `turnaroundPrompt`，移除旧版玉簪、青灰袍与背悬竹笠描述，确保文图一致。
   * 待改进：宽袖略近道袍轮廓；“飘”主要靠下摆，可让衣袖随风；背景可压暗以突出白衣。
11. **同源双视图架构升级：`人物关系 × 造型图谱 × 剧情时间线` 交互网页交付**
   * **结构化编年史数据** [chronicle-data.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/chronicle-data.json)：按原著主线划分 **7 大时代卷**（扬州长生诀 → 东溟飞马与幽林箫声 → 竟陵少帅旗与正魔初试 → 洛阳风云与邪王归来 → 虎牢决战与天刀论道 → 塞外弯刀与成都除魔 → 玄武门定鼎与双龙归隐），涵盖 **32 位核心角色**（整合全部 28 组既有定妆图，实现寇仲/徐子陵随时间推进自动切换 16岁/20岁/25岁三期立绘；另补充傅采林、鲁妙子、商秀珣、杜伏威、跋锋寒、李渊、独孤凤、雷九指 8 位文字篆章占位配角）、**9 大阵营**、**21 桩关键事件**及 **48 条分时期演进关系边**。
   * **后端服务与安全隔离** [sandtable-server.js](file:///Users/apple/Desktop/ai-short-film/src/sandtable-server.js)：扩展 `/chronicle` 页面路由、`/api/chronicle/:project` 聚合接口及 `/projects/:project/...` 只读图片资产路由（仅限 `.jpg/.jpeg/.png/.webp` 并严格拦截目录穿越与非图片文件访问）。
   * **前端双视图互动台** [chronicle.html](file:///Users/apple/Desktop/ai-short-film/web/sandtable/chronicle.html) / [chronicle.css](file:///Users/apple/Desktop/ai-short-film/web/sandtable/chronicle.css) / [chronicle.js](file:///Users/apple/Desktop/ai-short-film/web/sandtable/chronicle.js) & [index.html](file:///Users/apple/Desktop/ai-short-film/web/sandtable/index.html) / [app.js](file:///Users/apple/Desktop/ai-short-film/web/sandtable/app.js)：实现顶部胶囊切换（`3D 军事沙盘` | `人物关系 · 时间线`）、SVG 曲线关系网+HTML 高清头像拖拽缩放、按势力与关系性质筛选、时间轴演进播放、多阶段造型对比与高清大图灯箱，以及从剧情事件直达 3D 沙盘 `?location=<id>` 的飞跃聚焦联动。
   * **验证与同步**：`npm test` 扩展至 **19 / 19 全部通过**；本机 Chrome Headless 实拍校验第 I / IV / V 卷页面布局及全部 28 张立绘 HTTP 200 渲染正常。
12. **升级三视图架构：新增《剧情事件时序图（五大类型甘特泳道）》**
   * **全剧事件泳道化扩展** [chronicle-data.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/chronicle-data.json)：新增 `eventCategories`（战役攻伐、逃亡突围、追杀暗战、比武论道、立业羁绊 5 大故事线分类），全书事件扩展至 **26 桩**，补全如“宇文化及千里追杀”、“杨虚彦暗杀织网”、“脱出江淮”等长跨度并发线，并附 `startPos`/`endPos`、`timeLabel` 与 `outcome`。
   * **服务端优化与新路由** [sandtable-server.js](file:///Users/apple/Desktop/ai-short-film/src/sandtable-server.js)：新增 `/timeline` 页面路由，并为图片静态资源开启 `Cache-Control: public, max-age=3600` 缓存，防止百个头像节点重复拉取 2K 大图造成加载卡顿。
   * **多泳道甘特时序图页面** [timeline.html](file:///Users/apple/Desktop/ai-short-film/web/sandtable/timeline.html) / [timeline.css](file:///Users/apple/Desktop/ai-short-film/web/sandtable/timeline.css) / [timeline.js](file:///Users/apple/Desktop/ai-short-film/web/sandtable/timeline.js)：实现按像素防撞宽度自适应排布（`packLaneEvents`）、可拖动“游标”扫描并发大事、事件条内直嵌按时期自动换装的人物圆形头像、人物全剧生涯轨迹连线（`#trajectory-svg`）、及与 `3D 军事沙盘`、`人物关系网` 的顶部三视图互通联动。
   * **验证与验收**：`npm test` 19/19 通过；通过 Chrome DevTools CDP 实拍验证全部 94 个内嵌头像（含 28 组写实定妆图与篆章占位）完整加载解码、`江舟血战` 与 `李渊太原` 无交叠且右侧详报/轨迹功能完好。
13. **静态化打包与 Netlify 生产部署**
   * **共用构建逻辑与静态导出** [scripts/build-web.mjs](file:///Users/apple/Desktop/ai-short-film/scripts/build-web.mjs) / [src/sandtable-server.js](file:///Users/apple/Desktop/ai-short-film/src/sandtable-server.js)：抽离共用 `buildChroniclePayload`，一键生成自足的静态站点 `dist/`（仅含 3 页 HTML/CSS/JS、最小化 Three.js 核心 3 文件、静态化 API JSON、28 张引用角色定妆图及 `_redirects`，全包约 `27MB`）。
   * **导出兼容与路由重写** [netlify.toml](file:///Users/apple/Desktop/ai-short-film/netlify.toml) / [app.js](file:///Users/apple/Desktop/ai-short-film/web/sandtable/app.js)：配置 `/chronicle`、`/timeline` 与 `/api/...` 的 200 重写规则；当 3D 沙盘底图导出处于静态托管环境（无 `/api/capture`）时自动降级触发浏览器本地下载 PNG。
   * **上线部署与核验**：部署至 Netlify 站点 `datang-shuanglong-film`（`https://datang-shuanglong-film.netlify.app`，Deploy ID `6afeca406e046563a6c6c859`）。核验确认账号团队默认开启 `account_sso_login: true`，未登录请求返回 401 Login Redirect，需登录团队账号浏览器预览或在 Netlify 控制台调整访问权限为 Public。`npm test` 全量 `20 / 20` 通过。
14. **Windows 测试兼容修复、寇仲三时期造型重塑、双龙合影制作与 Netlify 增量更新**
   * **跨平台测试修复**：修复 [test/core.test.js](../test/core.test.js) 中 `resolveProjectPaths` 硬编码 POSIX 斜杠断言，以及 [test/sandtable.test.js](../test/sandtable.test.js) 中测试 HTTP 服务器 `finally` 块遗漏 `closeAllConnections?.()` 导致 keep-alive 挂起的问题，恢复 `npm test` `20 / 20` 全绿通过。
   * **寇仲三时期定妆重铸与双龙辨识度拉升**：基于新确定的 16 岁实拍真人质感底稿（`characters/kou_zhong_youth-2d-2026-11-19T14-21-40.jpg`），消除动漫/CG 塑料感并按原著重铸“暗黑锻铁螺旋纹、明显弧曲重型弯刀井中月”，向上同脸定稿 20 岁（`characters/kou_zhong-2d-2026-11-19T14-34-35.jpg`）与 25 岁统帅版（`characters/kou_zhong_commander-2d-2026-11-19T14-44-22.jpg`），并收敛写入 [bible.json](../projects/datang-shuanglong/bible.json)。
   * **双龙 5 组经典姿势 16:9 剧照合影**：以新版 20 岁 `kou_zhong` 与 `xu_ziling` 为双参考锚点生成 5 张实拍风双人剧照（蹲着、勾肩搭背、河岸戏耍打闹、客栈对谈、竹林生气争执），存至 `projects/datang-shuanglong/renders/`，并原地修正对谈图中的近代煤油灯穿帮为隋唐明火油盏灯。
   * **Netlify 增量发布**：重新执行 `npm run build:web` 并将更新后的 43 个文件通过 Netlify File Digest API 增量部署至 `https://datang-shuanglong-film.netlify.app`（Deploy ID `6aff118951a6cc054b70e12d`），线上接口与三期新图均已返回 HTTP 200。
15. **女性核心角色选角高辨识度重塑：`婠婠` & `师妃暄` 演员参考骨相重铸入档与全线同步**
   * **解决问题**：针对原剧组多位女性角色面孔趋同（尤其`师妃暄`与`石青璇`高度撞脸）的问题，采用导演提供的高清演员面孔参考图（`--ref` 仅锁定面部骨相神韵，提示词强力剥离原剧服化与配饰，100% 回归《大唐双龙传》原著造型）完成 2K 重绘定稿。
   * **定稿入档**：
     * `wanwan`（[wanwan-2d-2026-11-20T09-32-10.jpg](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/characters/wanwan-2d-2026-11-20T09-32-10.jpg)）：小巧心形短中庭幼态浓颜配狡黠妖媚神态，严格保留白纱单露肩长裙、黑红天魔飘带、腰悬月牙弯刃与雨夜石板赤足。
     * `shifeixuan`（[shifeixuan-2d-2026-11-20T09-32-11.jpg](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/characters/shifeixuan-2d-2026-11-20T09-32-11.jpg)）：瘦削清冷方折下颌青衣骨相配疏离慈悲眼神，白绸素束高道髻、层叠纯白麻纱长袍、清晨山寺雾景竖持色空剑。
   * **全线同步与验证**：收敛更新 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json) 锚点字段；执行 `npm test`（`20 / 20` 全绿）、`npm run build:web` 打包、部署更新 Netlify 线上站点并推送至 GitHub。
16. **离线全员审片画册 PDF & 首部 30 秒原著文戏连贯短片《志比天高》交付**
   * **全员定妆与剧照审片册**：合成 23 页横向暗金画册 [datang-shuanglong-cast-review.pdf](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/renders/datang-shuanglong-cast-review.pdf)（约 `4.03 MB`），含 5 组同框对照总览页、14 页 28 组单人特写详审、以及 5 张双龙双人剧照大页，方便微信/手机离线传阅审片。
   * **30 秒连续带转场与中文原声配音短片试拍**：选取原著《志比天高》经典对白，分 5 镜串联（`6s 街头漫步` → `4s 进门帘入茶肆转场` → `10s 茶肆对谈高光` → `4s 出门步入河畔转场` → `6s 河畔笑闹收尾`），由 `gemini-omni-1.2-flash` 原生同步生成普通话对白与环境音轨，并经 `ffmpeg` 无缝拼接且制作带中文电影字幕版本 [shuanglong-zhizhi-subtitled.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shuanglong-zhizhi-subtitled.mp4)（总长 `30.17s`）。
17. **重塑 30 秒完整连贯短片《志比天高 v2》：消除过渡虚化与空间跳切**
   * **导演审片返修**：废弃原第 2、4 镜的跨场景 `transition` 虚化插值与河畔跳转，改用专门生成的茶肆掀帘落座桥接关键帧 [shot2-keyframe.jpg](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shot2-keyframe.jpg) 实拍 **第 2 镜跨凳落座与点灯（6s）**，再对第 3 镜使用 `extend` 原场景续拍 **8s**（输出 `18.03s` 同茶肆同桌连续戏份），彻底消除了空间跳切、镜像动作与虚化叠影。
   * **完整整片交付**：无缝合成 `shot1`（6s 街头） + `shot2`（6s 入茶肆落座） + `shot4`（18s 茶肆《志比天高》完整对谈收尾），导出带精准对白时间轴字幕版 [shuanglong-zhizhi-30s.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shuanglong-zhizhi-30s.mp4)（`30.10s`, `18MB`）与无字幕净版 [shuanglong-zhizhi-30s-clean.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shuanglong-zhizhi-30s-clean.mp4)（`12MB`）。（累计估算总花费 `\$4.0030`）。
18. **重构 30 秒白昼一镜到底版《志比天高 v3》并完成独立 TTS 双人对话试音**
   * **彻底解决天黑与换屋穿帮**：查明 v2 第 3/4 镜复用了夜色参考图导致进门（白昼）后骤变黑夜与跨屋跳切。v3 改从白昼第 2 镜 [shot2-enter-sit.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shot2-enter-sit.mp4)（`6.04s`）原地连续执行两轮 `extend`（`+10s` → [shot2-ext10-tea.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shot2-ext10-tea.mp4) `16.04s`；再 `+8s` → [shot2-ext18-tea-finale.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shot2-ext18-tea-finale.mp4) `24.04s`），将“进门落座 → 点灯拿壶 → 争霸天下宣言 → 探额打趣拍手大笑 → 举碗碰杯”全程锁死在同一间白昼茶肆一镜到底完成。
   * **成片封装（`30.08s`）**：以 `--transition none` 利落硬切串联 `shot1-street.mp4`（`6.04s`）与 `shot2-ext18-tea-finale.mp4`（`24.04s`），输出纯净无字幕版 [shuanglong-zhizhi-v3-clean.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shuanglong-zhizhi-v3-clean.mp4)（`12M`）与对齐真实口型时间轴的字幕版 [shuanglong-zhizhi-v3-30s.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/shuanglong-zhizhi-v3-30s.mp4)（`18M`）。（累计估算总花费 `\$4.4201`）。
   * **独立语音模型对比试音**：基于 `@google/genai` `multiSpeakerVoiceConfig`（`Fenrir` 配寇仲 / `Puck` 配徐子陵）对比测试了 [tts-audition.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/tts-audition.wav)（`gemini-2.5-pro-preview-tts`，偏向规整有声书腔）与 [tts-audition-flash.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/tts-audition-flash.wav)（`gemini-3.1-flash-tts-preview`，带真实笑声、叹气换气与市井少年戏感，但偶有轻微滑字与吞词），并将可复用试音脚本固化为 [tts-audition.mjs](file:///Users/apple/Desktop/ai-short-film/scripts/tts-audition.mjs)。
   * **资产归档与 GitHub 上传**：将审片画册 PDF、v3 定稿 `30s` 成片/净版、核心母镜（`shot1` / `shot2` / `shot2-ext18`）、桥接关键帧、字幕源码 `subtitles-v3.ass` 与 TTS 试音归档至 [shorts/shuanglong-zhizhi](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/shorts/shuanglong-zhizhi)，过滤掉 `outputs/` 中约 145MB 的淘汰实验草稿后同步推送至 GitHub `main` 分支。
19. **完成方案 A：30 秒长街漫步《鼎边与鼎中》真·一镜到底样板（零废片一次成功）**
   * **“声音先行定节奏”声画解耦流程**：先以 `gemini-3.1-flash-tts-preview` 双人声部生成深度对白 [voice-30s.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/voice-30s.wav)，裁去开头 `1.48s` 微瑕起音并前置 `1.5s` 导步静音生成净轨 [voice-clean-final.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/voice-clean-final.wav)（`29.58s`），经 `silencedetect` 对齐“世家拿百姓骨头熬汤 / 鼎底火没熄换成了你 / 眼里只剩棋局一拳砸醒我”三拍节点。
   * **单链 30 秒跟拍实拍**：绑定 `bible.json` 中 20 岁写实演员基准定妆图（`kou_zhong`、`xu_ziling`），严禁轻浮嬉笑并抑制视频内置人声，仅跑一次链路（[walk-01-draft.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-01-draft.mp4) `10s` → [walk-02-ext20.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-02-ext20.mp4) `20s` → [walk-03-ext30.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-03-ext30.mp4) `30.04s`），全片仅耗约 `\$0.6951`（零废片返工），实现白昼阴天石板长街与商铺招幌不断向后平滑退去、人物步态骨相始终稳定的物理真一镜到底。
   * **本地高清混音与封装**：将视频天然脚步/乌鸦街巷底噪与深度配音混合并 `1080p` 封装，输出无字幕混音版 [walk-depth-30s-clean.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-depth-30s-clean.mp4)（`21M`）与电影中文字幕版 [walk-depth-30s.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-depth-30s.mp4)（`23M`，`30.00s`）。

20. **长街漫步 v2：修正“街头举刀说话”突兀问题**
   * **根因**：寇仲定妆参考图本身是“双手持出鞘弯刀”的姿势，视频模型照搬进了长街漫步。
   * **修法**：先用图像模型生成刀入鞘、挠后脑的长街起手关键帧 [walk-v2-keyframe.jpg](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-v2-keyframe.jpg)，仅以它作参考（不再注入持刀定妆图），并在三段提示词中指定多样小动作（挠头、抱胸、摸鼻子、拇指插腰带、手臂自然摆动），明确“刀全程不出鞘”。
   * **成片**：[walk-depth-v2-30s.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-depth-v2-30s.mp4)（字幕版，`30.00s`）与 [walk-depth-v2-30s-clean.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-depth-v2-30s-clean.mp4)；沿用原对白音轨与字幕。本地估算累计 `\$5.6290`。

21. **长街漫步 v3：修正容貌漂移与口型不动**
   * **根因**：v2 只传关键帧、未传原稿人脸，360p 逐段延展致面容漂移；且提示词写了“无对白、嘴闭”，模型因此不张嘴。
   * **修法**：以关键帧 + 原稿人脸裁切图（[ref-face-kou.jpg](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/ref-face-kou.jpg)、[ref-face-xu.jpg](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/ref-face-xu.jpg)，不含持刀）三图锚定；三段提示词写入具体台词并指定说话人（寇仲→徐子陵→寇仲），让模型按台词生成口型；刀始终在鞘。
   * **成片**：[walk-depth-v3-30s.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-depth-v3-30s.mp4)（含模型原生音轨）与 [walk-depth-v3-30s-silent.mp4](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/walk-depth-v3-30s-silent.mp4)（无音轨，供后期配音）。本地估算累计 `\$6.3241`。
22. **升级 `gemini-3.8-flash-tts` 配音引擎，并上线导演提示词模板与防呆预检护栏**
   * **TTS 引擎升级与实测**：更新 [tts-audition.mjs](file:///Users/apple/Desktop/ai-short-film/scripts/tts-audition.mjs) 默认模型至 `gemini-3.8-flash-tts`，走 `v1beta` `interactions.create()` + `speech_metadata` 字节偏移注释 + steps-based `model_output` 原生 RIFF WAV 解析（并保留旧预览版回退）。实测生成《鼎边与鼎中》试听音频 [tts-3.8-audition.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/tts-3.8-audition.wav)（`31.80s`，消耗 `100` 输入文本 / `795` 音频输出 tokens），真人呼吸停顿、咬字顿挫与情绪质感显著胜出 `3.1`。
   * **提示词模板与防呆约束**：新增 [preflight.js](file:///Users/apple/Desktop/ai-short-film/src/preflight.js) 并接入 [cli.js](file:///Users/apple/Desktop/ai-short-film/src/cli.js) 与 [SKILL.md](file:///Users/apple/Desktop/ai-short-film/.agents/skills/short-film-director/SKILL.md)，提供四大标准镜头模板（`templates walk|dialogue|keyframe|action`）及 6 项零费用防呆检查（持械立绘混入闲逛冲突 `weapon-pose-mismatch`、昼夜光影冲突、步行背景停滞、音轨口型模糊、缺视觉锚点、草稿高分辨成本预警），支持 `preflight` 子命令与 `--strict` 高危硬拦截。
   * **验证验收**：新增单测 [preflight_tts.test.js](file:///Users/apple/Desktop/ai-short-film/test/preflight_tts.test.js)，全量 `npm test` `24 / 24` 全绿通过。
23. **接入双 Key 自动分流（`GEMINI_FREE_API_KEY` 免费层级实测打通 `gemini-3.8-flash-tts`）**
   * **双轨配置与分流**：在 [config.js](file:///Users/apple/Desktop/ai-short-film/src/config.js) 新增 `loadFreeApiKey` 与 `loadPreferredFreeApiKey`，同步更新 [.env.example](file:///Users/apple/Desktop/ai-short-film/.env.example)、[tts-audition.mjs](file:///Users/apple/Desktop/ai-short-film/scripts/tts-audition.mjs) 及 [cli.js](file:///Users/apple/Desktop/ai-short-film/src/cli.js)（`storyboard` 剧本拆解与 `TTS` 配音自动优先走 `GEMINI_FREE_API_KEY`；生图/视频仍锁定 `GEMINI_API_KEY`）。
   * **端到端验证**：确认双密钥完全分离（付费 `...xjdw` / 免费 `...Ke4g`），使用免费项目 `ai-film-free-tts` 实测跑通 `gemini-3.8-flash-tts` 输出 `3.92s` 标准 WAV [tts-3.8-free-verify.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/walking-depth/tts-3.8-free-verify.wav)，且 `npm test` `25 / 25` 全部通过。
24. **完成原著《志比天高》19 轮（`129.04s`）超长双人对话压测与声线定型**
   * **声线对照定型**：走 `GEMINI_FREE_API_KEY` 免费额度对比 `Orus`、`Achird`、`Charon` 试听样段后，确定 **`Fenrir`（寇仲，低沉野性爆发力）+ `Achird`（徐子陵，少年清冽沉静自嘲）** 为双龙黄金声线组合，并更新 [tts-audition.mjs](file:///Users/apple/Desktop/ai-short-film/scripts/tts-audition.mjs) 默认声线及 `--kou-voice`/`--xu-voice` 参数。
   * **单次超长对话压测结果**：忠实还原黄易原著第四卷第一章《志比天高》湖畔长谈全本 19 轮交互，单次请求一口气生成 [zhizhi-long-3.8.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/zhizhi-long-3.8.wav)（`129.04s` / `5.9M`）。全程零串台、零截断、情绪起落自然饱满；实听仅发现个别中文专名微瑕（“仲少”略偏一声“中少”，“荥阳”接近同音，长句后半段语速略快）。`npm test` `25 / 25` 保持全绿。
25. **去播音腔突破与 2 分 56 秒《志比天高》市井口语长对白压测**
   * **对比结论**：实测 [dialect-test-northern-street.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/dialect-test-northern-street.wav) 与 [dialect-test-southern-yangzhou.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/dialect-test-southern-yangzhou.wav) 后确认，强制提示南方/扬州腔易产生生硬混合口音；彻底洗掉“播音腔”的关键是**将书面半文言重写为高口语化大白话（儿化音、倒装、俗语与叹词）+ 北方市井松弛口吻**。
   * **近 3 分钟极限长对白验证**：走免费 Key 生成 21 轮口语重构版 [zhizhi-long-colloquial-3.8.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/zhizhi-long-colloquial-3.8.wav)（`175.72s` / `8.1M`）。从头听到尾确认全程无串台、无截断、无后段退化为机器人，仅存在极少量口语含混/自由加字微瑕（如“素素姐”读成“素素姐姐”、“你当我”略偏“你早我”）。
26. **声学基频盲测与徐子陵音色区分度/慢节奏停顿优化**
   * **声学指标对比**：利用同台词 11 声线基频与质心实测，查明原徐子陵（`Achird` `F0=114.8Hz`）与寇仲（`Fenrir` `F0=115.4Hz`）音高几乎重合（差 `0.6Hz`）；筛选出节奏最舒缓且声区拉开明显的 **`Enceladus`**（`F0=101.3Hz`、质心 `2143.7Hz`、单句 `13.84s`）及 `Umbriel`/`Charon` 样本存于 [voice-auditions](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/voice-auditions)。
   * **慢节奏停顿重制版（免费额度内切换 `lite` 模型跑通）**：因 `gemini-3.8-flash-tts` 免费层触及每日 `10` 次请求上限（`429`），切换同走免费 Key 的 `gemini-3.8-flash-lite-tts` 生成带显式 `<short pause>` 的 21 轮长对话 [zhizhi-long-v2-lite.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/zhizhi-long-v2-lite.wav)（`206.28s` / `9.4M`），停顿处由 `81` 处增至 `115` 处、总停顿由 `54.16s` 增至 `69.27s`。

27. **接入 Gemini 3.8 声线设计工作流、文本模型 `503/429` 回退护栏，并交付旗舰版《志比天高》长对白精修音频**
    * **工作流与模型适配（按本机 Intel Mac 与可用配额取舍）**：
      * 新增 [voices.js](file:///Users/apple/Desktop/ai-short-film/src/voices.js) 并接入 [tts-audition.mjs](file:///Users/apple/Desktop/ai-short-film/scripts/tts-audition.mjs)（`--list-voices`、`--remix-alias`、`--voice-prompt`、`--base-voice`、`--save-sample`）及别名表 [voices.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/voices.json)，同步更新导演手册 [SKILL.md](file:///Users/apple/Desktop/ai-short-film/.agents/skills/short-film-director/SKILL.md)。
      * 实测 `gemini-3.8-flash`、`gemini-4-hydrogen` 当前高峰报 `503 UNAVAILABLE`、`gemini-4-neon` 免费层报 `429`，故保持 [config.js](file:///Users/apple/Desktop/ai-short-film/src/config.js) `MODELS.text = "gemini-3.6-flash"`，并在 [storyboard.js](file:///Users/apple/Desktop/ai-short-film/src/storyboard.js) 为 `generateStoryboard` 增加 `503/429` 自动回退 `MODELS.text` 护栏。
      * 在 [preflight_tts.test.js](file:///Users/apple/Desktop/ai-short-film/test/preflight_tts.test.js) 补齐 `voices` 与回退单测，`npm test` 全量 `27 / 27` 通过。
    * **免费层声线设计突破与徐子陵专属声线创建**：实测 `ai.voices.create` 若带 `--base-voice` 进行编辑重混在 `GEMINI_FREE_API_KEY` 会被 `403` 拦截（提示需 Paid Quota Tier 1），但**不传 `base_voice` 的纯自然语言声线设计（Prompted Voice Design）在免费层直接成功**，生成徐子陵专属声线 `voice_dyom6x26l2ul`（样段 [xu-ziling-prompted-preview.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/voice-auditions/xu-ziling-prompted-preview.wav)，`62.20s` 免费生成，实测基频中位数 `103.4Hz`、频谱质心 `1113.3Hz`，与寇仲 `Fenrir` 的 `114.8Hz` / `1673.2Hz` 拉开显著声学区分），并注册至 [voices.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/voices.json) 的 `xu_ziling` 别名。
    * **精修慢节奏长对话合成与四重核验**：编写 [zhizhi-colloquial-v3.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/shorts/shuanglong-zhizhi/zhizhi-colloquial-v3.json) 修复首轮吞音、第 8 轮空喘、长句叠字与尾轮含混问题，并全域补充 `<short pause>` 换气停顿；全部走 `GEMINI_FREE_API_KEY` 在旗舰 `gemini-3.8-flash-tts` 一次合成 [zhizhi-long-v3-remixed.wav](file:///Users/apple/Desktop/ai-short-film/outputs/short-drama/shuanglong-zhizhi/zhizhi-long-v3-remixed.wav)（并归档至 [projects/.../zhizhi-long-v3-remixed.wav](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/shorts/shuanglong-zhizhi/zhizhi-long-v3-remixed.wav)）。
    * **客观测量与转写结果**：总长 **`222.28s`**（`10MB`，`24kHz` 单声道，`peak=0.937`，`rms=-20.71dB`）；`ffmpeg silencedetect (-38dB/0.3s)` 测得 `107` 处有效停顿、累计停顿 **`75.78s`**（停顿占比 **`34.1%`**，均值 `0.71s`，较同口径旧版 3.8 `175.72s / 78处 / 50.35s` 明显更从容）；前/中/后三段响度均值稳定（`-21.28dB` / `-21.72dB` / `-19.47dB`）；多模态转写 21 轮完整连贯、控制标签零念出（仅末句“扔下你”被转写模型听作谐音“生下你”待人工复听确认）。

## 第一阶段实测踩坑保留备忘

* `Node fetch` 代理需通过 `undici` `ProxyAgent` + `resolveProxyUrl` 接管 macOS 系统代理。
* `@google/genai@^3.6.0` 默认 `apiVersion` 为 `v1`，调用 `gemini-omni-1.2-flash` 需显式设定 `v1beta`。
* `v1beta` `interactions` 接口不允许同时传入 `previous_interaction_id` 与 `generation_config.video_config.task`，且暂不支持 `'upscale'` 枚举值；因此 `editVideo` 与 `upscaleVideo` 通过 `previous_interaction_id` + 指令 + 目标 `response_format.resolution` 完成重绘导出。
