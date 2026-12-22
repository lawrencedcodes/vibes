/**
 * @fileoverview VR comfort controls: vignette and horizon stabilization shaders,
 * fade transitions, diegetic settings panels, and pause-menu interaction.
 */
import * as THREE from 'three';
import {
  saveData,
  persistSaveData,
  gpState,
  worldState,
  clamp,
  lerp,
} from './constants.js';
import { sound } from './audio.js';
import { renderer, camera } from './graphics.js';
import {
  cockpitRig,
  applyCockpitHandedness,
  applyCockpitErgonomicOffsets,
  resetCockpitErgonomicOffsets,
} from './skiffs.js';

// =========================================================================
// VR COMFORT SUITE: DYNAMIC VIGNETTE, HORIZON LOCK, 0.4s FADE & PAUSE MENU
// =========================================================================

// -------------------------------------------------------------------------
// 1. Dynamic Comfort Vignette + 0.4s Cinematic Exposure / Iris Fade Quad
// -------------------------------------------------------------------------
const comfortUniforms = {
  uVignetteAmount: { value: 0.0 },
  uInnerRadius: { value: 0.56 },
  uFadeBlack: { value: 0.0 },
};

export const comfortQuad = new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({
    uniforms: comfortUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uVignetteAmount;
      uniform float uInnerRadius;
      uniform float uFadeBlack;
      void main() {
        vec2 centered = vUv * 2.0 - 1.0;
        float dist = length(centered * vec2(1.0, 0.92));
        float vigMask = smoothstep(uInnerRadius, uInnerRadius + 0.48, dist) * uVignetteAmount;
        float alpha = clamp(max(vigMask, uFadeBlack), 0.0, 1.0);
        gl_FragColor = vec4(0.015, 0.01, 0.03, alpha);
      }
    `,
  })
);
comfortQuad.renderOrder = 999;
comfortQuad.frustumCulled = false;
comfortQuad.visible = false;
camera.add(comfortQuad);
worldState.comfortQuad = comfortQuad;

const VIGNETTE_PRESETS = {
  off: { maxAmt: 0.0, innerRadius: 0.72 },
  subtle: { maxAmt: 0.42, innerRadius: 0.56 },
  medium: { maxAmt: 0.68, innerRadius: 0.45 },
  strong: { maxAmt: 0.90, innerRadius: 0.34 },
};

const fadeState = {
  active: false,
  dir: 'idle', // 'out' | 'in' | 'idle'
  elapsed: 0,
  duration: 0.4,
  onMidpoint: null,
};

export function isTransitioning() {
  return fadeState.active;
}

export function triggerFadeTransition(onMidpoint, durationEach = 0.4) {
  if (fadeState.active) return;
  fadeState.active = true;
  fadeState.dir = 'out';
  fadeState.elapsed = 0;
  fadeState.duration = Math.max(0.15, durationEach);
  fadeState.onMidpoint = onMidpoint || null;
  comfortQuad.visible = true;
}

export function updateFadeTransition(dt) {
  if (!fadeState.active) return;
  fadeState.elapsed += Math.min(dt, 0.05);
  const tNorm = clamp(fadeState.elapsed / fadeState.duration, 0, 1);

  if (fadeState.dir === 'out') {
    const smoothT = tNorm * tNorm * (3 - 2 * tNorm);
    comfortUniforms.uFadeBlack.value = smoothT;
    renderer.toneMappingExposure = lerp(1.12, 0.14, smoothT);
    if (tNorm >= 1) {
      const cb = fadeState.onMidpoint;
      fadeState.onMidpoint = null;
      fadeState.dir = 'in';
      fadeState.elapsed = 0;
      try {
        cb?.();
      } catch (err) {
        console.error('Transition callback error:', err);
      }
    }
  } else if (fadeState.dir === 'in') {
    const smoothT = 1 - tNorm * tNorm * (3 - 2 * tNorm);
    comfortUniforms.uFadeBlack.value = smoothT;
    renderer.toneMappingExposure = lerp(1.12, 0.14, smoothT);
    if (tNorm >= 1) {
      comfortUniforms.uFadeBlack.value = 0.0;
      renderer.toneMappingExposure = 1.12;
      fadeState.active = false;
      fadeState.dir = 'idle';
    }
  }
  comfortQuad.visible =
    comfortUniforms.uVignetteAmount.value > 0.005 || comfortUniforms.uFadeBlack.value > 0.005;
}

export function updateComfortVignette(dt, player, isActive) {
  const preset = VIGNETTE_PRESETS[saveData.vignetteLevel] || VIGNETTE_PRESETS.off;
  let targetAmount = 0;

  if (preset.maxAmt > 0 && isActive && !gpState.paused && player) {
    const driftTerm = player.drifting ? 0.58 : 0;
    const bankTerm = clamp((Math.abs(player.bank) / 0.244) * 0.52, 0, 0.55);
    const boostTerm = player.boostTimer > 0 ? 0.45 : 0;
    const spinTerm = player.spinTimer > 0 ? 1.0 : 0;
    const speedTerm = clamp((Math.abs(player.speed) - 36) / 30, 0, 0.42);
    const motionIntensity = clamp(Math.max(spinTerm, driftTerm, bankTerm + speedTerm * 0.6, boostTerm), 0, 1);
    targetAmount = motionIntensity * preset.maxAmt;
    comfortUniforms.uInnerRadius.value = lerp(
      comfortUniforms.uInnerRadius.value,
      preset.innerRadius,
      clamp(dt * 8, 0, 1)
    );
  }

  comfortUniforms.uVignetteAmount.value = lerp(
    comfortUniforms.uVignetteAmount.value,
    targetAmount,
    clamp(dt * (targetAmount > comfortUniforms.uVignetteAmount.value ? 10 : 6), 0, 1)
  );
  comfortQuad.visible =
    comfortUniforms.uVignetteAmount.value > 0.005 || comfortUniforms.uFadeBlack.value > 0.005;
}

// -------------------------------------------------------------------------
// 2. Horizon Lock / Pitch Stabilization
// -------------------------------------------------------------------------
export function updateHorizonStabilization(dt, rig, player, trackRoll = 0, trackSlopeY = 0) {
  if (!rig) return;
  rig.rotation.order = 'YXZ';
  rig.rotation.y = 0; // Never lock or override cockpit yaw heading
  const inRaceView =
    gpState.phase === 'racing' ||
    gpState.phase === 'countdown' ||
    gpState.phase === 'tutorial' ||
    gpState.phase === 'finished';

  if (saveData.horizonLock || !inRaceView || gpState.paused) {
    rig.rotation.z = lerp(rig.rotation.z, 0, clamp(dt * 12, 0, 1));
    rig.rotation.x = lerp(rig.rotation.x, 0, clamp(dt * 12, 0, 1));
    return;
  }

  const targetRoll = clamp(trackRoll * 0.26, -0.14, 0.14);
  const targetPitch = clamp(
    trackSlopeY * 0.16 + (player?.gliderPitch || 0) * 0.10,
    -0.16,
    0.16
  );
  rig.rotation.z = lerp(rig.rotation.z, targetRoll, clamp(dt * 8, 0, 1));
  rig.rotation.x = lerp(rig.rotation.x, targetPitch, clamp(dt * 8, 0, 1));
}

// -------------------------------------------------------------------------
// 3. Shared Canvas Button Helper & Comfort Settings Holo-Panel Renderer
// -------------------------------------------------------------------------
export function addCanvasButton(registry, id, x, y, w, h, onClick) {
  registry.push({ id, x, y, w, h, onClick });
}

export function drawHoloPanelBtn(ctx, hoveredId, id, x, y, w, h, label, opts = {}) {
  const hovered = hoveredId === id;
  const active = Boolean(opts.active);
  ctx.fillStyle = hovered
    ? 'rgba(245, 197, 66, 0.36)'
    : active
    ? opts.activeFill || 'rgba(56, 189, 248, 0.28)'
    : opts.fill || 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = hovered
    ? '#fff8df'
    : active
    ? opts.activeBorder || '#f5c542'
    : opts.border || 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = hovered || active ? 3 : 1.5;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = opts.textColor || '#f8fafc';
  ctx.font = opts.font || '800 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 6);
}

export function applyComfortSideEffects() {
  persistSaveData();
  gpState.controlMode = saveData.controlMode;
  applyCockpitHandedness(saveData.dominantHand);
  applyCockpitErgonomicOffsets();
  sound.setOutputMode(saveData.audioOutputMode);
  worldState.onApplyComfortSettings?.();
  worldState.onApplyCockpitErgonomics?.();
  worldState.onMarkHangarDirty?.();
  markPauseMenuDirty();
}

export function drawComfortSettingsPanel(ctx, W, H, registry, hoveredId, opts = {}) {
  const topY = opts.topY ?? 102;
  const rowGap = 92;
  const btnH = 42;

  // Row 1: Comfort Vignette
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('COMFORT VIGNETTE (TUNNEL VISION)', 36, topY + 20);

  const vigOptions = [
    { id: 'off', label: 'OFF (OPEN VIEW)' },
    { id: 'subtle', label: 'SUBTLE' },
    { id: 'medium', label: 'MEDIUM' },
    { id: 'strong', label: 'STRONG' },
  ];
  vigOptions.forEach((v, i) => {
    const bx = 36 + i * 240;
    const by = topY + 30;
    const bid = `cmf_vig_${v.id}`;
    drawHoloPanelBtn(ctx, hoveredId, bid, bx, by, 226, btnH, v.label, {
      active: saveData.vignetteLevel === v.id,
      activeBorder: '#f5c542',
      font: '800 15px system-ui, sans-serif',
    });
    addCanvasButton(registry, bid, bx, by, 226, btnH, () => {
      saveData.vignetteLevel = v.id;
      applyComfortSideEffects();
    });
  });

  // Row 2: Horizon Lock + Audio Output
  const r2Y = topY + rowGap + 6;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('CAMERA HORIZON STABILIZATION', 36, r2Y);
  ctx.fillText('QUEST 3S AUDIO OUTPUT', 540, r2Y);

  const hOffId = 'cmf_hlock_off';
  drawHoloPanelBtn(ctx, hoveredId, hOffId, 36, r2Y + 10, 226, btnH, 'DYNAMIC BANKING', {
    active: !saveData.horizonLock,
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, hOffId, 36, r2Y + 10, 226, btnH, () => {
    saveData.horizonLock = false;
    applyComfortSideEffects();
  });

  const hOnId = 'cmf_hlock_on';
  drawHoloPanelBtn(ctx, hoveredId, hOnId, 276, r2Y + 10, 226, btnH, 'HORIZON LOCKED', {
    active: saveData.horizonLock,
    activeFill: 'rgba(16, 185, 129, 0.28)',
    activeBorder: '#10b981',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, hOnId, 276, r2Y + 10, 226, btnH, () => {
    saveData.horizonLock = true;
    applyComfortSideEffects();
  });

  const audHpId = 'cmf_aud_hp';
  drawHoloPanelBtn(ctx, hoveredId, audHpId, 540, r2Y + 10, 218, btnH, 'HEADPHONES HRTF', {
    active: saveData.audioOutputMode === 'headphones',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, audHpId, 540, r2Y + 10, 218, btnH, () => {
    saveData.audioOutputMode = 'headphones';
    applyComfortSideEffects();
  });

  const audSpkId = 'cmf_aud_spk';
  drawHoloPanelBtn(ctx, hoveredId, audSpkId, 770, r2Y + 10, 218, btnH, 'OPEN SPEAKERS', {
    active: saveData.audioOutputMode === 'speakers',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, audSpkId, 770, r2Y + 10, 218, btnH, () => {
    saveData.audioOutputMode = 'speakers';
    applyComfortSideEffects();
  });

  // Row 3: Control Scheme + Dominant Hand
  const r3Y = r2Y + rowGap;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('FLIGHT CONTROL SCHEME', 36, r3Y);
  ctx.fillText('DOMINANT HANDEDNESS', 540, r3Y);

  const ctrlTacId = 'cmf_ctrl_tac';
  drawHoloPanelBtn(ctx, hoveredId, ctrlTacId, 36, r3Y + 10, 226, btnH, 'TACTILE VR YOKE', {
    active: saveData.controlMode === 'tactile',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, ctrlTacId, 36, r3Y + 10, 226, btnH, () => {
    saveData.controlMode = 'tactile';
    applyComfortSideEffects();
  });

  const ctrlArcId = 'cmf_ctrl_arc';
  drawHoloPanelBtn(ctx, hoveredId, ctrlArcId, 276, r3Y + 10, 226, btnH, 'ARCADE STICK', {
    active: saveData.controlMode === 'arcade',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, ctrlArcId, 276, r3Y + 10, 226, btnH, () => {
    saveData.controlMode = 'arcade';
    applyComfortSideEffects();
  });

  const domRId = 'cmf_hand_r';
  drawHoloPanelBtn(ctx, hoveredId, domRId, 540, r3Y + 10, 218, btnH, 'RIGHT-HANDED', {
    active: saveData.dominantHand === 'right',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, domRId, 540, r3Y + 10, 218, btnH, () => {
    saveData.dominantHand = 'right';
    applyComfortSideEffects();
  });

  const domLId = 'cmf_hand_l';
  drawHoloPanelBtn(ctx, hoveredId, domLId, 770, r3Y + 10, 218, btnH, 'LEFT-HANDED', {
    active: saveData.dominantHand === 'left',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, domLId, 770, r3Y + 10, 218, btnH, () => {
    saveData.dominantHand = 'left';
    applyComfortSideEffects();
  });

  // Row 4: Ergonomic Lap Wrist-Pivot Steer + Hangar Locomotion Mode
  const r4Y = r3Y + rowGap;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('ERGONOMIC WRIST PIVOT-STEER (LAP REST)', 36, r4Y);
  ctx.fillText('HANGAR BAY LOCOMOTION', 540, r4Y);

  const pivOffId = 'cmf_piv_off';
  drawHoloPanelBtn(ctx, hoveredId, pivOffId, 36, r4Y + 10, 226, btnH, 'FULL 2-HAND YOKE', {
    active: !saveData.wristPivotSteer,
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, pivOffId, 36, r4Y + 10, 226, btnH, () => {
    saveData.wristPivotSteer = false;
    applyComfortSideEffects();
  });

  const pivOnId = 'cmf_piv_on';
  drawHoloPanelBtn(ctx, hoveredId, pivOnId, 276, r4Y + 10, 226, btnH, 'LAP WRIST-PIVOT', {
    active: Boolean(saveData.wristPivotSteer),
    activeFill: 'rgba(16, 185, 129, 0.28)',
    activeBorder: '#10b981',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, pivOnId, 276, r4Y + 10, 226, btnH, () => {
    saveData.wristPivotSteer = true;
    applyComfortSideEffects();
  });

  const locSmId = 'cmf_loc_smooth';
  drawHoloPanelBtn(ctx, hoveredId, locSmId, 540, r4Y + 10, 218, btnH, 'SMOOTH GLIDE', {
    active: saveData.hangarLocomotion !== 'blink',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, locSmId, 540, r4Y + 10, 218, btnH, () => {
    saveData.hangarLocomotion = 'smooth';
    applyComfortSideEffects();
  });

  const locBlId = 'cmf_loc_blink';
  drawHoloPanelBtn(ctx, hoveredId, locBlId, 770, r4Y + 10, 218, btnH, 'BLINK TELEPORT', {
    active: saveData.hangarLocomotion === 'blink',
    activeFill: 'rgba(16, 185, 129, 0.28)',
    activeBorder: '#10b981',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(registry, locBlId, 770, r4Y + 10, 218, btnH, () => {
    saveData.hangarLocomotion = 'blink';
    applyComfortSideEffects();
  });

  // Row 5: Snap Turn Angle + Reset Rig Offsets + One-Tap Recenter View
  const r5Y = r4Y + rowGap;
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('SNAP TURN ANGLE', 36, r5Y);
  ctx.fillText('COCKPIT RIG & SEATED CALIBRATION', 540, r5Y);

  const snaps = [
    { id: '30', label: '30° SNAP' },
    { id: '45', label: '45° SNAP' },
    { id: 'smooth', label: 'SMOOTH' },
  ];
  snaps.forEach((s, i) => {
    const bx = 36 + i * 160;
    const bid = `cmf_snap_${s.id}`;
    drawHoloPanelBtn(ctx, hoveredId, bid, bx, r5Y + 10, 148, 44, s.label, {
      active: saveData.snapTurnMode === s.id,
      font: '800 15px system-ui, sans-serif',
    });
    addCanvasButton(registry, bid, bx, r5Y + 10, 148, 44, () => {
      saveData.snapTurnMode = s.id;
      applyComfortSideEffects();
    });
  });

  const hasCustomRig =
    Math.abs(saveData.yokeOffsetY || 0) > 0.002 ||
    Math.abs(saveData.yokeOffsetZ || 0) > 0.002 ||
    Math.abs(saveData.throttleOffsetY || 0) > 0.002 ||
    Math.abs(saveData.throttleOffsetZ || 0) > 0.002;
  const resetRigId = 'cmf_reset_rig';
  drawHoloPanelBtn(ctx, hoveredId, resetRigId, 540, r5Y + 10, 188, 44, 'RESET RIG POS', {
    active: hasCustomRig,
    activeBorder: '#38bdf8',
    font: '800 14px system-ui, sans-serif',
  });
  addCanvasButton(registry, resetRigId, 540, r5Y + 10, 188, 44, () => {
    resetCockpitErgonomicOffsets();
    applyComfortSideEffects();
  });

  const recId = 'cmf_recenter';
  drawHoloPanelBtn(ctx, hoveredId, recId, 740, r5Y + 10, 248, 44, 'RECENTER SEATED VIEW', {
    active: true,
    activeFill: 'rgba(245, 197, 66, 0.24)',
    activeBorder: '#f5c542',
    font: '900 14px system-ui, sans-serif',
  });
  addCanvasButton(registry, recId, 740, r5Y + 10, 248, 44, () => {
    worldState.onRecenterView?.();
  });
}

// -------------------------------------------------------------------------
// 4. In-Race Holographic Wrist / Cockpit Pause Menu
// -------------------------------------------------------------------------
const pauseCanvas = document.createElement('canvas');
pauseCanvas.width = 1024;
pauseCanvas.height = 680;
const pauseCtx = pauseCanvas.getContext('2d');
const pauseTex = new THREE.CanvasTexture(pauseCanvas);
pauseTex.colorSpace = THREE.SRGBColorSpace;

export const pauseMenuGroup = new THREE.Group();
pauseMenuGroup.position.set(0, 1.24, -1.62);
pauseMenuGroup.visible = false;

export const pauseMenuPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(1.76, 1.16),
  new THREE.MeshBasicMaterial({ map: pauseTex, transparent: true, side: THREE.DoubleSide })
);
const pauseMenuBorder = new THREE.Mesh(
  new THREE.PlaneGeometry(1.82, 1.22),
  new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.26, side: THREE.DoubleSide })
);
pauseMenuBorder.position.z = -0.01;
pauseMenuGroup.add(pauseMenuBorder, pauseMenuPlane);
cockpitRig.add(pauseMenuGroup);
worldState.pauseMenuGroup = pauseMenuGroup;

export const pauseMenuState = {
  tab: 'main', // 'main' | 'comfort'
  hoveredId: null,
  dirty: true,
  buttons: [],
  triggerLatch: false,
  wristTapCooldown: 0,
};

export function markPauseMenuDirty() {
  pauseMenuState.dirty = true;
}

export function togglePauseMenu(forceState = null, initialTab = 'main') {
  const inPausablePhase =
    gpState.phase === 'racing' ||
    gpState.phase === 'countdown' ||
    gpState.phase === 'tutorial' ||
    gpState.phase === 'finished';

  const next = forceState === null ? !gpState.paused : Boolean(forceState);
  if (next && !inPausablePhase) return false;

  gpState.paused = next;
  pauseMenuGroup.visible = next;
  if (next) {
    if (worldState.vrSocialTerminal) worldState.vrSocialTerminal.visible = false;
    pauseMenuState.tab = initialTab;
    pauseMenuState.hoveredId = null;
    pauseMenuState.dirty = true;
    sound.setPaused(true);
    sound.playButtonChime(587);
  } else {
    sound.setPaused(false);
    sound.playButtonChime(740);
  }
  return next;
}

export function renderPauseMenu() {
  if (!pauseMenuGroup.visible || !pauseMenuState.dirty) return;
  pauseMenuState.dirty = false;
  pauseMenuState.buttons = [];

  const ctx = pauseCtx;
  const W = 1024;
  const H = 680;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(8, 7, 22, 0.94)';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = '#f5c542';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, W - 6, H - 6);

  ctx.fillStyle = '#ef4444';
  ctx.fillRect(6, 6, 338, 8);
  ctx.fillStyle = '#f5c542';
  ctx.fillRect(344, 6, 336, 8);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(680, 6, 338, 8);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#f5c542';
  ctx.font = '900 32px system-ui, sans-serif';
  ctx.fillText(
    pauseMenuState.tab === 'comfort'
      ? 'VR COMFORT & ACCESSIBILITY'
      : gpState.phase === 'tutorial'
      ? 'FLIGHT CHECK PAUSED'
      : 'RACE PAUSED',
    36,
    62
  );

  drawHoloPanelBtn(
    ctx,
    pauseMenuState.hoveredId,
    'pm_tab_main',
    580,
    24,
    185,
    46,
    'PAUSE MENU',
    { active: pauseMenuState.tab === 'main' }
  );
  addCanvasButton(pauseMenuState.buttons, 'pm_tab_main', 580, 24, 185, 46, () => {
    pauseMenuState.tab = 'main';
    markPauseMenuDirty();
  });

  drawHoloPanelBtn(
    ctx,
    pauseMenuState.hoveredId,
    'pm_tab_comfort',
    780,
    24,
    208,
    46,
    'VR COMFORT',
    { active: pauseMenuState.tab === 'comfort', activeBorder: '#38bdf8' }
  );
  addCanvasButton(pauseMenuState.buttons, 'pm_tab_comfort', 780, 24, 208, 46, () => {
    pauseMenuState.tab = 'comfort';
    markPauseMenuDirty();
  });

  if (pauseMenuState.tab === 'comfort') {
    drawComfortSettingsPanel(ctx, W, H, pauseMenuState.buttons, pauseMenuState.hoveredId, { topY: 98 });

    drawHoloPanelBtn(
      ctx,
      pauseMenuState.hoveredId,
      'pm_back_resume',
      36,
      594,
      952,
      54,
      'RESUME FLIGHT',
      {
        active: true,
        activeFill: 'rgba(16, 185, 129, 0.30)',
        activeBorder: '#10b981',
        font: '900 20px system-ui, sans-serif',
      }
    );
    addCanvasButton(pauseMenuState.buttons, 'pm_back_resume', 36, 594, 952, 54, () => {
      togglePauseMenu(false);
    });
  } else {
    const items = [
      {
        id: 'pm_resume',
        label: 'RESUME FLIGHT',
        fill: 'rgba(16, 185, 129, 0.28)',
        border: '#10b981',
        action: () => togglePauseMenu(false),
      },
      {
        id: 'pm_comfort',
        label: `VR COMFORT & CONTROLS  (${saveData.vignetteLevel.toUpperCase()} VIG · ${saveData.horizonLock ? 'HORIZON LOCK' : 'DYNAMIC'} · ${saveData.dominantHand.toUpperCase()} HAND)`,
        fill: 'rgba(56, 189, 248, 0.16)',
        border: '#38bdf8',
        action: () => {
          pauseMenuState.tab = 'comfort';
          markPauseMenuDirty();
        },
      },
      {
        id: 'pm_recenter',
        label: 'RECENTER SEATED HEIGHT & COCKPIT VIEW',
        fill: 'rgba(245, 197, 66, 0.16)',
        border: '#f5c542',
        action: () => {
          worldState.onRecenterView?.();
        },
      },
      {
        id: 'pm_restart',
        label: gpState.phase === 'tutorial' ? 'RESTART PROVING GROUND CHECK' : 'RESTART CURRENT RACE',
        fill: 'rgba(255, 255, 255, 0.08)',
        border: 'rgba(255,255,255,0.28)',
        action: () => {
          togglePauseMenu(false);
          if (gpState.phase === 'tutorial') worldState.onStartTutorial?.();
          else worldState.onRestartCurrentRace?.();
        },
      },
    ];

    if (gpState.phase === 'tutorial') {
      items.push({
        id: 'pm_skip_tut',
        label: 'SKIP FLIGHT CHECK & ENTER HANGAR',
        fill: 'rgba(245, 197, 66, 0.14)',
        border: '#f59e0b',
        action: () => {
          togglePauseMenu(false);
          worldState.onSkipTutorial?.();
        },
      });
    } else {
      items.push({
        id: 'pm_hangar',
        label: 'RETURN TO SANKOFA HANGAR BAY',
        fill: 'rgba(239, 68, 68, 0.20)',
        border: '#ef4444',
        action: () => {
          togglePauseMenu(false);
          worldState.onReturnToHangar?.();
        },
      });
    }

    const rowH = 78;
    items.forEach((item, idx) => {
      const y = 112 + idx * 94;
      drawHoloPanelBtn(ctx, pauseMenuState.hoveredId, item.id, 72, y, 880, rowH, item.label, {
        active: idx === 0,
        activeFill: item.fill,
        activeBorder: item.border,
        fill: item.fill,
        border: item.border,
        font: '800 20px system-ui, sans-serif',
      });
      addCanvasButton(pauseMenuState.buttons, item.id, 72, y, 880, rowH, item.action);
    });

    ctx.textAlign = 'center';
    ctx.fillStyle = '#c4b5fd';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText('TAP WRIST WATCH PLATE OR PRESS B / Y / ESC TO RESUME · HOLD Y TO RECENTER VIEW', W / 2, H - 26);
  }

  pauseTex.needsUpdate = true;
}

export function updatePauseMenuHover(cx, cy) {
  let nextHover = null;
  for (const b of pauseMenuState.buttons) {
    if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
      nextHover = b.id;
      break;
    }
  }
  if (nextHover !== pauseMenuState.hoveredId) {
    pauseMenuState.hoveredId = nextHover;
    markPauseMenuDirty();
  }
}

export function handlePauseMenuClick(cx, cy) {
  for (const btn of pauseMenuState.buttons) {
    if (cx >= btn.x && cx <= btn.x + btn.w && cy >= btn.y && cy <= btn.y + btn.h) {
      sound.playButtonChime(700);
      btn.onClick();
      return true;
    }
  }
  return false;
}
