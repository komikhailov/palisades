function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

// Standalone Web Audio Game SFX + Chill Lo-Fi Hip-Hop Synth
export function createAudioEngine(audioBadgeEl, musicBadgeEl) {
  let ctx = null;
  let master = null;
  let compressor = null;
  let sfxBus = null;
  let musicBus = null;

  let windFilter = null;
  let windGain = null;
  let carveFilter = null;
  let carveGain = null;
  let fireFilter = null;
  let fireGain = null;
  let engineOsc = null;
  let engineFilter = null;
  let engineGain = null;

  let delayNode = null;
  let noiseBuf = null;

  let muted = false;
  let musicEnabled = true;

  const BPM = 74;
  const STEP_DUR = 60 / BPM / 4;
  let schedulerTimer = null;
  let nextStepTime = 0;
  let stepIndex = 0;

  // 4-bar warm jazz-hop progression: Dm9 -> G13 -> Cmaj9 -> Am9
  const PROGRESSION = [
    { bass: 146.83, chord: [220.0, 261.63, 329.63, 392.0], mel: [523.25, 587.33, 659.25] },
    { bass: 196.0,  chord: [246.94, 293.66, 349.23, 440.0], mel: [493.88, 587.33, 659.25] },
    { bass: 130.81, chord: [196.0, 246.94, 293.66, 329.63], mel: [523.25, 659.25, 783.99] },
    { bass: 110.0,  chord: [196.0, 246.94, 261.63, 329.63], mel: [440.0, 523.25, 587.33]  },
  ];

  function syncBadges() {
    if (audioBadgeEl) {
      if (!ctx || ctx.state !== "running") {
        audioBadgeEl.textContent = muted ? "Muted (M)" : "Sound: Click";
      } else {
        audioBadgeEl.textContent = muted ? "Muted (M)" : "Sound: On";
      }
    }
    if (musicBadgeEl) {
      const active = musicEnabled && !muted;
      musicBadgeEl.textContent = active ? "Lo-Fi: On (F)" : "Lo-Fi: Off (F)";
      musicBadgeEl.className = active ? "badge lofi-on" : "badge subtle";
    }
  }

  function playLofiChord(freqs, time, dur) {
    const bus = ctx.createGain();
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(2100, time);
    lp.frequency.exponentialRampToValueAtTime(860, time + dur);

    bus.gain.setValueAtTime(0.0001, time);
    bus.gain.linearRampToValueAtTime(0.24, time + 0.045);
    bus.gain.exponentialRampToValueAtTime(0.001, time + dur);

    lp.connect(bus);
    bus.connect(musicBus);
    if (delayNode) bus.connect(delayNode);

    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(f * (1 + (i - 1.5) * 0.0018), time);

      const tine = ctx.createOscillator();
      tine.type = "sine";
      tine.frequency.setValueAtTime(f * 2, time);
      const tineGain = ctx.createGain();
      tineGain.gain.setValueAtTime(0.16 / freqs.length, time);
      tineGain.gain.exponentialRampToValueAtTime(0.001, time + 0.45);

      const g = ctx.createGain();
      g.gain.value = 1 / freqs.length;
      osc.connect(g).connect(lp);
      tine.connect(tineGain).connect(lp);

      osc.start(time);
      osc.stop(time + dur + 0.06);
      tine.start(time);
      tine.stop(time + 0.5);
    }
  }

  function playLofiBass(freq, time, dur) {
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 460;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.24, time + 0.025);
    g.gain.exponentialRampToValueAtTime(0.001, time + dur);

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, time);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.setValueAtTime(freq * 0.5, time);
    const subG = ctx.createGain();
    subG.gain.value = 0.5;

    osc.connect(lp);
    sub.connect(subG).connect(lp);
    lp.connect(g).connect(musicBus);

    osc.start(time);
    osc.stop(time + dur + 0.05);
    sub.start(time);
    sub.stop(time + dur + 0.05);
  }

  function playLofiPluck(freq, time) {
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, time);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 1900;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, time);
    g.gain.linearRampToValueAtTime(0.13, time + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.72);
    osc.connect(lp).connect(g).connect(musicBus);
    if (delayNode) g.connect(delayNode);
    osc.start(time);
    osc.stop(time + 0.78);
  }

  function playKick(time) {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(145, time);
    osc.frequency.exponentialRampToValueAtTime(48, time + 0.12);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 280;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.42, time);
    g.gain.exponentialRampToValueAtTime(0.001, time + 0.24);
    osc.connect(lp).connect(g).connect(musicBus);
    osc.start(time);
    osc.stop(time + 0.26);
  }

  function playSnare(time) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = 1750;
    bp.Q.value = 0.85;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.18, time);
    ng.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
    src.connect(bp).connect(ng).connect(musicBus);
    src.start(time, Math.random() * 2.0, 0.15);

    const body = ctx.createOscillator();
    body.type = "triangle";
    body.frequency.setValueAtTime(210, time);
    body.frequency.exponentialRampToValueAtTime(125, time + 0.07);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.13, time);
    bg.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
    body.connect(bg).connect(musicBus);
    body.start(time);
    body.stop(time + 0.1);
  }

  function playHat(time, accent = false) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 5600;
    const g = ctx.createGain();
    g.gain.setValueAtTime(accent ? 0.07 : 0.038, time);
    g.gain.exponentialRampToValueAtTime(0.0008, time + 0.042);
    src.connect(hp).connect(g).connect(musicBus);
    src.start(time, Math.random() * 2.0, 0.055);
  }

  function scheduleMusicStep(step, time) {
    const bar = Math.floor(step / 16) % PROGRESSION.length;
    const beatStep = step % 16;
    const prog = PROGRESSION[bar];
    const t = beatStep % 2 === 1 ? time + STEP_DUR * 0.16 : time;

    if (beatStep === 0) {
      playLofiChord(prog.chord, t, STEP_DUR * 15.5);
      playLofiBass(prog.bass, t, STEP_DUR * 7.5);
    } else if (beatStep === 8) {
      playLofiBass(prog.bass * (bar % 2 === 0 ? 1.0 : 0.75), t, STEP_DUR * 7.0);
    } else if (beatStep === 10 && bar === 3) {
      playLofiChord(prog.chord, t, STEP_DUR * 5.5);
    }

    if (beatStep === 0 || beatStep === 7 || beatStep === 10) playKick(t);
    if (beatStep === 4 || beatStep === 12) playSnare(t);
    if (beatStep % 2 === 0) {
      playHat(t, beatStep % 4 === 0);
    } else if (beatStep === 15 && bar % 2 === 1) {
      playHat(t, false);
    }

    if (beatStep === 6 || (beatStep === 14 && bar % 2 === 0)) {
      const note = prog.mel[(bar + beatStep) % prog.mel.length];
      playLofiPluck(note, t);
    } else if (beatStep === 3 && bar === 2) {
      playLofiPluck(prog.mel[1], t);
    }
  }

  function tickScheduler() {
    if (!ctx || ctx.state !== "running") return;
    if (!musicEnabled || muted) {
      nextStepTime = ctx.currentTime + 0.05;
      return;
    }
    if (nextStepTime < ctx.currentTime - 0.2 || nextStepTime > ctx.currentTime + 1.5) {
      nextStepTime = ctx.currentTime + 0.04;
    }
    let guard = 0;
    while (nextStepTime < ctx.currentTime + 0.18 && guard < 8) {
      scheduleMusicStep(stepIndex, nextStepTime);
      stepIndex = (stepIndex + 1) % 64;
      nextStepTime += STEP_DUR;
      guard++;
    }
  }

  function startMusicLoop() {
    if (schedulerTimer) return;
    nextStepTime = ctx.currentTime + 0.04;
    schedulerTimer = window.setInterval(tickScheduler, 45);
  }

  function buildGraph() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    ctx = new AudioCtx();
    ctx.onstatechange = () => {
      if (ctx && ctx.state === "running") {
        nextStepTime = ctx.currentTime + 0.04;
        tickScheduler();
      }
      syncBadges();
    };

    compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.ratio.value = 3.5;

    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    compressor.connect(master).connect(ctx.destination);

    sfxBus = ctx.createGain();
    sfxBus.gain.value = 0.72;
    sfxBus.connect(compressor);

    musicBus = ctx.createGain();
    musicBus.gain.value = musicEnabled ? 0.85 : 0.0;
    musicBus.connect(compressor);

    delayNode = ctx.createDelay(1.0);
    delayNode.delayTime.value = 0.31;
    const fb = ctx.createGain();
    fb.gain.value = 0.25;
    const dLp = ctx.createBiquadFilter();
    dLp.type = "lowpass";
    dLp.frequency.value = 1400;
    const wet = ctx.createGain();
    wet.gain.value = 0.24;
    delayNode.connect(dLp).connect(fb).connect(delayNode);
    dLp.connect(wet).connect(musicBus);

    const length = ctx.sampleRate * 3;
    noiseBuf = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

    // Gentle vinyl crackle
    const vBuf = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
    const vData = vBuf.getChannelData(0);
    for (let i = 0; i < vData.length; i++) {
      const pop = Math.random() > 0.9994 ? (Math.random() * 2 - 1) * 0.45 : 0;
      vData[i] = (Math.random() * 2 - 1) * 0.01 + pop;
    }
    const vinylSrc = ctx.createBufferSource();
    vinylSrc.buffer = vBuf;
    vinylSrc.loop = true;
    const vBp = ctx.createBiquadFilter();
    vBp.type = "bandpass";
    vBp.frequency.value = 2200;
    const vGain = ctx.createGain();
    vGain.gain.value = 0.14;
    vinylSrc.connect(vBp).connect(vGain).connect(musicBus);
    vinylSrc.start();

    // Alpine wind
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = "lowpass";
    windFilter.frequency.value = 260;
    windGain = ctx.createGain();
    windGain.gain.value = 0.025;
    windSrc.connect(windFilter).connect(windGain).connect(sfxBus);
    windSrc.start();

    // Edge carving & braking snow hiss
    const carveSrc = ctx.createBufferSource();
    carveSrc.buffer = noiseBuf;
    carveSrc.loop = true;
    carveFilter = ctx.createBiquadFilter();
    carveFilter.type = "bandpass";
    carveFilter.frequency.value = 1450;
    carveFilter.Q.value = 1.05;
    carveGain = ctx.createGain();
    carveGain.gain.value = 0;
    carveSrc.connect(carveFilter).connect(carveGain).connect(sfxBus);
    carveSrc.start();

    // Fire roar
    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = noiseBuf;
    fireSrc.loop = true;
    fireFilter = ctx.createBiquadFilter();
    fireFilter.type = "bandpass";
    fireFilter.frequency.value = 340;
    fireFilter.Q.value = 0.85;
    fireGain = ctx.createGain();
    fireGain.gain.value = 0;
    fireSrc.connect(fireFilter).connect(fireGain).connect(sfxBus);
    fireSrc.start();

    // Snowmobile motor
    engineOsc = ctx.createOscillator();
    engineOsc.type = "sawtooth";
    engineOsc.frequency.value = 54;
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = "lowpass";
    engineFilter.frequency.value = 185;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(engineFilter).connect(engineGain).connect(sfxBus);
    engineOsc.start();

    startMusicLoop();
  }

  function unlock() {
    if (!ctx) buildGraph();
    if (!ctx) return;

    if (ctx.state !== "running") {
      ctx.resume().then(() => {
        nextStepTime = ctx.currentTime + 0.04;
        tickScheduler();
        syncBadges();
      }).catch(() => {});
    } else {
      tickScheduler();
    }
    syncBadges();
  }

  const onGesture = () => unlock();
  window.addEventListener("click", onGesture, true);
  window.addEventListener("pointerup", onGesture, true);
  window.addEventListener("touchend", onGesture, true);
  window.addEventListener("keydown", onGesture, true);

  const api = {
    unlock,
    toggleMute() {
      unlock();
      muted = !muted;
      if (master && ctx) {
        master.gain.setTargetAtTime(muted ? 0 : 0.9, ctx.currentTime, 0.04);
      }
      syncBadges();
      return !muted;
    },
    toggleMusic() {
      unlock();
      musicEnabled = !musicEnabled;
      if (musicBus && ctx) {
        musicBus.gain.setTargetAtTime(musicEnabled ? 0.85 : 0.0, ctx.currentTime, 0.06);
        if (musicEnabled) {
          nextStepTime = ctx.currentTime + 0.04;
          tickScheduler();
        }
      }
      syncBadges();
      return musicEnabled;
    },
    update(speed, lateralSlip, braking, state, elevFrac, onGroomed, fireLevel, gear = "skis") {
      if (!ctx || ctx.state !== "running") return;
      const now = ctx.currentTime;
      const speedNorm = clamp(speed / 28, 0, 1);

      const targetWindGain =
        state === "ON_LIFT"
          ? 0.06 + elevFrac * 0.035
          : 0.02 + speedNorm * speedNorm * 0.24;
      const targetWindFreq =
        state === "ON_LIFT"
          ? 300 + elevFrac * 160
          : 190 + speedNorm * 820;

      windGain.gain.setTargetAtTime(targetWindGain, now, 0.08);
      windFilter.frequency.setTargetAtTime(targetWindFreq, now, 0.08);

      let targetCarve = 0;
      let targetCarveFreq = onGroomed ? 1600 : 980;
      if (state === "SKIING" && speed > 1.0) {
        const glideHiss = Math.min(0.065, speed * 0.003);
        const edgeHiss = Math.min(0.28, lateralSlip * 0.048);
        const brakeHiss = braking ? Math.min(0.28, speed * 0.022) : 0;
        targetCarve = Math.min(0.36, glideHiss + edgeHiss + brakeHiss);
        targetCarveFreq =
          (onGroomed ? 1400 : 900) +
          Math.min(1250, lateralSlip * 155 + (braking ? 560 : 0));
      } else if (state === "WIPED_OUT" && speed > 1.0) {
        targetCarve = Math.min(0.28, speed * 0.032);
        targetCarveFreq = 740;
      }

      carveGain.gain.setTargetAtTime(targetCarve, now, 0.05);
      carveFilter.frequency.setTargetAtTime(targetCarveFreq, now, 0.06);

      const targetFire =
        state === "WIPED_OUT"
          ? 0
          : fireLevel >= 2
            ? 0.09 + speedNorm * 0.05
            : fireLevel === 1
              ? 0.05 + speedNorm * 0.03
              : 0;
      fireGain.gain.setTargetAtTime(targetFire, now, 0.08);
      fireFilter.frequency.setTargetAtTime(280 + speedNorm * 240, now, 0.08);

      const engineActive = gear === "patrol" && state !== "ON_LIFT" && state !== "WIPED_OUT";
      engineGain.gain.setTargetAtTime(engineActive ? 0.075 + speedNorm * 0.055 : 0, now, 0.08);
      engineOsc.frequency.setTargetAtTime(48 + speedNorm * 68, now, 0.08);
      engineFilter.frequency.setTargetAtTime(160 + speedNorm * 280, now, 0.08);
    },
    playJump() {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(1400, now + 0.12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.16, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      src.connect(bp).connect(g).connect(sfxBus);
      src.start(now, Math.random() * 2.0, 0.15);
    },
    playThrow() {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const burst = ctx.createBufferSource();
      burst.buffer = noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.frequency.setValueAtTime(650, now);
      filt.frequency.exponentialRampToValueAtTime(1950, now + 0.11);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      burst.connect(filt).connect(g).connect(sfxBus);
      burst.start(now, Math.random() * 2.0, 0.14);
    },
    playImpact(intensity = 0.6) {
      if (!ctx || ctx.state !== "running" || muted) return;
      const now = ctx.currentTime;
      const strength = clamp(intensity, 0.18, 1.0);

      const osc = ctx.createOscillator();
      const oscGain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(98, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.16);
      oscGain.gain.setValueAtTime(0.36 * strength, now);
      oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      osc.connect(oscGain).connect(sfxBus);
      osc.start(now);
      osc.stop(now + 0.19);

      const burst = ctx.createBufferSource();
      burst.buffer = noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.frequency.value = 920;
      const bGain = ctx.createGain();
      bGain.gain.setValueAtTime(0.32 * strength, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
      burst.connect(filt).connect(bGain).connect(sfxBus);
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
        g.gain.linearRampToValueAtTime(0.2, t0 + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
        osc.connect(g).connect(sfxBus);
        osc.start(t0);
        osc.stop(t0 + 0.26);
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
      bGain.gain.setValueAtTime(full ? 0.34 : 0.25, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
      burst.connect(filt).connect(bGain).connect(sfxBus);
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
        g.gain.setValueAtTime(0.11, t0);
        g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.62);
        osc.connect(lp).connect(g).connect(sfxBus);
        osc.start(t0);
        osc.stop(t0 + 0.64);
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
      g.gain.setValueAtTime(0.22, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(lp).connect(g).connect(sfxBus);
      osc.start(now);
      osc.stop(now + 0.47);
    },
  };

  if (audioBadgeEl) {
    audioBadgeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      api.toggleMute();
    });
  }
  if (musicBadgeEl) {
    musicBadgeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      api.toggleMusic();
    });
  }

  syncBadges();
  return api;
}
