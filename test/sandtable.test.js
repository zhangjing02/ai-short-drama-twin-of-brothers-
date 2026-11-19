import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { startSandtableServer } from "../src/sandtable-server.js";
import { buildStaticSite } from "../scripts/build-web.mjs";

const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

async function closeServer(server) {
  server.closeAllConnections?.();
  await new Promise((resolve) => server.close(resolve));
}

test("sandtable-data.json has valid bounds, terrain features, rivers, locations and campaigns", () => {
  const dataPath = path.resolve("projects/datang-shuanglong/sandtable-data.json");
  const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));

  assert.ok(data.title);
  assert.ok(data.bounds);
  assert.ok(data.bounds.maxLon > data.bounds.minLon);
  assert.ok(data.bounds.maxLat > data.bounds.minLat);
  assert.ok(data.bounds.worldWidth > 0 && data.bounds.worldDepth > 0);

  assert.ok(Array.isArray(data.mountainRanges) && data.mountainRanges.length >= 10);
  assert.ok(Array.isArray(data.basins) && data.basins.length >= 4);
  assert.ok(Array.isArray(data.rivers) && data.rivers.length >= 5);
  for (const river of data.rivers) {
    assert.ok(river.id && river.name);
    assert.ok(Array.isArray(river.points) && river.points.length >= 2);
  }

  assert.ok(Array.isArray(data.locations) && data.locations.length >= 12);
  for (const loc of data.locations) {
    assert.ok(loc.id && loc.name && loc.faction && loc.tier);
    assert.equal(typeof loc.lon, "number");
    assert.equal(typeof loc.lat, "number");
    assert.ok(loc.history && loc.novel);
  }

  assert.ok(Array.isArray(data.campaigns) && data.campaigns.length >= 3);
  for (const camp of data.campaigns) {
    assert.ok(camp.id && camp.name);
    assert.ok(Array.isArray(camp.points) && camp.points.length >= 2);
  }
});

test("sandtable server serves static assets, project data, blocks path traversal, and captures PNGs", async () => {
  const { server, url } = await startSandtableServer({ port: 0, host: "127.0.0.1" });
  try {
    const homeRes = await fetch(`${url}/`);
    assert.equal(homeRes.status, 200);
    assert.match(homeRes.headers.get("content-type") || "", /text\/html/);
    const html = await homeRes.text();
    assert.match(html, /app\.js/);

    const threeRes = await fetch(`${url}/vendor/three/build/three.module.js`);
    assert.equal(threeRes.status, 200);
    assert.match(threeRes.headers.get("content-type") || "", /application\/javascript/);
    await threeRes.arrayBuffer();

    const dataRes = await fetch(`${url}/api/sandtable/datang-shuanglong`);
    assert.equal(dataRes.status, 200);
    const dataJson = await dataRes.json();
    assert.equal(dataJson.locations.some((loc) => loc.id === "luoyang"), true);

    const missingRes = await fetch(`${url}/api/sandtable/nonexistent-project`);
    assert.equal(missingRes.status, 404);
    await missingRes.arrayBuffer();

    const invalidProjectRes = await fetch(`${url}/api/sandtable/bad.project`);
    assert.equal(invalidProjectRes.status, 400);
    await invalidProjectRes.arrayBuffer();

    const traversalVendor = await fetch(`${url}/vendor/three/..%2F..%2Fpackage.json`);
    assert.equal(traversalVendor.status, 404);
    await traversalVendor.arrayBuffer();

    const traversalWeb = await fetch(`${url}/..%2F..%2F.env`);
    assert.equal(traversalWeb.status, 404);
    await traversalWeb.arrayBuffer();
  } finally {
    await closeServer(server);
  }

  // Test POST /api/capture/:project using an isolated temp rootDir
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "sandtable-capture-"));
  const capSrv = await startSandtableServer({ port: 0, host: "127.0.0.1", rootDir: tmpRoot });
  try {
    const badRes = await fetch(`${capSrv.url}/api/capture/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ imageDataUrl: "not-a-png", label: "luoyang" }),
    });
    assert.equal(badRes.status, 400);
    await badRes.arrayBuffer();

    const okRes = await fetch(`${capSrv.url}/api/capture/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageDataUrl: `data:image/png;base64,${SAMPLE_PNG_BASE64}`,
        label: "luoyang view!",
      }),
    });
    assert.equal(okRes.status, 200);
    const payload = await okRes.json();
    assert.equal(payload.ok, true);
    assert.match(payload.relativePath, /^maps\/sandtable-luoyang-view-.*\.png$/);
    assert.ok(fs.existsSync(payload.filePath));
    const savedBytes = fs.readFileSync(payload.filePath);
    assert.equal(savedBytes.subarray(0, 4).toString("hex"), "89504e47");
  } finally {
    await closeServer(capSrv.server);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("chronicle-data.json links valid eras, characters, relations, and sandtable locations", () => {
  const chronicle = JSON.parse(
    fs.readFileSync(path.resolve("projects/datang-shuanglong/chronicle-data.json"), "utf8")
  );
  const sandtable = JSON.parse(
    fs.readFileSync(path.resolve("projects/datang-shuanglong/sandtable-data.json"), "utf8")
  );
  const bible = JSON.parse(
    fs.readFileSync(path.resolve("projects/datang-shuanglong/bible.json"), "utf8")
  );

  const eraIds = new Set(chronicle.eras.map((e) => e.id));
  const charIds = new Set(chronicle.characters.map((c) => c.id));
  const locIds = new Set(sandtable.locations.map((l) => l.id));
  const factionIds = new Set(chronicle.factions.map((f) => f.id));
  const relTypeIds = new Set(chronicle.relationTypes.map((r) => r.id));
  const catIds = new Set((chronicle.eventCategories || []).map((c) => c.id));

  assert.equal(catIds.size, 5);
  assert.ok(chronicle.eras.length >= 6);
  assert.ok(chronicle.characters.length >= 28);
  assert.ok(chronicle.relations.length >= 40);

  for (const era of chronicle.eras) {
    assert.ok(locIds.has(era.focusLocationId), `Invalid era location: ${era.focusLocationId}`);
    for (const ev of era.events) {
      assert.ok(locIds.has(ev.locationId), `Invalid event location: ${ev.locationId}`);
      assert.ok(catIds.has(ev.category), `Invalid event category: ${ev.category}`);
      assert.equal(typeof ev.startPos, "number");
      assert.equal(typeof ev.endPos, "number");
      assert.ok(ev.endPos > ev.startPos, `Invalid event time span: ${ev.id}`);
      assert.ok(ev.timeLabel && ev.outcome, `Missing timeLabel/outcome: ${ev.id}`);
      for (const cid of ev.characters) {
        assert.ok(charIds.has(cid), `Unknown event character: ${cid}`);
      }
    }
  }

  for (const c of chronicle.characters) {
    assert.ok(factionIds.has(c.faction), `Invalid faction: ${c.faction}`);
    assert.ok(eraIds.has(c.appearsFrom) && eraIds.has(c.appearsTo));
    for (const st of c.stageModels || []) {
      assert.ok(eraIds.has(st.era));
      assert.ok(bible.characters[st.bibleId], `Missing bibleId: ${st.bibleId}`);
    }
  }

  for (const r of chronicle.relations) {
    assert.ok(charIds.has(r.source) && charIds.has(r.target), `Invalid relation edge: ${r.id}`);
    assert.ok(relTypeIds.has(r.type), `Invalid relation type: ${r.type}`);
    assert.ok(eraIds.has(r.fromEra) && eraIds.has(r.toEra));
  }
});

test("chronicle server routes serve page, aggregated API, and safe character images only", async () => {
  const { server, url } = await startSandtableServer({ port: 0, host: "127.0.0.1" });
  try {
    const pageRes = await fetch(`${url}/chronicle`);
    assert.equal(pageRes.status, 200);
    assert.match(pageRes.headers.get("content-type") || "", /text\/html/);
    assert.match(await pageRes.text(), /chronicle\.js/);

    const timeRes = await fetch(`${url}/timeline`);
    assert.equal(timeRes.status, 200);
    assert.match(timeRes.headers.get("content-type") || "", /text\/html/);
    assert.match(await timeRes.text(), /timeline\.js/);

    const apiRes = await fetch(`${url}/api/chronicle/datang-shuanglong`);
    assert.equal(apiRes.status, 200);
    const payload = await apiRes.json();
    assert.ok(payload.chronicle.eras.length >= 7);
    assert.ok(payload.bibleAssets.hou_xibai.images[0].endsWith("hou_xibai-2d-2026-11-19T09-00-51.jpg"));

    const imgRes = await fetch(`${url}${payload.bibleAssets.hou_xibai.images[0]}`);
    assert.equal(imgRes.status, 200);
    assert.match(imgRes.headers.get("content-type") || "", /image\/jpeg/);
    const imgBytes = Buffer.from(await imgRes.arrayBuffer());
    assert.ok(imgBytes.length > 10000);

    // 禁止读取非图像文件（如 bible.json）与路径穿越
    const jsonDenyRes = await fetch(`${url}/projects/datang-shuanglong/bible.json`);
    assert.equal(jsonDenyRes.status, 404);
    await jsonDenyRes.arrayBuffer();

    const travRes = await fetch(`${url}/projects/datang-shuanglong/characters/..%2F..%2F.env`);
    assert.equal(travRes.status, 404);
    await travRes.arrayBuffer();
  } finally {
    await closeServer(server);
  }
});

test("buildStaticSite generates complete self-contained Netlify bundle", () => {
  const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), "ai-film-dist-"));
  try {
    const res = buildStaticSite({ outDir: tmpOut });
    assert.ok(res.projectsBuilt.includes("datang-shuanglong"));
    assert.equal(res.copiedImages, 28);
    for (const rel of [
      "index.html",
      "chronicle.html",
      "timeline.html",
      "_redirects",
      "vendor/three/build/three.module.js",
      "vendor/three/build/three.core.js",
      "vendor/three/examples/jsm/controls/OrbitControls.js",
      "api/sandtable/datang-shuanglong.json",
      "api/chronicle/datang-shuanglong.json",
    ]) {
      assert.ok(fs.existsSync(path.join(tmpOut, rel)), `Missing dist file: ${rel}`);
    }
  } finally {
    fs.rmSync(tmpOut, { recursive: true, force: true });
  }
});
