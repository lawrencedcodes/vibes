/**
 * @fileoverview Sample-based Web Audio engine for racing, music, spatial HRTF emitters,
 * and controller haptics. Persistent buses are reused; transient emitters are explicitly cleaned up.
 */
import * as THREE from 'three';
import { AUDIO_CONFIG, PHYSICS_CONFIG } from './config.js';
import { TRACK_SAMPLES, worldState, clamp, lerp, _v1, _v2, _v3, _q1 } from './constants.js';

export const MUSIC_LOOP_TRIM_START = 0.03;
export const MUSIC_LOOP_TRIM_END = 0.03;
const MUSIC_TRACK_URL = './audio/music1.mp3';

const SAMPLE_MANIFEST = [
  ['engine_idle', './audio/engine_idle.ogg'],
  ['engine_mid', './audio/engine_mid.ogg'],
  ['engine_high', './audio/engine_high.ogg'],
  ['afterburner_whoosh', './audio/afterburner_whoosh.ogg'],
  ['drift_screech', './audio/drift_screech.ogg'],
  ['surface_gravel_ice', './audio/surface_gravel_ice.ogg'],
  ['crash_heavy', './audio/crash_heavy.ogg'],
  ['crash_light', './audio/crash_light.ogg'],
  ['wall_grind', './audio/wall_grind.ogg'],
  ['weapon_shot', './audio/SCIWeap_Shot%20Pulse%20TM%2002_RSCPC_SFEW.wav'],
  ['missile_flyby', './audio/missile_flyby.ogg'],
  ['explosion_boom', './audio/explosion_boom.ogg'],
  ['shield_hum', './audio/shield_hum.ogg'],
  ['ui_click', './audio/ui_click.ogg'],
  ['countdown_horn', './audio/countdown_horn.ogg'],
];

const hazardAudioCandidates = [];

/** Owns the game's persistent audio graph and racing sound state. */
export class SoundEngine {
  constructor() {
    this.listener = null;
    this.ctx = null;
    this.masterLimiter = null;
    this.safetyClipper = null;
    this.master = null;
    this.sfxBus = null;
    this.musicCompressor = null;
    this.musicDuckGain = null;
    this.musicBus = null;

    this.muted = false;
    this.paused = false;
    this.unlocked = false;
    this.musicVolume = AUDIO_CONFIG.DEFAULT_MUSIC_VOLUME;
    this.sfxVolume = AUDIO_CONFIG.DEFAULT_SFX_VOLUME;
    this.mixBalance = 0.5;
    this.outputMode = 'headphones';
    this.stageTheme = 'meroe';
    this.pendingStageAcoustics = null;

    // Crossfeed & Biome Convolution Reverb
    this.directGain = null;
    this.directGainR = null;
    this.crossGain = null;
    this.crossGainR = null;
    this.convolverNode = null;
    this.reverbWetGain = null;
    this.sfxReverbSend = null;
    this.stageIRs = new Map();

    // Decoded CC0 Sample Bank
    this.buffers = new Map();
    this.loadedSampleCount = 0;
    this.audioAssetsLoaded = false;
    this._loadingPromise = null;

    // Warm saturation curves (engine & safety soft clip)
    this.softClipCurve = null;
    this.safetyClipCurve = null;

    // 3-Band Sample-Crossfading Skiff Engine Synth
    this.engineSumGain = null;
    this.engineFilter = null;
    this.engineMasterGain = null;
    this.bandIdleGain = null;
    this.bandMidGain = null;
    this.bandHighGain = null;
    this.engineIdleSrc = null;
    this.engineMidSrc = null;
    this.engineHighSrc = null;
    this.engineSourcesStarted = false;

    // Drift, Surface & Afterburner Layers
    this.driftSrc = null;
    this.driftFilter = null;
    this.driftGain = null;
    this.surfaceSrc = null;
    this.surfaceFilter = null;
    this.surfaceGain = null;
    this.prevBoosting = false;
    this.prevThrottle = 0;
    this.blowoffCooldown = 0;

    // Wall-Grind & Aegis Energy Shield Loops
    this.wallGrindSrc = null;
    this.wallGrindFilter = null;
    this.wallGrindGain = null;
    this.shieldSrc = null;
    this.shieldGain = null;

    // Environmental Landmark, Wind & Spatial Hazard Pool
    this.ambienceSrc = null;
    this.ambienceFilter = null;
    this.ambienceGain = null;
    this.landmarkSrc = null;
    this.landmarkPanner = null;
    this.landmarkFilter = null;
    this.landmarkGain = null;
    this.hazardPool = [];
    this.lastOccMetrics = { occludedCount: 0, activeSpatial: 0 };

    // Single-Track Gapless Race Music (./audio/music1.mp3)
    this.musicBuffer = null;
    this.musicTrackGain = null;
    this.musicSource = null;
    this.musicSourceGain = null;
    this.musicShouldPlay = false;
    this._musicLoadingPromise = null;

    // Spatial Rivals
    this.rivalEmitters = new Map();
  }

  attachListener(listener) {
    this.listener = listener;
  }

  _safeFreq(f) {
    const maxF = this.ctx
      ? Math.min(AUDIO_CONFIG.OCCLUSION_OPEN_HZ, this.ctx.sampleRate * 0.44)
      : AUDIO_CONFIG.OCCLUSION_OPEN_HZ;
    return clamp(f, 28, maxF);
  }

  _safeGain(g) {
    return Math.max(0.0001, g);
  }

  _initWaveshapers() {
    const n = 512;
    this.softClipCurve = new Float32Array(n);
    this.safetyClipCurve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      this.softClipCurve[i] = Math.tanh(x * 2.1) / Math.tanh(2.1);
      this.safetyClipCurve[i] = Math.tanh(x * 1.18) / Math.tanh(1.18);
    }
  }

  unlock() {
    if (!this.ctx) {
      if (this.listener && this.listener.context) {
        this.ctx = this.listener.context;
      } else {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
      }
    }
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.master) {
      const ctx = this.ctx;
      this._initWaveshapers();

      // Master brickwall compressor + soft safety limiter
      this.safetyClipper = ctx.createWaveShaper();
      this.safetyClipper.curve = this.safetyClipCurve;
      this.safetyClipper.oversample = '2x';
      this.safetyClipper.connect(ctx.destination);

      this.masterLimiter = ctx.createDynamicsCompressor();
      this.masterLimiter.threshold.value = -3.0;
      this.masterLimiter.knee.value = 6.0;
      this.masterLimiter.ratio.value = 12;
      this.masterLimiter.attack.value = 0.003;
      this.masterLimiter.release.value = 0.12;
      this.masterLimiter.connect(this.safetyClipper);

      // Stereo / Crossfeed Headphone Matrix
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      this.directGain = ctx.createGain();
      this.directGain.gain.value = 1.0;
      this.crossGain = ctx.createGain();
      this.crossGain.gain.value = 0.0;
      const crossLpL = ctx.createBiquadFilter();
      crossLpL.type = 'lowpass';
      crossLpL.frequency.value = 2200;
      const crossLpR = ctx.createBiquadFilter();
      crossLpR.type = 'lowpass';
      crossLpR.frequency.value = 2200;

      const directR = ctx.createGain();
      directR.gain.value = 1.0;
      this.directGainR = directR;
      const crossR = ctx.createGain();
      crossR.gain.value = 0.0;
      this.crossGainR = crossR;

      splitter.connect(this.directGain, 0);
      this.directGain.connect(merger, 0, 0);
      splitter.connect(directR, 1);
      directR.connect(merger, 0, 1);

      splitter.connect(crossLpL, 0);
      crossLpL.connect(this.crossGain);
      this.crossGain.connect(merger, 0, 1);

      splitter.connect(crossLpR, 1);
      crossLpR.connect(crossR);
      crossR.connect(merger, 0, 0);

      merger.connect(this.masterLimiter);

      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : AUDIO_CONFIG.MASTER_BUS_GAIN;
      this.master.connect(splitter);

      this.sfxBus = ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;
      this.sfxBus.connect(this.master);

      this._buildAllStageImpulseResponses();
      this.sfxReverbSend = ctx.createGain();
      this.sfxReverbSend.gain.value = AUDIO_CONFIG.SFX_REVERB_SEND_GAIN;
      this.convolverNode = ctx.createConvolver();
      this.convolverNode.buffer = this.stageIRs.get('meroe') || null;
      this.reverbWetGain = ctx.createGain();
      this.reverbWetGain.gain.value = AUDIO_CONFIG.REVERB_WET_GAIN;
      this.sfxReverbSend.connect(this.convolverNode);
      this.convolverNode.connect(this.reverbWetGain);
      this.reverbWetGain.connect(this.sfxBus);

      this.musicCompressor = ctx.createDynamicsCompressor();
      this.musicCompressor.threshold.value = -14;
      this.musicCompressor.knee.value = 16;
      this.musicCompressor.ratio.value = 5;
      this.musicCompressor.attack.value = 0.008;
      this.musicCompressor.release.value = 0.2;
      this.musicCompressor.connect(this.master);

      this.musicDuckGain = ctx.createGain();
      this.musicDuckGain.gain.value = 1.0;
      this.musicDuckGain.connect(this.musicCompressor);

      this.musicBus = ctx.createGain();
      this.musicBus.gain.value = this.musicVolume;
      this.musicBus.connect(this.musicDuckGain);

      if (this.listener && this.listener.gain) {
        try {
          this.listener.gain.disconnect();
          this.listener.gain.connect(this.sfxBus);
        } catch {}
      }

      this.setOutputMode(this.outputMode);
      this._initEngineNodes();
      this._initMusicNodes();
      this._initEnvironmentalNodes();
      this._loadAudioAssets();
      this._loadMusicTrack();

      if (this.pendingStageAcoustics) {
        const { stage, pts } = this.pendingStageAcoustics;
        this.setStageAcoustics(stage, pts);
      }
    }
    this.unlocked = true;
  }

  async _loadAudioAssets() {
    if (!this.ctx) return;
    if (this._loadingPromise) return this._loadingPromise;

    this._loadingPromise = Promise.all(
      SAMPLE_MANIFEST.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, buf);
          this.loadedSampleCount = this.buffers.size + (this.musicBuffer ? 1 : 0);
        } catch {}
      })
    ).then(() => {
      this.audioAssetsLoaded = this.buffers.size >= 12;
      this._startEngineLoopSources();
      this._startEnvironmentalSources();
      if (worldState.racers?.length > 0) {
        this.attachRivalAudio(worldState.racers);
      }
    });
    return this._loadingPromise;
  }

  async _loadMusicTrack() {
    if (!this.ctx) return null;
    if (this.musicBuffer) return this.musicBuffer;
    if (this._musicLoadingPromise) return this._musicLoadingPromise;

    this._musicLoadingPromise = (async () => {
      try {
        const res = await fetch(MUSIC_TRACK_URL);
        if (!res.ok || !this.ctx) return null;
        const arr = await res.arrayBuffer();
        const buf = await this.ctx.decodeAudioData(arr);
        this.musicBuffer = buf;
        this.loadedSampleCount = this.buffers.size + 1;
        if (this.musicShouldPlay && !this.musicSource) {
          this._spawnMusicSource();
        }
        return buf;
      } catch (err) {
        console.warn('Failed to decode race music track:', err);
        return null;
      }
    })();
    return this._musicLoadingPromise;
  }

  _startLoopSource(bufKey, targetNode, rate = 1.0, startAt = null) {
    const buf = this.buffers.get(bufKey);
    if (!this.ctx || !buf || !targetNode) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.playbackRate.value = rate;
    src.connect(targetNode);
    src.start(startAt ?? this.ctx.currentTime + 0.02);
    return src;
  }

  _playSampleOneShot(
    bufKey,
    {
      gain = 0.5,
      rate = 1.0,
      reverb = 0.25,
      destination = null,
      filterHz = null,
      when = null,
    } = {}
  ) {
    if (!this.ctx || this.ctx.state !== 'running') return null;
    const buf = this.buffers.get(bufKey);
    if (!buf) return null;
    const t = when ?? this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.setValueAtTime(clamp(rate, 0.35, 3.0), t);

    let tail = src;
    if (filterHz) {
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(this._safeFreq(filterHz), t);
      tail.connect(lp);
      tail = lp;
    }

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(clamp(gain, 0.001, 1.5), t);
    tail.connect(g);

    const dest = destination || this.sfxBus;
    if (dest) g.connect(dest);
    let rv = null;
    if (!destination && reverb > 0 && this.sfxReverbSend) {
      rv = this.ctx.createGain();
      rv.gain.value = clamp(reverb, 0, 1);
      g.connect(rv);
      rv.connect(this.sfxReverbSend);
    }

    src.onended = () => {
      try {
        src.disconnect();
        if (tail !== src) tail.disconnect();
        g.disconnect();
        if (rv) rv.disconnect();
      } catch {}
    };
    src.start(t);
    return src;
  }

  _playSubThump(when, peakGain = 0.42, startHz = 65, endHz = 28, dur = 0.24) {
    if (!this.ctx || !this.sfxBus) return;
    // Physical body-thump impulse layered underneath recorded metallic crash / explosion samples
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, when);
    osc.frequency.exponentialRampToValueAtTime(endHz, when + dur);
    g.gain.setValueAtTime(peakGain, when);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    osc.connect(g);
    g.connect(this.sfxBus);
    osc.onended = () => {
      try {
        osc.disconnect();
        g.disconnect();
      } catch {}
    };
    osc.start(when);
    osc.stop(when + dur + 0.02);
  }

  setOutputMode(mode) {
    this.outputMode = mode === 'speakers' ? 'speakers' : 'headphones';
    if (!this.ctx || !this.directGain || !this.masterLimiter) return;
    const t = this.ctx.currentTime;
    const isSpk = this.outputMode === 'speakers';
    this.directGain.gain.setTargetAtTime(isSpk ? 0.86 : 1.0, t, 0.04);
    this.directGainR.gain.setTargetAtTime(isSpk ? 0.86 : 1.0, t, 0.04);
    this.crossGain.gain.setTargetAtTime(isSpk ? 0.24 : 0.0, t, 0.04);
    this.crossGainR.gain.setTargetAtTime(isSpk ? 0.24 : 0.0, t, 0.04);
    this.masterLimiter.threshold.setTargetAtTime(isSpk ? -5.0 : -3.0, t, 0.04);
    this.masterLimiter.ratio.setTargetAtTime(isSpk ? 16 : 12, t, 0.04);
  }

  setMuted(m) {
    this.muted = Boolean(m);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.82, this.ctx.currentTime, 0.04);
    }
  }

  setPaused(paused) {
    this.paused = Boolean(paused);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.paused) {
      const zeroNodes = [
        this.engineMasterGain,
        this.driftGain,
        this.surfaceGain,
        this.wallGrindGain,
        this.shieldGain,
        this.ambienceGain,
        this.landmarkGain,
      ];
      for (const node of zeroNodes) {
        if (node?.gain) node.gain.setTargetAtTime(0.0001, t, 0.04);
      }
      for (const em of this.rivalEmitters.values()) {
        if (em?.pa?.gain?.gain) em.pa.gain.gain.setTargetAtTime(0.0001, t, 0.04);
      }
      if (this.musicDuckGain) {
        this.musicDuckGain.gain.setTargetAtTime(AUDIO_CONFIG.PAUSE_MUSIC_DUCK, t, 0.08);
      }
    } else if (this.musicDuckGain) {
      this.musicDuckGain.gain.setTargetAtTime(1.0, t, 0.1);
    }
  }

  setMusicVolume(v01) {
    this.musicVolume = clamp(Number(v01) || 0, 0, 1);
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.04);
    }
  }

  setSfxVolume(v01) {
    this.sfxVolume = clamp(Number(v01) || 0, 0, 1);
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.04);
    }
  }

  setMixBalance(bal01) {
    this.mixBalance = clamp(bal01, 0, 1);
    const sfxLvl = this.mixBalance <= 0.5 ? lerp(0.25, 0.9, this.mixBalance * 2) : lerp(0.9, 1.0, (this.mixBalance - 0.5) * 2);
    const musLvl = this.mixBalance <= 0.5 ? lerp(1.0, 0.72, this.mixBalance * 2) : lerp(0.72, 0.15, (this.mixBalance - 0.5) * 2);
    this.setSfxVolume(sfxLvl);
    this.setMusicVolume(musLvl);
  }

  triggerMusicDuck(duckLevel = 0.36, holdSec = 0.28) {
    if (!this.ctx || !this.musicDuckGain) return;
    const t = this.ctx.currentTime;
    this.musicDuckGain.gain.cancelScheduledValues(t);
    this.musicDuckGain.gain.setTargetAtTime(clamp(duckLevel, 0.18, 1.0), t, 0.025);
    this.musicDuckGain.gain.setTargetAtTime(1.0, t + holdSec, 0.18);
  }

  // -------------------------------------------------------------------------
  // Biome Stereo Convolver Impulse Responses & Spatial Acoustics
  // -------------------------------------------------------------------------
  _buildImpulseBuffer(duration, decayPow, lpAlpha = 0.5, slapDelaySec = 0, slapGain = 0, subBoost = 0) {
    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const len = Math.max(128, Math.floor(sr * duration));
    const buf = ctx.createBuffer(2, len, sr);
    const slapSample = slapDelaySec > 0 ? Math.floor(slapDelaySec * sr) : -1;

    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      let prev = 0;
      let subState = 0;
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, decayPow);
        let s = (Math.random() * 2 - 1) * env;
        if (slapSample > 0 && Math.abs(i - (slapSample + ch * 17)) < 14) {
          s += (Math.random() * 2 - 1) * slapGain;
        }
        prev = prev + lpAlpha * (s - prev);
        subState = subState * 0.992 + s * 0.04;
        data[i] = clamp(prev + subState * subBoost, -1, 1);
      }
    }
    return buf;
  }

  _buildAllStageImpulseResponses() {
    this.stageIRs.set('meroe', this._buildImpulseBuffer(0.55, 2.2, 0.65, 0.048, 0.36, 0.0));
    this.stageIRs.set('serengeti', this._buildImpulseBuffer(0.32, 3.0, 0.45, 0, 0, 0.0));
    this.stageIRs.set('kilimanjaro', this._buildImpulseBuffer(1.1, 1.8, 0.78, 0.085, 0.22, 0.0));
    this.stageIRs.set('victoria', this._buildImpulseBuffer(1.55, 1.65, 0.36, 0, 0, 0.25));
    this.stageIRs.set('caldera', this._buildImpulseBuffer(1.35, 1.5, 0.18, 0.07, 0.18, 0.55));
  }

  _configurePanner(panner, refDist = 6, maxDist = 140, rolloff = 1.35) {
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = refDist;
    panner.maxDistance = maxDist;
    panner.rolloffFactor = rolloff;
    return panner;
  }

  _setPannerPos(panner, pos, t, tc = 0) {
    if (!panner || !pos) return;
    const x = Number.isFinite(pos.x) ? pos.x : 0;
    const y = Number.isFinite(pos.y) ? pos.y : 0;
    const z = Number.isFinite(pos.z) ? pos.z : 0;
    if (panner.positionX) {
      if (tc > 0) {
        panner.positionX.setTargetAtTime(x, t, tc);
        panner.positionY.setTargetAtTime(y, t, tc);
        panner.positionZ.setTargetAtTime(z, t, tc);
      } else {
        panner.positionX.setValueAtTime(x, t);
        panner.positionY.setValueAtTime(y, t);
        panner.positionZ.setValueAtTime(z, t);
      }
    } else if (panner.setPosition) {
      panner.setPosition(x, y, z);
    }
  }

  _initEnvironmentalNodes() {
    const ctx = this.ctx;
    this.ambienceFilter = ctx.createBiquadFilter();
    this.ambienceFilter.type = 'bandpass';
    this.ambienceFilter.frequency.value = 520;
    this.ambienceFilter.Q.value = 1.0;
    this.ambienceGain = ctx.createGain();
    this.ambienceGain.gain.value = 0.0001;
    this.ambienceFilter.connect(this.ambienceGain);
    this.ambienceGain.connect(this.sfxBus);

    this.landmarkFilter = ctx.createBiquadFilter();
    this.landmarkFilter.type = 'lowpass';
    this.landmarkFilter.frequency.value = 1400;
    this.landmarkFilter.Q.value = 1.0;
    this.landmarkGain = ctx.createGain();
    this.landmarkGain.gain.value = 0.0001;
    this.landmarkPanner = this._configurePanner(ctx.createPanner(), 14, 165, 1.15);
    this.landmarkFilter.connect(this.landmarkGain);
    this.landmarkGain.connect(this.landmarkPanner);
    this.landmarkPanner.connect(this.sfxBus);
    this.landmarkPanner.connect(this.sfxReverbSend);

    for (let i = 0; i < 2; i++) {
      const hFilt = ctx.createBiquadFilter();
      hFilt.type = 'bandpass';
      hFilt.frequency.value = 620;
      hFilt.Q.value = 1.4;
      const occFilt = ctx.createBiquadFilter();
      occFilt.type = 'lowpass';
      occFilt.frequency.value = AUDIO_CONFIG.OCCLUSION_OPEN_HZ;
      const hGain = ctx.createGain();
      hGain.gain.value = 0.0001;
      const hPan = this._configurePanner(ctx.createPanner(), 6, 140, 1.35);

      hFilt.connect(occFilt);
      occFilt.connect(hGain);
      hGain.connect(hPan);
      hPan.connect(this.sfxBus);
      hPan.connect(this.sfxReverbSend);
      this.hazardPool.push({ src: null, hFilt, occFilt, hGain, hPan });
    }
  }

  _startEnvironmentalSources() {
    if (!this.ctx) return;
    if (!this.ambienceSrc && this.buffers.has('surface_gravel_ice')) {
      this.ambienceSrc = this._startLoopSource('surface_gravel_ice', this.ambienceFilter, 0.72);
    }
    if (!this.landmarkSrc && this.buffers.has('afterburner_whoosh')) {
      this.landmarkSrc = this._startLoopSource('surface_gravel_ice', this.landmarkFilter, 0.9);
    }
    for (const slot of this.hazardPool) {
      if (!slot.src && this.buffers.has('shield_hum')) {
        slot.src = this._startLoopSource('shield_hum', slot.hFilt, 1.0);
      }
    }
  }

  setStageAcoustics(stage, pts) {
    this.stageTheme = stage?.theme || 'meroe';
    this.pendingStageAcoustics = { stage, pts };
    if (!this.ctx || !this.convolverNode) return;
    const t = this.ctx.currentTime;
    const ir = this.stageIRs.get(this.stageTheme);
    if (ir) this.convolverNode.buffer = ir;

    const wetMap = { meroe: 0.26, serengeti: 0.12, kilimanjaro: 0.34, victoria: 0.42, caldera: 0.4 };
    this.reverbWetGain.gain.setTargetAtTime(wetMap[this.stageTheme] ?? 0.24, t, 0.12);

    if (this.ambienceGain && this.ambienceFilter) {
      if (this.stageTheme === 'serengeti') {
        this.ambienceFilter.frequency.setTargetAtTime(480, t, 0.15);
        this.ambienceGain.gain.setTargetAtTime(0.04, t, 0.2);
      } else if (this.stageTheme === 'kilimanjaro') {
        this.ambienceFilter.frequency.setTargetAtTime(980, t, 0.15);
        this.ambienceGain.gain.setTargetAtTime(0.055, t, 0.2);
      } else {
        this.ambienceGain.gain.setTargetAtTime(0.02, t, 0.2);
      }
    }

    if (this.landmarkPanner && this.landmarkGain && pts && pts.length > 0) {
      if (this.stageTheme === 'victoria') {
        const p = pts[Math.floor(pts.length * 0.34)] || pts[0];
        this.landmarkPanner.positionX.setTargetAtTime(p.x + 14, t, 0.05);
        this.landmarkPanner.positionY.setTargetAtTime(p.y - 4, t, 0.05);
        this.landmarkPanner.positionZ.setTargetAtTime(p.z, t, 0.05);
        this.landmarkFilter.frequency.setTargetAtTime(1600, t, 0.1);
        this.landmarkGain.gain.setTargetAtTime(0.28, t, 0.2);
      } else if (this.stageTheme === 'caldera') {
        const p = pts[Math.floor(pts.length * 0.5)] || pts[0];
        this.landmarkPanner.positionX.setTargetAtTime(p.x, t, 0.05);
        this.landmarkPanner.positionY.setTargetAtTime(-6.5, t, 0.05);
        this.landmarkPanner.positionZ.setTargetAtTime(p.z, t, 0.05);
        this.landmarkFilter.frequency.setTargetAtTime(220, t, 0.1);
        this.landmarkGain.gain.setTargetAtTime(0.3, t, 0.2);
      } else {
        this.landmarkGain.gain.setTargetAtTime(0.0001, t, 0.15);
      }
    }
  }

  syncListenerToCamera(camObj) {
    if (!this.ctx || this.ctx.state !== 'running' || !camObj) return;
    const l = this.ctx.listener;
    const t = this.ctx.currentTime;
    camObj.getWorldPosition(_v1);
    camObj.getWorldQuaternion(_q1);
    _v2.set(0, 0, -1).applyQuaternion(_q1).normalize();
    _v3.set(0, 1, 0).applyQuaternion(_q1).normalize();
    if (l.positionX) {
      l.positionX.setTargetAtTime(_v1.x, t, 0.012);
      l.positionY.setTargetAtTime(_v1.y, t, 0.012);
      l.positionZ.setTargetAtTime(_v1.z, t, 0.012);
      l.forwardX.setTargetAtTime(_v2.x, t, 0.012);
      l.forwardY.setTargetAtTime(_v2.y, t, 0.012);
      l.forwardZ.setTargetAtTime(_v2.z, t, 0.012);
      l.upX.setTargetAtTime(_v3.x, t, 0.012);
      l.upY.setTargetAtTime(_v3.y, t, 0.012);
      l.upZ.setTargetAtTime(_v3.z, t, 0.012);
    } else if (l.setPosition) {
      l.setPosition(_v1.x, _v1.y, _v1.z);
      l.setOrientation(_v2.x, _v2.y, _v2.z, _v3.x, _v3.y, _v3.z);
    }
  }

  computeSplineOcclusion(fromPos, fromSegIdx, toPos, toSegIdx) {
    const trackPts = worldState.trackPts;
    if (!trackPts || trackPts.length === 0 || fromSegIdx === undefined || toSegIdx === undefined) return 0;
    const N = TRACK_SAMPLES;
    let diff = (toSegIdx - fromSegIdx + N) % N;
    if (diff > N * 0.5) diff -= N;
    const steps = Math.min(6, Math.abs(diff));
    if (steps <= 1) return 0;

    let maxRidge = 0;
    let maxBend = 0;
    const dirX = toPos.x - fromPos.x;
    const dirZ = toPos.z - fromPos.z;
    const chordLen = Math.hypot(dirX, dirZ);

    for (let s = 1; s < steps; s++) {
      const frac = s / steps;
      const idx = (Math.round(fromSegIdx + diff * frac) + N) % N;
      const mp = trackPts[idx];
      const losY = lerp(fromPos.y + 1.1, toPos.y + 0.8, frac);
      const ridge = mp.y - losY;
      if (ridge > maxRidge) maxRidge = ridge;

      if (chordLen > 24) {
        const relX = mp.x - fromPos.x;
        const relZ = mp.z - fromPos.z;
        const perp = Math.abs(relX * dirZ - relZ * dirX) / chordLen;
        if (perp > maxBend) maxBend = perp;
      }
    }

    const ridgeOcc = maxRidge > 1.8 ? clamp((maxRidge - 1.8) / 4.2, 0, 1) : 0;
    const isWalledStage = this.stageTheme !== 'serengeti';
    const wallOcc = isWalledStage && maxBend > 15 ? clamp((maxBend - 15) / 18, 0, 1) : 0;
    return clamp(Math.max(ridgeOcc, wallOcc), 0, 1);
  }

  cleanupSpatialNode(entity) {
    if (!entity?.audio) return;
    try {
      entity.audio.src?.stop?.();
      entity.audio.gain?.disconnect?.();
      entity.audio.panner?.disconnect?.();
    } catch {}
    entity.audio = null;
  }

  syncSpatialCombatAudio(activeProjectiles, activeEmps, stageHazards, player, isRacing, nowMs) {
    if (this.paused || !this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const pVx = Math.sin(player.heading) * player.speed;
    const pVz = Math.cos(player.heading) * player.speed;
    let occludedCount = 0;
    let activeSpatial = 0;
    const trackPts = worldState.trackPts;

    for (const pr of activeProjectiles) {
      if (!pr.audio) {
        const bufKey = pr.kind === 'spear' ? 'missile_flyby' : 'shield_hum';
        const buf = this.buffers.get(bufKey);
        if (!buf) continue;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.playbackRate.value = pr.kind === 'spear' ? 1.05 : 1.35;
        const occFilt = ctx.createBiquadFilter();
        occFilt.type = 'lowpass';
        occFilt.frequency.value = AUDIO_CONFIG.OCCLUSION_OPEN_HZ;
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        const panner = this._configurePanner(ctx.createPanner(), 6, 140, 1.35);
        src.connect(occFilt);
        occFilt.connect(gain);
        gain.connect(panner);
        panner.connect(this.sfxBus);
        if (this.sfxReverbSend) panner.connect(this.sfxReverbSend);
        src.start(t);
        pr.audio = { src, occFilt, gain, panner };
      }

      activeSpatial++;
      const au = pr.audio;
      const pos = pr.mesh.position;
      au.panner.positionX.setTargetAtTime(pos.x, t, 0.02);
      au.panner.positionY.setTargetAtTime(pos.y, t, 0.02);
      au.panner.positionZ.setTargetAtTime(pos.z, t, 0.02);

      _v3.subVectors(pos, player.pos);
      const dist = Math.max(0.2, _v3.length());
      _v3.divideScalar(dist);
      const vRel = (pr.vel.x - pVx) * _v3.x + (pr.vel.z - pVz) * _v3.z;
      const doppler = clamp(343 / (343 + vRel), 0.78, 1.25);

      const occ = this.computeSplineOcclusion(player.pos, player.segIdx, pos, pr.segIdx);
      if (occ > 0.35) occludedCount++;
      au.occFilt.frequency.setTargetAtTime(
        this._safeFreq(lerp(AUDIO_CONFIG.OCCLUSION_OPEN_HZ, AUDIO_CONFIG.OCCLUSION_BLOCKED_HZ, occ)),
        t,
        0.06
      );

      if (pr.kind === 'spear') {
        const isInbound = pr.target === player || (vRel < -6 && dist < 85);
        const rate = (isInbound ? 1.12 : 0.95) * doppler;
        au.src.playbackRate.setTargetAtTime(clamp(rate, 0.65, 1.75), t, 0.03);
        const gVal = isRacing ? (isInbound ? 0.38 : 0.18) * lerp(1.0, 0.5, occ) : 0.0001;
        au.gain.gain.setTargetAtTime(this._safeGain(gVal), t, 0.03);

        // Directional 3D HRTF Missile Lock-On Warning Pulse routed directly through missile's 3D PannerNode
        if (isRacing && pr.target === player && dist < 48) {
          const intervalMs = lerp(115, 420, clamp((dist - 8) / 40, 0, 1));
          if (!this._lastThreatBeepAt || nowMs - this._lastThreatBeepAt >= intervalMs) {
            this._lastThreatBeepAt = nowMs;
            this._playSampleOneShot('ui_click', {
              gain: lerp(0.55, 0.26, clamp((dist - 8) / 40, 0, 1)),
              rate: lerp(1.72, 1.32, clamp((dist - 8) / 40, 0, 1)),
              destination: au.panner,
              when: t,
            });
          }
        }
      } else {
        au.src.playbackRate.setTargetAtTime(clamp(1.35 * doppler, 0.75, 1.9), t, 0.03);
        const gVal = isRacing ? 0.22 * lerp(1.0, 0.5, occ) : 0.0001;
        au.gain.gain.setTargetAtTime(this._safeGain(gVal), t, 0.04);
      }
    }

    for (const em of activeEmps) {
      if (!em.audio) {
        const buf = this.buffers.get('shield_hum');
        if (!buf) continue;
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.playbackRate.value = 0.72;
        const occFilt = ctx.createBiquadFilter();
        occFilt.type = 'lowpass';
        occFilt.frequency.value = AUDIO_CONFIG.OCCLUSION_OPEN_HZ;
        const gain = ctx.createGain();
        gain.gain.value = 0.0001;
        const panner = this._configurePanner(ctx.createPanner(), 6, 140, 1.35);
        src.connect(occFilt);
        occFilt.connect(gain);
        gain.connect(panner);
        panner.connect(this.sfxBus);
        src.start(t);
        em.audio = { src, occFilt, gain, panner };
      }
      activeSpatial++;
      const au = em.audio;
      const pos = em.mesh.position;
      au.panner.positionX.setTargetAtTime(pos.x, t, 0.03);
      au.panner.positionY.setTargetAtTime(pos.y, t, 0.03);
      au.panner.positionZ.setTargetAtTime(pos.z, t, 0.03);
      au.gain.gain.setTargetAtTime(isRacing ? 0.16 : 0.0001, t, 0.05);
    }

    let activeHazardCount = 0;
    for (const h of stageHazards) {
      if (h.disruptedTimer > 0) continue;
      if (h.type === 'laser' && h.activeSide === 0) continue;
      if ((h.type === 'geyser' || h.type === 'fissure') && !h.isActive) continue;
      const hPos = h.pos || h.groundPos || (h.segIdx !== undefined ? trackPts[h.segIdx] : null);
      if (!hPos) continue;
      const dSq = hPos.distanceToSquared(player.pos);
      if (dSq >= 12100) continue;
      const candidate =
        hazardAudioCandidates[activeHazardCount] ||
        (hazardAudioCandidates[activeHazardCount] = { h: null, hPos: null, dSq: 0 });
      candidate.h = h;
      candidate.hPos = hPos;
      candidate.dSq = dSq;
      activeHazardCount++;
    }
    for (let i = activeHazardCount; i < hazardAudioCandidates.length; i++) {
      hazardAudioCandidates[i].h = null;
      hazardAudioCandidates[i].hPos = null;
    }
    for (let i = 1; i < activeHazardCount; i++) {
      const candidate = hazardAudioCandidates[i];
      let insertionIndex = i - 1;
      while (insertionIndex >= 0 && hazardAudioCandidates[insertionIndex].dSq > candidate.dSq) {
        hazardAudioCandidates[insertionIndex + 1] = hazardAudioCandidates[insertionIndex];
        insertionIndex--;
      }
      hazardAudioCandidates[insertionIndex + 1] = candidate;
    }

    for (let i = 0; i < this.hazardPool.length; i++) {
      const slot = this.hazardPool[i];
      const item = i < activeHazardCount ? hazardAudioCandidates[i] : null;
      if (!item || !isRacing) {
        slot.hGain.gain.setTargetAtTime(0.0001, t, 0.08);
        continue;
      }
      activeSpatial++;
      const { h, hPos } = item;
      slot.hPan.positionX.setTargetAtTime(hPos.x, t, 0.03);
      slot.hPan.positionY.setTargetAtTime(hPos.y, t, 0.03);
      slot.hPan.positionZ.setTargetAtTime(hPos.z, t, 0.03);

      const occ = this.computeSplineOcclusion(
        player.pos,
        player.segIdx,
        hPos,
        h.segIdx ?? Math.floor((h.baseU || 0) * TRACK_SAMPLES)
      );
      if (occ > 0.35) occludedCount++;
      slot.occFilt.frequency.setTargetAtTime(
        this._safeFreq(lerp(AUDIO_CONFIG.OCCLUSION_OPEN_HZ, AUDIO_CONFIG.OCCLUSION_BLOCKED_HZ, occ)),
        t,
        0.06
      );

      const filtHz = h.type === 'laser' ? 1700 : h.type === 'geyser' ? 1200 : h.type === 'dustDevil' ? 680 : 480;
      const rate = h.type === 'laser' ? 1.3 : h.type === 'geyser' ? 1.1 : 0.78;
      if (slot.src?.playbackRate) slot.src.playbackRate.setTargetAtTime(rate, t, 0.05);
      slot.hFilt.frequency.setTargetAtTime(filtHz, t, 0.05);
      slot.hGain.gain.setTargetAtTime(this._safeGain(0.22 * lerp(1.0, 0.5, occ)), t, 0.06);
    }

    this.lastOccMetrics.occludedCount = occludedCount;
    this.lastOccMetrics.activeSpatial = activeSpatial;
  }

  // -------------------------------------------------------------------------
  // 3-Band Sample-Crossfading Engine, Drift, Surface, Wall-Grind & Aegis
  // -------------------------------------------------------------------------
  _initEngineNodes() {
    const ctx = this.ctx;

    this.bandIdleGain = ctx.createGain();
    this.bandIdleGain.gain.value = 0.0001;
    this.bandMidGain = ctx.createGain();
    this.bandMidGain.gain.value = 0.0001;
    this.bandHighGain = ctx.createGain();
    this.bandHighGain.gain.value = 0.0001;

    this.engineSumGain = ctx.createGain();
    this.engineSumGain.gain.value = 1.0;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.softClipCurve;
    shaper.oversample = '2x';

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 380;
    this.engineFilter.Q.value = 1.0;

    this.engineMasterGain = ctx.createGain();
    this.engineMasterGain.gain.value = 0.0001;

    this.bandIdleGain.connect(this.engineSumGain);
    this.bandMidGain.connect(this.engineSumGain);
    this.bandHighGain.connect(this.engineSumGain);
    this.engineSumGain.connect(shaper);
    shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineMasterGain);
    this.engineMasterGain.connect(this.sfxBus);
    if (this.sfxReverbSend) this.engineMasterGain.connect(this.sfxReverbSend);

    // Drift Tire/Plasma Skid Loop
    this.driftFilter = ctx.createBiquadFilter();
    this.driftFilter.type = 'bandpass';
    this.driftFilter.frequency.value = 1900;
    this.driftFilter.Q.value = 1.3;
    this.driftGain = ctx.createGain();
    this.driftGain.gain.value = 0.0001;
    this.driftFilter.connect(this.driftGain);
    this.driftGain.connect(this.sfxBus);
    if (this.sfxReverbSend) this.driftGain.connect(this.sfxReverbSend);

    // Track Surface Gravel / Ice Texture Loop
    this.surfaceFilter = ctx.createBiquadFilter();
    this.surfaceFilter.type = 'lowpass';
    this.surfaceFilter.frequency.value = 2600;
    this.surfaceGain = ctx.createGain();
    this.surfaceGain.gain.value = 0.0001;
    this.surfaceFilter.connect(this.surfaceGain);
    this.surfaceGain.connect(this.sfxBus);

    // Continuous Metallic Wall-Grind Loop
    this.wallGrindFilter = ctx.createBiquadFilter();
    this.wallGrindFilter.type = 'bandpass';
    this.wallGrindFilter.frequency.value = 2100;
    this.wallGrindFilter.Q.value = 1.2;
    this.wallGrindGain = ctx.createGain();
    this.wallGrindGain.gain.value = 0.0001;
    this.wallGrindFilter.connect(this.wallGrindGain);
    this.wallGrindGain.connect(this.sfxBus);
    if (this.sfxReverbSend) this.wallGrindGain.connect(this.sfxReverbSend);

    // Aegis Energy Shield Loop
    this.shieldGain = ctx.createGain();
    this.shieldGain.gain.value = 0.0001;
    this.shieldGain.connect(this.sfxBus);
    if (this.sfxReverbSend) this.shieldGain.connect(this.sfxReverbSend);
  }

  _startEngineLoopSources() {
    if (!this.ctx || this.engineSourcesStarted) return;
    if (!this.buffers.has('engine_idle') || !this.buffers.has('engine_mid') || !this.buffers.has('engine_high')) {
      return;
    }
    const t0 = this.ctx.currentTime + 0.03;
    this.engineIdleSrc = this._startLoopSource('engine_idle', this.bandIdleGain, 0.85, t0);
    this.engineMidSrc = this._startLoopSource('engine_mid', this.bandMidGain, 0.9, t0);
    this.engineHighSrc = this._startLoopSource('engine_high', this.bandHighGain, 0.95, t0);

    if (this.buffers.has('drift_screech')) {
      this.driftSrc = this._startLoopSource('drift_screech', this.driftFilter, 1.0, t0);
    }
    if (this.buffers.has('surface_gravel_ice')) {
      this.surfaceSrc = this._startLoopSource('surface_gravel_ice', this.surfaceFilter, 1.0, t0);
    }
    if (this.buffers.has('wall_grind')) {
      this.wallGrindSrc = this._startLoopSource('wall_grind', this.wallGrindFilter, 1.0, t0);
    }
    if (this.buffers.has('shield_hum')) {
      this.shieldSrc = this._startLoopSource('shield_hum', this.shieldGain, 1.0, t0);
    }
    this.engineSourcesStarted = true;
  }

  // -------------------------------------------------------------------------
  // Gameplay-Only Single-Track Gapless Race Music (./audio/music1.mp3)
  // -------------------------------------------------------------------------
  _initMusicNodes() {
    const ctx = this.ctx;
    this.musicTrackGain = ctx.createGain();
    this.musicTrackGain.gain.value = 1.0;
    this.musicTrackGain.connect(this.musicBus);
  }

  _disposeMusicSource(src, gainNode) {
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {}
      try {
        src.disconnect();
      } catch {}
    }
    if (gainNode) {
      try {
        gainNode.disconnect();
      } catch {}
    }
  }

  _stopActiveMusicSource(fadeSec = 0.16) {
    const src = this.musicSource;
    const gainNode = this.musicSourceGain;
    this.musicSource = null;
    this.musicSourceGain = null;
    if (!src || !gainNode) return;

    if (!this.ctx || this.ctx.state !== 'running' || fadeSec <= 0.01) {
      this._disposeMusicSource(src, gainNode);
      return;
    }

    const t = this.ctx.currentTime;
    try {
      gainNode.gain.cancelScheduledValues(t);
      gainNode.gain.setValueAtTime(Math.max(0.0001, gainNode.gain.value), t);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, t + fadeSec);
      src.onended = () => {
        try {
          src.disconnect();
        } catch {}
        try {
          gainNode.disconnect();
        } catch {}
      };
      src.stop(t + fadeSec + 0.02);
    } catch {
      this._disposeMusicSource(src, gainNode);
    }
  }

  _spawnMusicSource() {
    if (!this.ctx || !this.musicBuffer || !this.musicTrackGain) return;
    // Guarantee zero overlapping instances before spawning
    if (this.musicSource) {
      this._stopActiveMusicSource(0.04);
    }

    const ctx = this.ctx;
    const buf = this.musicBuffer;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const dur = buf.duration;
    let startOffset = 0;
    if (dur > MUSIC_LOOP_TRIM_START + MUSIC_LOOP_TRIM_END + 0.1) {
      src.loopStart = MUSIC_LOOP_TRIM_START;
      src.loopEnd = Math.max(MUSIC_LOOP_TRIM_START + 0.1, dur - MUSIC_LOOP_TRIM_END);
      startOffset = MUSIC_LOOP_TRIM_START;
    }

    const srcGain = ctx.createGain();
    const t = ctx.currentTime;
    srcGain.gain.setValueAtTime(0.0001, t);
    srcGain.gain.linearRampToValueAtTime(1.0, t + 0.08);

    src.connect(srcGain);
    srcGain.connect(this.musicTrackGain);
    src.onended = () => {
      if (this.musicSource === src) {
        this.musicSource = null;
        this.musicSourceGain = null;
      }
      try {
        src.disconnect();
      } catch {}
      try {
        srcGain.disconnect();
      } catch {}
    };

    this.musicSource = src;
    this.musicSourceGain = srcGain;
    src.start(t, startOffset);
  }

  /**
   * Start `music1.mp3` for active race gameplay.
   * @param {object} [opts]
   * @param {boolean} [opts.restart=false] - Force-restart track from the beginning without overlap.
   */
  startRaceMusic({ restart = false } = {}) {
    this.musicShouldPlay = true;
    if (!this.ctx) return;
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    if (!this.musicBuffer) {
      this._loadMusicTrack();
      return;
    }
    if (this.musicSource) {
      if (!restart) return;
      this._stopActiveMusicSource(0.05);
    }
    this._spawnMusicSource();
  }

  /**
   * Fade out, stop, and disconnect the active race `AudioBufferSourceNode`.
   * @param {number} [fadeSec=0.18]
   */
  stopRaceMusic(fadeSec = 0.18) {
    this.musicShouldPlay = false;
    if (this.musicSource) {
      this._stopActiveMusicSource(fadeSec);
    }
  }

  detachRivalAudio() {
    for (const { pa } of this.rivalEmitters.values()) {
      try {
        if (pa.isPlaying) pa.stop();
        pa.parent?.remove(pa);
        pa.disconnect();
      } catch {}
    }
    this.rivalEmitters.clear();
  }

  attachRivalAudio(racers) {
    const buf = this.buffers.get('engine_mid');
    if (!this.ctx || this.ctx.state !== 'running' || !this.listener || !buf) return;
    for (const r of racers) {
      if (r.def.isPlayer || this.rivalEmitters.has(r.def.id)) continue;
      try {
        const pa = new THREE.PositionalAudio(this.listener);
        pa.setBuffer(buf);
        pa.setLoop(true);
        pa.setRefDistance(6);
        pa.setDistanceModel('inverse');
        pa.setRolloffFactor(1.35);
        pa.setMaxDistance(140);
        pa.panner.panningModel = 'HRTF';

        const occFilter = this.ctx.createBiquadFilter();
        occFilter.type = 'lowpass';
        occFilter.frequency.value = AUDIO_CONFIG.OCCLUSION_OPEN_HZ;
        occFilter.Q.value = 0.8;
        pa.setFilter(occFilter);

        pa.setVolume(0.02);
        r.mesh.add(pa);
        pa.play();
        if (this.sfxReverbSend) {
          try { pa.panner.connect(this.sfxReverbSend); } catch {}
        }
        const basePitch = r.def.id === 'zuri' ? 1.08 : r.def.id === 'kwame' ? 0.92 : 1.15;
        this.rivalEmitters.set(r.def.id, { pa, occFilter, basePitch });
      } catch {}
    }
  }

  updateRivalAudio(racers, player, isRacing) {
    if (this.paused || !this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const pVx = Math.sin(player.heading) * player.speed;
    const pVz = Math.cos(player.heading) * player.speed;

    for (const r of racers) {
      if (r.def.isPlayer) continue;
      const em = this.rivalEmitters.get(r.def.id);
      if (!em) continue;
      const { pa, occFilter, basePitch } = em;

      _v3.subVectors(r.pos, player.pos);
      const dist = _v3.length();
      let doppler = 1.0;
      if (dist > 0.2) {
        _v3.divideScalar(dist);
        const rVx = Math.sin(r.heading) * r.speed;
        const rVz = Math.cos(r.heading) * r.speed;
        const vRel = (rVx - pVx) * _v3.x + (rVz - pVz) * _v3.z;
        doppler = clamp(343 / (343 + vRel), 0.82, 1.18);
      }

      const occ = this.computeSplineOcclusion(player.pos, player.segIdx, r.pos, r.segIdx);
      if (occFilter) {
        occFilter.frequency.setTargetAtTime(
          this._safeFreq(lerp(AUDIO_CONFIG.OCCLUSION_OPEN_HZ, AUDIO_CONFIG.OCCLUSION_BLOCKED_HZ, occ)),
          t,
          0.07
        );
      }

      const speedNorm = clamp(Math.abs(r.speed) / 52, 0, 1.35);
      const targetRate = clamp(basePitch * (0.78 + speedNorm * 0.56) * doppler, 0.65, 1.85);
      if (pa.source && pa.source.playbackRate) {
        pa.source.playbackRate.setTargetAtTime(targetRate, t, 0.05);
      }
      const occGainScale = lerp(1.0, 0.5, occ);
      const targetVol = isRacing ? (0.16 + speedNorm * 0.16) * occGainScale : 0.015;
      pa.gain.gain.setTargetAtTime(this._safeGain(targetVol), t, 0.08);
    }
  }

  updateSkiffAudio({
    speedNorm = 0,
    accelNorm = 0,
    throttle = 0,
    isRacing = false,
    isBoosting = false,
    isDrifting = false,
    driftCharge = 0,
    driftSlip = 0,
    surfaceZone = 'normal',
    isWet = false,
  } = {}) {
    if (this.paused || !this.ctx || this.ctx.state !== 'running' || !this.engineMasterGain) return;
    const t = this.ctx.currentTime;
    if (this.blowoffCooldown > 0) this.blowoffCooldown -= 0.016;

    const sn = clamp(speedNorm, 0, 1.35);
    const rpm = clamp(sn * 0.78 + (throttle > 0.1 ? 0.16 : 0) + (isBoosting ? 0.24 : 0), 0, 1);

    // 3-Band RPM Sample Crossfading (Idle -> Mid Turbine -> High Turbine)
    const idleW = Math.pow(1 - clamp(rpm / 0.52, 0, 1), 1.25);
    const midW = Math.sin(clamp((rpm - 0.1) / 0.85, 0, 1) * Math.PI);
    const highW = Math.pow(clamp((rpm - 0.42) / 0.58, 0, 1), 1.25);

    const idleRate = lerp(0.78, 1.18, clamp(rpm * 1.6, 0, 1));
    const midRate = lerp(0.8, 1.36, rpm);
    const highRate = lerp(0.84, 1.45, clamp((rpm - 0.3) / 0.7, 0, 1));

    const engineAudible = isRacing ? lerp(0.24, 0.52, rpm) : 0.08;
    const filterHz = isRacing
      ? lerp(
          AUDIO_CONFIG.ENGINE_LPF_IDLE_HZ,
          AUDIO_CONFIG.ENGINE_LPF_FULL_HZ,
          Math.pow(clamp(rpm + throttle * 0.15, 0, 1), 1.15)
        )
      : 420;

    this.bandIdleGain.gain.setTargetAtTime(this._safeGain(idleW * 0.85), t, 0.05);
    this.bandMidGain.gain.setTargetAtTime(this._safeGain(midW * 0.92), t, 0.05);
    this.bandHighGain.gain.setTargetAtTime(this._safeGain(highW * 0.85), t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(this._safeFreq(filterHz), t, 0.06);
    this.engineMasterGain.gain.setTargetAtTime(this._safeGain(engineAudible), t, 0.06);

    if (this.engineIdleSrc) this.engineIdleSrc.playbackRate.setTargetAtTime(idleRate, t, 0.05);
    if (this.engineMidSrc) this.engineMidSrc.playbackRate.setTargetAtTime(midRate, t, 0.05);
    if (this.engineHighSrc) this.engineHighSrc.playbackRate.setTargetAtTime(highRate, t, 0.05);

    // Throttle-lift turbine blow-off flutter
    if (isRacing && this.prevThrottle > 0.55 && throttle < 0.2 && speedNorm > 0.45 && this.blowoffCooldown <= 0) {
      this.blowoffCooldown = 0.55;
      this._playSampleOneShot('afterburner_whoosh', {
        gain: 0.16,
        rate: 1.45,
        filterHz: 2400,
        reverb: 0.22,
      });
    }
    this.prevThrottle = throttle;

    // Pneumatic afterburner ignition punch when boost starts
    if (isRacing && isBoosting && !this.prevBoosting) {
      this._playSampleOneShot('afterburner_whoosh', { gain: 0.34, rate: 1.05, reverb: 0.3 });
    }
    this.prevBoosting = Boolean(isBoosting);

    // Real recorded Drift / Skid friction loop scaled by slip angle
    if (isDrifting && isRacing && speedNorm > 0.18) {
      const slip = clamp(driftSlip, 0.25, 1.0);
      const chargeBoost = clamp(driftCharge / PHYSICS_CONFIG.DRIFT_STAGE_2_SEC, 0, 1);
      this.driftFilter.frequency.setTargetAtTime(this._safeFreq(lerp(1300, 3400, slip)), t, 0.05);
      if (this.driftSrc) {
        this.driftSrc.playbackRate.setTargetAtTime(lerp(0.88, 1.24, slip * 0.6 + chargeBoost * 0.4), t, 0.05);
      }
      this.driftGain.gain.setTargetAtTime(this._safeGain(lerp(0.14, 0.42, slip)), t, 0.04);
    } else {
      this.driftGain.gain.setTargetAtTime(0.0001, t, 0.06);
    }

    // Track Surface Gravel / Ice / Wet Spray Texture Loop
    const onRoughSurface = isRacing && speedNorm > 0.12 && (surfaceZone === 'ice' || surfaceZone === 'shortcut' || isWet);
    if (onRoughSurface) {
      const freq = surfaceZone === 'ice' ? 4200 : isWet ? 3100 : 1550;
      const lvl = clamp(speedNorm * 0.22, 0.03, 0.26);
      this.surfaceFilter.frequency.setTargetAtTime(this._safeFreq(freq), t, 0.08);
      if (this.surfaceSrc) this.surfaceSrc.playbackRate.setTargetAtTime(lerp(0.75, 1.35, sn), t, 0.06);
      this.surfaceGain.gain.setTargetAtTime(this._safeGain(lvl), t, 0.08);
    } else {
      this.surfaceGain.gain.setTargetAtTime(0.0001, t, 0.08);
    }
  }

  updateWallScrape(isScraping, speedNorm = 0) {
    if (this.paused || !this.ctx || !this.wallGrindGain) return;
    const t = this.ctx.currentTime;
    const active = isScraping && speedNorm > 0.08;
    const targetVol = active ? 0.12 + clamp(speedNorm, 0, 1.2) * 0.34 : 0.0001;
    if (this.wallGrindSrc && active) {
      this.wallGrindSrc.playbackRate.setTargetAtTime(lerp(0.85, 1.32, clamp(speedNorm, 0, 1)), t, 0.04);
    }
    this.wallGrindGain.gain.setTargetAtTime(this._safeGain(targetVol), t, 0.04);
  }

  updateAegisHum(isActive) {
    if (this.paused || !this.ctx || !this.shieldGain) return;
    const t = this.ctx.currentTime;
    this.shieldGain.gain.setTargetAtTime(isActive ? 0.28 : 0.0001, t, 0.07);
  }

  playImpactFoley(worldPos, impactSpeed = 28, isWall = true) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const imp = clamp(impactSpeed / 52, 0.15, 1.0);
    const isHeavy = impactSpeed >= 28;
    const bufKey = isHeavy ? 'crash_heavy' : 'crash_light';
    const rate = lerp(0.9, 1.12, Math.random());

    let dest = this.sfxBus;
    let panner = null;
    if (worldPos) {
      panner = this._configurePanner(ctx.createPanner(), 5, 130, 1.3);
      this._setPannerPos(panner, worldPos, t);
      panner.connect(this.sfxBus);
      if (this.sfxReverbSend) panner.connect(this.sfxReverbSend);
      dest = panner;
    }

    const src = this._playSampleOneShot(bufKey, {
      gain: isHeavy ? lerp(0.45, 0.92, imp) : lerp(0.28, 0.62, imp),
      rate: isWall ? rate : rate * 0.94,
      destination: dest,
      reverb: 0.32,
      when: t,
    });
    if (src && panner) {
      const prevEnd = src.onended;
      src.onended = (ev) => {
        prevEnd?.(ev);
        try { panner.disconnect(); } catch {}
      };
    }

    // Sub-bass chest impulse & music compression ducking on hard collisions
    if (imp > 0.35) {
      this._playSubThump(t, lerp(0.18, 0.52, imp), 65, 28, isHeavy ? 0.28 : 0.18);
      if (imp > 0.52) this.triggerMusicDuck(0.32, 0.32);
    }
  }

  updateSoundtrack(_dt, isRaceGameplay) {
    if (isRaceGameplay) {
      if (!this.musicShouldPlay || (!this.musicSource && this.musicBuffer && this.ctx?.state === 'running')) {
        this.startRaceMusic({ restart: false });
      }
    } else if (this.musicShouldPlay || this.musicSource) {
      this.stopRaceMusic(0.18);
    }
  }

  // -------------------------------------------------------------------------
  // Modern Console-Grade Weapon, UI & Event Sample Triggers (Zero Bleeps!)
  // -------------------------------------------------------------------------
  playCountdownBeep(isGo = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('countdown_horn', {
      gain: isGo ? 0.72 : 0.44,
      rate: isGo ? 1.26 : 0.94,
      reverb: 0.35,
    });
    if (isGo) {
      this._playSampleOneShot('afterburner_whoosh', { gain: 0.28, rate: 1.1, reverb: 0.25 });
      this._playSubThump(this.ctx.currentTime, 0.32, 65, 32, 0.24);
    }
  }

  playRouletteTick(final = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('ui_click', {
      gain: final ? 0.42 : 0.22,
      rate: final ? 1.35 : 0.95 + Math.random() * 0.25,
      reverb: 0.15,
    });
  }

  playSonicOrbPew() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('weapon_shot', { gain: 0.45, rate: 1.38, reverb: 0.25 });
    this._playSampleOneShot('ui_click', { gain: 0.24, rate: 1.45, reverb: 0.2 });
  }

  playOrbRicochet(worldPos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const pan = this._configurePanner(this.ctx.createPanner(), 6, 130, 1.35);
    if (worldPos) {
      this._setPannerPos(pan, worldPos, t);
    }
    pan.connect(this.sfxBus);
    if (this.sfxReverbSend) pan.connect(this.sfxReverbSend);
    const src = this._playSampleOneShot('crash_light', {
      gain: 0.48,
      rate: 1.28 + Math.random() * 0.24,
      destination: pan,
      when: t,
    });
    if (src) {
      const prevEnd = src.onended;
      src.onended = (ev) => {
        prevEnd?.(ev);
        try { pan.disconnect(); } catch {}
      };
    }
  }

  playSunSpearLock() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('weapon_shot', { gain: 0.62, rate: 1.0, reverb: 0.3 });
    this._playSampleOneShot('ui_click', { gain: 0.28, rate: 1.5, reverb: 0.15 });
  }

  playBoostWhoosh() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('afterburner_whoosh', { gain: 0.56, rate: 1.04, reverb: 0.28 });
    this.triggerMusicDuck(0.55, 0.25);
  }

  playEmpDrop() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('crash_light', { gain: 0.42, rate: 0.65, filterHz: 950, reverb: 0.3 });
    this._playSubThump(this.ctx.currentTime, 0.34, 65, 28, 0.22);
  }

  playExplosionThud(worldPos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    let dest = this.sfxBus;
    let pan = null;
    if (worldPos) {
      pan = this._configurePanner(this.ctx.createPanner(), 8, 150, 1.25);
      this._setPannerPos(pan, worldPos, t);
      pan.connect(this.sfxBus);
      if (this.sfxReverbSend) pan.connect(this.sfxReverbSend);
      dest = pan;
    }
    const src = this._playSampleOneShot('explosion_boom', {
      gain: 0.82,
      rate: 0.92 + Math.random() * 0.14,
      destination: dest,
      when: t,
    });
    if (src && pan) {
      const prevEnd = src.onended;
      src.onended = (ev) => {
        prevEnd?.(ev);
        try { pan.disconnect(); } catch {}
      };
    }
    this._playSubThump(t, 0.54, 65, 26, 0.34);
    this.triggerMusicDuck(0.28, 0.38);
  }

  playGliderDeploy() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('afterburner_whoosh', { gain: 0.48, rate: 1.28, reverb: 0.35 });
    this._playSampleOneShot('ui_click', { gain: 0.3, rate: 0.85, reverb: 0.2 });
  }

  playGeyserLaunch() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('afterburner_whoosh', { gain: 0.55, rate: 0.88, reverb: 0.4 });
    this._playSampleOneShot('surface_gravel_ice', { gain: 0.35, rate: 1.2, reverb: 0.4 });
    this._playSubThump(this.ctx.currentTime, 0.38, 65, 30, 0.25);
  }

  playArchWhoosh(speedNorm = 0.8) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const sn = clamp(speedNorm, 0.35, 1.35);
    this._playSampleOneShot('afterburner_whoosh', {
      gain: 0.2 * sn,
      rate: 1.35 + sn * 0.25,
      filterHz: 3200,
      reverb: 0.24,
    });
  }

  playYokeLock(locked = true) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('ui_click', {
      gain: 0.34,
      rate: locked ? 1.15 : 0.78,
      reverb: 0.1,
    });
  }

  playThrottleDetent(level = 1) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('ui_click', {
      gain: 0.32,
      rate: level === 2 ? 1.32 : level === 1 ? 1.05 : 0.82,
      reverb: 0.1,
    });
  }

  playTargetLockChime() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this._playSampleOneShot('ui_click', { gain: 0.32, rate: 1.22, reverb: 0.2, when: t });
    this._playSampleOneShot('ui_click', { gain: 0.36, rate: 1.52, reverb: 0.22, when: t + 0.065 });
  }

  playButtonChime(freq = 660) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('ui_click', {
      gain: 0.38,
      rate: clamp(freq / 660, 0.72, 1.55),
      reverb: 0.14,
    });
  }

  playHangarDoorOpen() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSubThump(this.ctx.currentTime, 0.45, 58, 24, 0.55);
    this._playSampleOneShot('afterburner_whoosh', {
      gain: 0.34,
      rate: 0.62,
      filterHz: 950,
      reverb: 0.45,
    });
  }

  playTutorialGateChime(stepIdx = 0) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this._playSampleOneShot('ui_click', {
      gain: 0.42,
      rate: clamp(1.05 + stepIdx * 0.14, 0.85, 1.55),
      reverb: 0.32,
    });
    this._playSampleOneShot('countdown_horn', {
      gain: 0.18,
      rate: clamp(1.25 + stepIdx * 0.08, 1.0, 1.6),
      reverb: 0.35,
    });
  }

  playAdinkraHorn() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this._playSampleOneShot('countdown_horn', { gain: 0.52, rate: 1.0, reverb: 0.35, when: t });
    this._playSampleOneShot('countdown_horn', { gain: 0.38, rate: 1.25, reverb: 0.35, when: t + 0.04 });
    this._playSubThump(t, 0.3, 64, 34, 0.25);
  }

  playLapFanfare(isVictory = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const ratios = isVictory ? [1.0, 1.25, 1.5, 2.0] : [1.0, 1.335, 1.5];
    ratios.forEach((r, i) => {
      this._playSampleOneShot('countdown_horn', {
        gain: 0.36,
        rate: r,
        reverb: 0.4,
        when: t + i * 0.11,
      });
    });
    if (isVictory) {
      this._playSampleOneShot('afterburner_whoosh', { gain: 0.3, rate: 1.15, reverb: 0.35, when: t });
    }
  }

  playOverchargeGrab() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this._playSampleOneShot('ui_click', { gain: 0.38, rate: 1.18, reverb: 0.18, when: t });
    this._playSampleOneShot('shield_hum', { gain: 0.26, rate: 1.55, reverb: 0.24, when: t });
  }

  playOverchargeSlotted() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this._playSampleOneShot('ui_click', { gain: 0.44, rate: 1.48, reverb: 0.2, when: t });
    this._playSampleOneShot('afterburner_whoosh', { gain: 0.38, rate: 1.35, filterHz: 4200, reverb: 0.28, when: t });
    this._playSubThump(t, 0.28, 72, 36, 0.18);
  }

  playThermalVentChaff() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this._playSampleOneShot('ui_click', { gain: 0.42, rate: 0.86, reverb: 0.15, when: t });
    this._playSampleOneShot('afterburner_whoosh', { gain: 0.58, rate: 1.24, filterHz: 3800, reverb: 0.35, when: t + 0.02 });
    this._playSampleOneShot('crash_light', { gain: 0.32, rate: 1.45, filterHz: 3200, reverb: 0.3, when: t + 0.03 });
    this._playSubThump(t, 0.36, 68, 30, 0.22);
  }

  playCrystalLockShatter(worldPos) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    let dest = this.sfxBus;
    let pan = null;
    if (worldPos) {
      pan = this._configurePanner(this.ctx.createPanner(), 8, 160, 1.2);
      this._setPannerPos(pan, worldPos, t);
      pan.connect(this.sfxBus);
      if (this.sfxReverbSend) pan.connect(this.sfxReverbSend);
      dest = pan;
    }
    this._playSampleOneShot('crash_light', { gain: 0.62, rate: 1.52, destination: dest, when: t });
    this._playSampleOneShot('ui_click', { gain: 0.42, rate: 1.65, destination: dest, when: t + 0.03 });
    const tailSrc = this._playSampleOneShot('afterburner_whoosh', { gain: 0.4, rate: 1.3, destination: dest, when: t + 0.04 });
    if (tailSrc && pan) {
      const prevEnd = tailSrc.onended;
      tailSrc.onended = (ev) => {
        prevEnd?.(ev);
        try { pan.disconnect(); } catch {}
      };
    }
  }

  playRivalRadioChirp(worldPos, isUrgent = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    let dest = this.sfxBus;
    let pan = null;
    if (worldPos) {
      pan = this._configurePanner(this.ctx.createPanner(), 8, 140, 1.15);
      this._setPannerPos(pan, worldPos, t);
      pan.connect(this.sfxBus);
      dest = pan;
    }
    const r1 = isUrgent ? 1.42 : 1.16;
    const r2 = isUrgent ? 1.62 : 1.36;
    this._playSampleOneShot('ui_click', { gain: 0.28, rate: r1, filterHz: 2200, destination: dest, when: t });
    const tailSrc = this._playSampleOneShot('ui_click', { gain: 0.32, rate: r2, filterHz: 2400, destination: dest, when: t + 0.055 });
    if (tailSrc && pan) {
      const prevEnd = tailSrc.onended;
      tailSrc.onended = (ev) => {
        prevEnd?.(ev);
        try { pan.disconnect(); } catch {}
      };
    }
  }
}

export class HapticEngine {
  constructor() {
    this.leftLockUntil = 0;
    this.rightLockUntil = 0;
    this.engineTick = 0;
    this.driftTick = 0;
    this.scrapeTick = 0;
    this.pendingPulses = [];
  }

  pulse(hand = 'both', intensity = 0.6, durationMs = 60, isImpulse = false) {
    const session = worldState.renderer?.xr?.getSession?.();
    if (!session) return;
    const now = performance.now();
    const intVal = clamp(intensity, 0, 1);

    for (const src of session.inputSources) {
      const handedness = src?.handedness;
      if (hand !== 'both' && handedness !== hand) continue;
      const act = src?.gamepad?.hapticActuators?.[0];
      if (!act || typeof act.pulse !== 'function') continue;

      if (handedness === 'left') {
        if (!isImpulse && now < this.leftLockUntil) continue;
        if (isImpulse) this.leftLockUntil = Math.max(this.leftLockUntil, now + durationMs);
      } else if (handedness === 'right') {
        if (!isImpulse && now < this.rightLockUntil) continue;
        if (isImpulse) this.rightLockUntil = Math.max(this.rightLockUntil, now + durationMs);
      }

      act.pulse(intVal, durationMs).catch(() => {});
    }
  }

  pulseAsymmetric(dominantHand, intensity, durationMs, secondaryRatio = 0.35, isImpulse = true) {
    const otherHand = dominantHand === 'left' ? 'right' : 'left';
    this.pulse(dominantHand, intensity, durationMs, isImpulse);
    if (secondaryRatio > 0) {
      this.pulse(otherHand, clamp(intensity * secondaryRatio, 0, 1), durationMs, isImpulse);
    }
  }

  pulseDoublePop(hand = 'both', intensity = 0.8, durationMs = 70, gapMs = 105) {
    this.pulse(hand, intensity, durationMs, true);
    this.pendingPulses.push({
      atMs: performance.now() + gapMs,
      hand,
      intensity,
      durationMs,
    });
  }

  updateContinuous({ dt, now, isRacing, speedNorm, isDrifting, driftDir, driftSlip, isScraping, scrapeSide }) {
    for (let i = this.pendingPulses.length - 1; i >= 0; i--) {
      const p = this.pendingPulses[i];
      if (now >= p.atMs) {
        this.pulse(p.hand, p.intensity, p.durationMs, true);
        this.pendingPulses.splice(i, 1);
      }
    }

    if (!isRacing) {
      this.engineTick = 0;
      this.driftTick = 0;
      this.scrapeTick = 0;
      return;
    }

    if (isScraping && speedNorm > 0.08) {
      this.scrapeTick += dt;
      if (this.scrapeTick >= 0.028) {
        this.scrapeTick = 0;
        this.pulseAsymmetric(scrapeSide || 'right', 0.22, 20, 0.35, false);
      }
    } else {
      this.scrapeTick = 0;
    }

    if (isDrifting) {
      this.driftTick += dt;
      if (this.driftTick >= 0.034) {
        this.driftTick = 0;
        const outsideHand = driftDir > 0 ? 'right' : 'left';
        const driftInt = lerp(0.25, 0.45, clamp(driftSlip, 0, 1));
        this.pulseAsymmetric(outsideHand, driftInt, 30, 0.28, false);
      }
    } else {
      this.driftTick = 0;
    }

    if (speedNorm > 0.05) {
      this.engineTick += dt;
      if (this.engineTick >= 0.032) {
        this.engineTick = 0;
        const rpmInt = lerp(0.08, 0.18, clamp(speedNorm, 0, 1.3) / 1.3);
        this.pulse('both', rpmInt, 25, false);
      }
    } else {
      this.engineTick = 0;
    }
  }
}

export const sound = new SoundEngine();
export const haptics = new HapticEngine();

export function pulseAllHaptics(intensity = 0.6, durationMs = 60) {
  haptics.pulse('both', intensity, durationMs, true);
}
