import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { buildTerrainPark } from "./park.js";
import { attachExtraCharacterRigs, buildTieredCelebrationFX } from "./extras.js";
import { buildPlayfulMinimap } from "./minimap.js";
import { initMultiplayer } from "./multiplayer.js";
import { createAudioEngine } from "./audio.js";

const FIRE_PTS = 200000;
const RAINBOW_PTS = 500000;
const CONFETTI_PTS = 1000000;
const GEAR_ORDER = ["skis", "snowboard", "patrol", "medic"];
const GEAR_LABELS = {
  skis: "Skis",
  snowboard: "Snowboard",
  patrol: "Ski Patrol",
  medic: "Medic Sled",
};
const LIFT_SPEED_MULT = 6;
const FOG_COLOR_HEX = 0xd2e5f6;
const FOG_DENSITY = 0.000016;

const DIFFICULTY_HEX = {
  novice: "#16a34a",
  easy: "#16a34a",
  intermediate: "#2563eb",
  advanced: "#111827",
  expert: "#09090b",
  freeride: "#09090b",
};

const DIFFICULTY_INT = {
  novice: 0x16a34a,
  easy: 0x16a34a,
  intermediate: 0x2563eb,
  advanced: 0x111827,
  expert: 0x09090b,
  freeride: 0x09090b,
};

let meta = null;
let heights = null;
let worldData = null;
const activeLifts = [];
const keys = Object.create(null);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

export function getTerrainHeight(x, z) {
  const u = THREE.MathUtils.clamp((x + meta.sizeX * 0.5) / meta.sizeX, 0, 1);
  const v = THREE.MathUtils.clamp((z + meta.sizeZ * 0.5) / meta.sizeZ, 0, 1);
  const fx = u * (meta.gridW - 1);
  const fz = v * (meta.gridH - 1);
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const x1 = Math.min(x0 + 1, meta.gridW - 1);
  const z1 = Math.min(z0 + 1, meta.gridH - 1);
  const tx = fx - x0;
  const tz = fz - z0;

  const h00 = heights[z0 * meta.gridW + x0];
  const h10 = heights[z0 * meta.gridW + x1];
  const h01 = heights[z1 * meta.gridW + x0];
  const h11 = heights[z1 * meta.gridW + x1];

  return (h00 + (h10 - h00) * tx) * (1 - tz) + (h01 + (h11 - h01) * tx) * tz;
}

export function getTerrainNormal(x, z, out = new THREE.Vector3()) {
  const eps = 2.5;
  const hL = getTerrainHeight(x - eps, z);
  const hR = getTerrainHeight(x + eps, z);
  const hD = getTerrainHeight(x, z + eps);
  const hU = getTerrainHeight(x, z - eps);
  return out.set(hL - hR, 2 * eps, hU - hD).normalize();
}

function buildSkyDome(sunDir) {
  const geo = new THREE.SphereGeometry(78000, 36, 24);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir.clone().normalize() },
      uZenith: { value: new THREE.Color(0x144685) },
      uMid: { value: new THREE.Color(0x5596d4) },
      uHorizon: { value: new THREE.Color(FOG_COLOR_HEX) },
      uGround: { value: new THREE.Color(0x9fb8d1) },
      uSunColor: { value: new THREE.Color(0xfff6dc) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uGround;
      uniform vec3 uSunColor;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col;
        if (h < 0.0) {
          col = mix(uHorizon, uGround, clamp(-h * 3.0, 0.0, 1.0));
        } else {
          col = mix(uHorizon, uMid, smoothstep(0.0, 0.24, h));
          col = mix(col, uZenith, smoothstep(0.18, 0.85, h));
        }
        float sunAmt = max(dot(d, uSunDir), 0.0);
        col += uSunColor * pow(sunAmt, 12.0) * 0.28;
        col += uSunColor * pow(sunAmt, 260.0) * 1.1;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}

function buildAlpineEnvMap(renderer, sunDir) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(buildSkyDome(sunDir));
  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

function buildVistaTerrain(vistaMeta, vistaHeights, lakeMask) {
  const W = vistaMeta.gridW;
  const H = vistaMeta.gridH;
  const geom = new THREE.PlaneGeometry(vistaMeta.sizeX, vistaMeta.sizeZ, W - 1, H - 1);
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  const hx = meta.sizeX * 0.5;
  const hz = meta.sizeZ * 0.5;

  for (let i = 0; i < pos.count; i++) {
    const wx = pos.getX(i) + vistaMeta.offsetX;
    const wz = pos.getZ(i) + vistaMeta.offsetZ;
    let y = vistaHeights[i];

    if (lakeMask[i] === 1) {
      y = vistaMeta.lakeY - 22.0;
    } else {
      const inX = Math.abs(wx) < hx;
      const inZ = Math.abs(wz) < hz;
      if (inX && inZ) {
        const edgeDist = Math.min(hx - Math.abs(wx), hz - Math.abs(wz));
        const sink = 5.0 + THREE.MathUtils.smoothstep(edgeDist, 0, 260) * 75.0;
        y -= sink;
      } else {
        const outDist = Math.hypot(Math.max(0, Math.abs(wx) - hx), Math.max(0, Math.abs(wz) - hz));
        if (outDist < 380) {
          y -= 5.0 * (1 - outDist / 380);
        }
      }
    }

    pos.setY(i, y);
  }

  geom.computeVertexNormals();
  const normals = geom.attributes.normal;
  const colors = new Float32Array(pos.count * 3);

  const snowCol = new THREE.Color(0xf0f5fb);
  const pineSnowCol = new THREE.Color(0x526b5c);
  const deepPineCol = new THREE.Color(0x314a3c);
  const graniteCol = new THREE.Color(0x5d6776);
  const desertCol = new THREE.Color(0x9b907d);
  const lakeBedCol = new THREE.Color(0x9a9380);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    if (lakeMask[i] === 1) {
      colors[i * 3] = lakeBedCol.r;
      colors[i * 3 + 1] = lakeBedCol.g;
      colors[i * 3 + 2] = lakeBedCol.b;
      continue;
    }

    const ny = normals.getY(i);
    const wx = pos.getX(i) + vistaMeta.offsetX;
    const absElev = meta.minElev + vistaHeights[i];

    if (absElev < 1760 && wx > 27000) {
      const t = THREE.MathUtils.clamp((1760 - absElev) / 220, 0, 1);
      tmp.copy(pineSnowCol).lerp(desertCol, t * 0.85);
    } else if (absElev >= 2320) {
      const snowT = THREE.MathUtils.clamp((absElev - 2320) / 260, 0, 1);
      tmp.copy(pineSnowCol).lerp(snowCol, 0.55 + snowT * 0.45);
    } else {
      const elevT = THREE.MathUtils.clamp((absElev - 1895) / 425, 0, 1);
      tmp.copy(deepPineCol).lerp(pineSnowCol, 0.35 + elevT * 0.45);
      tmp.lerp(snowCol, elevT * 0.48);
    }

    if (ny < 0.88) {
      const rockT = THREE.MathUtils.clamp((0.88 - ny) / 0.16, 0, 0.82);
      tmp.lerp(graniteCol, rockT);
    }

    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const mesh = new THREE.Mesh(
    geom,
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.94,
      metalness: 0.0,
    })
  );
  mesh.position.set(vistaMeta.offsetX, 0, vistaMeta.offsetZ);
  return mesh;
}

function buildLakeTahoeWater(vistaMeta, lakeMask, sunDir) {
  const W = vistaMeta.gridW;
  const H = vistaMeta.gridH;

  const shoreDist = new Float32Array(W * H);
  shoreDist.fill(-1);
  const queue = [];

  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      const idx = r * W + c;
      if (lakeMask[idx] === 0) {
        shoreDist[idx] = 0;
        queue.push(idx);
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const idx = queue[head++];
    const d = shoreDist[idx];
    if (d >= 7) continue;
    const r = (idx / W) | 0;
    const c = idx - r * W;

    if (r > 0) {
      const n = idx - W;
      if (shoreDist[n] < 0) { shoreDist[n] = d + 1; queue.push(n); }
    }
    if (r < H - 1) {
      const n = idx + W;
      if (shoreDist[n] < 0) { shoreDist[n] = d + 1; queue.push(n); }
    }
    if (c > 0) {
      const n = idx - 1;
      if (shoreDist[n] < 0) { shoreDist[n] = d + 1; queue.push(n); }
    }
    if (c < W - 1) {
      const n = idx + 1;
      if (shoreDist[n] < 0) { shoreDist[n] = d + 1; queue.push(n); }
    }
  }

  const positions = [];
  const shoreAttr = [];
  const indices = [];
  const vertMap = new Int32Array(W * H).fill(-1);

  const cellX = vistaMeta.sizeX / (W - 1);
  const cellZ = vistaMeta.sizeZ / (H - 1);
  const startX = vistaMeta.offsetX - vistaMeta.sizeX * 0.5;
  const startZ = vistaMeta.offsetZ - vistaMeta.sizeZ * 0.5;
  const waterY = vistaMeta.lakeY;

  function getVert(r, c) {
    const idx = r * W + c;
    let vIdx = vertMap[idx];
    if (vIdx !== -1) return vIdx;
    vIdx = positions.length / 3;
    vertMap[idx] = vIdx;
    positions.push(startX + c * cellX, waterY, startZ + r * cellZ);
    const sd = shoreDist[idx] < 0 ? 7 : shoreDist[idx];
    shoreAttr.push(THREE.MathUtils.clamp(sd / 6.0, 0, 1));
    return vIdx;
  }

  for (let r = 0; r < H - 1; r++) {
    for (let c = 0; c < W - 1; c++) {
      const i00 = r * W + c;
      const i10 = i00 + 1;
      const i01 = i00 + W;
      const i11 = i01 + 1;
      if (lakeMask[i00] || lakeMask[i10] || lakeMask[i01] || lakeMask[i11]) {
        const v00 = getVert(r, c);
        const v10 = getVert(r, c + 1);
        const v01 = getVert(r + 1, c);
        const v11 = getVert(r + 1, c + 1);
        indices.push(v00, v01, v10, v10, v01, v11);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("aShore", new THREE.Float32BufferAttribute(shoreAttr, 1));
  geo.setIndex(indices);

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
    uDeepColor: { value: new THREE.Color(0x0a3478) },
    uMidColor: { value: new THREE.Color(0x11529e) },
    uShoreColor: { value: new THREE.Color(0x289eb8) },
    uSkyColor: { value: new THREE.Color(0x7fb4e8) },
    uFogColor: { value: new THREE.Color(FOG_COLOR_HEX) },
    uFogDensity: { value: FOG_DENSITY },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    fog: false,
    vertexShader: `
      attribute float aShore;
      varying vec3 vWorldPos;
      varying float vShore;
      void main() {
        vShore = aShore;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uShoreColor;
      uniform vec3 uSkyColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;
      varying vec3 vWorldPos;
      varying float vShore;

      void main() {
        vec3 toCam = cameraPosition - vWorldPos;
        float dist = length(toCam);
        vec3 V = toCam / max(dist, 0.001);

        vec2 p = vWorldPos.xz;
        float w1 = sin(p.x * 0.018 + p.y * 0.011 + uTime * 1.15);
        float w2 = cos(p.x * 0.031 - p.y * 0.024 + uTime * 0.85);
        float w3 = sin(p.x * 0.006 + p.y * 0.009 - uTime * 0.45);
        vec3 N = normalize(vec3((w1 * 0.028 + w2 * 0.02), 1.0, (w2 * 0.026 + w3 * 0.022)));

        vec3 waterCol = mix(uShoreColor, uMidColor, smoothstep(0.05, 0.48, vShore));
        waterCol = mix(waterCol, uDeepColor, smoothstep(0.35, 1.0, vShore));

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        vec3 col = mix(waterCol, uSkyColor, clamp(fresnel * 0.62, 0.08, 0.65));

        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 140.0);
        float broadSpec = pow(max(dot(N, H), 0.0), 18.0);
        col += vec3(1.0, 0.96, 0.86) * (spec * 1.15 + broadSpec * 0.14);

        float fogAmt = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
        col = mix(col, uFogColor, clamp(fogAmt, 0.0, 0.9));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return {
    mesh,
    update(dt) {
      uniforms.uTime.value += dt;
    },
  };
}

function buildSnowDetailTextures() {
  const size = 256;
  const hField = new Float32Array(size * size);
  const rand = mulberry32(41417);

  const coarse = 16;
  const cGrid = new Float32Array(coarse * coarse);
  for (let i = 0; i < cGrid.length; i++) cGrid[i] = rand();

  function samplePeriodic(grid, n, u, v) {
    const fx = ((u % 1) + 1) % 1 * n;
    const fz = ((v % 1) + 1) % 1 * n;
    const x0 = Math.floor(fx) % n;
    const z0 = Math.floor(fz) % n;
    const x1 = (x0 + 1) % n;
    const z1 = (z0 + 1) % n;
    const tx = fx - Math.floor(fx);
    const tz = fz - Math.floor(fz);
    const sx = tx * tx * (3 - 2 * tx);
    const sz = tz * tz * (3 - 2 * tz);
    const v00 = grid[z0 * n + x0];
    const v10 = grid[z0 * n + x1];
    const v01 = grid[z1 * n + x0];
    const v11 = grid[z1 * n + x1];
    return (v00 + (v10 - v00) * sx) * (1 - sz) + (v01 + (v11 - v01) * sx) * sz;
  }

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = samplePeriodic(cGrid, coarse, u, v);
      const n2 = samplePeriodic(cGrid, coarse, u * 3.0 + 0.3, v * 3.0 + 0.7);
      const fine = rand();
      hField[y * size + x] = n1 * 0.58 + n2 * 0.28 + fine * 0.14;
    }
  }

  const nCanvas = document.createElement("canvas");
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext("2d");
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement("canvas");
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext("2d");
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;

      const dx = (hField[y * size + xp] - hField[y * size + xm]) * 2.4;
      const dy = (hField[yp * size + x] - hField[ym * size + x]) * 2.4;
      const invLen = 1 / Math.hypot(dx, dy, 1);

      const idx = (y * size + x) * 4;
      nImg.data[idx] = Math.floor(((-dx * invLen) * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.floor(((-dy * invLen) * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.floor(((1 * invLen) * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      const glint = rand() > 0.968 ? 38 : Math.floor(185 + hField[y * size + x] * 48);
      rImg.data[idx] = glint;
      rImg.data[idx + 1] = glint;
      rImg.data[idx + 2] = glint;
      rImg.data[idx + 3] = 255;
    }
  }
  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const repX = Math.max(80, Math.round(meta.sizeX / 28));
  const repZ = Math.max(80, Math.round(meta.sizeZ / 28));

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(repX, repZ);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(Math.round(repX * 1.35), Math.round(repZ * 1.35));

  return { normalMap, roughnessMap };
}

function buildSurfaceMasks(world) {
  const RES = 768;
  const blocked = new Uint8Array(RES * RES);
  const groomed = new Uint8Array(RES * RES);
  const cellM = Math.max(meta.sizeX, meta.sizeZ) / RES;

  const toCellX = (wx) =>
    Math.max(0, Math.min(RES - 1, Math.floor(((wx + meta.sizeX * 0.5) / meta.sizeX) * (RES - 1))));
  const toCellZ = (wz) =>
    Math.max(0, Math.min(RES - 1, Math.floor(((wz + meta.sizeZ * 0.5) / meta.sizeZ) * (RES - 1))));

  function markDisk(grid, wx, wz, radiusM) {
    const rCells = Math.ceil(radiusM / cellM);
    const cx = toCellX(wx);
    const cz = toCellZ(wz);
    const rSq = rCells * rCells;
    for (let dz = -rCells; dz <= rCells; dz++) {
      const gz = cz + dz;
      if (gz < 0 || gz >= RES) continue;
      for (let dx = -rCells; dx <= rCells; dx++) {
        if (dx * dx + dz * dz > rSq) continue;
        const gx = cx + dx;
        if (gx < 0 || gx >= RES) continue;
        grid[gz * RES + gx] = 1;
      }
    }
  }

  function markPolyline(grid, points, radiusM) {
    const stepM = Math.max(3, radiusM * 0.45);
    for (let i = 0; i < points.length - 1; i++) {
      const [x1, z1] = points[i];
      const [x2, z2] = points[i + 1];
      const dist = Math.hypot(x2 - x1, z2 - z1);
      const steps = Math.max(1, Math.ceil(dist / stepM));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        markDisk(grid, x1 + (x2 - x1) * t, z1 + (z2 - z1) * t, radiusM);
      }
    }
  }

  for (const run of world.runs) {
    const diff = run.difficulty;
    const clearR = diff === "novice" || diff === "easy" ? 21 : diff === "intermediate" ? 17 : 12;
    const groomR = diff === "novice" || diff === "easy" ? 13 : diff === "intermediate" ? 11 : 8;
    markPolyline(blocked, run.points, clearR);
    markPolyline(groomed, run.points, groomR);
  }

  for (const lift of world.lifts) {
    markPolyline(blocked, lift.points, 16);
    if (lift.points.length >= 2) {
      markDisk(blocked, lift.points[0][0], lift.points[0][1], 28);
      markDisk(groomed, lift.points[0][0], lift.points[0][1], 24);
      const last = lift.points[lift.points.length - 1];
      markDisk(blocked, last[0], last[1], 26);
      markDisk(groomed, last[0], last[1], 22);
    }
  }

  for (const b of world.buildings) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of b.points) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const pad = 12;
    const gx0 = toCellX(minX - pad);
    const gx1 = toCellX(maxX + pad);
    const gz0 = toCellZ(minZ - pad);
    const gz1 = toCellZ(maxZ + pad);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        blocked[gz * RES + gx] = 1;
        groomed[gz * RES + gx] = 1;
      }
    }
  }

  return {
    isBlocked(x, z) {
      return blocked[toCellZ(z) * RES + toCellX(x)] === 1;
    },
    isGroomed(x, z) {
      return groomed[toCellZ(z) * RES + toCellX(x)] === 1;
    },
  };
}

function buildTerrainMesh(runs, renderer) {
  const geom = new THREE.PlaneGeometry(
    meta.sizeX,
    meta.sizeZ,
    meta.gridW - 1,
    meta.gridH - 1
  );
  geom.rotateX(-Math.PI / 2);

  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heights[i]);
  geom.computeVertexNormals();
  const normals = geom.attributes.normal;

  const baseCanvas = document.createElement("canvas");
  baseCanvas.width = meta.gridW;
  baseCanvas.height = meta.gridH;
  const bCtx = baseCanvas.getContext("2d");
  const img = bCtx.createImageData(meta.gridW, meta.gridH);
  const data = img.data;
  const rand = mulberry32(77312);

  for (let i = 0; i < pos.count; i++) {
    const nx = normals.getX(i);
    const ny = normals.getY(i);
    const nz = normals.getZ(i);
    const elev = heights[i];

    const sunDot = Math.max(0, nx * 0.45 + ny * 0.78 + nz * 0.42);
    const windVar = Math.sin(pos.getX(i) * 0.03 + pos.getZ(i) * 0.025) * 4;
    let r = 212 + sunDot * 25 + windVar;
    let g = 224 + sunDot * 21 + windVar;
    let b = 239 + sunDot * 14 + windVar * 0.5;

    if (ny < 0.79) {
      const rockT = THREE.MathUtils.clamp((0.79 - ny) / 0.2, 0, 1);
      const strata = 0.8 + 0.2 * Math.sin(elev * 0.42) + (rand() - 0.5) * 0.14;
      const gr = 74 * strata;
      const gg = 81 * strata;
      const gb = 92 * strata;
      r = r + (gr - r) * rockT;
      g = g + (gg - g) * rockT;
      b = b + (gb - b) * rockT;
    }

    data[i * 4] = Math.min(255, Math.max(0, r));
    data[i * 4 + 1] = Math.min(255, Math.max(0, g));
    data[i * 4 + 2] = Math.min(255, Math.max(0, b));
    data[i * 4 + 3] = 255;
  }
  bCtx.putImageData(img, 0, 0);

  const TEX_SIZE = renderer.capabilities.maxTextureSize >= 4096 ? 4096 : 2048;
  const texCanvas = document.createElement("canvas");
  texCanvas.width = TEX_SIZE;
  texCanvas.height = TEX_SIZE;
  const ctx = texCanvas.getContext("2d");
  ctx.drawImage(baseCanvas, 0, 0, TEX_SIZE, TEX_SIZE);

  const pxPerMeter = TEX_SIZE / Math.max(meta.sizeX, meta.sizeZ);
  const toTexX = (wx) => ((wx + meta.sizeX * 0.5) / meta.sizeX) * TEX_SIZE;
  const toTexY = (wz) => ((wz + meta.sizeZ * 0.5) / meta.sizeZ) * TEX_SIZE;

  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  const drawRunPath = (points) => {
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
      const tx = toTexX(points[i][0]);
      const ty = toTexY(points[i][1]);
      if (i === 0) ctx.moveTo(tx, ty);
      else ctx.lineTo(tx, ty);
    }
    ctx.stroke();
  };

  for (const run of runs) {
    if (!run.points || run.points.length < 2) continue;
    const d = run.difficulty;
    const widthM = d === "novice" || d === "easy" ? 26 : d === "intermediate" ? 22 : 17;
    ctx.strokeStyle = DIFFICULTY_HEX[d] ?? "#2563eb";
    ctx.globalAlpha = 0.58;
    ctx.lineWidth = widthM * pxPerMeter;
    drawRunPath(run.points);
  }

  for (const run of runs) {
    if (!run.points || run.points.length < 2) continue;
    const d = run.difficulty;
    const innerM = d === "novice" || d === "easy" ? 21.5 : d === "intermediate" ? 17.5 : 13.0;
    ctx.strokeStyle = "#ffffff";
    ctx.globalAlpha = 0.96;
    ctx.lineWidth = innerM * pxPerMeter;
    drawRunPath(run.points);
  }

  ctx.setLineDash([12, 16]);
  for (const run of runs) {
    if (!run.points || run.points.length < 2) continue;
    ctx.strokeStyle = DIFFICULTY_HEX[run.difficulty] ?? "#2563eb";
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = Math.max(2.0, 2.2 * pxPerMeter);
    drawRunPath(run.points);
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1.0;

  const terrainTex = new THREE.CanvasTexture(texCanvas);
  terrainTex.colorSpace = THREE.SRGBColorSpace;
  terrainTex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());

  const { normalMap, roughnessMap } = buildSnowDetailTextures();

  const mat = new THREE.MeshStandardMaterial({
    map: terrainTex,
    normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap,
    roughness: 0.92,
    metalness: 0.04,
  });

  const mesh = new THREE.Mesh(geom, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function buildRockOutcrops(masks) {
  const MAX_ROCKS = 880;
  const rand = mulberry32(99123);
  const nVec = new THREE.Vector3();
  const placements = [];
  const limX = meta.sizeX * 0.47;
  const limZ = meta.sizeZ * 0.47;

  for (let i = 0; i < 32000 && placements.length < MAX_ROCKS; i++) {
    const x = (rand() * 2 - 1) * limX;
    const z = (rand() * 2 - 1) * limZ;
    if (masks.isBlocked(x, z)) continue;

    getTerrainNormal(x, z, nVec);
    if (nVec.y > 0.77 || nVec.y < 0.4) continue;

    const y = getTerrainHeight(x, z);
    placements.push({
      x,
      y: y - 0.8,
      z,
      sx: 2.4 + rand() * 5.6,
      sy: 1.8 + rand() * 4.2,
      sz: 2.4 + rand() * 5.6,
      rx: rand() * Math.PI,
      ry: rand() * Math.PI,
      rz: rand() * Math.PI,
      shade: 0.82 + rand() * 0.34,
    });
  }

  const geo = new THREE.DodecahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({
    color: 0x646e7d,
    roughness: 0.94,
    metalness: 0.04,
    flatShading: true,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, placements.length);
  mesh.castShadow = true;
  mesh.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < placements.length; i++) {
    const r = placements[i];
    dummy.position.set(r.x, r.y, r.z);
    dummy.rotation.set(r.rx, r.ry, r.rz);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    col.setRGB(0.42 * r.shade, 0.46 * r.shade, 0.52 * r.shade);
    mesh.setColorAt(i, col);
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function buildRunMarkers(runs) {
  const poles = [];
  for (const run of runs) {
    if (!run.points || run.points.length < 2) continue;
    const diff = run.difficulty;
    const halfW = diff === "novice" || diff === "easy" ? 11.2 : diff === "intermediate" ? 9.2 : 7.0;
    const color = new THREE.Color(DIFFICULTY_INT[diff] ?? 0x2563eb);

    let accum = 16;
    for (let i = 0; i < run.points.length - 1; i++) {
      const [x1, z1] = run.points[i];
      const [x2, z2] = run.points[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;

      const perpX = dz / len;
      const perpZ = -dx / len;
      let d = accum;
      while (d < len) {
        const t = d / len;
        const cx = x1 + dx * t;
        const cz = z1 + dz * t;
        for (const side of [-1, 1]) {
          const px = cx + perpX * halfW * side;
          const pz = cz + perpZ * halfW * side;
          poles.push({ x: px, y: getTerrainHeight(px, pz), z: pz, color });
        }
        d += 54;
      }
      accum = d - len;
    }
  }

  const group = new THREE.Group();
  if (!poles.length) return group;

  const maxCount = Math.min(poles.length, 4800);
  const shaftGeo = new THREE.CylinderGeometry(0.055, 0.065, 2.3, 5);
  const tipGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.65, 5);
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 });
  const tipMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });

  const shafts = new THREE.InstancedMesh(shaftGeo, shaftMat, maxCount);
  const tips = new THREE.InstancedMesh(tipGeo, tipMat, maxCount);
  const dummy = new THREE.Object3D();

  for (let i = 0; i < maxCount; i++) {
    const p = poles[i];
    dummy.position.set(p.x, p.y + 1.05, p.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    shafts.setMatrixAt(i, dummy.matrix);

    dummy.position.set(p.x, p.y + 2.0, p.z);
    dummy.updateMatrix();
    tips.setMatrixAt(i, dummy.matrix);
    tips.setColorAt(i, p.color);
  }

  shafts.instanceMatrix.needsUpdate = true;
  tips.instanceMatrix.needsUpdate = true;
  if (tips.instanceColor) tips.instanceColor.needsUpdate = true;
  group.add(shafts, tips);
  return group;
}

function buildBuildings(buildings) {
  const group = new THREE.Group();
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2c394b, roughness: 0.8 });
  const wallMats = [
    new THREE.MeshStandardMaterial({ color: 0xb08968, roughness: 0.82 }),
    new THREE.MeshStandardMaterial({ color: 0x9c7a5b, roughness: 0.84 }),
    new THREE.MeshStandardMaterial({ color: 0x8a847c, roughness: 0.88 }),
  ];

  buildings.forEach((b, idx) => {
    const shape = new THREE.Shape();
    let minY = Infinity;
    b.points.forEach(([x, z], i) => {
      minY = Math.min(minY, getTerrainHeight(x, z));
      if (i === 0) shape.moveTo(x, -z);
      else shape.lineTo(x, -z);
    });

    const foundation = 5;
    const geom = new THREE.ExtrudeGeometry(shape, {
      depth: b.height + foundation,
      bevelEnabled: false,
    });
    geom.rotateX(-Math.PI / 2);

    const mesh = new THREE.Mesh(geom, [roofMat, wallMats[idx % wallMats.length]]);
    mesh.position.y = minY - foundation;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return group;
}

function buildLifts(lifts) {
  const group = new THREE.Group();
  const towerMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.4 });
  const terminalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.25 });
  const accentMat = new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.42 });
  const cableMat = new THREE.LineBasicMaterial({ color: 0x1e293b });
  const chairMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.42, metalness: 0.3 });
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35, metalness: 0.25 });
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.82,
  });
  const chairGeo = new THREE.BoxGeometry(2.6, 1.35, 1.15);
  const cabinGeo = new THREE.BoxGeometry(3.2, 2.35, 2.6);
  const ringGeo = new THREE.RingGeometry(5.8, 7.2, 32);
  const dummy = new THREE.Object3D();

  for (const lift of lifts) {
    if (!lift.points || lift.points.length < 2) continue;

    const baseCurve = new THREE.CatmullRomCurve3(
      lift.points.map(([x, z]) => new THREE.Vector3(x, getTerrainHeight(x, z), z))
    );
    const totalLen = baseCurve.getLength();
    if (totalLen < 25) continue;

    const isCabin = lift.type === "cable_car" || lift.type === "funitel" || lift.type === "gondola";
    const samples = Math.max(8, Math.round(totalLen / 40));
    const cablePts = [];

    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const p = baseCurve.getPointAt(t);
      const endFade = Math.min(1, Math.min(t, 1 - t) * 14);
      const clearance = (isCabin ? 4.5 : 3.2) + (isCabin ? 12.0 : 9.0) * endFade;
      const y = getTerrainHeight(p.x, p.z) + clearance;
      cablePts.push(new THREE.Vector3(p.x, y, p.z));

      if (i > 0 && i < samples && i % (isCabin ? 4 : 3) === 0) {
        const groundY = getTerrainHeight(p.x, p.z);
        const h = y - groundY;
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, h, 7), towerMat);
        pole.position.set(p.x, groundY + h * 0.5, p.z);
        pole.castShadow = true;
        group.add(pole);

        const cross = new THREE.Mesh(new THREE.BoxGeometry(isCabin ? 7.2 : 5.8, 0.55, 0.65), towerMat);
        cross.position.set(p.x, y, p.z);
        const tangent = baseCurve.getTangentAt(t);
        cross.rotation.y = Math.atan2(tangent.x, tangent.z);
        group.add(cross);
      }
    }

    const cableCurve = new THREE.CatmullRomCurve3(cablePts);
    group.add(
      new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(cableCurve.getPoints(90)),
        cableMat
      )
    );

    const bPt = cableCurve.getPointAt(0);
    const bottomPos = new THREE.Vector3(bPt.x, getTerrainHeight(bPt.x, bPt.z), bPt.z);
    const tPt = cableCurve.getPointAt(1);
    const topPos = new THREE.Vector3(tPt.x, getTerrainHeight(tPt.x, tPt.z), tPt.z);

    for (const [pos, tEnd] of [[bottomPos, 0.02], [topPos, 0.98]]) {
      const tan = cableCurve.getTangentAt(tEnd);
      const yaw = Math.atan2(tan.x, tan.z);
      const term = new THREE.Group();
      term.position.set(pos.x, pos.y, pos.z);
      term.rotation.y = yaw;

      const pillars = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4.4, 4.5), towerMat);
      pillars.position.set(0, 2.2, -3.5);
      pillars.castShadow = true;
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(isCabin ? 8.4 : 6.8, 1.6, isCabin ? 11.5 : 9.2), terminalMat);
      canopy.position.set(0, 5.0, 0);
      canopy.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(isCabin ? 8.55 : 6.95, 0.35, isCabin ? 11.6 : 9.3), accentMat);
      stripe.position.set(0, 4.45, 0);
      term.add(pillars, canopy, stripe);
      group.add(term);
    }

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(bottomPos.x, bottomPos.y + 0.4, bottomPos.z);
    group.add(ring);

    const chairCount = lift.type === "cable_car"
      ? 1
      : Math.max(6, Math.floor(totalLen / (isCabin ? 95 : 48)));
    const chairs = new THREE.InstancedMesh(isCabin ? cabinGeo : chairGeo, isCabin ? cabinMat : chairMat, chairCount * 2);
    chairs.castShadow = true;
    group.add(chairs);

    activeLifts.push({
      id: lift.id,
      name: lift.name || "Chairlift",
      type: lift.type,
      isCabin,
      curve: cableCurve,
      length: totalLen,
      speedMps: isCabin ? 7.2 : 5.2,
      chairCount,
      chairs,
      offset: 0,
      dummy,
      bottomPos,
      topPos,
    });
  }

  return group;
}

function buildForest(masks) {
  const MAX_TREES = 6400;
  const rand = mulberry32(228070);
  const nVec = new THREE.Vector3();
  const placements = [];
  const HASH_CELL = 12;
  const treeHash = new Map();
  const hashKey = (cx, cz) => `${cx},${cz}`;

  function tooCloseToTree(x, z, minSep) {
    const cx = Math.floor(x / HASH_CELL);
    const cz = Math.floor(z / HASH_CELL);
    const minSq = minSep * minSep;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = treeHash.get(hashKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const t = bucket[i];
          if ((t.x - x) ** 2 + (t.z - z) ** 2 < minSq) return true;
        }
      }
    }
    return false;
  }

  const limX = meta.sizeX * 0.48;
  const limZ = meta.sizeZ * 0.48;

  for (let attempt = 0; attempt < 68000 && placements.length < MAX_TREES; attempt++) {
    const x = (rand() * 2 - 1) * limX;
    const z = (rand() * 2 - 1) * limZ;

    if (masks.isBlocked(x, z)) continue;

    getTerrainNormal(x, z, nVec);
    if (nVec.y < 0.81) continue;

    const y = getTerrainHeight(x, z);
    const absElevM = meta.minElev + y;

    // Authentic Sierra alpine treeline: open snow bowls above ~8,100-8,400 ft (Siberia, Headwall, High Camp, Granite Chief)
    if (absElevM > 2560) continue;
    if (absElevM > 2400 && rand() > (2560 - absElevM) / 160) continue;

    const grove =
      Math.sin(x * 0.009) * Math.cos(z * 0.009) +
      0.6 * Math.sin((x - z) * 0.0055) +
      0.4 * Math.cos((x + z) * 0.015);
    if (grove < -0.36 && rand() > 0.2) continue;
    if (tooCloseToTree(x, z, 6.2)) continue;

    const elevFactor = THREE.MathUtils.clamp((absElevM - 1900) / 650, 0, 1);
    const scale = (0.76 + rand() * 0.82) * (1.08 - elevFactor * 0.3);
    const entry = {
      x,
      y,
      z,
      scale,
      rotY: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.08,
      tiltZ: (rand() - 0.5) * 0.08,
      radius: 0.72 * scale,
    };
    placements.push(entry);

    const key = hashKey(Math.floor(x / HASH_CELL), Math.floor(z / HASH_CELL));
    if (!treeHash.has(key)) treeHash.set(key, []);
    treeHash.get(key).push(entry);
  }

  const count = placements.length;
  const group = new THREE.Group();

  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.38, 4.4, 5);
  const tier1Geo = new THREE.ConeGeometry(2.75, 5.4, 6);
  const tier2Geo = new THREE.ConeGeometry(2.2, 4.8, 6);
  const tier3Geo = new THREE.ConeGeometry(1.55, 4.2, 6);
  const snowCapGeo = new THREE.ConeGeometry(1.05, 2.4, 6);

  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x523629, roughness: 0.96 });
  const tier1Mat = new THREE.MeshStandardMaterial({ color: 0x1c3829, roughness: 0.9 });
  const tier2Mat = new THREE.MeshStandardMaterial({ color: 0x254835, roughness: 0.88 });
  const tier3Mat = new THREE.MeshStandardMaterial({ color: 0x2f5842, roughness: 0.86 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xedf4fc, roughness: 0.9 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, count);
  const tier1 = new THREE.InstancedMesh(tier1Geo, tier1Mat, count);
  const tier2 = new THREE.InstancedMesh(tier2Geo, tier2Mat, count);
  const tier3 = new THREE.InstancedMesh(tier3Geo, tier3Mat, count);
  const snowCaps = new THREE.InstancedMesh(snowCapGeo, snowMat, count);

  tier1.castShadow = true;
  tier2.castShadow = true;
  tier3.castShadow = true;
  tier1.receiveShadow = true;
  tier2.receiveShadow = true;

  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const t = placements[i];
    const s = t.scale;
    const baseY = t.y - 0.65;

    dummy.rotation.set(t.tiltX, t.rotY, t.tiltZ);
    dummy.scale.set(s, s, s);

    dummy.position.set(t.x, baseY + 2.2 * s, t.z);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, baseY + 5.1 * s, t.z);
    dummy.updateMatrix();
    tier1.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, baseY + 7.9 * s, t.z);
    dummy.updateMatrix();
    tier2.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, baseY + 10.3 * s, t.z);
    dummy.updateMatrix();
    tier3.setMatrixAt(i, dummy.matrix);

    dummy.position.set(t.x, baseY + 11.9 * s, t.z);
    dummy.updateMatrix();
    snowCaps.setMatrixAt(i, dummy.matrix);
  }

  trunks.instanceMatrix.needsUpdate = true;
  tier1.instanceMatrix.needsUpdate = true;
  tier2.instanceMatrix.needsUpdate = true;
  tier3.instanceMatrix.needsUpdate = true;
  snowCaps.instanceMatrix.needsUpdate = true;

  group.add(trunks, tier1, tier2, tier3, snowCaps);

  return {
    group,
    count,
    placements,
    hideInZones(zones) {
      const zeroMat = new THREE.Matrix4().makeScale(0, 0, 0);
      let changed = false;
      for (let i = 0; i < count; i++) {
        const t = placements[i];
        for (let z = 0; z < zones.length; z++) {
          const zn = zones[z];
          if ((t.x - zn.x) ** 2 + (t.z - zn.z) ** 2 < zn.r * zn.r) {
            trunks.setMatrixAt(i, zeroMat);
            tier1.setMatrixAt(i, zeroMat);
            tier2.setMatrixAt(i, zeroMat);
            tier3.setMatrixAt(i, zeroMat);
            snowCaps.setMatrixAt(i, zeroMat);
            t.radius = -10;
            changed = true;
            break;
          }
        }
      }
      if (changed) {
        trunks.instanceMatrix.needsUpdate = true;
        tier1.instanceMatrix.needsUpdate = true;
        tier2.instanceMatrix.needsUpdate = true;
        tier3.instanceMatrix.needsUpdate = true;
        snowCaps.instanceMatrix.needsUpdate = true;
      }
    },
    resolveCollision(player, onHit) {
      const cx = Math.floor(player.x / HASH_CELL);
      const cz = Math.floor(player.z / HASH_CELL);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const bucket = treeHash.get(hashKey(cx + dx, cz + dz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const tree = bucket[i];
            const minDist = tree.radius + 0.55;
            const rx = player.x - tree.x;
            const rz = player.z - tree.z;
            const dSq = rx * rx + rz * rz;
            if (dSq < minDist * minDist && dSq > 0.0001) {
              const d = Math.sqrt(dSq);
              const nx = rx / d;
              const nz = rz / d;
              player.x = tree.x + nx * minDist;
              player.z = tree.z + nz * minDist;
              const speed = Math.hypot(player.vx, player.vz);
              player.vx = (player.vx + nx * 3.0) * 0.42;
              player.vz = (player.vz + nz * 3.0) * 0.42;
              if (onHit && speed > 2.2) onHit(speed);
            }
          }
        }
      }
    },
    checkSnowballHit(x, y, z) {
      const cx = Math.floor(x / HASH_CELL);
      const cz = Math.floor(z / HASH_CELL);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const bucket = treeHash.get(hashKey(cx + dx, cz + dz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const tree = bucket[i];
            const topY = tree.y + 12.2 * tree.scale;
            if (y < tree.y || y > topY) continue;
            const canopyR = 2.35 * tree.scale * (1 - ((y - tree.y) / (12.5 * tree.scale)) * 0.55);
            const dSq = (x - tree.x) ** 2 + (z - tree.z) ** 2;
            if (dSq < canopyR * canopyR) return true;
          }
        }
      }
      return false;
    },
  };
}

function buildMinimap(world, lifts, masks, forest, onDropIn) {
  const panel = document.getElementById("minimap-panel");
  const canvas = document.getElementById("minimap-canvas");
  const toggleBtn = document.getElementById("minimap-btn");
  const hintEl = document.getElementById("minimap-hint");

  // Match true metric aspect ratio of Olympic Valley so runs & lifts never stretch
  const W = 620;
  const H = Math.round(W * (meta.sizeZ / meta.sizeX));
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const toMX = (wx) => ((wx + meta.sizeX * 0.5) / meta.sizeX) * W;
  const toMZ = (wz) => ((wz + meta.sizeZ * 0.5) / meta.sizeZ) * H;

  const bg = document.createElement("canvas");
  bg.width = W;
  bg.height = H;
  const bCtx = bg.getContext("2d");

  const relImg = bCtx.createImageData(W, H);
  const nVec = new THREE.Vector3();
  const contourStepM = 30.48;

  for (let py = 0; py < H; py++) {
    const wz = (py / (H - 1) - 0.5) * meta.sizeZ;
    for (let px = 0; px < W; px++) {
      const wx = (px / (W - 1) - 0.5) * meta.sizeX;
      const h = getTerrainHeight(wx, wz);
      const absElev = meta.minElev + h;
      const elevFrac = h / Math.max(1, meta.verticalM);
      getTerrainNormal(wx, wz, nVec);

      const light = THREE.MathUtils.clamp(
        0.5 + 0.5 * (-nVec.x * 0.65 + nVec.y * 0.62 - nVec.z * 0.44),
        0,
        1
      );
      let r = 176 + light * 76 + elevFrac * 8;
      let g = 198 + light * 55 + elevFrac * 6;
      let b = 224 + light * 31;

      if (nVec.y < 0.78) {
        const rockT = THREE.MathUtils.clamp((0.78 - nVec.y) / 0.22, 0, 0.72);
        r = r + (122 - r) * rockT;
        g = g + (134 - g) * rockT;
        b = b + (150 - b) * rockT;
      }

      if (!masks.isBlocked(wx, wz) && nVec.y >= 0.81 && absElev < 2480) {
        const grove =
          Math.sin(wx * 0.009) * Math.cos(wz * 0.009) +
          0.6 * Math.sin((wx - wz) * 0.0055) +
          0.4 * Math.cos((wx + wz) * 0.015);
        if (grove > -0.35) {
          const treeT = THREE.MathUtils.clamp((grove + 0.35) * 0.32, 0.14, 0.34);
          r = r + (108 - r) * treeT;
          g = g + (154 - g) * treeT;
          b = b + (128 - b) * treeT;
        }
      }

      const cMod = ((h % contourStepM) + contourStepM) % contourStepM;
      if (cMod < 1.25 && nVec.y < 0.985) {
        r *= 0.91;
        g *= 0.93;
        b *= 0.96;
      }

      const idx = (py * W + px) * 4;
      relImg.data[idx] = Math.min(255, Math.max(0, r));
      relImg.data[idx + 1] = Math.min(255, Math.max(0, g));
      relImg.data[idx + 2] = Math.min(255, Math.max(0, b));
      relImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(relImg, 0, 0);

  bCtx.fillStyle = "rgba(46, 92, 66, 0.28)";
  for (let i = 0; i < forest.placements.length; i += 3) {
    const t = forest.placements[i];
    bCtx.beginPath();
    bCtx.arc(toMX(t.x), toMZ(t.z), 1.35, 0, Math.PI * 2);
    bCtx.fill();
  }

  bCtx.fillStyle = "#b08968";
  bCtx.strokeStyle = "rgba(30, 41, 59, 0.65)";
  bCtx.lineWidth = 0.9;
  for (const b of world.buildings) {
    if (b.points.length < 3) continue;
    bCtx.beginPath();
    b.points.forEach(([x, z], i) => {
      if (i === 0) bCtx.moveTo(toMX(x), toMZ(z));
      else bCtx.lineTo(toMX(x), toMZ(z));
    });
    bCtx.closePath();
    bCtx.fill();
    bCtx.stroke();
  }

  const diffOrder = { novice: 0, easy: 0, intermediate: 1, advanced: 2, expert: 3, freeride: 3 };
  const sortedRuns = [...world.runs].sort(
    (a, b) => (diffOrder[a.difficulty] ?? 1) - (diffOrder[b.difficulty] ?? 1)
  );

  bCtx.lineCap = "round";
  bCtx.lineJoin = "round";

  function traceRun(points) {
    bCtx.beginPath();
    points.forEach(([x, z], i) => {
      if (i === 0) bCtx.moveTo(toMX(x), toMZ(z));
      else bCtx.lineTo(toMX(x), toMZ(z));
    });
    bCtx.stroke();
  }

  for (const run of sortedRuns) {
    if (!run.points || run.points.length < 2) continue;
    const d = run.difficulty;
    const isDoubleBlack = d === "expert" || d === "freeride";
    const isBlack = d === "advanced";
    const isGreen = d === "novice" || d === "easy";

    bCtx.strokeStyle = "rgba(255, 255, 255, 0.78)";
    bCtx.lineWidth = isDoubleBlack ? 5.6 : isGreen ? 4.4 : 3.9;
    traceRun(run.points);

    if (isDoubleBlack) {
      bCtx.strokeStyle = "#09090b";
      bCtx.lineWidth = 4.1;
      traceRun(run.points);
      bCtx.strokeStyle = "#f8fafc";
      bCtx.lineWidth = 1.1;
      traceRun(run.points);
    } else {
      bCtx.strokeStyle = isGreen ? "#16a34a" : isBlack ? "#111827" : "#2563eb";
      bCtx.lineWidth = isGreen ? 2.9 : 2.4;
      traceRun(run.points);
    }
  }

  bCtx.font = "700 10px -apple-system, BlinkMacSystemFont, sans-serif";
  bCtx.textAlign = "center";
  bCtx.textBaseline = "middle";

  const majorLiftPattern = /siberia|gold\s*coast|funitel|tram|kt[-\s]?22|headwall|shirley|emigrant|granite|red\s*dog|wa\s*she/i;

  for (const lift of lifts) {
    const pts = lift.curve.getPoints(24);
    const traceLift = () => {
      bCtx.beginPath();
      pts.forEach((p, i) => {
        if (i === 0) bCtx.moveTo(toMX(p.x), toMZ(p.z));
        else bCtx.lineTo(toMX(p.x), toMZ(p.z));
      });
      bCtx.stroke();
    };

    bCtx.setLineDash([]);
    bCtx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    bCtx.lineWidth = 4.2;
    traceLift();

    bCtx.setLineDash([7, 5]);
    bCtx.strokeStyle = "#dc2626";
    bCtx.lineWidth = 2.4;
    traceLift();
    bCtx.setLineDash([]);

    const bx = toMX(lift.bottomPos.x);
    const bz = toMZ(lift.bottomPos.z);
    bCtx.fillStyle = "#ffffff";
    bCtx.strokeStyle = "#dc2626";
    bCtx.lineWidth = 2.0;
    bCtx.beginPath();
    bCtx.arc(bx, bz, 4.2, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.stroke();

    const tx = toMX(lift.topPos.x);
    const tz = toMZ(lift.topPos.z);
    bCtx.fillStyle = "#dc2626";
    bCtx.beginPath();
    bCtx.arc(tx, tz, 3.0, 0, Math.PI * 2);
    bCtx.fill();

    if (lift.length > 480 && lift.name && majorLiftPattern.test(lift.name)) {
      const mid = pts[Math.floor(pts.length * 0.55)];
      const mx = toMX(mid.x);
      const mz = toMZ(mid.z);
      const shortName = lift.name.replace(/\s+Express$/i, "").replace(/Palisades\s+/i, "");
      bCtx.lineWidth = 3.2;
      bCtx.strokeStyle = "rgba(255, 255, 255, 0.92)";
      bCtx.strokeText(shortName, mx, mz - 9);
      bCtx.fillStyle = "#991b1b";
      bCtx.fillText(shortName, mx, mz - 9);
    }
  }

  // Compass badge + Lake Tahoe direction arrow on the east edge
  bCtx.fillStyle = "rgba(15, 23, 42, 0.82)";
  bCtx.beginPath();
  bCtx.arc(22, 22, 12, 0, Math.PI * 2);
  bCtx.fill();
  bCtx.fillStyle = "#ffffff";
  bCtx.font = "700 12px -apple-system, BlinkMacSystemFont, sans-serif";
  bCtx.fillText("N", 22, 23);

  bCtx.fillStyle = "rgba(14, 76, 150, 0.86)";
  bCtx.fillRect(W - 96, H - 24, 90, 18);
  bCtx.fillStyle = "#e0f2fe";
  bCtx.font = "700 10px -apple-system, BlinkMacSystemFont, sans-serif";
  bCtx.fillText("Lake Tahoe ↘", W - 51, H - 15);

  function toggleExpand() {
    panel.classList.toggle("expanded");
    toggleBtn.textContent = panel.classList.contains("expanded") ? "Shrink (N)" : "Expand (N)";
  }

  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleExpand();
  });

  function getWorldFromEvent(e) {
    const rect = canvas.getBoundingClientRect();
    const u = THREE.MathUtils.clamp((e.clientX - rect.left) / rect.width, 0.02, 0.98);
    const v = THREE.MathUtils.clamp((e.clientY - rect.top) / rect.height, 0.02, 0.98);
    return {
      wx: (u - 0.5) * meta.sizeX,
      wz: (v - 0.5) * meta.sizeZ,
    };
  }

  canvas.addEventListener("mousemove", (e) => {
    const { wx, wz } = getWorldFromEvent(e);
    let label = "Click map to drop in";
    let bestD = 120 * 120;
    for (const lift of lifts) {
      const dBase = (lift.bottomPos.x - wx) ** 2 + (lift.bottomPos.z - wz) ** 2;
      if (dBase < bestD) {
        bestD = dBase;
        label = `Drop at ${lift.name} Base`;
      }
      const dTop = (lift.topPos.x - wx) ** 2 + (lift.topPos.z - wz) ** 2;
      if (dTop < bestD) {
        bestD = dTop;
        label = `Drop at ${lift.name} Top`;
      }
    }
    hintEl.textContent = label;
  });

  canvas.addEventListener("mouseleave", () => {
    hintEl.textContent = "Click map to drop in";
  });

  canvas.addEventListener("click", (e) => {
    const { wx, wz } = getWorldFromEvent(e);
    onDropIn(wx, wz);
  });

  return {
    toggleExpand,
    update(player) {
      ctx.drawImage(bg, 0, 0);
      const px = toMX(player.x);
      const pz = toMZ(player.z);

      ctx.fillStyle = player.state === "WIPED_OUT"
        ? "rgba(220, 38, 38, 0.35)"
        : player.fireLevel >= 3
          ? "rgba(250, 204, 21, 0.48)"
          : player.fireLevel === 2
            ? "rgba(168, 85, 247, 0.42)"
            : player.fireLevel === 1
              ? "rgba(249, 115, 22, 0.38)"
              : "rgba(14, 165, 233, 0.32)";
      ctx.beginPath();
      ctx.arc(px, pz, player.fireLevel > 0 ? 15 : 13, 0, Math.PI * 2);
      ctx.fill();

      const angle = Math.atan2(Math.cos(player.yaw), Math.sin(player.yaw));
      ctx.save();
      ctx.translate(px, pz);
      ctx.rotate(angle);
      ctx.fillStyle = player.state === "WIPED_OUT" ? "#dc2626" : "#ea580c";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.lineTo(-7, -6.5);
      ctx.lineTo(-3.5, 0);
      ctx.lineTo(-7, 6.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    },
  };
}

function buildSnowTracks(scene) {
  const MAX_TRACKS = 1800;

  const tc = document.createElement("canvas");
  tc.width = 64;
  tc.height = 64;
  const tctx = tc.getContext("2d");
  const img = tctx.createImageData(64, 64);

  for (let y = 0; y < 64; y++) {
    const v = y / 63;
    const lenFade = Math.sin(Math.min(1, Math.min(v, 1 - v) * 4.5) * Math.PI * 0.5);
    for (let x = 0; x < 64; x++) {
      const u = (x / 63) * 2 - 1;
      const au = Math.abs(u);
      let r = 255, g = 255, b = 255, a = 0;

      if (au < 0.62) {
        const depth = 1 - (au / 0.62) ** 2;
        const asym = u < 0 ? 1.15 : 0.85;
        r = Math.max(85, 165 - depth * 62 * asym);
        g = Math.max(115, 192 - depth * 52 * asym);
        b = Math.max(150, 222 - depth * 36 * asym);
        a = Math.min(1, (0.28 + depth * 0.58) * lenFade);
      } else if (au < 0.96) {
        const berm = Math.sin(((au - 0.62) / 0.34) * Math.PI);
        r = 250;
        g = 253;
        b = 255;
        a = berm * 0.58 * lenFade;
      }

      const idx = (y * 64 + x) * 4;
      img.data[idx] = r;
      img.data[idx + 1] = g;
      img.data[idx + 2] = b;
      img.data[idx + 3] = Math.floor(a * 255);
    }
  }
  tctx.putImageData(img, 0, 0);
  const trackTex = new THREE.CanvasTexture(tc);
  trackTex.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.MeshStandardMaterial({
    map: trackTex,
    transparent: true,
    roughness: 0.9,
    metalness: 0.0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });

  const mesh = new THREE.InstancedMesh(geo, mat, MAX_TRACKS);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;

  const hideMat = new THREE.Matrix4().makeTranslation(0, -9999, 0);
  for (let i = 0; i < MAX_TRACKS; i++) mesh.setMatrixAt(i, hideMat);
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);

  let cursor = 0;
  let lastX = null;
  let lastZ = null;
  const basisMat = new THREE.Matrix4();
  const up = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const right = new THREE.Vector3();

  function stamp(x, y, z, normal, dirX, dirZ, width, length) {
    up.copy(normal).normalize();
    fwd.set(dirX, 0, dirZ);
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 0.0001) return;
    fwd.normalize();
    right.crossVectors(up, fwd).normalize();

    right.multiplyScalar(width);
    fwd.multiplyScalar(length);
    basisMat.makeBasis(right, up, fwd);
    basisMat.setPosition(x + up.x * 0.06, y + up.y * 0.06, z + up.z * 0.06);

    mesh.setMatrixAt(cursor, basisMat);
    cursor = (cursor + 1) % MAX_TRACKS;
    mesh.instanceMatrix.needsUpdate = true;
  }

  return {
    reset() {
      lastX = null;
      lastZ = null;
    },
    update(player, normal, onGroomed, braking) {
      if (player.state !== "SKIING" && player.state !== "WIPED_OUT") {
        lastX = null;
        lastZ = null;
        return;
      }
      if (lastX === null) {
        lastX = player.x;
        lastZ = player.z;
        return;
      }

      const dx = player.x - lastX;
      const dz = player.z - lastZ;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.55) return;

      const dirX = dx / dist;
      const dirZ = dz / dist;
      const midX = (lastX + player.x) * 0.5;
      const midZ = (lastZ + player.z) * 0.5;
      const segLen = dist + 0.35;

      const powderBoost = onGroomed ? 1.0 : 1.38;
      const carveBoost = 1.0 + Math.min(0.85, player.lateralSlip * 0.14) + (braking ? 0.55 : 0);

      if (player.state === "GRINDING") {
      const rail = player.grindRail;
      player.grindTime += dt;
      player.grindT += (player.grindDir * player.grindSpeed * dt) / rail.length;

      // Tap A/D to tweak into a stylish Boardslide for +35% rail points
      if (rawSteer !== 0) {
        player.grindAngle = THREE.MathUtils.lerp(player.grindAngle, rawSteer * 1.42, Math.min(1, dt * 10));
        player.grindSlideType = "Boardslide";
      } else {
        player.grindAngle = THREE.MathUtils.lerp(player.grindAngle, 0, Math.min(1, dt * 6));
      }

      if (player.grindT >= 0.99 || player.grindT <= 0.01) {
        const pts = Math.round((700 + player.grindTime * 1450) * (player.grindSlideType === "Boardslide" ? 1.35 : 1.0));
        player.railComboPts += pts;
        player.railComboName = rail.isBox ? "Box Slide" : `${player.grindSlideType} Grind`;
        player.grindRail = null;
        player.railCooldown = 0.35;
        enterAirborne(2.4, true);
        return;
      }

      const pt = rail.curve.getPointAt(player.grindT);
      const tan = rail.curve.getTangentAt(player.grindT).multiplyScalar(player.grindDir);
      const hLen = Math.hypot(tan.x, tan.z) || 1;
      const dirX = tan.x / hLen;
      const dirZ = tan.z / hLen;

      player.x = pt.x;
      player.y = pt.y + 0.06;
      player.z = pt.z;
      player.vx = dirX * player.grindSpeed;
      player.vz = dirZ * player.grindSpeed;
      player.vy = 0;
      player.yaw = Math.atan2(dirX, dirZ);

      terrainPark.emitSparks(player.x, player.y, player.z, player.vx, player.vz, rail.isBox ? 2 : 4);
      audio.update(player.grindSpeed, 3.2, true, "SKIING", player.y / Math.max(1, meta.verticalM), true, player.fireLevel);

      const livePts = Math.round((700 + player.grindTime * 1450) * (player.grindSlideType === "Boardslide" ? 1.35 : 1.0));
      elAirTicker.textContent = `${rail.isBox ? "Box Slide" : player.grindSlideType + " Grind"} · +${livePts.toLocaleString()} pts (Space to Pop)`;
      elAirTicker.className = player.fireLevel > 0 ? "panel fire-air" : "panel";
      elAirTicker.style.display = "block";

      rig.root.position.set(player.x, player.y, player.z);
      rig.root.rotation.set(0, player.yaw, 0);
      rig.slopeGroup.rotation.x = -Math.asin(THREE.MathUtils.clamp(tan.y, -0.5, 0.5));
      rig.leanGroup.rotation.z = 0;
      rig.flipPivot.rotation.set(0, 0, 0);
      rig.spinGroup.rotation.y = player.bodyYawOffset + player.grindAngle;
      rig.setPose(0.52, player.grindAngle * 0.3, player.gear === "snowboard", false, false, player.isSwitch, false, dt);

      if (!player.freeCam) {
        const fwdX = Math.sin(player.yaw);
        const fwdZ = Math.cos(player.yaw);
        desiredCamPos.set(player.x - fwdX * 9.5, player.y + 4.4, player.z - fwdZ * 9.5);
        camera.position.lerp(desiredCamPos, Math.min(1, dt * 7));
        camera.lookAt(player.x + fwdX * 7, player.y + 1.4, player.z + fwdZ * 7);
      }
      return;
    }

    if (player.state === "WIPED_OUT") {
        stamp(midX, getTerrainHeight(midX, midZ), midZ, normal, dirX, dirZ, 1.15 * powderBoost, segLen);
      } else if (player.gear === "patrol") {
        // Wide snowmobile tread trench + twin outer steering ski tracks
        const perpX = dirZ;
        const perpZ = -dirX;
        stamp(midX, getTerrainHeight(midX, midZ), midZ, normal, dirX, dirZ, 0.56 * powderBoost, segLen);
        const lx = midX + perpX * 0.46;
        const lz = midZ + perpZ * 0.46;
        const rx = midX - perpX * 0.46;
        const rz = midZ - perpZ * 0.46;
        stamp(lx, getTerrainHeight(lx, lz), lz, normal, dirX, dirZ, 0.16 * powderBoost, segLen);
        stamp(rx, getTerrainHeight(rx, rz), rz, normal, dirX, dirZ, 0.16 * powderBoost, segLen);
      } else if (player.gear === "skis" || player.gear === "medic") {
        const perpX = dirZ;
        const perpZ = -dirX;
        const halfStance = 0.21;
        const lx = midX + perpX * halfStance;
        const lz = midZ + perpZ * halfStance;
        const rx = midX - perpX * halfStance;
        const rz = midZ - perpZ * halfStance;
        const w = 0.24 * powderBoost * Math.min(1.45, carveBoost);
        stamp(lx, getTerrainHeight(lx, lz), lz, normal, dirX, dirZ, w, segLen);
        stamp(rx, getTerrainHeight(rx, rz), rz, normal, dirX, dirZ, w, segLen);
      } else {
        const w = 0.44 * powderBoost * carveBoost;
        stamp(midX, getTerrainHeight(midX, midZ), midZ, normal, dirX, dirZ, w, segLen);
      }

      lastX = player.x;
      lastZ = player.z;
    },
  };
}

function buildSoftPuffTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
  grad.addColorStop(0.45, "rgba(242, 248, 255, 0.55)");
  grad.addColorStop(1, "rgba(242, 248, 255, 0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildSnowSpray(scene, puffTex) {
  const MAX = 460;
  const positions = new Float32Array(MAX * 3);
  const vels = Array.from({ length: MAX }, () => new THREE.Vector3());
  const life = new Float32Array(MAX);

  for (let i = 0; i < MAX; i++) positions[i * 3 + 1] = -9999;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    map: puffTex,
    color: 0xf8fbff,
    size: 1.4,
    transparent: true,
    opacity: 0.8,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  let cursor = 0;

  return {
    emit(x, y, z, vx, vy, vz, count = 2) {
      for (let n = 0; n < count; n++) {
        const i = cursor;
        cursor = (cursor + 1) % MAX;
        positions[i * 3] = x + (Math.random() - 0.5) * 0.7;
        positions[i * 3 + 1] = y + 0.12 + Math.random() * 0.25;
        positions[i * 3 + 2] = z + (Math.random() - 0.5) * 0.7;
        vels[i].set(
          vx + (Math.random() - 0.5) * 3.2,
          vy + 0.9 + Math.random() * 1.9,
          vz + (Math.random() - 0.5) * 3.2
        );
        life[i] = 0.42 + Math.random() * 0.32;
      }
    },
    update(dt) {
      for (let i = 0; i < MAX; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          positions[i * 3 + 1] = -9999;
        } else {
          vels[i].x *= Math.exp(-1.4 * dt);
          vels[i].z *= Math.exp(-1.4 * dt);
          vels[i].y -= 6.5 * dt;
          positions[i * 3] += vels[i].x * dt;
          positions[i * 3 + 1] += vels[i].y * dt;
          positions[i * 3 + 2] += vels[i].z * dt;
        }
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

function buildSnowballSystem(scene, spray, forest, audio) {
  const MAX_BALLS = 24;
  const geo = new THREE.SphereGeometry(0.18, 10, 8);
  const mat = new THREE.MeshStandardMaterial({ color: 0xf8fbff, roughness: 0.9, metalness: 0 });
  const balls = Array.from({ length: MAX_BALLS }, () => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.castShadow = true;
    scene.add(mesh);
    return { mesh, active: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0, trailAcc: 0 };
  });

  let cursor = 0;

  return {
    throwBall(origin, dir, baseVel) {
      const b = balls[cursor];
      cursor = (cursor + 1) % MAX_BALLS;
      const throwSpeed = 32;
      b.active = true;
      b.life = 5.5;
      b.trailAcc = 0;
      b.x = origin.x;
      b.y = origin.y;
      b.z = origin.z;
      b.vx = baseVel.x * 0.35 + dir.x * throwSpeed;
      b.vy = baseVel.y * 0.35 + dir.y * throwSpeed + 4.8;
      b.vz = baseVel.z * 0.35 + dir.z * throwSpeed;
      b.mesh.position.set(b.x, b.y, b.z);
      b.mesh.visible = true;
      audio.playThrow();
    },
    update(dt, onTreeHit) {
      for (let i = 0; i < MAX_BALLS; i++) {
        const b = balls[i];
        if (!b.active) continue;

        b.life -= dt;
        b.vy -= 9.81 * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.z += b.vz * dt;
        b.mesh.position.set(b.x, b.y, b.z);

        b.trailAcc += dt;
        if (b.trailAcc > 0.05) {
          b.trailAcc = 0;
          spray.emit(b.x, b.y, b.z, 0, 0.1, 0, 1);
        }

        const hitTree = forest.checkSnowballHit(b.x, b.y, b.z);
        const groundY = getTerrainHeight(b.x, b.z);
        if (hitTree || b.y <= groundY || b.life <= 0) {
          b.active = false;
          b.mesh.visible = false;
          if (b.life > 0) {
            const impactY = hitTree ? b.y : groundY + 0.15;
            spray.emit(b.x, impactY, b.z, b.vx * 0.08, 2.2, b.vz * 0.08, hitTree ? 18 : 12);
            audio.playImpact(hitTree ? 0.55 : 0.35);
            if (hitTree && onTreeHit) onTreeHit();
          }
        }
      }
    },
  };
}

function buildFireSystem(scene, puffTex) {
  const MAX = 220;
  const positions = new Float32Array(MAX * 3);
  const colors = new Float32Array(MAX * 3);
  const vels = Array.from({ length: MAX }, () => new THREE.Vector3());
  const life = new Float32Array(MAX);
  const maxLife = new Float32Array(MAX);

  for (let i = 0; i < MAX; i++) positions[i * 3 + 1] = -9999;

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.PointsMaterial({
    map: puffTex,
    size: 0.52,
    vertexColors: true,
    transparent: true,
    opacity: 0.66,
    blending: THREE.NormalBlending,
    depthWrite: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  scene.add(points);

  const fireLight = new THREE.PointLight(0xff6b1a, 0, 18, 1.6);
  scene.add(fireLight);

  let cursor = 0;
  let flickerT = 0;
  let emitAcc = 0;

  function spawn(x, y, z, vx, vy, vz, dur) {
    const i = cursor;
    cursor = (cursor + 1) % MAX;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    vels[i].set(vx, vy, vz);
    life[i] = dur;
    maxLife[i] = dur;
    colors[i * 3] = 1.0;
    colors[i * 3 + 1] = 0.78;
    colors[i * 3 + 2] = 0.25;
  }

  return {
    burst(x, y, z, full = false) {
      const count = full ? 34 : 20;
      for (let n = 0; n < count; n++) {
        const a = (n / count) * Math.PI * 2 + Math.random() * 0.25;
        const spd = (full ? 3.2 : 2.2) + Math.random() * 2.8;
        spawn(
          x + Math.cos(a) * 0.65,
          y + 0.35 + Math.random() * 0.9,
          z + Math.sin(a) * 0.65,
          Math.cos(a) * spd,
          1.8 + Math.random() * 2.5,
          Math.sin(a) * spd,
          0.35 + Math.random() * 0.25
        );
      }
    },
    extinguish() {
      fireLight.intensity = 0;
    },
    update(dt, player) {
      flickerT += dt;

      if (player.fireLevel > 0 && player.state !== "WIPED_OUT") {
        const full = player.fireLevel >= 2;
        fireLight.position.set(player.x, player.y + 1.15, player.z);
        const baseI = full ? 2.6 : 1.25;
        fireLight.intensity = baseI + Math.sin(flickerT * 24) * 0.35;

        const fwdX = Math.sin(player.yaw);
        const fwdZ = Math.cos(player.yaw);
        const sideX = Math.cos(player.yaw);
        const sideZ = -Math.sin(player.yaw);

        const rate = full ? (player.state === "ON_LIFT" ? 38 : 72) : (player.state === "ON_LIFT" ? 18 : 30);
        emitAcc += rate * dt;
        const count = Math.min(4, Math.floor(emitAcc));
        emitAcc -= count;

        for (let n = 0; n < count; n++) {
          const fromBoots = !full || n % 2 === 0;
          const backOff = fromBoots ? 0.68 : 0.42;
          const latOff = (Math.random() - 0.5) * (fromBoots ? 0.55 : 0.62);
          const heightOff = fromBoots ? 0.08 + Math.random() * 0.22 : 0.72 + Math.random() * 0.75;

          spawn(
            player.x - fwdX * backOff + sideX * latOff,
            player.y + heightOff,
            player.z - fwdZ * backOff + sideZ * latOff,
            player.vx * 0.28 - fwdX * 0.9 + (Math.random() - 0.5) * 0.9,
            (full ? 2.1 : 1.5) + Math.random() * 1.4,
            player.vz * 0.28 - fwdZ * 0.9 + (Math.random() - 0.5) * 0.9,
            (full ? 0.28 : 0.22) + Math.random() * 0.2
          );
        }
      } else {
        fireLight.intensity = THREE.MathUtils.lerp(fireLight.intensity, 0, Math.min(1, dt * 10));
      }

      for (let i = 0; i < MAX; i++) {
        if (life[i] <= 0) continue;
        life[i] -= dt;
        if (life[i] <= 0) {
          positions[i * 3 + 1] = -9999;
        } else {
          const t = life[i] / maxLife[i];
          vels[i].x *= Math.exp(-2.6 * dt);
          vels[i].z *= Math.exp(-2.6 * dt);
          vels[i].y += 1.9 * dt;
          positions[i * 3] += vels[i].x * dt;
          positions[i * 3 + 1] += vels[i].y * dt;
          positions[i * 3 + 2] += vels[i].z * dt;

          colors[i * 3] = 0.95;
          colors[i * 3 + 1] = Math.max(0.08, t * 0.72);
          colors[i * 3 + 2] = Math.max(0.02, t * t * 0.22);
        }
      }

      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    },
  };
}

function buildAmbientFlurries(scene, puffTex) {
  const COUNT = 360;
  const BOX = 75;
  const positions = new Float32Array(COUNT * 3);
  const phases = new Float32Array(COUNT);

  for (let i = 0; i < COUNT; i++) {
    positions[i * 3] = (Math.random() - 0.5) * BOX;
    positions[i * 3 + 1] = Math.random() * 35;
    positions[i * 3 + 2] = (Math.random() - 0.5) * BOX;
    phases[i] = Math.random() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    map: puffTex,
    color: 0xffffff,
    size: 0.34,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);

  let t = 0;
  return {
    update(dt, anchor) {
      t += dt;
      const half = BOX * 0.5;
      for (let i = 0; i < COUNT; i++) {
        let x = positions[i * 3] + Math.sin(t * 0.9 + phases[i]) * 0.7 * dt;
        let y = positions[i * 3 + 1] - 1.35 * dt;
        let z = positions[i * 3 + 2] + Math.cos(t * 0.7 + phases[i]) * 0.6 * dt;

        if (x - anchor.x > half) x -= BOX;
        else if (x - anchor.x < -half) x += BOX;
        if (z - anchor.z > half) z -= BOX;
        else if (z - anchor.z < -half) z += BOX;
        if (y < anchor.y - 8) y = anchor.y + 24 + Math.random() * 8;
        else if (y > anchor.y + 34) y = anchor.y + 12;

        positions[i * 3] = x;
        positions[i * 3 + 1] = y;
        positions[i * 3 + 2] = z;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

function buildAudioEngine(badgeEl) {
  let ctx = null;
  let master = null;
  let windFilter = null;
  let windGain = null;
  let carveFilter = null;
  let carveGain = null;
  let fireFilter = null;
  let fireGain = null;
  let noiseBuf = null;
  let muted = false;

  function syncBadge() {
    if (!badgeEl) return;
    badgeEl.textContent = !ctx ? "Sound: Ready" : muted ? "Muted" : "Sound: On";
  }

  function unlock() {
    if (ctx) {
      if (ctx.state === "suspended") ctx.resume();
      syncBadge();
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.7;
    master.connect(ctx.destination);

    const length = ctx.sampleRate * 3;
    noiseBuf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 220;
    windGain = ctx.createGain();
    windGain.gain.value = 0.015;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();

    const carveSrc = ctx.createBufferSource();
    carveSrc.buffer = noiseBuf;
    carveSrc.loop = true;
    carveFilter = ctx.createBiquadFilter();
    carveFilter.type = "bandpass";
    carveFilter.frequency.value = 1400;
    carveFilter.Q.value = 1.1;
    carveGain = ctx.createGain();
    carveGain.gain.value = 0;
    carveSrc.connect(carveFilter).connect(carveGain).connect(master);
    carveSrc.start();

    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = noiseBuf;
    fireSrc.loop = true;
    fireFilter = ctx.createBiquadFilter();
    fireFilter.type = "bandpass";
    fireFilter.frequency.value = 340;
    fireFilter.Q.value = 0.85;
    fireGain = ctx.createGain();
    fireGain.gain.value = 0;
    fireSrc.connect(fireFilter).connect(fireGain).connect(master);
    fireSrc.start();

    syncBadge();
  }

  syncBadge();

  return {
    unlock,
    toggleMute() {
      unlock();
      muted = !muted;
      if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.7, ctx.currentTime, 0.04);
      syncBadge();
    },
    update(speed, lateralSlip, braking, state, elevFrac, onGroomed, fireLevel) {
      if (!ctx || ctx.state !== "running") return;
      const now = ctx.currentTime;
      const speedNorm = THREE.MathUtils.clamp(speed / 28, 0, 1);

      const targetWindGain = state === "ON_LIFT"
        ? 0.065 + elevFrac * 0.04
        : 0.018 + speedNorm * speedNorm * 0.24;
      const targetWindFreq = state === "ON_LIFT"
        ? 300 + elevFrac * 180
        : 180 + speedNorm * 820;

      windGain.gain.setTargetAtTime(targetWindGain, now, 0.08);
      windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.08);

      let targetCarve = 0;
      let targetCarveFreq = onGroomed ? 1550 : 950;
      if (state === "SKIING" && speed > 1.2) {
        const glideHiss = Math.min(0.045, speed * 0.0022);
        const edgeHiss = Math.min(0.24, lateralSlip * 0.04);
        const brakeHiss = braking ? Math.min(0.24, speed * 0.019) : 0;
        targetCarve = Math.min(0.32, glideHiss + edgeHiss + brakeHiss);
        targetCarveFreq =
          (onGroomed ? 1350 : 880) +
          Math.min(1150, lateralSlip * 145 + (braking ? 520 : 0));
      } else if (state === "WIPED_OUT" && speed > 1.0) {
        targetCarve = Math.min(0.26, speed * 0.03);
        targetCarveFreq = 720;
      }

      carveGain.gain.setTargetAtTime(targetCarve, now, 0.05);
      carveFilter.frequency.setTargetAtTime(targetCarveFreq, now, 0.06);

      const targetFire =
        state === "WIPED_OUT"
          ? 0
          : fireLevel >= 2
            ? 0.1 + speedNorm * 0.06
            : fireLevel === 1
              ? 0.045 + speedNorm * 0.03
              : 0;
      fireGain.gain.setTargetAtTime(targetFire, now, 0.08);
      fireFilter.frequency.setTargetAtTime(280 + speedNorm * 240, now, 0.08);
    },
    playThrow() {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const burst = ctx.createBufferSource();
      burst.buffer = noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.frequency.setValueAtTime(650, now);
      filt.frequency.exponentialRampToValueAtTime(1900, now + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      burst.connect(filt).connect(g).connect(master);
      burst.start(now, Math.random() * 2.0, 0.13);
    },
    playImpact(intensity = 0.6) {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const strength = THREE.MathUtils.clamp(intensity, 0.15, 1.0);

      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
      oscGain.gain.setValueAtTime(0.3 * strength, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(oscGain).connect(master);
      osc.start(now);
      osc.stop(now + 0.19);

      const burst = ctx.createBufferSource();
      burst.buffer = noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.frequency.value = 880;
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.26 * strength, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      burst.connect(filt).connect(bGain).connect(master);
      burst.start(now, Math.random() * 2.0, 0.21);
    },
    playStomp(multiplier = 1) {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const baseFreq = 440 * Math.min(1.6, 0.9 + multiplier * 0.15);
      const notes = [baseFreq, baseFreq * 1.25, baseFreq * 1.5];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "triangle";
        const t0 = now + idx * 0.055;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(0.14, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22);
        osc.connect(g).connect(master);
        osc.start(t0);
        osc.stop(t0 + 0.24);
      });
    },
    playFireIgnite(full = false) {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const burst = ctx.createBufferSource();
      burst.buffer = noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.frequency.setValueAtTime(220, now);
      filt.frequency.exponentialRampToValueAtTime(full ? 1400 : 950, now + 0.35);
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(full ? 0.3 : 0.22, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      burst.connect(filt).connect(bGain).connect(master);
      burst.start(now, 0, 0.54);

      const chord = full ? [261.63, 329.63, 392.0, 523.25] : [261.63, 329.63, 392.0];
      chord.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = "sawtooth";
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 1700;
        const t0 = now + idx * 0.04;
        osc.frequency.setValueAtTime(freq, t0);
        g.gain.setValueAtTime(0.085, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.6);
        osc.connect(lp).connect(g).connect(master);
        osc.start(t0);
        osc.stop(t0 + 0.62);
      });
    },
    playScoreLost() {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = 650;
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(82, now + 0.42);
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(lp).connect(g).connect(master);
      osc.start(now);
      osc.stop(now + 0.47);
    },
  };
}

function buildPlayerRig() {
  const root = new THREE.Group();
  const slopeGroup = new THREE.Group();
  root.add(slopeGroup);

  const leanGroup = new THREE.Group();
  slopeGroup.add(leanGroup);

  const flipPivot = new THREE.Group();
  flipPivot.position.set(0, 0.94, 0);
  leanGroup.add(flipPivot);

  const spinGroup = new THREE.Group();
  flipPivot.add(spinGroup);

  const visual = new THREE.Group();
  visual.position.set(0, -0.94, 0);
  spinGroup.add(visual);

  const jacketMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.58, metalness: 0.05 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.72 });
  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.75 });
  const packMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4, metalness: 0.2 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.3, metalness: 0.5 });
  const helmetMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.32, metalness: 0.08 });
  const goggleLensMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.08,
    metalness: 0.85,
  });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.8 });
  const skiTopMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.3, metalness: 0.35 });
  const skiStripeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.35, metalness: 0.25 });
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.75 });

  const stanceGroup = new THREE.Group();
  visual.add(stanceGroup);

  function makeLeg(sideX) {
    const hip = new THREE.Group();
    hip.position.set(sideX, 0.88, 0);

    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.28, 6, 10), pantsMat);
    thigh.position.set(0, -0.2, 0);
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.set(0, -0.4, 0);
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.25, 6, 10), pantsMat);
    shin.position.set(0, -0.18, 0);
    shin.castShadow = true;
    knee.add(shin);

    const bootUpper = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.2, 0.23), bootMat);
    bootUpper.position.set(0, -0.34, 0.02);
    bootUpper.castShadow = true;
    const bootToe = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.32), bootMat);
    bootToe.position.set(0, -0.4, 0.06);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.06), buckleMat);
    buckle.position.set(0, -0.31, 0.09);
    knee.add(bootUpper, bootToe, buckle);

    return { hip, knee };
  }

  const legL = makeLeg(0.17);
  const legR = makeLeg(-0.17);
  stanceGroup.add(legL.hip, legR.hip);

  const upperBody = new THREE.Group();
  upperBody.position.set(0, 0.88, 0);
  stanceGroup.add(upperBody);

  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.16, 6, 10), pantsMat);
  hips.rotation.z = Math.PI / 2;
  hips.position.set(0, 0.02, 0);
  upperBody.add(hips);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.36, 8, 12), jacketMat);
  torso.scale.set(1.12, 1.0, 0.76);
  torso.position.set(0, 0.36, 0);
  torso.castShadow = true;
  upperBody.add(torso);

  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.16, 12), jacketMat);
  skirt.scale.set(1.06, 1, 0.78);
  skirt.position.set(0, 0.1, 0);
  const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.56, 0.03), trimMat);
  zipper.position.set(0, 0.37, 0.185);
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.11, 10), trimMat);
  collar.position.set(0, 0.66, 0);
  upperBody.add(skirt, zipper, collar);

  const pack = new THREE.Group();
  pack.position.set(0, 0.38, -0.22);
  const packBody = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.44, 0.15), packMat);
  packBody.castShadow = true;
  const packTop = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.18, 5, 8), trimMat);
  packTop.rotation.z = Math.PI / 2;
  packTop.position.set(0, 0.21, 0);
  const packAccent = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.16), buckleMat);
  packAccent.position.set(0, 0.06, -0.005);
  pack.add(packBody, packTop, packAccent);
  upperBody.add(pack);

  function makeArm(sideSign) {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideSign * 0.3, 0.54, 0);

    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.22, 6, 8), jacketMat);
    upper.position.set(0, -0.15, 0);
    upper.castShadow = true;
    shoulder.add(upper);

    const elbow = new THREE.Group();
    elbow.position.set(0, -0.3, 0);
    elbow.rotation.x = -0.68;
    shoulder.add(elbow);

    const forearm = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.2, 6, 8), jacketMat);
    forearm.position.set(0, -0.13, 0);
    forearm.castShadow = true;
    elbow.add(forearm);

    const glove = new THREE.Mesh(new THREE.SphereGeometry(0.078, 8, 8), gloveMat);
    glove.position.set(0, -0.27, 0);
    elbow.add(glove);

    const pole = new THREE.Group();
    pole.position.set(0, -0.27, 0);
    pole.rotation.x = 1.05;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.014, 1.18, 6), poleMat);
    shaft.position.set(0, -0.5, 0);
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.02, 0.14, 6), gloveMat);
    grip.position.set(0, 0.02, 0);
    const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.015, 8), trimMat);
    basket.position.set(0, -1.0, 0);
    pole.add(shaft, grip, basket);
    elbow.add(pole);

    return { shoulder, elbow, pole };
  }

  const armL = makeArm(1);
  const armR = makeArm(-1);
  upperBody.add(armL.shoulder, armR.shoulder);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.78, 0.02);
  upperBody.add(headGroup);

  const gaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.14, 10), trimMat);
  gaiter.position.set(0, -0.05, 0);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.195, 16, 14), helmetMat);
  helmet.scale.set(0.95, 0.98, 1.06);
  helmet.position.set(0, 0.07, -0.01);
  helmet.castShadow = true;
  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.025, 0.1), helmetMat);
  brim.position.set(0, 0.14, 0.16);
  brim.rotation.x = 0.2;

  const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.195, 0.055, 16, 1, true), trimMat);
  strap.position.set(0, 0.06, -0.01);

  const goggleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.105, 0.07), trimMat);
  goggleFrame.position.set(0, 0.055, 0.165);
  const goggleLens = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.085, 0.05), goggleLensMat);
  goggleLens.position.set(0, 0.055, 0.185);
  headGroup.add(gaiter, helmet, brim, strap, goggleFrame, goggleLens);

  const skiGear = new THREE.Group();
  function makeSki(xPos) {
    const ski = new THREE.Group();
    ski.position.set(xPos, 0.03, 0);

    const body = new THREE.Mesh(new THREE.BoxGeometry(0.135, 0.032, 1.52), skiTopMat);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 1.44), skiStripeMat);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.028, 0.28), skiTopMat);
    tip.position.set(0, 0.04, 0.87);
    tip.rotation.x = -0.32;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.028, 0.26), skiTopMat);
    tail.position.set(0, 0.038, -0.86);
    tail.rotation.x = 0.3;
    const binding = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.36), trimMat);
    binding.position.set(0, 0.035, 0.0);

    ski.add(body, stripe, tip, tail, binding);
    return ski;
  }
  skiGear.add(makeSki(0.17), makeSki(-0.17));
  visual.add(skiGear);

  const boardGear = new THREE.Group();
  const boardDeck = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.036, 1.28), skiTopMat);
  boardDeck.position.set(0, 0.03, 0);
  const boardStripe = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.04, 1.24), skiStripeMat);
  boardStripe.position.set(0, 0.03, 0);

  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.034, 12), skiTopMat);
  nose.scale.set(1, 1, 1.25);
  nose.position.set(0, 0.055, 0.73);
  nose.rotation.x = -0.25;

  const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.034, 12), skiTopMat);
  tail.scale.set(1, 1, 1.25);
  tail.position.set(0, 0.055, -0.73);
  tail.rotation.x = 0.25;

  const bindF = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.15), trimMat);
  bindF.position.set(0, 0.06, 0.25);
  bindF.rotation.y = 0.22;
  const bindB = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.15), trimMat);
  bindB.position.set(0, 0.06, -0.25);
  bindB.rotation.y = -0.22;

  boardGear.add(boardDeck, boardStripe, nose, tail, bindF, bindB);
  boardGear.visible = false;
  visual.add(boardGear);

  const riderChair = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.16, 0.74), trimMat);
  seat.position.set(0, 0.28, 0);
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.88, 0.14), trimMat);
  back.position.set(0, 0.76, -0.34);
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 2.35, 8), poleMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, 0.72, 0.44);
  const hanger = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.3, 8), trimMat);
  hanger.position.set(0, 1.46, -0.15);
  riderChair.add(seat, back, bar, hanger);
  riderChair.visible = false;
  root.add(riderChair);

  function setPose(crouch, steerLean, isBoard, airborne, onLift, isSwitch, grabbing, dt, throwAnim = 0, gear = "skis") {
    if (onLift) {
      upperBody.position.y = 0.88;
      upperBody.rotation.set(0, 0, 0);
      legL.hip.position.y = 0.88;
      legR.hip.position.y = 0.88;
      legL.hip.rotation.x = -1.45;
      legR.hip.rotation.x = -1.45;
      legL.knee.rotation.x = 1.45;
      legR.knee.rotation.x = 1.45;
      armL.shoulder.rotation.set(-0.2, 0, -0.15);
      const throwArc = Math.sin(throwAnim * Math.PI);
      armR.shoulder.rotation.set(-0.2 - throwArc * 2.1, 0, 0.15 + throwArc * 0.25);
      headGroup.rotation.y = lerpAngle(headGroup.rotation.y, 0, Math.min(1, dt * 10));
      return;
    }

    if (gear === "patrol") {
      upperBody.position.set(0, 0.72, -0.26);
      legL.hip.position.set(0.24, 0.72, -0.24);
      legR.hip.position.set(-0.24, 0.72, -0.24);
      legL.hip.rotation.set(-0.82, 0, -0.14);
      legR.hip.rotation.set(-0.82, 0, 0.14);
      legL.knee.rotation.x = 1.12;
      legR.knee.rotation.x = 1.12;
      upperBody.rotation.set(0.32 + crouch * 0.18, 0, -steerLean * 0.25);
      headGroup.rotation.y = lerpAngle(headGroup.rotation.y, 0, Math.min(1, dt * 10));
      if (airborne && grabbing) {
        armR.shoulder.rotation.set(-0.35, 0, 1.05);
        armL.shoulder.rotation.set(-1.12, 0, -0.12);
      } else {
        armL.shoulder.rotation.set(-1.12, 0, -0.12);
        armR.shoulder.rotation.set(-1.12, 0, 0.12);
      }
      return;
    } else {
      upperBody.position.z = 0;
      legL.hip.position.set(0.17, 0.88, 0);
      legR.hip.position.set(-0.17, 0.88, 0);
      legL.hip.rotation.z = 0;
      legR.hip.rotation.z = 0;
    }

    let targetHeadY = 0;
    let targetTorsoTwist = 0;
    if (isBoard) {
      targetHeadY = isSwitch ? 1.05 : -0.95;
      targetTorsoTwist = isSwitch ? 0.3 : -0.1;
    } else {
      targetHeadY = isSwitch ? 1.18 : 0;
      targetTorsoTwist = isSwitch ? 0.48 : 0;
    }
    headGroup.rotation.y = lerpAngle(headGroup.rotation.y, targetHeadY, Math.min(1, dt * 9));
    upperBody.rotation.y = THREE.MathUtils.lerp(upperBody.rotation.y, targetTorsoTwist, Math.min(1, dt * 9));

    const bend = THREE.MathUtils.clamp(grabbing ? 0.96 : crouch, 0, 1);
    const hipDrop = bend * 0.22;
    upperBody.position.y = 0.88 - hipDrop;
    legL.hip.position.y = 0.88 - hipDrop;
    legR.hip.position.y = 0.88 - hipDrop;

    const thighRot = -(0.22 + bend * 0.78);
    const kneeRot = 0.42 + bend * 1.26;
    legL.hip.rotation.x = thighRot;
    legR.hip.rotation.x = thighRot;
    legL.knee.rotation.x = kneeRot;
    legR.knee.rotation.x = kneeRot;

    upperBody.rotation.x = grabbing ? 0.62 : 0.14 + bend * 0.52;
    upperBody.rotation.z = -steerLean * 0.22 * (isSwitch ? -1 : 1);

    if (airborne && grabbing) {
      armR.shoulder.rotation.set(-1.25, 0, -0.25);
      armL.shoulder.rotation.set(-0.25, 0, -1.15);
    } else if (airborne) {
      armL.shoulder.rotation.set(-0.4, 0, -0.75);
      armR.shoulder.rotation.set(-0.4, 0, 0.75);
    } else if (isBoard) {
      armL.shoulder.rotation.set(-0.1, 0, -0.52 - bend * 0.2);
      armR.shoulder.rotation.set(-0.1, 0, 0.52 + bend * 0.2);
    } else {
      armL.shoulder.rotation.set(-0.28 - bend * 0.45, 0, -0.28 + bend * 0.14);
      armR.shoulder.rotation.set(-0.28 - bend * 0.45, 0, 0.28 - bend * 0.14);
    }
  }

  return {
    root,
    slopeGroup,
    leanGroup,
    flipPivot,
    spinGroup,
    visual,
    stanceGroup,
    headGroup,
    upperBody,
    jacketMat,
    pantsMat,
    helmetMat,
    skiStripeMat,
    baseJacketHex: 0xea580c,
    skiGear,
    boardGear,
    poleL: armL.pole,
    poleR: armR.pole,
    riderChair,
    setPose,
  };
}

function evaluateTrick(player, landedSwitch) {
  const flips = Math.round(Math.abs(player.totalAirPitch) / (Math.PI * 2));
  const spinSteps = Math.round(Math.abs(player.totalAirSpin) / Math.PI);
  const spinDeg = spinSteps * 180;
  const hasGrab = player.grabTime >= 0.14;
  const bigAir = player.airTime >= 0.95;

  const hasRail = (player.railComboPts || 0) > 0;
  if (flips === 0 && spinDeg < 180 && !hasGrab && !bigAir && !hasRail) {
    return null;
  }

  let basePts = 0;
  const parts = [];
  let mult = 1.0;

  if (player.startedSwitch) {
    parts.push("Switch");
    if (flips > 0 || spinDeg >= 180 || hasGrab) mult += 0.5;
  }

  if (flips > 0) {
    const dir = player.totalAirPitch > 0 ? "Frontflip" : "Backflip";
    parts.push(flips === 1 ? dir : `${flips}x ${dir}`);
    basePts += flips === 1 ? 3000 : 3000 + (flips - 1) * 3500;
    mult += flips === 1 ? 1.0 : 2.0;
  }

  if (spinDeg >= 180) {
    parts.push(`${spinDeg}`);
    if (spinSteps === 1) {
      basePts += 750;
    } else if (spinSteps === 2) {
      basePts += 1600;
      mult += 0.5;
    } else if (spinSteps === 3) {
      basePts += 2800;
      mult += 1.0;
    } else {
      basePts += 4400 + (spinSteps - 4) * 1800;
      mult += 1.5;
    }
  }

  if (flips > 0 && spinDeg >= 180) {
    mult += 1.5;
  }

  if (hasGrab) {
    const grabName = player.gear === "patrol"
      ? "One-Hand Sled Grab"
      : player.gear === "medic"
        ? "Rescue Grab"
        : player.gear === "snowboard"
          ? (player.startedSwitch ? "Method Grab" : "Indy Grab")
          : (player.startedSwitch ? "Japan Grab" : "Mute Grab");
    parts.push(grabName);
    basePts += 850 + Math.round(Math.min(1.6, player.grabTime) * 900);
    if (flips > 0 || spinDeg >= 360) mult += 0.5;
  }

  if (hasRail) {
    basePts += player.railComboPts;
    parts.unshift(player.railComboName);
    if (flips > 0 || spinDeg >= 180 || hasGrab) mult += 0.5;
  }

  if (bigAir) {
    basePts += Math.round((player.airTime - 0.65) * 800);
    if (parts.length === 0) parts.push("Big Air");
  }

  if (landedSwitch) {
    parts.push("to Switch");
    if (flips > 0 || spinDeg >= 360) mult += 0.5;
  }

  const fireMult = player.fireLevel >= 3 ? 3.0 : player.fireLevel === 2 ? 2.0 : player.fireLevel === 1 ? 1.5 : 1.0;
  const totalMult = Math.round(mult * fireMult * 10) / 10;
  const points = Math.round((basePts * totalMult) / 10) * 10;

  return {
    name: parts.join(" "),
    points,
    mult: totalMult,
  };
}

function findLift(regex) {
  return activeLifts.find((l) => regex.test(l.name)) || null;
}

function findHighestLift() {
  return activeLifts.reduce((best, l) => (!best || l.topPos.y > best.topPos.y ? l : best), null);
}

function findLowestBaseLift() {
  const candidates = activeLifts.filter((l) => l.length > 500);
  const pool = candidates.length ? candidates : activeLifts;
  return pool.reduce((best, l) => (!best || l.bottomPos.y < best.bottomPos.y ? l : best), null);
}

function findNearestRunName(x, z) {
  if (!worldData || !worldData.runs.length) return "Off-Piste";
  let bestDistSq = 28 * 28;
  let bestName = "Off-Piste / Bowl";
  for (const run of worldData.runs) {
    if (!run.name || run.name === "Unnamed Run") continue;
    for (let i = 0; i < run.points.length; i++) {
      const dx = run.points[i][0] - x;
      const dz = run.points[i][1] - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestName = run.name;
      }
    }
  }
  return bestName;
}

async function init() {
  const [metaRes, binRes, worldRes] = await Promise.all([
    fetch("./public/data/meta.json"),
    fetch("./public/data/heightmap.bin"),
    fetch("./public/data/world.json"),
  ]);
  meta = await metaRes.json();
  heights = new Float32Array(await binRes.arrayBuffer());
  worldData = await worldRes.json();

  let vistaHeights = null;
  let vistaLakeMask = null;
  if (meta.vista) {
    const [vBinRes, vLakeRes] = await Promise.all([
      fetch("./public/data/vista_heightmap.bin"),
      fetch("./public/data/vista_lake.bin"),
    ]);
    if (vBinRes.ok && vLakeRes.ok) {
      vistaHeights = new Float32Array(await vBinRes.arrayBuffer());
      vistaLakeMask = new Uint8Array(await vLakeRes.arrayBuffer());
    }
  }

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(FOG_COLOR_HEX, FOG_DENSITY);

  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.5, 95000);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.enabled = false;

  const sunOffset = new THREE.Vector3(240, 350, 175);
  scene.environment = buildAlpineEnvMap(renderer, sunOffset);
  scene.environmentIntensity = 0.65;

  scene.add(buildSkyDome(sunOffset));
  scene.add(new THREE.HemisphereLight(0xdbeafe, 0x64748b, 0.88));

  const sun = new THREE.DirectionalLight(0xfff5e0, 2.35);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.00035;
  sun.shadow.camera.near = 30;
  sun.shadow.camera.far = 1100;
  const sd = 190;
  sun.shadow.camera.left = -sd;
  sun.shadow.camera.right = sd;
  sun.shadow.camera.top = sd;
  sun.shadow.camera.bottom = -sd;
  scene.add(sun);
  scene.add(sun.target);

  let lakeWater = null;
  if (meta.vista && vistaHeights && vistaLakeMask) {
    scene.add(buildVistaTerrain(meta.vista, vistaHeights, vistaLakeMask));
    if (meta.vista.lakePixels > 0) {
      lakeWater = buildLakeTahoeWater(meta.vista, vistaLakeMask, sunOffset);
      scene.add(lakeWater.mesh);
    }
  }

  const masks = buildSurfaceMasks(worldData);
  scene.add(buildTerrainMesh(worldData.runs, renderer));
  scene.add(buildRockOutcrops(masks));
  scene.add(buildRunMarkers(worldData.runs));
  scene.add(buildBuildings(worldData.buildings));
  scene.add(buildLifts(worldData.lifts));

  const forest = buildForest(masks);
  scene.add(forest.group);

  const puffTex = buildSoftPuffTexture();
  const tracks = buildSnowTracks(scene);
  const spray = buildSnowSpray(scene, puffTex);
  const fireFX = buildTieredCelebrationFX(scene, puffTex);
  const flurries = buildAmbientFlurries(scene, puffTex);
  const rig = buildPlayerRig();
  scene.add(rig.root);
  const extras = attachExtraCharacterRigs(rig, scene);

  const elHud = document.getElementById("hud");
  const elSpeed = document.getElementById("speed-val");
  const elElev = document.getElementById("elev-val");
  const elVert = document.getElementById("vert-val");
  const elScore = document.getElementById("score-val");
  const elBest = document.getElementById("best-val");
  const elFireFill = document.getElementById("fire-fill");
  const elFireStatus = document.getElementById("fire-status");
  const elFireTier = document.getElementById("fire-tier");
  const elRun = document.getElementById("run-name");
  const elSurface = document.getElementById("surface-name");
  const elStance = document.getElementById("stance-badge");
  const elGear = document.getElementById("gear-badge");
  const elAudio = document.getElementById("audio-badge");
  const elMusic = document.getElementById("music-badge");
  const elPrompt = document.getElementById("prompt");
  const elToast = document.getElementById("toast");
  const elAirTicker = document.getElementById("air-ticker");

  let toastTimer = 0;
  function showToast(text, kind = "trick", duration = 2.2) {
    elToast.textContent = text;
    elToast.className = `panel ${kind}`;
    elToast.style.display = "block";
    toastTimer = duration;
  }

  const audio = createAudioEngine(elAudio, elMusic);
  const snowballs = buildSnowballSystem(scene, spray, forest, audio);

  // Locate iconic Olympic Valley lifts for instant sector drops
  const siberiaLift = findLift(/siberia/i) || findHighestLift();
  const tramLift = findLift(/tram|high\s*camp/i) || findLift(/bailey|big\s*blue/i) || siberiaLift;
  const goldCoastLift = findLift(/funitel/i) || findLift(/gold\s*coast/i) || tramLift;
  const kt22Lift = findLift(/kt[-\s]?22/i) || findLowestBaseLift();
  const villageBaseLift = findLift(/funitel/i) || findLift(/kt[-\s]?22/i) || findLowestBaseLift();

  const terrainPark = buildTerrainPark({
    scene,
    meta,
    goldCoastLift,
    getTerrainHeight,
    getTerrainNormal,
    puffTex,
    forest,
  });

  const player = {
    x: 0,
    y: 0,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    isSwitch: false,
    bodyYawOffset: 0,
    steerSmoothed: 0,
    slopePitch: 0,
    crouchAmt: 0,
    landCompress: 0,
    airSpin: 0,
    airPitch: 0,
    airSpinRate: 0,
    airPitchRate: 0,
    totalAirSpin: 0,
    totalAirPitch: 0,
    airTime: 0,
    grabTime: 0,
    grabbing: false,
    startedSwitch: false,
    lean: 0,
    lateralSlip: 0,
    onGroomed: true,
    state: "SKIING",
    gear: "skis",
    freeCam: false,
    vertMeters: 0,
    lastGroundY: 0,
    score: 0,
    bestScore: 0,
    fireLevel: 0,
    lift: null,
    liftT: 0,
    liftVel: new THREE.Vector3(),
    nearbyLift: null,
    throwCooldown: 0,
    throwAnim: 0,
    onRamp: false,
    lastRampId: null,
    rampPitch: 0,
    grindRail: null,
    grindT: 0,
    grindDir: 1,
    grindSpeed: 0,
    grindTime: 0,
    grindAngle: 0,
    grindSlideType: "50-50",
    railComboPts: 0,
    railComboName: "",
    railCooldown: 0,
    wipeoutTimer: 0,
    fallRoll: 0,
    fallPitch: 0,
  };

  function syncScoreHUD() {
    elScore.textContent = player.score.toLocaleString();
    elBest.textContent = `Best ${player.bestScore.toLocaleString()}`;
    const pct = Math.min(100, (player.score / CONFETTI_PTS) * 100);
    elFireFill.style.width = `${pct}%`;

    elHud.classList.remove("tier-fire", "tier-rainbow", "tier-gold");
    elFireStatus.classList.remove("t1", "t2", "t3");

    if (player.fireLevel >= 3) {
      elHud.classList.add("tier-gold");
      elFireStatus.textContent = "1M GOLD CONFETTI!";
      elFireStatus.classList.add("t3");
      elFireTier.textContent = "3x Pts";
    } else if (player.fireLevel === 2) {
      elHud.classList.add("tier-rainbow");
      const toGold = Math.max(0, CONFETTI_PTS - player.score);
      elFireStatus.textContent = `RAINBOWS · ${Math.ceil(toGold / 1000)}k to Gold`;
      elFireStatus.classList.add("t2");
      elFireTier.textContent = "2x Pts";
    } else if (player.fireLevel === 1) {
      elHud.classList.add("tier-fire");
      const toRb = Math.max(0, RAINBOW_PTS - player.score);
      elFireStatus.textContent = `ON FIRE · ${Math.ceil(toRb / 1000)}k to Rainbow`;
      elFireStatus.classList.add("t1");
      elFireTier.textContent = "1.5x Pts";
    } else {
      const toFire = Math.max(0, FIRE_PTS - player.score);
      elFireStatus.textContent = `${Math.ceil(toFire / 1000)}k pts to Fire`;
      elFireTier.textContent = "1x Pts";
    }
  }

  function syncStanceBadge() {
    elStance.textContent = player.isSwitch ? "Switch" : "Regular";
    elStance.className = player.isSwitch ? "badge switch-on" : "badge subtle";
  }

  function applyGearVisuals() {
    const g = player.gear;
    const isBoard = g === "snowboard";
    const isSkiType = g === "skis" || g === "medic";
    const isPatrol = g === "patrol";

    rig.skiGear.visible = isSkiType;
    rig.boardGear.visible = isBoard;
    rig.poleL.visible = g === "skis";
    rig.poleR.visible = g === "skis";
    rig.stanceGroup.rotation.y = isBoard ? 1.25 : 0;

    if (isPatrol && player.isSwitch) {
      player.isSwitch = false;
      player.bodyYawOffset = 0;
      syncStanceBadge();
    }

    elGear.textContent = GEAR_LABELS[g] || "Skis";
    elGear.className = (isPatrol || g === "medic") ? "badge patrol" : "badge";
    extras.applyGear(g);
  }

  function snapCameraBehindPlayer() {
    const backX = Math.sin(player.yaw);
    const backZ = Math.cos(player.yaw);
    camera.position.set(player.x - backX * 10.5, player.y + 5.2, player.z - backZ * 10.5);
    camera.lookAt(player.x + backX * 9, player.y + 1.5, player.z + backZ * 9);
  }

  function resetPose() {
    player.steerSmoothed = 0;
    player.isSwitch = false;
    player.bodyYawOffset = 0;
    player.airSpin = 0;
    player.airPitch = 0;
    player.airSpinRate = 0;
    player.airPitchRate = 0;
    player.totalAirSpin = 0;
    player.totalAirPitch = 0;
    player.airTime = 0;
    player.grabTime = 0;
    player.grabbing = false;
    player.lean = 0;
    player.crouchAmt = 0;
    player.landCompress = 0;
    player.wipeoutTimer = 0;
    rig.flipPivot.position.y = 0.94;
    rig.flipPivot.rotation.set(0, 0, 0);
    rig.spinGroup.rotation.set(0, 0, 0);
    rig.leanGroup.rotation.set(0, 0, 0);
    rig.slopeGroup.rotation.set(0, 0, 0);
    player.onRamp = false;
    player.lastRampId = null;
    player.grindRail = null;
    player.railComboPts = 0;
    player.railComboName = "";
    elAirTicker.style.display = "none";
    syncStanceBadge();
  }

  function dropAt(x, z, customYaw = null) {
    player.state = "SKIING";
    player.lift = null;
    rig.riderChair.visible = false;
    extras.setOnLift(false);
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    resetPose();
    tracks.reset();

    player.x = THREE.MathUtils.clamp(x, -meta.sizeX * 0.47, meta.sizeX * 0.47);
    player.z = THREE.MathUtils.clamp(z, -meta.sizeZ * 0.47, meta.sizeZ * 0.47);
    player.y = getTerrainHeight(player.x, player.z);
    player.lastGroundY = player.y;

    if (customYaw !== null) {
      player.yaw = customYaw;
    } else {
      const n = getTerrainNormal(player.x, player.z);
      if (Math.hypot(n.x, n.z) > 0.04) {
        player.yaw = Math.atan2(n.x, n.z);
      }
    }

    extras.snapSled(player, getTerrainHeight);
    if (!player.freeCam) {
      controls.enabled = false;
      snapCameraBehindPlayer();
    }
  }

  function dropAtLiftTop(lift, label, faceLake = false) {
    if (!lift) {
      dropAt(0, 0, Math.PI * 0.6);
      return;
    }
    const pTop = lift.curve.getPointAt(0.95);
    const pDown = lift.curve.getPointAt(0.84);
    const dx = pDown.x - pTop.x;
    const dz = pDown.z - pTop.z;
    const len = Math.hypot(dx, dz) || 1;
    const sx = pTop.x - (dz / len) * 14;
    const sz = pTop.z + (dx / len) * 14;
    // Face east-southeast across Olympic Valley toward Lake Tahoe on upper ridge drops
    const yaw = faceLake ? Math.atan2(1.0, 0.35) : Math.atan2(dx, dz);
    dropAt(sx, sz, yaw);
    if (label) showToast(label, "trick", 1.7);
  }

  function dropAtSector(sector, silent = false) {
    if (sector === "siberia") {
      dropAtLiftTop(siberiaLift, silent ? null : "Siberia Ridge — Lake Tahoe Panorama", true);
    } else if (sector === "highcamp") {
      dropAtLiftTop(tramLift, silent ? null : "High Camp (8,200 ft)", true);
    } else if (sector === "goldcoast") {
      dropAtLiftTop(goldCoastLift, silent ? null : "Gold Coast Mid-Mountain", true);
    } else if (sector === "kt22") {
      dropAtLiftTop(kt22Lift, silent ? null : "KT-22 Summit", false);
    } else if (sector === "park") {
      dropAt(terrainPark.spawn.x, terrainPark.spawn.z, terrainPark.spawn.yaw);
      if (!silent) showToast("Gold Coast Terrain Park — Kickers & Rails", "trick", 1.8);
    } else if (sector === "village") {
      if (villageBaseLift) {
        const b = villageBaseLift.bottomPos;
        const pUp = villageBaseLift.curve.getPointAt(0.08);
        dropAt(b.x, b.z, Math.atan2(pUp.x - b.x, pUp.z - b.z));
      } else {
        dropAt(0, 0, 0);
      }
      if (!silent) showToast("The Village at Palisades Tahoe", "trick", 1.5);
    }
  }

  function boardLift(lift) {
    player.state = "ON_LIFT";
    player.lift = lift;
    player.liftT = 0.015;
    player.vx = 0;
    player.vy = 0;
    player.vz = 0;
    resetPose();
    tracks.reset();
    rig.riderChair.visible = true;
    extras.setOnLift(true);

    const p = lift.curve.getPointAt(player.liftT);
    const tan = lift.curve.getTangentAt(player.liftT);
    const side = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();
    player.x = p.x + side.x * 2.1;
    player.y = p.y - 2.3;
    player.z = p.z + side.z * 2.1;
    player.yaw = Math.atan2(tan.x, tan.z);

    controls.enabled = true;
    controls.target.set(player.x, player.y + 1.2, player.z);
    camera.position.set(
      player.x - Math.sin(player.yaw) * 14 + 6,
      player.y + 6,
      player.z - Math.cos(player.yaw) * 14
    );
  }

  const aimDirVec = new THREE.Vector3();
  const ballOriginVec = new THREE.Vector3();

  function throwLiftSnowball() {
    if (player.state !== "ON_LIFT" || player.throwCooldown > 0) return;
    player.throwCooldown = 0.24;
    player.throwAnim = 1.0;

    camera.getWorldDirection(aimDirVec).normalize();
    ballOriginVec.set(
      player.x + aimDirVec.x * 0.75,
      player.y + 1.45 + aimDirVec.y * 0.35,
      player.z + aimDirVec.z * 0.75
    );
    snowballs.throwBall(ballOriginVec, aimDirVec, player.liftVel);
    mp.sendSnowball(ballOriginVec, aimDirVec, player.liftVel);
  }

  function enterAirborne(initialVy, keepRailCombo = false) {
    player.vy = initialVy;
    if (!keepRailCombo) {
      player.railComboPts = 0;
      player.railComboName = "";
    }
    player.airSpin = 0;
    player.airPitch = 0;
    player.airSpinRate = 0;
    player.airPitchRate = 0;
    player.totalAirSpin = 0;
    player.totalAirPitch = 0;
    player.airTime = 0;
    player.grabTime = 0;
    player.grabbing = false;
    player.startedSwitch = player.isSwitch;
    player.state = "AIRBORNE";
    tracks.reset();
  }

  function triggerWipeout(reason, crashPitch, crashRoll) {
    const lostPoints = player.score;
    const wasLit = player.fireLevel > 0;

    player.state = "WIPED_OUT";
    player.wipeoutTimer = 1.85;
    player.fallPitch = crashPitch;
    player.fallRoll = crashRoll;
    player.vy = 0;
    player.vx *= 0.62;
    player.vz *= 0.62;
    player.grabbing = false;

    player.score = 0;
    player.fireLevel = 0;
    player.grindRail = null;
    player.railComboPts = 0;
    player.railComboName = "";
    fireFX.extinguish();
    elAirTicker.style.display = "none";
    syncScoreHUD();

    spray.emit(player.x, player.y + 0.4, player.z, player.vx * 0.25, 2.4, player.vz * 0.25, wasLit ? 36 : 28);
    audio.playImpact(0.95);
    if (lostPoints > 0) {
      audio.playScoreLost();
      showToast(`${reason} — Lost ${lostPoints.toLocaleString()} pts`, "crash", 2.2);
    } else {
      showToast(reason, "crash", 1.85);
    }
  }

  const minimap = buildPlayfulMinimap({
    meta,
    world: worldData,
    lifts: activeLifts,
    masks,
    forest,
    getTerrainHeight,
    getTerrainNormal,
    onDropIn: (wx, wz) => {
      if (!mp.isJoined()) return;
      audio.unlock();
      dropAt(wx, wz);
      showToast("Dropped in from Trail Map", "trick", 1.4);
    },
  });

  document.querySelectorAll(".sector-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      audio.unlock();
      dropAtSector(btn.dataset.sector);
    });
  });

  applyGearVisuals();
  // Start on Siberia Ridge facing Lake Tahoe!
  dropAtSector("siberia", true);
  syncScoreHUD();

  const mp = initMultiplayer({
    scene,
    rig,
    extras,
    player,
    snowballs,
    audio,
    showToast,
    applyGearVisuals,
    onJoinComplete: () => {
      snapCameraBehindPlayer();
    },
  });

  document.getElementById("stats").textContent =
    `${worldData.lifts.length} lifts · ${worldData.runs.length} runs · ${Math.round(meta.verticalM * 3.28084).toLocaleString()} ft vert`;

  let downX = 0;
  let downY = 0;
  renderer.domElement.addEventListener("pointerdown", (e) => {
    audio.unlock();
    downX = e.clientX;
    downY = e.clientY;
  });
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!mp.isJoined() || e.button !== 0 || player.state !== "ON_LIFT") return;
    if (Math.hypot(e.clientX - downX, e.clientY - downY) < 6) {
      throwLiftSnowball();
    }
  });

  window.addEventListener("keydown", (e) => {
    if (!mp.isJoined()) return;
    audio.unlock();
    const code = e.code;
    if (["Space", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(code)) {
      e.preventDefault();
    }
    keys[code] = true;
    if (e.repeat) return;

    if (code === "Tab") {
      const nextIdx = (GEAR_ORDER.indexOf(player.gear) + 1) % GEAR_ORDER.length;
      player.gear = GEAR_ORDER[nextIdx];
      applyGearVisuals();
      extras.snapSled(player, getTerrainHeight);
      tracks.reset();
      showToast(`Switched to ${GEAR_LABELS[player.gear]}`, "trick", 1.3);
    } else if (code === "KeyR" && player.state === "SKIING" && player.gear !== "patrol") {
      player.isSwitch = !player.isSwitch;
      syncStanceBadge();
      spray.emit(player.x, player.y, player.z, 0, 1.0, 0, 6);
    } else if (code === "KeyM") {
      audio.toggleMute();
    } else if (code === "KeyF" || code === "KeyL") {
      const on = audio.toggleMusic();
      showToast(on ? "Lo-Fi Music: On" : "Lo-Fi Music: Off", "trick", 1.1);
    } else if (code === "KeyN") {
      minimap.toggleExpand();
    } else if (code === "Digit1" || code === "KeyT") {
      dropAtSector("siberia");
    } else if (code === "Digit2") {
      dropAtSector("highcamp");
    } else if (code === "Digit3") {
      dropAtSector("goldcoast");
    } else if (code === "Digit4") {
      dropAtSector("kt22");
    } else if (code === "Digit5" || code === "KeyB") {
      dropAtSector("village");
    } else if (code === "Digit6") {
      showToast("Terrain park is deactivated", "trick", 1.4);
    } else if (code === "KeyC") {
      player.freeCam = !player.freeCam;
      controls.enabled = player.freeCam || player.state === "ON_LIFT";
      if (player.freeCam) {
        controls.target.set(player.x, player.y + 2, player.z);
      } else if (player.state !== "ON_LIFT") {
        snapCameraBehindPlayer();
      }
    } else if (code === "KeyE" && player.state === "SKIING" && player.nearbyLift) {
      boardLift(player.nearbyLift);
    } else if (code === "Space" && player.state === "ON_LIFT") {
      throwLiftSnowball();
    } else if (code === "Space" && player.state === "GRINDING") {
      const pts = Math.round((700 + player.grindTime * 1450) * (player.grindSlideType === "Boardslide" ? 1.35 : 1.0));
      player.railComboPts += pts;
      player.railComboName = player.grindRail.isBox ? "Box Slide" : `${player.grindSlideType} Grind`;
      player.grindRail = null;
      player.railCooldown = 0.35;
      enterAirborne(5.8, true);
    } else if (code === "Space" && player.state === "SKIING") {
      const speed = Math.hypot(player.vx, player.vz);
      const n = getTerrainNormal(player.x, player.z);
      const slopeVy = -(n.x * player.vx + n.z * player.vz) / Math.max(0.35, n.y);
      const fireBoost = player.fireLevel >= 2 ? 1.12 : player.fireLevel === 1 ? 1.06 : 1.0;
      const rampBonus = player.onRamp ? 2.6 : 0;
      const popBoost = (4.4 + rampBonus + Math.min(1.05, speed * 0.042)) * fireBoost;
      audio.playJump();
      enterAirborne(Math.max(-1.2, slopeVy * 0.55) + popBoost);
    }
  });

  window.addEventListener("keyup", (e) => {
    keys[e.code] = false;
  });

  window.addEventListener("blur", () => {
    for (const k in keys) keys[k] = false;
  });

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let lastTime = performance.now();
  let hudTimer = 0;
  const upVec = new THREE.Vector3(0, 1, 0);
  const sideVec = new THREE.Vector3();
  const normalVec = new THREE.Vector3();
  const desiredCamPos = new THREE.Vector3();
  const lookTarget = new THREE.Vector3();

  function updateLifts(dt) {
    for (const lift of activeLifts) {
      const mult = player.state === "ON_LIFT" && player.lift === lift ? LIFT_SPEED_MULT : 1;
      lift.offset = (lift.offset + (lift.speedMps * mult * dt) / lift.length) % 1;
      const lat = lift.isCabin ? 2.6 : 2.1;
      for (let i = 0; i < lift.chairCount; i++) {
        const tUp = (i / lift.chairCount + lift.offset) % 1;
        const tDown = (1 - tUp + 1) % 1;

        for (let dir = 0; dir < 2; dir++) {
          const t = dir === 0 ? tUp : tDown;
          const pos = lift.curve.getPointAt(t);
          const tan = lift.curve.getTangentAt(t);
          sideVec.crossVectors(tan, upVec).normalize();

          lift.dummy.position.copy(pos).addScaledVector(sideVec, dir === 0 ? lat : -lat);
          lift.dummy.position.y -= lift.isCabin ? 2.6 : 2.2;
          lift.dummy.rotation.set(0, Math.atan2(tan.x, tan.z), 0);
          lift.dummy.updateMatrix();
          lift.chairs.setMatrixAt(i * 2 + dir, lift.dummy.matrix);
        }
      }
      lift.chairs.instanceMatrix.needsUpdate = true;
    }
  }

  let previewAngle = 0;
  function updatePlayer(dt) {
    if (!mp.isJoined()) {
      previewAngle += dt * 0.14;
      rig.root.position.set(player.x, player.y, player.z);
      rig.root.rotation.set(0, player.yaw, 0);
      rig.setPose(0.15, 0, false, false, false, false, false, dt, 0, player.gear);
      const r = 13;
      camera.position.set(
        player.x - Math.sin(player.yaw + Math.sin(previewAngle) * 0.35) * r,
        player.y + 5.5,
        player.z - Math.cos(player.yaw + Math.sin(previewAngle) * 0.35) * r
      );
      camera.lookAt(player.x + Math.sin(player.yaw) * 18, player.y + 1.5, player.z + Math.cos(player.yaw) * 18);
      return;
    }

    const leftPressed = keys.KeyA || keys.ArrowLeft;
    const rightPressed = keys.KeyD || keys.ArrowRight;
    const tuckPressed = keys.KeyW || keys.ArrowUp;
    const brakePressed = keys.KeyS || keys.ArrowDown;
    const grabPressed = keys.ShiftLeft || keys.ShiftRight;
    const rawSteer = (leftPressed ? 1 : 0) - (rightPressed ? 1 : 0);
    const pitchInput = (tuckPressed ? 1 : 0) - (brakePressed ? 1 : 0);
    const GRAVITY = 9.81;

    if (player.throwCooldown > 0) player.throwCooldown = Math.max(0, player.throwCooldown - dt);
    if (player.railCooldown > 0) player.railCooldown = Math.max(0, player.railCooldown - dt);
    if (player.throwAnim > 0) player.throwAnim = Math.max(0, player.throwAnim - dt * 3.8);

    if (player.state === "ON_LIFT") {
      const lift = player.lift;
      const prevX = player.x;
      const prevY = player.y;
      const prevZ = player.z;

      player.liftT += ((lift.speedMps * LIFT_SPEED_MULT) * dt) / lift.length;

      if (player.liftT >= 0.985) {
        const tan = lift.curve.getTangentAt(0.99);
        const hLen = Math.hypot(tan.x, tan.z) || 1;
        const dirX = tan.x / hLen;
        const dirZ = tan.z / hLen;

        player.state = "SKIING";
        player.lift = null;
        rig.riderChair.visible = false;
        extras.setOnLift(false);
        resetPose();
        tracks.reset();

        player.x = lift.topPos.x + dirX * 7;
        player.z = lift.topPos.z + dirZ * 7;
        player.y = getTerrainHeight(player.x, player.z);
        player.lastGroundY = player.y;
        player.yaw = Math.atan2(dirX, dirZ);
        player.vx = dirX * 5.8;
        player.vz = dirZ * 5.8;
        player.vy = 0;
        extras.snapSled(player, getTerrainHeight);

        if (!player.freeCam) {
          controls.enabled = false;
          snapCameraBehindPlayer();
        }
        elPrompt.style.display = "none";
        return;
      }

      const pos = lift.curve.getPointAt(player.liftT);
      const tan = lift.curve.getTangentAt(player.liftT);
      sideVec.crossVectors(tan, upVec).normalize();

      const lat = lift.isCabin ? 2.6 : 2.1;
      player.x = pos.x + sideVec.x * lat;
      player.y = pos.y - 2.3;
      player.z = pos.z + sideVec.z * lat;
      player.yaw = Math.atan2(tan.x, tan.z);

      const dx = player.x - prevX;
      const dy = player.y - prevY;
      const dz = player.z - prevZ;
      player.liftVel.set(dx / Math.max(dt, 0.001), dy / Math.max(dt, 0.001), dz / Math.max(dt, 0.001));

      camera.position.x += dx;
      camera.position.y += dy;
      camera.position.z += dz;
      controls.target.x += dx;
      controls.target.y += dy;
      controls.target.z += dz;

      rig.root.position.set(player.x, player.y, player.z);
      rig.root.rotation.set(0, player.yaw, 0);
      rig.slopeGroup.rotation.set(0, 0, 0);
      rig.leanGroup.rotation.set(0, 0, 0);
      rig.flipPivot.rotation.set(0, 0, 0);
      rig.spinGroup.rotation.set(0, 0, 0);
      rig.setPose(0, 0, player.gear === "snowboard", false, true, false, false, dt, player.throwAnim);

      audio.update(0, 0, false, "ON_LIFT", player.y / Math.max(1, meta.verticalM), true, player.fireLevel);

      elPrompt.style.display = "block";
      elPrompt.textContent = `Riding ${lift.name} (${Math.round(player.liftT * 100)}%) · 6x Speed · Space or Click to throw snowball`;
      return;
    }

    if (player.state === "WIPED_OUT") {
      player.wipeoutTimer -= dt;
      player.lateralSlip = 0;

      const drag = Math.exp(-2.9 * dt);
      player.vx *= drag;
      player.vz *= drag;
      player.x = THREE.MathUtils.clamp(player.x + player.vx * dt, -meta.sizeX * 0.48, meta.sizeX * 0.48);
      player.z = THREE.MathUtils.clamp(player.z + player.vz * dt, -meta.sizeZ * 0.48, meta.sizeZ * 0.48);
      player.y = getTerrainHeight(player.x, player.z);
      getTerrainNormal(player.x, player.z, normalVec);

      const slideSpeed = Math.hypot(player.vx, player.vz);
      if (slideSpeed > 1.4) {
        tracks.update(player, normalVec, masks.isGroomed(player.x, player.z), true);
        spray.emit(player.x, player.y + 0.25, player.z, -player.vx * 0.2, 1.3, -player.vz * 0.2, 3);
      }

      rig.flipPivot.position.y = THREE.MathUtils.lerp(rig.flipPivot.position.y, 0.28, Math.min(1, dt * 12));
      rig.flipPivot.rotation.x = THREE.MathUtils.lerp(rig.flipPivot.rotation.x, player.fallPitch, Math.min(1, dt * 10));
      rig.flipPivot.rotation.z = THREE.MathUtils.lerp(rig.flipPivot.rotation.z, player.fallRoll, Math.min(1, dt * 10));
      rig.leanGroup.rotation.z = THREE.MathUtils.lerp(rig.leanGroup.rotation.z, 0, Math.min(1, dt * 10));
      rig.slopeGroup.rotation.x = THREE.MathUtils.lerp(rig.slopeGroup.rotation.x, 0, Math.min(1, dt * 10));
      rig.root.position.set(player.x, player.y, player.z);
      rig.root.rotation.set(0, player.yaw, 0);
      rig.spinGroup.rotation.y = player.bodyYawOffset + player.airSpin;
      rig.setPose(0.25, 0, player.gear === "snowboard", true, false, player.isSwitch, false, dt);

      audio.update(slideSpeed, 0, false, "WIPED_OUT", player.y / Math.max(1, meta.verticalM), player.onGroomed, 0);
      elPrompt.style.display = "block";
      elPrompt.textContent = "Wipeout — resetting...";

      if (player.wipeoutTimer <= 0) {
        player.state = "SKIING";
        player.vx = 0;
        player.vz = 0;
        player.vy = 0;
        player.lastGroundY = player.y;
        const n = getTerrainNormal(player.x, player.z);
        if (Math.hypot(n.x, n.z) > 0.04) {
          player.yaw = Math.atan2(n.x, n.z);
        }
        resetPose();
        tracks.reset();
        elPrompt.style.display = "none";
      }

      if (!player.freeCam) {
        const fwdX = Math.sin(player.yaw);
        const fwdZ = Math.cos(player.yaw);
        desiredCamPos.set(
          player.x - fwdX * 10,
          Math.max(player.y + 5.0, getTerrainHeight(player.x - fwdX * 10, player.z - fwdZ * 10) + 2.4),
          player.z - fwdZ * 10
        );
        camera.position.lerp(desiredCamPos, Math.min(1, dt * 5));
        camera.lookAt(player.x, player.y + 0.8, player.z);
      }
      return;
    }

    const isBoard = player.gear === "snowboard";
    player.onGroomed = masks.isGroomed(player.x, player.z);

    if (player.state === "SKIING") {
      elAirTicker.style.display = "none";
      player.grabbing = false;

      const steerResp = rawSteer !== 0 ? 5.8 : 7.5;
      player.steerSmoothed = THREE.MathUtils.lerp(
        player.steerSmoothed,
        rawSteer,
        Math.min(1, dt * steerResp)
      );

      const curSpeed = Math.hypot(player.vx, player.vz);
      const baseRate = player.gear === "patrol" ? 1.24 : player.gear === "medic" ? 1.45 : isBoard ? 1.42 : 1.62;
      const highSpeedDamp = 1 / (1 + Math.max(0, curSpeed - 12) * 0.032);
      const turnRate = baseRate * highSpeedDamp;
      player.yaw += player.steerSmoothed * turnRate * dt;

      const targetBodyOffset = player.isSwitch ? Math.PI : 0;
      player.bodyYawOffset = lerpAngle(player.bodyYawOffset, targetBodyOffset, Math.min(1, dt * 11));
      player.airSpin = THREE.MathUtils.lerp(player.airSpin, 0, Math.min(1, dt * 14));
      player.airPitch = THREE.MathUtils.lerp(player.airPitch, 0, Math.min(1, dt * 14));

      getTerrainNormal(player.x, player.z, normalVec);

      const gDotN = -GRAVITY * normalVec.y;
      player.vx += -normalVec.x * gDotN * dt;
      player.vz += -normalVec.z * gDotN * dt;

      const fwdX = Math.sin(player.yaw);
      const fwdZ = Math.cos(player.yaw);
      const leftX = Math.cos(player.yaw);
      const leftZ = -Math.sin(player.yaw);

      let vFwd = player.vx * fwdX + player.vz * fwdZ;
      let vLat = player.vx * leftX + player.vz * leftZ;

      if (player.gear === "patrol") {
        // Motorized Ski Patrol snowmobile throttle (drives smoothly uphill & across flats)
        const engineCap = player.fireLevel >= 3 ? 27 : player.fireLevel >= 1 ? 24.5 : 22;
        if (tuckPressed && vFwd < engineCap) {
          vFwd += 17.5 * dt;
        }
      } else {
        const skateCap = player.fireLevel >= 2 ? 7.2 : player.fireLevel === 1 ? 6.5 : 5.8;
        if (tuckPressed && vFwd < skateCap) {
          vFwd += (player.fireLevel >= 2 ? 6.8 : 5.6) * dt;
        }
      }

      const surfaceGrip = (player.onGroomed ? 1.0 : 0.78) * (player.isSwitch ? 0.92 : 1.0);
      const baseGrip = (isBoard ? 6.4 : 8.8) * surfaceGrip;
      const effectiveGrip = brakePressed ? baseGrip * 1.9 : baseGrip;
      const newVLat = vLat * Math.exp(-effectiveGrip * dt);
      const shedLat = Math.abs(vLat - newVLat);
      player.lateralSlip = Math.abs(vLat);

      if (!brakePressed && vFwd > 2.5) {
        vFwd += shedLat * (isBoard ? 0.14 : 0.21);
      }
      vLat = newVLat;

      const muSnow = player.onGroomed ? 0.028 : 0.058;
      const snowFrictionDecel = muSnow * GRAVITY * normalVec.y;
      const fireAero = player.fireLevel >= 2 ? 0.85 : player.fireLevel === 1 ? 0.92 : 1.0;
      const aeroC = (tuckPressed ? 0.0021 : 0.0049) * fireAero;
      const aeroDecel = aeroC * vFwd * Math.abs(vFwd);

      let totalDecel = aeroDecel + Math.sign(vFwd) * snowFrictionDecel;
      if (brakePressed) {
        totalDecel += Math.sign(vFwd) * (8.5 + Math.abs(vFwd) * 0.65);
      }

      const prevSign = Math.sign(vFwd);
      vFwd -= totalDecel * dt;
      if (prevSign !== 0 && Math.sign(vFwd) !== prevSign && Math.abs(vFwd) < 1.5) {
        vFwd = 0;
      }

      const fireSpeedMult = player.fireLevel >= 2 ? 1.12 : player.fireLevel === 1 ? 1.06 : 1.0;
      const maxSpeed = (tuckPressed ? 29 : 23) * fireSpeedMult;
      vFwd = THREE.MathUtils.clamp(vFwd, -4, maxSpeed);

      player.vx = fwdX * vFwd + leftX * vLat;
      player.vz = fwdZ * vFwd + leftZ * vLat;

      const prevY = player.y;
      const slopeVy = -(normalVec.x * player.vx + normalVec.z * player.vz) / Math.max(0.35, normalVec.y);

      player.x = THREE.MathUtils.clamp(player.x + player.vx * dt, -meta.sizeX * 0.48, meta.sizeX * 0.48);
      player.z = THREE.MathUtils.clamp(player.z + player.vz * dt, -meta.sizeZ * 0.48, meta.sizeZ * 0.48);

      forest.resolveCollision(player, (hitSpeed) => {
        if (hitSpeed > 13.5) {
          triggerWipeout("Wipeout — clipped a pine tree", -0.45, (Math.random() > 0.5 ? 1 : -1) * 1.35);
          return;
        }
        spray.emit(player.x, player.y + 0.5, player.z, 0, 1.8, 0, 10);
        audio.playImpact(Math.min(0.8, hitSpeed / 15));
      });
      if (player.state === "WIPED_OUT") return;

      const groundY = getTerrainHeight(player.x, player.z);
      const speed = Math.hypot(player.vx, player.vz);
      const kicker = terrainPark.sampleKicker(player);
      const boxCatch = !kicker.onRamp ? terrainPark.tryAttachRail(player) : null;

      if (boxCatch) {
        player.state = "GRINDING";
        player.grindRail = boxCatch.rail;
        player.grindT = boxCatch.t;
        player.grindDir = boxCatch.dir;
        player.grindSpeed = boxCatch.speed;
        player.grindTime = 0;
        player.grindAngle = 0;
        player.grindSlideType = "50-50";
        audio.playImpact(0.42);
        tracks.reset();
        return;
      }

      if (kicker.onRamp) {
        player.onRamp = true;
        player.rampPitch = kicker.rampPitch;
        player.y = groundY + kicker.addY;
        if (kicker.launched) {
          player.lastRampId = kicker.id;
          player.onRamp = false;
          // Launch high off the sculpted kicker lip!
          const boostFwd = Math.max(speed, 13.5);
          player.vx = kicker.dx * boostFwd * 0.45 + player.vx * 0.62;
          player.vz = kicker.dz * boostFwd * 0.45 + player.vz * 0.62;
          enterAirborne(kicker.launchVy * (player.fireLevel >= 2 ? 1.1 : 1.0));
          spray.emit(player.x, player.y, player.z, 0, 1.5, 0, 12);
          showToast(`Launched ${kicker.label}!`, "trick", 1.1);
          return;
        }
      } else {
        player.onRamp = false;
        player.lastRampId = null;
        const predictedY = prevY + slopeVy * dt;
        if (speed > 13.5 && predictedY - groundY > 0.55) {
          player.y = predictedY;
          enterAirborne(Math.max(-1.0, slopeVy + 1.1));
        } else {
          player.y = groundY;
          player.vy = 0;
          if (player.y < player.lastGroundY) {
            player.vertMeters += player.lastGroundY - player.y;
          }
          player.lastGroundY = player.y;
          tracks.update(player, normalVec, player.onGroomed, brakePressed);
        }
      }

      const powderMult = player.onGroomed ? 1 : 2;
      if ((player.lateralSlip > 1.3 || (brakePressed && speed > 2.8) || (!player.onGroomed && speed > 7)) && speed > 2.2) {
        spray.emit(
          player.x - fwdX * 0.5,
          player.y,
          player.z - fwdZ * 0.5,
          -player.vx * 0.22 - leftX * vLat * 0.25,
          0.7 + (player.onGroomed ? 0 : 0.6),
          -player.vz * 0.22 - leftZ * vLat * 0.25,
          (brakePressed ? 3 : 1) * powderMult
        );
      }

      const hAhead = getTerrainHeight(player.x + fwdX * 0.9, player.z + fwdZ * 0.9);
      const hBehind = getTerrainHeight(player.x - fwdX * 0.9, player.z - fwdZ * 0.9);
      const targetSlopePitch = player.onRamp
        ? player.rampPitch
        : THREE.MathUtils.clamp(-Math.atan((hAhead - hBehind) / 1.8), -0.68, 0.68);
      player.slopePitch = THREE.MathUtils.lerp(player.slopePitch, targetSlopePitch, Math.min(1, dt * 11));

      const targetLean = -player.steerSmoothed * Math.min(0.52, 0.1 + speed * 0.018);
      player.lean = THREE.MathUtils.lerp(player.lean, targetLean, Math.min(1, dt * 9));
      player.landCompress = Math.max(0, player.landCompress - dt * 2.8);

      const baseCrouch = tuckPressed ? 0.78 : brakePressed ? 0.48 : Math.abs(player.steerSmoothed) * 0.25;
      const targetCrouch = Math.min(1, baseCrouch + player.landCompress);
      player.crouchAmt = THREE.MathUtils.lerp(player.crouchAmt, targetCrouch, Math.min(1, dt * 10));

      rig.flipPivot.position.y = THREE.MathUtils.lerp(rig.flipPivot.position.y, 0.94, Math.min(1, dt * 12));
      rig.setPose(player.crouchAmt, player.lean, isBoard, false, false, player.isSwitch, false, dt, 0, player.gear);
    } else if (player.state === "AIRBORNE") {
      player.lateralSlip = 0;
      player.airTime += dt;
      player.grabbing = Boolean(grabPressed);
      if (player.grabbing) player.grabTime += dt;

      const fireRotMult = player.fireLevel >= 2 ? 1.15 : player.fireLevel === 1 ? 1.07 : 1.0;
      const targetSpinRate = rawSteer * 5.2 * fireRotMult;
      const targetPitchRate = pitchInput * 6.0 * fireRotMult;
      player.airSpinRate = THREE.MathUtils.lerp(player.airSpinRate, targetSpinRate, Math.min(1, dt * 10.5));
      player.airPitchRate = THREE.MathUtils.lerp(player.airPitchRate, targetPitchRate, Math.min(1, dt * 11.0));

      const dSpin = player.airSpinRate * dt;
      const dPitch = player.airPitchRate * dt;
      player.airSpin += dSpin;
      player.airPitch += dPitch;
      player.totalAirSpin += dSpin;
      player.totalAirPitch += dPitch;

      player.vy -= GRAVITY * dt;
      player.x = THREE.MathUtils.clamp(player.x + player.vx * dt, -meta.sizeX * 0.48, meta.sizeX * 0.48);
      player.z = THREE.MathUtils.clamp(player.z + player.vz * dt, -meta.sizeZ * 0.48, meta.sizeZ * 0.48);
      player.y += player.vy * dt;

      const railCatch = terrainPark.tryAttachRail(player);
      if (railCatch) {
        player.state = "GRINDING";
        player.grindRail = railCatch.rail;
        player.grindT = railCatch.t;
        player.grindDir = railCatch.dir;
        player.grindSpeed = railCatch.speed;
        player.grindTime = 0;
        player.grindAngle = wrapAngle(player.airSpin);
        player.grindSlideType = Math.abs(Math.sin(player.grindAngle)) > 0.55 ? "Boardslide" : "50-50";
        player.airPitch = 0;
        player.airSpin = 0;
        player.airSpinRate = 0;
        player.airPitchRate = 0;
        audio.playImpact(0.48);
        terrainPark.emitSparks(railCatch.pt.x, railCatch.pt.y, railCatch.pt.z, player.vx, player.vz, 12);
        return;
      }

      player.slopePitch = THREE.MathUtils.lerp(player.slopePitch, 0, Math.min(1, dt * 5));
      rig.setPose(0.55, 0, isBoard, true, false, player.isSwitch, player.grabbing, dt, 0, player.gear);

      const liveFlip = Math.floor((Math.abs(player.totalAirPitch) + 0.9) / (Math.PI * 2));
      const liveSpin = Math.floor((Math.abs(player.totalAirSpin) + 0.85) / Math.PI) * 180;
      const liveParts = [];
      if (liveFlip > 0) {
        liveParts.push(
          player.totalAirPitch > 0
            ? `${liveFlip > 1 ? liveFlip + "x " : ""}Frontflip`
            : `${liveFlip > 1 ? liveFlip + "x " : ""}Backflip`
        );
      }
      if (liveSpin >= 180) liveParts.push(`${liveSpin}`);
      if (player.grabbing) {
        liveParts.push(
          player.gear === "patrol"
            ? "Sled Grab"
            : player.gear === "medic"
              ? "Rescue Grab"
              : isBoard ? "Indy Grab" : "Mute Grab"
        );
      }

      if (liveParts.length) {
        elAirTicker.textContent = liveParts.join(" · ");
        elAirTicker.className = player.fireLevel > 0 ? "panel fire-air" : "panel";
        elAirTicker.style.display = "block";
      }

      const groundY = getTerrainHeight(player.x, player.z);
      if (player.y <= groundY) {
        const impactVel = Math.abs(player.vy);
        player.y = groundY;
        player.vy = 0;
        player.lastGroundY = groundY;
        elAirTicker.style.display = "none";

        const normPitch = wrapAngle(player.airPitch);
        const badFlip = Math.abs(normPitch) > 0.72;

        const horizSpeed = Math.hypot(player.vx, player.vz);
        const travelYaw = horizSpeed > 2.8 ? Math.atan2(player.vx, player.vz) : player.yaw;
        const landedWorldYaw = player.yaw + player.bodyYawOffset + player.airSpin;
        const yawErr = wrapAngle(landedWorldYaw - travelYaw);
        const sidewaysFactor = Math.abs(Math.sin(yawErr));
        const badSideways =
          (horizSpeed > 2.2 && sidewaysFactor > 0.7) ||
          (Math.abs(player.totalAirSpin) > 0.5 && sidewaysFactor > 0.7);

        if (badFlip) {
          const upsideDown = Math.abs(normPitch) > 2.05;
          const fallP = normPitch >= 0 ? Math.PI * 0.52 : -Math.PI * 0.52;
          triggerWipeout(
            upsideDown ? "Wipeout — landed upside down" : "Wipeout — botched flip landing",
            fallP,
            (Math.random() - 0.5) * 0.55
          );
          return;
        }

        if (badSideways) {
          const rollSign = Math.sin(yawErr) >= 0 ? 1 : -1;
          triggerWipeout("Wipeout — landed sideways", 0.25, rollSign * Math.PI * 0.48);
          return;
        }

        const landedSwitch = player.gear === "patrol" ? false : Math.cos(yawErr) < 0;
        player.isSwitch = landedSwitch;
        if (horizSpeed > 3.0) {
          player.yaw = travelYaw;
        }
        player.bodyYawOffset = wrapAngle(landedWorldYaw - player.yaw);
        syncStanceBadge();

        const trick = evaluateTrick(player, landedSwitch);
        if (trick) {
          const prevFire = player.fireLevel;
          player.score += trick.points;
          if (player.score > player.bestScore) player.bestScore = player.score;

          const newFire =
            player.score >= CONFETTI_PTS
              ? 3
              : player.score >= RAINBOW_PTS
                ? 2
                : player.score >= FIRE_PTS
                  ? 1
                  : 0;
          player.fireLevel = newFire;

          if (newFire > prevFire) {
            fireFX.burst(player.x, player.y, player.z, newFire);
            audio.playFireIgnite(newFire >= 2);
            const banner =
              newFire >= 3
                ? "1M GOLD CONFETTI!"
                : newFire === 2
                  ? "500K RAINBOW MODE!"
                  : "200K ON FIRE!";
            const kind = newFire >= 3 ? "gold" : newFire === 2 ? "rainbow" : "fire";
            showToast(
              `${banner} ${trick.name} (${trick.mult}x) +${trick.points.toLocaleString()} pts`,
              kind,
              3.2
            );
          } else {
            audio.playStomp(trick.mult);
            const multTag = trick.mult > 1 ? ` · ${trick.mult}x` : "";
            const kind =
              player.fireLevel >= 3
                ? "gold"
                : player.fireLevel === 2
                  ? "rainbow"
                  : player.fireLevel === 1
                    ? "fire"
                    : "trick";
            showToast(
              `${trick.name}${multTag} · +${trick.points.toLocaleString()} pts`,
              kind,
              2.3
            );
          }
          syncScoreHUD();
        }

        player.state = "SKIING";
        player.landCompress = Math.min(0.75, impactVel * 0.085);
        player.airSpin = 0;
        player.airPitch = 0;
        player.airSpinRate = 0;
        player.airPitchRate = 0;
        player.totalAirSpin = 0;
        player.totalAirPitch = 0;
        player.airTime = 0;
        player.grabTime = 0;
        player.grabbing = false;
        player.railComboPts = 0;
        player.railComboName = "";
        tracks.reset();
        spray.emit(player.x, player.y, player.z, 0, 1.7, 0, player.onGroomed ? 9 : 16);
        audio.playImpact(Math.min(0.95, impactVel / 13));
      }
    }

    const speed = Math.hypot(player.vx, player.vz);
    audio.update(
      speed,
      player.lateralSlip,
      brakePressed,
      player.state,
      player.y / Math.max(1, meta.verticalM),
      player.onGroomed,
      player.fireLevel,
      player.gear
    );

    rig.root.position.set(player.x, player.y, player.z);
    rig.root.rotation.set(0, player.yaw, 0);
    rig.slopeGroup.rotation.x = player.slopePitch;
    rig.leanGroup.rotation.z = player.state === "AIRBORNE" ? 0 : player.lean;
    rig.flipPivot.rotation.set(player.airPitch, 0, 0);
    rig.spinGroup.rotation.y = player.bodyYawOffset + player.airSpin;

    player.nearbyLift = null;
    let bestDistSq = 20 * 20;
    for (const lift of activeLifts) {
      const dx = lift.bottomPos.x - player.x;
      const dz = lift.bottomPos.z - player.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        player.nearbyLift = lift;
      }
    }

    if (player.nearbyLift && player.state === "SKIING") {
      elPrompt.style.display = "block";
      elPrompt.textContent = `Press E to board ${player.nearbyLift.name} (6x Speed)`;
    } else {
      elPrompt.style.display = "none";
    }

    if (!player.freeCam) {
      const fwdX = Math.sin(player.yaw);
      const fwdZ = Math.cos(player.yaw);
      const dist = 8.8 + Math.min(4.8, speed * 0.16);
      const height = 4.4 + Math.min(1.8, speed * 0.05);

      desiredCamPos.set(
        player.x - fwdX * dist,
        Math.max(player.y + height, getTerrainHeight(player.x - fwdX * dist, player.z - fwdZ * dist) + 2.2),
        player.z - fwdZ * dist
      );
      camera.position.lerp(desiredCamPos, Math.min(1, dt * 6.8));
      lookTarget.set(player.x + fwdX * 7.5, player.y + 1.55, player.z + fwdZ * 7.5);
      camera.lookAt(lookTarget);
    }
  }

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min((now - lastTime) / 1000, 0.05);
    lastTime = now;

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) elToast.style.display = "none";
    }

    updateLifts(dt);
    updatePlayer(dt);
    snowballs.update(dt, () => {
      showToast("Direct hit on a pine tree!", "trick", 1.1);
    });
    if (lakeWater) lakeWater.update(dt);
    spray.update(dt);
    fireFX.update(dt, player);
    extras.update(dt, player, getTerrainHeight, getTerrainNormal);
    terrainPark.update(dt);
    flurries.update(dt, camera.position);

    sun.target.position.set(player.x, player.y, player.z);
    sun.position.copy(sun.target.position).add(sunOffset);
    sun.target.updateMatrixWorld();

    if (controls.enabled) controls.update();
    mp.update(dt, player, player.currentRunName || "Off-Piste");
    minimap.update(player, mp.getRemotePlayers(), mp.getLocalProfile());

    hudTimer += dt;
    if (hudTimer >= 0.15) {
      hudTimer = 0;
      const speedMph = Math.hypot(player.vx, player.vz) * 2.23694;
      const elevFt = (meta.minElev + player.y) * 3.28084;
      const vertFt = player.vertMeters * 3.28084;

      elSpeed.textContent = Math.round(speedMph);
      elElev.textContent = Math.round(elevFt).toLocaleString();
      elVert.textContent = Math.round(vertFt).toLocaleString();
      player.currentRunName = player.state === "ON_LIFT"
        ? `On ${player.lift.name}`
        : findNearestRunName(player.x, player.z);
      elRun.textContent = player.currentRunName;
      elSurface.textContent = player.state === "ON_LIFT"
        ? "Chairlift (6x)"
        : player.state === "GRINDING"
          ? "Terrain Park Rail"
          : player.onRamp
            ? "Park Kicker"
            : player.onGroomed
              ? "Groomed Corduroy"
              : "Off-Piste Powder";
    }

    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

init().catch((err) => {
  document.getElementById("stats").textContent = `Error: ${err.message}`;
  console.error(err);
});
