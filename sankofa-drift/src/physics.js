/**
 * @fileoverview Fixed-step racer movement, rank progression, collision handling,
 * weapons, projectiles, and combat entity lifecycle for each race stage.
 */
import * as THREE from 'three';
import { PHYSICS_CONFIG } from './config.js';
import {
  TOTAL_LAPS,
  TRACK_SAMPLES,
  WEAPON_KEYS,
  RIVAL_RADIO_LINES,
  saveData,
  persistSaveData,
  gpState,
  worldState,
  getActiveTrackVariantFlags,
  getSelectedSkiff,
  getActivePlayerVisualPalette,
  getComputedPlayerStats,
  getActivePilotDefs,
  awardSolarShards,
  clamp,
  lerp,
  shortestAngleDiff,
  _v1,
  _v2,
  _v3,
  _v4,
  _up,
} from './constants.js';
import { sound, haptics, pulseAllHaptics } from './audio.js';
import { updateHorizonStabilization } from './comfort.js';
import {
  scene,
  WingtipTrail,
  updateDualContactShadow,
  spawnSpark,
  spawnVoxelBurst,
  spawnShockwave,
} from './graphics.js';
import {
  playerSkiffRoot,
  applyPlayerSkiffStyle,
  buildRivalSkiffMesh,
  windLinesGroup,
  ghostState,
  setupTimeTrialGhost,
  recordTimeTrialSectorSplit,
} from './skiffs.js';
import {
  trackPts,
  trackTangents,
  trackBinormals,
  trackRolls,
  trackZones,
  trackZoneLocalT,
  trackArchSamples,
  itemCubes,
  stageHazards,
  activeAerialShortcuts,
  getCurrentStage,
} from './tracks.js';

// =========================================================================
// 7 & 8 & 10. RACER STATE, PROJECTION, COMBAT ENTITIES & SKIFF PHYSICS
// =========================================================================
export const racers = [];
export const activeProjectiles = [];
export const activeEmps = [];
export let player = null;

const AI_SKIFF_STATS = Object.freeze({
  accel: 1.0,
  turnRate: 1.0,
  driftChargeMult: 1.0,
  boostMult: 1.0,
  gliderLift: 1.0,
});

export function getPlayer() {
  return player;
}

export function clearCombatEntities() {
  for (const pr of activeProjectiles) {
    sound.cleanupSpatialNode(pr);
    scene.remove(pr.mesh);
  }
  activeProjectiles.length = 0;
  for (const em of activeEmps) {
    sound.cleanupSpatialNode(em);
    scene.remove(em.mesh);
  }
  activeEmps.length = 0;
}

export function initRacers() {
  racers.length = 0;
  const defs = getActivePilotDefs(saveData.selectedSkiff);
  defs.forEach((def, i) => {
    const mesh = def.isPlayer ? playerSkiffRoot : buildRivalSkiffMesh(def);
    if (!def.isPlayer) scene.add(mesh);
    racers.push({
      def,
      index: i,
      mesh,
      pos: new THREE.Vector3(),
      velY: 0,
      grounded: true,
      gliding: false,
      gliderDeploy: 0,
      gliderPitch: 0,
      onAerialShortcut: false,
      hazardHitCooldown: 0,
      heading: Math.PI,
      speed: 0,
      bank: 0,
      segIdx: 0,
      progress: 0,
      lateral: 0,
      lap: 1,
      furthestQuarter: 0,
      finished: false,
      finishTime: 0,
      rank: i + 1,
      totalProgress: 0,

      drifting: false,
      driftDir: 0,
      driftCharge: 0,
      driftCounterTimer: 0,
      boostTimer: 0,
      boostBonus: 0,

      item: def.isPlayer ? PHYSICS_CONFIG.DEFAULT_STARTING_WEAPON : null,
      rouletteTimer: 0,
      rouletteDisplayIdx: 0,
      aegisTimer: 0,
      spinTimer: 0,
      invulnTimer: 0,

      aiTargetLane: (i - 1.5) * 2.8,
      aiLaneTimer: 1 + i,
      aiItemDelay: 2.5,

      prevSpeed: 0,
      isWallScraping: false,
      bumperSfxCooldown: 0,
      driftStageNotified: 0,
      wallSide: 'right',
      celebrateTimer: 0,
      flinchBlend: 0,
      damageSparkTimer: 0,
      airBrakeBlend: 0,
      headTrackYaw: 0,
      trailL: (() => {
        const tr = new WingtipTrail(14);
        scene.add(tr.mesh);
        return tr;
      })(),
      trailR: (() => {
        const tr = new WingtipTrail(14);
        scene.add(tr.mesh);
        return tr;
      })(),
    });
  });

  player = racers[0];
  worldState.racers = racers;
  worldState.player = player;
  worldState.activeProjectiles = activeProjectiles;
  worldState.activeEmps = activeEmps;
  worldState.onTriggerSpinOut = triggerSpinOut;
  worldState.onClearCombatEntities = clearCombatEntities;
  applyPlayerSkiffStyle(getSelectedSkiff());
  return racers;
}

export function rebuildRacersForSkiff(skiffId) {
  saveData.selectedSkiff = skiffId;
  persistSaveData();
  const defs = getActivePilotDefs(skiffId);
  sound.detachRivalAudio();
  applyPlayerSkiffStyle(getSelectedSkiff());

  for (let i = 0; i < racers.length; i++) {
    const def = defs[i];
    racers[i].def = def;
    if (!def.isPlayer) {
      if (racers[i].mesh) scene.remove(racers[i].mesh);
      racers[i].mesh = buildRivalSkiffMesh(def);
      scene.add(racers[i].mesh);
    }
  }
  if (sound.ctx && sound.ctx.state === 'running') {
    sound.attachRivalAudio(racers);
  }
  placeRacersOnGrid();
}

export function findClosestTrackSample(pos, hintIdx) {
  let bestIdx = hintIdx;
  let bestDistSq = Infinity;
  for (let d = -26; d <= 26; d++) {
    const idx = (hintIdx + d + TRACK_SAMPLES) % TRACK_SAMPLES;
    const p = trackPts[idx];
    const dx = pos.x - p.x;
    const dz = pos.z - p.z;
    const dSq = dx * dx + dz * dz;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

export function placeRacersOnGrid() {
  clearCombatEntities();
  const isTT = gpState.mode === 'timeTrial';
  const hideRivals = isTT || gpState.phase === 'tutorial';
  for (let i = 0; i < racers.length; i++) {
    const r = racers[i];
    const sampleOffset =
      hideRivals && i === 0
        ? (TRACK_SAMPLES - 3) % TRACK_SAMPLES
        : (TRACK_SAMPLES - 3 - i * 2 + TRACK_SAMPLES) % TRACK_SAMPLES;
    const p = trackPts[sampleOffset];
    const t = trackTangents[sampleOffset];
    const b = trackBinormals[sampleOffset];
    const lane = hideRivals && i === 0 ? 0 : (i % 2 === 0 ? -1 : 1) * 3.2;

    r.pos.copy(p).addScaledVector(b, lane);
    r.pos.y = p.y + b.y * lane + 0.05;
    r.velY = 0;
    r.grounded = true;
    r.gliding = false;
    r.gliderDeploy = 0;
    r.gliderPitch = 0;
    r.onAerialShortcut = false;
    r.hazardHitCooldown = 0;
    r.heading = Math.atan2(t.x, t.z);
    r.speed = 0;
    r.bank = 0;
    r.segIdx = sampleOffset;
    r.progress = sampleOffset / TRACK_SAMPLES;
    r.lateral = lane;
    r.lap = 1;
    r.furthestQuarter = 0;
    r.finished = false;
    r.finishTime = 0;
    r.rank = i + 1;
    r.prevRank = i + 1;
    r.totalProgress = -0.02 * (i + 1);
    r.drifting = false;
    r.driftCharge = 0;
    r.driftCounterTimer = 0;
    r.boostTimer = 0;
    r.boostBonus = 0;
    r.weaponOvercharged = false;
    r.ventCooldown = 0;
    r.drafting = false;
    r.ttFlaresLeft = isTT && r.def.isPlayer ? 3 : 0;
    r.item = r.def.isPlayer
      ? isTT
        ? 'flare'
        : gpState.phase === 'tutorial'
        ? null
        : PHYSICS_CONFIG.DEFAULT_STARTING_WEAPON
      : null;
    r.rouletteTimer = 0;
    r.aegisTimer = 0;
    r.spinTimer = 0;
    r.invulnTimer = 0;
    r.prevSpeed = 0;
    r.isWallScraping = false;
    r.bumperSfxCooldown = 0;
    r.driftStageNotified = 0;
    r.wallSide = 'right';
    r.celebrateTimer = 0;
    r.flinchBlend = 0;
    r.damageSparkTimer = 0;
    r.airBrakeBlend = 0;
    r.headTrackYaw = 0;
    r.trailL?.reset();
    r.trailR?.reset();

    if (!r.def.isPlayer && r.mesh) {
      r.mesh.visible = !hideRivals;
    }
    if (!hideRivals || r.def.isPlayer) {
      syncRacerTransform(r, 0.016, performance.now());
    }
  }
  for (const ic of itemCubes) {
    ic.cooldown = 0;
    ic.visible = !hideRivals || ic.isDouble;
    ic.pos.copy(ic.basePos);
  }
  if (gpState.phase !== 'tutorial') setupTimeTrialGhost();
}

export function syncRacerTransform(r, dt = 0.016, nowMs = performance.now()) {
  const playerSkiffBody = worldState.playerSkiffBody;
  r.mesh.position.copy(r.pos);
  const trackRoll = trackRolls[r.segIdx] || 0;
  const tp = trackPts[r.segIdx];
  const tb = trackBinormals[r.segIdx];
  const surfY = tp ? tp.y + tb.y * r.lateral : r.pos.y;
  const heightGap = Math.max(0, r.pos.y - surfY);

  if (r.celebrateTimer > 0) r.celebrateTimer = Math.max(0, r.celebrateTimer - dt);
  if (r.damageSparkTimer > 0) r.damageSparkTimer = Math.max(0, r.damageSparkTimer - dt);

  if (r.def.isPlayer) {
    const tt = trackTangents[r.segIdx];
    updateHorizonStabilization(dt, worldState.cockpitRig, r, trackRoll, tt ? tt.y : 0);
    r.mesh.rotation.order = 'YXZ';
    r.mesh.rotation.set(0, r.heading + Math.PI, 0);
    if (playerSkiffBody) {
      const spinYaw = r.spinTimer > 0 ? (r.spinTimer / 0.95) * Math.PI * 2 : 0;
      playerSkiffBody.rotation.set(r.gliderPitch * 0.45, spinYaw, r.bank + trackRoll * 0.55);
      playerSkiffBody.visible = r.invulnTimer <= 0 || Math.floor(r.invulnTimer * 16) % 2 === 0;
      const ud = playerSkiffBody.userData;
      if (ud.gliderWingsGroup) {
        ud.gliderWingsGroup.visible = r.gliderDeploy > 0.03;
        if (ud.gliderWingsGroup.visible) ud.gliderWingsGroup.scale.set(r.gliderDeploy, 1, 1);
      }
      updateDualContactShadow(ud.shadowObj, heightGap);

      const emitTrail = r.drifting || r.boostTimer > 0 || Math.abs(r.bank) > 0.17;
      const livTrail = getActivePlayerVisualPalette().trailHex || 0x38bdf8;
      const trailCol =
        r.driftCharge >= 1.6 ? 0xc084fc : r.driftCharge >= 0.7 || r.boostTimer > 0 ? 0xf5c542 : livTrail;
      ud.wingTipL.getWorldPosition(_v1);
      ud.wingTipR.getWorldPosition(_v2);
      r.trailL.update(dt, emitTrail, _v1, _up, trailCol, 0.15);
      r.trailR.update(dt, emitTrail, _v2, _up, trailCol, 0.15);
    }
  } else if (!r.def.isPlayer) {
    const spinYaw = r.spinTimer > 0 ? (r.spinTimer / 0.95) * Math.PI * 2 : 0;
    r.mesh.rotation.set(r.gliderPitch * 0.4, r.heading + Math.PI + spinYaw, r.bank + trackRoll * 0.75);
    r.mesh.visible = r.invulnTimer <= 0 || Math.floor(r.invulnTimer * 16) % 2 === 0;
    const ud = r.mesh.userData;
    if (ud.gliderWings) {
      ud.gliderWings.visible = r.gliderDeploy > 0.05;
      if (ud.gliderWings.visible) ud.gliderWings.scale.set(r.gliderDeploy, 1, 1);
    }

    // Articulated Rival Pilot Expressions: Lean + 12m Rivalry Head-Tracking + Spear Flinch + Fist-Pump
    let incomingSpear = false;
    for (const pr of activeProjectiles) {
      if (pr.kind === 'spear' && pr.target === r && pr.mesh.position.distanceTo(r.pos) < 38) {
        incomingSpear = true;
        break;
      }
    }
    r.flinchBlend = lerp(r.flinchBlend, incomingSpear ? 1.0 : 0.0, clamp(dt * 12, 0, 1));

    const distToPlayer = r.pos.distanceTo(player.pos);
    let desiredHeadYaw = clamp(r.bank * 0.45, -0.25, 0.25);
    if (distToPlayer <= 12.0 && gpState.phase === 'racing') {
      const toPlayerWorld = Math.atan2(player.pos.x - r.pos.x, player.pos.z - r.pos.z);
      desiredHeadYaw = clamp(shortestAngleDiff(r.heading, toPlayerWorld), -0.95, 0.95);
    }
    r.headTrackYaw = lerp(r.headTrackYaw, desiredHeadYaw, clamp(dt * 7.5, 0, 1));

    if (ud.pilotTorsoPivot) {
      ud.pilotTorsoPivot.rotation.z = clamp(r.bank * 1.65, -0.45, 0.45);
      ud.pilotTorsoPivot.rotation.x = r.flinchBlend * 0.44;
      ud.pilotTorsoPivot.position.y = -r.flinchBlend * 0.08;
    }
    if (ud.pilotHeadPivot) {
      ud.pilotHeadPivot.rotation.y = r.headTrackYaw;
      ud.pilotHeadPivot.rotation.x = r.flinchBlend * 0.25;
    }
    if (ud.pilotArmRPivot) {
      const pumpAngle = r.celebrateTimer > 0 ? -2.15 + Math.sin(nowMs * 0.024) * 0.32 : 0;
      ud.pilotArmRPivot.rotation.x = lerp(ud.pilotArmRPivot.rotation.x, pumpAngle, clamp(dt * 12, 0, 1));
    }

    const speedFrac = clamp(Math.abs(r.speed) / 52, 0, 1.35);
    const flameLen = 0.7 + speedFrac * 0.95 + (r.boostTimer > 0 ? 0.85 : 0);
    if (ud.thrL && ud.thrR) {
      ud.thrL.scale.set(1, 1, flameLen);
      ud.thrR.scale.set(1, 1, flameLen);
      if (ud.thrMat) ud.thrMat.uniforms.uIntensity.value = 0.55 + speedFrac * 0.55 + (r.boostTimer > 0 ? 0.5 : 0);
    }
    const rivalBrakeTarget = Math.abs(r.bank) > 0.16 || r.spinTimer > 0 ? 1 : 0;
    r.airBrakeBlend = lerp(r.airBrakeBlend, rivalBrakeTarget, clamp(dt * 10, 0, 1));
    if (ud.airBrakeL && ud.airBrakeR) {
      ud.airBrakeL.rotation.x = r.airBrakeBlend * 0.65;
      ud.airBrakeR.rotation.x = r.airBrakeBlend * 0.65;
    }

    if (ud.damageArcs) {
      ud.damageArcs.visible = r.damageSparkTimer > 0 && Math.sin(nowMs * 0.055) > -0.35;
      if (ud.damageArcs.visible) {
        ud.damageArcs.rotation.z = Math.sin(nowMs * 0.04) * 0.4;
        if (Math.random() < 0.25) {
          _v4.set((Math.random() - 0.5) * 6, 3 + Math.random() * 4, (Math.random() - 0.5) * 6);
          spawnSpark(r.pos, _v4, 0x38bdf8, 0.22, 0.9, 12);
        }
      }
    }

    if (ud.shadowObj) updateDualContactShadow(ud.shadowObj, heightGap);

    const emitRivalTrail = r.boostTimer > 0 || Math.abs(r.bank) > 0.16;
    const rTrailCol = r.boostTimer > 0 ? 0xf5c542 : r.def.rimHex || r.def.accent;
    ud.wingTipL.getWorldPosition(_v1);
    ud.wingTipR.getWorldPosition(_v2);
    r.trailL.update(dt, emitRivalTrail, _v1, _up, rTrailCol, 0.14);
    r.trailR.update(dt, emitRivalTrail, _v2, _up, rTrailCol, 0.14);
  }
}

export function choosePowerUpForRank(rank) {
  if (rank === 1) {
    const pool = ['orb', 'emp', 'orb', 'flare', 'emp'];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  if (rank === 2) {
    const pool = ['orb', 'spear', 'flare', 'emp', 'aegis'];
    return pool[Math.floor(Math.random() * pool.length)];
  }
  const pool = ['spear', 'flare', 'aegis', 'spear', 'flare'];
  return pool[Math.floor(Math.random() * pool.length)];
}

export function triggerSpinOut(victim) {
  if (victim.aegisTimer > 0 || victim.invulnTimer > 0 || victim.spinTimer > 0 || victim.finished) return;
  victim.spinTimer = 0.95;
  victim.invulnTimer = 2.0;
  victim.damageSparkTimer = 2.6;
  victim.speed *= 0.28;
  victim.drifting = false;
  victim.driftCharge = 0;
  victim.driftCounterTimer = 0;
  spawnVoxelBurst(victim.pos, victim.def.accent, 26);
  spawnVoxelBurst(victim.pos, 0xf97316, 12);
  spawnShockwave(victim.pos, victim.def.accent, 7.2);
  sound.playExplosionThud(victim.pos);
  if (victim.def.isPlayer) {
    if (gpState.phase === 'racing') {
      gpState.playerSpinCount = (gpState.playerSpinCount || 0) + 1;
    }
    haptics.pulse('both', 0.95, 300, true);
  }
}

export function emitRivalRadio(rivalRacer, eventKey, urgent = false) {
  if (!rivalRacer || rivalRacer.def?.isPlayer) return false;
  if (gpState.mode === 'timeTrial' || gpState.phase !== 'racing') return false;
  if (!urgent && gpState.radioCooldown > 0) return false;
  const bank = RIVAL_RADIO_LINES[rivalRacer.def.id] || RIVAL_RADIO_LINES.zuri;
  const line = bank?.[eventKey];
  if (!line) return false;

  gpState.radioCooldown = urgent
    ? Math.max(gpState.radioCooldown, 3.2)
    : PHYSICS_CONFIG.RADIO_CALLOUT_COOLDOWN_SEC;
  const callout = {
    pilotId: rivalRacer.def.id,
    name: rivalRacer.def.short || rivalRacer.def.name,
    hex: rivalRacer.def.hex || '#38bdf8',
    text: line,
    timer: 3.6,
  };
  worldState.activeRadioCallout = callout;
  sound.playRivalRadioChirp(rivalRacer.pos, urgent);
  worldState.onRivalRadioCallout?.(callout);
  return true;
}

export function triggerEmergencyVent(racer = player) {
  if (!racer || (racer.ventCooldown || 0) > 0) return { ok: false, brokenLocks: 0 };
  if (gpState.phase !== 'racing' && gpState.phase !== 'tutorial') return { ok: false, brokenLocks: 0 };

  racer.ventCooldown = PHYSICS_CONFIG.VENT_FLARE_COOLDOWN_SEC;
  let brokenLocks = 0;
  for (const pr of activeProjectiles) {
    if (
      pr.kind === 'spear' &&
      pr.target === racer &&
      pr.mesh.position.distanceTo(racer.pos) <= PHYSICS_CONFIG.VENT_FLARE_RADIUS_M
    ) {
      pr.target = null;
      pr.vel.x += (Math.random() - 0.5) * 34;
      pr.vel.z += (Math.random() - 0.5) * 34;
      pr.life = Math.min(pr.life, 1.35);
      brokenLocks++;
    }
  }

  spawnVoxelBurst(racer.pos, 0xf97316, 22);
  spawnVoxelBurst(racer.pos, 0xfef08a, 14);
  spawnShockwave(racer.pos, 0xf5c542, 6.4);
  if (racer.def.isPlayer) {
    sound.playThermalVentChaff();
    haptics.pulse('both', 0.68, 120, true);
    worldState.onShowBanner?.(
      brokenLocks > 0
        ? 'THERMAL CHAFF VENTED — MISSILE LOCK BROKEN!'
        : 'THERMAL CHAFF DECOY DEPLOYED!',
      1.35
    );
  }
  return { ok: true, brokenLocks };
}

export function useEquippedWeapon(racer, fireBackward = false, aimOpts = null) {
  if (!racer.item || racer.rouletteTimer > 0 || racer.spinTimer > 0 || racer.finished) return;
  const itemKey = racer.item;
  const isOvercharged = Boolean(racer.weaponOvercharged);
  racer.weaponOvercharged = false;
  racer.item = null;

  if (racer.def.isPlayer && worldState.playerSkiffBody) {
    worldState.playerSkiffBody.userData.turretGroup.position.z = -2.06;
    const recoilHand = aimOpts?.fireHand || 'right';
    if (itemKey === 'orb' || itemKey === 'spear') {
      haptics.pulse(recoilHand, isOvercharged ? 0.92 : 0.72, isOvercharged ? 125 : 90, true);
    } else if (itemKey === 'flare') {
      haptics.pulse('both', 0.65, 220, true);
    } else {
      haptics.pulse(recoilHand, 0.45, 70, true);
    }
  }

  let forwardX = Math.sin(racer.heading) * (fireBackward ? -1 : 1);
  let forwardZ = Math.cos(racer.heading) * (fireBackward ? -1 : 1);
  if (aimOpts?.aimDir) {
    const horizLen = Math.hypot(aimOpts.aimDir.x, aimOpts.aimDir.z);
    if (horizLen > 0.08) {
      forwardX = aimOpts.aimDir.x / horizLen;
      forwardZ = aimOpts.aimDir.z / horizLen;
    }
  }

  const spdMult = isOvercharged ? PHYSICS_CONFIG.OVERCHARGE_SPEED_MULT : 1.0;
  const radMult = isOvercharged ? PHYSICS_CONFIG.OVERCHARGE_RADIUS_MULT : 1.0;

  if (itemKey === 'flare') {
    racer.boostTimer = isOvercharged ? 2.85 : 2.2;
    racer.boostBonus = isOvercharged ? 28 : 24;
    spawnVoxelBurst(racer.pos, isOvercharged ? 0xfef08a : 0xf97316, isOvercharged ? 26 : 18);
    spawnShockwave(racer.pos, isOvercharged ? 0xf5c542 : 0xf97316, isOvercharged ? 6.6 : 5.2);
    if (racer.def.isPlayer) {
      sound.playBoostWhoosh();
      if (gpState.mode === 'timeTrial') {
        racer.ttFlaresLeft = Math.max(0, (racer.ttFlaresLeft || 1) - 1);
        if (racer.ttFlaresLeft > 0) racer.item = 'flare';
      }
    }
  } else if (itemKey === 'aegis') {
    racer.aegisTimer = isOvercharged ? 9.0 : 7.0;
    spawnVoxelBurst(racer.pos, 0xf5c542, isOvercharged ? 28 : 20);
    spawnShockwave(racer.pos, 0xf5c542, isOvercharged ? 7.2 : 5.8);
    if (racer.def.isPlayer) sound.playLapFanfare(false);
  } else if (itemKey === 'emp') {
    const empGroup = new THREE.Group();
    const empCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.68, 1),
      new THREE.MeshBasicMaterial({ color: isOvercharged ? 0xf5c542 : 0xc084fc })
    );
    const empRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(1.05, 0.08, 8, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.9,
      })
    );
    const empRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.32, 0.05, 8, 24),
      new THREE.MeshBasicMaterial({
        color: 0xf5c542,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.75,
      })
    );
    empRing2.rotation.x = Math.PI / 2;
    empGroup.add(empCore, empRing1, empRing2);
    if (isOvercharged) empGroup.scale.setScalar(1.25);

    const dropDist = fireBackward ? -3.4 : aimOpts?.aimDir ? 4.2 : -3.2;
    empGroup.position.set(
      racer.pos.x + (aimOpts?.aimDir ? forwardX * 4.2 : Math.sin(racer.heading) * dropDist),
      racer.pos.y + 0.75,
      racer.pos.z + (aimOpts?.aimDir ? forwardZ * 4.2 : Math.cos(racer.heading) * dropDist)
    );
    scene.add(empGroup);
    activeEmps.push({
      mesh: empGroup,
      owner: racer,
      life: 22,
      hitRadius: 2.25 * radMult,
      overcharged: isOvercharged,
    });
    if (racer.def.isPlayer) sound.playEmpDrop();
  } else if (itemKey === 'orb') {
    const orbGroup = new THREE.Group();
    const orbCore = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.54, 1),
      new THREE.MeshBasicMaterial({ color: isOvercharged ? 0xfef08a : 0x10b981 })
    );
    const orbRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.76, 0.08, 8, 22),
      new THREE.MeshBasicMaterial({
        color: isOvercharged ? 0xf5c542 : 0xa7f3d0,
        blending: THREE.AdditiveBlending,
        transparent: true,
        opacity: 0.9,
      })
    );
    orbRing.rotation.x = Math.PI / 2;
    orbGroup.add(orbCore, orbRing);
    if (isOvercharged) orbGroup.scale.setScalar(1.26);
    orbGroup.position.set(
      racer.pos.x + forwardX * 3.2,
      racer.pos.y + 0.75,
      racer.pos.z + forwardZ * 3.2
    );
    scene.add(orbGroup);
    const orbSpeed = 86 * spdMult;
    activeProjectiles.push({
      kind: 'orb',
      mesh: orbGroup,
      owner: racer,
      vel: new THREE.Vector3(forwardX * orbSpeed, 0, forwardZ * orbSpeed),
      segIdx: racer.segIdx,
      bouncesLeft: isOvercharged ? 6 : 4,
      life: isOvercharged ? 7.2 : 6.0,
      hitRadius: 2.4 * radMult,
      overcharged: isOvercharged,
      spiralPhase: 0,
    });
    if (racer.def.isPlayer) sound.playSonicOrbPew();
  } else if (itemKey === 'spear') {
    const targetRank = racer.rank > 1 ? racer.rank - 1 : 2;
    const target =
      aimOpts?.lockedRival || racers.find((r) => r.rank === targetRank && r !== racer) || null;
    const spearGroup = new THREE.Group();
    const spearTip = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 1.35, 10),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    spearTip.rotation.x = Math.PI / 2;
    spearTip.position.z = 0.65;
    const spearShaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.18, 1.3, 10),
      new THREE.MeshBasicMaterial({ color: isOvercharged ? 0xc084fc : 0xef4444 })
    );
    spearShaft.rotation.x = Math.PI / 2;
    spearShaft.position.z = -0.35;
    spearGroup.add(spearTip, spearShaft);
    if (isOvercharged) spearGroup.scale.setScalar(1.26);
    spearGroup.position.set(
      racer.pos.x + forwardX * 3.2,
      racer.pos.y + 0.8,
      racer.pos.z + forwardZ * 3.2
    );
    scene.add(spearGroup);
    const spearSpeed = 82 * spdMult;
    activeProjectiles.push({
      kind: 'spear',
      mesh: spearGroup,
      owner: racer,
      target,
      targetHazard: aimOpts?.lockedHazard || null,
      vel: new THREE.Vector3(forwardX * spearSpeed, 0, forwardZ * spearSpeed),
      segIdx: racer.segIdx,
      life: 7.0,
      hitRadius: 2.4 * radMult,
      overcharged: isOvercharged,
      spiralPhase: 0,
    });
    if (racer.def.isPlayer || target === player) sound.playSunSpearLock();
    if (!racer.def.isPlayer && target === player) {
      emitRivalRadio(racer, 'lockOn', true);
    }
  }
}

export function updateCombatEntities(dt) {
  const hw = getCurrentStage().trackHalfWidth;

  // Projectiles
  for (let i = activeProjectiles.length - 1; i >= 0; i--) {
    const pr = activeProjectiles[i];
    pr.life -= dt;
    pr.spiralPhase += dt * 24;
    if (pr.life <= 0) {
      sound.cleanupSpatialNode(pr);
      scene.remove(pr.mesh);
      activeProjectiles.splice(i, 1);
      continue;
    }

    if (pr.kind === 'spear' && pr.targetHazard && !pr.targetHazard.disruptedTimer) {
      const hPos = pr.targetHazard.pos || pr.targetHazard.groundPos;
      if (hPos) {
        _v1.subVectors(hPos, pr.mesh.position);
        _v1.y = 0;
        _v1.normalize().multiplyScalar(84);
        pr.vel.lerp(_v1, clamp(dt * 9.0, 0, 1));
      }
    } else if (pr.kind === 'spear' && pr.target && !pr.target.finished) {
      _v1.subVectors(pr.target.pos, pr.mesh.position);
      const distToTarget = _v1.length();
      if (distToTarget < 34) {
        _v1.y = 0;
        _v1.normalize().multiplyScalar(84);
        pr.vel.lerp(_v1, clamp(dt * 8.5, 0, 1));
      } else {
        pr.segIdx = findClosestTrackSample(pr.mesh.position, pr.segIdx);
        const lookIdx = (pr.segIdx + 5) % TRACK_SAMPLES;
        _v1.subVectors(trackPts[lookIdx], pr.mesh.position);
        _v1.y = 0;
        _v1.normalize().multiplyScalar(84);
        pr.vel.lerp(_v1, clamp(dt * 7.0, 0, 1));
      }
    }

    pr.mesh.position.addScaledVector(pr.vel, dt);
    pr.segIdx = findClosestTrackSample(pr.mesh.position, pr.segIdx);
    const tp = trackPts[pr.segIdx];
    const tb = trackBinormals[pr.segIdx];
    _v2.subVectors(pr.mesh.position, tp);
    const lat = _v2.dot(tb);
    pr.mesh.position.y = tp.y + tb.y * lat + 0.72;

    if (pr.kind === 'orb') {
      pr.mesh.rotation.y += dt * 11;
      pr.mesh.rotation.x += dt * 5;
      _v4.set((Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3);
      spawnSpark(pr.mesh.position, _v4, 0x10b981, 0.22, 0.9, 4);

      if (Math.abs(lat) > hw - 0.6) {
        pr.mesh.position.addScaledVector(tb, Math.sign(lat) * (hw - 0.65) - lat);
        const vn = pr.vel.dot(tb);
        pr.vel.addScaledVector(tb, -2 * vn);
        pr.bouncesLeft--;
        spawnVoxelBurst(pr.mesh.position, 0x10b981, 8);
        spawnShockwave(pr.mesh.position, 0x10b981, 3.2);
        sound.playOrbRicochet(pr.mesh.position);
        if (pr.bouncesLeft < 0) {
          sound.cleanupSpatialNode(pr);
          scene.remove(pr.mesh);
          activeProjectiles.splice(i, 1);
          continue;
        }
      }
    } else {
      _v3.copy(pr.mesh.position).add(pr.vel);
      pr.mesh.lookAt(_v3);
      const sideX = Math.cos(pr.spiralPhase) * 0.55;
      const sideY = Math.sin(pr.spiralPhase) * 0.55;
      _v3.copy(pr.mesh.position).addScaledVector(tb, sideX);
      _v3.y += sideY;
      _v4.set(-pr.vel.x * 0.08, 0.5, -pr.vel.z * 0.08);
      spawnSpark(_v3, _v4, 0xef4444, 0.28, 1.05, 0);

      _v3.copy(pr.mesh.position).addScaledVector(tb, -sideX);
      _v3.y -= sideY;
      spawnSpark(_v3, _v4, 0xf5c542, 0.26, 0.95, 0);
    }

    let hit = false;
    const prHitRad = pr.hitRadius || 2.4;
    for (const r of racers) {
      if (r === pr.owner && pr.life > 5.6) continue;
      if (pr.mesh.position.distanceTo(r.pos) < prHitRad) {
        if (r.aegisTimer > 0) {
          spawnVoxelBurst(pr.mesh.position, 0xf5c542, 14);
          spawnShockwave(pr.mesh.position, 0xf5c542, 4.5);
        } else {
          triggerSpinOut(r);
          if (pr.owner && pr.owner !== r) {
            pr.owner.celebrateTimer = 1.65;
            if (pr.owner === player && pr.overcharged) {
              awardSolarShards(8, true);
              spawnShockwave(r.pos, 0xfef08a, 8.2);
              worldState.onShowBanner?.('OVERCHARGED DIRECT HIT! +8 ☀ SHARDS', 1.15);
            }
          }
        }
        sound.cleanupSpatialNode(pr);
        scene.remove(pr.mesh);
        activeProjectiles.splice(i, 1);
        hit = true;
        break;
      }
    }
    if (hit) continue;

    if (pr.owner === player) {
      const hazHitRad = pr.overcharged ? 4.4 : 3.6;
      for (const h of stageHazards) {
        if (h.disruptedTimer > 0) continue;
        const hPos = h.pos || h.groundPos || (h.segIdx !== undefined ? trackPts[h.segIdx] : null);
        if (!hPos) continue;
        if (pr.mesh.position.distanceTo(hPos) < hazHitRad) {
          if (h.isCrystalLock) {
            h.disruptedTimer = 14.0;
            if (h.shortcutRef) h.shortcutRef.unlockedTimer = 14.0;
            spawnVoxelBurst(hPos, 0x38bdf8, 22);
            spawnVoxelBurst(hPos, 0xfef08a, 14);
            spawnShockwave(hPos, 0x10b981, 6.8);
            sound.playCrystalLockShatter(hPos);
            awardSolarShards(PHYSICS_CONFIG.CRYSTAL_LOCK_BONUS_SHARDS, true);
            player.boostTimer = Math.max(player.boostTimer, PHYSICS_CONFIG.CRYSTAL_LOCK_BOOST_SEC);
            player.boostBonus = Math.max(player.boostBonus, 18);
            haptics.pulse('both', 0.65, 110, true);
            worldState.onShowBanner?.(
              `CRYSTAL LOCK SHATTERED! SHORTCUT GATE OPEN (+${PHYSICS_CONFIG.CRYSTAL_LOCK_BONUS_SHARDS} ☀)`,
              1.45
            );
          } else {
            h.disruptedTimer = 4.5;
            spawnVoxelBurst(hPos, 0x38bdf8, 16);
            spawnShockwave(hPos, 0xf5c542, 5.2);
            sound.playImpactFoley(hPos, 38, false);
            if (h.isTutorialDrone) {
              worldState.onTutorialDroneDestroyed?.(h);
            } else {
              worldState.onShowBanner?.('HAZARD DISRUPTED!', 1.0);
            }
          }
          sound.cleanupSpatialNode(pr);
          scene.remove(pr.mesh);
          activeProjectiles.splice(i, 1);
          hit = true;
          break;
        }
      }
      if (hit) continue;
    }
  }

  // EMP Gravity Traps
  for (let i = activeEmps.length - 1; i >= 0; i--) {
    const em = activeEmps[i];
    em.life -= dt;
    em.mesh.rotation.y += dt * 4.5;
    em.mesh.children[1].rotation.x += dt * 6;
    if (em.life <= 0) {
      sound.cleanupSpatialNode(em);
      scene.remove(em.mesh);
      activeEmps.splice(i, 1);
      continue;
    }
    for (const r of racers) {
      if (r === em.owner && em.life > 21.2) continue;
      if (em.mesh.position.distanceTo(r.pos) < (em.hitRadius || 2.25)) {
        if (r.aegisTimer > 0) {
          spawnVoxelBurst(em.mesh.position, 0xf5c542, 14);
          spawnShockwave(em.mesh.position, 0xf5c542, 4.5);
        } else {
          triggerSpinOut(r);
          if (em.owner && em.owner !== r) em.owner.celebrateTimer = 1.65;
        }
        sound.cleanupSpatialNode(em);
        scene.remove(em.mesh);
        activeEmps.splice(i, 1);
        break;
      }
    }
  }

  // Instanced Crystalline Adinkra Holo-Pickups & Respawns
  if (gpState.phase === 'racing' || gpState.phase === 'finished') {
    const nowSec = performance.now() * 0.004;
    for (const ic of itemCubes) {
      if (ic.cooldown > 0) {
        ic.cooldown -= dt;
        if (ic.cooldown <= 0) ic.visible = true;
        continue;
      }
      ic.pos.y = ic.basePos.y + Math.sin(nowSec + ic.basePos.x) * 0.25;

      for (const r of racers) {
        if (gpState.mode === 'timeTrial' && !r.def.isPlayer) continue;
        if (!ic.visible) break;
        if (r.pos.distanceTo(ic.pos) < 2.8) {
          ic.cooldown = 5.0;
          ic.visible = false;
          spawnVoxelBurst(ic.pos, ic.isDouble ? 0x38bdf8 : 0xf5c542, ic.isDouble ? 18 : 12);
          spawnShockwave(ic.pos, ic.isDouble ? 0x38bdf8 : 0xe879f9, ic.isDouble ? 4.8 : 3.6);
          if (gpState.mode === 'timeTrial') {
            r.boostTimer = Math.max(r.boostTimer, 1.25);
            r.boostBonus = Math.max(r.boostBonus, 15);
            awardSolarShards(5, true);
            sound.playBoostWhoosh();
            worldState.onShowBanner?.('AERIAL OVERCHARGE · +5 ☀ SHARDS!', 1.0);
            break;
          }
          if (ic.isDouble) {
            r.boostTimer = Math.max(r.boostTimer, 1.35);
            r.boostBonus = Math.max(r.boostBonus, 16);
            const hiPool = ['flare', 'aegis', 'spear'];
            if (!r.item || r.item === 'orb' || r.item === 'emp') {
              r.item = hiPool[Math.floor(Math.random() * hiPool.length)];
              r.rouletteTimer = 0.55;
            }
            if (r.def.isPlayer) {
              sound.playBoostWhoosh();
              haptics.pulseDoublePop('both', 0.75, 65, 95);
              worldState.onShowBanner?.('DOUBLE ITEM CUBE — OVERCHARGE!', 1.15);
            }
          } else if (!r.item && r.rouletteTimer <= 0) {
            r.item = choosePowerUpForRank(r.rank);
            r.rouletteTimer = 1.05;
            if (r.def.isPlayer) {
              sound.playRouletteTick(false);
              pulseAllHaptics(0.35, 40);
            }
          }
          break;
        }
      }
    }
  }

  // Skiff-to-Skiff Bumper & Aegis Contact
  if ((gpState.phase === 'racing' || gpState.phase === 'finished') && gpState.mode !== 'timeTrial') {
    for (const r of racers) {
      if (r.bumperSfxCooldown > 0) r.bumperSfxCooldown -= dt;
    }
    for (let i = 0; i < racers.length; i++) {
      for (let j = i + 1; j < racers.length; j++) {
        const a = racers[i];
        const b = racers[j];
        _v1.subVectors(b.pos, a.pos);
        _v1.y = 0;
        const dist = _v1.length();
        if (dist > 0.01 && dist < 2.45) {
          if (a.aegisTimer > 0 && b.aegisTimer <= 0) triggerSpinOut(b);
          else if (b.aegisTimer > 0 && a.aegisTimer <= 0) triggerSpinOut(a);

          if (a.bumperSfxCooldown <= 0 && b.bumperSfxCooldown <= 0) {
            const relImp = Math.max(16, Math.abs(a.speed - b.speed) + 18);
            _v3.addVectors(a.pos, b.pos).multiplyScalar(0.5);
            sound.playImpactFoley(_v3, relImp, false);
            a.bumperSfxCooldown = 0.28;
            b.bumperSfxCooldown = 0.28;
            if (a === player || b === player) {
              emitRivalRadio(a === player ? b : a, 'clash', false);
            }
          }

          const massA = a.def.stats?.mass || (a.def.id === 'kwame' ? 1.25 : a.def.id === 'zuri' ? 0.9 : 1.0);
          const massB = b.def.stats?.mass || (b.def.id === 'kwame' ? 1.25 : b.def.id === 'zuri' ? 0.9 : 1.0);
          const totalMass = massA + massB;
          const push = 2.45 - dist;
          _v1.normalize();
          a.pos.addScaledVector(_v1, -push * (massB / totalMass));
          b.pos.addScaledVector(_v1, push * (massA / totalMass));
          if (a === player || b === player) pulseAllHaptics(0.3, 30);
        }
      }
    }
  }
}

function clearDriftState(r, awardBoost = false, skiffStats = null) {
  const releasedCharge = r.driftCharge;
  if (awardBoost && skiffStats) {
    if (releasedCharge >= 1.6) {
      r.boostTimer = 1.75;
      r.boostBonus = 22 * skiffStats.boostMult;
      sound.playBoostWhoosh();
      haptics.pulse('both', 0.65, 220, true);
      spawnVoxelBurst(r.pos, 0xf5c542, 16);
      if (gpState.phase === 'racing') awardSolarShards(5, true);
    } else if (releasedCharge >= 0.7) {
      r.boostTimer = 1.0;
      r.boostBonus = 14 * skiffStats.boostMult;
      sound.playBoostWhoosh();
      haptics.pulse('both', 0.55, 140, true);
      spawnVoxelBurst(r.pos, 0xc084fc, 10);
      if (gpState.phase === 'racing') awardSolarShards(2, true);
    }
    if (r.def.isPlayer && releasedCharge >= 0.7) {
      worldState.onTutorialDriftBoostReleased?.(releasedCharge);
    }
  }
  r.drifting = false;
  r.driftCharge = 0;
  r.driftStageNotified = 0;
  r.driftCounterTimer = 0;
}

export function updateRacerPhysics(r, dt, ctrlInput) {
  const currentStage = getCurrentStage();
  const hw = currentStage.trackHalfWidth;

  if (r.boostTimer > 0) {
    r.boostTimer -= dt;
    if (r.boostTimer <= 0) r.boostBonus = 0;
  }
  if (r.aegisTimer > 0) r.aegisTimer -= dt;
  if (r.invulnTimer > 0) r.invulnTimer -= dt;
  if (r.spinTimer > 0) r.spinTimer -= dt;
  if (r.hazardHitCooldown > 0) r.hazardHitCooldown -= dt;
  if (r.ventCooldown > 0) r.ventCooldown = Math.max(0, r.ventCooldown - dt);

  if (r.rouletteTimer > 0) {
    const prevSlot = Math.floor(r.rouletteTimer * 10);
    r.rouletteTimer -= dt;
    const nextSlot = Math.floor(r.rouletteTimer * 10);
    if (prevSlot !== nextSlot) {
      r.rouletteDisplayIdx = (r.rouletteDisplayIdx + 1) % WEAPON_KEYS.length;
      if (r.def.isPlayer) sound.playRouletteTick(r.rouletteTimer <= 0);
    }
  }

  const zone = trackZones[r.segIdx] || 'normal';
  if (zone === 'boost' && r.boostTimer < 0.4) {
    r.boostTimer = 1.15;
    r.boostBonus = 20;
    if (r.def.isPlayer) {
      sound.playBoostWhoosh();
      haptics.pulse('both', 0.65, 220, true);
    }
  }

  const isIce = zone === 'ice';
  const isOffShortcut = zone === 'shortcut' && r.lateral < -hw * 0.2;

  let steer = 0;
  let throttle = 0;
  let drift = 0;
  let brake = 0;
  let brakeOrDrift = 0;

  if (r.def.isPlayer && !r.finished) {
    steer = ctrlInput.steer;
    throttle = ctrlInput.throttle;
    drift = ctrlInput.drift ?? ctrlInput.brakeOrDrift ?? 0;
    brake = ctrlInput.brake ?? ctrlInput.brakeOrDrift ?? 0;
    brakeOrDrift = Math.max(drift, brake);
  } else {
    r.aiLaneTimer -= dt;
    r.drafting = false;
    const lookAheadIdx = (r.segIdx + 8) % TRACK_SAMPLES;
    const aheadRoll = trackRolls[lookAheadIdx] || 0;
    const id = r.def.id;

    if (id === 'nia') {
      // Nia ("Slipstream Draft Ambusher"): Tucks into wake of racer ahead within 28m, then slingshots wide!
      let draftLeader = null;
      let bestAheadDist = PHYSICS_CONFIG.RIVAL_DRAFT_DIST_M;
      for (const other of racers) {
        if (other === r || other.finished) continue;
        const pDiff = other.totalProgress - r.totalProgress;
        if (pDiff > 0.002 && pDiff < 0.065) {
          const d = r.pos.distanceTo(other.pos);
          if (d > 3.2 && d < bestAheadDist) {
            bestAheadDist = d;
            draftLeader = other;
          }
        }
      }
      if (draftLeader) {
        r.drafting = true;
        if (bestAheadDist < 7.8) {
          const passSign = draftLeader.lateral > 0 ? -1 : 1;
          r.aiTargetLane = clamp(draftLeader.lateral + passSign * 3.8, -hw * 0.72, hw * 0.72);
        } else {
          r.aiTargetLane = lerp(r.aiTargetLane, draftLeader.lateral, clamp(dt * 4.5, 0, 1));
        }
      } else if (r.aiLaneTimer <= 0) {
        r.aiLaneTimer = 1.6 + Math.random() * 1.8;
        r.aiTargetLane = clamp(-aheadRoll * hw * 1.2 + (Math.random() - 0.5) * 3.0, -hw * 0.68, hw * 0.68);
      }
    } else if (id === 'kwame') {
      // Kwame ("Inside Apex & Heavy Enforcer"): Hugs inside curbs & muscles side-by-side rivals!
      const insideApex = Math.abs(aheadRoll) > 0.04 ? -Math.sign(aheadRoll) * hw * 0.56 : 0;
      if (player && !player.finished && r.pos.distanceTo(player.pos) < 8.5) {
        r.aiTargetLane = lerp(insideApex, clamp(player.lateral, -hw * 0.65, hw * 0.65), 0.45);
      } else if (r.aiLaneTimer <= 0) {
        r.aiLaneTimer = 1.4 + Math.random() * 1.6;
        r.aiTargetLane = clamp(insideApex + (Math.random() - 0.5) * 2.2, -hw * 0.7, hw * 0.7);
      }
    } else if (id === 'zuri') {
      // Zuri ("Outer Sweep & Sky-Line Specialist"): Sweeps wide high-momentum arcs & hunts aerial shortcuts!
      const uNow = r.segIdx / TRACK_SAMPLES;
      let huntingShortcut = false;
      for (const sc of activeAerialShortcuts) {
        const dU = (sc.start - uNow + 1) % 1;
        if (dU < 0.055 || (uNow >= sc.start && uNow <= sc.end)) {
          r.aiTargetLane = clamp(sc.lateralShift * 0.75, -hw * 0.72, hw * 0.72);
          huntingShortcut = true;
          break;
        }
      }
      if (!huntingShortcut && r.aiLaneTimer <= 0) {
        r.aiLaneTimer = 1.5 + Math.random() * 1.9;
        const outerSweep = Math.abs(aheadRoll) > 0.04 ? Math.sign(aheadRoll) * hw * 0.48 : (Math.random() - 0.5) * hw * 0.8;
        r.aiTargetLane = clamp(outerSweep, -hw * 0.72, hw * 0.72);
      }
    } else if (r.aiLaneTimer <= 0) {
      // Vanguard Kaelo: Balanced apex line
      r.aiLaneTimer = 1.8 + Math.random() * 2.0;
      r.aiTargetLane = clamp(-aheadRoll * hw * 1.35 + (Math.random() - 0.5) * 2.6, -hw * 0.68, hw * 0.68);
    }

    const targetPt = _v1
      .copy(trackPts[lookAheadIdx])
      .addScaledVector(trackBinormals[lookAheadIdx], r.aiTargetLane);
    const desiredHeading = Math.atan2(targetPt.x - r.pos.x, targetPt.z - r.pos.z);
    const diff = shortestAngleDiff(r.heading, desiredHeading);
    const steerGain = id === 'zuri' ? 2.65 : id === 'kwame' ? 2.25 : 2.45;
    steer = clamp(diff * steerGain, -1, 1);
    throttle = 1.0;

    if (!r.def.isPlayer && r.item && r.rouletteTimer <= 0 && gpState.phase === 'racing') {
      r.aiItemDelay -= dt;
      if (r.aiItemDelay <= 0) {
        r.aiItemDelay = 1.8 + Math.random() * 2.5;
        useEquippedWeapon(r, r.item === 'emp');
      }
    }
  }

  if (gpState.phase !== 'racing' && gpState.phase !== 'finished' && gpState.phase !== 'tutorial') {
    r.speed = 0;
    syncRacerTransform(r, dt, performance.now());
    return;
  }

  const { speedMult, aiMult } = getActiveTrackVariantFlags();
  const skiffStats = r.def.isPlayer
    ? getComputedPlayerStats(saveData.selectedSkiff)
    : AI_SKIFF_STATS;
  let maxSpeed = r.def.isPlayer ? skiffStats.topSpeed * speedMult : r.def.basePace * aiMult;
  if (!r.def.isPlayer) {
    const gap = player.totalProgress - r.totalProgress;
    // Taper positive AI rubber-banding down on the final straightaway so rivals never unfairly teleport past at the line
    const onFinalStraight = player.lap >= TOTAL_LAPS && player.progress >= 0.72;
    const finalStretchScale = onFinalStraight
      ? clamp(1 - (player.progress - 0.72) / 0.22, 0, 1)
      : 1.0;
    const catchupCap = 7.5 * finalStretchScale;
    maxSpeed += clamp(gap * 38, -5.5, catchupCap);
    if (r.drafting) {
      maxSpeed *= PHYSICS_CONFIG.RIVAL_DRAFT_SPEED_MULT;
    }
  }
  if (r.aegisTimer > 0) maxSpeed += 12;
  if (r.boostTimer > 0) maxSpeed += r.boostBonus * skiffStats.boostMult;
  if (isOffShortcut && r.boostTimer <= 0 && r.aegisTimer <= 0) maxSpeed *= 0.92;

  const stageGrip = currentStage.gripMult ?? 1.0;
  const isWetOrBlizzard = stageGrip < 0.92;

  if (r.spinTimer > 0) {
    r.speed = lerp(r.speed, 8, dt * 3.5);
  } else {
    const pureBrake = brake > 0.25 && drift <= 0.25;
    const canDrift =
      r.grounded && !pureBrake && drift > 0.25 && r.speed > 20 && (Math.abs(steer) > 0.2 || r.drifting);
    if (canDrift && r.def.isPlayer) {
      if (!r.drifting) {
        r.drifting = true;
        r.driftDir = Math.sign(steer) || 1;
        r.driftCharge = 0;
        r.driftStageNotified = 0;
        r.driftCounterTimer = 0;
      }
      if (steer * r.driftDir < -0.5) {
        r.driftCounterTimer = (r.driftCounterTimer || 0) + dt;
      } else {
        r.driftCounterTimer = Math.max(0, (r.driftCounterTimer || 0) - dt * 2);
      }
      if (r.driftCounterTimer >= 0.35) {
        clearDriftState(r, true, skiffStats);
      } else {
        r.driftCharge += dt * skiffStats.driftChargeMult * (gpState.phase === 'tutorial' ? 1.35 : 1.0);
        if (r.driftCharge >= 1.6 && r.driftStageNotified < 2) {
          r.driftStageNotified = 2;
          haptics.pulseDoublePop('both', 0.8, 70, 105);
        } else if (r.driftCharge >= 0.7 && r.driftStageNotified < 1) {
          r.driftStageNotified = 1;
          haptics.pulseDoublePop('both', 0.8, 70, 105);
        }
        const targetSpeed = throttle > 0.1 ? maxSpeed * 0.96 : r.speed * 0.985;
        r.speed = lerp(r.speed, targetSpeed, dt * 2.6 * skiffStats.accel);
      }
    } else {
      if (r.drifting) {
        clearDriftState(r, !pureBrake, skiffStats);
      }

      if (r.gliding) {
        const pitchTarget = r.def.isPlayer ? ctrlInput.gliderPitch : 0.25;
        r.gliderPitch = lerp(r.gliderPitch, pitchTarget * 0.3, clamp(dt * 6, 0, 1));
        const glideTargetSpeed = maxSpeed * (1.06 - r.gliderPitch * 0.45);
        r.speed = lerp(r.speed, glideTargetSpeed, dt * 1.45);
      } else if (throttle > 0.05) {
        r.speed = lerp(
          r.speed,
          maxSpeed * throttle,
          dt * (isIce ? 1.5 : 2.8 * stageGrip) * skiffStats.accel
        );
      } else if (brakeOrDrift > 0.1) {
        r.speed = lerp(r.speed, -14 * brakeOrDrift, dt * 3.2 * stageGrip);
      } else {
        r.speed = lerp(r.speed, 0, dt * (isIce || isWetOrBlizzard ? 0.48 : 1.15));
      }
    }
  }

  const baseTurnRate = r.drifting ? 1.85 : isIce ? 1.05 : 1.48 * (0.85 + 0.15 * stageGrip);
  const turnRate = baseTurnRate * skiffStats.turnRate;
  let effectiveSteer = steer;
  if (r.drifting) {
    if (steer * r.driftDir < 0) {
      // Strong counter-steer authority to widen or exit a drift cleanly
      effectiveSteer = r.driftDir * 0.2 + steer * 0.95;
    } else {
      effectiveSteer = r.driftDir * 0.45 + steer * 0.7;
    }
  }
  const speedTurnScale = clamp(Math.abs(r.speed) / 18 + 0.55, 0.62, 1.15);
  r.heading = Math.atan2(
    Math.sin(r.heading + effectiveSteer * turnRate * dt * speedTurnScale),
    Math.cos(r.heading + effectiveSteer * turnRate * dt * speedTurnScale)
  );
  if (r.mesh) r.mesh.quaternion.setFromAxisAngle(_up, r.heading + Math.PI);

  const targetBank = clamp(effectiveSteer * 0.244, -0.244, 0.244);
  r.bank = lerp(r.bank, targetBank, clamp(dt * 8, 0, 1));

  const weatherSlip = isWetOrBlizzard ? r.bank * (1.0 - stageGrip) * 1.15 : 0;
  const slideAngle = (isIce ? r.bank * 0.45 : r.drifting ? -r.driftDir * 0.18 : 0) + weatherSlip;
  _v1.set(0, 0, -1).applyAxisAngle(_up, r.heading + Math.PI + slideAngle);
  r.pos.addScaledVector(_v1, r.speed * dt);

  const prevSeg = r.segIdx;
  r.segIdx = findClosestTrackSample(r.pos, r.segIdx);
  if (r.def.isPlayer && r.segIdx !== prevSeg && trackArchSamples.has(r.segIdx) && gpState.phase === 'racing') {
    sound.playArchWhoosh(Math.abs(r.speed) / 52);
  }
  const tp = trackPts[r.segIdx];
  const tb = trackBinormals[r.segIdx];
  const tt = trackTangents[r.segIdx];
  const trackYaw = Math.atan2(tt.x, tt.z);
  const relHeading = shortestAngleDiff(trackYaw, r.heading);

  if (r.def.isPlayer && Math.abs(relHeading) > 1.75 && steer * Math.sign(relHeading) < -0.1) {
    r.heading = Math.atan2(
      Math.sin(r.heading + steer * 1.15 * dt),
      Math.cos(r.heading + steer * 1.15 * dt)
    );
  }

  _v2.subVectors(r.pos, tp);
  r.lateral = _v2.dot(tb);

  const wallLimit = zone === 'shortcut' ? hw + 4.2 : hw - 0.85;
  const hitWall = Math.abs(r.lateral) > wallLimit;
  if (hitWall) {
    const wallSign = Math.sign(r.lateral) || 1;
    const clampedLat = wallSign * wallLimit;
    r.pos.addScaledVector(tb, clampedLat - r.lateral);
    r.lateral = clampedLat;
    const yawDiff = shortestAngleDiff(r.heading, trackYaw);
    const steeringAwayFromWall = r.def.isPlayer && steer * wallSign > 0.1;
    const pointingIntoWall = relHeading * wallSign < 0;

    if (r.drifting && r.driftDir === -wallSign) {
      clearDriftState(r, false);
    }

    if (r.def.isPlayer) {
      const wallSide = wallSign >= 0 ? 'right' : 'left';
      r.wallSide = wallSide;
      if (!r.isWallScraping) {
        const impactSpeed = Math.max(12, Math.abs(r.speed) * (0.35 + Math.abs(Math.sin(yawDiff))));
        sound.playImpactFoley(r.pos, impactSpeed, true);
        const imp = clamp(impactSpeed / 55, 0, 1);
        haptics.pulseAsymmetric(wallSide, lerp(0.3, 1.0, imp), Math.round(lerp(90, 260, imp)), 0.35, true);
        spawnVoxelBurst(r.pos, 0xf5c542, 8);
      } else if (Math.random() < 0.55) {
        _v4.set((Math.random() - 0.5) * 8, 2 + Math.random() * 5, (Math.random() - 0.5) * 8);
        spawnSpark(r.pos, _v4, 0xf5c542, 0.25, 0.9, 16);
      }
      r.isWallScraping = true;
    }
    r.speed *= steeringAwayFromWall ? 0.985 : 0.92;
    if (pointingIntoWall) {
      const alignFactor = clamp(dt * (steeringAwayFromWall ? 16 : 12), 0.12, 0.35);
      r.heading = Math.atan2(
        Math.sin(r.heading + yawDiff * alignFactor),
        Math.cos(r.heading + yawDiff * alignFactor)
      );
    }
    if (steeringAwayFromWall) {
      r.heading = Math.atan2(
        Math.sin(r.heading + steer * 0.9 * dt),
        Math.cos(r.heading + steer * 0.9 * dt)
      );
      if (r.speed >= 0) {
        const peel = Math.min(0.45, dt * 6.0);
        r.pos.addScaledVector(tb, -wallSign * peel);
        r.lateral -= wallSign * peel;
      }
    }
  } else if (r.def.isPlayer) {
    r.isWallScraping = false;
  }

  const surfaceY = tp.y + tb.y * r.lateral;
  const zLocalT = trackZoneLocalT[r.segIdx] || 0;
  if ((zone === 'ramp' || zone === 'gliderRamp') && zLocalT >= 0.68 && r.grounded && r.speed > 24) {
    const isGliderZone = zone === 'gliderRamp';
    r.velY = isGliderZone ? 13.6 : 12.2;
    r.grounded = false;
    if (isGliderZone) {
      r.gliding = true;
      r.boostTimer = Math.max(r.boostTimer, 1.15);
      r.boostBonus = Math.max(r.boostBonus, 12);
      if (r.def.isPlayer) {
        sound.playGliderDeploy();
        haptics.pulse('both', 0.62, 160, true);
        worldState.onShowBanner?.('SOLAR GLIDER DEPLOYED! STICK Y PITCH', 1.25);
      }
    }
  }

  const wasOnAerial = r.onAerialShortcut;
  let effectiveSurfaceY = surfaceY;
  let matchedDeck = false;
  const uProg = r.segIdx / TRACK_SAMPLES;
  for (const sc of activeAerialShortcuts) {
    // Unlocked Crystal-Lock Overdrive Gate launches skiffs directly onto the upper aerial shortcut!
    if (
      sc.unlockedTimer > 0 &&
      r.grounded &&
      sc.gateIdx !== undefined &&
      (Math.abs(r.segIdx - sc.gateIdx) <= 3 || Math.abs(r.segIdx - sc.gateIdx) >= TRACK_SAMPLES - 3) &&
      Math.abs(r.lateral - sc.gateLat) <= 4.2
    ) {
      r.velY = Math.max(15.6, Math.sqrt(2 * 25 * (sc.height + 1.4)));
      r.grounded = false;
      r.gliding = true;
      r.boostTimer = Math.max(r.boostTimer, PHYSICS_CONFIG.CRYSTAL_LOCK_BOOST_SEC);
      r.boostBonus = Math.max(r.boostBonus, 20);
      if (r.def.isPlayer) {
        sound.playGliderDeploy();
        haptics.pulse('both', 0.72, 180, true);
        worldState.onShowBanner?.('OVERDRIVE GATE LAUNCH — UPPER SHORTCUT!', 1.25);
      }
    }

    if (uProg >= sc.start && uProg <= sc.end && Math.abs(r.lateral - sc.lateralShift) <= sc.width * 0.5 + 0.7) {
      const deckY = surfaceY + sc.height;
      if (r.pos.y >= deckY - 1.45) {
        effectiveSurfaceY = deckY;
        matchedDeck = true;
      }
      break;
    }
  }
  r.onAerialShortcut = matchedDeck;
  if (!wasOnAerial && matchedDeck && r.def.isPlayer && gpState.phase === 'racing') {
    gpState.aerialLandings = (gpState.aerialLandings || 0) + 1;
    awardSolarShards(10, true);
    worldState.onShowBanner?.('SKY-GLIDER SHORTCUT! +10 ☀ SHARDS', 1.15);
  }
  if (wasOnAerial && !matchedDeck && r.pos.y > surfaceY + 1.4) {
    r.grounded = false;
    r.gliding = true;
    r.velY = Math.max(r.velY, 1.8);
  }

  if (!r.grounded) {
    if (r.gliding) {
      const liftMult = skiffStats.gliderLift || 1.0;
      const glideGrav = -7.2 / liftMult;
      r.velY = clamp(r.velY + (glideGrav + r.gliderPitch * 24.0 * liftMult) * dt, -11.5, 17.5);
      r.gliderDeploy = lerp(r.gliderDeploy, 1.0, clamp(dt * 10, 0, 1));
    } else {
      r.velY -= 25 * dt;
      r.gliderDeploy = lerp(r.gliderDeploy, 0.0, clamp(dt * 10, 0, 1));
    }
    r.pos.y += r.velY * dt;
    if (r.pos.y <= effectiveSurfaceY + 0.05) {
      r.pos.y = effectiveSurfaceY + 0.05;
      r.velY = 0;
      r.grounded = true;
      r.gliding = false;
      r.gliderPitch = 0;
    }
  } else {
    r.gliderDeploy = lerp(r.gliderDeploy, 0.0, clamp(dt * 10, 0, 1));
    r.gliderPitch = lerp(r.gliderPitch, 0.0, clamp(dt * 10, 0, 1));
    r.pos.y = lerp(r.pos.y, effectiveSurfaceY + 0.05, clamp(dt * 14, 0, 1));
  }

  r.progress = r.segIdx / TRACK_SAMPLES;
  const quarter = Math.floor(r.progress * 4);
  if (quarter === r.furthestQuarter + 1) {
    if (r.def.isPlayer && gpState.mode === 'timeTrial' && !r.finished) {
      recordTimeTrialSectorSplit((r.lap - 1) * 4 + (quarter - 1));
    }
    r.furthestQuarter = quarter;
  } else if (r.furthestQuarter === 3 && quarter === 0 && r.progress < 0.15) {
    if (r.def.isPlayer && gpState.mode === 'timeTrial' && !r.finished) {
      recordTimeTrialSectorSplit((r.lap - 1) * 4 + 3);
      const completedLapSec = gpState.raceClock - ghostState.lapStartClock;
      if (completedLapSec > 2 && completedLapSec < ghostState.bestLapThisRun) {
        ghostState.bestLapThisRun = completedLapSec;
      }
      ghostState.lapStartClock = gpState.raceClock;
    }
    r.furthestQuarter = 0;
    r.lap++;
    if (r.lap > TOTAL_LAPS && !r.finished && gpState.phase !== 'tutorial') {
      r.finished = true;
      r.finishTime = gpState.raceClock;
      if (r.def.isPlayer) {
        worldState.onFinishPlayerRace?.();
      }
    } else if (r.def.isPlayer && !r.finished && gpState.phase !== 'tutorial') {
      if (gpState.mode === 'timeTrial') {
        r.ttFlaresLeft = 3;
        r.item = 'flare';
      }
      sound.playLapFanfare(false);
      worldState.onShowBanner?.(
        gpState.mode === 'timeTrial'
          ? `${r.lap === TOTAL_LAPS ? 'FINAL LAP' : `LAP ${r.lap}/${TOTAL_LAPS}`} · 3 SOLAR FLARES REFILLED!`
          : r.lap === TOTAL_LAPS
          ? 'FINAL LAP!'
          : `LAP ${r.lap}/${TOTAL_LAPS}`,
        1.6
      );
    }
  }
  const lapProgress = r.furthestQuarter === 0 && r.progress > 0.75 ? r.progress - 1.0 : r.progress;
  r.totalProgress = r.lap - 1 + lapProgress;

  const playerSkiffBody = worldState.playerSkiffBody;
  if (r.def.isPlayer && playerSkiffBody) {
    const ud = playerSkiffBody.userData;
    ud.turretGroup.position.z = lerp(ud.turretGroup.position.z, -2.26, dt * 10);
    ud.aegisRing.visible = r.aegisTimer > 0;
    if (r.aegisTimer > 0) {
      ud.aegisHalo.rotation.z += dt * 4.5;
    }

    const speedFrac = clamp(Math.abs(r.speed) / 52, 0, 1.35);
    const flameLen = 0.7 + speedFrac * 0.9 + (r.boostTimer > 0 ? 0.9 : 0);
    const thrInt = 0.52 + speedFrac * 0.62 + (r.boostTimer > 0 ? 0.5 : 0);
    for (const th of ud.thrusters) {
      th.innerFlame.scale.set(1, 1, flameLen);
      th.outerFlame.scale.set(1, 1, flameLen * 1.15);
      if (th.innerMat) th.innerMat.uniforms.uIntensity.value = thrInt;
      if (th.outerMat) th.outerMat.uniforms.uIntensity.value = thrInt * 0.88;
    }

    const brakeFlapTarget =
      (brakeOrDrift > 0.25 && !r.drifting) || (r.drifting && r.driftCharge >= 1.4) ? 1 : 0;
    r.airBrakeBlend = lerp(r.airBrakeBlend, brakeFlapTarget, clamp(dt * 12, 0, 1));
    if (ud.airBrakeFlaps) {
      for (const flap of ud.airBrakeFlaps) flap.rotation.x = r.airBrakeBlend * 0.68;
    }

    const sparkHex = r.driftCharge >= 1.6 ? 0xc084fc : r.driftCharge >= 0.7 ? 0xf5c542 : 0x38bdf8;
    const isDriftingSparks = r.drifting && r.driftCharge > 0.15;
    for (let s = 0; s < ud.driftSparks.length; s++) {
      const sp = ud.driftSparks[s];
      sp.visible = isDriftingSparks;
      if (sp.visible) {
        sp.rotation.y += dt * 14;
        sp.scale.setScalar(r.driftCharge >= 1.6 ? 1.45 : r.driftCharge >= 0.7 ? 1.15 : 0.85);
        sp.material.color.setHex(sparkHex);
        if (Math.random() < 0.7) {
          sp.getWorldPosition(_v3);
          _v4.set(
            -Math.sin(r.heading) * 14 + (Math.random() - 0.5) * 6,
            2 + Math.random() * 4,
            -Math.cos(r.heading) * 14 + (Math.random() - 0.5) * 6
          );
          spawnSpark(_v3, _v4, sparkHex, 0.28, 1.0, 14);
        }
      }
    }
    if ((r.boostTimer > 0 || r.aegisTimer > 0) && Math.random() < 0.45) {
      _v3.copy(r.pos).addScaledVector(tt, -1.8);
      _v3.y += 0.35;
      _v4.set((Math.random() - 0.5) * 4, 1.5, (Math.random() - 0.5) * 4);
      spawnSpark(_v3, _v4, r.aegisTimer > 0 ? 0xf5c542 : 0xf97316, 0.25, 1.15, 6);
    }
    windLinesGroup.visible = r.boostTimer > 0 || r.aegisTimer > 0 || r.gliding;
  } else if (!r.def.isPlayer) {
    r.mesh.userData.aegis.visible = r.aegisTimer > 0;
  }

  syncRacerTransform(r, dt, performance.now());
}
