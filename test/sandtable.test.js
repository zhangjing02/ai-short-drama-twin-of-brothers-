import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { startSandtableServer } from "../src/sandtable-server.js";

const SAMPLE_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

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

    const dataRes = await fetch(`${url}/api/sandtable/datang-shuanglong`);
    assert.equal(dataRes.status, 200);
    const dataJson = await dataRes.json();
    assert.equal(dataJson.locations.some((loc) => loc.id === "luoyang"), true);

    const missingRes = await fetch(`${url}/api/sandtable/nonexistent-project`);
    assert.equal(missingRes.status, 404);

    const invalidProjectRes = await fetch(`${url}/api/sandtable/bad.project`);
    assert.equal(invalidProjectRes.status, 400);

    const traversalVendor = await fetch(`${url}/vendor/three/..%2F..%2Fpackage.json`);
    assert.equal(traversalVendor.status, 404);

    const traversalWeb = await fetch(`${url}/..%2F..%2F.env`);
    assert.equal(traversalWeb.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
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
    await new Promise((resolve) => capSrv.server.close(resolve));
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
