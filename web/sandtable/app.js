import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const params = new URLSearchParams(window.location.search);
const PROJECT_NAME = params.get("project") || "datang-shuanglong";

const CAMERA_PRESETS = {
  overview: { lon: 113.8, lat: 31.4, offset: [0, 92, 82] },
  central: { lon: 111.5, lat: 34.6, offset: [2, 24, 26] },
  yangzhou: { lon: 118.9, lat: 32.1, offset: [5, 18, 21] },
  feima: { lon: 110.2, lat: 31.65, offset: [4, 18, 20] },
  lingnan: { lon: 113.26, lat: 23.13, offset: [4, 19, 22] },
  north: { lon: 117.8, lat: 39.6, offset: [-4, 42, 46] },
};

function resolvePresetPose(presetKey, data) {
  const p = CAMERA_PRESETS[presetKey] || CAMERA_PRESETS.overview;
  const { x, z } = lonLatToXZ(p.lon, p.lat, data.bounds);
  const y = presetKey === "overview" ? 0 : Math.max(0.4, computeTerrainHeight(p.lon, p.lat, data) * 0.5);
  return {
    target: [x, y + 1.0, z],
    pos: [x + p.offset[0], y + p.offset[1], z + p.offset[2]],
  };
}

const state = {
  data: null,
  selectedId: null,
  labels: [],
  riverLabels: [],
  flags: [],
  cityMeshes: [],
  flyAnim: null,
  showLabels: true,
};

function lonLatToXZ(lon, lat, bounds) {
  const x =
    ((lon - bounds.minLon) / (bounds.maxLon - bounds.minLon) - 0.5) * bounds.worldWidth;
  const z =
    (0.5 - (lat - bounds.minLat) / (bounds.maxLat - bounds.minLat)) * bounds.worldDepth;
  return { x, z };
}

function hash2D(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2D(ix, iz);
  const b = hash2D(ix + 1, iz);
  const c = hash2D(ix, iz + 1);
  const d = hash2D(ix + 1, iz + 1);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm(x, z) {
  let v = 0;
  let amp = 0.55;
  let freq = 1;
  for (let i = 0; i < 4; i += 1) {
    v += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.08;
    amp *= 0.48;
  }
  return v;
}

function xzToLonLat(x, z, bounds) {
  const lon = bounds.minLon + (x / bounds.worldWidth + 0.5) * (bounds.maxLon - bounds.minLon);
  const lat = bounds.minLat + (0.5 - z / bounds.worldDepth) * (bounds.maxLat - bounds.minLat);
  return { lon, lat };
}

function pointToSegmentDistSq(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy || 1e-6;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return dx * dx + dy * dy;
}

function riverCarveDepth(lon, lat, data) {
  let minD2 = 999;
  for (const river of data.rivers) {
    const pts = river.points;
    for (let i = 0; i < pts.length - 1; i += 1) {
      const d2 = pointToSegmentDistSq(lon, lat, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d2 < minD2) minD2 = d2;
    }
  }
  return minD2 < 0.28 ? -0.34 * Math.exp(-minD2 / 0.05) : 0;
}

/**
 * Smooth historical East Asia coastline check returning positive land factor (0 = sea, 1 = deep inland).
 */
function computeCoastMask(lon, lat) {
  const basePts = [
    [42.8, 129.0],
    [40.6, 124.2],
    [39.8, 121.3],
    [39.0, 118.2],
    [38.0, 117.7],
    [36.5, 119.5],
    [34.8, 119.3],
    [32.1, 121.6],
    [30.3, 121.5],
    [28.0, 121.1],
    [25.5, 119.6],
    [23.3, 116.8],
    [21.6, 111.5],
    [20.2, 108.5],
  ];

  let eastLimit = basePts[basePts.length - 1][1];
  if (lat >= basePts[0][0]) {
    eastLimit = basePts[0][1];
  } else {
    for (let i = 0; i < basePts.length - 1; i += 1) {
      const [latA, lonA] = basePts[i];
      const [latB, lonB] = basePts[i + 1];
      if (lat <= latA && lat >= latB) {
        const t = (latA - lat) / (latA - latB);
        eastLimit = lonA + (lonB - lonA) * t;
        break;
      }
    }
  }

  let distFromCoast = eastLimit - lon;

  // Smooth Shandong Peninsula jut
  const shandong =
    1.85 * Math.exp(-(Math.pow((lon - 120.8) / 1.85, 2) + Math.pow((lat - 37.1) / 0.82, 2)));
  // Smooth Liaodong Peninsula
  const liaodong =
    1.65 * Math.exp(-(Math.pow((lon - 122.3) / 1.15, 2) + Math.pow((lat - 39.7) / 1.0, 2)));
  // Smooth Korean Peninsula bridge
  const korea =
    2.45 * Math.exp(-(Math.pow((lon - 126.7) / 1.55, 2) + Math.pow((lat - 37.8) / 2.65, 2)));
  // Bohai Gulf subtle indentation
  const bohai =
    1.75 * Math.exp(-(Math.pow((lon - 119.7) / 1.4, 2) + Math.pow((lat - 38.8) / 0.85, 2)));

  distFromCoast += shandong + liaodong - bohai;
  const mainland = THREE.MathUtils.clamp(distFromCoast / 1.15, 0, 1);
  const peninsula = THREE.MathUtils.clamp((korea - 0.55) / 0.85, 0, 1);
  return Math.max(mainland, peninsula);
}

function computeTerrainHeight(lon, lat, data) {
  const coast = computeCoastMask(lon, lat);
  if (coast <= 0.015) {
    return -1.35;
  }

  let h = 1.12;
  for (const m of data.mountainRanges) {
    const dx = (lon - m.lon) / m.rx;
    const dz = (lat - m.lat) / m.rz;
    const d2 = dx * dx + dz * dz;
    if (d2 < 9) {
      h += m.height * Math.exp(-d2);
    }
  }
  for (const b of data.basins) {
    const dx = (lon - b.lon) / b.rx;
    const dz = (lat - b.lat) / b.rz;
    const d2 = dx * dx + dz * dz;
    if (d2 < 8) {
      h += b.depth * Math.exp(-d2);
    }
  }

  const ridge = Math.abs(fbm(lon * 0.48, lat * 0.48));
  h += (1 - ridge) * 1.35 * Math.min(1, Math.max(0.25, h / 4.8));
  h += riverCarveDepth(lon, lat, data);

  if (lat > 40.0) h += 0.85;

  return Math.max(0.18, h) * coast - (1 - coast) * 1.15;
}

function colorForHeight(h, lon, lat) {
  if (h < 0.06) return new THREE.Color("#1f5366");
  const patch = valueNoise(lon * 1.15, lat * 1.15) * 0.08 - 0.04;
  const contourBand = Math.abs((h * 1.8) % 1 - 0.5) < 0.045 ? -0.05 : 0;

  let c;
  if (h < 0.72) {
    c = lat < 32.8 ? new THREE.Color("#4a6244") : new THREE.Color("#736b4d");
  } else if (h < 2.2) {
    c = lat < 31.5 ? new THREE.Color("#526445") : new THREE.Color("#847553");
  } else if (h < 4.4) {
    c = new THREE.Color("#6e5f47");
  } else if (h < 7.0) {
    c = new THREE.Color("#5d5347");
  } else {
    c = new THREE.Color("#9e998f");
  }
  c.offsetHSL(0, patch * 0.4, patch + contourBand);
  return c;
}

function buildTerrainMesh(data) {
  const { bounds } = data;
  const segX = 240;
  const segZ = 190;
  const geom = new THREE.PlaneGeometry(bounds.worldWidth, bounds.worldDepth, segX, segZ);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i += 1) {
    const vx = pos.getX(i);
    const vz = pos.getZ(i);
    const lon = bounds.minLon + (vx / bounds.worldWidth + 0.5) * (bounds.maxLon - bounds.minLon);
    const lat = bounds.minLat + (0.5 - vz / bounds.worldDepth) * (bounds.maxLat - bounds.minLat);

    const h = computeTerrainHeight(lon, lat, data);
    pos.setY(i, h);

    const c = colorForHeight(h, lon, lat);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geom.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.88,
    metalness: 0.06,
  });
  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}

function buildSandtableFrame(bounds) {
  const group = new THREE.Group();
  const w = bounds.worldWidth;
  const d = bounds.worldDepth;
  const frameThickness = 4.2;
  const frameHeight = 6.0;

  const woodMat = new THREE.MeshStandardMaterial({
    color: "#2b1d14",
    roughness: 0.72,
    metalness: 0.12,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: "#b48b48",
    roughness: 0.35,
    metalness: 0.8,
  });

  const rails = [
    [w + frameThickness * 2, frameHeight, frameThickness, 0, -1.6, -(d / 2 + frameThickness / 2)],
    [w + frameThickness * 2, frameHeight, frameThickness, 0, -1.6, d / 2 + frameThickness / 2],
    [frameThickness, frameHeight, d, -(w / 2 + frameThickness / 2), -1.6, 0],
    [frameThickness, frameHeight, d, w / 2 + frameThickness / 2, -1.6, 0],
  ];
  for (const [rw, rh, rd, rx, ry, rz] of rails) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, rh, rd), woodMat);
    rail.position.set(rx, ry, rz);
    rail.receiveShadow = true;
    group.add(rail);
  }

  // Brass corner brackets
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(5.2, 6.4, 5.2), brassMat);
      cap.position.set(sx * (w / 2 + frameThickness / 2), -1.5, sz * (d / 2 + frameThickness / 2));
      group.add(cap);
    }
  }

  // Ocean / water base plane
  const seaMat = new THREE.MeshPhysicalMaterial({
    color: "#154254",
    roughness: 0.25,
    metalness: 0.15,
    transparent: true,
    opacity: 0.88,
  });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(w, d), seaMat);
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = -0.15;
  sea.receiveShadow = true;
  group.add(sea);

  return group;
}

function buildRivers(data) {
  const group = new THREE.Group();
  const labels = [];

  for (const river of data.rivers) {
    const rawPts = river.points.map(([lon, lat]) => {
      const { x, z } = lonLatToXZ(lon, lat, data.bounds);
      return new THREE.Vector3(x, 0, z);
    });
    const xzCurve = new THREE.CatmullRomCurve3(rawPts);
    const sampled3D = [];
    const steps = 96;
    for (let i = 0; i <= steps; i += 1) {
      const p = xzCurve.getPoint(i / steps);
      const { lon, lat } = xzToLonLat(p.x, p.z, data.bounds);
      const y = Math.max(0.08, computeTerrainHeight(lon, lat, data) + 0.16);
      sampled3D.push(new THREE.Vector3(p.x, y, p.z));
    }

    const riverCurve = new THREE.CatmullRomCurve3(sampled3D);
    const radius = Math.max(0.24, river.width * 0.56);
    const tubeGeo = new THREE.TubeGeometry(riverCurve, 96, radius, 6, false);
    const pos = tubeGeo.attributes.position;
    for (let i = 0; i < pos.count; i += 1) {
      const vx = pos.getX(i);
      const vz = pos.getZ(i);
      const { lon, lat } = xzToLonLat(vx, vz, data.bounds);
      const groundY = Math.max(0.06, computeTerrainHeight(lon, lat, data));
      const vy = pos.getY(i);
      pos.setY(i, groundY + 0.08 + Math.max(0, (vy - groundY) * 0.32));
    }
    tubeGeo.computeVertexNormals();

    const tubeMat = new THREE.MeshStandardMaterial({
      color: river.id === "grand_canal" ? "#56bfd4" : "#3a9cb5",
      roughness: 0.18,
      metalness: 0.25,
      emissive: new THREE.Color("#1d5f73"),
      emissiveIntensity: 0.45,
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    group.add(tube);

    const midPoint = riverCurve.getPoint(0.5);
    labels.push({ name: river.name, worldPos: midPoint.clone().add(new THREE.Vector3(0, 0.8, 0)) });
  }
  return { group, labels };
}

function buildForestClusters(data) {
  const treeGeo = new THREE.ConeGeometry(0.32, 0.95, 5);
  treeGeo.translate(0, 0.48, 0);
  const treeMat = new THREE.MeshStandardMaterial({
    color: "#2c462f",
    roughness: 0.9,
    metalness: 0.02,
  });

  const maxTrees = 650;
  const inst = new THREE.InstancedMesh(treeGeo, treeMat, maxTrees);
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  let count = 0;

  for (let attempt = 0; attempt < 2600 && count < maxTrees; attempt += 1) {
    const u = hash2D(attempt * 1.17, 7.31);
    const v = hash2D(13.9, attempt * 2.03);
    const lon = data.bounds.minLon + 1.2 + u * (data.bounds.maxLon - data.bounds.minLon - 2.4);
    const lat = data.bounds.minLat + 1.2 + v * (data.bounds.maxLat - data.bounds.minLat - 2.4);

    if (computeCoastMask(lon, lat) < 0.8) continue;
    const h = computeTerrainHeight(lon, lat, data);
    if (h < 1.15 || h > 5.8) continue;
    if (riverCarveDepth(lon, lat, data) < -0.05) continue;

    // Skip immediate city footprints
    let nearCity = false;
    for (const loc of data.locations) {
      if (Math.hypot(lon - loc.lon, lat - loc.lat) < 0.75) {
        nearCity = true;
        break;
      }
    }
    if (nearCity) continue;

    const { x, z } = lonLatToXZ(lon, lat, data.bounds);
    const s = 0.75 + hash2D(lon, lat) * 0.75;
    dummy.position.set(x, h - 0.05, z);
    dummy.scale.set(s, s * (lat < 33 ? 1.15 : 0.95), s);
    dummy.rotation.y = hash2D(lat, lon) * Math.PI * 2;
    dummy.updateMatrix();
    inst.setMatrixAt(count, dummy.matrix);

    color.set(lat < 33 ? "#2f4e32" : "#3a4b2f").offsetHSL(0, 0, (hash2D(lon * 2, lat) - 0.5) * 0.08);
    inst.setColorAt(count, color);
    count += 1;
  }

  inst.count = count;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  inst.castShadow = true;
  return inst;
}

function createCityModel(loc, basePos) {
  const group = new THREE.Group();
  group.position.copy(basePos);

  const stoneMat = new THREE.MeshStandardMaterial({ color: "#9c8f7b", roughness: 0.8 });
  const roofMat = new THREE.MeshStandardMaterial({ color: "#322e2b", roughness: 0.65 });
  const goldMat = new THREE.MeshStandardMaterial({ color: "#caa055", metalness: 0.65, roughness: 0.35 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: loc.color,
    emissive: new THREE.Color(loc.color).multiplyScalar(0.32),
    roughness: 0.45,
  });

  if (loc.id === "turkic_court") {
    // Nomadic royal yurt cluster
    const yurtPositions = [
      [0, 0, 1.05],
      [-1.15, 0.4, 0.65],
      [1.15, -0.35, 0.65],
      [-0.6, -1.0, 0.55],
    ];
    for (const [yx, yz, sc] of yurtPositions) {
      const drum = new THREE.Mesh(
        new THREE.CylinderGeometry(0.75 * sc, 0.8 * sc, 0.6 * sc, 10),
        new THREE.MeshStandardMaterial({ color: "#d5cbb8", roughness: 0.85 })
      );
      drum.position.set(yx, 0.3 * sc, yz);
      const dome = new THREE.Mesh(
        new THREE.ConeGeometry(0.8 * sc, 0.55 * sc, 10),
        sc > 0.9 ? goldMat : accentMat
      );
      dome.position.set(yx, 0.85 * sc, yz);
      group.add(drum, dome);
    }
  } else if (loc.tier === "capital") {
    const outerWall = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.85, 3.0), stoneMat);
    outerWall.position.y = 0.42;
    outerWall.castShadow = true;
    group.add(outerWall);

    for (const cx of [-1.35, 1.35]) {
      for (const cz of [-1.35, 1.35]) {
        const tower = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.25, 0.55), stoneMat);
        tower.position.set(cx, 0.62, cz);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.4, 4), roofMat);
        cap.rotation.y = Math.PI / 4;
        cap.position.set(cx, 1.42, cz);
        group.add(tower, cap);
      }
    }

    const keep = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.45, 1.15), stoneMat);
    keep.position.y = 1.15;
    keep.castShadow = true;
    group.add(keep);

    const lowerEave = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.42, 4), roofMat);
    lowerEave.rotation.y = Math.PI / 4;
    lowerEave.position.y = 1.85;
    const upperRoof = new THREE.Mesh(new THREE.ConeGeometry(0.82, 0.58, 4), roofMat);
    upperRoof.rotation.y = Math.PI / 4;
    upperRoof.position.y = 2.28;
    group.add(lowerEave, upperRoof);
  } else if (loc.tier === "pass") {
    const leftWall = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.3, 1.8), stoneMat);
    leftWall.position.set(-0.8, 0.65, 0);
    const rightWall = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.3, 1.8), stoneMat);
    rightWall.position.set(0.8, 0.65, 0);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.6, 1.0), roofMat);
    bridge.position.y = 1.35;
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 8, 8),
      new THREE.MeshBasicMaterial({ color: "#ff9b3d" })
    );
    beacon.position.set(-0.85, 1.75, 0);
    group.add(leftWall, rightWall, bridge, beacon);
  } else {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.25, 0.85, 6), stoneMat);
    base.position.y = 0.42;
    base.castShadow = true;
    const keep = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.75, 0.85), stoneMat);
    keep.position.y = 0.95;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(0.95, 0.7, 6), roofMat);
    roof.position.y = 1.48;
    group.add(base, keep, roof);
  }

  // Flagpole & swaying banner
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 3.3, 6), goldMat);
  pole.position.set(0.95, 1.85, 0.95);
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.74, 4, 1), accentMat);
  banner.material.side = THREE.DoubleSide;
  banner.position.set(1.65, 3.05, 0.95);
  group.add(pole, banner);

  // Invisible hit sphere for easy clicking
  const hitMesh = new THREE.Mesh(
    new THREE.SphereGeometry(2.5, 8, 8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  hitMesh.position.y = 1.2;
  hitMesh.userData.location = loc;
  group.add(hitMesh);

  return { group, banner, hitMesh };
}

function buildCampaigns(data) {
  const group = new THREE.Group();
  for (const camp of data.campaigns) {
    const rawPts = camp.points.map(([lon, lat]) => {
      const { x, z } = lonLatToXZ(lon, lat, data.bounds);
      return new THREE.Vector3(x, 0, z);
    });
    const xzCurve = new THREE.CatmullRomCurve3(rawPts);
    const sampled3D = [];
    for (let i = 0; i <= 56; i += 1) {
      const p = xzCurve.getPoint(i / 56);
      const { lon, lat } = xzToLonLat(p.x, p.z, data.bounds);
      const y = Math.max(0.65, computeTerrainHeight(lon, lat, data) + 0.95);
      sampled3D.push(new THREE.Vector3(p.x, y, p.z));
    }
    const curve = new THREE.CatmullRomCurve3(sampled3D);
    const tube = new THREE.Mesh(
      new THREE.TubeGeometry(curve, 64, 0.17, 6, false),
      new THREE.MeshBasicMaterial({ color: camp.color, transparent: true, opacity: 0.88 })
    );
    group.add(tube);

    const end = curve.getPoint(0.98);
    const tangent = curve.getTangent(0.98);
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.46, 1.15, 8),
      new THREE.MeshBasicMaterial({ color: camp.color })
    );
    cone.position.copy(end);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent.normalize());
    group.add(cone);
  }
  return group;
}

function selectLocation(loc, controls) {
  state.selectedId = loc.id;
  for (const item of state.labels) {
    item.el.classList.toggle("active", item.loc.id === loc.id);
  }
  const panel = document.getElementById("detail-panel");
  panel.classList.remove("hidden");
  document.getElementById("detail-faction").textContent = loc.faction;
  document.getElementById("detail-name").textContent = loc.name;
  document.getElementById("detail-coords").textContent = `坐标: ${loc.lon.toFixed(2)}°E, ${loc.lat.toFixed(2)}°N`;
  document.getElementById("detail-troops").textContent = `兵力/定位: ${loc.troops}`;
  document.getElementById("detail-history").textContent = loc.history;
  document.getElementById("detail-novel").textContent = loc.novel;

  document.getElementById("focus-detail-btn").onclick = () => {
    const { x, z } = lonLatToXZ(loc.lon, loc.lat, state.data.bounds);
    const y = Math.max(0.5, computeTerrainHeight(loc.lon, loc.lat, state.data));
    flyTo([x + 6, y + 15, z + 18], [x, y + 1, z]);
  };
}

function flyTo(pos, target) {
  state.flyAnim = {
    targetPos: new THREE.Vector3(...pos),
    targetLook: new THREE.Vector3(...target),
    progress: 0,
  };
}

async function main() {
  const res = await fetch(`/api/sandtable/${encodeURIComponent(PROJECT_NAME)}`);
  const data = await res.json();
  state.data = data;
  document.getElementById("map-title").textContent = data.title;

  const container = document.getElementById("viewport");
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#0c0d10");
  scene.fog = new THREE.FogExp2("#0c0d10", 0.0034);

  const overviewPose = resolvePresetPose("overview", data);
  const camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.5, 450);
  camera.position.set(...overviewPose.pos);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.maxPolarAngle = Math.PI * 0.46;
  controls.minDistance = 8;
  controls.maxDistance = 175;
  controls.target.set(...overviewPose.target);
  controls.addEventListener("start", () => {
    state.flyAnim = null;
  });

  // Studio-war-tent dual lighting
  scene.add(new THREE.HemisphereLight("#c2d4e8", "#594838", 0.72));
  const keyLight = new THREE.DirectionalLight("#ffd9a8", 2.05);
  keyLight.position.set(55, 78, 45);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  keyLight.shadow.camera.left = -85;
  keyLight.shadow.camera.right = 85;
  keyLight.shadow.camera.top = 70;
  keyLight.shadow.camera.bottom = -70;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight("#84b2de", 0.75);
  rimLight.position.set(-60, 42, -55);
  scene.add(rimLight);

  const terrain = buildTerrainMesh(data);
  scene.add(terrain);
  scene.add(buildSandtableFrame(data.bounds));
  scene.add(buildForestClusters(data));

  const wireOverlay = new THREE.Mesh(
    terrain.geometry,
    new THREE.MeshBasicMaterial({ color: "#e5c384", wireframe: true, transparent: true, opacity: 0.14 })
  );
  wireOverlay.position.y = 0.05;
  wireOverlay.visible = false;
  scene.add(wireOverlay);

  const { group: riversGroup, labels: riverLabelData } = buildRivers(data);
  scene.add(riversGroup);

  const campaignsGroup = buildCampaigns(data);
  scene.add(campaignsGroup);

  const labelsLayer = document.getElementById("labels-layer");
  for (const rl of riverLabelData) {
    const el = document.createElement("div");
    el.className = "river-label";
    el.textContent = rl.name;
    labelsLayer.appendChild(el);
    state.riverLabels.push({ el, worldPos: rl.worldPos });
  }

  for (const loc of data.locations) {
    const { x, z } = lonLatToXZ(loc.lon, loc.lat, data.bounds);
    const y = Math.max(0.2, computeTerrainHeight(loc.lon, loc.lat, data));
    const basePos = new THREE.Vector3(x, y, z);
    const { group, banner, hitMesh } = createCityModel(loc, basePos);
    scene.add(group);
    state.flags.push(banner);
    state.cityMeshes.push(hitMesh);

    const el = document.createElement("div");
    el.className = "city-label";
    el.innerHTML = `<span class="city-dot" style="background:${loc.color}"></span><span>${loc.name}</span>`;
    el.onclick = () => selectLocation(loc, controls);
    labelsLayer.appendChild(el);
    state.labels.push({ loc, el, worldPos: basePos.clone().add(new THREE.Vector3(0, 3.6, 0)) });
  }

  // Raycaster click on 3D city models
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downXY = null;
  renderer.domElement.addEventListener("pointerdown", (e) => {
    downXY = [e.clientX, e.clientY];
  });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!downXY) return;
    if (Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 6) return;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -(e.clientY / window.innerHeight) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(state.cityMeshes);
    if (hits.length > 0 && hits[0].object.userData.location) {
      selectLocation(hits[0].object.userData.location, controls);
    }
  });

  // UI hooks
  document.getElementById("close-detail").onclick = () => {
    document.getElementById("detail-panel").classList.add("hidden");
  };
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".preset-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (CAMERA_PRESETS[btn.dataset.preset]) {
        const pose = resolvePresetPose(btn.dataset.preset, data);
        flyTo(pose.pos, pose.target);
      }
    };
  });
  document.getElementById("toggle-labels").onchange = (e) => {
    state.showLabels = e.target.checked;
    labelsLayer.style.display = state.showLabels ? "block" : "none";
  };
  document.getElementById("toggle-rivers").onchange = (e) => {
    riversGroup.visible = e.target.checked;
  };
  document.getElementById("toggle-campaigns").onchange = (e) => {
    campaignsGroup.visible = e.target.checked;
  };
  document.getElementById("toggle-wire").onchange = (e) => {
    wireOverlay.visible = e.target.checked;
  };

  document.getElementById("capture-btn").onclick = async () => {
    const statusEl = document.getElementById("capture-status");
    statusEl.textContent = "正在导出纯净沙盘视口图...";
    renderer.render(scene, camera);
    const imageDataUrl = renderer.domElement.toDataURL("image/png");
    const activeBtn = document.querySelector(".preset-btn.active");
    const label = activeBtn ? activeBtn.dataset.preset : "custom";
    try {
      const resp = await fetch(`/api/capture/${encodeURIComponent(PROJECT_NAME)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ imageDataUrl, label }),
      });
      if (resp.ok) {
        const json = await resp.json();
        statusEl.textContent = json.ok ? `已保存至项目: ${json.relativePath}` : `导出失败: ${json.error}`;
        return;
      }
    } catch {
      // 静态托管环境自动降级为浏览器本地下载 PNG
    }
    const link = document.createElement("a");
    link.href = imageDataUrl;
    link.download = `sandtable-${label}.png`;
    link.click();
    statusEl.textContent = `已触发浏览器下载: sandtable-${label}.png`;
  };

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  const proj = new THREE.Vector3();
  const clock = new THREE.Clock();

  function animate() {
    requestAnimationFrame(animate);
    const t = clock.getElapsedTime();

    if (state.flyAnim) {
      state.flyAnim.progress += 0.05;
      camera.position.lerp(state.flyAnim.targetPos, 0.12);
      controls.target.lerp(state.flyAnim.targetLook, 0.12);
      if (camera.position.distanceTo(state.flyAnim.targetPos) < 0.25) {
        state.flyAnim = null;
      }
    }
    controls.update();

    for (let i = 0; i < state.flags.length; i += 1) {
      state.flags[i].rotation.y = Math.sin(t * 2.8 + i) * 0.16;
    }

    if (state.showLabels) {
      for (const item of state.labels) {
        proj.copy(item.worldPos).project(camera);
        if (proj.z > 1) {
          item.el.style.display = "none";
        } else {
          item.el.style.display = "flex";
          item.el.style.left = `${(proj.x * 0.5 + 0.5) * window.innerWidth}px`;
          item.el.style.top = `${(-proj.y * 0.5 + 0.5) * window.innerHeight}px`;
        }
      }
      for (const rl of state.riverLabels) {
        proj.copy(rl.worldPos).project(camera);
        if (proj.z > 1) {
          rl.el.style.display = "none";
        } else {
          rl.el.style.display = "block";
          rl.el.style.left = `${(proj.x * 0.5 + 0.5) * window.innerWidth}px`;
          rl.el.style.top = `${(-proj.y * 0.5 + 0.5) * window.innerHeight}px`;
        }
      }
    }

    renderer.render(scene, camera);
  }

  const tabSandtable = document.getElementById("tab-sandtable");
  const tabTimeline = document.getElementById("tab-timeline");
  const tabChronicle = document.getElementById("tab-chronicle");
  if (tabSandtable) tabSandtable.href = `/?project=${encodeURIComponent(PROJECT_NAME)}`;
  if (tabTimeline) tabTimeline.href = `/timeline?project=${encodeURIComponent(PROJECT_NAME)}`;
  if (tabChronicle) tabChronicle.href = `/chronicle?project=${encodeURIComponent(PROJECT_NAME)}`;

  const focusLocationId = params.get("location");
  if (focusLocationId) {
    const targetLoc = data.locations.find((l) => l.id === focusLocationId);
    if (targetLoc) {
      selectLocation(targetLoc, controls);
      const { x, z } = lonLatToXZ(targetLoc.lon, targetLoc.lat, data.bounds);
      const y = Math.max(0.5, computeTerrainHeight(targetLoc.lon, targetLoc.lat, data));
      flyTo([x + 6, y + 15, z + 18], [x, y + 1, z]);
    }
  }

  animate();
}

main().catch((err) => {
  console.error("Sandtable initialization failed:", err);
});
