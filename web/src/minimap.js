import * as THREE from "three";

export function buildPlayfulMinimap({
  meta,
  world,
  lifts,
  masks,
  forest,
  getTerrainHeight,
  getTerrainNormal,
  onDropIn,
}) {
  const panel = document.getElementById("minimap-panel");
  const canvas = document.getElementById("minimap-canvas");
  const toggleBtn = document.getElementById("minimap-btn");
  const hintEl = document.getElementById("minimap-hint");

  const W = 640;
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

  // 1. Bright, playful storybook ski-poster shaded snow background
  const relImg = bCtx.createImageData(W, H);
  const nVec = new THREE.Vector3();
  const contourStepM = 36.5;

  for (let py = 0; py < H; py++) {
    const wz = (py / (H - 1) - 0.5) * meta.sizeZ;
    for (let px = 0; px < W; px++) {
      const wx = (px / (W - 1) - 0.5) * meta.sizeX;
      const h = getTerrainHeight(wx, wz);
      const elevFrac = h / Math.max(1, meta.verticalM);
      getTerrainNormal(wx, wz, nVec);

      // Sunlit warm cream-white snow vs cheerful periwinkle-sky shade
      const light = THREE.MathUtils.clamp(
        0.52 + 0.48 * (-nVec.x * 0.68 + nVec.y * 0.58 - nVec.z * 0.44),
        0,
        1
      );
      let r = 196 + light * 59 + elevFrac * 6;
      let g = 224 + light * 30 + elevFrac * 4;
      let b = 250 + light * 5;

      // Playful slate-lavender cliff accents on steep chutes
      if (nVec.y < 0.78) {
        const rockT = THREE.MathUtils.clamp((0.78 - nVec.y) / 0.22, 0, 0.58);
        r = r + (146 - r) * rockT;
        g = g + (158 - g) * rockT;
        b = b + (186 - b) * rockT;
      }

      // Soft pastel topographic rings
      const cMod = ((h % contourStepM) + contourStepM) % contourStepM;
      if (cMod < 1.3 && nVec.y < 0.985) {
        r *= 0.94;
        g *= 0.96;
        b *= 0.99;
      }

      const idx = (py * W + px) * 4;
      relImg.data[idx] = Math.min(255, Math.max(0, r));
      relImg.data[idx + 1] = Math.min(255, Math.max(0, g));
      relImg.data[idx + 2] = Math.min(255, Math.max(0, b));
      relImg.data[idx + 3] = 255;
    }
  }
  bCtx.putImageData(relImg, 0, 0);

  // 2. Cute puffy illustrated pine tree clusters (pastel shadow + mint-teal treetops)
  for (let i = 0; i < forest.placements.length; i += 4) {
    const t = forest.placements[i];
    const tx = toMX(t.x);
    const tz = toMZ(t.z);
    const rad = 2.5 + (i % 3) * 0.7;

    bCtx.fillStyle = "rgba(110, 155, 195, 0.28)";
    bCtx.beginPath();
    bCtx.arc(tx + 1.5, tz + 1.8, rad, 0, Math.PI * 2);
    bCtx.fill();

    bCtx.fillStyle = i % 8 === 0 ? "#4ade80" : "#34a875";
    bCtx.beginPath();
    bCtx.arc(tx, tz, rad, 0, Math.PI * 2);
    bCtx.fill();

    bCtx.fillStyle = "rgba(240, 253, 250, 0.55)";
    bCtx.beginPath();
    bCtx.arc(tx - rad * 0.25, tz - rad * 0.25, rad * 0.42, 0, Math.PI * 2);
    bCtx.fill();
  }

  // 3. Cozy storybook Village chalets (warm terracotta roofs + crisp outlines)
  bCtx.fillStyle = "#f97316";
  bCtx.strokeStyle = "#ffffff";
  bCtx.lineWidth = 1.6;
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

  // 4. Bold, juicy difficulty-colored ski runs with sticker-white outlines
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

    bCtx.strokeStyle = "rgba(255, 255, 255, 0.92)";
    bCtx.lineWidth = isDoubleBlack ? 6.8 : isGreen ? 5.8 : 5.2;
    traceRun(run.points);

    if (isDoubleBlack) {
      bCtx.strokeStyle = "#111827";
      bCtx.lineWidth = 4.6;
      traceRun(run.points);
      bCtx.setLineDash([4, 4]);
      bCtx.strokeStyle = "#facc15";
      bCtx.lineWidth = 1.4;
      traceRun(run.points);
      bCtx.setLineDash([]);
    } else {
      bCtx.strokeStyle = isGreen ? "#22c55e" : isBlack ? "#1e293b" : "#3b82f6";
      bCtx.lineWidth = isGreen ? 3.5 : 3.0;
      traceRun(run.points);
    }
  }

  // 5. Playful candy-red dashed chairlifts + cute rounded pill labels
  function drawPillLabel(targetCtx, text, x, y, bgCol, textCol, fontSize = 11) {
    targetCtx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Inter", sans-serif`;
    const padX = 6;
    const w = targetCtx.measureText(text).width + padX * 2;
    const h = fontSize + 6;
    const rx = x - w * 0.5;
    const ry = y - h * 0.5;
    targetCtx.beginPath();
    targetCtx.roundRect(rx, ry, w, h, h * 0.5);
    targetCtx.fillStyle = bgCol;
    targetCtx.fill();
    targetCtx.strokeStyle = "rgba(255,255,255,0.9)";
    targetCtx.lineWidth = 1.5;
    targetCtx.stroke();
    targetCtx.fillStyle = textCol;
    targetCtx.textAlign = "center";
    targetCtx.textBaseline = "middle";
    targetCtx.fillText(text, x, y + 0.5);
  }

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
    bCtx.strokeStyle = "rgba(255, 255, 255, 0.94)";
    bCtx.lineWidth = 5.2;
    traceLift();

    bCtx.setLineDash([8, 6]);
    bCtx.strokeStyle = "#ef4444";
    bCtx.lineWidth = 2.8;
    traceLift();
    bCtx.setLineDash([]);

    // Base station circle
    const bx = toMX(lift.bottomPos.x);
    const bz = toMZ(lift.bottomPos.z);
    bCtx.fillStyle = "#ffffff";
    bCtx.strokeStyle = "#ef4444";
    bCtx.lineWidth = 2.6;
    bCtx.beginPath();
    bCtx.arc(bx, bz, 5.2, 0, Math.PI * 2);
    bCtx.fill();
    bCtx.stroke();

    // Top station dot
    const tx = toMX(lift.topPos.x);
    const tz = toMZ(lift.topPos.z);
    bCtx.fillStyle = "#ef4444";
    bCtx.beginPath();
    bCtx.arc(tx, tz, 3.8, 0, Math.PI * 2);
    bCtx.fill();

    if (lift.length > 520 && lift.name && majorLiftPattern.test(lift.name)) {
      const mid = pts[Math.floor(pts.length * 0.52)];
      const shortName = lift.name.replace(/\s+Express$/i, "").replace(/Palisades\s+/i, "");
      drawPillLabel(bCtx, shortName, toMX(mid.x), toMZ(mid.z) - 11, "rgba(255,255,255,0.92)", "#b91c1c", 10);
    }
  }

  // Cheerful Lake Tahoe water badge in bottom-right corner
  drawPillLabel(bCtx, "~ Lake Tahoe ↘", W - 64, H - 18, "#0284c7", "#ffffff", 11);

  // Cute compass sticker top-left
  bCtx.fillStyle = "#0f172a";
  bCtx.strokeStyle = "#ffffff";
  bCtx.lineWidth = 2.5;
  bCtx.beginPath();
  bCtx.arc(24, 24, 14, 0, Math.PI * 2);
  bCtx.fill();
  bCtx.stroke();
  bCtx.fillStyle = "#ffffff";
  bCtx.font = "800 13px -apple-system, BlinkMacSystemFont, sans-serif";
  bCtx.textAlign = "center";
  bCtx.textBaseline = "middle";
  bCtx.fillText("N", 24, 25);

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

  // Draw large, high-visibility playful player pin + directional pointer + name pill
  function drawPlayerPin({ x, z, yaw, color, name, isLocal, fireLevel, wipedOut, pulse }) {
    const px = THREE.MathUtils.clamp(toMX(x), 18, W - 18);
    const pz = THREE.MathUtils.clamp(toMZ(z), 18, H - 24);
    const radius = isLocal ? 17 : 14;
    const fillCol = wipedOut ? "#ef4444" : (color || "#f97316");

    // Outer celebration or local pulsing halo
    if (isLocal || fireLevel > 0) {
      const haloR = radius + 6 + (isLocal ? Math.sin(pulse * 5) * 2.5 : 0);
      ctx.beginPath();
      ctx.arc(px, pz, haloR, 0, Math.PI * 2);
      ctx.fillStyle =
        fireLevel >= 3
          ? "rgba(250, 204, 21, 0.45)"
          : fireLevel === 2
            ? "rgba(168, 85, 247, 0.42)"
            : fireLevel === 1
              ? "rgba(249, 115, 22, 0.42)"
              : "rgba(14, 165, 233, 0.32)";
      ctx.fill();
    }

    // Directional cone sticking out of the circular pin so everyone's heading is obvious
    const heading = Math.atan2(Math.cos(yaw), Math.sin(yaw));
    ctx.save();
    ctx.translate(px, pz);
    ctx.rotate(heading);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    ctx.moveTo(radius + 9, 0);
    ctx.lineTo(radius - 3, -8);
    ctx.lineTo(radius - 3, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = fillCol;
    ctx.beginPath();
    ctx.moveTo(radius + 6, 0);
    ctx.lineTo(radius - 2, -5.5);
    ctx.lineTo(radius - 2, 5.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Soft drop shadow
    ctx.fillStyle = "rgba(15, 23, 42, 0.28)";
    ctx.beginPath();
    ctx.arc(px, pz + 3, radius + 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Big sticker circle
    ctx.fillStyle = fillCol;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = isLocal ? 4 : 3.2;
    ctx.beginPath();
    ctx.arc(px, pz, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Bold initial letter inside the big pin
    const initial = (name || "R").trim().charAt(0).toUpperCase();
    ctx.fillStyle = "#ffffff";
    ctx.font = `800 ${isLocal ? 15 : 13}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(initial, px, pz + 0.5);

    // Rounded name sticker right underneath the pin
    const tag = isLocal ? `${name || "You"}` : (name || "Rider");
    const shortTag = tag.length > 11 ? `${tag.slice(0, 10)}…` : tag;
    drawPillLabel(
      ctx,
      shortTag,
      px,
      pz + radius + 11,
      isLocal ? "#0f172a" : "rgba(15, 23, 42, 0.85)",
      isLocal ? "#38bdf8" : "#f8fafc",
      isLocal ? 11 : 10
    );
  }

  let pulseT = 0;

  return {
    toggleExpand,
    update(player, remotePlayers = [], localProfile = null) {
      pulseT += 0.016;
      ctx.drawImage(bg, 0, 0);

      // Draw all remote friends first with big pins
      for (let i = 0; i < remotePlayers.length; i++) {
        const rp = remotePlayers[i];
        drawPlayerPin({
          x: rp.x,
          z: rp.z,
          yaw: rp.yaw,
          color: rp.gear === "patrol" || rp.gear === "medic" ? "#dc2626" : rp.colors?.jacket,
          name: rp.name,
          isLocal: false,
          fireLevel: rp.fireLevel || 0,
          wipedOut: rp.state === "WIPED_OUT",
          pulse: pulseT,
        });
      }

      // Draw local player on top so you can always spot yourself instantly
      drawPlayerPin({
        x: player.x,
        z: player.z,
        yaw: player.yaw,
        color:
          player.gear === "patrol" || player.gear === "medic"
            ? "#dc2626"
            : localProfile?.colors?.jacket || "#ea580c",
        name: localProfile?.name || "You",
        isLocal: true,
        fireLevel: player.fireLevel || 0,
        wipedOut: player.state === "WIPED_OUT",
        pulse: pulseT,
      });
    },
  };
}
