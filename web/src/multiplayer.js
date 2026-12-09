import * as THREE from "three";

const LOCAL_PALETTE = [
  { jacket: "#ff4d6d", pants: "#1e293b", helmet: "#fff1f2", accent: "#fda4af" },
  { jacket: "#06b6d4", pants: "#0f172a", helmet: "#ecfeff", accent: "#67e8f9" },
  { jacket: "#84cc16", pants: "#1e293b", helmet: "#f7fee7", accent: "#bef264" },
  { jacket: "#a855f7", pants: "#1e1b4b", helmet: "#faf5ff", accent: "#d8b4fe" },
  { jacket: "#f59e0b", pants: "#1c1917", helmet: "#fffbeb", accent: "#fcd34d" },
  { jacket: "#ec4899", pants: "#1f2937", helmet: "#fdf2f8", accent: "#f9a8d4" },
  { jacket: "#10b981", pants: "#0f172a", helmet: "#ecfdf5", accent: "#6ee7b7" },
  { jacket: "#3b82f6", pants: "#172554", helmet: "#eff6ff", accent: "#93c5fd" },
];

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

function makeNameSprite(name, colorHex) {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext("2d");

  ctx.beginPath();
  ctx.roundRect(12, 10, 232, 44, 22);
  ctx.fillStyle = "rgba(15, 23, 42, 0.86)";
  ctx.fill();
  ctx.strokeStyle = colorHex || "#38bdf8";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = colorHex || "#38bdf8";
  ctx.beginPath();
  ctx.arc(34, 32, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#f8fafc";
  ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "Inter", sans-serif';
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const label = name.length > 12 ? `${name.slice(0, 11)}…` : name;
  ctx.fillText(label, 52, 33);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.4, 0.85, 1);
  sprite.position.set(0, 2.75, 0);
  return sprite;
}

// Lightweight 3D avatar for each remote player with their random outfit + Patrol/Medic visuals
function createRemoteAvatar(name, colors) {
  const root = new THREE.Group();
  const bodyRoot = new THREE.Group();
  root.add(bodyRoot);

  const jacketMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.jacket),
    roughness: 0.55,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.pants),
    roughness: 0.72,
  });
  const helmetMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.helmet),
    roughness: 0.35,
  });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.45 });
  const accentMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colors.accent || colors.jacket),
    roughness: 0.35,
  });

  const legs = new THREE.Group();
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.52, 5, 8), pantsMat);
  legL.position.set(0.16, 0.44, 0);
  legL.castShadow = true;
  const legR = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.52, 5, 8), pantsMat);
  legR.position.set(-0.16, 0.44, 0);
  legR.castShadow = true;
  legs.add(legL, legR);
  bodyRoot.add(legs);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.38, 6, 10), jacketMat);
  torso.scale.set(1.1, 1.0, 0.78);
  torso.position.set(0, 1.18, 0);
  torso.castShadow = true;
  bodyRoot.add(torso);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), helmetMat);
  head.position.set(0, 1.72, 0);
  head.castShadow = true;
  const goggles = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.1, 0.1), darkMat);
  goggles.position.set(0, 1.72, 0.16);
  bodyRoot.add(head, goggles);

  // Skis
  const skiGear = new THREE.Group();
  const skiGeo = new THREE.BoxGeometry(0.14, 0.04, 1.82);
  const skiL = new THREE.Mesh(skiGeo, accentMat);
  skiL.position.set(0.17, 0.03, 0);
  const skiR = new THREE.Mesh(skiGeo, accentMat);
  skiR.position.set(-0.17, 0.03, 0);
  skiGear.add(skiL, skiR);
  bodyRoot.add(skiGear);

  // Snowboard
  const boardGear = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.05, 1.66), accentMat);
  boardGear.position.set(0, 0.03, 0);
  boardGear.visible = false;
  bodyRoot.add(boardGear);

  // Compact Ski Patrol Snowmobile
  const patrolSled = new THREE.Group();
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.38, 1.8), redMat);
  chassis.position.set(0, 0.38, 0.05);
  chassis.castShadow = true;
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.36, 0.8), redMat);
  hood.position.set(0, 0.56, 0.75);
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.25, 1.4), darkMat);
  track.position.set(0, 0.14, -0.45);
  patrolSled.add(chassis, hood, track);
  patrolSled.visible = false;
  bodyRoot.add(patrolSled);

  // Compact Medic Rescue Sled trailing behind
  const medicSled = new THREE.Group();
  const tub = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.24, 1.9), redMat);
  tub.position.set(0, 0.16, -2.5);
  tub.castShadow = true;
  const patient = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.22, 0.85, 5, 8),
    new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.7 })
  );
  patient.rotation.x = Math.PI / 2;
  patient.position.set(0, 0.34, -2.55);
  medicSled.add(tub, patient);
  medicSled.visible = false;
  bodyRoot.add(medicSled);

  // Tier glow ring around feet when friend hits 200k / 500k / 1M
  const auraMat = new THREE.MeshBasicMaterial({
    color: 0xf97316,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.7,
  });
  const aura = new THREE.Mesh(new THREE.RingGeometry(0.65, 1.05, 24), auraMat);
  aura.rotation.x = -Math.PI / 2;
  aura.position.y = 0.12;
  aura.visible = false;
  root.add(aura);

  const label = makeNameSprite(name, colors.jacket);
  root.add(label);

  return {
    root,
    bodyRoot,
    jacketMat,
    baseJacketHex: colors.jacket,
    skiGear,
    boardGear,
    patrolSled,
    medicSled,
    aura,
    auraMat,
  };
}

export function initMultiplayer({
  scene,
  rig,
  extras,
  player,
  snowballs,
  audio,
  showToast,
  applyGearVisuals,
  onJoinComplete,
}) {
  const overlay = document.getElementById("join-overlay");
  const nameForm = document.getElementById("join-form");
  const nameInput = document.getElementById("player-name-input");
  const lbList = document.getElementById("leaderboard-list");
  const lbCount = document.getElementById("online-count");

  const savedName = localStorage.getItem("palisades_rider_name") || "";
  if (savedName && nameInput) nameInput.value = savedName;
  if (nameInput) setTimeout(() => nameInput.focus(), 60);

  let joined = false;
  let ws = null;
  let sendAcc = 0;
  let lbAcc = 0;
  let localId = "local";
  let localName = savedName || "You";
  let localColors = LOCAL_PALETTE[Math.floor(Math.random() * LOCAL_PALETTE.length)];

  const remotes = new Map(); // id -> { id, name, colors, avatar, target, x, y, z, yaw, ... }

  function applyLocalColors(colors) {
    localColors = colors;
    const jacketHex = new THREE.Color(colors.jacket).getHex();
    rig.baseJacketHex = jacketHex;
    if (player.gear !== "patrol" && player.gear !== "medic") {
      rig.jacketMat.color.setHex(jacketHex);
    }
    if (rig.pantsMat) rig.pantsMat.color.set(colors.pants);
    if (rig.helmetMat) rig.helmetMat.color.set(colors.helmet);
    if (rig.skiStripeMat) rig.skiStripeMat.color.set(colors.accent || colors.jacket);
    applyGearVisuals();
  }

  function upsertRemote(data) {
    let entry = remotes.get(data.id);
    if (!entry) {
      const avatar = createRemoteAvatar(data.name, data.colors);
      avatar.root.position.set(data.x, data.y, data.z);
      scene.add(avatar.root);
      entry = {
        id: data.id,
        name: data.name,
        colors: data.colors,
        avatar,
        x: data.x,
        y: data.y,
        z: data.z,
        yaw: data.yaw,
        slopePitch: 0,
        lean: 0,
        bodyYaw: 0,
        airPitch: 0,
        airSpin: 0,
        state: data.state || "SKIING",
        gear: data.gear || "skis",
        score: data.score || 0,
        fireLevel: data.fireLevel || 0,
        isSwitch: Boolean(data.isSwitch),
        run: data.run || "",
        target: { ...data },
      };
      remotes.set(data.id, entry);
    } else {
      entry.name = data.name;
      entry.colors = data.colors;
      entry.state = data.state || "SKIING";
      entry.gear = data.gear || "skis";
      entry.score = data.score || 0;
      entry.fireLevel = data.fireLevel || 0;
      entry.isSwitch = Boolean(data.isSwitch);
      entry.run = data.run || "";
      entry.target = { ...data };
    }
  }

  function removeRemote(id) {
    const entry = remotes.get(id);
    if (!entry) return;
    scene.remove(entry.avatar.root);
    remotes.delete(id);
  }

  function connectSocket() {
    const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
    const url = `${proto}//${window.location.host}/ws`;
    try {
      ws = new WebSocket(url);
    } catch {
      return;
    }

    ws.addEventListener("open", () => {
      ws.send(
        JSON.stringify({
          type: "join",
          name: localName,
          x: player.x,
          y: player.y,
          z: player.z,
          yaw: player.yaw,
        })
      );
    });

    ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(event.data);
      } catch {
        return;
      }

      if (msg.type === "welcome") {
        localId = msg.id;
        localName = msg.name;
        applyLocalColors(msg.colors);
        for (const p of msg.players || []) {
          if (p.id !== localId) upsertRemote(p);
        }
        renderLeaderboard();
        showToast(`Dropped in as ${localName}!`, "trick", 2.0);
      } else if (msg.type === "snapshot") {
        const seen = new Set();
        for (const p of msg.players || []) {
          if (p.id === localId) continue;
          seen.add(p.id);
          upsertRemote(p);
        }
        for (const id of listKeys(remotes)) {
          if (!seen.has(id)) removeRemote(id);
        }
      } else if (msg.type === "join_notice") {
        if (msg.id !== localId) {
          showToast(`${msg.name} dropped onto the mountain`, "trick", 1.8);
        }
      } else if (msg.type === "leave_notice") {
        removeRemote(msg.id);
      } else if (msg.type === "snowball" && snowballs) {
        snowballs.throwBall(
          new THREE.Vector3(msg.ox, msg.oy, msg.oz),
          new THREE.Vector3(msg.dx, msg.dy, msg.dz),
          new THREE.Vector3(msg.vx, msg.vy, msg.vz)
        );
      }
    });

    ws.addEventListener("close", () => {
      if (joined) {
        setTimeout(() => {
          if (joined && (!ws || ws.readyState === WebSocket.CLOSED)) {
            connectSocket();
          }
        }, 3000);
      }
    });
  }

  function listKeys(map) {
    return Array.from(map.keys());
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function renderLeaderboard() {
    if (!lbList) return;
    const rows = [
      {
        id: localId,
        name: localName,
        color:
          player.gear === "patrol" || player.gear === "medic"
            ? "#dc2626"
            : localColors.jacket,
        score: player.score,
        fireLevel: player.fireLevel,
        gear: player.gear,
        isLocal: true,
      },
    ];

    remotes.forEach((rp) => {
      rows.push({
        id: rp.id,
        name: rp.name,
        color:
          rp.gear === "patrol" || rp.gear === "medic"
            ? "#dc2626"
            : rp.colors?.jacket || "#38bdf8",
        score: rp.score || 0,
        fireLevel: rp.fireLevel || 0,
        gear: rp.gear || "skis",
        isLocal: false,
      });
    });

    rows.sort((a, b) => b.score - a.score);
    if (lbCount) lbCount.textContent = `${rows.length} online`;

    lbList.innerHTML = rows
      .slice(0, 10)
      .map((r, i) => {
        const tierBadge =
          r.fireLevel >= 3
            ? '<span class="lb-tier gold">1M</span>'
            : r.fireLevel === 2
              ? '<span class="lb-tier rainbow">500k</span>'
              : r.fireLevel === 1
                ? '<span class="lb-tier fire">200k</span>'
                : "";
        return `
          <div class="lb-row ${r.isLocal ? "me" : ""}">
            <span class="lb-rank">${i + 1}</span>
            <span class="lb-dot" style="background:${r.color}"></span>
            <span class="lb-name">${escapeHtml(r.name)}${r.isLocal ? " (You)" : ""}</span>
            ${tierBadge}
            <span class="lb-pts">${r.score.toLocaleString()}</span>
          </div>
        `;
      })
      .join("");
  }

  if (nameForm) {
    nameForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (joined) return;
      const entered = (nameInput?.value || "").trim().slice(0, 18);
      localName = entered || `Rider ${Math.floor(100 + Math.random() * 900)}`;
      localStorage.setItem("palisades_rider_name", localName);

      joined = true;
      nameInput?.blur();
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      if (overlay) overlay.classList.add("hidden");
      audio.unlock();
      applyLocalColors(localColors);
      connectSocket();
      renderLeaderboard();
      if (onJoinComplete) onJoinComplete();
    });
  }

  return {
    isJoined() {
      return joined;
    },
    getLocalProfile() {
      return { id: localId, name: localName, colors: localColors };
    },
    getRemotePlayers() {
      return Array.from(remotes.values());
    },
    sendSnowball(origin, dir, baseVel) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      ws.send(
        JSON.stringify({
          type: "snowball",
          ox: origin.x,
          oy: origin.y,
          oz: origin.z,
          dx: dir.x,
          dy: dir.y,
          dz: dir.z,
          vx: baseVel.x,
          vy: baseVel.y,
          vz: baseVel.z,
        })
      );
    },
    update(dt, p, runName) {
      // Smoothly interpolate all remote 3D avatars
      const alpha = Math.min(1, dt * 11);
      remotes.forEach((rp) => {
        const t = rp.target;
        const jumpDist = Math.hypot(t.x - rp.x, t.z - rp.z);
        if (jumpDist > 45) {
          rp.x = t.x;
          rp.y = t.y;
          rp.z = t.z;
        } else {
          rp.x = THREE.MathUtils.lerp(rp.x, t.x, alpha);
          rp.y = THREE.MathUtils.lerp(rp.y, t.y, alpha);
          rp.z = THREE.MathUtils.lerp(rp.z, t.z, alpha);
        }
        rp.yaw = lerpAngle(rp.yaw, t.yaw || 0, alpha);
        rp.slopePitch = THREE.MathUtils.lerp(rp.slopePitch, t.slopePitch || 0, alpha);
        rp.lean = THREE.MathUtils.lerp(rp.lean, t.lean || 0, alpha);
        rp.bodyYaw = lerpAngle(rp.bodyYaw, t.bodyYaw || 0, alpha);
        rp.airPitch = THREE.MathUtils.lerp(rp.airPitch, t.airPitch || 0, alpha);
        rp.airSpin = lerpAngle(rp.airSpin, t.airSpin || 0, alpha);

        const av = rp.avatar;
        av.root.position.set(rp.x, rp.y, rp.z);
        av.root.rotation.set(0, rp.yaw, 0);

        const isWiped = rp.state === "WIPED_OUT";
        av.bodyRoot.rotation.set(
          isWiped ? 1.35 : (rp.state === "AIRBORNE" ? rp.airPitch : rp.slopePitch),
          rp.bodyYaw + rp.airSpin,
          isWiped ? 0.6 : rp.lean,
          "YXZ"
        );

        const isPatrol = rp.gear === "patrol";
        const isMedic = rp.gear === "medic";
        const isBoard = rp.gear === "snowboard";
        const onLift = rp.state === "ON_LIFT";

        av.jacketMat.color.set(isPatrol || isMedic ? "#dc2626" : av.baseJacketHex);
        av.skiGear.visible = (rp.gear === "skis" || isMedic) && !onLift;
        av.boardGear.visible = isBoard && !onLift;
        av.patrolSled.visible = isPatrol && !onLift;
        av.medicSled.visible = isMedic && !onLift;

        if (rp.fireLevel > 0 && !isWiped) {
          av.aura.visible = true;
          av.auraMat.color.setHex(
            rp.fireLevel >= 3 ? 0xfacc15 : rp.fireLevel === 2 ? 0xc084fc : 0xf97316
          );
        } else {
          av.aura.visible = false;
        }
      });

      // Stream local player state at ~15 Hz
      if (joined && ws && ws.readyState === WebSocket.OPEN) {
        sendAcc += dt;
        if (sendAcc >= 0.066) {
          sendAcc = 0;
          ws.send(
            JSON.stringify({
              type: "state",
              x: p.x,
              y: p.y,
              z: p.z,
              yaw: p.yaw,
              slopePitch: p.slopePitch,
              lean: p.lean,
              bodyYaw: p.bodyYawOffset,
              airPitch: p.airPitch,
              airSpin: p.airSpin,
              state: p.state,
              gear: p.gear,
              score: p.score,
              fireLevel: p.fireLevel,
              isSwitch: p.isSwitch,
              run: runName,
            })
          );
        }
      }

      lbAcc += dt;
      if (lbAcc >= 0.35) {
        lbAcc = 0;
        renderLeaderboard();
      }
    },
  };
}
