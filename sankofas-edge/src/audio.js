import { _v1, _v2, _v3, _q1 } from './graphics.js';

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.reverbSend = null;
    this.muted = false;
    this.drawNodes = null;
    this.lastNotch = 0;
    this.pentatonic = [146.83, 174.61, 196.0, 220.0, 261.63, 293.66, 349.23, 392.0, 440.0, 523.25, 587.33];
    this.ambientTimer = 0;
    this.ambientStep = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      const delay = this.ctx.createDelay(1.0);
      delay.delayTime.value = 0.29;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.34;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1850;
      delay.connect(lp);
      lp.connect(fb);
      fb.connect(delay);
      lp.connect(this.masterGain);
      this.reverbSend = delay;

      this._startAmbientDrone();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.04);
    }
  }

  updateListener(camera) {
    if (!this.ctx || this.ctx.state !== 'running') return;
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
    }
  }

  _startAmbientDrone() {
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const droneGain = ctx.createGain();
    droneGain.gain.setValueAtTime(0.0001, t);
    droneGain.gain.linearRampToValueAtTime(0.08, t + 2.2);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.value = 73.42;

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.value = 110.0;

    osc1.connect(lp);
    osc2.connect(lp);
    lp.connect(droneGain);
    droneGain.connect(this.masterGain);
    droneGain.connect(this.reverbSend);
    osc1.start(t);
    osc2.start(t);
  }

  updateAmbient(dt, modeId) {
    if (!this.ctx || this.ctx.state !== 'running' || this.muted) return;
    const interval = modeId === 'zen' ? 1.85 : modeId === 'vanguard' ? 0.95 : 0.65;
    this.ambientTimer += dt;
    if (this.ambientTimer >= interval) {
      this.ambientTimer = 0;
      const pattern = modeId === 'eclipse' ? [0, 3, 4, 6, 3, 7, 5, 2] : [0, 2, 4, 5, 7, 4, 3, 5];
      const freq = this.pentatonic[pattern[this.ambientStep++ % pattern.length]];
      const t = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.35);
      osc.connect(g);
      g.connect(this.masterGain);
      g.connect(this.reverbSend);
      osc.start(t);
      osc.stop(t + 1.4);
    }
  }

  startDraw() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.stopDraw();
    const t = this.ctx.currentTime;
    const oscA = this.ctx.createOscillator();
    const oscB = this.ctx.createOscillator();
    const bp = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(115, t);
    oscB.type = 'triangle';
    oscB.frequency.setValueAtTime(172.5, t);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(420, t);
    bp.Q.value = 3.2;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.065, t + 0.08);
    oscA.connect(bp);
    oscB.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    oscA.start(t);
    oscB.start(t);
    this.drawNodes = { oscA, oscB, bp, gain };
    this.lastNotch = 0;
  }

  updateDraw(amount) {
    if (!this.drawNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    const baseFreq = 115 + amount * 245;
    this.drawNodes.oscA.frequency.setTargetAtTime(baseFreq, t, 0.03);
    this.drawNodes.oscB.frequency.setTargetAtTime(baseFreq * 1.5, t, 0.03);
    this.drawNodes.bp.frequency.setTargetAtTime(380 + amount * 1350, t, 0.03);
    this.drawNodes.gain.gain.setTargetAtTime(0.03 + amount * 0.08, t, 0.03);
    const notch = Math.floor(amount * 4);
    if (notch > this.lastNotch && notch <= 4) {
      this.lastNotch = notch;
      this.playUiClick(true);
    }
  }

  stopDraw() {
    if (!this.drawNodes || !this.ctx) return;
    const t = this.ctx.currentTime;
    this.drawNodes.gain.gain.setTargetAtTime(0.0001, t, 0.025);
    this.drawNodes.oscA.stop(t + 0.09);
    this.drawNodes.oscB.stop(t + 0.09);
    this.drawNodes = null;
  }

  playArrowRelease(power = 1) {
    this.stopDraw();
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const twang = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    twang.type = 'triangle';
    twang.frequency.setValueAtTime(220 + power * 90, t);
    twang.frequency.exponentialRampToValueAtTime(78, t + 0.16);
    tg.gain.setValueAtTime(0.18, t);
    tg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    twang.connect(tg);
    tg.connect(this.masterGain);
    twang.start(t);
    twang.stop(t + 0.19);
  }

  playTargetHit(worldPos, streak, isBonus, isBullseye) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const panner = this.ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.refDistance = 4;
    panner.maxDistance = 80;
    panner.positionX.setValueAtTime(worldPos.x, t);
    panner.positionY.setValueAtTime(worldPos.y, t);
    panner.positionZ.setValueAtTime(worldPos.z, t);
    panner.connect(this.masterGain);
    panner.connect(this.reverbSend);

    const idx = Math.min(streak + 2, this.pentatonic.length - 1);
    const baseFreq = this.pentatonic[idx] * (isBonus ? 1.5 : 1.0);
    const chord = isBonus || isBullseye ? [1, 1.5, 2] : [1, 2];
    chord.forEach((mul, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(baseFreq * mul, t + i * 0.025);
      g.gain.setValueAtTime(0.0001, t + i * 0.025);
      g.gain.linearRampToValueAtTime(0.18 / (i + 1), t + i * 0.025 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      osc.connect(g);
      g.connect(panner);
      osc.start(t + i * 0.025);
      osc.stop(t + 0.68);
    });

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(118, t);
    sub.frequency.exponentialRampToValueAtTime(36, t + 0.22);
    sg.gain.setValueAtTime(0.32, t);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    sub.connect(sg);
    sg.connect(panner);
    sub.start(t);
    sub.stop(t + 0.25);
  }

  playTeleport() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    [293.66, 440.0, 587.33].forEach((f, idx) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t + idx * 0.03);
      osc.frequency.exponentialRampToValueAtTime(f * 1.25, t + idx * 0.03 + 0.24);
      g.gain.setValueAtTime(0.0001, t + idx * 0.03);
      g.gain.linearRampToValueAtTime(0.09, t + idx * 0.03 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + idx * 0.03 + 0.28);
      osc.connect(g);
      g.connect(this.masterGain);
      g.connect(this.reverbSend);
      osc.start(t + idx * 0.03);
      osc.stop(t + idx * 0.03 + 0.3);
    });
  }

  playUiClick(isHover = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(isHover ? 660 : 520, t);
    osc.frequency.exponentialRampToValueAtTime(isHover ? 740 : 780, t + 0.07);
    g.gain.setValueAtTime(isHover ? 0.035 : 0.11, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  playModeFanfare(isEnd = false) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    const notes = isEnd ? [587.33, 523.25, 440.0, 587.33] : [293.66, 392.0, 440.0, 587.33];
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t + i * 0.075);
      g.gain.setValueAtTime(0.0001, t + i * 0.075);
      g.gain.linearRampToValueAtTime(0.11, t + i * 0.075 + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.075 + 0.48);
      osc.connect(g);
      g.connect(this.masterGain);
      g.connect(this.reverbSend);
      osc.start(t + i * 0.075);
      osc.stop(t + i * 0.075 + 0.5);
    });
  }
}
