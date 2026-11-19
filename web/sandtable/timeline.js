const params = new URLSearchParams(window.location.search);
const PROJECT_NAME = params.get("project") || "datang-shuanglong";
const LANE_HEAD_W = 136;
const SUB_ROW_H = 66;

const state = {
  data: null,
  eraOrder: [],
  allEvents: [], // flattened events with eraId, eraIndex, catMeta
  activeCats: new Set(),
  selectedEventId: null,
  selectedCharId: null,
  trackedCharId: null,
  zoom: 1,
  cursorPos: 3.3, // 默认落在第IV卷（并行大事最密集时刻，宇文化及线/邪王/夺璧/东宫暗网同时交汇）
  barCenters: {}, // eventId -> { x, y } relative to lanes-wrap track area
  previewStageIndex: null,
};

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function eraIdx(eraId) {
  const idx = state.eraOrder.indexOf(eraId);
  return idx === -1 ? 0 : idx;
}

function eraIndexAtPos(pos) {
  return Math.max(0, Math.min(state.eraOrder.length - 1, Math.floor(pos)));
}

function resolveStageForEraIdx(charObj, idx) {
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
  const seen = new Set();
  const list = [];
  for (const st of charObj.stageModels || []) {
    if (seen.has(st.bibleId)) continue;
    seen.add(st.bibleId);
    const asset = state.data.bibleAssets[st.bibleId];
    const imageUrl = asset && asset.images && asset.images.length > 0 ? asset.images[0] : null;
    if (imageUrl) list.push({ ...st, imageUrl });
  }
  return list;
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

function categoryMeta(catId) {
  return (
    (state.data.chronicle.eventCategories || []).find((c) => c.id === catId) || {
      id: catId,
      name: catId,
      shortName: catId,
      icon: "•",
      color: "#d6b16d",
    }
  );
}

// 同一泳道内时间区间非重叠排布算法（按真实像素宽度折算最小防撞区间）
function packLaneEvents(events, trackW, totalUnits) {
  const sorted = [...events].sort((a, b) => a.startPos - b.startPos || a.endPos - b.endPos);
  const laneEnds = [];
  const placed = [];
  const minSpan = (128 / Math.max(1, trackW)) * totalUnits;

  for (const ev of sorted) {
    const visualEnd = Math.max(ev.endPos, ev.startPos + minSpan);
    let row = 0;
    while (row < laneEnds.length && laneEnds[row] > ev.startPos - 0.02) {
      row += 1;
    }
    laneEnds[row] = visualEnd;
    placed.push({ event: ev, row });
  }
  return { rowCount: Math.max(1, laneEnds.length), placed };
}

function getTrackWidthPx() {
  const scroller = document.getElementById("gantt-scroll");
  const avail = Math.max(820, (scroller.clientWidth || window.innerWidth - 380) - LANE_HEAD_W);
  return Math.round(avail * state.zoom);
}

function renderCategoryChips() {
  const box = document.getElementById("category-chips");
  box.innerHTML = "";
  for (const cat of state.data.chronicle.eventCategories || []) {
    const btn = document.createElement("button");
    const isActive = state.activeCats.has(cat.id);
    btn.className = `cat-chip${isActive ? " active" : ""}`;
    btn.style.setProperty("--chip-color", cat.color);
    btn.innerHTML = `<span class="cat-dot"></span><span>${escapeHtml(cat.icon)} ${escapeHtml(cat.shortName)}</span>`;
    btn.onclick = () => {
      if (state.activeCats.has(cat.id)) {
        if (state.activeCats.size > 1) state.activeCats.delete(cat.id);
      } else {
        state.activeCats.add(cat.id);
      }
      renderCategoryChips();
      renderGantt();
    };
    box.appendChild(btn);
  }
}

function populateCharSelector() {
  const select = document.getElementById("char-focus-select");
  const sorted = [...state.data.chronicle.characters].sort((a, b) => {
    const ca = state.allEvents.filter((e) => e.characters.includes(a.id)).length;
    const cb = state.allEvents.filter((e) => e.characters.includes(b.id)).length;
    return cb - ca;
  });
  for (const c of sorted) {
    const count = state.allEvents.filter((e) => e.characters.includes(c.id)).length;
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = `${c.name}（${count} 桩大事）`;
    select.appendChild(opt);
  }
}

function renderRulerAndGrid(trackW) {
  const canvas = document.getElementById("gantt-canvas");
  canvas.style.width = `${LANE_HEAD_W + trackW}px`;

  const ruler = document.getElementById("ruler-track");
  // 保留游标头，替换单元格
  const cursorHead = document.getElementById("cursor-head");
  ruler.innerHTML = "";
  state.data.chronicle.eras.forEach((era, idx) => {
    const cell = document.createElement("div");
    cell.className = "ruler-cell";
    cell.title = `${era.name}（点击对齐游标到此时期）`;
    cell.innerHTML = `<div class="ruler-year">${escapeHtml(era.year)}</div><div class="ruler-name">${escapeHtml(era.shortName)}</div>`;
    cell.onclick = () => {
      state.cursorPos = idx + 0.5;
      updateCursorVisuals(trackW);
    };
    ruler.appendChild(cell);
  });
  ruler.appendChild(cursorHead);

  const grid = document.getElementById("grid-overlay");
  grid.innerHTML = "";
  for (let i = 0; i < state.data.chronicle.eras.length; i += 1) {
    const col = document.createElement("div");
    col.className = "grid-col";
    grid.appendChild(col);
  }
}

function renderGantt() {
  const trackW = getTrackWidthPx();
  const totalUnits = state.data.chronicle.eras.length;
  renderRulerAndGrid(trackW);

  const lanesBody = document.getElementById("lanes-body");
  lanesBody.innerHTML = "";
  state.barCenters = {};

  const categories = (state.data.chronicle.eventCategories || []).filter((c) => state.activeCats.has(c.id));
  let cumTop = 0;

  for (const cat of categories) {
    const catEvents = state.allEvents.filter((e) => e.category === cat.id);
    const { rowCount, placed } = packLaneEvents(catEvents, trackW, totalUnits);
    const laneH = Math.max(82, rowCount * SUB_ROW_H + 16);

    const rowEl = document.createElement("div");
    rowEl.className = "lane-row";
    rowEl.style.height = `${laneH}px`;

    const headEl = document.createElement("div");
    headEl.className = "lane-head";
    headEl.style.setProperty("--lane-color", cat.color);
    headEl.innerHTML = `
      <div class="lane-head-top"><span>${escapeHtml(cat.icon)}</span><span>${escapeHtml(cat.name.split("·")[1]?.trim() || cat.name)}</span></div>
      <div class="lane-count">${catEvents.length} 桩核心事件</div>
    `;

    const trackEl = document.createElement("div");
    trackEl.className = "lane-track";

    for (const item of placed) {
      const ev = item.event;
      const rawLeft = (ev.startPos / totalUnits) * trackW;
      const rawW = ((ev.endPos - ev.startPos) / totalUnits) * trackW;
      const widthPx = Math.min(trackW - 12, Math.max(122, rawW));
      const leftPx = Math.max(4, Math.min(rawLeft, trackW - widthPx - 6));
      const topPx = 8 + item.row * SUB_ROW_H;

      state.barCenters[ev.id] = {
        x: leftPx + widthPx * 0.5,
        y: cumTop + topPx + 30,
      };

      const bar = document.createElement("div");
      bar.className = "gantt-bar";
      bar.style.setProperty("--bar-color", cat.color);
      bar.style.left = `${leftPx}px`;
      bar.style.width = `${widthPx}px`;
      bar.style.top = `${topPx}px`;
      bar.dataset.id = ev.id;

      if (state.selectedEventId === ev.id) bar.classList.add("selected");
      if (state.trackedCharId) {
        if (ev.characters.includes(state.trackedCharId)) bar.classList.add("tracked");
        else bar.classList.add("dimmed");
      }

      const topLine = document.createElement("div");
      topLine.className = "bar-top";
      topLine.innerHTML = `<span class="bar-title" title="${escapeHtml(ev.title)}">${escapeHtml(ev.title)}</span><span class="bar-time">${escapeHtml(ev.timeLabel || "")}</span>`;

      const castRow = document.createElement("div");
      castRow.className = "bar-cast";

      const maxAvatars = widthPx < 155 ? 4 : widthPx < 220 ? 5 : 8;
      const shownChars = ev.characters.slice(0, maxAvatars);
      const stageEraIdx = eraIndexAtPos(ev.startPos);

      for (const cid of shownChars) {
        const cObj = state.data.chronicle.characters.find((c) => c.id === cid);
        if (!cObj) continue;
        const stage = resolveStageForEraIdx(cObj, stageEraIdx);
        const av = document.createElement("div");
        av.className = `mini-avatar${state.trackedCharId === cid ? " is-tracked" : ""}`;
        av.dataset.charId = cid;
        av.title = `${cObj.name} · 点击查看高清定妆照与生涯轨迹`;
        if (stage.imageUrl) {
          av.innerHTML = `<img src="${stage.imageUrl}" alt="${escapeHtml(cObj.name)}" />`;
        } else {
          av.innerHTML = `<span class="mini-seal">${escapeHtml(cObj.name.slice(0, 2))}</span>`;
        }
        av.addEventListener("click", (e) => {
          e.stopPropagation();
          trackAndInspectCharacter(cid);
        });
        castRow.appendChild(av);
      }

      if (ev.characters.length > maxAvatars) {
        const more = document.createElement("span");
        more.className = "mini-more";
        more.textContent = `+${ev.characters.length - maxAvatars}`;
        castRow.appendChild(more);
      }

      bar.appendChild(topLine);
      bar.appendChild(castRow);
      bar.addEventListener("click", () => selectEvent(ev.id));
      trackEl.appendChild(bar);
    }

    rowEl.appendChild(headEl);
    rowEl.appendChild(trackEl);
    lanesBody.appendChild(rowEl);
    cumTop += laneH;
  }

  state.totalCanvasH = cumTop;
  syncBarStates();
  updateCursorVisuals(trackW);
}

function syncBarStates() {
  const trackW = getTrackWidthPx();
  document.querySelectorAll(".gantt-bar").forEach((bar) => {
    const evId = bar.dataset.id;
    const ev = state.allEvents.find((e) => e.id === evId);
    bar.classList.toggle("selected", state.selectedEventId === evId);
    if (state.trackedCharId && ev) {
      const hit = ev.characters.includes(state.trackedCharId);
      bar.classList.toggle("tracked", hit);
      bar.classList.toggle("dimmed", !hit);
    } else {
      bar.classList.remove("tracked", "dimmed");
    }
    bar.querySelectorAll(".mini-avatar").forEach((av) => {
      av.classList.toggle("is-tracked", Boolean(state.trackedCharId && av.dataset.charId === state.trackedCharId));
    });
  });
  renderTrajectoryOverlay(trackW, state.totalCanvasH || 400);
}

function renderTrajectoryOverlay(trackW, totalH) {
  const svg = document.getElementById("trajectory-svg");
  svg.setAttribute("viewBox", `0 0 ${trackW} ${Math.max(100, totalH)}`);
  svg.style.width = `${trackW}px`;
  svg.style.height = `${Math.max(100, totalH)}px`;

  if (!state.trackedCharId) {
    svg.innerHTML = "";
    return;
  }

  const pts = state.allEvents
    .filter((ev) => ev.characters.includes(state.trackedCharId) && state.barCenters[ev.id])
    .sort((a, b) => a.startPos - b.startPos)
    .map((ev) => state.barCenters[ev.id]);

  if (pts.length < 2) {
    svg.innerHTML = "";
    return;
  }

  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length; i += 1) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const cx = (p0.x + p1.x) * 0.5;
    d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
  }

  const dots = pts
    .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#ffe8bd" stroke="#d6b16d" stroke-width="1.5" />`)
    .join("");

  svg.innerHTML = `
    <path d="${d}" fill="none" stroke="rgba(214, 177, 109, 0.72)" stroke-width="2.2" stroke-dasharray="6 4" />
    ${dots}
  `;
}

function updateCursorVisuals(trackWParam) {
  const trackW = trackWParam || getTrackWidthPx();
  const totalUnits = state.data.chronicle.eras.length;
  const clamped = Math.max(0.05, Math.min(totalUnits - 0.05, state.cursorPos));
  state.cursorPos = clamped;

  const pct = (clamped / totalUnits) * 100;
  document.getElementById("cursor-head").style.left = `${pct}%`;
  document.getElementById("cursor-line").style.left = `${LANE_HEAD_W + (clamped / totalUnits) * trackW}px`;

  const idx = eraIndexAtPos(clamped);
  const era = state.data.chronicle.eras[idx];
  const concurrent = state.allEvents.filter((ev) => clamped >= ev.startPos && clamped <= ev.endPos);

  document.getElementById("cursor-pill").textContent =
    `游标时刻：${era.shortName}（${era.year}）· 并行发生 ${concurrent.length} 桩大事`;

  const list = document.getElementById("concurrent-list");
  list.innerHTML = "";
  if (concurrent.length === 0) {
    list.innerHTML = `<span style="font-size:11px;color:#9b9588;">此时刻暂无跨越的大事件条，可左右拖动上方“游标”滑块扫描不同年月。</span>`;
    return;
  }

  for (const ev of concurrent) {
    const cat = categoryMeta(ev.category);
    const pill = document.createElement("button");
    pill.className = "concurrent-pill";
    pill.innerHTML = `<i style="background:${cat.color}"></i><span>${escapeHtml(ev.title)}</span>`;
    pill.onclick = () => selectEvent(ev.id);
    list.appendChild(pill);
  }
}

function switchInspectorTab(tab) {
  const isEv = tab === "event";
  document.getElementById("ins-tab-event").classList.toggle("active", isEv);
  document.getElementById("ins-tab-char").classList.toggle("active", !isEv);
  document.getElementById("panel-event").classList.toggle("hidden", !isEv);
  document.getElementById("panel-char").classList.toggle("hidden", isEv);
}

function selectEvent(eventId) {
  const ev = state.allEvents.find((e) => e.id === eventId);
  if (!ev) return;
  state.selectedEventId = eventId;
  switchInspectorTab("event");

  document.getElementById("event-empty").classList.add("hidden");
  document.getElementById("event-content").classList.remove("hidden");

  const cat = categoryMeta(ev.category);
  const catTag = document.getElementById("evt-cat-tag");
  catTag.textContent = `${cat.icon} ${cat.name}`;
  catTag.style.color = cat.color;
  catTag.style.borderColor = cat.color;

  document.getElementById("evt-time-tag").textContent = `${ev.timeLabel || ev.eraYear} · ${ev.eraShortName}`;
  document.getElementById("evt-title").textContent = ev.title;
  document.getElementById("evt-summary").textContent = ev.summary;
  document.getElementById("evt-outcome").textContent = ev.outcome || "推动隋末群雄格局流向下一阶段。";

  const loc = state.data.locations[ev.locationId];
  const sandLink = document.getElementById("evt-sandtable-link");
  if (loc) {
    sandLink.textContent = `📍 在 3D 沙盘查看【${loc.name}】`;
    sandLink.href = `/?project=${encodeURIComponent(PROJECT_NAME)}&location=${encodeURIComponent(loc.id)}`;
    sandLink.classList.remove("hidden");
  } else {
    sandLink.classList.add("hidden");
  }

  const graphLink = document.getElementById("evt-graph-link");
  graphLink.href = `/chronicle?project=${encodeURIComponent(PROJECT_NAME)}&era=${encodeURIComponent(ev.eraId)}`;

  document.getElementById("evt-cast-count").textContent = `(${ev.characters.length} 人)`;
  const castList = document.getElementById("evt-cast-list");
  castList.innerHTML = "";

  const stageEraIdx = eraIndexAtPos(ev.startPos);
  for (const cid of ev.characters) {
    const cObj = state.data.chronicle.characters.find((c) => c.id === cid);
    if (!cObj) continue;
    const stage = resolveStageForEraIdx(cObj, stageEraIdx);
    const card = document.createElement("div");
    card.className = "cast-card";
    card.innerHTML = `
      <div class="cast-thumb">
        ${stage.imageUrl ? `<img src="${stage.imageUrl}" alt="${escapeHtml(cObj.name)}" />` : `<span>${escapeHtml(cObj.name.slice(0, 2))}</span>`}
      </div>
      <div class="cast-info">
        <strong>${escapeHtml(cObj.name)}</strong>
        <small>${escapeHtml(cObj.title)}</small>
      </div>
    `;
    card.onclick = () => trackAndInspectCharacter(cid, stageEraIdx);
    castList.appendChild(card);
  }

  syncBarStates();
}

function trackAndInspectCharacter(charId, preferredEraIdx = null) {
  state.trackedCharId = charId;
  state.selectedCharId = charId;
  state.previewStageIndex = null;
  document.getElementById("char-focus-select").value = charId;
  document.getElementById("btn-clear-track").classList.remove("hidden");
  switchInspectorTab("char");
  renderCharacterPanel(preferredEraIdx);
  syncBarStates();
}

function renderCharacterPanel(preferredEraIdx = null) {
  const emptyEl = document.getElementById("char-empty");
  const contentEl = document.getElementById("char-content");

  if (!state.selectedCharId) {
    emptyEl.classList.remove("hidden");
    contentEl.classList.add("hidden");
    return;
  }
  const cObj = state.data.chronicle.characters.find((c) => c.id === state.selectedCharId);
  if (!cObj) return;

  emptyEl.classList.add("hidden");
  contentEl.classList.remove("hidden");

  const refIdx = preferredEraIdx !== null ? preferredEraIdx : eraIndexAtPos(state.cursorPos);
  const currentStage = resolveStageForEraIdx(cObj, refIdx);
  const uniqueStages = getUniqueStages(cObj);

  let displayImg = currentStage.imageUrl;
  let displayLabel = currentStage.stageLabel;
  if (state.previewStageIndex !== null && uniqueStages[state.previewStageIndex]) {
    displayImg = uniqueStages[state.previewStageIndex].imageUrl;
    displayLabel = uniqueStages[state.previewStageIndex].stageLabel;
  }

  const portraitImg = document.getElementById("char-portrait");
  const placeholderEl = document.getElementById("char-portrait-placeholder");
  const zoomBtn = document.getElementById("btn-zoom-portrait");
  const stageBadge = document.getElementById("char-stage-badge");

  if (displayImg) {
    portraitImg.src = displayImg;
    portraitImg.classList.remove("hidden");
    placeholderEl.classList.add("hidden");
    zoomBtn.classList.remove("hidden");
    stageBadge.textContent = displayLabel || "定妆照";
    stageBadge.classList.remove("hidden");
  } else {
    portraitImg.classList.add("hidden");
    placeholderEl.classList.remove("hidden");
    zoomBtn.classList.add("hidden");
    stageBadge.classList.add("hidden");
    document.getElementById("placeholder-glyph").textContent = cObj.name.slice(0, 2);
  }

  const switcher = document.getElementById("stage-switcher");
  if (uniqueStages.length > 1) {
    switcher.classList.remove("hidden");
    switcher.innerHTML = "";
    uniqueStages.forEach((st, idx) => {
      const btn = document.createElement("button");
      const active =
        state.previewStageIndex !== null ? state.previewStageIndex === idx : st.imageUrl === displayImg;
      btn.className = `stage-thumb-btn${active ? " active" : ""}`;
      btn.innerHTML = `<img src="${st.imageUrl}" alt="${escapeHtml(st.stageLabel)}" /><span>${escapeHtml(st.stageLabel.split("·")[0].trim())}</span>`;
      btn.onclick = () => {
        state.previewStageIndex = idx;
        renderCharacterPanel(refIdx);
      };
      switcher.appendChild(btn);
    });
  } else {
    switcher.classList.add("hidden");
    switcher.innerHTML = "";
  }

  const fMeta = factionMeta(cObj.faction);
  const fTag = document.getElementById("char-faction-tag");
  fTag.textContent = fMeta.name;
  fTag.style.color = fMeta.color;
  fTag.style.borderColor = fMeta.color;

  document.getElementById("char-graph-link").href =
    `/chronicle?project=${encodeURIComponent(PROJECT_NAME)}&char=${encodeURIComponent(cObj.id)}`;
  document.getElementById("char-name").textContent = cObj.name;
  document.getElementById("char-title").textContent = cObj.title;
  document.getElementById("char-weapon").textContent = `兵器 / 绝学：${cObj.weapon || "未记"}`;
  document.getElementById("char-summary").textContent = cObj.summary;

  const charEvts = state.allEvents
    .filter((ev) => ev.characters.includes(cObj.id))
    .sort((a, b) => a.startPos - b.startPos);

  document.getElementById("char-evt-count").textContent = `(${charEvts.length} 桩)`;
  const listBox = document.getElementById("char-timeline-list");
  listBox.innerHTML = "";
  for (const ev of charEvts) {
    const cat = categoryMeta(ev.category);
    const item = document.createElement("div");
    item.className = "traj-item";
    item.innerHTML = `
      <div class="traj-top">
        <span>${escapeHtml(cat.icon)} ${escapeHtml(ev.title)}</span>
        <span style="color:${cat.color};font-size:10.5px;flex-shrink:0;">${escapeHtml(ev.timeLabel || "")}</span>
      </div>
      <div class="traj-sub">${escapeHtml(ev.outcome || ev.summary)}</div>
    `;
    item.onclick = () => selectEvent(ev.id);
    listBox.appendChild(item);
  }
}

function setupCursorInteraction() {
  const head = document.getElementById("cursor-head");
  const ruler = document.getElementById("ruler-track");
  let dragging = false;

  const moveToClientX = (clientX) => {
    const rect = ruler.getBoundingClientRect();
    const ratio = (clientX - rect.left) / Math.max(1, rect.width);
    state.cursorPos = ratio * state.data.chronicle.eras.length;
    updateCursorVisuals();
  };

  head.addEventListener("pointerdown", (e) => {
    e.stopPropagation();
    dragging = true;
    head.setPointerCapture(e.pointerId);
  });

  window.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    moveToClientX(e.clientX);
  });

  window.addEventListener("pointerup", () => {
    dragging = false;
  });
}

function openLightbox() {
  if (!state.selectedCharId) return;
  const cObj = state.data.chronicle.characters.find((c) => c.id === state.selectedCharId);
  if (!cObj) return;
  const uniqueStages = getUniqueStages(cObj);
  const currentStage = resolveStageForEraIdx(cObj, eraIndexAtPos(state.cursorPos));
  let imageUrl = currentStage.imageUrl;
  let label = currentStage.stageLabel;
  if (state.previewStageIndex !== null && uniqueStages[state.previewStageIndex]) {
    imageUrl = uniqueStages[state.previewStageIndex].imageUrl;
    label = uniqueStages[state.previewStageIndex].stageLabel;
  }
  if (!imageUrl) return;
  document.getElementById("lightbox-img").src = imageUrl;
  document.getElementById("lightbox-title").textContent = `${cObj.name} · ${cObj.title}`;
  document.getElementById("lightbox-sub").textContent = label;
  document.getElementById("lightbox").classList.remove("hidden");
}

function bindControls() {
  document.getElementById("ins-tab-event").onclick = () => switchInspectorTab("event");
  document.getElementById("ins-tab-char").onclick = () => switchInspectorTab("char");

  document.getElementById("char-focus-select").addEventListener("change", (e) => {
    const val = e.target.value;
    if (!val) {
      state.trackedCharId = null;
      document.getElementById("btn-clear-track").classList.add("hidden");
      syncBarStates();
    } else {
      trackAndInspectCharacter(val);
    }
  });

  document.getElementById("btn-clear-track").onclick = () => {
    state.trackedCharId = null;
    document.getElementById("char-focus-select").value = "";
    document.getElementById("btn-clear-track").classList.add("hidden");
    syncBarStates();
  };

  document.querySelectorAll(".zoom-btn").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".zoom-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.zoom = Number(btn.dataset.zoom || 1);
      renderGantt();
    };
  });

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
    if (e.key === "Escape") document.getElementById("lightbox").classList.add("hidden");
  });
  window.addEventListener("resize", () => renderGantt());
}

async function main() {
  const tabSand = document.getElementById("tab-sandtable");
  const tabTime = document.getElementById("tab-timeline");
  const tabChron = document.getElementById("tab-chronicle");
  if (tabSand) tabSand.href = `/?project=${encodeURIComponent(PROJECT_NAME)}`;
  if (tabTime) tabTime.href = `/timeline?project=${encodeURIComponent(PROJECT_NAME)}`;
  if (tabChron) tabChron.href = `/chronicle?project=${encodeURIComponent(PROJECT_NAME)}`;

  const res = await fetch(`/api/chronicle/${encodeURIComponent(PROJECT_NAME)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  state.data = await res.json();
  state.eraOrder = state.data.chronicle.eras.map((e) => e.id);

  for (const cat of state.data.chronicle.eventCategories || []) {
    state.activeCats.add(cat.id);
  }

  state.allEvents = [];
  state.data.chronicle.eras.forEach((era, eraIndex) => {
    for (const ev of era.events) {
      state.allEvents.push({
        ...ev,
        eraId: era.id,
        eraIndex,
        eraYear: era.year,
        eraShortName: era.shortName,
      });
    }
  });

  renderCategoryChips();
  populateCharSelector();
  setupCursorInteraction();
  bindControls();
  renderGantt();

  // 默认选中一个最具跨卷代表性的长线事件，让右侧开屏就饱满充实
  const defaultEvt = state.allEvents.find((e) => e.id === "evt-4-2b") || state.allEvents[0];
  if (defaultEvt) {
    selectEvent(defaultEvt.id);
  }

  const initChar = params.get("char");
  if (initChar) {
    trackAndInspectCharacter(initChar);
  }
}

main().catch((err) => {
  console.error("Timeline initialization failed:", err);
  document.getElementById("cursor-pill").textContent = "数据加载失败";
});
