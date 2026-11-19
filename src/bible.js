import fs from "node:fs";
import path from "node:path";

/**
 * Resolve workspace directories for a named film project (e.g. "datang-shuanglong").
 */
export function resolveFilmProjectPaths(baseDir, projectName) {
  if (!projectName || !/^[a-zA-Z0-9_-]+$/.test(projectName)) {
    throw new Error(
      `Invalid project name "${projectName}". Use letters, numbers, hyphens, or underscores.`
    );
  }
  const projectDir = path.join(baseDir, "projects", projectName);
  return {
    name: projectName,
    dir: projectDir,
    bibleFile: path.join(projectDir, "bible.json"),
    mapsDir: path.join(projectDir, "maps"),
    charactersDir: path.join(projectDir, "characters"),
    battlesDir: path.join(projectDir, "battles"),
    storyboardsDir: path.join(projectDir, "storyboards"),
    rendersDir: path.join(projectDir, "renders"),
  };
}

/**
 * Initialize a structured project bible and standard asset folders.
 */
export function initFilmProject(baseDir, projectName, meta = {}) {
  const dirs = resolveFilmProjectPaths(baseDir, projectName);
  for (const dirPath of [
    dirs.dir,
    dirs.mapsDir,
    dirs.charactersDir,
    dirs.battlesDir,
    dirs.storyboardsDir,
    dirs.rendersDir,
  ]) {
    fs.mkdirSync(dirPath, { recursive: true });
  }

  if (!fs.existsSync(dirs.bibleFile)) {
    const bible = {
      version: 1,
      project: projectName,
      title: meta.title || projectName,
      era: meta.era || "",
      visualStyle: meta.visualStyle || "",
      colorPalette: meta.colorPalette || "",
      maps: {},
      characters: {},
      scenes: {},
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(dirs.bibleFile, JSON.stringify(bible, null, 2) + "\n", "utf8");
  }
  return dirs;
}

export function readBible(bibleFile) {
  if (!fs.existsSync(bibleFile)) {
    throw new Error(`Project bible not found: ${bibleFile}. Run "project init <name>" first.`);
  }
  return JSON.parse(fs.readFileSync(bibleFile, "utf8"));
}

export function writeBible(bibleFile, bible) {
  const next = {
    ...bible,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(bibleFile), { recursive: true });
  fs.writeFileSync(bibleFile, JSON.stringify(next, null, 2) + "\n", "utf8");
  return next;
}

/**
 * Resolve asset type ("map" | "character" | "scene") to its bible section key.
 */
export function getBibleSection(assetType) {
  const mapping = {
    map: "maps",
    character: "characters",
    scene: "scenes",
    battle: "scenes",
  };
  const section = mapping[assetType];
  if (!section) {
    throw new Error(`Unknown asset type "${assetType}". Expected: map, character, scene, battle.`);
  }
  return section;
}

/**
 * Register or update an asset entry inside bible.json.
 */
export function upsertBibleAsset(bibleFile, assetType, assetId, payload) {
  const bible = readBible(bibleFile);
  const section = getBibleSection(assetType);
  const current = bible[section] || {};
  current[assetId] = {
    ...(current[assetId] || {}),
    ...payload,
    id: assetId,
    updatedAt: new Date().toISOString(),
  };
  bible[section] = current;
  return writeBible(bibleFile, bible);
}

/**
 * Build combined visual continuity prompt anchors and reference image paths
 * from selected character/scene/map IDs in a project's bible.json.
 */
export function buildContinuityContext(
  baseDir,
  projectName,
  { characterIds = [], sceneId = "", mapId = "" } = {}
) {
  const dirs = resolveFilmProjectPaths(baseDir, projectName);
  const bible = readBible(dirs.bibleFile);
  const anchorParts = [];
  const refPaths = [];

  if (bible.visualStyle) {
    anchorParts.push(`Style Anchor: ${bible.visualStyle}`);
  }
  if (bible.era) {
    anchorParts.push(`Historical/World Era: ${bible.era}`);
  }
  if (bible.colorPalette) {
    anchorParts.push(`Color Palette: ${bible.colorPalette}`);
  }

  const collectAsset = (section, id, label) => {
    if (!id) return;
    const item = bible[section]?.[id];
    if (!item) {
      throw new Error(`Asset "${id}" not found in ${section} of project "${projectName}".`);
    }
    if (item.promptAnchor) {
      anchorParts.push(`${label} (${item.name || id}): ${item.promptAnchor}`);
    }
    const candidates = Array.isArray(item.referenceImages) && item.referenceImages.length
      ? item.referenceImages
      : Array.isArray(item.referenceImages2d) && item.referenceImages2d.length
        ? item.referenceImages2d
        : item.referenceImage
          ? [item.referenceImage]
          : [];
    for (const rel of candidates) {
      const abs = path.isAbsolute(rel) ? rel : path.join(dirs.dir, rel);
      if (fs.existsSync(abs) && !refPaths.includes(abs)) {
        refPaths.push(abs);
      }
    }
  };

  if (mapId) collectAsset("maps", mapId, "Map Geography");
  if (sceneId) collectAsset("scenes", sceneId, "Scene & Layout");
  for (const cid of characterIds) {
    collectAsset("characters", cid, "Character");
  }

  return {
    bible,
    dirs,
    anchorText: anchorParts.join("\n"),
    refPaths,
  };
}
