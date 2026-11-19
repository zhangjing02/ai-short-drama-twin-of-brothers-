import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const MIME_TYPES = Object.freeze({
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
});

function sendJson(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(data));
}

function safeResolveUnder(baseDir, relPath) {
  const cleanRel = decodeURIComponent(relPath.split("?")[0]).replace(/^\/+/, "");
  const fullPath = path.resolve(baseDir, cleanRel);
  if (fullPath !== baseDir && !fullPath.startsWith(baseDir + path.sep)) {
    return null;
  }
  return fullPath;
}

function serveStaticFile(res, filePath) {
  if (!filePath || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    sendJson(res, 404, { error: "Not found" });
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const cacheControl = ALLOWED_MEDIA_EXTS.has(ext) ? "public, max-age=3600" : "no-store";
  res.writeHead(200, {
    "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
    "Cache-Control": cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
}

function readRequestBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const ALLOWED_MEDIA_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);

/**
 * 聚合指定项目的编年史剧情、人物定妆资产与沙盘地点名录。
 */
export function buildChroniclePayload(projectDir, project) {
  const chroniclePath = path.join(projectDir, "chronicle-data.json");
  if (!fs.existsSync(chroniclePath)) {
    return null;
  }
  const chronicle = JSON.parse(fs.readFileSync(chroniclePath, "utf8"));
  const biblePath = path.join(projectDir, "bible.json");
  const bibleAssets = {};
  if (fs.existsSync(biblePath)) {
    const bible = JSON.parse(fs.readFileSync(biblePath, "utf8"));
    for (const [id, entry] of Object.entries(bible.characters || {})) {
      bibleAssets[id] = {
        id,
        name: entry.name || id,
        role: entry.role || "",
        images: (entry.referenceImages2d || []).map(
          (rel) => `/projects/${encodeURIComponent(project)}/${rel.replace(/^\/+/, "")}`
        ),
        updatedAt: entry.updatedAt || null,
      };
    }
  }
  const sandtablePath = path.join(projectDir, "sandtable-data.json");
  const locations = {};
  if (fs.existsSync(sandtablePath)) {
    const st = JSON.parse(fs.readFileSync(sandtablePath, "utf8"));
    for (const loc of st.locations || []) {
      locations[loc.id] = { id: loc.id, name: loc.name, faction: loc.faction, color: loc.color };
    }
  }
  return { project, chronicle, bibleAssets, locations };
}

export function createSandtableServer({ rootDir = PROJECT_ROOT } = {}) {
  const webDir = path.join(rootDir, "web", "sandtable");
  const threeDir = path.join(rootDir, "node_modules", "three");

  return http.createServer(async (req, res) => {
    const reqPath = (req.url || "/").split("?")[0];

    try {
      if (req.method === "GET" && (reqPath === "/" || reqPath === "/index.html")) {
        serveStaticFile(res, path.join(webDir, "index.html"));
        return;
      }

      if (req.method === "GET" && (reqPath === "/chronicle" || reqPath === "/chronicle.html")) {
        serveStaticFile(res, path.join(webDir, "chronicle.html"));
        return;
      }

      if (req.method === "GET" && (reqPath === "/timeline" || reqPath === "/timeline.html")) {
        serveStaticFile(res, path.join(webDir, "timeline.html"));
        return;
      }

      if (req.method === "GET" && reqPath.startsWith("/vendor/three/")) {
        const sub = reqPath.slice("/vendor/three/".length);
        serveStaticFile(res, safeResolveUnder(threeDir, sub));
        return;
      }

      if (req.method === "GET" && reqPath.startsWith("/projects/")) {
        const rest = reqPath.slice("/projects/".length);
        const slashIdx = rest.indexOf("/");
        if (slashIdx <= 0) {
          sendJson(res, 404, { error: "Not found" });
          return;
        }
        const project = rest.slice(0, slashIdx);
        const relAsset = rest.slice(slashIdx + 1);
        if (!/^[a-zA-Z0-9_-]+$/.test(project)) {
          sendJson(res, 400, { error: "Invalid project name" });
          return;
        }
        const projectDir = path.join(rootDir, "projects", project);
        const resolved = safeResolveUnder(projectDir, relAsset);
        if (!resolved || !ALLOWED_MEDIA_EXTS.has(path.extname(resolved).toLowerCase())) {
          sendJson(res, 404, { error: "Not found" });
          return;
        }
        serveStaticFile(res, resolved);
        return;
      }

      if (req.method === "GET" && reqPath.startsWith("/api/chronicle/")) {
        const project = reqPath.slice("/api/chronicle/".length);
        if (!/^[a-zA-Z0-9_-]+$/.test(project)) {
          sendJson(res, 400, { error: "Invalid project name" });
          return;
        }
        const projectDir = path.join(rootDir, "projects", project);
        const payload = buildChroniclePayload(projectDir, project);
        if (!payload) {
          sendJson(res, 404, { error: `Chronicle data not found for project "${project}"` });
          return;
        }
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(JSON.stringify(payload));
        return;
      }

      if (req.method === "GET" && reqPath.startsWith("/api/sandtable/")) {
        const project = reqPath.slice("/api/sandtable/".length);
        if (!/^[a-zA-Z0-9_-]+$/.test(project)) {
          sendJson(res, 400, { error: "Invalid project name" });
          return;
        }
        const dataPath = path.join(rootDir, "projects", project, "sandtable-data.json");
        if (!fs.existsSync(dataPath)) {
          sendJson(res, 404, { error: `Sandtable data not found for project "${project}"` });
          return;
        }
        serveStaticFile(res, dataPath);
        return;
      }

      if (req.method === "POST" && reqPath.startsWith("/api/capture/")) {
        const project = reqPath.slice("/api/capture/".length);
        if (!/^[a-zA-Z0-9_-]+$/.test(project)) {
          sendJson(res, 400, { error: "Invalid project name" });
          return;
        }
        const body = JSON.parse(await readRequestBody(req));
        const dataUrl = String(body.imageDataUrl || "");
        const match = dataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
        if (!match) {
          sendJson(res, 400, { error: "Expected base64 PNG data URL" });
          return;
        }
        const mapsDir = path.join(rootDir, "projects", project, "maps");
        fs.mkdirSync(mapsDir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
        const tag = String(body.label || "view")
          .replace(/[^a-zA-Z0-9_-]+/g, "-")
          .slice(0, 24);
        const fileName = `sandtable-${tag}-${stamp}.png`;
        const filePath = path.join(mapsDir, fileName);
        fs.writeFileSync(filePath, Buffer.from(match[1], "base64"));
        sendJson(res, 200, { ok: true, filePath, relativePath: `maps/${fileName}` });
        return;
      }

      if (req.method === "GET") {
        serveStaticFile(res, safeResolveUnder(webDir, reqPath));
        return;
      }

      sendJson(res, 405, { error: "Method not allowed" });
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });
}

export function startSandtableServer({
  port = Number(process.env.PORT || 3847),
  host = "127.0.0.1",
  rootDir = PROJECT_ROOT,
} = {}) {
  const server = createSandtableServer({ rootDir });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      const addr = server.address();
      resolve({ server, port: addr.port, url: `http://${host}:${addr.port}` });
    });
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const project = process.argv[2] || "datang-shuanglong";
  startSandtableServer().then(({ url }) => {
    console.log(`3D 军事沙盘服务已启动: ${url}/?project=${encodeURIComponent(project)}`);
  });
}
