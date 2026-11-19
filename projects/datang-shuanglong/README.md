# 《大唐双龙传》前期筹备看板（写实电影 CG 版）

本项目遵循**“基础资产先行、2D 定妆再转 3D、先低后高控成本”**原则，目前已在 [bible.json](file:///Users/apple/Desktop/ai-short-film/projects/datang-shuanglong/bible.json) 建好总视觉基准与全套基础条目：

* **总视觉风格**：写实电影级 CG（真人级肤质、真丝麻甲胄质感、35mm 变形宽银幕镜头氛围，杜绝二次元或清装元素）。

---

## 第一阶段：地图与沙盘定调（2 张核心图）
1. **`suimo_grand_map_2d`**：隋末群雄割据古风绢本堪舆舆图（2D 平面，已定稿 `maps/suimo_grand_map_2d-v3.jpg`）
2. **交互式 3D 军事地形沙盘（Three.js）**：`npm run sandtable`（支持 360° 旋转、滚轮微距细节、城池情报及纯净机位底图导出）
3. **`suimo_sandtable_3d` / `luoyang_campaign_map`**：静态 3D 地形沙盘与洛阳外围攻防参考

```bash
npm run sandtable
npm run film -- asset datang-shuanglong --type map --id suimo_grand_map_2d --size 2K --thinking high
```

---

## 第二阶段：28 组主要人物 2D 写实定妆（已全员定稿，待分批转 3D 三视图）

* **双龙三阶段（已定稿）**：`kou_zhong_youth` / `kou_zhong` / `kou_zhong_commander`（寇仲 16/20/25岁）、`xu_ziling_youth` / `xu_ziling` / `xu_ziling_master`（徐子陵 16/20/25岁）
* **正道与红颜（已定稿）**：`shifeixuan`（师妃暄）、`song_yuzhi`（宋玉致）、`li_xiuning`（李秀宁）、`shi_qingxuan`（石青璇）、`shang_xiufang`（尚秀芳）、`fu_junchuo`（傅君婥）
* **魔门群像（已定稿）**：`wanwan`（婠婠）、`zhu_yuyan`（祝玉妍）、`shi_zhixuan`（石之轩）、`hou_xibai`（侯希白）、`yang_xuyan`（杨虚彦）
* **三大宗师（已定稿）**：`song_que`（天刀宋缺）、`ning_daoqi`（散人宁道奇）、`bi_xuan`（武尊毕玄）
* **门阀皇室与群雄（已定稿）**：`yuwen_huaji`（宇文化及）、`li_shimin`（李世民）、`li_jiancheng`（李建成）、`li_yuanji`（李元吉）、`shen_luoyan`（沈落雁）、`li_mi`（李密）、`wang_shichong`（王世充）、`dou_jiande`（窦建德）

```bash
# 先跑 2D 写实人设（默认 3:4 竖版定妆照，自动存入 referenceImages2d）
npm run film -- asset datang-shuanglong --type character --id kou_zhong --mode 2d --size 1K

# 2D 满意定稿后，再转 3D 三视图（会自动带入 referenceImages2d 作为人脸和服装锚点）
npm run film -- asset datang-shuanglong --type character --id kou_zhong --mode 3d --size 2K
```

---

## 第三阶段：战役布局与分镜试拍
* 场景/战阵布局：`yangzhou_canal_night`（扬州运河夜码头）、`luoyang_battlefield_elements`（洛阳冷兵器战阵要素）
* 故事写好后交由 `storyboard` 拆镜，逐镜 `360p` 试拍、`edit`/`transition` 精修，定稿升格 `1080p`，最后用 `stitch` 合成成片。
