import * as THREE from "three";

export function attachExtraCharacterRigs(rig, scene) {
  const redMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42, metalness: 0.15 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.55, metalness: 0.25 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.3, metalness: 0.7 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const orangeMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.6 });
  const windshieldMat = new THREE.MeshStandardMaterial({
    color: 0x0ea5e9,
    roughness: 0.12,
    metalness: 0.65,
    transparent: true,
    opacity: 0.68,
  });
  const beaconMat = new THREE.MeshStandardMaterial({
    color: 0xff2222,
    emissive: 0xff1111,
    emissiveIntensity: 1.8,
    roughness: 0.2,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfffbeb,
    emissive: 0xfef3c7,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  // 1. Ski Patrol white cross patches on chest & back of jacket
  const patrolPatches = new THREE.Group();
  function makeCross(zPos) {
    const g = new THREE.Group();
    g.position.set(0, 0.4, zPos);
    const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.055, 0.025), whiteMat);
    const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.18, 0.025), whiteMat);
    g.add(hBar, vBar);
    return g;
  }
  patrolPatches.add(makeCross(0.19), makeCross(-0.305));
  patrolPatches.visible = false;
  rig.upperBody.add(patrolPatches);

  // 2. Ski Patrol Snowmobile attached to rig.visual
  const snowmobile = new THREE.Group();
  snowmobile.visible = false;

  // Rear rubber track tunnel
  const track = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.28, 1.48), darkMat);
  track.position.set(0, 0.16, -0.52);
  track.castShadow = true;
  snowmobile.add(track);

  // Red chassis + seat + rear rack
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.24, 1.72), redMat);
  chassis.position.set(0, 0.42, -0.18);
  chassis.castShadow = true;
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 0.92), darkMat);
  seat.position.set(0, 0.62, -0.34);
  seat.castShadow = true;
  const rearRack = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.06, 0.48), metalMat);
  rearRack.position.set(0, 0.56, -0.96);
  snowmobile.add(chassis, seat, rearRack);

  // Sloped front hood, white cross badge, headlight & tinted windshield
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.44, 0.96), redMat);
  hood.position.set(0, 0.58, 0.72);
  hood.rotation.x = 0.24;
  hood.castShadow = true;
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.92), whiteMat);
  hoodStripe.position.set(0, 0.56, 0.72);
  hoodStripe.rotation.x = 0.24;
  const headlight = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.08), headlightMat);
  headlight.position.set(0, 0.62, 1.18);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.36, 0.06), windshieldMat);
  windshield.position.set(0, 0.94, 0.54);
  windshield.rotation.x = -0.45;
  snowmobile.add(hood, hoodStripe, headlight, windshield);

  // Handlebars + steering column
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.42, 6), metalMat);
  stem.position.set(0, 0.85, 0.36);
  stem.rotation.x = -0.25;
  const bars = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 6), darkMat);
  bars.rotation.z = Math.PI / 2;
  bars.position.set(0, 1.03, 0.3);
  snowmobile.add(stem, bars);

  // Twin front steering skis & suspension struts
  for (const side of [-1, 1]) {
    const ski = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.045, 1.15), darkMat);
    ski.position.set(side * 0.46, 0.03, 0.92);
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.04, 0.26), darkMat);
    tip.position.set(side * 0.46, 0.09, 1.56);
    tip.rotation.x = -0.42;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.55, 6), metalMat);
    strut.position.set(side * 0.42, 0.3, 0.88);
    strut.rotation.z = side * 0.22;
    snowmobile.add(ski, tip, strut);
  }

  // Flashing Ski Patrol rear beacon pole
  const beaconPole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.025, 0.75, 6), metalMat);
  beaconPole.position.set(0, 0.92, -1.06);
  const beaconBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), beaconMat);
  beaconBulb.position.set(0, 1.32, -1.06);
  const beaconLight = new THREE.PointLight(0xff2222, 0, 10, 1.8);
  beaconLight.position.set(0, 1.36, -1.06);
  snowmobile.add(beaconPole, beaconBulb, beaconLight);

  rig.visual.add(snowmobile);

  // 3. Medic Rescue Toboggan Sled with bundled Injured Skier (world-space trailing rig)
  const sledGroup = new THREE.Group();
  sledGroup.visible = false;

  const sledMat = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.42, metalness: 0.1 });
  const blanketMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.72 });
  const patientHelmetMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
  const patientJacketMat = new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.65 });

  // Toboggan tub + curved front prow + side rails
  const tubBase = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.14, 2.05), sledMat);
  tubBase.position.set(0, 0.1, 0);
  tubBase.castShadow = true;
  tubBase.receiveShadow = true;
  const prow = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.12, 0.42), sledMat);
  prow.position.set(0, 0.2, 1.15);
  prow.rotation.x = -0.45;
  const wallL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 2.05), sledMat);
  wallL.position.set(0.36, 0.22, 0);
  const wallR = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.26, 2.05), sledMat);
  wallR.position.set(-0.36, 0.22, 0);
  const backWall = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.26, 0.08), sledMat);
  backWall.position.set(0, 0.22, -1.0);
  const sledCrossH = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.03), whiteMat);
  sledCrossH.position.set(0, 0.24, -1.05);
  const sledCrossV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, 0.03), whiteMat);
  sledCrossV.position.set(0, 0.24, -1.05);
  sledGroup.add(tubBase, prow, wallL, wallR, backWall, sledCrossH, sledCrossV);

  // Bundled-up injured skier resting inside the rescue sled
  const patientBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.23, 0.92, 6, 10), blanketMat);
  patientBody.rotation.x = Math.PI / 2;
  patientBody.scale.set(1.12, 1.0, 0.72);
  patientBody.position.set(0, 0.3, -0.18);
  patientBody.castShadow = true;

  const patientChest = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.34, 6, 10), patientJacketMat);
  patientChest.rotation.x = Math.PI / 2;
  patientChest.scale.set(1.05, 1.0, 0.75);
  patientChest.position.set(0, 0.33, 0.38);

  const patientHead = new THREE.Mesh(new THREE.SphereGeometry(0.185, 12, 10), patientHelmetMat);
  patientHead.position.set(0, 0.42, 0.74);
  patientHead.castShadow = true;

  const patientGoggles = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.1), darkMat);
  patientGoggles.position.set(0, 0.55, 0.78);

  // Rescue safety straps securing patient
  for (const zStrap of [-0.45, 0.05, 0.48]) {
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.04, 0.08), darkMat);
    strap.position.set(0, 0.44, zStrap);
    sledGroup.add(strap);
  }
  sledGroup.add(patientBody, patientChest, patientHead, patientGoggles);
  scene.add(sledGroup);

  // Twin articulated steel tow shafts connecting medic's hips to the rescue sled prow
  const shaftGeo = new THREE.CylinderGeometry(0.022, 0.022, 1, 6);
  shaftGeo.rotateX(Math.PI / 2);
  const towShaftL = new THREE.Mesh(shaftGeo, metalMat);
  const towShaftR = new THREE.Mesh(shaftGeo, metalMat);
  towShaftL.visible = false;
  towShaftR.visible = false;
  scene.add(towShaftL, towShaftR);

  const sledState = {
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    initialized: false,
  };

  let currentGear = "skis";
  let onLiftHidden = false;
  let flashTime = 0;

  const pHipL = new THREE.Vector3();
  const pHipR = new THREE.Vector3();
  const pSledL = new THREE.Vector3();
  const pSledR = new THREE.Vector3();

  function positionShaft(mesh, a, b) {
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.scale.set(1, 1, Math.max(0.1, a.distanceTo(b)));
    mesh.lookAt(b);
  }

  function applyVisibility() {
    const isPatrol = currentGear === "patrol";
    const isMedic = currentGear === "medic";
    const patrolUniform = isPatrol || isMedic;

    rig.jacketMat.color.setHex(patrolUniform ? 0xdc2626 : (rig.baseJacketHex ?? 0xea580c));
    patrolPatches.visible = patrolUniform;
    snowmobile.visible = isPatrol && !onLiftHidden;

    const showSled = isMedic && !onLiftHidden;
    sledGroup.visible = showSled;
    towShaftL.visible = showSled;
    towShaftR.visible = showSled;

    if (!isPatrol || onLiftHidden) {
      beaconLight.intensity = 0;
    }
  }

  return {
    applyGear(gear) {
      currentGear = gear;
      if (gear === "medic") sledState.initialized = false;
      applyVisibility();
    },
    setOnLift(flag) {
      onLiftHidden = flag;
      applyVisibility();
    },
    snapSled(player, getTerrainHeight) {
      const fwdX = Math.sin(player.yaw);
      const fwdZ = Math.cos(player.yaw);
      sledState.x = player.x - fwdX * 2.75;
      sledState.z = player.z - fwdZ * 2.75;
      sledState.y = getTerrainHeight(sledState.x, sledState.z);
      sledState.yaw = player.yaw;
      sledState.initialized = true;
    },
    update(dt, player, getTerrainHeight) {
      flashTime += dt;

      // Strobe patrol beacon when riding snowmobile
      if (currentGear === "patrol" && !onLiftHidden) {
        const pulse = Math.sin(flashTime * 11) > 0 ? 1 : 0.15;
        beaconMat.emissiveIntensity = 0.4 + pulse * 2.2;
        beaconLight.intensity = pulse * 2.4;
      }

      if (currentGear !== "medic" || onLiftHidden) return;

      const fwdX = Math.sin(player.yaw);
      const fwdZ = Math.cos(player.yaw);

      if (!sledState.initialized) {
        sledState.x = player.x - fwdX * 2.75;
        sledState.z = player.z - fwdZ * 2.75;
        sledState.y = getTerrainHeight(sledState.x, sledState.z);
        sledState.yaw = player.yaw;
        sledState.initialized = true;
      }

      // Maintain rigid 2.75m tow distance behind medic so sled whips naturally through turns
      const dx = player.x - sledState.x;
      const dz = player.z - sledState.z;
      const dist = Math.hypot(dx, dz);
      const towLen = 2.75;

      if (dist > 0.001) {
        const ux = dx / dist;
        const uz = dz / dist;
        const targetX = player.x - ux * towLen;
        const targetZ = player.z - uz * towLen;
        const followRate = Math.min(1, dt * 16);
        sledState.x = THREE.MathUtils.lerp(sledState.x, targetX, followRate);
        sledState.z = THREE.MathUtils.lerp(sledState.z, targetZ, followRate);
        const targetYaw = Math.atan2(ux, uz);
        const diff = Math.atan2(Math.sin(targetYaw - sledState.yaw), Math.cos(targetYaw - sledState.yaw));
        sledState.yaw += diff * Math.min(1, dt * 12);
      }

      const sledGroundY = getTerrainHeight(sledState.x, sledState.z);
      const targetY =
        player.state === "AIRBORNE"
          ? Math.max(sledGroundY, player.y - 0.35)
          : sledGroundY;
      sledState.y = THREE.MathUtils.lerp(sledState.y, targetY, Math.min(1, dt * 18));

      const sFwdX = Math.sin(sledState.yaw);
      const sFwdZ = Math.cos(sledState.yaw);
      const hA = getTerrainHeight(sledState.x + sFwdX * 1.0, sledState.z + sFwdZ * 1.0);
      const hB = getTerrainHeight(sledState.x - sFwdX * 1.0, sledState.z - sFwdZ * 1.0);
      const pitch =
        player.state === "AIRBORNE"
          ? 0
          : THREE.MathUtils.clamp(-Math.atan((hA - hB) / 2.0), -0.65, 0.65);

      sledGroup.position.set(sledState.x, sledState.y, sledState.z);
      sledGroup.rotation.set(pitch, sledState.yaw, player.state === "WIPED_OUT" ? 0.45 : 0, "YXZ");

      // Connect tow bars from medic hips to front corners of sled
      const pSideX = Math.cos(player.yaw);
      const pSideZ = -Math.sin(player.yaw);
      const sSideX = Math.cos(sledState.yaw);
      const sSideZ = -Math.sin(sledState.yaw);

      pHipL.set(player.x + pSideX * 0.26 - fwdX * 0.15, player.y + 0.85, player.z + pSideZ * 0.26 - fwdZ * 0.15);
      pHipR.set(player.x - pSideX * 0.26 - fwdX * 0.15, player.y + 0.85, player.z - pSideZ * 0.26 - fwdZ * 0.15);

      pSledL.set(sledState.x + sSideX * 0.32 + sFwdX * 1.15, sledState.y + 0.32, sledState.z + sSideZ * 0.32 + sFwdZ * 1.15);
      pSledR.set(sledState.x - sSideX * 0.32 + sFwdX * 1.15, sledState.y + 0.32, sledState.z - sSideZ * 0.32 + sFwdZ * 1.15);

      positionShaft(towShaftL, pHipL, pSledL);
      positionShaft(towShaftR, pHipR, pSledR);
    },
  };
}

// 3-Tier Celebration FX: 200k Fire | 500k Rainbows | 1M Gold Confetti (never hides character)
export function buildTieredCelebrationFX(scene, puffTex) {
  // Layer 1: Sleek Fire & Embers (200k+)
  const MAX_FIRE = 180;
  const fPos = new Float32Array(MAX_FIRE * 3);
  const fCol = new Float32Array(MAX_FIRE * 3);
  const fVel = Array.from({ length: MAX_FIRE }, () => new THREE.Vector3());
  const fLife = new Float32Array(MAX_FIRE);
  const fMax = new Float32Array(MAX_FIRE);
  for (let i = 0; i < MAX_FIRE; i++) fPos[i * 3 + 1] = -9999;

  const fGeo = new THREE.BufferGeometry();
  fGeo.setAttribute("position", new THREE.BufferAttribute(fPos, 3));
  fGeo.setAttribute("color", new THREE.BufferAttribute(fCol, 3));
  const fPoints = new THREE.Points(
    fGeo,
    new THREE.PointsMaterial({
      map: puffTex,
      size: 0.48,
      vertexColors: true,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    })
  );
  fPoints.frustumCulled = false;
  scene.add(fPoints);

  // Layer 2: 6-Band Prismatic Rainbow Trail (500k+)
  const RAINBOW_HEX = [0xff2e2e, 0xff8c00, 0xffe600, 0x22c55e, 0x2563eb, 0x9333ea];
  const RAINBOW_RGB = RAINBOW_HEX.map((h) => new THREE.Color(h));
  const MAX_RB = 360;
  const rPos = new Float32Array(MAX_RB * 3);
  const rCol = new Float32Array(MAX_RB * 3);
  const rVel = Array.from({ length: MAX_RB }, () => new THREE.Vector3());
  const rLife = new Float32Array(MAX_RB);
  for (let i = 0; i < MAX_RB; i++) rPos[i * 3 + 1] = -9999;

  const rGeo = new THREE.BufferGeometry();
  rGeo.setAttribute("position", new THREE.BufferAttribute(rPos, 3));
  rGeo.setAttribute("color", new THREE.BufferAttribute(rCol, 3));
  const rPoints = new THREE.Points(
    rGeo,
    new THREE.PointsMaterial({
      map: puffTex,
      size: 0.44,
      vertexColors: true,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    })
  );
  rPoints.frustumCulled = false;
  scene.add(rPoints);

  // Layer 3: Tumbling 3D Metallic Gold Confetti Flakes (1M+)
  const MAX_CONF = 240;
  const confGeo = new THREE.PlaneGeometry(0.19, 0.11);
  const confMat = new THREE.MeshStandardMaterial({
    color: 0xffd700,
    emissive: 0x996500,
    emissiveIntensity: 0.45,
    metalness: 0.88,
    roughness: 0.2,
    side: THREE.DoubleSide,
  });
  const confMesh = new THREE.InstancedMesh(confGeo, confMat, MAX_CONF);
  confMesh.frustumCulled = false;
  const hideMat = new THREE.Matrix4().makeTranslation(0, -9999, 0);
  for (let i = 0; i < MAX_CONF; i++) confMesh.setMatrixAt(i, hideMat);
  confMesh.instanceMatrix.needsUpdate = true;
  scene.add(confMesh);

  const confData = Array.from({ length: MAX_CONF }, () => ({
    x: 0,
    y: -9999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    life: 0,
    scale: 1,
  }));

  const glowLight = new THREE.PointLight(0xff7a1a, 0, 18, 1.6);
  scene.add(glowLight);

  const dummy = new THREE.Object3D();
  let fCursor = 0;
  let rCursor = 0;
  let cCursor = 0;
  let fAcc = 0;
  let rAcc = 0;
  let cAcc = 0;
  let tClock = 0;

  function spawnFire(x, y, z, vx, vy, vz, dur) {
    const i = fCursor;
    fCursor = (fCursor + 1) % MAX_FIRE;
    fPos[i * 3] = x;
    fPos[i * 3 + 1] = y;
    fPos[i * 3 + 2] = z;
    fVel[i].set(vx, vy, vz);
    fLife[i] = dur;
    fMax[i] = dur;
    fCol[i * 3] = 1.0;
    fCol[i * 3 + 1] = 0.78;
    fCol[i * 3 + 2] = 0.22;
  }

  function spawnRainbow(x, y, z, vx, vy, vz, bandIdx, dur) {
    const i = rCursor;
    rCursor = (rCursor + 1) % MAX_RB;
    const c = RAINBOW_RGB[bandIdx % 6];
    rPos[i * 3] = x;
    rPos[i * 3 + 1] = y;
    rPos[i * 3 + 2] = z;
    rVel[i].set(vx, vy, vz);
    rLife[i] = dur;
    rCol[i * 3] = c.r;
    rCol[i * 3 + 1] = c.g;
    rCol[i * 3 + 2] = c.b;
  }

  function spawnConfetti(x, y, z, vx, vy, vz, dur) {
    const d = confData[cCursor];
    cCursor = (cCursor + 1) % MAX_CONF;
    d.x = x;
    d.y = y;
    d.z = z;
    d.vx = vx;
    d.vy = vy;
    d.vz = vz;
    d.rx = Math.random() * Math.PI * 2;
    d.ry = Math.random() * Math.PI * 2;
    d.rz = Math.random() * Math.PI * 2;
    d.vrx = (Math.random() - 0.5) * 14;
    d.vry = (Math.random() - 0.5) * 14;
    d.vrz = (Math.random() - 0.5) * 14;
    d.life = dur;
    d.scale = 0.75 + Math.random() * 0.7;
  }

  return {
    burst(x, y, z, tier = 1) {
      if (tier === 1) {
        for (let n = 0; n < 26; n++) {
          const a = (n / 26) * Math.PI * 2;
          const spd = 2.4 + Math.random() * 2.6;
          spawnFire(x + Math.cos(a) * 0.6, y + 0.5, z + Math.sin(a) * 0.6, Math.cos(a) * spd, 2.2 + Math.random() * 2.2, Math.sin(a) * spd, 0.45);
        }
      } else if (tier === 2) {
        for (let n = 0; n < 42; n++) {
          const a = (n / 42) * Math.PI * 2;
          const spd = 2.8 + Math.random() * 3.0;
          spawnRainbow(x + Math.cos(a) * 0.7, y + 0.8 + (n % 6) * 0.14, z + Math.sin(a) * 0.7, Math.cos(a) * spd, 2.0 + Math.random() * 2.4, Math.sin(a) * spd, n % 6, 0.75);
        }
      } else {
        for (let n = 0; n < 64; n++) {
          const a = Math.random() * Math.PI * 2;
          const spd = 2.2 + Math.random() * 4.8;
          spawnConfetti(x + Math.cos(a) * 0.5, y + 1.2 + Math.random() * 0.8, z + Math.sin(a) * 0.5, Math.cos(a) * spd, 3.2 + Math.random() * 4.2, Math.sin(a) * spd, 1.5 + Math.random() * 0.8);
        }
      }
    },
    extinguish() {
      glowLight.intensity = 0;
    },
    update(dt, player) {
      tClock += dt;
      const level = player.fireLevel || 0;

      if (level > 0 && player.state !== "WIPED_OUT") {
        const fwdX = Math.sin(player.yaw);
        const fwdZ = Math.cos(player.yaw);
        const sideX = Math.cos(player.yaw);
        const sideZ = -Math.sin(player.yaw);

        glowLight.position.set(player.x, player.y + 1.25, player.z);
        if (level >= 3) {
          glowLight.color.setHex(0xffd700);
          glowLight.intensity = 2.6 + Math.sin(tClock * 16) * 0.35;
        } else if (level === 2) {
          glowLight.color.setHSL((tClock * 0.35) % 1, 0.9, 0.55);
          glowLight.intensity = 2.2;
        } else {
          glowLight.color.setHex(0xff6b1a);
          glowLight.intensity = 1.65 + Math.sin(tClock * 24) * 0.3;
        }

        // Tier 1+ (200k): Clean Fire trailing behind boots / track
        fAcc += (player.state === "ON_LIFT" ? 20 : 42) * dt;
        const fCount = Math.min(3, Math.floor(fAcc));
        fAcc -= fCount;
        for (let n = 0; n < fCount; n++) {
          const lat = (Math.random() - 0.5) * 0.55;
          spawnFire(
            player.x - fwdX * 0.72 + sideX * lat,
            player.y + 0.1 + Math.random() * 0.35,
            player.z - fwdZ * 0.72 + sideZ * lat,
            player.vx * 0.22 - fwdX * 0.8 + (Math.random() - 0.5) * 0.8,
            1.6 + Math.random() * 1.4,
            player.vz * 0.22 - fwdZ * 0.8 + (Math.random() - 0.5) * 0.8,
            0.25 + Math.random() * 0.18
          );
        }

        // Tier 2+ (500k): Ordered 6-band Rainbow Ribbon streaming cleanly behind
        if (level >= 2) {
          rAcc += (player.state === "ON_LIFT" ? 12 : 24) * dt;
          if (rAcc >= 1) {
            rAcc -= 1;
            for (let b = 0; b < 6; b++) {
              const bandOffsetY = 0.52 + (5 - b) * 0.18;
              spawnRainbow(
                player.x - fwdX * 0.95,
                player.y + bandOffsetY,
                player.z - fwdZ * 0.95,
                player.vx * 0.08 - fwdX * 0.35,
                0.15,
                player.vz * 0.08 - fwdZ * 0.35,
                b,
                0.62
              );
            }
          }
        }

        // Tier 3 (1M): Tumbling Gold Confetti Flakes fluttering behind the rider
        if (level >= 3) {
          cAcc += (player.state === "ON_LIFT" ? 18 : 48) * dt;
          const cCount = Math.min(4, Math.floor(cAcc));
          cAcc -= cCount;
          for (let n = 0; n < cCount; n++) {
            const lat = (Math.random() - 0.5) * 1.4;
            spawnConfetti(
              player.x - fwdX * (0.9 + Math.random() * 0.5) + sideX * lat,
              player.y + 0.8 + Math.random() * 1.2,
              player.z - fwdZ * (0.9 + Math.random() * 0.5) + sideZ * lat,
              player.vx * 0.25 + (Math.random() - 0.5) * 2.4,
              1.6 + Math.random() * 2.2,
              player.vz * 0.25 + (Math.random() - 0.5) * 2.4,
              1.25 + Math.random() * 0.75
            );
          }
        }
      } else {
        glowLight.intensity = THREE.MathUtils.lerp(glowLight.intensity, 0, Math.min(1, dt * 10));
      }

      // Advance Fire
      for (let i = 0; i < MAX_FIRE; i++) {
        if (fLife[i] <= 0) continue;
        fLife[i] -= dt;
        if (fLife[i] <= 0) {
          fPos[i * 3 + 1] = -9999;
        } else {
          const t = fLife[i] / fMax[i];
          fVel[i].x *= Math.exp(-2.6 * dt);
          fVel[i].z *= Math.exp(-2.6 * dt);
          fVel[i].y += 1.9 * dt;
          fPos[i * 3] += fVel[i].x * dt;
          fPos[i * 3 + 1] += fVel[i].y * dt;
          fPos[i * 3 + 2] += fVel[i].z * dt;
          fCol[i * 3] = 0.96;
          fCol[i * 3 + 1] = Math.max(0.08, t * 0.72);
          fCol[i * 3 + 2] = Math.max(0.02, t * t * 0.22);
        }
      }
      fGeo.attributes.position.needsUpdate = true;
      fGeo.attributes.color.needsUpdate = true;

      // Advance Rainbow
      for (let i = 0; i < MAX_RB; i++) {
        if (rLife[i] <= 0) continue;
        rLife[i] -= dt;
        if (rLife[i] <= 0) {
          rPos[i * 3 + 1] = -9999;
        } else {
          rPos[i * 3] += rVel[i].x * dt;
          rPos[i * 3 + 1] += rVel[i].y * dt;
          rPos[i * 3 + 2] += rVel[i].z * dt;
        }
      }
      rGeo.attributes.position.needsUpdate = true;

      // Advance Tumbling Gold Confetti
      let confDirty = false;
      for (let i = 0; i < MAX_CONF; i++) {
        const d = confData[i];
        if (d.life <= 0) continue;
        confDirty = true;
        d.life -= dt;
        if (d.life <= 0) {
          confMesh.setMatrixAt(i, hideMat);
        } else {
          d.vx *= Math.exp(-1.5 * dt);
          d.vz *= Math.exp(-1.5 * dt);
          d.vy = Math.max(-2.2, d.vy - 3.6 * dt); // flutter down gently
          d.x += (d.vx + Math.sin(tClock * 5 + i) * 0.65) * dt;
          d.y += d.vy * dt;
          d.z += (d.vz + Math.cos(tClock * 4.5 + i) * 0.65) * dt;
          d.rx += d.vrx * dt;
          d.ry += d.vry * dt;
          d.rz += d.vrz * dt;

          dummy.position.set(d.x, d.y, d.z);
          dummy.rotation.set(d.rx, d.ry, d.rz);
          const fade = Math.min(1, d.life * 2.5);
          dummy.scale.setScalar(d.scale * fade);
          dummy.updateMatrix();
          confMesh.setMatrixAt(i, dummy.matrix);
        }
      }
      if (confDirty) confMesh.instanceMatrix.needsUpdate = true;
    },
  };
}
