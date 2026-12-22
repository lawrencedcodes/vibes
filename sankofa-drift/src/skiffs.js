/**
 * @fileoverview Cockpit and skiff scene graphs, WebXR interaction visuals,
 * radar and HUD displays, rivals, and time-trial ghost presentation.
 */
import * as THREE from 'three';
import {
  TOTAL_LAPS,
  TRACK_SAMPLES,
  CALLSIGN_PRESETS,
  LIVERIES,
  STAGES,
  saveData,
  gpState,
  worldState,
  clamp,
  lerp,
  shortestAngleDiff,
  sanitizeCallsign,
  getActiveTrackVariantFlags,
  getTTVariantKey,
  getEquippedParts,
  getSelectedLivery,
  getSelectedSkiff,
  getSkiffById,
  getActivePlayerVisualPalette,
  _v1,
  _v2,
  _q1,
  _m4,
} from './constants.js';
import { sound } from './audio.js';
import {
  socialState,
  getCurrentTrackApiParams,
  getSelectedRivalForCurrentTrack,
  fetchTrackLeaderboard,
  selectRivalGhost,
  loadChallengeByCode,
  setPilotCallsign,
} from './network.js';
import {
  renderer,
  scene,
  camera,
  pbrSets,
  getModelSubmesh,
  getLiveryHullTexture,
  vehicleFlakeRoughnessTex,
  vehiclePanelBumpTex,
  obsidianMat,
  goldMat,
  chromeMat,
  violetGlowMat,
  cyanGlowMat,
  goldGlowMat,
  globalShaderTime,
  applySkiffFresnelShader,
  createPlasmaThrusterMaterial,
  createHeatHazeRibbonMaterial,
  createSelectiveGlowSprite,
  createDualContactShadow,
  createAegisBubbleMesh,
  createWingGeometry,
} from './graphics.js';

// ---------------------------------------------------------------------------
// 1. PLAYER SKIFF ROOT, OPEN VR COCKPIT RIG & SPEED WIND-LINES
// ---------------------------------------------------------------------------
export const playerSkiffRoot = new THREE.Group();
playerSkiffRoot.rotation.order = 'YXZ';
scene.add(playerSkiffRoot);
worldState.playerSkiffRoot = playerSkiffRoot;

export const cockpitRig = new THREE.Group();
cockpitRig.rotation.order = 'YXZ';
playerSkiffRoot.add(cockpitRig);
worldState.cockpitRig = cockpitRig;

export const xrSpaceRig = new THREE.Group();
xrSpaceRig.rotation.order = 'YXZ';
cockpitRig.add(xrSpaceRig);
xrSpaceRig.add(camera);
worldState.xrSpaceRig = xrSpaceRig;

const windLineData = [];
const windStreakGeo = new THREE.CylinderGeometry(0.002, 0.012, 1.9, 6);
windStreakGeo.rotateX(Math.PI / 2);
export const windLinesGroup = new THREE.InstancedMesh(
  windStreakGeo,
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.58,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
  24
);
windLinesGroup.visible = false;
windLinesGroup.frustumCulled = false;
for (let i = 0; i < 24; i++) {
  const a = (i / 24) * Math.PI * 2;
  const r = 0.88 + (i % 3) * 0.24;
  const x = Math.cos(a) * r;
  const y = Math.sin(a) * r * 0.62;
  const baseZ = -2.0 - (i % 5) * 0.45;
  windLineData.push({ x, y, z: baseZ - 0.2, baseZ });
  _v1.set(x, y, baseZ - 0.2);
  _q1.identity();
  _v2.set(1, 1, 1);
  _m4.compose(_v1, _q1, _v2);
  windLinesGroup.setMatrixAt(i, _m4);
  windLinesGroup.setColorAt(i, new THREE.Color(i % 2 === 0 ? 0xfff3b0 : 0x38bdf8));
}
windLinesGroup.instanceMatrix.needsUpdate = true;
if (windLinesGroup.instanceColor) windLinesGroup.instanceColor.needsUpdate = true;
camera.add(windLinesGroup);

export function updateWindLines(dt) {
  if (!windLinesGroup.visible) return;
  _q1.identity();
  _v2.set(1, 1, 1);
  for (let i = 0; i < windLineData.length; i++) {
    const wl = windLineData[i];
    wl.z += dt * 18;
    if (wl.z > -0.6) wl.z = wl.baseZ - 1.5;
    _v1.set(wl.x, wl.y, wl.z);
    _m4.compose(_v1, _q1, _v2);
    windLinesGroup.setMatrixAt(i, _m4);
  }
  windLinesGroup.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// 2. HERO FIRST-PERSON COCKPIT & SCULPTED SOLAR SKIFF HULL
// ---------------------------------------------------------------------------
export function buildOpenCockpitMesh() {
  const body = new THREE.Group();

  const cw = pbrSets.carbon_weave;
  const hullPaint = applySkiffFresnelShader(
    new THREE.MeshPhysicalMaterial({
      color: 0xdc2626,
      roughness: 0.22,
      metalness: 0.78,
      clearcoat: 0.88,
      clearcoatRoughness: 0.14,
      roughnessMap: cw ? cw.roughness : vehicleFlakeRoughnessTex,
      normalMap: cw ? cw.normal : null,
      normalScale: new THREE.Vector2(0.45, 0.45),
      bumpMap: cw ? null : vehiclePanelBumpTex,
      bumpScale: 0.025,
    }),
    getSelectedSkiff().rimHex,
    2.5,
    0.92
  );
  const skiffTrimMat = goldMat.clone();
  const wingCellMat = new THREE.MeshBasicMaterial({ color: 0xc084fc });

  // Mount Sculpted Draco GLB Cockpit Interior (curved cowling, bolsters, holo-gauge bezels, nose hood)
  const heroHoodGeo = getModelSubmesh('cockpit_hero', 'hood');
  const heroBolstersGeo = getModelSubmesh('cockpit_hero', 'bolsters');
  const heroVisorGeo = getModelSubmesh('cockpit_hero', 'hud_visor');
  const heroTrimGeo = getModelSubmesh('cockpit_hero', 'trim');

  if (heroHoodGeo && heroBolstersGeo && heroVisorGeo && heroTrimGeo) {
    const hoodMesh = new THREE.Mesh(heroHoodGeo, hullPaint);
    hoodMesh.castShadow = true;
    hoodMesh.receiveShadow = true;
    const bolstersMesh = new THREE.Mesh(heroBolstersGeo, obsidianMat);
    bolstersMesh.receiveShadow = true;
    const visorMesh = new THREE.Mesh(heroVisorGeo, obsidianMat);
    const trimMesh = new THREE.Mesh(heroTrimGeo, skiffTrimMat);
    body.add(hoodMesh, bolstersMesh, visorMesh, trimMesh);
  } else {
    const fallbackProw = new THREE.Mesh(new THREE.ConeGeometry(0.42, 2.0, 16), hullPaint);
    fallbackProw.rotation.x = -Math.PI / 2;
    fallbackProw.scale.set(1.05, 1.0, 0.46);
    fallbackProw.position.set(0, 0.36, -1.85);
    body.add(fallbackProw);
  }

  // Glowing cyan circuit trim strips along the forward nose hood
  const circuitL = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.020, 1.85, 8), cyanGlowMat);
  circuitL.rotation.x = Math.PI / 2;
  circuitL.position.set(-0.24, 0.48, -1.68);
  circuitL.rotation.y = -0.11;
  const circuitR = circuitL.clone();
  circuitR.position.x = 0.24;
  circuitR.rotation.y = 0.11;
  body.add(circuitL, circuitR);

  // Swept aerodynamic solar-wings + air-brakes + volumetric plasma thrusters + heat-haze ribbons
  const wingGeo = createWingGeometry(0.95, 1.45, 0.68, 0.48, 0.06);
  const wingCoreGeo = createWingGeometry(0.68, 1.02, 0.42, 0.38, 0.025);
  const thrusterCoreGeo = new THREE.ConeGeometry(0.14, 0.68, 14);
  thrusterCoreGeo.rotateX(Math.PI / 2);
  const thrusterSheathGeo = new THREE.ConeGeometry(0.22, 0.92, 14, 1, true);
  thrusterSheathGeo.rotateX(Math.PI / 2);
  const hazeGeo = new THREE.PlaneGeometry(0.26, 1.35, 2, 10);
  hazeGeo.rotateX(Math.PI / 2);

  const thrusters = [];
  const heatHazeRibbons = [];
  const driftSparks = [];
  const airBrakeFlaps = [];
  const airBrakeGeo = new THREE.BoxGeometry(0.46, 0.03, 0.24);
  const airBrakeMat = new THREE.MeshStandardMaterial({
    color: 0x1e1b2e,
    emissive: 0xf97316,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.8,
  });

  const kaeloIntakeGeo = getModelSubmesh('skiff_kaelo', 'intake');

  for (const side of [-1, 1]) {
    const wingMesh = new THREE.Mesh(wingGeo, skiffTrimMat);
    wingMesh.scale.x = side;
    wingMesh.position.set(side * 0.52, 0.38, -0.45);
    wingMesh.rotation.z = side * 0.14;
    wingMesh.castShadow = true;

    const wingCell = new THREE.Mesh(wingCoreGeo, wingCellMat);
    wingCell.scale.x = side;
    wingCell.position.set(side * 0.62, 0.44, -0.58);
    wingCell.rotation.z = side * 0.14;

    const finTip = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.08, 0.85, 10), obsidianMat);
    finTip.rotation.x = Math.PI / 2;
    finTip.position.set(side * 1.44, 0.51, -1.12);

    const flapPivot = new THREE.Group();
    flapPivot.position.set(side * 0.96, 0.45, -0.32);
    const flapPlate = new THREE.Mesh(airBrakeGeo, airBrakeMat);
    flapPlate.position.z = 0.11;
    flapPivot.add(flapPlate);
    airBrakeFlaps.push(flapPivot);

    body.add(wingMesh, wingCell, finTip, flapPivot);

    const thrGroup = new THREE.Group();
    thrGroup.position.set(side * 0.38, 0.38, 0.42);
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.21, 0.28, 14), obsidianMat);
    nozzle.rotation.x = Math.PI / 2;
    const innerMat = createPlasmaThrusterMaterial(0xf59e0b, 0xfef08a);
    const outerMat = createPlasmaThrusterMaterial(0xa855f7, 0x38bdf8);
    const innerFlame = new THREE.Mesh(thrusterCoreGeo, innerMat);
    innerFlame.position.z = 0.35;
    const outerFlame = new THREE.Mesh(thrusterSheathGeo, outerMat);
    outerFlame.position.z = 0.48;
    const halo = createSelectiveGlowSprite(0xf59e0b, 0.9, 0.55);
    halo.position.z = 0.22;

    const hazeMat = createHeatHazeRibbonMaterial();
    const hazeMesh = new THREE.Mesh(hazeGeo, hazeMat);
    hazeMesh.position.z = 0.95;

    thrGroup.add(nozzle, innerFlame, outerFlame, halo, hazeMesh);
    body.add(thrGroup);
    thrusters.push({ innerFlame, outerFlame, innerMat, outerMat, halo });
    heatHazeRibbons.push({ mesh: hazeMesh, mat: hazeMat });

    const spark = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.18, 1),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending })
    );
    spark.position.set(side * 1.44, 0.48, -0.62);
    spark.visible = false;
    body.add(spark);
    driftSparks.push(spark);
  }

  if (kaeloIntakeGeo) {
    const intakeMesh = new THREE.Mesh(kaeloIntakeGeo, obsidianMat);
    intakeMesh.position.set(0, 0.02, -0.42);
    body.add(intakeMesh);
  }

  const wingTipL = new THREE.Object3D();
  wingTipL.position.set(-1.44, 0.48, -0.82);
  const wingTipR = new THREE.Object3D();
  wingTipR.position.set(1.44, 0.48, -0.82);
  body.add(wingTipL, wingTipR);

  // Sculpted Nose Plasma Cannon Turret
  const turretGroup = new THREE.Group();
  turretGroup.position.set(0, 0.50, -2.26);
  const turretBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.14, 14), obsidianMat);
  const barrelL = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.036, 0.54, 10), chromeMat);
  barrelL.rotation.x = Math.PI / 2;
  barrelL.position.set(-0.075, 0.05, -0.26);
  const barrelR = barrelL.clone();
  barrelR.position.x = 0.075;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.10, 12), goldMat);
  collar.rotation.x = Math.PI / 2;
  collar.scale.set(1.2, 1.0, 0.65);
  collar.position.set(0, 0.05, -0.24);
  const muzzleGlow = new THREE.Mesh(new THREE.SphereGeometry(0.065, 10, 8), goldGlowMat);
  muzzleGlow.scale.set(2.1, 0.9, 0.9);
  muzzleGlow.position.set(0, 0.05, -0.52);
  turretGroup.add(turretBase, barrelL, barrelR, collar, muzzleGlow);
  body.add(turretGroup);

  // Illuminated Glass Holo-Gauges inside Cockpit Cowling
  for (const side of [-1, 1]) {
    const dialRing = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.012, 8, 18), cyanGlowMat);
    dialRing.position.set(side * 0.34, 0.57, -0.75);
    dialRing.rotation.x = -0.55;
    dialRing.rotation.y = side * -0.22;
    const dialGlass = new THREE.Mesh(
      new THREE.CircleGeometry(0.072, 18),
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
        roughness: 0.08,
        metalness: 0.1,
        transparent: true,
        opacity: 0.45,
        clearcoat: 1.0,
      })
    );
    dialGlass.position.copy(dialRing.position);
    dialGlass.rotation.copy(dialRing.rotation);
    body.add(dialRing, dialGlass);
  }

  // Floating Holographic Dashboard Strip
  const hudCanvas = document.createElement('canvas');
  hudCanvas.width = 1024;
  hudCanvas.height = 256;
  const hudTex = new THREE.CanvasTexture(hudCanvas);
  hudTex.colorSpace = THREE.SRGBColorSpace;

  const hudBackGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(0.98, 0.255),
    new THREE.MeshPhysicalMaterial({
      color: 0x090518,
      roughness: 0.1,
      metalness: 0.1,
      transparent: true,
      opacity: 0.52,
      clearcoat: 1.0,
      depthWrite: false,
    })
  );
  hudBackGlass.position.set(0, 0.72, -0.935);
  hudBackGlass.rotation.x = -0.24;

  const hudMat = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    uniforms: {
      uMap: { value: hudTex },
      uTime: globalShaderTime,
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform sampler2D uMap;
      uniform float uTime;
      void main() {
        vec4 c = texture2D(uMap, vUv);
        if (c.a < 0.06) discard;
        float scan = 0.90 + 0.10 * sin(vUv.y * 190.0 - uTime * 7.5);
        float sweep = 0.05 * exp(-abs(fract(vUv.x - uTime * 0.22) - 0.5) * 18.0);
        gl_FragColor = vec4(c.rgb * scan + vec3(0.22, 0.74, 0.98) * sweep, c.a);
      }
    `,
  });
  const hudPanel = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.24), hudMat);
  hudPanel.position.set(0, 0.72, -0.92);
  hudPanel.rotation.x = -0.24;
  body.add(hudBackGlass, hudPanel);

  // 3D Miniature Wireframe Track Radar
  const cockpitRadarGroup = new THREE.Group();
  cockpitRadarGroup.position.set(0.32, 0.59, -0.74);
  cockpitRadarGroup.rotation.x = -0.38;
  const radarRing = new THREE.Mesh(
    new THREE.RingGeometry(0.088, 0.098, 28),
    new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.75, side: THREE.DoubleSide })
  );
  radarRing.rotation.x = -Math.PI / 2;
  const radarTrackRoot = new THREE.Group();
  cockpitRadarGroup.add(radarRing, radarTrackRoot);
  body.add(cockpitRadarGroup);

  // Tactile Afrofuturist Flight Yoke (wrapped in telescoping ergonomic assembly)
  const yokeAssembly = new THREE.Group();
  yokeAssembly.position.set(0, 0, 0);

  const yokeColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.048, 0.28, 12), obsidianMat);
  yokeColumn.position.set(0, 0.44, -0.63);
  yokeColumn.rotation.x = 0.42;
  const yokeBaseCollar = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.012, 8, 16), goldMat);
  yokeBaseCollar.position.set(0, 0.50, -0.57);
  yokeBaseCollar.rotation.x = Math.PI / 2 - 0.42;

  // Ergonomic Grab-to-Adjust Collar on Yoke Column
  const yokeAdjustMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.75,
  });
  const yokeAdjustCollar = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.014, 8, 18), yokeAdjustMat);
  yokeAdjustCollar.position.set(0, 0.47, -0.59);
  yokeAdjustCollar.rotation.x = Math.PI / 2 - 0.42;
  yokeAssembly.add(yokeColumn, yokeBaseCollar, yokeAdjustCollar);

  const yokePivot = new THREE.Group();
  yokePivot.position.set(0, 0.54, -0.52);
  const yokeHub = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.055, 14), obsidianMat);
  yokeHub.rotation.x = Math.PI / 2;
  const yokeHubGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), goldGlowMat);
  yokeHubGem.position.z = 0.025;
  const yokeCrossBar = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.44, 10), goldMat);
  yokeCrossBar.rotation.z = Math.PI / 2;
  yokeCrossBar.position.y = -0.04;
  yokePivot.add(yokeHub, yokeHubGem, yokeCrossBar);

  const yokeHandleGeo = new THREE.CapsuleGeometry(0.024, 0.125, 6, 10);
  const yokeGlowL = new THREE.Mesh(
    new THREE.TorusGeometry(0.032, 0.006, 6, 16),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
  );
  const yokeGlowR = new THREE.Mesh(
    new THREE.TorusGeometry(0.032, 0.006, 6, 16),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.72 })
  );
  const handleL = new THREE.Mesh(yokeHandleGeo, obsidianMat);
  handleL.position.set(-0.22, 0.01, 0.0);
  handleL.rotation.z = 0.14;
  yokeGlowL.rotation.x = Math.PI / 2;
  yokeGlowL.position.set(-0.22, -0.05, 0.0);

  const handleR = new THREE.Mesh(yokeHandleGeo, obsidianMat);
  handleR.position.set(0.22, 0.01, 0.0);
  handleR.rotation.z = -0.14;
  yokeGlowR.rotation.x = Math.PI / 2;
  yokeGlowR.position.set(0.22, -0.05, 0.0);

  const yokeGripAnchorL = new THREE.Object3D();
  yokeGripAnchorL.position.set(-0.22, 0.01, 0.02);
  const yokeGripAnchorR = new THREE.Object3D();
  yokeGripAnchorR.position.set(0.22, 0.01, 0.02);
  yokePivot.add(handleL, handleR, yokeGlowL, yokeGlowR, yokeGripAnchorL, yokeGripAnchorR);
  yokeAssembly.add(yokePivot);
  body.add(yokeAssembly);

  // Side Physical Throttle Lever (with Ergonomic Grab-to-Adjust Collar)
  const throttleGroup = new THREE.Group();
  throttleGroup.position.set(-0.44, 0.48, -0.46);
  const throttleRail = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.055, 0.29), obsidianMat);
  const detentStrip = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.008, 0.23), goldGlowMat);
  detentStrip.position.set(0.032, 0.03, 0);
  const throttleAdjustMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.75,
  });
  const throttleAdjustCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.044, 0.011, 8, 16),
    throttleAdjustMat
  );
  throttleAdjustCollar.position.set(0, -0.028, 0.105);
  throttleAdjustCollar.rotation.x = Math.PI / 2;
  throttleGroup.add(throttleRail, detentStrip, throttleAdjustCollar);

  const throttleLeverPivot = new THREE.Group();
  throttleLeverPivot.position.set(0, 0.02, 0);
  throttleLeverPivot.rotation.x = -0.55;
  const leverArm = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.016, 0.16, 8), chromeMat);
  leverArm.position.y = 0.08;
  const throttleHandleMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    emissive: 0xd97706,
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.8,
  });
  const leverTBar = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.075, 6, 10), throttleHandleMat);
  leverTBar.rotation.z = Math.PI / 2;
  leverTBar.position.y = 0.155;
  const throttleGripAnchor = new THREE.Object3D();
  throttleGripAnchor.position.set(0, 0.155, 0.01);
  throttleLeverPivot.add(leverArm, leverTBar, throttleGripAnchor);
  throttleGroup.add(throttleLeverPivot);
  body.add(throttleGroup);

  // Four Interactive Tactile Console Buttons
  const btnPlaqueCanvas = document.createElement('canvas');
  btnPlaqueCanvas.width = 512;
  btnPlaqueCanvas.height = 128;
  const bpCtx = btnPlaqueCanvas.getContext('2d');
  bpCtx.fillStyle = 'rgba(10, 8, 22, 0.9)';
  bpCtx.fillRect(0, 0, 512, 128);
  bpCtx.strokeStyle = '#f5c542';
  bpCtx.lineWidth = 4;
  bpCtx.strokeRect(3, 3, 506, 122);
  bpCtx.textAlign = 'center';
  bpCtx.font = '800 18px system-ui, sans-serif';
  bpCtx.fillStyle = '#f5c542';
  bpCtx.fillText('HORN', 76, 106);
  bpCtx.fillStyle = '#10b981';
  bpCtx.fillText('RECENTER', 196, 106);
  bpCtx.fillStyle = '#38bdf8';
  bpCtx.fillText('MODE', 316, 106);
  bpCtx.fillStyle = '#c084fc';
  bpCtx.fillText('HOLO LB', 436, 106);
  const btnPlaqueTex = new THREE.CanvasTexture(btnPlaqueCanvas);
  btnPlaqueTex.colorSpace = THREE.SRGBColorSpace;

  const consoleBtnCluster = new THREE.Group();
  consoleBtnCluster.position.set(0, 0.562, -0.665);
  consoleBtnCluster.rotation.x = -0.35;
  const btnPlaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.52, 0.115),
    new THREE.MeshBasicMaterial({ map: btnPlaqueTex, transparent: true })
  );
  btnPlaque.rotation.x = -Math.PI / 2;
  btnPlaque.position.y = 0.002;
  consoleBtnCluster.add(btnPlaque);

  const btnBaseGeo = new THREE.CylinderGeometry(0.032, 0.038, 0.016, 16);
  const btnCapGeo = new THREE.CylinderGeometry(0.025, 0.027, 0.02, 16);
  const consoleButtonSpecs = [
    { id: 'horn', x: -0.18, color: 0xf5c542 },
    { id: 'recenter', x: -0.06, color: 0x10b981 },
    { id: 'modeToggle', x: 0.06, color: 0x38bdf8 },
    { id: 'social', x: 0.18, color: 0xc084fc },
  ];
  const consoleButtons = [];
  for (const spec of consoleButtonSpecs) {
    const bMat = new THREE.MeshStandardMaterial({
      color: spec.color,
      emissive: spec.color,
      emissiveIntensity: 0.5,
      roughness: 0.25,
      metalness: 0.4,
    });
    const bezel = new THREE.Mesh(btnBaseGeo, obsidianMat);
    bezel.position.set(spec.x, 0.01, -0.012);
    const cap = new THREE.Mesh(btnCapGeo, bMat);
    cap.position.set(spec.x, 0.022, -0.012);
    let toggleTab = null;
    if (spec.id === 'modeToggle') {
      toggleTab = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.026, 0.012), goldGlowMat);
      toggleTab.position.set(spec.x, 0.034, -0.012);
      consoleBtnCluster.add(toggleTab);
    }
    consoleBtnCluster.add(bezel, cap);
    consoleButtons.push({ id: spec.id, capMesh: cap, baseY: 0.022, pressDepth: 0, cooldown: 0, mat: bMat, toggleTab });
  }
  body.add(consoleBtnCluster);

  // Over-the-Shoulder Solar Capacitor Docks (Left & Right upper seat bolsters for ergonomic off-hand grab)
  const capacitorDocks = [];
  const capSocketGeo = new THREE.CylinderGeometry(0.044, 0.054, 0.055, 12);
  const capHaloGeo = new THREE.TorusGeometry(0.048, 0.008, 6, 16);
  const capCoreGeo = new THREE.OctahedronGeometry(0.034, 0);
  const capCoreMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  for (const side of [-1, 1]) {
    const dockGroup = new THREE.Group();
    dockGroup.position.set(side * 0.34, 1.02, 0.14);
    dockGroup.rotation.set(0.32, 0, side * -0.22);
    const socket = new THREE.Mesh(capSocketGeo, obsidianMat);
    const halo = new THREE.Mesh(capHaloGeo, goldGlowMat);
    halo.rotation.x = Math.PI / 2;
    halo.position.y = 0.026;
    const coreMesh = new THREE.Mesh(capCoreGeo, capCoreMat);
    coreMesh.position.y = 0.052;
    dockGroup.add(socket, halo, coreMesh);
    body.add(dockGroup);
    capacitorDocks.push({ side: side < 0 ? 'left' : 'right', group: dockGroup, coreMesh, halo });
  }

  // Overhead Emergency Vent Pull-Cord (Canopy Chaff Decoy Handle)
  const ventCordGroup = new THREE.Group();
  ventCordGroup.position.set(0, 1.44, -0.34);
  const ventBracket = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.026, 0.048), obsidianMat);
  const ventCableGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 1.0, 6);
  ventCableGeo.translate(0, -0.5, 0);
  const ventCableMesh = new THREE.Mesh(ventCableGeo, goldMat);
  ventCableMesh.scale.y = 0.085;
  const ventPullHandle = new THREE.Group();
  ventPullHandle.position.set(0, -0.085, 0);
  const ventHandleMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.72,
    roughness: 0.25,
    metalness: 0.55,
  });
  const ventRing = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.009, 8, 16), ventHandleMat);
  const ventCrossGrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.054, 4, 8), goldMat);
  ventCrossGrip.rotation.z = Math.PI / 2;
  ventCrossGrip.position.y = 0.014;
  ventPullHandle.add(ventRing, ventCrossGrip);
  ventCordGroup.add(ventBracket, ventCableMesh, ventPullHandle);
  body.add(ventCordGroup);

  // Refractive Fresnel Adinkra Aegis Bubble Shield
  const aegisGroup = new THREE.Group();
  aegisGroup.position.set(0, 0.55, -0.85);
  aegisGroup.visible = false;
  const aegisBubble = createAegisBubbleMesh(1.92, true);
  const aegisHalo = new THREE.Mesh(
    new THREE.TorusGeometry(1.94, 0.045, 10, 42),
    new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending })
  );
  aegisHalo.rotation.x = Math.PI / 2;
  aegisGroup.add(aegisBubble, aegisHalo);
  body.add(aegisGroup);

  // Translucent Hard-Light Glider Wings
  const gliderWingsGroup = new THREE.Group();
  gliderWingsGroup.position.set(0, 0.52, -0.35);
  gliderWingsGroup.visible = false;
  gliderWingsGroup.scale.set(0.01, 1, 1);
  const gliderMembraneGeo = createWingGeometry(2.15, 1.35, 0.55, 0.65, 0.02);
  const gliderMembraneMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const side of [-1, 1]) {
    const gWing = new THREE.Mesh(gliderMembraneGeo, gliderMembraneMat);
    gWing.scale.x = side;
    gWing.position.set(side * 0.62, 0.02, 0.1);
    gWing.rotation.z = side * -0.06;
    const spar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.032, 2.25, 8), goldGlowMat);
    spar.rotation.z = Math.PI / 2;
    spar.rotation.y = side * 0.28;
    spar.position.set(side * 1.65, 0.05, -0.22);
    gliderWingsGroup.add(gWing, spar);
  }
  body.add(gliderWingsGroup);

  // Modular Skiff Performance Part Visual Attachments
  const partCoreGroup = new THREE.Group();
  for (const side of [-1, 1]) {
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.024, 8, 18), goldGlowMat);
    ring1.position.set(side * 0.38, 0.38, 0.32);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.02, 8, 18), cyanGlowMat);
    ring2.position.set(side * 0.38, 0.38, 0.52);
    const cowlIntake = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.08, 0.52, 10), skiffTrimMat);
    cowlIntake.rotation.x = Math.PI / 2;
    cowlIntake.position.set(side * 0.36, 0.50, -1.28);
    partCoreGroup.add(ring1, ring2, cowlIntake);
  }
  partCoreGroup.visible = false;
  body.add(partCoreGroup);

  const partFinsGroup = new THREE.Group();
  const canardGeo = createWingGeometry(0.42, 0.55, 0.22, 0.26, 0.022);
  for (const side of [-1, 1]) {
    const canard = new THREE.Mesh(canardGeo, skiffTrimMat);
    canard.scale.x = side;
    canard.position.set(side * 0.34, 0.46, -1.92);
    canard.rotation.z = side * 0.22;
    const dorsalStrake = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.34, 0.68), hullPaint);
    dorsalStrake.position.set(side * 1.38, 0.66, -0.92);
    dorsalStrake.rotation.z = side * -0.24;
    partFinsGroup.add(canard, dorsalStrake);
  }
  partFinsGroup.visible = false;
  body.add(partFinsGroup);

  const partWingsGroup = new THREE.Group();
  const foilExtGeo = createWingGeometry(0.56, 0.88, 0.30, 0.35, 0.024);
  for (const side of [-1, 1]) {
    const extWing = new THREE.Mesh(foilExtGeo, wingCellMat);
    extWing.scale.x = side;
    extWing.position.set(side * 1.38, 0.50, -0.78);
    extWing.rotation.z = side * 0.24;
    const emitterRod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.05, 8), cyanGlowMat);
    emitterRod.rotation.x = Math.PI / 2;
    emitterRod.position.set(side * 1.88, 0.58, -0.92);
    partWingsGroup.add(extWing, emitterRod);
  }
  partWingsGroup.visible = false;
  body.add(partWingsGroup);

  const shadowObj = createDualContactShadow(3.2, 4.5);
  shadowObj.position.set(0, 0.04, -0.9);
  playerSkiffRoot.add(shadowObj);

  body.userData = {
    hullMat: hullPaint,
    trimMat: skiffTrimMat,
    wingCellMat,
    gliderMembraneMat,
    partCoreGroup,
    partFinsGroup,
    partWingsGroup,
    turretGroup,
    hudCanvas,
    hudCtx: hudCanvas.getContext('2d'),
    hudTex,
    driftSparks,
    thrusters,
    heatHazeRibbons,
    airBrakeFlaps,
    wingTipL,
    wingTipR,
    aegisRing: aegisGroup,
    aegisHalo,
    gliderWingsGroup,
    cockpitRadarGroup,
    radarTrackRoot,
    shadowObj,
    yokeAssembly,
    yokeAdjustCollar,
    yokeAdjustMat,
    yokePivot,
    yokeGripAnchorL,
    yokeGripAnchorR,
    yokeGlowL,
    yokeGlowR,
    throttleLeverPivot,
    throttleGroup,
    throttleAdjustCollar,
    throttleAdjustMat,
    detentStrip,
    throttleGripAnchor,
    throttleHandleMat,
    consoleButtons,
    capacitorDocks,
    ventCordGroup,
    ventCableMesh,
    ventPullHandle,
    ventHandleMat,
  };
  playerSkiffRoot.add(body);
  worldState.playerSkiffBody = body;
  applyCockpitHandedness(saveData.dominantHand, body);
  applyCockpitErgonomicOffsets(body);
  return body;
}

export function applyCockpitErgonomicOffsets(targetBody = worldState.playerSkiffBody) {
  const ud = targetBody?.userData;
  if (!ud) return;
  const yy = clamp(Number(saveData.yokeOffsetY) || 0, -0.18, 0.18);
  const yz = clamp(Number(saveData.yokeOffsetZ) || 0, -0.18, 0.18);
  const ty = clamp(Number(saveData.throttleOffsetY) || 0, -0.18, 0.18);
  const tz = clamp(Number(saveData.throttleOffsetZ) || 0, -0.18, 0.18);
  if (ud.yokeAssembly) {
    ud.yokeAssembly.position.set(0, yy, yz);
  }
  if (ud.throttleGroup) {
    const isLeftDom = saveData.dominantHand === 'left';
    ud.throttleGroup.position.set(isLeftDom ? 0.44 : -0.44, 0.48 + ty, -0.46 + tz);
  }
}

export function resetCockpitErgonomicOffsets(targetBody = worldState.playerSkiffBody) {
  saveData.yokeOffsetY = 0;
  saveData.yokeOffsetZ = 0;
  saveData.throttleOffsetY = 0;
  saveData.throttleOffsetZ = 0;
  applyCockpitErgonomicOffsets(targetBody);
}

export function applyCockpitHandedness(dominantHand = saveData.dominantHand, targetBody = worldState.playerSkiffBody) {
  const ud = targetBody?.userData;
  if (!ud?.throttleGroup) return;
  const isLeftDom = dominantHand === 'left';
  const ty = clamp(Number(saveData.throttleOffsetY) || 0, -0.18, 0.18);
  const tz = clamp(Number(saveData.throttleOffsetZ) || 0, -0.18, 0.18);
  ud.throttleGroup.position.set(isLeftDom ? 0.44 : -0.44, 0.48 + ty, -0.46 + tz);
  if (ud.detentStrip) {
    ud.detentStrip.position.x = isLeftDom ? -0.032 : 0.032;
  }
}

export function applyPlayerSkiffStyle(skiffDef = getSelectedSkiff()) {
  const playerSkiffBody = worldState.playerSkiffBody;
  if (!playerSkiffBody) return;
  const ud = playerSkiffBody.userData;
  const liv = getSelectedLivery();
  const pal = getActivePlayerVisualPalette();
  const hullTex = getLiveryHullTexture(liv.id);

  ud.hullMat.map = hullTex;
  ud.hullMat.color.setHex(liv.useSkiffColors ? skiffDef.primary : 0xffffff);
  ud.hullMat.needsUpdate = true;

  if (ud.hullMat.userData.rimUniforms) {
    ud.hullMat.userData.rimUniforms.uRimColor.value.setHex(pal.rimHex);
  }
  ud.trimMat.color.setHex(pal.accent);
  ud.wingCellMat.color.setHex(pal.cellHex);
  if (ud.gliderMembraneMat) {
    ud.gliderMembraneMat.color.setHex(pal.trailHex);
  }

  for (const thr of ud.thrusters) {
    thr.innerMat.uniforms.uCoreColor.value.setHex(pal.plumeCore);
    thr.innerMat.uniforms.uMidColor.value.setHex(pal.plumeMid);
    thr.innerMat.uniforms.uTailColor.value.setHex(pal.plumeTail);
    thr.outerMat.uniforms.uCoreColor.value.setHex(pal.plumeMid);
    thr.outerMat.uniforms.uMidColor.value.setHex(pal.plumeTail);
    thr.outerMat.uniforms.uTailColor.value.setHex(pal.trailHex);
    if (thr.halo) thr.halo.material.color.setHex(pal.plumeMid);
  }

  const eq = getEquippedParts();
  if (ud.partCoreGroup) {
    ud.partCoreGroup.visible = eq.core.tier > 0;
    const cs = eq.core.tier === 2 ? 1.18 : 0.92;
    ud.partCoreGroup.scale.set(cs, cs, eq.core.tier === 2 ? 1.25 : 0.95);
  }
  if (ud.partFinsGroup) {
    ud.partFinsGroup.visible = eq.fins.tier > 0;
    const fs = eq.fins.tier === 2 ? 1.24 : 0.9;
    ud.partFinsGroup.scale.set(1, fs, eq.fins.tier === 2 ? 1.18 : 0.92);
  }
  if (ud.partWingsGroup) {
    ud.partWingsGroup.visible = eq.wings.tier > 0;
    const ws = eq.wings.tier === 2 ? 1.22 : 0.92;
    ud.partWingsGroup.scale.set(ws, 1, ws);
  }
}

// ---------------------------------------------------------------------------
// 3. MINIATURE WIREFRAME RADAR & COCKPIT BIOME MOTES
// ---------------------------------------------------------------------------
let radarCenter = new THREE.Vector3();
let radarScale = 0.0005;
let radarLine = null;
const radarBlips = [];

export function initCockpitRadarBlips() {
  const playerSkiffBody = worldState.playerSkiffBody;
  if (!playerSkiffBody || radarBlips.length > 0) return;
  const blipGeo = new THREE.SphereGeometry(0.0075, 8, 6);
  const { radarTrackRoot } = playerSkiffBody.userData;
  [0xf5c542, 0x10b981, 0x3b82f6, 0xa855f7].forEach((hex, idx) => {
    const b = new THREE.Mesh(blipGeo, new THREE.MeshBasicMaterial({ color: hex }));
    if (idx === 0) b.scale.setScalar(1.35);
    radarTrackRoot.add(b);
    radarBlips.push(b);
  });
}

export function rebuildCockpitRadar() {
  const playerSkiffBody = worldState.playerSkiffBody;
  if (!playerSkiffBody) return;
  const { cockpitRadarGroup, radarTrackRoot } = playerSkiffBody.userData;
  const trackPts = worldState.trackPts;
  if (radarLine) {
    radarTrackRoot.remove(radarLine);
    radarLine.geometry.dispose();
    radarLine.material.dispose();
    radarLine = null;
  }
  if (!trackPts || trackPts.length === 0) {
    cockpitRadarGroup.visible = false;
    return;
  }
  cockpitRadarGroup.visible = true;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const p of trackPts) {
    if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    if (p.z < minZ) minZ = p.z; if (p.z > maxZ) maxZ = p.z;
  }
  radarCenter.set((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5);
  const maxSpan = Math.max(20, maxX - minX, maxZ - minZ);
  radarScale = 0.155 / maxSpan;

  const pts = [];
  for (let i = 0; i < trackPts.length; i += 4) {
    const p = trackPts[i];
    pts.push(
      (p.x - radarCenter.x) * radarScale,
      (p.y - radarCenter.y) * radarScale,
      (p.z - radarCenter.z) * radarScale
    );
  }
  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const lineMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
  radarLine = new THREE.LineLoop(lineGeo, lineMat);
  radarTrackRoot.add(radarLine);
}

export function updateCockpitRadar() {
  const playerSkiffBody = worldState.playerSkiffBody;
  const player = worldState.player;
  if (!playerSkiffBody || !player) return;
  const { cockpitRadarGroup, radarTrackRoot } = playerSkiffBody.userData;
  cockpitRadarGroup.visible = gpState.phase !== 'podium';
  if (!cockpitRadarGroup.visible) return;
  radarTrackRoot.rotation.y = -(player.heading + Math.PI);
  const isTT = gpState.mode === 'timeTrial';
  const racers = worldState.racers;
  const pbGhostMesh = worldState.pbGhostMesh;
  const rivalGhostMesh = worldState.rivalGhostMesh;

  for (let i = 0; i < racers.length && i < radarBlips.length; i++) {
    const blip = radarBlips[i];
    if (isTT) {
      if (i === 0) {
        blip.visible = true;
        blip.position.set(
          (player.pos.x - radarCenter.x) * radarScale,
          (player.pos.y - radarCenter.y) * radarScale + 0.006,
          (player.pos.z - radarCenter.z) * radarScale
        );
        blip.material.color.set(player.def.hex);
      } else if (i === 1 && ghostState.pb.active && pbGhostMesh) {
        blip.visible = true;
        blip.position.set(
          (pbGhostMesh.position.x - radarCenter.x) * radarScale,
          (pbGhostMesh.position.y - radarCenter.y) * radarScale + 0.006,
          (pbGhostMesh.position.z - radarCenter.z) * radarScale
        );
        blip.material.color.setHex(0x38bdf8);
      } else if (i === 2 && ghostState.rival.active && rivalGhostMesh) {
        blip.visible = true;
        blip.position.set(
          (rivalGhostMesh.position.x - radarCenter.x) * radarScale,
          (rivalGhostMesh.position.y - radarCenter.y) * radarScale + 0.006,
          (rivalGhostMesh.position.z - radarCenter.z) * radarScale
        );
        blip.material.color.setHex(0xf5c542);
      } else {
        blip.visible = false;
      }
      continue;
    }
    blip.visible = true;
    const r = racers[i];
    blip.position.set(
      (r.pos.x - radarCenter.x) * radarScale,
      (r.pos.y - radarCenter.y) * radarScale + 0.006,
      (r.pos.z - radarCenter.z) * radarScale
    );
    blip.material.color.set(r.def.hex);
  }
}

const COCKPIT_MOTE_COUNT = 36;
const cockpitMoteData = [];
export const cockpitMotes = new THREE.InstancedMesh(
  new THREE.OctahedronGeometry(0.016, 0),
  new THREE.MeshBasicMaterial({
    color: 0xfcd34d,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
  COCKPIT_MOTE_COUNT
);
cockpitMotes.frustumCulled = false;
for (let i = 0; i < COCKPIT_MOTE_COUNT; i++) {
  const side = i % 2 === 0 ? 1 : -1;
  cockpitMoteData.push({
    x: side * (0.65 + Math.random() * 1.6),
    y: (Math.random() - 0.35) * 1.4,
    z: -0.8 - Math.random() * 6.5,
    phase: Math.random() * Math.PI * 2,
  });
}
camera.add(cockpitMotes);

export function configureCockpitMotes(stage) {
  const themeColors = stage.isNightStorm
    ? { meroe: 0xfde047, serengeti: 0x5eead4, kilimanjaro: 0xffffff, victoria: 0xbae6fd, caldera: 0xfdba74 }
    : { meroe: 0xfcd34d, serengeti: 0xfef08a, kilimanjaro: 0xe0f2fe, victoria: 0x99f6e4, caldera: 0xff6b1a };
  cockpitMotes.material.color.setHex(themeColors[stage.theme] || 0xfcd34d);
}

export function updateCockpitMotes(dt, nowMs) {
  const player = worldState.player;
  if (!player || gpState.phase === 'podium') {
    cockpitMotes.visible = false;
    return;
  }
  cockpitMotes.visible = true;
  const speedStream = 1.6 + Math.max(0, player.speed) * 0.36;
  const tSec = nowMs * 0.001;
  _q1.identity();
  const sStretch = 1.0 + clamp(player.speed / 28, 0, 2.4);
  _v2.set(1, 1, sStretch);
  for (let i = 0; i < COCKPIT_MOTE_COUNT; i++) {
    const m = cockpitMoteData[i];
    m.z += speedStream * dt;
    if (m.z > 0.25) m.z = -7.2 - Math.random() * 1.5;
    const sx = m.x + Math.sin(tSec * 2.2 + m.phase) * 0.08;
    const sy = m.y + Math.cos(tSec * 1.8 + m.phase) * 0.08;
    _v1.set(sx, sy, m.z);
    _m4.compose(_v1, _q1, _v2);
    cockpitMotes.setMatrixAt(i, _m4);
  }
  cockpitMotes.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// 4. FLOATING 3D STANDINGS BOARD & IN-WORLD HOLO-LEADERBOARD TERMINAL
// ---------------------------------------------------------------------------
const holoCanvas = document.createElement('canvas');
holoCanvas.width = 1024;
holoCanvas.height = 512;
const holoCtx = holoCanvas.getContext('2d');
const holoTex = new THREE.CanvasTexture(holoCanvas);
holoTex.colorSpace = THREE.SRGBColorSpace;
export const cupHoloBoard = new THREE.Group();
cupHoloBoard.position.set(0, 1.38, -2.55);
cupHoloBoard.visible = false;
const cupHoloPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(1.95, 0.98),
  new THREE.MeshBasicMaterial({ map: holoTex, transparent: true, side: THREE.DoubleSide })
);
const cupHoloFrame = new THREE.Mesh(
  new THREE.PlaneGeometry(2.02, 1.04),
  new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.25, side: THREE.DoubleSide })
);
cupHoloFrame.position.z = -0.01;
cupHoloBoard.add(cupHoloFrame, cupHoloPlane);
cockpitRig.add(cupHoloBoard);
worldState.cupHoloBoard = cupHoloBoard;

export function renderCupHoloBoard(title, subtitle, rows, footer) {
  const ctx = holoCtx;
  const w = 1024;
  const h = 512;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(10, 7, 24, 0.92)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#f5c542';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.fillStyle = '#ef4444';
  ctx.fillRect(10, 10, 334, 10);
  ctx.fillStyle = '#f5c542';
  ctx.fillRect(344, 10, 336, 10);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(680, 10, 334, 10);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f5c542';
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillText(title, w / 2, 74);

  ctx.fillStyle = '#d8cef0';
  ctx.font = '600 23px system-ui, sans-serif';
  ctx.fillText(subtitle, w / 2, 114);

  rows.slice(0, 4).forEach((row, idx) => {
    const y = 148 + idx * 68;
    ctx.fillStyle = row.isPlayer ? 'rgba(245, 197, 66, 0.22)' : 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(46, y, w - 92, 56);
    ctx.strokeStyle = row.isPlayer ? '#f5c542' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    ctx.strokeRect(46, y, w - 92, 56);

    ctx.textAlign = 'left';
    ctx.fillStyle = row.isPlayer ? '#fff8df' : '#e2e8f0';
    ctx.font = row.isPlayer ? '800 26px system-ui, sans-serif' : '700 24px system-ui, sans-serif';
    ctx.fillText(row.left, 68, y + 37);

    ctx.textAlign = 'right';
    ctx.fillStyle = '#f5c542';
    ctx.fillText(row.right, w - 68, y + 37);
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 24px system-ui, sans-serif';
  ctx.fillText(footer, w / 2, 472);
  holoTex.needsUpdate = true;
  cupHoloBoard.visible = true;
}

const vrSocialCanvas = document.createElement('canvas');
vrSocialCanvas.width = 1024;
vrSocialCanvas.height = 680;
const vrSocialCtx = vrSocialCanvas.getContext('2d');
const vrSocialTex = new THREE.CanvasTexture(vrSocialCanvas);
vrSocialTex.colorSpace = THREE.SRGBColorSpace;

export const vrSocialTerminal = new THREE.Group();
vrSocialTerminal.position.set(0, 1.28, -1.85);
vrSocialTerminal.visible = false;
export const vrSocialPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(1.88, 1.24),
  new THREE.MeshBasicMaterial({ map: vrSocialTex, transparent: true, side: THREE.DoubleSide })
);
const vrSocialFrame = new THREE.Mesh(
  new THREE.PlaneGeometry(1.94, 1.30),
  new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
);
vrSocialFrame.position.z = -0.01;
vrSocialTerminal.add(vrSocialFrame, vrSocialPlane);
cockpitRig.add(vrSocialTerminal);
worldState.vrSocialTerminal = vrSocialTerminal;

const vrMenuLaserGeo = new THREE.CylinderGeometry(0.003, 0.005, 1.0, 6);
vrMenuLaserGeo.rotateX(Math.PI / 2);
vrMenuLaserGeo.translate(0, 0, -0.5);
export const vrMenuLaser = new THREE.Mesh(
  vrMenuLaserGeo,
  new THREE.MeshBasicMaterial({
    color: 0xf5c542,
    transparent: true,
    opacity: 0.85,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  })
);
vrMenuLaser.visible = false;
scene.add(vrMenuLaser);

export const vrMenuDot = new THREE.Mesh(
  new THREE.RingGeometry(0.012, 0.022, 16),
  new THREE.MeshBasicMaterial({
    color: 0xf5c542,
    transparent: true,
    opacity: 0.95,
    side: THREE.DoubleSide,
    depthTest: false,
  })
);
vrMenuDot.visible = false;
scene.add(vrMenuDot);

export const vrTerminalState = {
  mode: 'leaderboard',
  keypadTarget: 'callsign',
  keypadBuffer: '',
  hoveredId: null,
  dirty: true,
  buttons: [],
  triggerLatch: false,
  statusMsg: 'POINT LASER & PULL TRIGGER TO SELECT CALLSIGN OR RACE GHOST',
};

let startRaceCb = null;
let toggleBtnEl = null;
export function bindTerminalHooks({ onStartStageRace, btnToggleVrLb }) {
  startRaceCb = onStartStageRace;
  toggleBtnEl = btnToggleVrLb;
}

export function markVRSocialTerminalDirty() {
  vrTerminalState.dirty = true;
}

export function toggleVRSocialTerminal(forceOpen = null) {
  const next = forceOpen === null ? !vrSocialTerminal.visible : Boolean(forceOpen);
  vrSocialTerminal.visible = next;
  if (next) {
    cupHoloBoard.visible = false;
    vrTerminalState.dirty = true;
    fetchTrackLeaderboard();
  } else {
    vrMenuLaser.visible = false;
    vrMenuDot.visible = false;
  }
  if (toggleBtnEl) {
    toggleBtnEl.textContent = next ? 'Close LB' : 'Holo LB';
  }
}

function addVRTermButton(id, x, y, w, h, onClick) {
  vrTerminalState.buttons.push({ id, x, y, w, h, onClick });
}

function drawVRTermBtn(ctx, id, x, y, w, h, label, opts = {}) {
  const hovered = vrTerminalState.hoveredId === id;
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

export function renderVRSocialTerminal() {
  if (!vrSocialTerminal.visible || !vrTerminalState.dirty) return;
  vrTerminalState.dirty = false;
  vrTerminalState.buttons = [];

  const ctx = vrSocialCtx;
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

  const pilotTag = sanitizeCallsign(saveData.callsign);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 16px system-ui, sans-serif';
  ctx.fillText('PILOT CALLSIGN', 28, 44);
  ctx.fillStyle = '#f5c542';
  ctx.font = '900 28px system-ui, sans-serif';
  ctx.fillText(pilotTag, 28, 76);

  ctx.fillStyle = socialState.online ? '#10b981' : '#f59e0b';
  ctx.font = '800 14px system-ui, sans-serif';
  ctx.fillText(socialState.online ? '● CLOUDFLARE KV LIVE' : '● OFFLINE LOCAL GHOSTS', 250, 74);

  drawVRTermBtn(ctx, 'hdr_edit_tag', 460, 32, 134, 46, 'EDIT TAG', { border: '#38bdf8' });
  addVRTermButton('hdr_edit_tag', 460, 32, 134, 46, () => {
    vrTerminalState.mode = 'keypad';
    vrTerminalState.keypadTarget = 'callsign';
    vrTerminalState.keypadBuffer = sanitizeCallsign(saveData.callsign);
    markVRSocialTerminalDirty();
  });

  drawVRTermBtn(ctx, 'hdr_code', 606, 32, 138, 46, 'ENTER CODE', { border: '#f5c542' });
  addVRTermButton('hdr_code', 606, 32, 138, 46, () => {
    vrTerminalState.mode = 'keypad';
    vrTerminalState.keypadTarget = 'challenge';
    vrTerminalState.keypadBuffer = '';
    markVRSocialTerminalDirty();
  });

  drawVRTermBtn(ctx, 'hdr_race_tt', 756, 32, 146, 46, 'RACE TT NOW', {
    active: true,
    activeFill: 'rgba(16, 185, 129, 0.28)',
    activeBorder: '#10b981',
  });
  addVRTermButton('hdr_race_tt', 756, 32, 146, 46, () => {
    worldState.onSetRaceMode?.('timeTrial');
    toggleVRSocialTerminal(false);
    startRaceCb?.(gpState.stageIndex);
  });

  drawVRTermBtn(ctx, 'hdr_close', 914, 32, 82, 46, 'CLOSE', { border: '#ef4444' });
  addVRTermButton('hdr_close', 914, 32, 82, 46, () => toggleVRSocialTerminal(false));

  CALLSIGN_PRESETS.forEach((preset, idx) => {
    const bx = 28 + idx * 162;
    const by = 92;
    const bw = 152;
    const bh = 36;
    const bid = `preset_${idx}`;
    drawVRTermBtn(ctx, bid, bx, by, bw, bh, preset, {
      active: pilotTag === preset,
      activeBorder: '#38bdf8',
      font: '800 16px system-ui, sans-serif',
    });
    addVRTermButton(bid, bx, by, bw, bh, () => {
      setPilotCallsign(preset);
      vrTerminalState.statusMsg = `PILOT CALLSIGN SET TO ${preset}`;
      markVRSocialTerminalDirty();
    });
  });

  if (vrTerminalState.mode === 'keypad') {
    const isChallenge = vrTerminalState.keypadTarget === 'challenge';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5c542';
    ctx.font = '900 22px system-ui, sans-serif';
    ctx.fillText(isChallenge ? 'ENTER 6-CHARACTER RIVAL CHALLENGE CODE' : 'CUSTOMIZE PILOT CALLSIGN (3–12 CHARS)', 28, 166);

    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(28, 182, 968, 56);
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(28, 182, 968, 56);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff8df';
    ctx.font = '900 32px ui-monospace, monospace';
    ctx.fillText(vrTerminalState.keypadBuffer || (isChallenge ? '______' : 'SOLAR-01'), W / 2, 220);

    const rows = [
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
      ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
      ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '-'],
      ['Z', 'X', 'C', 'V', 'B', 'N', 'M', 'DEL', 'CLR', 'OK'],
    ];
    rows.forEach((row, rIdx) => {
      row.forEach((key, cIdx) => {
        const kw = 88;
        const kh = 68;
        const kx = 28 + cIdx * 97;
        const ky = 258 + rIdx * 80;
        const kid = `vk_${rIdx}_${cIdx}`;
        const isAction = key === 'DEL' || key === 'CLR' || key === 'OK';
        drawVRTermBtn(ctx, kid, kx, ky, kw, kh, key, {
          active: key === 'OK',
          activeFill: 'rgba(16, 185, 129, 0.34)',
          activeBorder: '#10b981',
          border: isAction ? '#38bdf8' : 'rgba(255,255,255,0.22)',
          font: '900 24px system-ui, sans-serif',
        });
        addVRTermButton(kid, kx, ky, kw, kh, async () => {
          const maxLen = isChallenge ? 6 : 12;
          if (key === 'DEL') {
            vrTerminalState.keypadBuffer = vrTerminalState.keypadBuffer.slice(0, -1);
          } else if (key === 'CLR') {
            vrTerminalState.keypadBuffer = '';
          } else if (key === 'OK') {
            if (isChallenge) {
              const res = await loadChallengeByCode(vrTerminalState.keypadBuffer);
              vrTerminalState.statusMsg = res.ok
                ? `LOADED RIVAL CODE ${res.challenge.challengeCode} (${res.challenge.callsign})`
                : res.error || 'CODE NOT FOUND';
            } else {
              const saved = setPilotCallsign(vrTerminalState.keypadBuffer);
              vrTerminalState.statusMsg = `CALLSIGN SAVED: ${saved}`;
            }
            vrTerminalState.mode = 'leaderboard';
          } else if (!(isChallenge && key === '-') && vrTerminalState.keypadBuffer.length < maxLen) {
            vrTerminalState.keypadBuffer += key;
          }
          markVRSocialTerminalDirty();
        });
      });
    });

    drawVRTermBtn(ctx, 'vk_back', 28, 586, 220, 48, 'BACK TO LEADERBOARD', { border: '#f5c542' });
    addVRTermButton('vk_back', 28, 586, 220, 48, () => {
      vrTerminalState.mode = 'leaderboard';
      markVRSocialTerminalDirty();
    });
  } else {
    const { stageIndex, dir, weather } = getCurrentTrackApiParams();
    const activeRival = getSelectedRivalForCurrentTrack();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f5c542';
    ctx.font = '900 20px system-ui, sans-serif';
    ctx.fillText(
      `TOP 10 WORLD RECORDS · ${STAGES[stageIndex].short.toUpperCase()} (${dir === 'rev' ? 'REV' : 'FWD'} · ${weather === 'night' ? 'NIGHT' : 'DAY'})`,
      28,
      164
    );
    ctx.textAlign = 'right';
    ctx.fillStyle = '#38bdf8';
    ctx.font = '800 16px system-ui, sans-serif';
    ctx.fillText(
      activeRival ? `GOLD GHOST: ${activeRival.callsign} (${(activeRival.lapTimeMs / 1000).toFixed(2)}s)` : 'GOLD GHOST: NONE',
      996,
      164
    );

    const recs = (socialState.activeRecords || []).slice(0, 10);
    recs.forEach((rec, idx) => {
      const ry = 178 + idx * 43;
      const isSel = Boolean(
        activeRival &&
          ((rec.ghostId && activeRival.ghostId === rec.ghostId) ||
            (!rec.ghostId && activeRival.callsign === rec.callsign && activeRival.rank === rec.rank))
      );
      ctx.fillStyle = isSel ? 'rgba(245, 197, 66, 0.2)' : 'rgba(255, 255, 255, 0.05)';
      ctx.fillRect(28, ry, 800, 38);
      ctx.strokeStyle = isSel ? '#f5c542' : 'rgba(255, 255, 255, 0.12)';
      ctx.lineWidth = isSel ? 2 : 1;
      ctx.strokeRect(28, ry, 800, 38);

      ctx.textAlign = 'left';
      ctx.fillStyle = rec.rank === 1 ? '#facc15' : rec.rank <= 3 ? '#cbd5e1' : '#94a3b8';
      ctx.font = '900 19px system-ui, sans-serif';
      ctx.fillText(`#${rec.rank}`, 42, ry + 26);

      ctx.fillStyle = '#fff8df';
      ctx.fillText(`${rec.callsign}${rec.isSeed ? ' ★' : ''}`, 102, ry + 26);

      const skDef = getSkiffById(rec.skiffId);
      const livDef = LIVERIES.find((l) => l.id === rec.liveryId) || LIVERIES[0];
      ctx.fillStyle = skDef.hex;
      ctx.fillRect(360, ry + 11, 14, 14);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText(`${skDef.short} · ${livDef.short.split(' ')[0]}`, 384, ry + 25);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#38bdf8';
      ctx.font = '900 20px system-ui, sans-serif';
      ctx.fillText(`${(rec.lapTimeMs / 1000).toFixed(2)}s`, 812, ry + 26);

      const gBtnId = `race_ghost_${idx}`;
      drawVRTermBtn(ctx, gBtnId, 836, ry, 160, 38, isSel ? 'ACTIVE ★' : 'RACE GHOST', {
        active: isSel,
        activeFill: 'rgba(245, 197, 66, 0.34)',
        activeBorder: '#f5c542',
        border: '#38bdf8',
        font: '800 15px system-ui, sans-serif',
      });
      addVRTermButton(gBtnId, 836, ry, 160, 38, async () => {
        await selectRivalGhost(isSel ? null : rec, true);
        vrTerminalState.statusMsg = isSel ? 'RIVAL GHOST CLEARED' : `LOCKED GOLD GHOST: ${rec.callsign}`;
        markVRSocialTerminalDirty();
      });
    });
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '700 16px system-ui, sans-serif';
  ctx.fillText(vrTerminalState.statusMsg, W / 2, H - 18);

  vrSocialTex.needsUpdate = true;
}

export function handleVRTerminalCanvasClick(cx, cy) {
  for (const btn of vrTerminalState.buttons) {
    if (cx >= btn.x && cx <= btn.x + btn.w && cy >= btn.y && cy <= btn.y + btn.h) {
      sound.playButtonChime(700);
      btn.onClick();
      return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------------------
// 5. TOUCH CONTROLLER GAUNTLETS & WRIST-CANNON TARGET RETICLE
// ---------------------------------------------------------------------------
export function buildControllerGauntlet(isLeft) {
  const g = new THREE.Group();
  const side = isLeft ? -1 : 1;
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.14, 12), obsidianMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.scale.set(1.0, 1.0, 0.72);
  cuff.position.set(0, -0.01, 0.035);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 8, 16), goldMat);
  ring.scale.set(1.0, 0.75, 1.0);
  ring.position.set(0, -0.005, -0.015);
  const gem = new THREE.Mesh(new THREE.CapsuleGeometry(0.01, 0.085, 6, 8), isLeft ? violetGlowMat : goldGlowMat);
  gem.rotation.x = Math.PI / 2;
  gem.position.set(0, 0.026, 0.015);
  const palmMesh = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.026, 0.068), obsidianMat);
  palmMesh.position.set(0, -0.01, -0.06);

  const indexPivot = new THREE.Group();
  indexPivot.position.set(-side * 0.024, -0.002, -0.092);
  const indexDigit = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.048, 4, 6), goldMat);
  indexDigit.rotation.x = Math.PI / 2;
  indexDigit.position.z = -0.028;
  const fingerTipMarker = new THREE.Object3D();
  fingerTipMarker.position.set(0, 0, -0.062);
  indexPivot.add(indexDigit, fingerTipMarker);

  const fingersPivot = new THREE.Group();
  fingersPivot.position.set(side * 0.014, -0.005, -0.092);
  const fingerCluster = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.018, 0.052), obsidianMat);
  fingerCluster.position.z = -0.024;
  fingersPivot.add(fingerCluster);

  const thumbPivot = new THREE.Group();
  thumbPivot.position.set(-side * 0.038, -0.012, -0.065);
  const thumbDigit = new THREE.Mesh(new THREE.CapsuleGeometry(0.009, 0.036, 4, 6), goldMat);
  thumbDigit.rotation.x = Math.PI / 2;
  thumbDigit.rotation.z = side * 0.55;
  thumbDigit.position.set(-side * 0.012, 0, -0.02);
  thumbPivot.add(thumbDigit);

  const cannonGroup = new THREE.Group();
  cannonGroup.position.set(0, 0.036, -0.03);
  cannonGroup.visible = false;
  const railL = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.014, 0.13), goldMat);
  railL.position.set(-0.02, 0, -0.02);
  const railR = railL.clone();
  railR.position.x = 0.02;
  const emitterCoreMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const emitterCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.018, 0), emitterCoreMat);
  emitterCore.position.set(0, 0.004, -0.075);
  const laserGeo = new THREE.CylinderGeometry(0.004, 0.008, 1.0, 6);
  laserGeo.rotateX(Math.PI / 2);
  laserGeo.translate(0, 0, -0.5);
  const laserMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const laserBeam = new THREE.Mesh(laserGeo, laserMat);
  laserBeam.position.set(0, 0.004, -0.085);
  cannonGroup.add(railL, railR, emitterCore, laserBeam);

  // Diegetic Dorsal Gauntlet Ammo / Overcharge Pips & Incoming Threat Bearing Arc
  const ammoStripGroup = new THREE.Group();
  ammoStripGroup.position.set(0, 0.029, 0.028);
  const stripBezel = new THREE.Mesh(
    new THREE.BoxGeometry(0.044, 0.007, 0.034),
    obsidianMat
  );
  ammoStripGroup.add(stripBezel);
  const ammoPips = [];
  const pipGeo = new THREE.BoxGeometry(0.010, 0.006, 0.022);
  for (let i = 0; i < 3; i++) {
    const pipMat = new THREE.MeshBasicMaterial({ color: 0x1e293b });
    const pip = new THREE.Mesh(pipGeo, pipMat);
    pip.position.set((i - 1) * 0.013, 0.004, 0);
    ammoStripGroup.add(pip);
    ammoPips.push({ mesh: pip, mat: pipMat });
  }

  const threatArcPivot = new THREE.Group();
  threatArcPivot.position.set(0, 0.035, 0.028);
  threatArcPivot.visible = false;
  const threatArcGeo = new THREE.RingGeometry(0.032, 0.041, 14, 1, -Math.PI * 0.85, Math.PI * 0.7);
  threatArcGeo.rotateX(-Math.PI / 2);
  const threatArcMat = new THREE.MeshBasicMaterial({
    color: 0xef4444,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const threatArcMesh = new THREE.Mesh(threatArcGeo, threatArcMat);
  threatArcPivot.add(threatArcMesh);

  // Detachable Solar Core cell visual when grabbed from shoulder capacitor dock
  const heldCapacitorMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.026, 0),
    new THREE.MeshBasicMaterial({ color: 0xfef08a })
  );
  heldCapacitorMesh.position.set(0, -0.014, -0.055);
  heldCapacitorMesh.visible = false;

  // Holographic Wrist-Tap Pause / Menu Watch Plate
  const wristMenuBadge = new THREE.Group();
  wristMenuBadge.position.set(isLeft ? 0.042 : -0.042, 0.025, 0.065);
  const badgePlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.042, 0.012, 0.048),
    new THREE.MeshBasicMaterial({ color: 0x0b1120 })
  );
  const badgeRim = new THREE.Mesh(
    new THREE.BoxGeometry(0.048, 0.008, 0.054),
    cyanGlowMat
  );
  badgeRim.position.y = -0.001;
  wristMenuBadge.add(badgeRim, badgePlate);

  g.add(
    cuff,
    ring,
    gem,
    palmMesh,
    indexPivot,
    fingersPivot,
    thumbPivot,
    cannonGroup,
    ammoStripGroup,
    threatArcPivot,
    heldCapacitorMesh,
    wristMenuBadge
  );
  g.userData = {
    isLeft,
    indexPivot,
    fingersPivot,
    thumbPivot,
    fingerTipMarker,
    wristMenuBadge,
    cannonGroup,
    emitterCore,
    emitterCoreMat,
    laserBeam,
    laserMat,
    ammoStripGroup,
    ammoPips,
    threatArcPivot,
    threatArcMat,
    heldCapacitorMesh,
    gripBlend: 0,
    pointBlend: 0,
  };
  return g;
}

export function updateGauntletPose(gauntlet, dt, gripTarget, pointTarget) {
  const ud = gauntlet?.userData;
  if (!ud) return;
  ud.gripBlend = lerp(ud.gripBlend, gripTarget, clamp(dt * 14, 0, 1));
  ud.pointBlend = lerp(ud.pointBlend, pointTarget, clamp(dt * 14, 0, 1));
  const g = ud.gripBlend;
  const p = ud.pointBlend;
  const side = ud.isLeft ? -1 : 1;
  ud.indexPivot.rotation.x = lerp(-0.22 - g * 1.15, 0.06, p);
  ud.fingersPivot.rotation.x = -0.32 - Math.max(g * 1.15, p * 0.95);
  ud.thumbPivot.rotation.y = side * (0.25 + g * 0.65);
  ud.thumbPivot.rotation.x = -0.15 - g * 0.45;
}

export const wristReticleGroup = new THREE.Group();
wristReticleGroup.visible = false;
export const reticleOuterMat = new THREE.MeshBasicMaterial({
  color: 0x38bdf8,
  transparent: true,
  opacity: 0.9,
  blending: THREE.AdditiveBlending,
  side: THREE.DoubleSide,
  depthTest: false,
  depthWrite: false,
});
export const reticleOuter = new THREE.Mesh(new THREE.RingGeometry(0.92, 1.16, 4), reticleOuterMat);
export const reticleInner = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.58, 4), reticleOuterMat);
wristReticleGroup.add(reticleOuter, reticleInner);
scene.add(wristReticleGroup);
worldState.wristReticleGroup = wristReticleGroup;
worldState.reticleOuter = reticleOuter;
worldState.reticleInner = reticleInner;
worldState.reticleOuterMat = reticleOuterMat;

export const xrControllers = [0, 1].map((idx) => {
  const ctrl = renderer.xr.getController(idx);
  xrSpaceRig.add(ctrl);
  const gauntlet = buildControllerGauntlet(idx === 1);
  ctrl.add(gauntlet);
  return { ctrl, gauntlet, handedness: idx === 0 ? 'right' : 'left', inputSource: null };
});
worldState.xrControllers = xrControllers;

xrControllers.forEach((slot) => {
  slot.ctrl.addEventListener('connected', (e) => {
    slot.inputSource = e.data;
    if (e.data?.handedness === 'left' || e.data?.handedness === 'right') {
      slot.handedness = e.data.handedness;
      slot.gauntlet.userData.isLeft = slot.handedness === 'left';
    }
  });
  slot.ctrl.addEventListener('disconnected', () => {
    slot.inputSource = null;
  });
});

// ---------------------------------------------------------------------------
// 6. SCULPTED DRACO GLB RIVAL SKIFFS, ANIMATED PILOTS & DUAL GHOSTS
// ---------------------------------------------------------------------------
export function buildRivalSkiffMesh(def, opts = {}) {
  const isGhost = Boolean(opts.isGhost);
  const g = new THREE.Group();
  const cw = pbrSets.carbon_weave;
  const gm = pbrSets.gold_metal;

  const hullMat = applySkiffFresnelShader(
    new THREE.MeshPhysicalMaterial({
      color: def.primary,
      roughness: 0.22,
      metalness: 0.78,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
      roughnessMap: cw ? cw.roughness : vehicleFlakeRoughnessTex,
      normalMap: cw ? cw.normal : null,
      normalScale: new THREE.Vector2(0.42, 0.42),
      bumpMap: cw ? null : vehiclePanelBumpTex,
      bumpScale: 0.025,
    }),
    def.rimHex || def.accent,
    2.5,
    0.95
  );

  const accMat = new THREE.MeshStandardMaterial({
    color: opts.showcasePal ? opts.showcasePal.accent : def.accent,
    map: gm ? gm.albedo : null,
    normalMap: gm ? gm.normal : null,
    roughnessMap: gm ? gm.roughness : null,
    roughness: 0.20,
    metalness: 0.88,
  });

  if (opts.showcaseLiv) {
    hullMat.map = getLiveryHullTexture(opts.showcaseLiv.id);
    hullMat.color.setHex(opts.showcaseLiv.useSkiffColors ? def.primary : 0xffffff);
    if (hullMat.userData.rimUniforms && opts.showcasePal) {
      hullMat.userData.rimUniforms.uRimColor.value.setHex(opts.showcasePal.rimHex);
    }
  }

  const canopyMat = new THREE.MeshPhysicalMaterial({
    color: 0x0f172a,
    roughness: 0.08,
    metalness: 0.15,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.72,
  });

  const modelKey = def.id === 'zuri' ? 'skiff_zuri' : def.id === 'kwame' ? 'skiff_kwame' : def.id === 'nia' ? 'skiff_nia' : 'skiff_kaelo';
  const glbHull = getModelSubmesh(modelKey, 'hull');
  const glbTrim = getModelSubmesh(modelKey, 'trim');
  const glbIntake = getModelSubmesh(modelKey, 'intake');
  const glbCanopy = getModelSubmesh(modelKey, 'canopy');
  const glbThrL = getModelSubmesh(modelKey, 'thruster_l');
  const glbThrR = getModelSubmesh(modelKey, 'thruster_r');

  if (glbHull) {
    const hullMesh = new THREE.Mesh(glbHull, hullMat);
    hullMesh.castShadow = !isGhost;
    hullMesh.receiveShadow = !isGhost;
    g.add(hullMesh);
    if (glbTrim) {
      const trimMesh = new THREE.Mesh(glbTrim, accMat);
      trimMesh.castShadow = !isGhost;
      g.add(trimMesh);
    }
    if (glbIntake) g.add(new THREE.Mesh(glbIntake, obsidianMat));
    if (glbCanopy && isGhost) g.add(new THREE.Mesh(glbCanopy, canopyMat));
    if (glbThrL) g.add(new THREE.Mesh(glbThrL, obsidianMat));
    if (glbThrR) g.add(new THREE.Mesh(glbThrR, obsidianMat));
  } else {
    const fallback = new THREE.Mesh(new THREE.ConeGeometry(0.6, 2.8, 16), hullMat);
    fallback.rotation.x = -Math.PI / 2;
    fallback.position.set(0, 0.44, -0.3);
    g.add(fallback);
  }

  // Emissive circuit trim stripe
  const trimGlow = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 1.85, 8),
    new THREE.MeshBasicMaterial({ color: def.accent })
  );
  trimGlow.rotation.x = Math.PI / 2;
  trimGlow.position.set(0, 0.56, -0.65);
  g.add(trimGlow);

  // Expressive Sculpted & Textured Rival Pilot Rig
  const pilotGroup = new THREE.Group();
  pilotGroup.position.set(0, 0.50, 0.08);
  const pilotTorsoPivot = new THREE.Group();

  const suitTex = getLiveryHullTexture(def.id === 'zuri' ? 'ndebele' : def.id === 'kwame' ? 'eclipse' : 'kente');
  const suitMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: suitTex,
    roughness: 0.42,
    metalness: 0.35,
  });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.24, 6, 12), suitMat);
  torso.position.y = 0.16;
  const shoulder = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.36, 6, 10), accMat);
  shoulder.rotation.z = Math.PI / 2;
  shoulder.position.y = 0.28;

  const pilotHeadPivot = new THREE.Group();
  pilotHeadPivot.position.set(0, 0.44, -0.02);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.20, 18, 14), hullMat);
  helmet.scale.set(0.95, 1.02, 1.14);
  const helmetCrest = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.12, 0.24), accMat);
  helmetCrest.position.set(0, 0.17, 0.04);
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0xf5c542,
    emissive: 0x6b4704,
    emissiveIntensity: 0.45,
    roughness: 0.08,
    metalness: 0.9,
    clearcoat: 1.0,
  });
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.192, 16, 12, 0, Math.PI, Math.PI * 0.28, Math.PI * 0.34),
    visorMat
  );
  visor.rotation.y = Math.PI;
  visor.position.z = -0.02;
  pilotHeadPivot.add(helmet, helmetCrest, visor);

  const armGeo = new THREE.CapsuleGeometry(0.055, 0.26, 6, 10);
  armGeo.rotateX(Math.PI / 2);
  const pilotArmLPivot = new THREE.Group();
  pilotArmLPivot.position.set(-0.22, 0.26, -0.02);
  const armL = new THREE.Mesh(armGeo, suitMat);
  armL.position.set(0.03, -0.03, -0.15);
  pilotArmLPivot.add(armL);

  const pilotArmRPivot = new THREE.Group();
  pilotArmRPivot.position.set(0.22, 0.26, -0.02);
  const armR = new THREE.Mesh(armGeo, accMat);
  armR.position.set(-0.03, -0.03, -0.15);
  pilotArmRPivot.add(armR);

  const rivalYoke = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.04), goldMat);
  rivalYoke.position.set(0, 0.22, -0.30);

  pilotTorsoPivot.add(torso, shoulder, pilotHeadPivot, pilotArmLPivot, pilotArmRPivot);
  pilotGroup.add(pilotTorsoPivot, rivalYoke);
  g.add(pilotGroup);

  // Volumetric Shader Plasma Thruster Plumes + Heat-Haze Ribbons + Selective Glow Halos
  const thrGeo = new THREE.ConeGeometry(0.16, 0.82, 12);
  thrGeo.rotateX(Math.PI / 2);
  const thrMat = createPlasmaThrusterMaterial(def.rimHex || def.accent, 0xf5c542);
  const thrL = new THREE.Mesh(thrGeo, thrMat);
  thrL.position.set(-0.38, 0.44, 1.98);
  const thrR = thrL.clone();
  thrR.position.x = 0.38;
  g.add(thrL, thrR);

  let thrGlowL = null;
  let thrGlowR = null;
  let hazeL = null;
  let hazeR = null;
  let hazeMat = null;
  if (!isGhost) {
    thrGlowL = createSelectiveGlowSprite(def.rimHex || def.accent, 1.05, 0.62);
    thrGlowL.position.set(-0.38, 0.44, 1.85);
    thrGlowR = createSelectiveGlowSprite(def.rimHex || def.accent, 1.05, 0.62);
    thrGlowR.position.set(0.38, 0.44, 1.85);
    const rHazeGeo = new THREE.PlaneGeometry(0.22, 1.15, 2, 8);
    rHazeGeo.rotateX(Math.PI / 2);
    hazeMat = createHeatHazeRibbonMaterial();
    hazeL = new THREE.Mesh(rHazeGeo, hazeMat);
    hazeL.position.set(-0.38, 0.44, 2.35);
    hazeR = new THREE.Mesh(rHazeGeo, hazeMat);
    hazeR.position.set(0.38, 0.44, 2.35);
    g.add(thrGlowL, thrGlowR, hazeL, hazeR);
  }

  // Animated Wing Air-Brake Flaps & Wingtip Ribbon Markers
  const rivalBrakeGeo = new THREE.BoxGeometry(0.38, 0.03, 0.22);
  const airBrakeL = new THREE.Mesh(rivalBrakeGeo, accMat);
  airBrakeL.position.set(-0.82, 0.46, 0.72);
  const airBrakeR = new THREE.Mesh(rivalBrakeGeo, accMat);
  airBrakeR.position.set(0.82, 0.46, 0.72);
  const wingTipL = new THREE.Object3D();
  wingTipL.position.set(-1.32, 0.46, 0.38);
  const wingTipR = new THREE.Object3D();
  wingTipR.position.set(1.32, 0.46, 0.38);
  g.add(airBrakeL, airBrakeR, wingTipL, wingTipR);

  // Diegetic Hull Damage Plasma Arcs
  const damageArcs = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.035, 6, 18),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending })
  );
  damageArcs.rotation.x = Math.PI / 2;
  damageArcs.position.set(0, 0.55, -0.2);
  damageArcs.visible = false;
  g.add(damageArcs);

  const shadowObj = createDualContactShadow(2.9, 4.1);
  shadowObj.position.set(0, 0.04, 0);
  g.add(shadowObj);

  // Overhead Rank & Distance Sprite
  let tagSprite = null;
  let tagCanvas = null;
  let tagTex = null;
  if (!opts.isShowcase) {
    tagCanvas = document.createElement('canvas');
    tagCanvas.width = 256;
    tagCanvas.height = 64;
    tagTex = new THREE.CanvasTexture(tagCanvas);
    tagTex.colorSpace = THREE.SRGBColorSpace;
    tagSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: false }));
    tagSprite.position.set(0, 2.05, 0);
    tagSprite.scale.set(2.5, 0.62, 1);
    g.add(tagSprite);
  }

  const rivalGlider = new THREE.Group();
  rivalGlider.position.set(0, 0.56, 0.05);
  rivalGlider.visible = false;
  const rGliderGeo = createWingGeometry(1.75, 1.05, 0.42, 0.45, 0.02);
  const rGliderMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.38,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const side of [-1, 1]) {
    const rw = new THREE.Mesh(rGliderGeo, rGliderMat);
    rw.scale.x = side;
    rw.position.set(side * 0.45, 0, 0);
    rivalGlider.add(rw);
  }

  const aegis = createAegisBubbleMesh(1.75, false);
  aegis.position.y = 0.55;
  aegis.visible = false;

  g.add(rivalGlider, aegis);
  g.userData = {
    tagSprite,
    tagCanvas,
    tagCtx: tagCanvas ? tagCanvas.getContext('2d') : null,
    tagTex,
    lastTagText: '',
    aegis,
    gliderWings: rivalGlider,
    pilotGroup,
    pilotTorsoPivot,
    pilotHeadPivot,
    pilotArmLPivot,
    pilotArmRPivot,
    thrL,
    thrR,
    thrMat,
    thrGlowL,
    thrGlowR,
    hazeMat,
    airBrakeL,
    airBrakeR,
    damageArcs,
    wingTipL,
    wingTipR,
    shadowObj,
  };
  return g;
}

export function buildShowcaseSkiffMesh(skiffDef = getSelectedSkiff()) {
  const pal = getActivePlayerVisualPalette();
  const liv = getSelectedLivery();
  const showcase = buildRivalSkiffMesh(skiffDef, {
    isShowcase: true,
    showcasePal: pal,
    showcaseLiv: liv,
  });
  const ud = showcase.userData;
  if (ud?.thrMat) {
    ud.thrMat.uniforms.uCoreColor.value.setHex(pal.plumeCore);
    ud.thrMat.uniforms.uMidColor.value.setHex(pal.plumeMid);
    ud.thrMat.uniforms.uTailColor.value.setHex(pal.plumeTail);
  }
  if (ud?.thrGlowL) ud.thrGlowL.material.color.setHex(pal.plumeMid);
  if (ud?.thrGlowR) ud.thrGlowR.material.color.setHex(pal.plumeMid);

  const eq = getEquippedParts();
  const partAccMat = new THREE.MeshStandardMaterial({
    color: pal.accent,
    roughness: 0.22,
    metalness: 0.88,
  });
  const partCellMat = new THREE.MeshBasicMaterial({ color: pal.cellHex });

  if (eq.core.tier > 0) {
    const cs = eq.core.tier === 2 ? 1.16 : 0.92;
    const coreGrp = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.032, 8, 18), cyanGlowMat);
    ring.position.set(0, 0.44, 1.58);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.024, 8, 16), goldGlowMat);
    ring2.position.set(0, 0.44, 1.72);
    coreGrp.add(ring, ring2);
    coreGrp.scale.set(cs, cs, cs);
    showcase.add(coreGrp);
  }

  if (eq.fins.tier > 0) {
    const fs = eq.fins.tier === 2 ? 1.22 : 0.92;
    const canardGeo = createWingGeometry(0.38, 0.5, 0.2, 0.22, 0.022);
    for (const side of [-1, 1]) {
      const canard = new THREE.Mesh(canardGeo, partAccMat);
      canard.scale.set(side * fs, fs, fs);
      canard.position.set(side * 0.34, 0.44, -1.25);
      canard.rotation.z = side * 0.22;
      showcase.add(canard);
    }
  }

  if (eq.wings.tier > 0) {
    const ws = eq.wings.tier === 2 ? 1.2 : 0.92;
    const foilGeo = createWingGeometry(0.52, 0.78, 0.28, 0.32, 0.022);
    for (const side of [-1, 1]) {
      const extWing = new THREE.Mesh(foilGeo, partCellMat);
      extWing.scale.set(side * ws, 1, ws);
      extWing.position.set(side * 1.15, 0.48, 0.15);
      extWing.rotation.z = side * 0.2;
      showcase.add(extWing);
    }
  }

  return showcase;
}

// ---------------------------------------------------------------------------
// 7. DUAL HOLOGRAPHIC TIME TRIAL GHOSTS (CYAN PB + 24K GOLD WORLD RIVAL)
// ---------------------------------------------------------------------------
function createGhostHoloMaterial(hexColor) {
  const uniforms = {
    uTime: globalShaderTime,
    uColor: { value: new THREE.Color(hexColor) },
    uBoost: { value: 0.0 },
  };
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vNormalV = normalize(normalMatrix * normal);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalV;
      varying vec3 vViewPos;
      varying vec3 vLocalPos;
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uBoost;
      void main() {
        float fres = pow(1.0 - clamp(abs(dot(normalize(vNormalV), normalize(vViewPos))), 0.0, 1.0), 1.85);
        float scan = 0.72 + 0.28 * sin(vLocalPos.y * 42.0 - uTime * 9.0 + vLocalPos.z * 8.0);
        vec3 col = mix(uColor, vec3(1.0, 0.92, 0.65), uBoost * 0.55) * (0.45 + fres * 1.45) * scan;
        float alpha = clamp((0.16 + fres * 0.68) * scan, 0.08, 0.86);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  return { mat, uniforms };
}

export function buildGhostSkiffInstance(name, shortTag, hexColor, hexStr, skiffId = 'kaelo') {
  const { mat, uniforms } = createGhostHoloMaterial(hexColor);
  const mesh = buildRivalSkiffMesh(
    {
      id: skiffId,
      name,
      short: shortTag,
      primary: hexColor,
      accent: 0xf5c542,
      rimHex: hexColor,
      hex: hexStr,
      isPlayer: false,
    },
    { isGhost: true }
  );
  mesh.traverse((child) => {
    if (child.isMesh && child !== mesh.userData.tagSprite) {
      if (child.parent === mesh.userData.shadowObj) {
        child.visible = false;
      } else {
        child.material = mat;
      }
    }
  });
  const ud = mesh.userData;
  ud.tagCanvas.width = 512;
  ud.tagCanvas.height = 80;
  ud.tagSprite.position.set(0, 2.2, 0);
  ud.tagSprite.scale.set(3.6, 0.56, 1);
  mesh.visible = false;
  scene.add(mesh);
  return { mesh, uniforms };
}

export const ghostState = {
  active: false,
  isPersonalBest: false,
  label: 'DEV GOLD GHOST',
  targetMedals: { gold: 90, silver: 98, bronze: 108 },
  targetSplits: [],
  pb: { active: false, frames: null, hz: 15, splitsSec: [], totalTimeSec: 90, liveDeltaSec: null, label: 'PB GHOST' },
  rival: {
    active: false,
    isSeed: true,
    isChallenge: false,
    rank: 1,
    callsign: 'SANKOFA',
    challengeCode: null,
    frames: null,
    hz: 15,
    splitsSec: [],
    totalTimeSec: 90,
    liveDeltaSec: null,
    label: '[WR #1] SANKOFA',
  },
  recordBuffer: [],
  recordAccum: 0,
  runSplits: [],
  lastSectorRecorded: -1,
  lapStartClock: 0,
  bestLapThisRun: Infinity,
  lastSplitDelta: null,
  lastPbSplitDelta: null,
  splitBannerTimer: 0,
  tagRedrawAccum: 0,
};

export function initDualGhosts() {
  if (worldState.pbGhostMesh && worldState.rivalGhostMesh) return;
  const pb = buildGhostSkiffInstance('Personal Best Ghost', 'PB GHOST', 0x38bdf8, '#38bdf8', 'kaelo');
  const rival = buildGhostSkiffInstance('World Rival Ghost', 'WR GHOST', 0xf5c542, '#f5c542', 'kwame');
  worldState.pbGhostMesh = pb.mesh;
  worldState.pbGhostUniforms = pb.uniforms;
  worldState.rivalGhostMesh = rival.mesh;
  worldState.rivalGhostUniforms = rival.uniforms;
}

export function computeStageTargetMedals() {
  const { speedMult } = getActiveTrackVariantFlags();
  const currentStage = worldState.currentStage;
  const gripFactor = currentStage?.gripMult ? 0.94 + currentStage.gripMult * 0.06 : 1.0;
  const goldAvgSpeed = 48.5 * speedMult * gripFactor;
  const gold = Number(((worldState.trackLength * TOTAL_LAPS) / Math.max(30, goldAvgSpeed)).toFixed(2));
  const silver = Number((gold * 1.085).toFixed(2));
  const bronze = Number((gold * 1.19).toFixed(2));
  const splits = [];
  const totalSectors = TOTAL_LAPS * 4;
  for (let s = 1; s <= totalSectors; s++) {
    splits.push(Number(((gold * s) / totalSectors).toFixed(2)));
  }
  return { gold, silver, bronze, splits };
}

function updateGhostNameplate(mesh, prefix, callsign, deltaSec, borderHex) {
  const ud = mesh.userData;
  const deltaStr = deltaSec === null ? '' : `${deltaSec <= 0 ? '' : '+'}${deltaSec.toFixed(2)}s`;
  const fullKey = `${prefix}|${callsign}|${deltaStr}|${borderHex}`;
  if (!ud || ud.lastTagText === fullKey) return;
  ud.lastTagText = fullKey;
  const ctx = ud.tagCtx;
  const w = ud.tagCanvas.width;
  const h = ud.tagCanvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(8, 10, 26, 0.88)';
  ctx.fillRect(6, 6, w - 12, h - 12);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 5;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  ctx.textAlign = 'left';
  ctx.fillStyle = borderHex;
  ctx.font = '900 24px system-ui, sans-serif';
  ctx.fillText(prefix, 22, 48);

  const prefixW = ctx.measureText(prefix).width;
  ctx.fillStyle = '#fff8df';
  ctx.font = '900 26px system-ui, sans-serif';
  ctx.fillText(callsign, 22 + prefixW + 12, 49);

  if (deltaStr) {
    ctx.textAlign = 'right';
    ctx.fillStyle = deltaSec <= 0 ? '#10b981' : '#ef4444';
    ctx.font = '900 28px system-ui, sans-serif';
    ctx.fillText(deltaStr, w - 22, 50);
  }
  ud.tagTex.needsUpdate = true;
}

function expectedGhostTimeAt(splitsSec, totalTimeSec, normProg) {
  const u = clamp(normProg, 0, 1);
  if (Array.isArray(splitsSec) && splitsSec.length >= 4) {
    const count = splitsSec.length;
    const scaled = u * count;
    const idx = Math.floor(scaled);
    if (idx <= 0) return (splitsSec[0] || totalTimeSec / count) * scaled;
    if (idx >= count) return splitsSec[count - 1] || totalTimeSec;
    const prevT = splitsSec[idx - 1] || (totalTimeSec * idx) / count;
    const nextT = splitsSec[idx] || (totalTimeSec * (idx + 1)) / count;
    return lerp(prevT, nextT, scaled - idx);
  }
  return totalTimeSec * u;
}

export function setupTimeTrialGhost() {
  const pbGhostMesh = worldState.pbGhostMesh;
  const rivalGhostMesh = worldState.rivalGhostMesh;
  if (!pbGhostMesh || !rivalGhostMesh) return;

  if (gpState.mode !== 'timeTrial') {
    ghostState.active = false;
    ghostState.pb.active = false;
    ghostState.rival.active = false;
    pbGhostMesh.visible = false;
    rivalGhostMesh.visible = false;
    return;
  }

  const medals = computeStageTargetMedals();
  ghostState.targetMedals = medals;
  ghostState.recordBuffer = [];
  ghostState.recordAccum = 0;
  ghostState.runSplits = [];
  ghostState.lastSectorRecorded = -1;
  ghostState.lapStartClock = 0;
  ghostState.bestLapThisRun = Infinity;
  ghostState.lastSplitDelta = null;
  ghostState.lastPbSplitDelta = null;
  ghostState.tagRedrawAccum = 1;

  const vKey = getTTVariantKey();
  const rec = saveData.ttRecords?.[vKey];
  if (rec && Array.isArray(rec.frames) && rec.frames.length > 8) {
    ghostState.isPersonalBest = true;
    ghostState.pb.active = true;
    ghostState.pb.frames = rec.frames;
    ghostState.pb.hz = 15;
    ghostState.pb.totalTimeSec = rec.bestTime;
    ghostState.pb.splitsSec = Array.isArray(rec.splits) && rec.splits.length === TOTAL_LAPS * 4 ? rec.splits : medals.splits;
    ghostState.pb.liveDeltaSec = 0;
    ghostState.pb.label = `[PB] ${sanitizeCallsign(saveData.callsign)}`;
    pbGhostMesh.visible = true;
  } else {
    ghostState.isPersonalBest = false;
    ghostState.pb.active = false;
    ghostState.pb.frames = null;
    pbGhostMesh.visible = false;
  }

  const loadedRival = socialState.loadedRivalGhost;
  const selectedRec = loadedRival || getSelectedRivalForCurrentTrack() || socialState.activeRecords?.[0] || null;
  if (selectedRec) {
    const totalSec = Number(((selectedRec.lapTimeMs || medals.gold * 1000) / 1000).toFixed(2));
    const splitsMs = Array.isArray(selectedRec.splitTimesMs) && selectedRec.splitTimesMs.length > 0
      ? selectedRec.splitTimesMs.map((ms) => ms / 1000)
      : Array.from({ length: TOTAL_LAPS * 4 }, (_, i) => Number(((totalSec * (i + 1)) / (TOTAL_LAPS * 4)).toFixed(2)));
    ghostState.rival.active = true;
    ghostState.rival.isSeed = Boolean(selectedRec.isSeed);
    ghostState.rival.isChallenge = Boolean(selectedRec.isChallenge);
    ghostState.rival.rank = selectedRec.rank || 1;
    ghostState.rival.callsign = sanitizeCallsign(selectedRec.callsign || 'SANKOFA');
    ghostState.rival.challengeCode = selectedRec.challengeCode || null;
    ghostState.rival.frames = Array.isArray(selectedRec.frames) && selectedRec.frames.length > 4
      ? selectedRec.frames
      : Array.isArray(selectedRec.decodedFrames) && selectedRec.decodedFrames.length > 4
      ? selectedRec.decodedFrames
      : Array.isArray(selectedRec.localFrames) && selectedRec.localFrames.length > 4
      ? selectedRec.localFrames
      : null;
    ghostState.rival.hz = selectedRec.hz || selectedRec.ghostHz || 15;
    ghostState.rival.totalTimeSec = totalSec;
    ghostState.rival.splitsSec = splitsMs;
    ghostState.rival.liveDeltaSec = 0;
    const prefix = selectedRec.isChallenge && selectedRec.challengeCode
      ? `[CODE ${selectedRec.challengeCode}]`
      : `[WR #${selectedRec.rank || 1}]`;
    ghostState.rival.label = `${prefix} ${ghostState.rival.callsign}`;
    ghostState.targetSplits = splitsMs;
    ghostState.label = ghostState.rival.label;
    rivalGhostMesh.visible = true;
  } else {
    ghostState.rival.active = true;
    ghostState.rival.isSeed = true;
    ghostState.rival.isChallenge = false;
    ghostState.rival.rank = 1;
    ghostState.rival.callsign = 'SOVEREIGN';
    ghostState.rival.challengeCode = null;
    ghostState.rival.frames = null;
    ghostState.rival.hz = 15;
    ghostState.rival.totalTimeSec = medals.gold;
    ghostState.rival.splitsSec = medals.splits;
    ghostState.rival.liveDeltaSec = 0;
    ghostState.rival.label = '[DEV GOLD] SOVEREIGN';
    ghostState.targetSplits = medals.splits;
    ghostState.label = ghostState.rival.label;
    rivalGhostMesh.visible = true;
  }

  ghostState.active = ghostState.pb.active || ghostState.rival.active;
  updateGhostRacer(0, 1);
}

export function recordTimeTrialGhostSample(dt) {
  const player = worldState.player;
  if (!player || gpState.mode !== 'timeTrial' || gpState.phase !== 'racing') return;
  ghostState.recordAccum += dt;
  if (ghostState.recordAccum >= 1 / 15 && ghostState.recordBuffer.length < 2700) {
    ghostState.recordAccum -= 1 / 15;
    ghostState.recordBuffer.push([
      Math.round(player.pos.x * 10),
      Math.round(player.pos.y * 10),
      Math.round(player.pos.z * 10),
      Math.round(player.heading * 100),
      Math.round(player.gliderPitch * 100),
      Math.round(player.bank * 100),
      player.boostTimer > 0 ? 1 : 0,
    ]);
  }
}

export function recordTimeTrialSectorSplit(sectorIndex) {
  if (gpState.mode !== 'timeTrial' || sectorIndex <= ghostState.lastSectorRecorded) return;
  ghostState.lastSectorRecorded = sectorIndex;
  const nowSec = Number(gpState.raceClock.toFixed(2));
  ghostState.runSplits[sectorIndex] = nowSec;
  const rivalTarget = ghostState.rival.active ? ghostState.rival.splitsSec[sectorIndex] : ghostState.targetSplits[sectorIndex];
  if (Number.isFinite(rivalTarget)) {
    const delta = nowSec - rivalTarget;
    ghostState.lastSplitDelta = delta;
    ghostState.splitBannerTimer = 2.4;
    const sign = delta <= 0 ? '' : '+';
    const rivalTag = ghostState.rival.active ? ghostState.rival.callsign : 'GOLD';
    worldState.onShowBanner?.(`S${sectorIndex + 1} VS ${rivalTag}: ${sign}${delta.toFixed(2)}s`, 1.25);
  }
  if (ghostState.pb.active && Number.isFinite(ghostState.pb.splitsSec[sectorIndex])) {
    ghostState.lastPbSplitDelta = nowSec - ghostState.pb.splitsSec[sectorIndex];
  }
}

function sampleRecordedGhostPose(mesh, uniforms, frames, hz, clockSec) {
  const fFloat = clockSec * (hz || 15);
  const idx0 = clamp(Math.floor(fFloat), 0, frames.length - 1);
  const idx1 = clamp(idx0 + 1, 0, frames.length - 1);
  const t = fFloat - Math.floor(fFloat);
  const f0 = frames[idx0];
  const f1 = frames[idx1];
  const gx = lerp(f0[0], f1[0], t) * 0.1;
  const gy = lerp(f0[1], f1[1], t) * 0.1;
  const gz = lerp(f0[2], f1[2], t) * 0.1;
  const h0 = f0[3] * 0.01;
  const h1 = f1[3] * 0.01;
  const gh = h0 + shortestAngleDiff(h0, h1) * t;
  const gp = lerp(f0[4], f1[4], t) * 0.01;
  const gb = lerp(f0[5], f1[5], t) * 0.01;
  mesh.position.set(gx, gy, gz);
  mesh.rotation.set(gp * 0.4, gh + Math.PI, gb);
  uniforms.uBoost.value = f0[6] ? 1.0 : 0.0;
}

function sampleSplineGhostPose(mesh, uniforms, totalTimeSec, clockSec) {
  const { trackPts, trackTangents, trackBinormals, trackRolls, trackZones, activeAerialShortcuts } = worldState;
  if (!trackPts || trackPts.length === 0) return;
  const totalDur = Math.max(15, totalTimeSec || 70);
  const totalLapsProg = clamp(clockSec / totalDur, 0, 1.02) * TOTAL_LAPS;
  const u = ((totalLapsProg % 1) + 1) % 1;
  const idxFloat = u * TRACK_SAMPLES;
  const i0 = Math.floor(idxFloat) % TRACK_SAMPLES;
  const i1 = (i0 + 1) % TRACK_SAMPLES;
  const frac = idxFloat - Math.floor(idxFloat);
  _v1.lerpVectors(trackPts[i0], trackPts[i1], frac);
  const tan = trackTangents[i0];
  const bin = trackBinormals[i0];
  const apexLat = Math.sin(u * Math.PI * 6) * 2.1;
  _v1.addScaledVector(bin, apexLat);
  let extraY = 0.08;
  for (const sc of activeAerialShortcuts) {
    if (u >= sc.start && u <= sc.end) {
      const st = (u - sc.start) / Math.max(0.01, sc.end - sc.start);
      extraY += sc.height * Math.sin(Math.min(1, st * 1.25) * Math.PI * 0.5);
      break;
    }
  }
  mesh.position.set(_v1.x, _v1.y + extraY, _v1.z);
  const yaw = Math.atan2(tan.x, tan.z);
  const roll = trackRolls[i0] || 0;
  mesh.rotation.set(0, yaw + Math.PI, roll * 1.15);
  uniforms.uBoost.value = trackZones[i0] === 'boost' || extraY > 1.5 ? 1.0 : 0.0;
}

export function updateGhostRacer(clockSec, dt = 0.016) {
  const pbGhostMesh = worldState.pbGhostMesh;
  const pbGhostUniforms = worldState.pbGhostUniforms;
  const rivalGhostMesh = worldState.rivalGhostMesh;
  const rivalGhostUniforms = worldState.rivalGhostUniforms;
  const player = worldState.player;
  if (!pbGhostMesh || !rivalGhostMesh) return;

  if (!ghostState.active || gpState.mode !== 'timeTrial' || gpState.phase === 'podium') {
    pbGhostMesh.visible = false;
    rivalGhostMesh.visible = false;
    return;
  }

  const normProg = clamp((player?.totalProgress || 0) / TOTAL_LAPS, 0, 1);
  ghostState.tagRedrawAccum += dt;
  const shouldRedrawTag = ghostState.tagRedrawAccum >= 0.2;
  if (shouldRedrawTag) ghostState.tagRedrawAccum = 0;

  if (ghostState.pb.active && ghostState.pb.frames && ghostState.pb.frames.length > 2) {
    pbGhostMesh.visible = true;
    sampleRecordedGhostPose(pbGhostMesh, pbGhostUniforms, ghostState.pb.frames, ghostState.pb.hz, clockSec);
    if (gpState.phase === 'racing') {
      const expPb = expectedGhostTimeAt(ghostState.pb.splitsSec, ghostState.pb.totalTimeSec, normProg);
      ghostState.pb.liveDeltaSec = clockSec - expPb;
    }
    if (shouldRedrawTag) {
      updateGhostNameplate(
        pbGhostMesh,
        '[PB]',
        sanitizeCallsign(saveData.callsign),
        gpState.phase === 'racing' ? ghostState.pb.liveDeltaSec : null,
        '#38bdf8'
      );
    }
  } else {
    pbGhostMesh.visible = false;
  }

  if (ghostState.rival.active) {
    rivalGhostMesh.visible = true;
    if (ghostState.rival.frames && ghostState.rival.frames.length > 2) {
      sampleRecordedGhostPose(rivalGhostMesh, rivalGhostUniforms, ghostState.rival.frames, ghostState.rival.hz, clockSec);
    } else {
      sampleSplineGhostPose(rivalGhostMesh, rivalGhostUniforms, ghostState.rival.totalTimeSec, clockSec);
    }
    if (gpState.phase === 'racing') {
      const expRival = expectedGhostTimeAt(ghostState.rival.splitsSec, ghostState.rival.totalTimeSec, normProg);
      ghostState.rival.liveDeltaSec = clockSec - expRival;
    }
    if (shouldRedrawTag) {
      const prefix = ghostState.rival.isChallenge && ghostState.rival.challengeCode
        ? `[CODE ${ghostState.rival.challengeCode}]`
        : ghostState.rival.isSeed && !socialState.online
        ? '[DEV WR]'
        : `[WR #${ghostState.rival.rank || 1}]`;
      updateGhostNameplate(
        rivalGhostMesh,
        prefix,
        ghostState.rival.callsign,
        gpState.phase === 'racing' ? ghostState.rival.liveDeltaSec : null,
        '#f5c542'
      );
    }
  } else {
    rivalGhostMesh.visible = false;
  }
}

worldState.onApplyPlayerSkiffStyle = applyPlayerSkiffStyle;
worldState.onRecordTimeTrialSectorSplit = recordTimeTrialSectorSplit;
worldState.onSetupTimeTrialGhost = setupTimeTrialGhost;
worldState.onMarkVRSocialTerminalDirty = markVRSocialTerminalDirty;
