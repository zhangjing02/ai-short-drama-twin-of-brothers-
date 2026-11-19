const params = new URLSearchParams(window.location.search);
const PROJECT_NAME = params.get("project") || "datang-shuanglong";

const WORLD_W = 1400;
const WORLD_H = 920;

// 九大阵营初始版图锚点（逻辑画布 1400x920）
const FACTION_CENTERS = {
  shuanglong: [700, 460],
  li_tang: [450, 175],
  yuwen: [760, 150],
  saiwai: [1060, 185],
  cihang: [450, 345],
  zheng_wagang: [1095, 420],
  jianghu: [315, 515],
  songfa: [410, 725],
  momen: [975, 680],
};

const state = {
  data: null, // { chronicle, bibleAssets, locations }
  eraOrder: [],
  eraIndex: 0,
  selectedCharId: null,
  selectedEventId: null,
  activeFactions: new Set(),
  activeRelTypes: new Set(),
  activeOnly: true,
  showEdgeLabels: true,
  searchQuery: "",
  playTimer: null,
  positions: {}, // charId -> { x, y }
  nodeEls: {},
  zoom: 0.9,
  panX: 0,
  panY: 0,
  previewStageIndex: null,
};

function eraIdx(eraId) {
  const idx = state.eraOrder.indexOf(eraId);
  return idx === -1 ? 0 : idx;
}

function isCharInEra(charObj, idx) {
  const from = eraIdx(charObj.appearsFrom || "era-1");
  const to = eraIdx(charObj.appearsTo || "era-7");
  return idx >= from && idx <= to;
}

function isCharDeceasedByEra(charObj, idx) {
  if (!charObj.deadAfter) return false;
  return idx > eraIdx(charObj.deadAfter);
}

function resolveStageForEra(charObj, idx) {
  const stages = charObj.stageModels || [];
  if (stages.length === 0) {
    return { bibleId: null, stageLabel: charObj.title || "", imageUrl: null };
  }
  let chosen = stages[0];
  for (const st of stages) {
    if (eraIdx(st.era) <= idx) {
      chosen = st;
    }
  }
  const asset = state.data.bibleAssets[chosen.bibleId];
  const imageUrl = asset && asset.images && asset.images.length > 0 ? asset.images[0] : null;
  return {
    bibleId: chosen.bibleId,
    stageLabel: chosen.stageLabel || chosen.era,
    imageUrl,
  };
}

function getUniqueStages(charObj) {
  const stages = charObj.stageModels || [];
  const seen = new Set();
  const list = [];
  for (const st of stages) {
    if (seen.has(st.bibleId)) continue;
    seen.add(st.bibleId);
    const asset = state.data.bibleAssets[st.bibleId];
    const imageUrl = asset && asset.images && asset.images.length > 0 ? asset.images[0] : null;
    if (imageUrl) {
      list.push({ ...st, imageUrl });
    }
  }
  return list;
}

function getActiveRelationsForEra(idx) {
  return state.data.chronicle.relations.filter((rel) => {
    const from = eraIdx(rel.fromEra || "era-1");
    const to = eraIdx(rel.toEra || "era-7");
    return idx >= from && idx <= to;
  });
}

function factionMeta(factionId) {
  return (
    state.data.chronicle.factions.find((f) => f.id === factionId) || {
      id: factionId,
      name: factionId,
      color: "#d6b16d",
    }
  );
}

function relationMeta(typeId) {
  return (
    state.data.chronicle.relationTypes.find((r) => r.id === typeId) || {
      id: typeId,
      name: typeId,
      color: "#d6b16d",
      dash: "",
    }
  );
}

function computeInitialPositions() {
  const chars = state.data.chronicle.characters;
  const byFaction = new Map();
  for (const c of chars) {
    if (!byFaction.has(c.faction)) byFaction.set(c.faction, []);
    byFaction.get(c.faction).push(c);
  }

  for (const [faction, list] of byFaction.entries()) {
    const center = FACTION_CENTERS[faction] || [WORLD_W / 2, WORLD_H / 2];
    const count = list.length;
    const radius = count <= 1 ? 0 : count <= 3 ? 92 : 122;
    list.forEach((c, i) => {
      const angle = (i / Math.max(1, count)) * Math.PI * 2 - Math.PI / 2;
      state.positions[c.id] = {
        x: center[0] + Math.cos(angle) * radius,
        y: center[1] + Math.sin(angle) * radius * 0.85,
      };
    });
  }

  // 轻量斥力防遮挡迭代，保持群像间距舒展
  for (let iter = 0; iter < 150; iter += 1) {
    for (let i = 0; i < chars.length; i += 1) {
      for (let j = i + 1; j < chars.length; j += 1) {
        const a = state.positions[chars[i].id];
        const b = state.positions[chars[j].id];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 1) {
          dx = 1;
          dy = 0.5;
          dist = 1.1;
        }
        const minDist = 126;
        if (dist < minDist) {
          const push = ((minDist - dist) / dist) * 0.42;
          a.x -= dx * push;
          a.y -= dy * push;
          b.x += dx * push;
          b.y += dy * push;
        }
      }
    }
    for (const c of chars) {
      const p = state.positions[c.id];
      const home = FACTION_CENTERS[c.faction] || [WORLD_W / 2, WORLD_H / 2];
      p.x += (home[0] - p.x) * 0.028;
      p.y += (home[1] - p.y) * 0.028;
      p.x = Math.max(95, Math.min(WORLD_W - 95, p.x));
      p.y = Math.max(85, Math.min(WORLD_H - 85, p.y));
    }
  }
}

function applyWorldTransform() {
  const world = document.getElementById("graph-world");
  world.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
}

function fitGraphToViewport() {
  const vp = document.getElementById("graph-viewport");
  const w = vp.clientWidth || window.innerWidth - 380;
  const h = vp.clientHeight || window.innerHeight - 140;
  const scaleX = (w - 280) / (WORLD_W - 140);
  const scaleY = (h - 40) / (WORLD_H - 90);
  state.zoom = Math.max(0.45, Math.min(1.08, Math.min(scaleX, scaleY)));
  state.panX = (w - WORLD_W * state.zoom) * 0.5 + 85;
  state.panY = (h - WORLD_H * state.zoom) * 0.5;
  applyWorldTransform();
}

function createGraphNodes() {
  const layer = document.getElementById("nodes-layer");
  layer.innerHTML = "";
  state.nodeEls = {};

  for (const charObj of state.data.chronicle.characters) {
    const fMeta = factionMeta(charObj.faction);
    const el = document.createElement("div");
    el.className = "char-node";
    if (charObj.id === "kou_zhong" || charObj.id === "xu_ziling") {
      el.classList.add("is-core");
    }
    el.dataset.id = charObj.id;

    const ring = document.createElement("div");
    ring.className = "avatar-ring";
    ring.style.setProperty("--ring-color", fMeta.color);

    const inner = document.createElement("div");
    inner.className = "avatar-inner";
    const img = document.createElement("img");
    img.alt = charObj.name;
    img.loading = "lazy";
    const seal = document.createElement("div");
    seal.className = "avatar-seal";
    seal.textContent = charObj.name.slice(0, 2);

    inner.appendChild(img);
    inner.appendChild(seal);
    ring.appendChild(inner);

    const badge = document.createElement("span");
    badge.className = "node-badge hidden";
    ring.appendChild(badge);

    const nameEl = document.createElement("div");
    nameEl.className = "node-name";
    nameEl.textContent = charObj.name;

    el.appendChild(ring);
    el.appendChild(nameEl);
    layer.appendChild(el);

    state.nodeEls[charObj.id] = { el, img, seal, badge, nameEl };

    // 节点拖拽与点击分辨
    let dragging = false;
    let moved = false;
    let startClient = [0, 0];
    let startPos = [0, 0];

    el.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      dragging = true;
      moved = false;
      startClient = [e.clientX, e.clientY];
      startPos = [state.positions[charObj.id].x, state.positions[charObj.id].y];
      el.setPointerCapture(e.pointerId);
    });

    el.addEventListener("pointermove", (e) => {
      if (!dragging) return;
      const dx = (e.clientX - startClient[0]) / state.zoom;
      const dy = (e.clientY - startClient[1]) / state.zoom;
      if (Math.hypot(e.clientX - startClient[0], e.clientY - startClient[1]) > 4) {
        moved = true;
      }
      if (moved) {
        state.positions[charObj.id].x = Math.max(55, Math.min(WORLD_W - 55, startPos[0] + dx));
        state.positions[charObj.id].y = Math.max(55, Math.min(WORLD_H - 55, startPos[1] + dy));
        el.style.left = `${state.positions[charObj.id].x}px`;
        el.style.top = `${state.positions[charObj.id].y}px`;
        renderEdges();
      }
    });

    el.addEventListener("pointerup", () => {
      if (!dragging) return;
      dragging = false;
      if (!moved) {
        selectCharacter(charObj.id);
      }
    });
  }
}

function syncNodeVisuals() {
  const idx = state.eraIndex;
  const activeRels = getVisibleRelations();
  const focusNeighbors = new Set();
  if (state.selectedCharId) {
    focusNeighbors.add(state.selectedCharId);
    for (const r of activeRels) {
      if (r.source === state.selectedCharId) focusNeighbors.add(r.target);
      if (r.target === state.selectedCharId) focusNeighbors.add(r.source);
    }
  }

  let eventHighlightSet = null;
  if (state.selectedEventId) {
    const era = state.data.chronicle.eras[idx];
    const evt = era.events.find((e) => e.id === state.selectedEventId);
    if (evt) eventHighlightSet = new Set(evt.characters);
  }

  const query = state.searchQuery.trim().toLowerCase();
  let visibleCount = 0;

  for (const charObj of state.data.chronicle.characters) {
    const refs = state.nodeEls[charObj.id];
    const pos = state.positions[charObj.id];
    refs.el.style.left = `${pos.x}px`;
    refs.el.style.top = `${pos.y}px`;

    const inEra = isCharInEra(charObj, idx);
    const dead = isCharDeceasedByEra(charObj, idx);
    const factionPass = state.activeFactions.size === 0 || state.activeFactions.has(charObj.faction);

    const hideNode = (state.activeOnly && !inEra && !dead && (!eventHighlightSet || !eventHighlightSet.has(charObj.id))) || !factionPass;
    refs.el.classList.toggle("hidden", hideNode);
    if (!hideNode) visibleCount += 1;

    refs.el.classList.toggle("inactive-era", !inEra && !dead);
    refs.el.classList.toggle("dead-era", dead);
    refs.el.classList.toggle("selected", state.selectedCharId === charObj.id);
    refs.el.classList.toggle("event-highlight", Boolean(eventHighlightSet && eventHighlightSet.has(charObj.id)));

    const queryMiss =
      query &&
      !charObj.name.toLowerCase().includes(query) &&
      !(charObj.title || "").toLowerCase().includes(query);

    const dimmedByFocus = state.selectedCharId && !focusNeighbors.has(charObj.id);
    const dimmedByEvent = eventHighlightSet && !eventHighlightSet.has(charObj.id);
    refs.el.classList.toggle("dimmed", Boolean(dimmedByFocus || dimmedByEvent || queryMiss));

    // 动态阶段头像更新
    const stage = resolveStageForEra(charObj, idx);
    if (stage.imageUrl) {
      if (refs.img.dataset.src !== stage.imageUrl) {
        refs.img.src = stage.imageUrl;
        refs.img.dataset.src = stage.imageUrl;
      }
      refs.img.classList.remove("hidden");
      refs.seal.classList.add("hidden");
    } else {
      refs.img.classList.add("hidden");
      refs.seal.classList.remove("hidden");
    }

    // 右下徽章（谢幕 / 待出图 / 双龙分期年龄）
    refs.badge.className = "node-badge hidden";
    if (dead) {
      refs.badge.textContent = "已谢幕";
      refs.badge.classList.remove("hidden");
      refs.badge.classList.add("dead");
    } else if (!stage.imageUrl) {
      refs.badge.textContent = "待出图";
      refs.badge.classList.remove("hidden");
      refs.badge.classList.add("planned");
    } else if ((charObj.stageModels || []).length > 1) {
      const ageMatch = stage.stageLabel.match(/(\d+岁)/);
      if (ageMatch) {
        refs.badge.textContent = ageMatch[1];
        refs.badge.classList.remove("hidden");
      }
    }
  }

  document.getElementById("btn-clear-focus").classList.toggle("hidden", !state.selectedCharId && !state.selectedEventId);
  const era = state.data.chronicle.eras[idx];
  document.getElementById("graph-stats").textContent =
    `${era.year} · 当前图谱展示 ${visibleCount} 位人物 · 点击头像看高清造型，拖拽可微调排版`;
}

function getVisibleRelations() {
  const idx = state.eraIndex;
  const activeRels = getActiveRelationsForEra(idx);
  return activeRels.filter((r) => {
    if (state.activeRelTypes.size > 0 && !state.activeRelTypes.has(r.type)) return false;
    const srcEl = state.nodeEls[r.source]?.el;
    const tgtEl = state.nodeEls[r.target]?.el;
    if (srcEl && srcEl.classList.contains("hidden")) return false;
    if (tgtEl && tgtEl.classList.contains("hidden")) return false;
    return true;
  });
}

function renderEdges() {
  const svg = document.getElementById("edges-svg");
  const visibleRels = getVisibleRelations();

  // 计算同一对端点之间的并行数量以分散弧度
  const pairTotals = new Map();
  const pairSeen = new Map();
  for (const r of visibleRels) {
    const key = [r.source, r.target].sort().join("|");
    pairTotals.set(key, (pairTotals.get(key) || 0) + 1);
  }

  let eventHighlightSet = null;
  if (state.selectedEventId) {
    const era = state.data.chronicle.eras[state.eraIndex];
    const evt = era.events.find((e) => e.id === state.selectedEventId);
    if (evt) eventHighlightSet = new Set(evt.characters);
  }

  const parts = [];
  const labelParts = [];

  for (const r of visibleRels) {
    const a = state.positions[r.source];
    const b = state.positions[r.target];
    if (!a || !b) continue;

    const key = [r.source, r.target].sort().join("|");
    const total = pairTotals.get(key) || 1;
    const ord = pairSeen.get(key) || 0;
    pairSeen.set(key, ord + 1);

    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const offset = total === 1 ? 20 : (ord - (total - 1) / 2) * 38 + 18;
    const cx = mx + nx * offset;
    const cy = my + ny * offset;

    // 贝塞尔中点坐标 (t = 0.5)
    const lx = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
    const ly = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;

    const rMeta = relationMeta(r.type);
    const isConnectedToSelected =
      state.selectedCharId && (r.source === state.selectedCharId || r.target === state.selectedCharId);
    const isEventEdge =
      eventHighlightSet && eventHighlightSet.has(r.source) && eventHighlightSet.has(r.target);

    let dimmed = false;
    if (state.selectedCharId && !isConnectedToSelected) dimmed = true;
    if (!state.selectedCharId && eventHighlightSet && !isEventEdge) dimmed = true;

    const strokeW = isConnectedToSelected || isEventEdge ? 2.6 : 1.5;
    const opacity = dimmed ? 0.08 : isConnectedToSelected || isEventEdge ? 0.92 : 0.54;
    const dashAttr = rMeta.dash ? `stroke-dasharray="${rMeta.dash}"` : "";

    parts.push(
      `<path class="edge-path${dimmed ? " dimmed" : ""}" d="M ${a.x} ${a.y} Q ${cx} ${cy} ${b.x} ${b.y}" stroke="${rMeta.color}" stroke-width="${strokeW}" stroke-opacity="${opacity}" ${dashAttr} />`
    );

    if (state.showEdgeLabels && (!dimmed || isConnectedToSelected || isEventEdge)) {
      const tw = Math.max(36, r.label.length * 11 + 12);
      labelParts.push(
        `<g class="edge-label-group${dimmed ? " dimmed" : ""}" transform="translate(${lx}, ${ly})">
          <rect class="edge-label-bg" x="${-tw / 2}" y="-9" width="${tw}" height="18" rx="4" />
          <text class="edge-label-text" x="0" y="0">${escapeHtml(r.label)}</text>
        </g>`
      );
    }
  }

  svg.innerHTML = `${parts.join("")}${labelParts.join("")}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function renderFilterChips() {
  const fContainer = document.getElementById("faction-chips");
  fContainer.innerHTML = "";
  for (const f of state.data.chronicle.factions) {
    const btn = document.createElement("button");
    btn.className = `filter-chip${state.activeFactions.has(f.id) ? " active" : ""}`;
    btn.innerHTML = `<i style="background:${f.color}"></i><span>${escapeHtml(f.name)}</span>`;
    btn.onclick = () => {
      if (state.activeFactions.has(f.id)) state.activeFactions.delete(f.id);
      else state.activeFactions.add(f.id);
      btn.classList.toggle("active");
      refreshCanvas();
    };
    fContainer.appendChild(btn);
  }

  const rContainer = document.getElementById("relation-chips");
  rContainer.innerHTML = "";
  for (const r of state.data.chronicle.relationTypes) {
    const btn = document.createElement("button");
    btn.className = `filter-chip${state.activeRelTypes.has(r.id) ? " active" : ""}`;
    btn.innerHTML = `<i style="background:${r.color}"></i><span>${escapeHtml(r.name)}</span>`;
    btn.onclick = () => {
      if (state.activeRelTypes.has(r.id)) state.activeRelTypes.delete(r.id);
      else state.activeRelTypes.add(r.id);
      btn.classList.toggle("active");
      refreshCanvas();
    };
    rContainer.appendChild(btn);
  }
}

function renderTimelineDock() {
  const track = document.getElementById("timeline-track");
  track.innerHTML = "";
  state.data.chronicle.eras.forEach((era, i) => {
    const btn = document.createElement("button");
    btn.className = `era-node${i === state.eraIndex ? " active" : ""}`;
    btn.innerHTML = `<div class="era-node-year">${escapeHtml(era.year)}</div><div class="era-node-name">${escapeHtml(era.shortName)}</div>`;
    btn.onclick = () => setEra(i);
    track.appendChild(btn);
  });
}

function renderEraPanel() {
  const era = state.data.chronicle.eras[state.eraIndex];
  document.getElementById("era-pill").textContent = `${era.shortName} · ${era.year}`;
  document.getElementById("era-year").textContent = era.year;
  document.getElementById("era-name").textContent = era.name;
  document.getElementById("era-summary").textContent = era.summary;

  const focusLoc = state.data.locations[era.focusLocationId];
  const sandLink = document.getElementById("era-sandtable-link");
  if (focusLoc) {
    sandLink.textContent = `📍 在 3D 沙盘查看核心战场【${focusLoc.name}】`;
    sandLink.href = `/?project=${encodeURIComponent(PROJECT_NAME)}&location=${encodeURIComponent(focusLoc.id)}`;
    sandLink.classList.remove("hidden");
  } else {
    sandLink.classList.add("hidden");
  }

  document.getElementById("event-count").textContent = `(${era.events.length} 桩)`;
  const listEl = document.getElementById("events-list");
  listEl.innerHTML = "";

  for (const evt of era.events) {
    const loc = state.data.locations[evt.locationId];
    const card = document.createElement("div");
    card.className = `event-card${state.selectedEventId === evt.id ? " active" : ""}`;

    const castHtml = evt.characters
      .map((cid) => {
        const c = state.data.chronicle.characters.find((x) => x.id === cid);
        return `<span class="cast-pill">${escapeHtml(c ? c.name : cid)}</span>`;
      })
      .join("");

    const locLinkHtml = loc
      ? `<a class="event-loc-pill" href="/?project=${encodeURIComponent(PROJECT_NAME)}&location=${encodeURIComponent(loc.id)}" title="去 3D 沙盘定位此地">📍 ${escapeHtml(loc.name)}</a>`
      : "";

    card.innerHTML = `
      <div class="event-card-head">
        <h4>${escapeHtml(evt.title)}</h4>
        ${locLinkHtml}
      </div>
      <p>${escapeHtml(evt.summary)}</p>
      <div class="event-cast">${castHtml}</div>
    `;

    card.addEventListener("click", (e) => {
      if (e.target.closest("a.event-loc-pill")) return;
      state.selectedCharId = null;
      state.selectedEventId = state.selectedEventId === evt.id ? null : evt.id;
      renderEraPanel();
      refreshCanvas();
    });

    listEl.appendChild(card);
  }
}

function renderCharacterPanel() {
  const emptyEl = document.getElementById("char-empty");
  const contentEl = document.getElementById("char-content");

  if (!state.selectedCharId) {
    emptyEl.classList.remove("hidden");
    contentEl.classList.add("hidden");
    return;
  }

  const charObj = state.data.chronicle.characters.find((c) => c.id === state.selectedCharId);
  if (!charObj) return;

  emptyEl.classList.add("hidden");
  contentEl.classList.remove("hidden");

  const idx = state.eraIndex;
  const fMeta = factionMeta(charObj.faction);
  const inEra = isCharInEra(charObj, idx);
  const dead = isCharDeceasedByEra(charObj, idx);
  const currentStage = resolveStageForEra(charObj, idx);
  const uniqueStages = getUniqueStages(charObj);

  // 如果用户点击了多时期切换缩略图，则展示对应缩略图的大照
  let displayImage = currentStage.imageUrl;
  let displayStageLabel = currentStage.stageLabel;
  if (state.previewStageIndex !== null && uniqueStages[state.previewStageIndex]) {
    displayImage = uniqueStages[state.previewStageIndex].imageUrl;
    displayStageLabel = uniqueStages[state.previewStageIndex].stageLabel;
  }

  const portraitImg = document.getElementById("char-portrait");
  const placeholderEl = document.getElementById("char-portrait-placeholder");
  const zoomBtn = document.getElementById("btn-zoom-portrait");
  const stageBadge = document.getElementById("char-stage-badge");

  if (displayImage) {
    portraitImg.src = displayImage;
    portraitImg.classList.remove("hidden");
    placeholderEl.classList.add("hidden");
    zoomBtn.classList.remove("hidden");
    stageBadge.textContent = displayStageLabel || "定妆照";
    stageBadge.classList.remove("hidden");
  } else {
    portraitImg.classList.add("hidden");
    placeholderEl.classList.remove("hidden");
    zoomBtn.classList.add("hidden");
    stageBadge.classList.add("hidden");
    document.getElementById("placeholder-glyph").textContent = charObj.name.slice(0, 2);
  }

  // 多时期造型横向切换条（例如双龙三阶段变化）
  const switcher = document.getElementById("stage-switcher");
  if (uniqueStages.length > 1) {
    switcher.classList.remove("hidden");
    switcher.innerHTML = "";
    uniqueStages.forEach((st, sIdx) => {
      const btn = document.createElement("button");
      const isCurrent =
        state.previewStageIndex !== null
          ? state.previewStageIndex === sIdx
          : st.imageUrl === currentStage.imageUrl;
      btn.className = `stage-thumb-btn${isCurrent ? " active" : ""}`;
      btn.innerHTML = `<img src="${st.imageUrl}" alt="${escapeHtml(st.stageLabel)}" /><span>${escapeHtml(st.stageLabel.split("·")[0].trim())}</span>`;
      btn.onclick = () => {
        state.previewStageIndex = sIdx;
        renderCharacterPanel();
      };
      switcher.appendChild(btn);
    });
  } else {
    switcher.classList.add("hidden");
    switcher.innerHTML = "";
  }

  const fTag = document.getElementById("char-faction-tag");
  fTag.textContent = fMeta.name;
  fTag.style.color = fMeta.color;
  fTag.style.borderColor = fMeta.color;

  const sTag = document.getElementById("char-status-tag");
  sTag.className = "status-tag";
  if (dead) {
    sTag.textContent = "该时期前已谢幕";
    sTag.classList.add("dim");
  } else if (!inEra) {
    sTag.textContent = "本阶段尚未登场或已隐退";
    sTag.classList.add("dim");
  } else {
    sTag.textContent = "本时期活跃角色";
  }

  document.getElementById("char-name").textContent = charObj.name;
  document.getElementById("char-title").textContent = charObj.title;
  document.getElementById("char-weapon").textContent = `兵器 / 绝学：${charObj.weapon || "未记"}`;
  document.getElementById("char-summary").textContent = charObj.summary;

  // 当前阶段的人际关系列表
  const activeRels = getActiveRelationsForEra(idx).filter(
    (r) => r.source === charObj.id || r.target === charObj.id
  );
  document.getElementById("char-rel-count").textContent = `(${activeRels.length} 组)`;
  const relBox = document.getElementById("char-relations");
  relBox.innerHTML = "";

  if (activeRels.length === 0) {
    relBox.innerHTML = `<div class="rel-detail">此阶段暂无显性关系记录，可拖移时间轴查看其余卷轴。</div>`;
  } else {
    for (const r of activeRels) {
      const peerId = r.source === charObj.id ? r.target : r.source;
      const peer = state.data.chronicle.characters.find((c) => c.id === peerId);
      const rMeta = relationMeta(r.type);
      const item = document.createElement("div");
      item.className = "rel-item";
      item.innerHTML = `
        <div class="rel-item-top">
          <span class="rel-peer">${escapeHtml(peer ? peer.name : peerId)}</span>
          <span class="rel-badge" style="color:${rMeta.color}">${escapeHtml(r.label)}</span>
        </div>
        <div class="rel-detail">${escapeHtml(r.detail)}</div>
      `;
      item.onclick = () => selectCharacter(peerId);
      relBox.appendChild(item);
    }
  }

  // 该角色在所有时期或当前时期参演的事件
  const era = state.data.chronicle.eras[idx];
  const charEvents = era.events.filter((ev) => ev.characters.includes(charObj.id));
  const evBox = document.getElementById("char-events");
  evBox.innerHTML = "";
  if (charEvents.length === 0) {
    evBox.innerHTML = `<div class="rel-detail">本时期主线事件未直接点名出场。</div>`;
  } else {
    for (const ev of charEvents) {
      const loc = state.data.locations[ev.locationId];
      const div = document.createElement("div");
      div.className = "rel-item";
      div.innerHTML = `
        <div class="rel-item-top">
          <span class="rel-peer">${escapeHtml(ev.title)}</span>
          ${loc ? `<span class="rel-badge" style="color:#67b7d1">${escapeHtml(loc.name)}</span>` : ""}
        </div>
        <div class="rel-detail">${escapeHtml(ev.summary)}</div>
      `;
      div.onclick = () => {
        state.selectedEventId = ev.id;
        switchInspectorTab("era");
        renderEraPanel();
        refreshCanvas();
      };
      evBox.appendChild(div);
    }
  }
}

function switchInspectorTab(tabName) {
  const isEra = tabName === "era";
  document.getElementById("ins-tab-era").classList.toggle("active", isEra);
  document.getElementById("ins-tab-char").classList.toggle("active", !isEra);
  document.getElementById("panel-era").classList.toggle("hidden", !isEra);
  document.getElementById("panel-char").classList.toggle("hidden", isEra);
}

function selectCharacter(charId) {
  state.selectedCharId = charId;
  state.selectedEventId = null;
  state.previewStageIndex = null;
  switchInspectorTab("char");
  renderCharacterPanel();
  refreshCanvas();
}

function setEra(nextIndex) {
  const total = state.data.chronicle.eras.length;
  state.eraIndex = ((nextIndex % total) + total) % total;
  state.selectedEventId = null;
  state.previewStageIndex = null;
  renderTimelineDock();
  renderEraPanel();
  if (state.selectedCharId) {
    renderCharacterPanel();
  }
  refreshCanvas();
}

function refreshCanvas() {
  syncNodeVisuals();
  renderEdges();
}

function openLightbox() {
  if (!state.selectedCharId) return;
  const charObj = state.data.chronicle.characters.find((c) => c.id === state.selectedCharId);
  if (!charObj) return;
  const stage = resolveStageForEra(charObj, state.eraIndex);
  const uniqueStages = getUniqueStages(charObj);
  let imageUrl = stage.imageUrl;
  let subTitle = stage.stageLabel;
  if (state.previewStageIndex !== null && uniqueStages[state.previewStageIndex]) {
    imageUrl = uniqueStages[state.previewStageIndex].imageUrl;
    subTitle = uniqueStages[state.previewStageIndex].stageLabel;
  }
  if (!imageUrl) return;
  document.getElementById("lightbox-img").src = imageUrl;
  document.getElementById("lightbox-title").textContent = `${charObj.name} · ${charObj.title}`;
  document.getElementById("lightbox-sub").textContent = subTitle;
  document.getElementById("lightbox").classList.remove("hidden");
}

function setupViewportInteraction() {
  const vp = document.getElementById("graph-viewport");
  let panning = false;
  let moved = false;
  let startXY = [0, 0];
  let startPan = [0, 0];

  vp.addEventListener("pointerdown", (e) => {
    if (e.target.closest(".char-node")) return;
    panning = true;
    moved = false;
    startXY = [e.clientX, e.clientY];
    startPan = [state.panX, state.panY];
    vp.classList.add("panning");
  });

  window.addEventListener("pointermove", (e) => {
    if (!panning) return;
    const dx = e.clientX - startXY[0];
    const dy = e.clientY - startXY[1];
    if (Math.hypot(dx, dy) > 4) moved = true;
    state.panX = startPan[0] + dx;
    state.panY = startPan[1] + dy;
    applyWorldTransform();
  });

  window.addEventListener("pointerup", () => {
    if (!panning) return;
    panning = false;
    vp.classList.remove("panning");
    if (!moved && (state.selectedCharId || state.selectedEventId)) {
      state.selectedCharId = null;
      state.selectedEventId = null;
      refreshCanvas();
    }
  });

  vp.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      const nextZoom = Math.max(0.38, Math.min(2.1, state.zoom * factor));
      const ratio = nextZoom / state.zoom;
      state.panX = mx - (mx - state.panX) * ratio;
      state.panY = my - (my - state.panY) * ratio;
      state.zoom = nextZoom;
      applyWorldTransform();
    },
    { passive: false }
  );
}

function bindEvents() {
  document.getElementById("ins-tab-era").onclick = () => switchInspectorTab("era");
  document.getElementById("ins-tab-char").onclick = () => switchInspectorTab("char");

  document.getElementById("toggle-active-only").onchange = (e) => {
    state.activeOnly = e.target.checked;
    refreshCanvas();
  };
  document.getElementById("toggle-edge-labels").onchange = (e) => {
    state.showEdgeLabels = e.target.checked;
    renderEdges();
  };

  document.getElementById("btn-relayout").onclick = () => {
    computeInitialPositions();
    refreshCanvas();
    fitGraphToViewport();
  };
  document.getElementById("btn-reset-zoom").onclick = () => fitGraphToViewport();
  document.getElementById("btn-clear-focus").onclick = () => {
    state.selectedCharId = null;
    state.selectedEventId = null;
    renderEraPanel();
    renderCharacterPanel();
    refreshCanvas();
  };

  document.getElementById("search-input").addEventListener("input", (e) => {
    state.searchQuery = e.target.value || "";
    refreshCanvas();
  });
  document.getElementById("search-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && state.searchQuery.trim()) {
      const q = state.searchQuery.trim().toLowerCase();
      const found = state.data.chronicle.characters.find(
        (c) => c.name.toLowerCase().includes(q) || (c.title || "").toLowerCase().includes(q)
      );
      if (found) selectCharacter(found.id);
    }
  });

  document.getElementById("btn-prev-era").onclick = () => setEra(state.eraIndex - 1);
  document.getElementById("btn-next-era").onclick = () => setEra(state.eraIndex + 1);

  const playBtn = document.getElementById("btn-play-era");
  playBtn.onclick = () => {
    if (state.playTimer) {
      clearInterval(state.playTimer);
      state.playTimer = null;
      playBtn.textContent = "▶ 演进";
      playBtn.classList.remove("playing");
    } else {
      playBtn.textContent = "❚❚ 暂停";
      playBtn.classList.add("playing");
      state.playTimer = setInterval(() => {
        setEra(state.eraIndex + 1);
      }, 3600);
    }
  };

  document.getElementById("btn-zoom-portrait").onclick = (e) => {
    e.stopPropagation();
    openLightbox();
  };
  document.getElementById("portrait-box").onclick = () => openLightbox();
  document.getElementById("lightbox-close").onclick = () => {
    document.getElementById("lightbox").classList.add("hidden");
  };
  document.getElementById("lightbox-backdrop").onclick = () => {
    document.getElementById("lightbox").classList.add("hidden");
  };
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.getElementById("lightbox").classList.add("hidden");
    }
  });
  window.addEventListener("resize", () => fitGraphToViewport());
}

async function main() {
  const tabSand = document.getElementById("tab-sandtable");
  const tabTime = document.getElementById("tab-timeline");
  const tabChron = document.getElementById("tab-chronicle");
  if (tabSand) tabSand.href = `/?project=${encodeURIComponent(PROJECT_NAME)}`;
  if (tabTime) tabTime.href = `/timeline?project=${encodeURIComponent(PROJECT_NAME)}`;
  if (tabChron) tabChron.href = `/chronicle?project=${encodeURIComponent(PROJECT_NAME)}`;

  const res = await fetch(`/api/chronicle/${encodeURIComponent(PROJECT_NAME)}`);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  state.data = await res.json();
  state.eraOrder = state.data.chronicle.eras.map((e) => e.id);

  document.getElementById("page-title").textContent = state.data.chronicle.title;
  document.getElementById("page-subtitle").textContent = state.data.chronicle.subtitle;

  const initEraParam = params.get("era");
  if (initEraParam) {
    const foundIdx = state.eraOrder.indexOf(initEraParam);
    if (foundIdx >= 0) state.eraIndex = foundIdx;
  }

  computeInitialPositions();
  createGraphNodes();
  renderFilterChips();
  renderTimelineDock();
  renderEraPanel();
  setupViewportInteraction();
  bindEvents();
  refreshCanvas();
  fitGraphToViewport();

  const initCharParam = params.get("char");
  if (initCharParam && state.nodeEls[initCharParam]) {
    selectCharacter(initCharParam);
  }
}

main().catch((err) => {
  console.error("Chronicle initialization failed:", err);
  document.getElementById("era-pill").textContent = "数据加载失败";
});
