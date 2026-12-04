// Triple-Redundant Universal Audio Engine for ASTRAL MORTAR
// 1) masterGain directly to ctx.destination (zero fragile filter nodes)
// 2) Unlock on pointerdown/click/touchend/keydown + audioSession='playback' + 480ms mute-toggle guard
// 3) 0ms pure PCM Kora/Balafon/Djembe fallback bank while async AAC clips decode
window.AUDIO = (() => {
  const BEAT_SEC = 0.50; // 120 BPM
  let ctx = null;
  let masterGain = null;
  let bgmGain = null;
  let sfxGain = null;
  let unlocked = false;
  let unlockTimestamp = 0;
  let muted = false;
  let buffers = {};
  let fallbackBuffers = {};
  let decodingStarted = false;
  let currentBgmKey = null;
  let bgmSource = null;
  let bgmStartCtxTime = 0;

  function ensureContext() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0.0 : 0.88;
      // Direct routing to destination — zero high-freq filter nodes
      masterGain.connect(ctx.destination);

      bgmGain = ctx.createGain();
      bgmGain.gain.value = 0.42;
      bgmGain.connect(masterGain);

      sfxGain = ctx.createGain();
      sfxGain.gain.value = 0.92;
      sfxGain.connect(masterGain);

      buildInstantPcmFallbacks();
    }
    return ctx;
  }

  // 0ms pure PCM synthesized Kora/Balafon/Djembe fallback buffer bank
  function buildInstantPcmFallbacks() {
    if (!ctx) return;
    const sr = ctx.sampleRate || 44100;
    const mk = (sec, fn) => {
      const n = Math.max(64, Math.floor(sec * sr));
      const b = ctx.createBuffer(1, n, sr);
      const d = b.getChannelData(0);
      fn(d, sr, n);
      return b;
    };
    fallbackBuffers.djembe = mk(0.24, (d, sr, n) => {
      let ph = 0;
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        const f = 82 + 80 * Math.exp(-t * 30);
        ph += (2 * Math.PI * f) / sr;
        d[i] = Math.sin(ph) * Math.exp(-t * 11) * 0.75;
      }
    });
    fallbackBuffers.balafon = mk(0.32, (d, sr, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        d[i] = (Math.sin(2 * Math.PI * 587.3 * t) * Math.exp(-t * 8) + 0.3 * Math.sin(2 * Math.PI * 880 * t) * Math.exp(-t * 14)) * 0.65;
      }
    });
    fallbackBuffers.kora = mk(0.45, (d, sr, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        d[i] = (Math.sin(2 * Math.PI * 440 * t) + 0.4 * Math.sin(2 * Math.PI * 659.25 * t) + 0.25 * Math.sin(2 * Math.PI * 880 * t)) * Math.exp(-t * 6.5) * 0.45;
      }
    });
    fallbackBuffers.click = mk(0.08, (d, sr, n) => {
      for (let i = 0; i < n; i++) {
        const t = i / sr;
        d[i] = Math.sin(2 * Math.PI * 740 * t) * Math.exp(-t * 60) * 0.55;
      }
    });
  }

  function decodeAllClips() {
    if (decodingStarted || !ctx || !window.AUDIO_ASSETS) return;
    decodingStarted = true;
    const entries = Object.entries(window.AUDIO_ASSETS);
    for (const [key, dataUri] of entries) {
      try {
        const b64 = dataUri.split(',')[1];
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        ctx.decodeAudioData(bytes.buffer.slice(0), (decoded) => {
          buffers[key] = decoded;
          // If this was the requested BGM and nothing is playing yet, start it immediately
          if (key === currentBgmKey && !bgmSource && !muted) {
            startBgmBuffer(key);
          }
        }, () => {});
      } catch (_) {}
    }
  }

  function unlock() {
    const c = ensureContext();
    if (!c) return false;
    try {
      if (navigator.audioSession && 'type' in navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch (_) {}
    if (c.state === 'suspended') {
      c.resume().catch(() => {});
    }
    if (!unlocked) {
      unlocked = true;
      unlockTimestamp = performance.now();
      decodeAllClips();
      if (currentBgmKey && !bgmSource && !muted) {
        startBgmBuffer(currentBgmKey);
      }
    }
    return true;
  }

  // Bind global gesture unlock listeners
  ['pointerdown', 'click', 'touchend', 'keydown'].forEach((ev) => {
    window.addEventListener(ev, () => unlock(), { passive: true });
  });

  function toggleMute() {
    const now = performance.now();
    // 480ms unlock-timestamp guard so first click on "Enable Sound" never double-toggles into Mute
    if (!unlocked) {
      muted = false;
      unlock();
      if (masterGain && ctx) masterGain.gain.setValueAtTime(0.88, ctx.currentTime);
      play('sfx_ui_click', 0.7);
      return muted;
    }
    if (now - unlockTimestamp < 480 && !muted) {
      return muted;
    }
    muted = !muted;
    if (masterGain && ctx) {
      masterGain.gain.setValueAtTime(muted ? 0.0 : 0.88, ctx.currentTime);
    }
    if (!muted) {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (currentBgmKey && !bgmSource) startBgmBuffer(currentBgmKey);
      play('sfx_ui_click', 0.7);
    }
    return muted;
  }

  function pickFallback(key) {
    if (key.includes('ui')) return fallbackBuffers.click;
    if (key.includes('pestle') || key.includes('djembe') || key.includes('udu') || key.includes('thud')) return fallbackBuffers.djembe;
    if (key.includes('perfect') || key.includes('platter') || key.includes('glaze') || key.includes('crown')) return fallbackBuffers.balafon;
    return fallbackBuffers.kora;
  }

  function play(key, vol = 0.85, rate = 1.0) {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    const buf = buffers[key] || pickFallback(key);
    if (!buf) return;
    try {
      const src = c.createBufferSource();
      src.buffer = buf;
      if (rate !== 1.0) src.playbackRate.value = rate;
      const g = c.createGain();
      g.gain.value = vol;
      src.connect(g);
      g.connect(sfxGain);
      src.start(0);
    } catch (_) {}
  }

  function startBgmBuffer(key) {
    if (!ctx || !buffers[key]) return;
    stopBgm();
    try {
      const src = ctx.createBufferSource();
      src.buffer = buffers[key];
      src.loop = true;
      src.connect(bgmGain);
      bgmStartCtxTime = ctx.currentTime;
      src.start(bgmStartCtxTime);
      bgmSource = src;
    } catch (_) {}
  }

  function playBgm(key) {
    if (currentBgmKey === key && bgmSource) return;
    currentBgmKey = key;
    if (!ctx) return;
    if (buffers[key]) {
      startBgmBuffer(key);
    } else {
      decodeAllClips();
    }
  }

  function stopBgm() {
    if (bgmSource) {
      try { bgmSource.stop(); } catch (_) {}
      bgmSource = null;
    }
  }

  // Sample-locked 120 BPM continuous rhythm clock anchored to AudioContext.currentTime
  function getBeatInfo() {
    const t = ctx ? Math.max(0, ctx.currentTime - bgmStartCtxTime) : performance.now() / 1000;
    const totalBeats = t / BEAT_SEC;
    const beatIndex = Math.floor(totalBeats);
    const beatPhase = totalBeats - beatIndex; // 0..1
    const distToNearestBeatSec = Math.min(beatPhase, 1 - beatPhase) * BEAT_SEC;
    return {
      time: t,
      beatIndex,
      beatPhase,
      barBeat: beatIndex % 4,
      distMs: distToNearestBeatSec * 1000,
    };
  }

  return {
    BEAT_SEC,
    unlock,
    toggleMute,
    isMuted: () => muted,
    isUnlocked: () => unlocked,
    play,
    playBgm,
    stopBgm,
    getBeatInfo,
  };
})();
