import { _v1, _v2, _v3, _v4, _q1, clamp } from './graphics.js';

const AUDIO_MANIFEST = {
  bow_draw_creak: './audio/bow_draw_creak.ogg',
  bow_release_twang: './audio/bow_release_twang.ogg',
  arrow_whoosh: './audio/arrow_whoosh.ogg',
  arrow_impact_stone: './audio/arrow_impact_stone.ogg',
  target_shatter_crystal: './audio/target_shatter_crystal.ogg',
  construct_hum: './audio/construct_hum.ogg',
  construct_attack_charge: './audio/construct_attack_charge.ogg',
  teleport_warp: './audio/teleport_warp.ogg',
  ui_click: './audio/ui_click.ogg',
  trial_gong: './audio/trial_gong.ogg',
  citadel_wind_ambience: './audio/citadel_wind_ambience.ogg',
  music_zen: './audio/music_zen.ogg',
  music_combat: './audio/music_combat.ogg',
};

// Pentatonic resonance ratios for streak multipliers (1x -> 8x)
const STREAK_RATIOS = [1.0, 1.125, 1.25, 1.5, 1.667, 2.0, 2.25, 2.5];

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.musicBus = null;
    this.sfxBus = null;
    this.reverbSend = null;
    this.reverbNode = null;

    this.muted = false;
    this.musicVolume = 0.55;
    this.sfxVolume = 0.85;

    this.buffers = new Map();
    this.loadingStarted = false;
    this.currentMode = 'zen';

    // Continuous emitters
    this.windSource = null;
    this.musicTracks = { zen: null, combat: null };
    this.drawHandle = null;
    this.fullDrawChimeFired = false;
  }

  /**
   * Must be called synchronously inside a user-gesture handler (Enter Sanctuary / Enter VR).
   */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();

      // Mastering chain: Buses -> DynamicsCompressor -> MasterGain -> Destination
      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = -14;
      this.compressor.knee.value = 18;
      this.compressor.ratio.value = 4;
      this.compressor.attack.value = 0.005;
      this.compressor.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.92;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicVolume;

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;

      // Sacred Citadel Open-Air Stone Courtyard Convolution Reverb (1.25s tail)
      this.reverbNode = this.ctx.createConvolver();
      this.reverbNode.buffer = this._buildCourtyardImpulseResponse(1.25);

      this.reverbSend = this.ctx.createGain();
      this.reverbSend.gain.value = 0.34;

      const reverbLp = this.ctx.createBiquadFilter();
      reverbLp.type = 'lowpass';
      reverbLp.frequency.value = 3400;

      this.musicBus.connect(this.compressor);
      this.sfxBus.connect(this.compressor);
      this.reverbSend.connect(this.reverbNode);
      this.reverbNode.connect(reverbLp);
      reverbLp.connect(this.compressor);

      this.compressor.connect(this.masterGain);
      this.masterGain.connect(this.ctx.destination);
    }

    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    if (!this.loadingStarted) {
      this.loadingStarted = true;
      this._preloadSamples();
    }
  }

  _buildCourtyardImpulseResponse(durationSec = 1.25) {
    const sr = this.ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const ir = this.ctx.createBuffer(2, len, sr);
    const earlyMs = [18, 34, 52, 76, 104, 138];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      let lpState = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const decay = Math.pow(1 - t, 2.75);
        // Subtle low-passed diffuse open-sky tail
        const white = (Math.random() * 2 - 1) * decay * 0.42;
        lpState = lpState * 0.72 + white * 0.28;
        data[i] = lpState;
      }
      // Crisp early reflections off surrounding carved sandstone/obsidian pillars
      earlyMs.forEach((ms, idx) => {
        const offset = Math.floor(((ms + ch * 3.5) / 1000) * sr);
        if (offset < len) {
          data[offset] += (idx % 2 === 0 ? 1 : -1) * (0.48 / (idx + 1));
        }
      });
    }
    return ir;
  }

  async _preloadSamples() {
    const entries = Object.entries(AUDIO_MANIFEST);
    await Promise.allSettled(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const arr = await res.arrayBuffer();
          const decoded = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, decoded);
        } catch (err) {
          console.warn(`[Sankofa's Edge Audio] Could not decode ${url}:`, err?.message || err);
        }
      })
    );
    this._startAmbienceAndMusic();
  }

  _startAmbienceAndMusic() {
    if (!this.ctx) return;

    // Loop high-altitude twilight wind through Baobab canopy
    const windBuf = this.buffers.get('citadel_wind_ambience');
    if (windBuf && !this.windSource) {
      const src = this.ctx.createBufferSource();
      src.buffer = windBuf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0.24;
      src.connect(g);
      g.connect(this.sfxBus);
      src.start();
      this.windSource = { src, gain: g };
    }

    // Start Zen & Combat soundtrack stems in parallel for seamless crossfading
    const startStem = (key, initialGain) => {
      const buf = this.buffers.get(key);
      if (!buf) return null;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = initialGain;
      src.connect(g);
      g.connect(this.musicBus);
      src.start();
      return { src, gain: g };
    };

    const isZen = this.currentMode === 'zen';
    if (!this.musicTracks.zen) this.musicTracks.zen = startStem('music_zen', isZen ? 0.65 : 0.0001);
    if (!this.musicTracks.combat) this.musicTracks.combat = startStem('music_combat', isZen ? 0.0001 : 0.65);
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.92, this.ctx.currentTime, 0.04);
    }
  }

  setMusicVolume(v) {
    this.musicVolume = clamp(v, 0, 1);
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.04);
    }
  }

  setSfxVolume(v) {
    this.sfxVolume = clamp(v, 0, 1);
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.04);
    }
  }

  setMusicMode(modeId) {
    this.currentMode = modeId;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const isZen = modeId === 'zen';
    if (this.musicTracks.zen) {
      this.musicTracks.zen.gain.gain.setTargetAtTime(isZen ? 0.65 : 0.0001, t, 0.45);
    }
    if (this.musicTracks.combat) {
      this.musicTracks.combat.gain.gain.setTargetAtTime(isZen ? 0.0001 : 0.65, t, 0.45);
    }
  }

  updateAmbient(_dt, modeId) {
    if (modeId && modeId !== this.currentMode) {
      this.setMusicMode(modeId);
    }
  }

  /**
   * Syncs AudioContext.listener directly to the active camera (or XR camera) every frame.
   */
  updateListener(camera) {
    if (!this.ctx || this.ctx.state !== 'running' || !camera) return;
    const listener = this.ctx.listener;
    camera.getWorldPosition(_v1);
    camera.getWorldDirection(_v2);
    _v3.set(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(_q1));

    if (listener.positionX) {
      const t = this.ctx.currentTime;
      listener.positionX.setValueAtTime(_v1.x, t);
      listener.positionY.setValueAtTime(_v1.y, t);
      listener.positionZ.setValueAtTime(_v1.z, t);
      listener.forwardX.setValueAtTime(_v2.x, t);
      listener.forwardY.setValueAtTime(_v2.y, t);
      listener.forwardZ.setValueAtTime(_v2.z, t);
      listener.upX.setValueAtTime(_v3.x, t);
      listener.upY.setValueAtTime(_v3.y, t);
      listener.upZ.setValueAtTime(_v3.z, t);
    } else if (listener.setPosition) {
      listener.setPosition(_v1.x, _v1.y, _v1.z);
      listener.setOrientation(_v2.x, _v2.y, _v2.z, _v3.x, _v3.y, _v3.z);
    }
  }

  _createSpatialPanner(worldPos) {
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 5;
    panner.rolloffFactor = 1.3;
    panner.maxDistance = 120;
    const t = this.ctx.currentTime;
    panner.positionX.setValueAtTime(worldPos.x, t);
    panner.positionY.setValueAtTime(worldPos.y, t);
    panner.positionZ.setValueAtTime(worldPos.z, t);
    panner.connect(this.sfxBus);
    panner.connect(this.reverbSend);
    return panner;
  }

  _playBuffer(key, { volume = 0.8, rate = 1.0, worldPos = null, reverb = true, loop = false, offset = 0 } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const buf = this.buffers.get(key);
    if (!buf) return null;

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    src.playbackRate.value = clamp(rate, 0.35, 3.5);

    const gain = this.ctx.createGain();
    gain.gain.value = volume;

    let panner = null;
    if (worldPos) {
      panner = this._createSpatialPanner(worldPos);
      src.connect(gain);
      gain.connect(panner);
    } else {
      src.connect(gain);
      gain.connect(this.sfxBus);
      if (reverb) gain.connect(this.reverbSend);
    }

    src.start(0, offset);
    return { src, gain, panner };
  }

  // ---------------------------------------------------------------------------
  // Physical Bow-String Tension, Release & Doppler Arrow Flight
  // ---------------------------------------------------------------------------
  startDraw() {
    this.stopDraw();
    this.fullDrawChimeFired = false;
    if (!this.ctx || this.ctx.state !== 'running') return;
    const handle = this._playBuffer('bow_draw_creak', {
      volume: 0.04,
      rate: 0.82,
      loop: true,
      reverb: false,
    });
    this.drawHandle = handle;
  }

  updateDraw(amount) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const a = clamp(amount, 0, 1);
    const t = this.ctx.currentTime;
    if (this.drawHandle) {
      this.drawHandle.src.playbackRate.setTargetAtTime(0.82 + a * 0.46, t, 0.03);
      this.drawHandle.gain.gain.setTargetAtTime(0.05 + a * 0.45, t, 0.03);
    }
    // Subtle harmonic shimmer lock-in chime at 100% draw using pitched gong sample
    if (a >= 0.98 && !this.fullDrawChimeFired) {
      this.fullDrawChimeFired = true;
      this._playBuffer('trial_gong', { volume: 0.14, rate: 2.65, reverb: true });
    }
  }

  stopDraw() {
    if (!this.drawHandle || !this.ctx) return;
    const t = this.ctx.currentTime;
    const { src, gain } = this.drawHandle;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0.0001, t, 0.025);
    try {
      src.stop(t + 0.08);
    } catch {}
    this.drawHandle = null;
  }

  playArrowRelease(power = 1) {
    this.stopDraw();
    const p = clamp(power, 0.1, 1);
    const jitter = 0.94 + Math.random() * 0.12;
    this._playBuffer('bow_release_twang', {
      volume: 0.55 + p * 0.45,
      rate: jitter * (0.92 + p * 0.16),
      reverb: true,
    });
  }

  startArrowWhoosh(worldPos) {
    return this._playBuffer('arrow_whoosh', {
      volume: 0.36,
      rate: 1.0,
      worldPos,
      loop: true,
    });
  }

  updateArrowWhoosh(handle, worldPos, vel, listenerPos) {
    if (!handle || !this.ctx || !handle.panner) return;
    const t = this.ctx.currentTime;
    handle.panner.positionX.setValueAtTime(worldPos.x, t);
    handle.panner.positionY.setValueAtTime(worldPos.y, t);
    handle.panner.positionZ.setValueAtTime(worldPos.z, t);

    // Radial-velocity Doppler pitch modulation
    _v4.subVectors(worldPos, listenerPos);
    const dist = _v4.length();
    if (dist > 0.05) {
      _v4.divideScalar(dist);
      const radialVel = vel.dot(_v4); // positive = moving away, negative = approaching
      const doppler = clamp(343 / (343 + radialVel * 1.4), 0.78, 1.38);
      handle.src.playbackRate.setTargetAtTime(doppler, t, 0.04);
    }
  }

  stopArrowWhoosh(handle) {
    if (!handle || !this.ctx) return;
    const t = this.ctx.currentTime;
    handle.gain.gain.setTargetAtTime(0.0001, t, 0.03);
    try {
      handle.src.stop(t + 0.09);
    } catch {}
  }

  playStoneImpact(worldPos) {
    this._playBuffer('arrow_impact_stone', {
      volume: 0.65,
      rate: 0.9 + Math.random() * 0.22,
      worldPos,
    });
  }

  // ---------------------------------------------------------------------------
  // Target Shatter, Streak Resonance, Construct HRTF Drones & Teleport
  // ---------------------------------------------------------------------------
  playTargetHit(worldPos, streak, isBonus, isBullseye) {
    // Primary recorded crystal shatter
    this._playBuffer('target_shatter_crystal', {
      volume: isBonus || isBullseye ? 0.95 : 0.78,
      rate: 0.92 + Math.random() * 0.18,
      worldPos,
    });

    // Warm ascending studio gong resonance across streak multipliers (1x..8x)
    const ratioIdx = Math.min(Math.max(0, streak - 1), STREAK_RATIOS.length - 1);
    const ratio = STREAK_RATIOS[ratioIdx] * (isBonus ? 1.25 : 1.0);
    this._playBuffer('trial_gong', {
      volume: isBullseye || isBonus ? 0.42 : 0.28,
      rate: ratio,
      worldPos,
    });
  }

  createConstructEmitter(worldPos) {
    return this._playBuffer('construct_hum', {
      volume: 0.28,
      rate: 0.92 + Math.random() * 0.16,
      worldPos,
      loop: true,
    });
  }

  updateConstructEmitter(handle, worldPos) {
    if (!handle || !this.ctx || !handle.panner) return;
    const t = this.ctx.currentTime;
    handle.panner.positionX.setValueAtTime(worldPos.x, t);
    handle.panner.positionY.setValueAtTime(worldPos.y, t);
    handle.panner.positionZ.setValueAtTime(worldPos.z, t);
  }

  stopConstructEmitter(handle) {
    if (!handle || !this.ctx) return;
    const t = this.ctx.currentTime;
    handle.gain.gain.setTargetAtTime(0.0001, t, 0.05);
    try {
      handle.src.stop(t + 0.14);
    } catch {}
  }

  playConstructCharge(worldPos) {
    this._playBuffer('construct_attack_charge', {
      volume: 0.52,
      rate: 0.96 + Math.random() * 0.08,
      worldPos,
    });
  }

  playTeleport(worldPos = null) {
    this._playBuffer('teleport_warp', {
      volume: 0.72,
      rate: 0.96 + Math.random() * 0.08,
      worldPos,
      reverb: true,
    });
  }

  playUiClick(isHover = false) {
    this._playBuffer('ui_click', {
      volume: isHover ? 0.22 : 0.55,
      rate: isHover ? 1.18 : 1.0,
      reverb: false,
    });
  }

  playModeFanfare(isEnd = false) {
    this._playBuffer('trial_gong', {
      volume: 0.62,
      rate: isEnd ? 0.84 : 1.0,
      reverb: true,
    });
  }
}
