/**
 * @fileoverview 60-second Proving Ground tutorial state machine and its
 * stage props, drill evaluation, reward, and cleanup lifecycle.
 */
import * as THREE from 'three';
import {
  TRACK_SAMPLES,
  STAGES,
  saveData,
  persistSaveData,
  gpState,
  worldState,
  awardSolarShards,
} from './constants.js';
import { sound, haptics } from './audio.js';
import {
  goldMat,
  goldGlowMat,
  spawnVoxelBurst,
  spawnShockwave,
} from './graphics.js';
import {
  stageGroup,
  trackPts,
  trackTangents,
  stageHazards,
  buildStageEnvironment,
} from './tracks.js';
import { renderCupHoloBoard } from './skiffs.js';

// =========================================================================
// 60-SECOND INTERACTIVE ROOKIE FLIGHT CHECK (NEO-MEROË PROVING GROUND)
// =========================================================================

export const PROVING_GROUND_STAGE = {
  ...STAGES[0],
  index: 0,
  name: 'Neo-Meroë Proving Ground',
  short: 'Proving Ground',
  trackHalfWidth: 13.8,
  forceStandardVariant: true,
  waypoints: [
    [0, 2, 0],
    [0, 2, -105],
    [45, 3, -185],
    [130, 5, -185],
    [195, 4, -105],
    [185, 2, -5],
    [120, 3, 65],
    [95, 3, 145],
    [25, 2, 185],
    [-45, 2, 130],
    [-35, 2, 50],
  ],
  specialZones: [
    { start: 0.45, end: 0.49, type: 'gliderRamp' },
    { start: 0.25, end: 0.29, type: 'boost' },
  ],
  aerialShortcuts: [
    { start: 0.50, end: 0.58, height: 6.8, lateralShift: 0, width: 10.5, cubeU: [0.53], style: 'solar' },
  ],
};

export const tutorialState = {
  active: false,
  step: 0, // 0: steer gates, 1: drift boost, 2: glider ring, 3: weapon drones, 4: complete
  gatesCleared: 0,
  driftComplete: false,
  gliderCleared: false,
  dronesDestroyed: 0,
  bonusAwarded: 0,
  ammoRefillTimer: 0,
  gates: [],
  skyRing: null,
  drones: [],
  tutorialPropGroup: null,
};

function ensurePropGroup() {
  if (tutorialState.tutorialPropGroup) {
    stageGroup.remove(tutorialState.tutorialPropGroup);
  }
  const grp = new THREE.Group();
  stageGroup.add(grp);
  tutorialState.tutorialPropGroup = grp;
  return grp;
}

export function setupTutorialProps(player) {
  const grp = ensurePropGroup();
  tutorialState.active = true;
  tutorialState.step = 0;
  tutorialState.gatesCleared = 0;
  tutorialState.driftComplete = false;
  tutorialState.gliderCleared = false;
  tutorialState.dronesDestroyed = 0;
  tutorialState.bonusAwarded = 0;
  tutorialState.ammoRefillTimer = 0;
  tutorialState.gates = [];
  tutorialState.drones = [];
  tutorialState.skyRing = null;

  // Step 0: 3 Golden Steering Adinkra Gates
  const gateUs = [0.08, 0.15, 0.22];
  gateUs.forEach((u, idx) => {
    const segIdx = Math.floor(u * TRACK_SAMPLES) % TRACK_SAMPLES;
    const p = trackPts[segIdx];
    const t = trackTangents[segIdx];
    const mat = new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.9 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(4.4, 0.28, 10, 28), mat);
    ring.position.set(p.x, p.y + 2.4, p.z);
    ring.lookAt(p.x + t.x * 10, p.y + 2.4 + t.y * 10, p.z + t.z * 10);
    grp.add(ring);
    tutorialState.gates.push({ mesh: ring, mat, pos: ring.position.clone(), passed: false, idx });
  });

  // Step 2: High-Altitude Solar Glider Sky Ring
  const skyIdx = Math.floor(0.54 * TRACK_SAMPLES) % TRACK_SAMPLES;
  const sp = trackPts[skyIdx];
  const st = trackTangents[skyIdx];
  const skyMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 });
  const skyRing = new THREE.Mesh(new THREE.TorusGeometry(5.2, 0.34, 10, 32), skyMat);
  skyRing.position.set(sp.x, sp.y + 6.9, sp.z);
  skyRing.lookAt(sp.x + st.x * 10, sp.y + 6.9 + st.y * 10, sp.z + st.z * 10);
  grp.add(skyRing);
  tutorialState.skyRing = { mesh: skyRing, mat: skyMat, pos: skyRing.position.clone(), passed: false };

  // Step 3: 3 Target Drones registered into stageHazards (compatible with wrist-cannon lock & Spacebar)
  const droneUs = [0.66, 0.74, 0.82];
  droneUs.forEach((u, idx) => {
    const segIdx = Math.floor(u * TRACK_SAMPLES) % TRACK_SAMPLES;
    const dp = trackPts[segIdx];
    const droneGroup = new THREE.Group();
    droneGroup.position.set(dp.x, dp.y + 2.1, dp.z);

    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.15, 0),
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 0.75,
        roughness: 0.2,
        metalness: 0.6,
      })
    );
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.65, 0.11, 8, 22), goldGlowMat);
    halo.rotation.x = Math.PI / 2;
    const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.18, 1.8, 8), goldMat);
    pylon.position.y = -1.2;
    droneGroup.add(core, halo, pylon);
    grp.add(droneGroup);

    const hazardObj = {
      kind: 'tutorialDrone',
      isTutorialDrone: true,
      droneIndex: idx,
      segIdx,
      pos: droneGroup.position,
      baseY: dp.y + 2.1,
      mesh: droneGroup,
      halo,
      disruptedTimer: 0,
      destroyed: false,
    };
    stageHazards.push(hazardObj);
    tutorialState.drones.push(hazardObj);
  });

  if (player) {
    player.item = 'spear';
    player.rouletteTimer = 0;
  }

  worldState.onTutorialDriftBoostReleased = (charge) => {
    if (!tutorialState.active || gpState.phase !== 'tutorial') return;
    if (tutorialState.step === 1 && charge >= 0.7) {
      tutorialState.driftComplete = true;
      tutorialState.step = 2;
      sound.playTutorialGateChime(1);
      haptics.pulse('both', 0.65, 160, true);
      worldState.onShowBanner?.('STEP 2 COMPLETE! HIT GLIDER RAMP AHEAD ->', 1.8);
    }
  };

  worldState.onTutorialDroneDestroyed = (hazardObj) => {
    if (!tutorialState.active || gpState.phase !== 'tutorial' || hazardObj.destroyed) return;
    hazardObj.destroyed = true;
    hazardObj.disruptedTimer = 9999;
    hazardObj.mesh.visible = false;
    tutorialState.dronesDestroyed++;
    sound.playTutorialGateChime(3);
    haptics.pulse('both', 0.75, 180, true);
    if (tutorialState.step === 3 && tutorialState.dronesDestroyed >= 3) {
      completeTutorialFlightCheck(player);
    } else if (player && tutorialState.dronesDestroyed < 3) {
      player.item = 'spear';
      player.rouletteTimer = 0;
      worldState.onShowBanner?.(`DRONE HIT (${tutorialState.dronesDestroyed}/3)!`, 1.1);
    }
  };
}

export function completeTutorialFlightCheck(player) {
  if (tutorialState.step === 4) return;
  tutorialState.step = 4;
  tutorialState.active = false;
  sound.playLapFanfare(true);
  haptics.pulse('both', 0.85, 280, true);
  if (player) {
    spawnVoxelBurst(player.pos, 0xf5c542, 28);
    spawnShockwave(player.pos, 0x10b981, 7.5);
  }

  let bonus = 0;
  if (!saveData.tutorialCompleted) {
    bonus = 500;
    saveData.tutorialCompleted = true;
    saveData.tutorialDismissed = true;
    awardSolarShards(bonus, true);
    persistSaveData();
  } else {
    saveData.tutorialDismissed = true;
    persistSaveData();
  }
  tutorialState.bonusAwarded = bonus;

  const bonusTxt = bonus > 0 ? `+${bonus} ☀ SOLAR SHARDS WELCOME BONUS!` : 'PROVING GROUND CLEARED!';
  worldState.onShowBanner?.(`FLIGHT CHECK COMPLETE! ${bonusTxt}`, 2.6);
  renderCupHoloBoard(
    'ROOKIE FLIGHT CHECK COMPLETE!',
    bonusTxt,
    [
      { left: '1. STEERING ADINKRA GATES', right: '3 / 3 PASSED', isPlayer: true },
      { left: '2. STAGE 2 POWER-DRIFT BOOST', right: 'CHARGED & RELEASED', isPlayer: true },
      { left: '3. SOLAR GLIDER SKY RING', right: 'CLEARED', isPlayer: true },
      { left: '4. WEAPON TARGET DRONES', right: '3 / 3 DESTROYED', isPlayer: true },
    ],
    'PRESS SPACE / GRIP OR MENU TO ENTER HANGAR & RACE'
  );
  worldState.onTutorialCompletedUI?.(bonus);
}

export function startTutorialFlightCheck(placeRacersCb, player) {
  buildStageEnvironment(0, PROVING_GROUND_STAGE);
  gpState.phase = 'tutorial';
  gpState.paused = false;
  gpState.raceClock = 0;
  placeRacersCb?.();
  setupTutorialProps(worldState.player || player);
  sound.playCountdownBeep(true);
  worldState.onShowBanner?.('STEP 1/4: FLY THROUGH 3 GOLDEN GATES!', 2.2);
}

export function updateTutorial(dt, nowMs, player) {
  if (!tutorialState.active || gpState.phase !== 'tutorial' || !player) return;

  // Gentle idle spin on rings & target drones
  for (const g of tutorialState.gates) {
    g.mesh.rotation.z += dt * 0.9;
  }
  if (tutorialState.skyRing) {
    tutorialState.skyRing.mesh.rotation.z -= dt * 1.1;
  }
  for (const d of tutorialState.drones) {
    if (!d.destroyed) {
      d.mesh.position.y = d.baseY + Math.sin(nowMs * 0.004 + d.droneIndex) * 0.45;
      d.halo.rotation.z += dt * 2.4;
      d.mesh.rotation.y += dt * 1.6;
    }
  }

  // Step 0: 3 Golden Adinkra Gates
  if (tutorialState.step === 0) {
    for (const g of tutorialState.gates) {
      if (g.passed) continue;
      const distXZ = Math.hypot(player.pos.x - g.pos.x, player.pos.z - g.pos.z);
      const distY = Math.abs(player.pos.y - g.pos.y);
      if (distXZ < 8.5 && distY < 6.0) {
        g.passed = true;
        g.mat.color.setHex(0x10b981);
        g.mat.opacity = 0.5;
        tutorialState.gatesCleared++;
        sound.playTutorialGateChime(0);
        spawnVoxelBurst(g.pos, 0x10b981, 16);
        if (tutorialState.gatesCleared >= 3) {
          tutorialState.step = 1;
          worldState.onShowBanner?.('STEP 2/4: HOLD SHIFT / L-TRIG + STEER TO POWER-DRIFT & RELEASE!', 2.4);
        } else {
          worldState.onShowBanner?.(`GATE ${tutorialState.gatesCleared}/3 CLEARED!`, 1.0);
        }
      }
    }
  }

  // Step 2: Solar Glider Ramp Sky Ring
  if (tutorialState.step === 2 && tutorialState.skyRing && !tutorialState.skyRing.passed) {
    const sr = tutorialState.skyRing;
    const dist = player.pos.distanceTo(sr.pos);
    const passedHigh = player.progress >= 0.53 && player.progress <= 0.58 && player.pos.y > sr.pos.y - 4.5;
    if (dist < 7.2 || passedHigh) {
      sr.passed = true;
      sr.mat.color.setHex(0x10b981);
      tutorialState.gliderCleared = true;
      tutorialState.step = 3;
      player.item = 'spear';
      player.rouletteTimer = 0;
      sound.playTutorialGateChime(2);
      spawnVoxelBurst(sr.pos, 0x38bdf8, 20);
      worldState.onShowBanner?.('STEP 4/4: AIM WRIST-CANNON OR PRESS SPACE TO BLAST 3 DRONES!', 2.6);
    }
  }

  // Keep player armed during Step 3 so misses never soft-lock
  if (tutorialState.step === 3 && !player.item && player.rouletteTimer <= 0 && tutorialState.dronesDestroyed < 3) {
    tutorialState.ammoRefillTimer += dt;
    if (tutorialState.ammoRefillTimer >= 0.9) {
      tutorialState.ammoRefillTimer = 0;
      player.item = 'spear';
    }
  } else {
    tutorialState.ammoRefillTimer = 0;
  }
}

export function getTutorialHudStatus() {
  if (gpState.phase !== 'tutorial') return null;
  if (tutorialState.step === 0) {
    return {
      step: 1,
      title: '1/4 · STEERING & THROTTLE CHECK',
      detail: `Fly through golden Adinkra gates (${tutorialState.gatesCleared}/3) · Yoke or A/D + W`,
    };
  }
  if (tutorialState.step === 1) {
    return {
      step: 2,
      title: '2/4 · POWER-DRIFT & BOOST CHECK',
      detail: 'Hold Drift (Shift / L-Trigger) while turning until orange/violet sparks burst, then release!',
    };
  }
  if (tutorialState.step === 2) {
    return {
      step: 3,
      title: '3/4 · SOLAR GLIDER RAMP CHECK',
      detail: 'Hit the cyan-gold ramp ahead and pitch gently through the elevated Sky Ring!',
    };
  }
  if (tutorialState.step === 3) {
    return {
      step: 4,
      title: '4/4 · WEAPON LOCK-ON & TARGET DRONES',
      detail: `Smash & blast 3 Target Drones (${tutorialState.dronesDestroyed}/3) · Wrist-Cannon Trigger or Space`,
    };
  }
  return {
    step: 4,
    title: 'ROOKIE FLIGHT CHECK COMPLETE!',
    detail: tutorialState.bonusAwarded > 0
      ? `Awarded +${tutorialState.bonusAwarded} ☀ Solar Shards! Ready for Grand Prix launch.`
      : 'All flight systems verified!',
  };
}

export function cleanupTutorial() {
  tutorialState.active = false;
  if (tutorialState.tutorialPropGroup) {
    stageGroup.remove(tutorialState.tutorialPropGroup);
    tutorialState.tutorialPropGroup = null;
  }
  worldState.onTutorialDriftBoostReleased = null;
  worldState.onTutorialDroneDestroyed = null;
}

export function skipTutorial() {
  saveData.tutorialDismissed = true;
  persistSaveData();
  cleanupTutorial();
}
