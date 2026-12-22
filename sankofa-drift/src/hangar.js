/**
 * @fileoverview Builds and updates the interactive 3D Hangar Hub, including
 * skiff inspection, workshop stations, leaderboard terminals, and launch controls.
 */
import * as THREE from 'three';
import {
  CALLSIGN_PRESETS,
  PLAYABLE_SKIFFS,
  PILOT_POOL,
  RIVAL_RADIO_LINES,
  CUP_CLASSES,
  SKIFF_PARTS,
  LIVERIES,
  NIGHT_STORM_VARIANTS,
  STAGES,
  saveData,
  persistSaveData,
  gpState,
  worldState,
  getActiveTrackVariantFlags,
  getSkiffById,
  getSelectedSkiff,
  getSelectedLivery,
  isSkiffUnlocked,
  getComputedPlayerStats,
  getActivePilotDefs,
  sanitizeCallsign,
  clamp,
  lerp,
  shortestAngleDiff,
  _up,
} from './constants.js';
import {
  socialState,
  getCurrentTrackApiParams,
  getSelectedRivalForCurrentTrack,
  fetchTrackLeaderboard,
  selectRivalGhost,
  loadChallengeByCode,
  setPilotCallsign,
} from './network.js';
import { sound, haptics } from './audio.js';
import {
  renderer,
  scene,
  camera,
  fog,
  hemiLight,
  dirLight,
  skyUniforms,
  updateStageEnvMap,
  updateCelestialVista,
  updateCelestialVistaAnim,
  pbrSets,
  extraMaps,
  getModelSubmesh,
  obsidianMat,
  goldMat,
  chromeMat,
  cyanGlowMat,
  goldGlowMat,
  violetGlowMat,
  createSelectiveGlowSprite,
  createInstancedContactShadows,
} from './graphics.js';
import {
  playerSkiffRoot,
  cockpitRig,
  applyPlayerSkiffStyle,
  buildShowcaseSkiffMesh,
  buildRivalSkiffMesh,
  vrMenuLaser,
  vrMenuDot,
  updateGauntletPose,
  xrControllers,
} from './skiffs.js';
import {
  addCanvasButton,
  drawHoloPanelBtn,
  drawComfortSettingsPanel,
  triggerFadeTransition,
} from './comfort.js';

// =========================================================================
// INTERACTIVE 3D AFROFUTURIST HANGAR BAY (HUB + 4 HOLO-CONSOLES + LEVER)
// =========================================================================

export const hangarGroup = new THREE.Group();
hangarGroup.visible = false;
scene.add(hangarGroup);
worldState.hangarGroup = hangarGroup;

const turntableSkiffAnchor = new THREE.Group();
const turntableRingGroup = new THREE.Group();
const hangarDoorL = new THREE.Group();
const hangarDoorR = new THREE.Group();
const launchLeverPivot = new THREE.Group();
let launchLeverHitbox = null;
let turntableSkiffMesh = null;
let beaconMat = null;

// Neighboring Rival Service Berth (Bay 02) & Blink-Teleport Arc Visuals
const rivalBerthGroup = new THREE.Group();
const rivalSkiffAnchor = new THREE.Group();
let rivalBerthSkiffMesh = null;
let rivalBerthActiveId = null;
let rivalPlacardCanvas = null;
let rivalPlacardCtx = null;
let rivalPlacardTex = null;

const BLINK_ARC_SEGMENTS = 16;
const blinkArcPositions = new Float32Array((BLINK_ARC_SEGMENTS + 1) * 3);
let blinkArcGeo = null;
let blinkArcLine = null;
let blinkLandingRing = null;
const _blinkTargetPos = new THREE.Vector3();

// Station camera presets (world coordinates inside the hangar bay)
export const HANGAR_STATIONS = {
  overview: { pos: new THREE.Vector3(0, 0.25, 6.4), yaw: 0 },
  inspect: { pos: new THREE.Vector3(0, 0.25, 4.1), yaw: 0 },
  launch: { pos: new THREE.Vector3(1.55, 0.25, -0.55), yaw: -0.58 },
  workshop: { pos: new THREE.Vector3(-1.55, 0.25, -0.35), yaw: 0.62 },
  leaderboard: { pos: new THREE.Vector3(2.35, 0.25, 1.35), yaw: -1.18 },
  comfort: { pos: new THREE.Vector3(-2.35, 0.25, 1.35), yaw: 1.18 },
};

export const hangarState = {
  built: false,
  station: 'overview',
  targetPos: new THREE.Vector3(0, 0.25, 6.4),
  currentYaw: 0,
  targetYaw: 0,
  snapLatch: false,
  triggerLatch: false,
  doorOpenProgress: 0,
  launching: false,
  launchTimer: 0,
  leverPullAngle: -0.45,
  hoveredConsoleId: null,
  hoveredButtonId: null,
  lbKeypadMode: false,
  lbKeypadTarget: 'callsign',
  lbKeypadBuffer: '',
  lbStatusMsg: 'SELECT A RECORD OR ENTER A 6-CHAR CODE',
  workshopMessage: '',
  blinkAiming: false,
  blinkValid: false,
  onLaunchAction: null,
  onStartTutorialAction: null,
  onSyncUI: null,
};

const consoles = {};
const consoleList = [];
const teleportPads = [];
const interactables = [];
const hangarHits = [];

function intersectHangarObjects(raycaster) {
  hangarHits.length = 0;
  return raycaster.intersectObjects(interactables, false, hangarHits);
}

function createHoloConsole(id, pos, lookAtPos, title, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 680;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const group = new THREE.Group();
  group.position.copy(pos);
  group.lookAt(lookAtPos);

  const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.26, 0.86, 12), obsidianMat);
  ped.position.y = -1.04;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.03, 8, 18), goldMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = -0.64;

  const frame = new THREE.Mesh(
    new THREE.PlaneGeometry(2.56, 1.72),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22, side: THREE.DoubleSide })
  );
  frame.position.z = -0.012;

  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.48, 1.65),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
  );
  plane.userData.consoleId = id;

  group.add(ped, collar, frame, plane);
  hangarGroup.add(group);
  interactables.push(plane);

  const entry = {
    id,
    title,
    group,
    plane,
    frame,
    baseY: pos.y,
    canvas,
    ctx,
    tex,
    dirty: true,
    buttons: [],
    hoveredId: null,
    drawFn,
  };
  consoles[id] = entry;
  consoleList.push(entry);
  return entry;
}

function addHangarTeleportPad(stationId, x, z, label) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.66, 24),
    new THREE.MeshBasicMaterial({ color: 0xf5c542, side: THREE.DoubleSide, transparent: true, opacity: 0.72 })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(x, 0.045, z);
  const core = new THREE.Mesh(
    new THREE.CircleGeometry(0.42, 24),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.28 })
  );
  core.rotation.x = -Math.PI / 2;
  core.position.set(x, 0.04, z);
  core.userData.teleportStation = stationId;
  core.userData.label = label;
  hangarGroup.add(ring, core);
  interactables.push(core);
  teleportPads.push({ stationId, ring, core });
}

function buildHangarGeometry() {
  if (hangarState.built) return;
  hangarState.built = true;

  // 1. Bay Floor (High-Contrast Glossy/Matte Paver Reflections) & Carved Kente Turntable
  const cloneRepeat = (tex, rx, ry) => {
    if (!tex) return null;
    const c = tex.clone();
    c.wrapS = THREE.RepeatWrapping;
    c.wrapT = THREE.RepeatWrapping;
    c.repeat.set(rx, ry);
    c.needsUpdate = true;
    return c;
  };
  const floorTex = cloneRepeat(pbrSets.asphalt?.albedo, 8, 8);
  const floorNorm = cloneRepeat(extraMaps.paver_normal || pbrSets.asphalt?.normal, 8, 8);
  const floorRough = cloneRepeat(extraMaps.paver_roughness || pbrSets.asphalt?.roughness, 8, 8);
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0x262136,
    map: floorTex,
    normalMap: floorNorm,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: floorRough,
    roughness: extraMaps.paver_roughness ? 0.94 : 0.42,
    metalness: 0.28,
  });
  const floor = new THREE.Mesh(new THREE.CircleGeometry(24, 48), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  hangarGroup.add(floor);

  const kenteRingMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    map: extraMaps.kente_curb || null,
    roughness: 0.35,
    metalness: 0.45,
  });
  const outerRing = new THREE.Mesh(new THREE.RingGeometry(3.75, 4.35, 48), kenteRingMat);
  outerRing.rotation.x = -Math.PI / 2;
  outerRing.position.y = 0.02;
  hangarGroup.add(outerRing);

  const neonFloorRing = new THREE.Mesh(new THREE.TorusGeometry(3.72, 0.045, 8, 48), cyanGlowMat);
  neonFloorRing.rotation.x = Math.PI / 2;
  neonFloorRing.position.y = 0.04;
  hangarGroup.add(neonFloorRing);

  // Rotating Turntable Plinth
  const plinthMat = new THREE.MeshStandardMaterial({
    color: 0x151125,
    map: pbrSets.stone_relief?.albedo || null,
    normalMap: pbrSets.stone_relief?.normal || null,
    roughness: 0.38,
    metalness: 0.4,
  });
  const platter = new THREE.Mesh(new THREE.CylinderGeometry(3.35, 3.65, 0.28, 36), plinthMat);
  platter.position.y = 0.14;
  platter.receiveShadow = true;
  const platterTrim = new THREE.Mesh(new THREE.TorusGeometry(3.38, 0.055, 8, 36), goldMat);
  platterTrim.rotation.x = Math.PI / 2;
  platterTrim.position.y = 0.28;
  turntableRingGroup.add(platter, platterTrim);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.32, 8), goldMat);
    strut.position.set(Math.cos(a) * 3.1, 0.16, Math.sin(a) * 3.1);
    turntableRingGroup.add(strut);
  }
  turntableSkiffAnchor.position.set(0, 0.32, 0);
  turntableRingGroup.add(turntableSkiffAnchor);
  hangarGroup.add(turntableRingGroup);

  // 2. Sculpted Afrofuturist Bay Arches (reusing meroe_arch.glb when loaded)
  const archSpan = getModelSubmesh('meroe_arch', 'span') || getModelSubmesh('meroe_arch', 'arch');
  const archBaseMat = new THREE.MeshStandardMaterial({
    color: 0x261d3a,
    map: pbrSets.stone_relief?.albedo || null,
    normalMap: pbrSets.stone_relief?.normal || null,
    roughness: 0.55,
    metalness: 0.32,
  });
  const archAngles = [-1.95, -1.25, -0.58, 0.58, 1.25, 1.95];
  archAngles.forEach((ang, idx) => {
    const rad = 11.8;
    const x = Math.sin(ang) * rad;
    const z = Math.cos(ang) * -rad;
    if (archSpan) {
      const m = new THREE.Mesh(archSpan, archBaseMat);
      m.position.set(x, 0, z);
      m.lookAt(0, 0, 0);
      m.scale.setScalar(0.88);
      hangarGroup.add(m);
    } else {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.9, 6.2, 0.9), archBaseMat);
      col.position.set(x, 3.1, z);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.35, 1.3), goldMat);
      cap.position.set(x, 6.3, z);
      hangarGroup.add(col, cap);
    }
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 4.6, 0.14),
      idx % 2 === 0 ? goldGlowMat : cyanGlowMat
    );
    strip.position.set(x * 0.9, 2.3, z * 0.9);
    hangarGroup.add(strip);
  });

  // Overhead Illuminated Hangar Halo Canopy
  const haloRing = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.12, 8, 48), goldGlowMat);
  haloRing.rotation.x = Math.PI / 2;
  haloRing.position.set(0, 6.6, 0);
  const innerHalo = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.08, 8, 40), cyanGlowMat);
  innerHalo.rotation.x = Math.PI / 2;
  innerHalo.position.set(0, 6.5, 0);
  hangarGroup.add(haloRing, innerHalo);

  // Warm showcase accent light over centerpiece skiff
  const bayGlow = createSelectiveGlowSprite(0xf5c542, 6.5, 0.38);
  bayGlow.position.set(0, 4.4, 0);
  hangarGroup.add(bayGlow);

  // 3. Sliding Afrofuturist Hangar Blast Doors (z = -14.8)
  const doorMat = new THREE.MeshStandardMaterial({
    color: 0x161224,
    map: pbrSets.stone_relief?.albedo || null,
    normalMap: pbrSets.stone_relief?.normal || null,
    roughness: 0.36,
    metalness: 0.65,
  });
  const doorGeo = new THREE.BoxGeometry(6.8, 7.6, 0.65);
  const stripeGeo = new THREE.BoxGeometry(6.2, 0.24, 0.72);
  const leftPanel = new THREE.Mesh(doorGeo, doorMat);
  leftPanel.position.y = 3.8;
  const leftStripe = new THREE.Mesh(stripeGeo, goldMat);
  leftStripe.position.y = 3.6;
  const leftGlow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 6.2, 0.75), cyanGlowMat);
  leftGlow.position.set(3.25, 3.6, 0);
  hangarDoorL.add(leftPanel, leftStripe, leftGlow);
  hangarDoorL.position.set(-3.45, 0, -14.8);

  const rightPanel = new THREE.Mesh(doorGeo, doorMat);
  rightPanel.position.y = 3.8;
  const rightStripe = new THREE.Mesh(stripeGeo, goldMat);
  rightStripe.position.y = 3.6;
  const rightGlow = new THREE.Mesh(new THREE.BoxGeometry(0.16, 6.2, 0.75), cyanGlowMat);
  rightGlow.position.set(-3.25, 3.6, 0);
  hangarDoorR.add(rightPanel, rightStripe, rightGlow);
  hangarDoorR.position.set(3.45, 0, -14.8);

  const headerBeam = new THREE.Mesh(new THREE.BoxGeometry(15.2, 1.1, 1.1), obsidianMat);
  headerBeam.position.set(0, 8.15, -14.8);
  beaconMat = new THREE.MeshBasicMaterial({ color: 0xf5c542 });
  const beaconL = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), beaconMat);
  beaconL.position.set(-5.2, 8.15, -14.2);
  const beaconR = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), beaconMat);
  beaconR.position.set(5.2, 8.15, -14.2);
  hangarGroup.add(hangarDoorL, hangarDoorR, headerBeam, beaconL, beaconR);

  // 4. Physical 3D Launch Lever Pedestal beside Launch Console
  const leverBase = new THREE.Group();
  leverBase.position.set(2.15, 0, -2.55);
  const levStand = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.92, 12), obsidianMat);
  levStand.position.y = 0.46;
  const levCollar = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 8, 16), goldMat);
  levCollar.rotation.x = Math.PI / 2;
  levCollar.position.y = 0.92;
  launchLeverPivot.position.set(0, 0.94, 0);
  launchLeverPivot.rotation.x = -0.45;
  const levArm = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.42, 10), chromeMat);
  levArm.position.y = 0.21;
  const levHandle = new THREE.Mesh(
    new THREE.CapsuleGeometry(0.042, 0.18, 6, 10),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xb91c1c,
      emissiveIntensity: 0.65,
      roughness: 0.2,
      metalness: 0.5,
    })
  );
  levHandle.rotation.z = Math.PI / 2;
  levHandle.position.y = 0.42;
  launchLeverHitbox = new THREE.Mesh(
    new THREE.SphereGeometry(0.26, 10, 8),
    new THREE.MeshBasicMaterial({ visible: false })
  );
  launchLeverHitbox.position.y = 0.36;
  launchLeverHitbox.userData.isLaunchLever = true;
  launchLeverPivot.add(levArm, levHandle, launchLeverHitbox);
  leverBase.add(levStand, levCollar, launchLeverPivot);
  hangarGroup.add(leverBase);
  interactables.push(launchLeverHitbox);

  // 5. Floor Teleport Pads
  addHangarTeleportPad('overview', 0, 5.9, 'Overview');
  addHangarTeleportPad('launch', 1.65, -0.7, 'Launch');
  addHangarTeleportPad('workshop', -1.65, -0.5, 'Workshop');
  addHangarTeleportPad('leaderboard', 2.45, 1.35, 'Leaderboard');
  addHangarTeleportPad('comfort', -2.45, 1.35, 'VR Comfort');

  // 6. Four Interactive Holo-Consoles
  createHoloConsole('launch', new THREE.Vector3(3.45, 1.48, -3.45), new THREE.Vector3(0.4, 1.48, 2.0), 'RACE LAUNCH CONSOLE', drawLaunchConsole);
  createHoloConsole('workshop', new THREE.Vector3(-3.45, 1.48, -3.15), new THREE.Vector3(-0.4, 1.48, 2.0), 'SKIFF WORKSHOP', drawWorkshopConsole);
  createHoloConsole('leaderboard', new THREE.Vector3(4.95, 1.48, 0.85), new THREE.Vector3(-1.2, 1.48, 1.2), 'GLOBAL RECORDS', drawLeaderboardConsole);
  createHoloConsole('comfort', new THREE.Vector3(-4.95, 1.48, 0.85), new THREE.Vector3(1.2, 1.48, 1.2), 'VR COMFORT', drawComfortConsole);

  // 7. Lived-In Hangar Bay Micro-Clutter & Batched Radial AO Contact Shadows
  const hShadows = [
    { x: 0, y: 0.025, z: 0, sx: 8.6, sz: 8.6, yaw: 0 },
    { x: 2.15, y: 0.025, z: -2.55, sx: 0.95, sz: 0.95, yaw: 0 },
  ];
  const hBollardGeo = getModelSubmesh('pit_clutter_pack', 'bollard');
  const hCratesGeo = getModelSubmesh('pit_clutter_pack', 'crates');
  const hPlanterGeo = getModelSubmesh('pit_clutter_pack', 'planter');

  const placeHangarInstanced = (geo, mat, placements, shadowW, shadowL) => {
    if (!geo || placements.length === 0) return;
    const im = new THREE.InstancedMesh(geo, mat, placements.length);
    const m4 = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    placements.forEach((p, idx) => {
      pos.set(p.x, 0, p.z);
      q.setFromAxisAngle(_up, p.yaw);
      sc.setScalar(p.s || 1);
      m4.compose(pos, q, sc);
      im.setMatrixAt(idx, m4);
      hShadows.push({ x: p.x, y: 0.025, z: p.z, sx: shadowW * (p.s || 1), sz: shadowL * (p.s || 1), yaw: p.yaw });
    });
    im.count = placements.length;
    im.instanceMatrix.needsUpdate = true;
    im.receiveShadow = true;
    hangarGroup.add(im);
  };

  placeHangarInstanced(
    hBollardGeo,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: extraMaps.hazard_chevron || null,
      roughness: 0.42,
      metalness: 0.24,
      vertexColors: true,
    }),
    [
      { x: -5.8, z: -12.6, yaw: 0.22, s: 0.95 },
      { x: 5.8, z: -12.6, yaw: -0.22, s: 0.95 },
      { x: -8.8, z: -6.5, yaw: 1.12, s: 0.9 },
      { x: 8.8, z: -6.5, yaw: -1.12, s: 0.9 },
    ],
    3.4,
    1.3
  );
  placeHangarInstanced(
    hCratesGeo,
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      map: pbrSets.gold_metal?.albedo || null,
      normalMap: pbrSets.gold_metal?.normal || null,
      roughness: 0.46,
      metalness: 0.44,
      vertexColors: true,
    }),
    [
      { x: -8.2, z: -2.4, yaw: 0.85, s: 0.95 },
      { x: 8.4, z: -2.6, yaw: -0.95, s: 0.95 },
      { x: -6.8, z: 6.2, yaw: 2.35, s: 0.9 },
      { x: 6.8, z: 6.2, yaw: -2.35, s: 0.9 },
    ],
    4.2,
    2.2
  );
  placeHangarInstanced(
    hPlanterGeo,
    new THREE.MeshStandardMaterial({
      color: 0x2d7a47,
      map: pbrSets.stone_relief?.albedo || null,
      normalMap: pbrSets.stone_relief?.normal || null,
      roughness: 0.76,
      metalness: 0.08,
      vertexColors: true,
    }),
    [
      { x: -5.4, z: 4.8, yaw: 0.55, s: 0.92 },
      { x: 5.4, z: 4.8, yaw: -0.55, s: 0.92 },
      { x: -7.2, z: -9.4, yaw: 0.4, s: 0.92 },
      { x: 7.2, z: -9.4, yaw: -0.4, s: 0.92 },
    ],
    3.0,
    1.8
  );

  const hangarShadowMesh = createInstancedContactShadows(hShadows, 0.58);
  if (hangarShadowMesh) hangarGroup.add(hangarShadowMesh);

  // 8. Neighboring Rival Service Berth (Bay 02 — Lived-in Rivalry Continuity)
  rivalBerthGroup.position.set(-7.35, 0, -5.85);
  rivalBerthGroup.rotation.y = 0.62;
  const berthPad = new THREE.Mesh(
    new THREE.CylinderGeometry(2.55, 2.78, 0.14, 28),
    obsidianMat
  );
  berthPad.position.y = 0.07;
  const berthRing = new THREE.Mesh(
    new THREE.TorusGeometry(2.58, 0.04, 8, 32),
    cyanGlowMat
  );
  berthRing.rotation.x = Math.PI / 2;
  berthRing.position.y = 0.15;
  rivalSkiffAnchor.position.set(0, 0.28, 0);

  rivalPlacardCanvas = document.createElement('canvas');
  rivalPlacardCanvas.width = 640;
  rivalPlacardCanvas.height = 192;
  rivalPlacardCtx = rivalPlacardCanvas.getContext('2d');
  rivalPlacardTex = new THREE.CanvasTexture(rivalPlacardCanvas);
  rivalPlacardTex.colorSpace = THREE.SRGBColorSpace;
  const placardPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 0.82),
    new THREE.MeshBasicMaterial({ map: rivalPlacardTex, transparent: true, side: THREE.DoubleSide })
  );
  placardPlane.position.set(0, 2.48, -0.35);
  rivalBerthGroup.add(berthPad, berthRing, rivalSkiffAnchor, placardPlane);
  hangarGroup.add(rivalBerthGroup);

  // 9. Comfort Blink-Teleport Parabolic Arc & Floor Target Ring
  blinkArcGeo = new THREE.BufferGeometry();
  blinkArcGeo.setAttribute('position', new THREE.BufferAttribute(blinkArcPositions, 3));
  blinkArcLine = new THREE.Line(
    blinkArcGeo,
    new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92 })
  );
  blinkArcLine.frustumCulled = false;
  blinkArcLine.visible = false;

  blinkLandingRing = new THREE.Mesh(
    new THREE.RingGeometry(0.36, 0.54, 24),
    new THREE.MeshBasicMaterial({
      color: 0xf5c542,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
    })
  );
  blinkLandingRing.rotation.x = -Math.PI / 2;
  blinkLandingRing.visible = false;
  hangarGroup.add(blinkArcLine, blinkLandingRing);
}

// -------------------------------------------------------------------------
// Console 1: Race Launch Console Drawing
// -------------------------------------------------------------------------
function drawConsoleFrame(ctx, W, H, subtitle, title) {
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
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText(subtitle, 32, 42);
  ctx.fillStyle = '#f5c542';
  ctx.font = '900 30px system-ui, sans-serif';
  ctx.fillText(title, 32, 76);
}

function drawLaunchConsole(c) {
  const ctx = c.ctx;
  const W = 1024;
  const H = 680;
  c.buttons = [];
  drawConsoleFrame(ctx, W, H, 'RACE CONTROL & CIRCUIT SELECTOR', 'SANKOFA GRAND PRIX LAUNCH');

  const h = c.hoveredId;
  const modes = [
    { id: 'cup', label: 'GRAND PRIX CUP' },
    { id: 'single', label: 'SINGLE STAGE' },
    { id: 'timeTrial', label: 'TIME TRIAL (GHOST)' },
  ];
  modes.forEach((m, i) => {
    const bx = 32 + i * 324;
    const bid = `ln_mode_${m.id}`;
    drawHoloPanelBtn(ctx, h, bid, bx, 102, 310, 48, m.label, {
      active: gpState.mode === m.id,
      activeBorder: '#f5c542',
    });
    addCanvasButton(c.buttons, bid, bx, 102, 310, 48, () => {
      worldState.onSetRaceMode?.(m.id);
      markAllHangarConsolesDirty();
    });
  });

  const classes = [
    { id: '150cc', label: '150cc SOLAR' },
    { id: '200cc', label: '200cc ECLIPSE' },
    { id: '200cc_mirror', label: '200cc MIRROR-R' },
  ];
  classes.forEach((cl, i) => {
    const bx = 32 + i * 324;
    const bid = `ln_cls_${cl.id}`;
    drawHoloPanelBtn(ctx, h, bid, bx, 166, 310, 44, cl.label, {
      active: gpState.cupClass === cl.id,
      activeBorder: '#38bdf8',
      font: '800 16px system-ui, sans-serif',
    });
    addCanvasButton(c.buttons, bid, bx, 166, 310, 44, () => {
      worldState.onSetCupClass?.(cl.id);
      markAllHangarConsolesDirty();
    });
  });

  ctx.textAlign = 'left';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('CIRCUIT (ALL 5 STAGES)', 32, 240);

  STAGES.forEach((st, idx) => {
    const bx = 32 + idx * 194;
    const bid = `ln_stage_${idx}`;
    drawHoloPanelBtn(ctx, h, bid, bx, 252, 182, 58, `${idx + 1}. ${st.short.toUpperCase()}`, {
      active: gpState.stageIndex === idx,
      activeBorder: '#f5c542',
      font: '800 14px system-ui, sans-serif',
    });
    addCanvasButton(c.buttons, bid, bx, 252, 182, 58, () => {
      gpState.stageIndex = idx;
      if (gpState.mode === 'cup') worldState.onSetRaceMode?.('single');
      else worldState.onRefreshVariantControlsUI?.();
      fetchTrackLeaderboard();
      markAllHangarConsolesDirty();
    });
  });

  const { isReverse, isNightStorm } = getActiveTrackVariantFlags();
  const stormLabel = NIGHT_STORM_VARIANTS[STAGES[gpState.stageIndex].theme]?.variantTitle || 'Night Storm';

  drawHoloPanelBtn(ctx, h, 'ln_dir_fwd', 32, 332, 232, 46, 'FORWARD CIRCUIT', {
    active: !isReverse,
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(c.buttons, 'ln_dir_fwd', 32, 332, 232, 46, () => {
    worldState.onSetTrackDirection?.(false);
    markAllHangarConsolesDirty();
  });

  drawHoloPanelBtn(ctx, h, 'ln_dir_rev', 278, 332, 232, 46, 'REVERSE (R-CIRCUIT)', {
    active: isReverse,
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(c.buttons, 'ln_dir_rev', 278, 332, 232, 46, () => {
    worldState.onSetTrackDirection?.(true);
    markAllHangarConsolesDirty();
  });

  drawHoloPanelBtn(ctx, h, 'ln_w_day', 534, 332, 224, 46, 'DAY / TWILIGHT', {
    active: !isNightStorm,
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(c.buttons, 'ln_w_day', 534, 332, 224, 46, () => {
    worldState.onSetWeatherMode?.('day');
    markAllHangarConsolesDirty();
  });

  drawHoloPanelBtn(ctx, h, 'ln_w_ns', 770, 332, 222, 46, stormLabel.toUpperCase().slice(0, 18), {
    active: isNightStorm,
    font: '800 14px system-ui, sans-serif',
  });
  addCanvasButton(c.buttons, 'ln_w_ns', 770, 332, 222, 46, () => {
    worldState.onSetWeatherMode?.('nightStorm');
    markAllHangarConsolesDirty();
  });

  // Rookie Flight Check (60s Interactive Tutorial) Button
  const tutLabel = saveData.tutorialCompleted
    ? 'REPLAY PROVING GROUND (60s FLIGHT CHECK)'
    : 'ROOKIE FLIGHT CHECK (60s TUTORIAL · +500 ☀ BONUS)';
  drawHoloPanelBtn(ctx, h, 'ln_tutorial', 32, 404, 960, 62, tutLabel, {
    active: !saveData.tutorialCompleted,
    activeFill: 'rgba(56, 189, 248, 0.24)',
    activeBorder: '#38bdf8',
    border: '#38bdf8',
    font: '900 20px system-ui, sans-serif',
  });
  addCanvasButton(c.buttons, 'ln_tutorial', 32, 404, 960, 62, () => {
    hangarState.onStartTutorialAction?.();
  });

  // Big Gold Launch Button
  const launchTitle =
    gpState.mode === 'cup'
      ? `LAUNCH 5-STAGE GRAND PRIX (${CUP_CLASSES[gpState.cupClass].short})`
      : gpState.mode === 'timeTrial'
      ? `LAUNCH TIME TRIAL · ${STAGES[gpState.stageIndex].short.toUpperCase()}`
      : `LAUNCH STAGE ${gpState.stageIndex + 1} · ${STAGES[gpState.stageIndex].short.toUpperCase()}`;

  drawHoloPanelBtn(ctx, h, 'ln_go', 32, 488, 960, 128, `▶  ${launchTitle}`, {
    active: true,
    activeFill: 'rgba(245, 197, 66, 0.34)',
    activeBorder: '#f5c542',
    font: '900 26px system-ui, sans-serif',
    textColor: '#fff8df',
  });
  addCanvasButton(c.buttons, 'ln_go', 32, 488, 960, 128, () => {
    triggerHangarLaunch();
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '700 15px system-ui, sans-serif';
  ctx.fillText('TIP: PULL THE PHYSICAL RED LAUNCH LEVER BESIDE THIS CONSOLE IN VR TO OPEN THE BAY DOORS!', W / 2, H - 22);
  c.tex.needsUpdate = true;
}

// -------------------------------------------------------------------------
// Console 2: Skiff Workshop & Livery Terminal
// -------------------------------------------------------------------------
function drawWorkshopConsole(c) {
  const ctx = c.ctx;
  const W = 1024;
  const H = 680;
  c.buttons = [];
  drawConsoleFrame(ctx, W, H, 'LIVE TURNTABLE PREVIEW & ENGINEERING', 'SKIFF WORKSHOP & LIVERY STUDIO');

  ctx.textAlign = 'right';
  ctx.fillStyle = '#fde047';
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText(`☀ ${saveData.solarShards || 0} SHARDS`, W - 36, 68);

  const h = c.hoveredId;
  // Skiff selector row
  PLAYABLE_SKIFFS.forEach((sk, idx) => {
    const unlocked = isSkiffUnlocked(sk.id);
    const selected = saveData.selectedSkiff === sk.id;
    const bx = 32 + idx * 324;
    const bid = `ws_skiff_${sk.id}`;
    drawHoloPanelBtn(ctx, h, bid, bx, 96, 310, 62, unlocked ? `${sk.short} · ${sk.role.split(' ')[0]}` : `🔒 ${sk.short}`, {
      active: selected,
      activeBorder: '#f5c542',
      font: '800 17px system-ui, sans-serif',
    });
    addCanvasButton(c.buttons, bid, bx, 96, 310, 62, () => {
      if (!unlocked) return;
      saveData.selectedSkiff = sk.id;
      persistSaveData();
      if (worldState.racers?.[0]) worldState.racers[0].def = getActivePilotDefs(sk.id)[0];
      applyPlayerSkiffStyle(getSelectedSkiff());
      refreshHangarSkiff();
      hangarState.workshopMessage = `EQUIPPED ${sk.name.toUpperCase()}`;
      markAllHangarConsolesDirty();
    });
  });

  // 4-Stat Telemetry Bars
  const stats = getComputedPlayerStats(saveData.selectedSkiff);
  const bars = [
    ['TOP SPEED', stats.bars.topSpeed, '#38bdf8'],
    ['ACCEL', stats.bars.accel, '#f59e0b'],
    ['DRIFT', stats.bars.drift, '#c084fc'],
    ['GLIDER', stats.bars.lift, '#10b981'],
  ];
  bars.forEach(([lbl, pct, col], i) => {
    const bx = 32 + i * 242;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillText(`${lbl} ${pct}%`, bx, 184);
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    ctx.fillRect(bx, 192, 224, 14);
    ctx.fillStyle = col;
    ctx.fillRect(bx, 192, (224 * pct) / 100, 14);
  });

  // Modular Parts Grid (3 columns x 3 tiers)
  const slots = [
    { key: 'core', title: 'THRUSTER CORE' },
    { key: 'fins', title: 'STABILIZER FINS' },
    { key: 'wings', title: 'GLIDER WINGS' },
  ];
  slots.forEach((slotObj, colIdx) => {
    const cx = 32 + colIdx * 324;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 15px system-ui, sans-serif';
    ctx.fillText(slotObj.title, cx, 236);

    SKIFF_PARTS[slotObj.key].forEach((part, rIdx) => {
      const ry = 248 + rIdx * 56;
      const owned = gpState.debugUnlockAll || (saveData.unlockedParts || []).includes(part.id);
      const eq = saveData.equippedParts?.[slotObj.key] === part.id;
      const tag = eq ? 'ON' : owned ? 'EQUIP' : `☀${part.cost}`;
      const bid = `ws_part_${part.id}`;
      drawHoloPanelBtn(ctx, h, bid, cx, ry, 310, 46, `${part.short.toUpperCase()} · ${tag}`, {
        active: eq,
        activeFill: 'rgba(16, 185, 129, 0.28)',
        activeBorder: '#10b981',
        font: '800 15px system-ui, sans-serif',
      });
      addCanvasButton(c.buttons, bid, cx, ry, 310, 46, () => {
        if (!owned) {
          if ((saveData.solarShards || 0) < part.cost) {
            hangarState.workshopMessage = `NEED ${part.cost} SHARDS FOR ${part.short.toUpperCase()}`;
            sound.playButtonChime(240);
            markAllHangarConsolesDirty();
            return;
          }
          saveData.solarShards -= part.cost;
          if (!saveData.unlockedParts.includes(part.id)) saveData.unlockedParts.push(part.id);
        }
        saveData.equippedParts[slotObj.key] = part.id;
        persistSaveData();
        applyPlayerSkiffStyle(getSelectedSkiff());
        refreshHangarSkiff();
        hangarState.workshopMessage = `MOUNTED ${part.name.toUpperCase()}`;
        markAllHangarConsolesDirty();
      });
    });
  });

  // Livery Studio Row
  ctx.textAlign = 'left';
  ctx.fillStyle = '#f5c542';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('AFROFUTURIST HULL LIVERY & PLASMA PLUME', 32, 444);

  LIVERIES.forEach((liv, idx) => {
    const owned = gpState.debugUnlockAll || (saveData.unlockedLiveries || []).includes(liv.id);
    const eq = saveData.selectedLivery === liv.id;
    const bx = 32 + idx * 194;
    const tag = eq ? 'ACTIVE' : owned ? 'APPLY' : `☀${liv.cost}`;
    const bid = `ws_liv_${liv.id}`;
    drawHoloPanelBtn(ctx, h, bid, bx, 456, 182, 74, `${liv.short.split(' ')[0].toUpperCase()} (${tag})`, {
      active: eq,
      activeBorder: '#f5c542',
      font: '800 14px system-ui, sans-serif',
    });
    addCanvasButton(c.buttons, bid, bx, 456, 182, 74, () => {
      if (!owned) {
        if ((saveData.solarShards || 0) < liv.cost) {
          hangarState.workshopMessage = `NEED ${liv.cost} SHARDS FOR ${liv.short.toUpperCase()}`;
          sound.playButtonChime(240);
          markAllHangarConsolesDirty();
          return;
        }
        saveData.solarShards -= liv.cost;
        if (!saveData.unlockedLiveries.includes(liv.id)) saveData.unlockedLiveries.push(liv.id);
      }
      saveData.selectedLivery = liv.id;
      persistSaveData();
      applyPlayerSkiffStyle(getSelectedSkiff());
      refreshHangarSkiff();
      hangarState.workshopMessage = `APPLIED ${liv.name.toUpperCase()}`;
      markAllHangarConsolesDirty();
    });
  });

  drawHoloPanelBtn(
    ctx,
    h,
    'ws_dbg',
    32,
    552,
    460,
    52,
    `UNLOCK ALL TRACKS & SKIFFS: ${gpState.debugUnlockAll ? 'ON' : 'OFF'}`,
    { active: gpState.debugUnlockAll, activeBorder: '#38bdf8', font: '800 15px system-ui, sans-serif' }
  );
  addCanvasButton(c.buttons, 'ws_dbg', 32, 552, 460, 52, () => {
    gpState.debugUnlockAll = !gpState.debugUnlockAll;
    markAllHangarConsolesDirty();
  });

  drawHoloPanelBtn(ctx, h, 'ws_inspect', 516, 552, 476, 52, 'INSPECT TURNTABLE SKIFF UP CLOSE', {
    active: hangarState.station === 'inspect',
    activeBorder: '#f5c542',
    font: '800 15px system-ui, sans-serif',
  });
  addCanvasButton(c.buttons, 'ws_inspect', 516, 552, 476, 52, () => {
    setHangarStation(hangarState.station === 'inspect' ? 'workshop' : 'inspect');
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#a7f3d0';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText(hangarState.workshopMessage || 'CHANGES APPEAR LIVE ON THE CENTERPIECE SOLAR SKIFF', W / 2, H - 22);
  c.tex.needsUpdate = true;
}

// -------------------------------------------------------------------------
// Console 3: Global Leaderboard & Rival Challenge Terminal
// -------------------------------------------------------------------------
function drawLeaderboardConsole(c) {
  const ctx = c.ctx;
  const W = 1024;
  const H = 680;
  c.buttons = [];
  drawConsoleFrame(
    ctx,
    W,
    H,
    socialState.online ? '● CLOUDFLARE KV GLOBAL BOARD LIVE' : '● OFFLINE LOCAL GHOST MODE',
    'WORLD RECORDS & CHALLENGE CODES'
  );

  const h = c.hoveredId;
  const pilotTag = sanitizeCallsign(saveData.callsign);

  ctx.textAlign = 'right';
  ctx.fillStyle = '#fff8df';
  ctx.font = '900 22px system-ui, sans-serif';
  ctx.fillText(`TAG: ${pilotTag}`, 640, 68);

  drawHoloPanelBtn(ctx, h, 'lb_edit_tag', 660, 30, 156, 44, 'EDIT TAG', { border: '#38bdf8' });
  addCanvasButton(c.buttons, 'lb_edit_tag', 660, 30, 156, 44, () => {
    hangarState.lbKeypadMode = true;
    hangarState.lbKeypadTarget = 'callsign';
    hangarState.lbKeypadBuffer = sanitizeCallsign(saveData.callsign);
    markAllHangarConsolesDirty();
  });

  drawHoloPanelBtn(ctx, h, 'lb_enter_code', 828, 30, 164, 44, 'ENTER CODE', { border: '#f5c542' });
  addCanvasButton(c.buttons, 'lb_enter_code', 828, 30, 164, 44, () => {
    hangarState.lbKeypadMode = true;
    hangarState.lbKeypadTarget = 'challenge';
    hangarState.lbKeypadBuffer = '';
    markAllHangarConsolesDirty();
  });

  CALLSIGN_PRESETS.forEach((preset, idx) => {
    const bx = 28 + idx * 162;
    const bid = `lb_pre_${idx}`;
    drawHoloPanelBtn(ctx, h, bid, bx, 92, 152, 36, preset, {
      active: pilotTag === preset,
      activeBorder: '#38bdf8',
      font: '800 15px system-ui, sans-serif',
    });
    addCanvasButton(c.buttons, bid, bx, 92, 152, 36, () => {
      setPilotCallsign(preset);
      hangarState.lbStatusMsg = `PILOT CALLSIGN SET TO ${preset}`;
      markAllHangarConsolesDirty();
    });
  });

  if (hangarState.lbKeypadMode) {
    const isChal = hangarState.lbKeypadTarget === 'challenge';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5c542';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.fillText(isChal ? 'ENTER 6-CHAR RIVAL CHALLENGE CODE' : 'CUSTOM PILOT CALLSIGN (3–12 CHARS)', 28, 164);

    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(28, 180, 968, 54);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 180, 968, 54);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff8df';
    ctx.font = '900 32px ui-monospace, monospace';
    ctx.fillText(hangarState.lbKeypadBuffer || (isChal ? '______' : 'SOLAR-01'), W / 2, 217);

    const rows = [
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
      ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
      ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '-'],
      ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'DEL', 'CLR', 'OK'],
    ];
    rows.forEach((row, rIdx) => {
      row.forEach((key, cIdx) => {
        const kx = 28 + cIdx * 97;
        const ky = 254 + rIdx * 78;
        const kid = `lb_vk_${rIdx}_${cIdx}`;
        drawHoloPanelBtn(ctx, h, kid, kx, ky, 88, 66, key, {
          active: key === 'OK',
          activeFill: 'rgba(16, 185, 129, 0.34)',
          activeBorder: '#10b981',
          font: '900 22px system-ui, sans-serif',
        });
        addCanvasButton(c.buttons, kid, kx, ky, 88, 66, async () => {
          const maxLen = isChal ? 6 : 12;
          if (key === 'DEL') hangarState.lbKeypadBuffer = hangarState.lbKeypadBuffer.slice(0, -1);
          else if (key === 'CLR') hangarState.lbKeypadBuffer = '';
          else if (key === 'OK') {
            if (isChal) {
              const res = await loadChallengeByCode(hangarState.lbKeypadBuffer);
              hangarState.lbStatusMsg = res.ok
                ? `LOADED [${res.challenge.challengeCode}] ${res.challenge.callsign}`
                : res.error || 'CODE NOT FOUND';
            } else {
              const saved = setPilotCallsign(hangarState.lbKeypadBuffer);
              hangarState.lbStatusMsg = `CALLSIGN SAVED: ${saved}`;
            }
            hangarState.lbKeypadMode = false;
          } else if (!(isChal && key === '-') && hangarState.lbKeypadBuffer.length < maxLen) {
            hangarState.lbKeypadBuffer += key;
          }
          markAllHangarConsolesDirty();
        });
      });
    });

    drawHoloPanelBtn(ctx, h, 'lb_vk_back', 28, 580, 240, 48, 'BACK TO TOP 10', { border: '#f5c542' });
    addCanvasButton(c.buttons, 'lb_vk_back', 28, 580, 240, 48, () => {
      hangarState.lbKeypadMode = false;
      markAllHangarConsolesDirty();
    });
  } else {
    const { stageIndex, dir, weather } = getCurrentTrackApiParams();
    const activeRival = getSelectedRivalForCurrentTrack();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText(
      `${STAGES[stageIndex].short.toUpperCase()} · ${dir === 'rev' ? 'REVERSE' : 'FORWARD'} · ${weather === 'night' ? 'NIGHT' : 'DAY'}`,
      28,
      160
    );

    drawHoloPanelBtn(ctx, h, 'lb_refresh', 540, 134, 150, 34, 'REFRESH KV', {
      border: '#38bdf8',
      font: '800 14px system-ui, sans-serif',
    });
    addCanvasButton(c.buttons, 'lb_refresh', 540, 134, 150, 34, () => {
      fetchTrackLeaderboard(true);
      hangarState.lbStatusMsg = 'REFRESHING GLOBAL TOP 10...';
      markAllHangarConsolesDirty();
    });

    drawHoloPanelBtn(ctx, h, 'lb_race_tt', 704, 134, 292, 34, 'LAUNCH TIME TRIAL VS GHOST', {
      active: true,
      activeFill: 'rgba(16, 185, 129, 0.28)',
      activeBorder: '#10b981',
      font: '800 14px system-ui, sans-serif',
    });
    addCanvasButton(c.buttons, 'lb_race_tt', 704, 134, 292, 34, () => {
      worldState.onSetRaceMode?.('timeTrial');
      triggerHangarLaunch();
    });

    const recs = (socialState.activeRecords || []).slice(0, 10);
    recs.forEach((rec, idx) => {
      const ry = 178 + idx * 44;
      const isSel = Boolean(
        activeRival &&
          ((rec.ghostId && activeRival.ghostId === rec.ghostId) ||
            (!rec.ghostId && activeRival.callsign === rec.callsign && activeRival.rank === rec.rank))
      );
      ctx.fillStyle = isSel ? 'rgba(245, 197, 66, 0.2)' : 'rgba(255, 255, 255, 0.05)';
      ctx.fillRect(28, ry, 800, 38);
      ctx.strokeStyle = isSel ? '#f5c542' : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.strokeRect(28, ry, 800, 38);

      ctx.textAlign = 'left';
      ctx.fillStyle = rec.rank === 1 ? '#facc15' : '#cbd5e1';
      ctx.font = '900 18px system-ui, sans-serif';
      ctx.fillText(`#${rec.rank}`, 42, ry + 25);

      ctx.fillStyle = '#fff8df';
      ctx.fillText(`${rec.callsign}${rec.isSeed ? ' ★' : ''}`, 102, ry + 25);

      const skDef = getSkiffById(rec.skiffId);
      const livDef = LIVERIES.find((l) => l.id === rec.liveryId) || LIVERIES[0];
      ctx.fillStyle = skDef.hex;
      ctx.fillRect(360, ry + 11, 14, 14);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.fillText(`${skDef.short} · ${livDef.short.split(' ')[0]}`, 384, ry + 24);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#38bdf8';
      ctx.font = '900 19px system-ui, sans-serif';
      ctx.fillText(`${(rec.lapTimeMs / 1000).toFixed(2)}s`, 812, ry + 25);

      const gBtn = `lb_gh_${idx}`;
      drawHoloPanelBtn(ctx, h, gBtn, 836, ry, 160, 38, isSel ? 'ACTIVE ★' : 'RACE GHOST', {
        active: isSel,
        activeFill: 'rgba(245, 197, 66, 0.34)',
        activeBorder: '#f5c542',
        border: '#38bdf8',
        font: '800 14px system-ui, sans-serif',
      });
      addCanvasButton(c.buttons, gBtn, 836, ry, 160, 38, async () => {
        await selectRivalGhost(isSel ? null : rec, true);
        hangarState.lbStatusMsg = isSel ? 'RIVAL GHOST CLEARED' : `LOCKED GOLD GHOST: ${rec.callsign}`;
        markAllHangarConsolesDirty();
      });
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText(hangarState.lbStatusMsg, W / 2, H - 20);
  c.tex.needsUpdate = true;
}

// -------------------------------------------------------------------------
// Console 4: VR Comfort & Accessibility Terminal
// -------------------------------------------------------------------------
function drawComfortConsole(c) {
  const ctx = c.ctx;
  const W = 1024;
  const H = 680;
  c.buttons = [];
  drawConsoleFrame(ctx, W, H, 'ACCESSIBILITY, HANDEDNESS & OPTICS', 'VR COMFORT SUITE');
  drawComfortSettingsPanel(ctx, W, H, c.buttons, c.hoveredId, { topY: 102 });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText('ALL COMFORT SETTINGS SAVE AUTOMATICALLY & CAN ALSO BE ADJUSTED MID-RACE FROM YOUR WRIST PAUSE MENU', W / 2, H - 22);
  c.tex.needsUpdate = true;
}

export function markAllHangarConsolesDirty() {
  for (const c of consoleList) {
    c.dirty = true;
  }
}

export function refreshHangarSkiff() {
  if (!hangarState.built) return;
  if (turntableSkiffMesh) {
    turntableSkiffAnchor.remove(turntableSkiffMesh);
  }
  turntableSkiffMesh = buildShowcaseSkiffMesh(getSelectedSkiff());
  turntableSkiffAnchor.add(turntableSkiffMesh);
  refreshHangarRivalBay();
}

export function refreshHangarRivalBay() {
  if (!hangarState.built || !rivalPlacardCtx) return;
  const playerSkiffId = saveData.selectedSkiff;
  let rivalDef = PILOT_POOL.find((p) => p.id === saveData.lastRivalId && p.id !== playerSkiffId);
  if (!rivalDef) {
    rivalDef = PILOT_POOL.find((p) => p.id !== playerSkiffId) || PILOT_POOL[1];
  }

  if (rivalBerthActiveId !== rivalDef.id || !rivalBerthSkiffMesh) {
    if (rivalBerthSkiffMesh) {
      rivalSkiffAnchor.remove(rivalBerthSkiffMesh);
    }
    rivalBerthSkiffMesh = buildRivalSkiffMesh(rivalDef, false, { isShowcase: true });
    rivalSkiffAnchor.add(rivalBerthSkiffMesh);
    rivalBerthActiveId = rivalDef.id;
  }

  const ctx = rivalPlacardCtx;
  const W = 640;
  const H = 192;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(8, 10, 26, 0.90)';
  ctx.fillRect(4, 4, W - 8, H - 8);
  ctx.strokeStyle = rivalDef.hex || '#38bdf8';
  ctx.lineWidth = 5;
  ctx.strokeRect(4, 4, W - 8, H - 8);

  ctx.textAlign = 'left';
  ctx.fillStyle = rivalDef.hex || '#38bdf8';
  ctx.font = '900 18px system-ui, sans-serif';
  ctx.fillText(`BAY 02 · RIVAL BERTH · ${(rivalDef.roleLabel || 'GRAND PRIX RIVAL').toUpperCase()}`, 24, 38);

  ctx.fillStyle = '#fff8df';
  ctx.font = '900 32px system-ui, sans-serif';
  const gap = saveData.lastRivalGapSec;
  const gapSuffix =
    Number.isFinite(gap) && gap !== null
      ? Math.abs(gap) < 1.25
        ? ` · PHOTO FINISH (${Math.abs(gap).toFixed(2)}s GAP!)`
        : gap > 0
          ? ` · TRAILED YOU BY ${gap.toFixed(2)}s`
          : ` · BEAT YOU BY ${Math.abs(gap).toFixed(2)}s`
      : '';
  ctx.fillText(`${rivalDef.name.toUpperCase()}${gapSuffix}`, 24, 80);

  const lines = RIVAL_RADIO_LINES[rivalDef.id] || RIVAL_RADIO_LINES.zuri;
  const quote =
    Number.isFinite(gap) && gap !== null && Math.abs(gap) < 1.5
      ? lines.closeWin
      : lines.hangarIdle;
  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 19px system-ui, sans-serif';
  ctx.fillText(`"${quote}"`, 24, 126, W - 48);

  ctx.fillStyle = '#f5c542';
  ctx.font = '800 15px system-ui, sans-serif';
  ctx.fillText('WALK OVER TO INSPECT RIVAL RIG · PULL LAUNCH LEVER TO SETTLE IT ON TRACK', 24, 166);
  rivalPlacardTex.needsUpdate = true;
}

export function setHangarStation(stationId) {
  const st = HANGAR_STATIONS[stationId] || HANGAR_STATIONS.overview;
  hangarState.station = HANGAR_STATIONS[stationId] ? stationId : 'overview';
  gpState.hangarStation = hangarState.station;
  hangarState.targetPos.copy(st.pos);
  hangarState.targetYaw = st.yaw;
  markAllHangarConsolesDirty();
  hangarState.onSyncUI?.();
}

export function initHangarBay({ onLaunchRace, onStartTutorial, onSyncUI }) {
  buildHangarGeometry();
  hangarState.onLaunchAction = onLaunchRace;
  hangarState.onStartTutorialAction = onStartTutorial;
  hangarState.onSyncUI = onSyncUI;
  refreshHangarSkiff();
  markAllHangarConsolesDirty();
}

export function enterHangarBay() {
  buildHangarGeometry();
  gpState.phase = 'hangar';
  gpState.paused = false;
  hangarState.launching = false;
  hangarState.launchTimer = 0;
  hangarState.doorOpenProgress = 0;
  hangarState.leverPullAngle = -0.45;
  hangarDoorL.position.x = -3.45;
  hangarDoorR.position.x = 3.45;
  launchLeverPivot.rotation.x = -0.45;
  if (beaconMat) beaconMat.color.setHex(0xf5c542);

  hangarGroup.visible = true;
  if (worldState.playerSkiffBody) {
    worldState.playerSkiffBody.visible = false;
    if (worldState.playerSkiffBody.userData?.shadowObj) {
      worldState.playerSkiffBody.userData.shadowObj.visible = false;
    }
  }
  if (Array.isArray(worldState.racers)) {
    for (const r of worldState.racers) {
      if (!r || r.def?.isPlayer) continue;
      if (r.mesh) r.mesh.visible = false;
      if (r.trailL) r.trailL.visible = false;
      if (r.trailR) r.trailR.visible = false;
    }
  }
  playerSkiffRoot.visible = true;
  gpState.xrCalibrated = false;
  worldState.onClearCombatEntities?.();
  if (worldState.cupHoloBoard) worldState.cupHoloBoard.visible = false;
  if (worldState.vrSocialTerminal) worldState.vrSocialTerminal.visible = false;
  if (worldState.pbGhostMesh) worldState.pbGhostMesh.visible = false;
  if (worldState.rivalGhostMesh) worldState.rivalGhostMesh.visible = false;

  // Apply photographic warm-sunlit vs. cool-shadow Sankofa Hangar lighting & HDRI reflection sky
  skyUniforms.uTop.value.setHex(0x12082b);
  skyUniforms.uMid.value.setHex(0x5b2482);
  skyUniforms.uBot.value.setHex(0xf59e0b);
  hemiLight.color.setHex(0xb8d4ff);
  hemiLight.groundColor.setHex(0x3b4659);
  dirLight.color.setHex(0xfff4e0);
  dirLight.intensity = 2.5;
  fog.color.setHex(0x3b2a4d);
  fog.density = 0.0038;
  updateStageEnvMap(STAGES[0]);
  updateCelestialVista(STAGES[0]);

  setHangarStation('overview');
  playerSkiffRoot.position.copy(HANGAR_STATIONS.overview.pos);
  hangarState.currentYaw = HANGAR_STATIONS.overview.yaw;
  playerSkiffRoot.rotation.set(0, hangarState.currentYaw, 0);
  cockpitRig.rotation.set(0, 0, 0);

  refreshHangarSkiff();
  markAllHangarConsolesDirty();
  fetchTrackLeaderboard();
  hangarState.onSyncUI?.();
}

export function leaveHangarBay() {
  hangarGroup.visible = false;
  vrMenuLaser.visible = false;
  vrMenuDot.visible = false;
  if (blinkArcLine) blinkArcLine.visible = false;
  if (blinkLandingRing) blinkLandingRing.visible = false;
  hangarState.blinkAiming = false;
  playerSkiffRoot.visible = true;
  cockpitRig.rotation.set(0, 0, 0);
  if (worldState.playerSkiffBody) {
    worldState.playerSkiffBody.visible = true;
    worldState.playerSkiffBody.rotation.set(0, 0, 0);
    if (worldState.playerSkiffBody.userData?.shadowObj) {
      worldState.playerSkiffBody.userData.shadowObj.visible = true;
    }
  }
}

export function triggerHangarLaunch() {
  if (hangarState.launching || gpState.phase !== 'hangar') return;
  sound.unlock();
  sound.playHangarDoorOpen();
  haptics.pulse('both', 0.72, 220, true);
  gpState.phase = 'launching';
  hangarState.launching = true;
  hangarState.launchTimer = 0;
  if (beaconMat) beaconMat.color.setHex(0x10b981);
  hangarState.onSyncUI?.();
}

export function handleHangarPointerClick(raycaster) {
  if (!hangarGroup.visible) return false;
  const hits = intersectHangarObjects(raycaster);
  if (hits.length === 0) return false;
  const hit = hits[0];

  if (hit.object.userData?.isLaunchLever) {
    triggerHangarLaunch();
    return true;
  }
  if (hit.object.userData?.teleportStation) {
    sound.unlock();
    sound.playButtonChime(660);
    setHangarStation(hit.object.userData.teleportStation);
    return true;
  }
  const cId = hit.object.userData?.consoleId;
  if (cId && consoles[cId] && hit.uv) {
    const cx = hit.uv.x * 1024;
    const cy = (1 - hit.uv.y) * 680;
    for (const btn of consoles[cId].buttons) {
      if (cx >= btn.x && cx <= btn.x + btn.w && cy >= btn.y && cy <= btn.y + btn.h) {
        sound.unlock();
        sound.playButtonChime(700);
        btn.onClick();
        return true;
      }
    }
  }
  return false;
}

export function handleHangarPointerMove(raycaster) {
  if (!hangarGroup.visible) return;
  const hits = intersectHangarObjects(raycaster);
  let nextConsole = null;
  let nextBtn = null;
  if (hits.length > 0 && hits[0].object.userData?.consoleId && hits[0].uv) {
    nextConsole = hits[0].object.userData.consoleId;
    const c = consoles[nextConsole];
    const cx = hits[0].uv.x * 1024;
    const cy = (1 - hits[0].uv.y) * 680;
    for (const b of c.buttons) {
      if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
        nextBtn = b.id;
        break;
      }
    }
  }
  if (nextConsole !== hangarState.hoveredConsoleId || nextBtn !== hangarState.hoveredButtonId) {
    hangarState.hoveredConsoleId = nextConsole;
    hangarState.hoveredButtonId = nextBtn;
    for (const c of consoleList) {
      const targetHov = c.id === nextConsole ? nextBtn : null;
      if (c.hoveredId !== targetHov) {
        c.hoveredId = targetHov;
        c.dirty = true;
      }
    }
  }
}

const _hV1 = new THREE.Vector3();
const _hV2 = new THREE.Vector3();
const _hV3 = new THREE.Vector3();
const _hQ1 = new THREE.Quaternion();
const _hRay = new THREE.Raycaster();

export function updateHangar(dt, nowMs, { desktopMoveVec = null, freeMoveActive = false } = {}) {
  if (!hangarGroup.visible) return;
  updateCelestialVistaAnim(dt, playerSkiffRoot.position);

  // 1. Animate Turntable, Neighboring Rival Bay & Showcase Skiff Plumes
  turntableRingGroup.rotation.y += dt * 0.28;
  if (turntableSkiffMesh) {
    turntableSkiffMesh.position.y = Math.sin(nowMs * 0.0022) * 0.06;
    const ud = turntableSkiffMesh.userData;
    if (ud?.thrMat) {
      ud.thrMat.uniforms.uIntensity.value = 0.72 + Math.sin(nowMs * 0.008) * 0.14;
    }
  }
  if (rivalBerthSkiffMesh) {
    rivalBerthSkiffMesh.position.y = Math.sin(nowMs * 0.0025 + 1.3) * 0.055;
    const rud = rivalBerthSkiffMesh.userData;
    if (rud?.thrMat) {
      rud.thrMat.uniforms.uIntensity.value = 0.58 + Math.sin(nowMs * 0.007 + 0.8) * 0.12;
    }
    if (rud?.pilotHeadPivot) {
      const dx = playerSkiffRoot.position.x - rivalBerthGroup.position.x;
      const dz = playerSkiffRoot.position.z - rivalBerthGroup.position.z;
      const distSq = dx * dx + dz * dz;
      let targetHeadYaw = Math.sin(nowMs * 0.0014) * 0.18;
      if (distSq < 81) {
        const worldAngle = Math.atan2(dx, dz);
        targetHeadYaw = clamp(
          shortestAngleDiff(rivalBerthGroup.rotation.y + Math.PI, worldAngle),
          -0.88,
          0.88
        );
      }
      rud.pilotHeadPivot.rotation.y = lerp(rud.pilotHeadPivot.rotation.y, targetHeadYaw, clamp(dt * 5.0, 0, 1));
    }
  }

  // 1B. Ergonomic Seated vs. Standing Holo-Console Auto-Tilt & Eye-Height Alignment
  camera.getWorldPosition(_hV3);
  const liveEyeY = clamp(_hV3.y, 1.02, 1.82);
  const consoleTargetY = lerp(1.26, 1.56, clamp((liveEyeY - 1.05) / 0.7, 0, 1));
  for (const c of consoleList) {
    c.group.position.y = lerp(c.group.position.y, consoleTargetY, clamp(dt * 4.5, 0, 1));
    const tiltX = clamp((liveEyeY - c.group.position.y) * 0.28, -0.22, 0.22);
    c.plane.rotation.x = lerp(c.plane.rotation.x, -tiltX, clamp(dt * 5.0, 0, 1));
    if (c.frame) c.frame.rotation.x = c.plane.rotation.x;
  }

  // 2. Render any dirty Hangar Consoles (zero wasted uploads!)
  for (const c of consoleList) {
    if (c.dirty) {
      c.dirty = false;
      c.drawFn(c);
    }
  }

  // 3. Launching Animation -> Blast Doors + 0.4s Exposure Fade to Starting Grid
  if (hangarState.launching) {
    hangarState.launchTimer += dt;
    hangarState.doorOpenProgress = clamp(hangarState.launchTimer / 0.85, 0, 1);
    const e = hangarState.doorOpenProgress * hangarState.doorOpenProgress * (3 - 2 * hangarState.doorOpenProgress);
    hangarDoorL.position.x = lerp(-3.45, -10.8, e);
    hangarDoorR.position.x = lerp(3.45, 10.8, e);
    launchLeverPivot.rotation.x = lerp(-0.45, 0.55, clamp(hangarState.launchTimer * 3.5, 0, 1));

    if (hangarState.launchTimer >= 0.72 && !hangarState._fadeStarted) {
      hangarState._fadeStarted = true;
      triggerFadeTransition(() => {
        leaveHangarBay();
        hangarState.launching = false;
        hangarState._fadeStarted = false;
        hangarState.onLaunchAction?.();
      }, 0.4);
    }
    return;
  }

  // 4. Desktop Smooth Navigation OR Free WASD Move
  const inXR = renderer.xr.isPresenting;
  if (!inXR) {
    if (freeMoveActive && desktopMoveVec && desktopMoveVec.lengthSq() > 0.001) {
      _hV1.copy(desktopMoveVec).applyAxisAngle(_up, hangarState.currentYaw);
      hangarState.targetPos.addScaledVector(_hV1, dt * 4.5);
      const rLen = Math.hypot(hangarState.targetPos.x, hangarState.targetPos.z);
      if (rLen < 4.0) {
        hangarState.targetPos.x *= 4.0 / Math.max(0.01, rLen);
        hangarState.targetPos.z *= 4.0 / Math.max(0.01, rLen);
      } else if (rLen > 12.2) {
        hangarState.targetPos.x *= 12.2 / rLen;
        hangarState.targetPos.z *= 12.2 / rLen;
      }
    }
    playerSkiffRoot.position.lerp(hangarState.targetPos, clamp(dt * 6.5, 0, 1));
    hangarState.currentYaw += shortestAngleDiff(hangarState.currentYaw, hangarState.targetYaw) * clamp(dt * 6.5, 0, 1);
    playerSkiffRoot.rotation.set(0, hangarState.currentYaw, 0);
    return;
  }

  // 5. VR Standing / Seated Navigation (Thumbstick Move, Snap/Smooth Turn, Laser & Direct Lever Pull)
  const session = renderer.xr.getSession?.();
  let ptrSlot = null;
  let ptrTrig = 0;

  if (session) {
    for (const slot of xrControllers) {
      const gp = slot.inputSource?.gamepad;
      const hand = slot.inputSource?.handedness || slot.handedness;
      if (!gp) continue;
      updateGauntletPose(slot.gauntlet, dt, gp.buttons[1]?.pressed ? 1 : 0, 1);

      const ax = gp.axes.length >= 3 ? gp.axes[2] : gp.axes[0] || 0;
      const ay = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;

      if (hand === 'left') {
        if (saveData.hangarLocomotion === 'blink') {
          if (ay < -0.52 && slot.ctrl) {
            hangarState.blinkAiming = true;
            slot.ctrl.getWorldPosition(_hV1);
            slot.ctrl.getWorldQuaternion(_hQ1);
            _hV2.set(0, 0, -1).applyQuaternion(_hQ1).normalize();
            const horizSpeed = 7.2;
            const vx = _hV2.x * horizSpeed;
            const vy = Math.max(-1.2, _hV2.y * horizSpeed + 1.8);
            const vz = _hV2.z * horizSpeed;
            const g = 9.8;
            const disc = Math.max(0, vy * vy + 2 * g * Math.max(0.1, _hV1.y - 0.05));
            const tHit = clamp((vy + Math.sqrt(disc)) / g, 0.25, 1.35);

            let landX = _hV1.x + vx * tHit;
            let landZ = _hV1.z + vz * tHit;
            const rLen = Math.hypot(landX, landZ);
            if (rLen < 3.95) {
              const s = 3.95 / Math.max(0.01, rLen);
              landX *= s;
              landZ *= s;
            } else if (rLen > 12.3) {
              const s = 12.3 / rLen;
              landX *= s;
              landZ *= s;
            }
            _blinkTargetPos.set(landX, 0.25, landZ);
            hangarState.blinkValid = true;

            if (blinkArcLine && blinkLandingRing) {
              for (let s = 0; s <= BLINK_ARC_SEGMENTS; s++) {
                const f = s / BLINK_ARC_SEGMENTS;
                const px = lerp(_hV1.x, landX, f);
                const pz = lerp(_hV1.z, landZ, f);
                const py = lerp(_hV1.y, 0.05, f) + Math.sin(f * Math.PI) * 0.85;
                blinkArcPositions[s * 3] = px;
                blinkArcPositions[s * 3 + 1] = py;
                blinkArcPositions[s * 3 + 2] = pz;
              }
              blinkArcGeo.attributes.position.needsUpdate = true;
              blinkArcLine.visible = true;
              blinkLandingRing.position.set(landX, 0.05, landZ);
              blinkLandingRing.visible = true;
            }
          } else if (hangarState.blinkAiming && ay > -0.25) {
            hangarState.blinkAiming = false;
            if (blinkArcLine) blinkArcLine.visible = false;
            if (blinkLandingRing) blinkLandingRing.visible = false;
            if (hangarState.blinkValid) {
              hangarState.blinkValid = false;
              hangarState.targetPos.copy(_blinkTargetPos);
              playerSkiffRoot.position.copy(_blinkTargetPos);
              sound.playButtonChime(640);
              haptics.pulse('left', 0.35, 35, true);
            }
          }
        } else {
          if (blinkArcLine) blinkArcLine.visible = false;
          if (blinkLandingRing) blinkLandingRing.visible = false;
          hangarState.blinkAiming = false;
          if (Math.abs(ax) > 0.14 || Math.abs(ay) > 0.14) {
            _hV1.set(ax, 0, ay).applyAxisAngle(_up, hangarState.currentYaw);
            hangarState.targetPos.addScaledVector(_hV1, dt * 4.2);
            const rLen = Math.hypot(hangarState.targetPos.x, hangarState.targetPos.z);
            if (rLen < 3.95) {
              hangarState.targetPos.x *= 3.95 / Math.max(0.01, rLen);
              hangarState.targetPos.z *= 3.95 / Math.max(0.01, rLen);
            } else if (rLen > 12.4) {
              hangarState.targetPos.x *= 12.4 / rLen;
              hangarState.targetPos.z *= 12.4 / rLen;
            }
          }
        }
      } else if (hand === 'right') {
        const snapMode = saveData.snapTurnMode;
        if (snapMode === 'smooth') {
          if (Math.abs(ax) > 0.15) {
            hangarState.targetYaw -= ax * dt * 1.9;
          }
        } else {
          const stepRad = ((snapMode === '30' ? 30 : 45) * Math.PI) / 180;
          if (Math.abs(ax) > 0.58) {
            if (!hangarState.snapLatch) {
              hangarState.snapLatch = true;
              hangarState.targetYaw -= Math.sign(ax) * stepRad;
              sound.playButtonChime(520);
            }
          } else if (Math.abs(ax) < 0.35) {
            hangarState.snapLatch = false;
          }
        }
      }

      // Physical Launch Lever direct hand-poke/grip check
      if (launchLeverHitbox && slot.gauntlet?.userData?.fingerTipMarker) {
        slot.gauntlet.userData.fingerTipMarker.getWorldPosition(_hV1);
        launchLeverHitbox.getWorldPosition(_hV2);
        if (_hV1.distanceTo(_hV2) < 0.32 && (gp.buttons[1]?.pressed || gp.buttons[0]?.pressed)) {
          triggerHangarLaunch();
        }
      }

      const trig = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
      if (hand === (saveData.dominantHand || 'right') || !ptrSlot) {
        ptrSlot = slot;
        ptrTrig = trig;
      }
    }
  }

  playerSkiffRoot.position.lerp(hangarState.targetPos, clamp(dt * 8.5, 0, 1));
  hangarState.currentYaw += shortestAngleDiff(hangarState.currentYaw, hangarState.targetYaw) * clamp(dt * 12, 0, 1);
  playerSkiffRoot.rotation.set(0, hangarState.currentYaw, 0);

  if (ptrSlot?.ctrl) {
    ptrSlot.ctrl.getWorldPosition(_hV1);
    ptrSlot.ctrl.getWorldQuaternion(_hQ1);
    _hV2.set(0, 0, -1).applyQuaternion(_hQ1).normalize();
    _hRay.set(_hV1, _hV2);
    handleHangarPointerMove(_hRay);
    const hits = intersectHangarObjects(_hRay);
    vrMenuLaser.visible = true;
    vrMenuLaser.position.copy(_hV1);
    vrMenuLaser.quaternion.copy(_hQ1);
    if (hits.length > 0) {
      vrMenuLaser.scale.z = Math.max(0.15, hits[0].distance);
      vrMenuDot.visible = true;
      vrMenuDot.position.copy(hits[0].point).addScaledVector(_hV2, -0.01);
      if (hits[0].face) {
        vrMenuDot.lookAt(_hV3.copy(hits[0].point).add(hits[0].face.normal));
      }
      if (ptrTrig > 0.65 && !hangarState.triggerLatch) {
        hangarState.triggerLatch = true;
        handleHangarPointerClick(_hRay);
        haptics.pulse(saveData.dominantHand || 'right', 0.35, 35, true);
      } else if (ptrTrig <= 0.4) {
        hangarState.triggerLatch = false;
      }
    } else {
      vrMenuLaser.scale.z = 4.2;
      vrMenuDot.visible = false;
      if (ptrTrig <= 0.4) hangarState.triggerLatch = false;
    }
  }
}
