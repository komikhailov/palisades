export function buildTerrainPark() {
  return {
    spawn: { x: 0, z: 0, yaw: 0 },
    kickerCount: 0,
    railCount: 0,
    emitSparks() {},
    sampleKicker() {
      return { onRamp: false, id: null, addY: 0, rampPitch: 0, launched: false, launchVy: 0 };
    },
    tryAttachRail() {
      return null;
    },
    update() {},
  };
}
