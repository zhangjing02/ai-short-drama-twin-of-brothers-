import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildChroniclePayload } from "../src/sandtable-server.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function copyFileEnsuringDir(src, dest) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

export function buildStaticSite({ rootDir = ROOT, outDir = path.join(ROOT, "dist") } = {}) {
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // 1. Copy static web UI files
  const webDir = path.join(rootDir, "web", "sandtable");
  for (const name of fs.readdirSync(webDir)) {
    const src = path.join(webDir, name);
    if (fs.statSync(src).isFile()) {
      copyFileEnsuringDir(src, path.join(outDir, name));
    }
  }

  // 2. Copy minimal Three.js runtime dependencies
  const threeFiles = [
    ["build/three.module.js", "vendor/three/build/three.module.js"],
    ["build/three.core.js", "vendor/three/build/three.core.js"],
    ["examples/jsm/controls/OrbitControls.js", "vendor/three/examples/jsm/controls/OrbitControls.js"],
  ];
  for (const [srcRel, destRel] of threeFiles) {
    const src = path.join(rootDir, "node_modules", "three", srcRel);
    if (fs.existsSync(src)) {
      copyFileEnsuringDir(src, path.join(outDir, destRel));
    }
  }

  // 3. Export project API JSONs and referenced character portrait images
  const projectsRoot = path.join(rootDir, "projects");
  let copiedImages = 0;
  const projectsBuilt = [];

  if (fs.existsSync(projectsRoot)) {
    for (const project of fs.readdirSync(projectsRoot)) {
      const projectDir = path.join(projectsRoot, project);
      if (!fs.statSync(projectDir).isDirectory()) continue;

      const sandtablePath = path.join(projectDir, "sandtable-data.json");
      if (fs.existsSync(sandtablePath)) {
        copyFileEnsuringDir(sandtablePath, path.join(outDir, "api", "sandtable", `${project}.json`));
      }

      const payload = buildChroniclePayload(projectDir, project);
      if (payload) {
        const destApi = path.join(outDir, "api", "chronicle", `${project}.json`);
        fs.mkdirSync(path.dirname(destApi), { recursive: true });
        fs.writeFileSync(destApi, JSON.stringify(payload));

        for (const asset of Object.values(payload.bibleAssets)) {
          for (const urlPath of asset.images || []) {
            const prefix = `/projects/${encodeURIComponent(project)}/`;
            if (!urlPath.startsWith(prefix)) continue;
            const rel = decodeURIComponent(urlPath.slice(prefix.length));
            const srcImg = path.join(projectDir, rel);
            if (fs.existsSync(srcImg)) {
              copyFileEnsuringDir(srcImg, path.join(outDir, "projects", project, rel));
              copiedImages += 1;
            }
          }
        }
        projectsBuilt.push(project);
      }
    }
  }

  // 4. Write Netlify _redirects inside dist/ so direct directory deploys also rewrite cleanly
  const redirects = [
    "/chronicle  /chronicle.html  200",
    "/timeline   /timeline.html   200",
    "/api/sandtable/:project  /api/sandtable/:project.json  200",
    "/api/chronicle/:project  /api/chronicle/:project.json  200",
  ].join("\n") + "\n";
  fs.writeFileSync(path.join(outDir, "_redirects"), redirects);

  return { outDir, projectsBuilt, copiedImages };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = buildStaticSite();
  console.log(
    `静态站点构建完成 -> ${result.outDir} (项目: ${result.projectsBuilt.join(", ")}, 角色定妆图: ${result.copiedImages} 张)`
  );
}
