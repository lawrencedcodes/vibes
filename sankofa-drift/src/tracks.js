/**
 * @fileoverview Track spline construction, biome and hazard instancing,
 * stage transitions, GPU cleanup, and podium celebration lifecycle.
 */
import * as THREE from 'three';
import {
  TRACK_SAMPLES,
  CUP_CLASSES,
  NIGHT_STORM_VARIANTS,
  STAGES,
  saveData,
  gpState,
  worldState,
  getActiveTrackVariantFlags,
  getSelectedSkiff,
  awardSolarShards,
  awardMasteryBadge,
  clamp,
  ordinal,
  _v1,
  _v2,
  _v3,
  _v4,
  _q1,
  _q2,
  _m4,
  _m4b,
  _up,
  _color,
} from './constants.js';
import { sound, haptics } from './audio.js';
import {
  scene,
  fog,
  hemiLight,
  dirLight,
  skyUniforms,
  updateStageEnvMap,
  updateCelestialVista,
  updateCelestialVistaAnim,
  createSkyReflectingWaterMaterial,
  pbrSets,
  extraMaps,
  getModelSubmesh,
  makeCanvasTexture,
  pseudoNoise,
  boostPadTex,
  gliderRampTex,
  hazardStripeTex,
  icePatchTex,
  iceBumpTex,
  shortcutDirtTex,
  waterfallTex,
  magmaTex,
  contactShadowTex,
  holoGateTex,
  checkeredTex,
  obsidianMat,
  goldMat,
  cyanGlowMat,
  goldGlowMat,
  globalShaderTime,
  createSelectiveGlowSprite,
  createInstancedContactShadows,
  disposeSceneResources,
  applyVerticalVertexAO,
  spawnSpark,
  spawnVoxelBurst,
  spawnShockwave,
} from './graphics.js';
import {
  playerSkiffRoot,
  rebuildCockpitRadar,
  configureCockpitMotes,
  renderCupHoloBoard,
  buildRivalSkiffMesh,
} from './skiffs.js';

// =========================================================================
// 6. SPLINE-EXTRUDED BANKED TRACKS & 5 LUSH AFRICAN BIOMES (QUEST 3S OPT.)
// =========================================================================
export const stageGroup = new THREE.Group();
scene.add(stageGroup);

export let trackCurve = null;
export let trackLength = 750;
export let trackPts = [];
export let trackTangents = [];
export let trackBinormals = [];
export let trackNormals = [];
export let trackRolls = [];
export let trackZones = [];
export let trackZoneLocalT = [];
export let trackArchSamples = new Set();
export let currentStage = STAGES[0];
export let itemCubes = [];
export let stageHazards = [];
export let activeAerialShortcuts = [];

let podiumGroup = null;
let podiumTrophyMesh = null;
let podiumFireworkTimer = 0;
let waterfallParticles = null;
let solarCollectorRings = null;
let solarHarvesterGroup = null;
let itemCubeBatches = null; // { outerInst, innerInst, haloInst, doubleCount }
let stageTextures = [];
let stageMaterials = [];

// Shared repeated-UV wrappers over cached PBR ImageBitmaps (avoid re-uploading textures)
const _tmpEuler = new THREE.Euler();
const repeatedPbrCache = new Map();
function getRepeatedTex(baseTex, rx, ry) {
  if (!baseTex) return null;
  const key = `${baseTex.uuid}_${rx}_${ry}`;
  if (repeatedPbrCache.has(key)) return repeatedPbrCache.get(key);
  const t = baseTex.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  repeatedPbrCache.set(key, t);
  return t;
}

export function getCurrentStage() {
  return currentStage;
}

function syncWorldTrackState() {
  worldState.currentStage = currentStage;
  worldState.trackCurve = trackCurve;
  worldState.trackLength = trackLength;
  worldState.trackPts = trackPts;
  worldState.trackTangents = trackTangents;
  worldState.trackBinormals = trackBinormals;
  worldState.trackNormals = trackNormals;
  worldState.trackRolls = trackRolls;
  worldState.trackZones = trackZones;
  worldState.trackZoneLocalT = trackZoneLocalT;
  worldState.trackArchSamples = trackArchSamples;
  worldState.activeAerialShortcuts = activeAerialShortcuts;
  worldState.stageHazards = stageHazards;
  worldState.itemBoxes = itemCubes;
}

export function disposePodiumGroup() {
  if (!podiumGroup) return;
  scene.remove(podiumGroup);
  disposeSceneResources(podiumGroup, { skipSharedGeo: true, disposeMaterials: true, disposeMaps: true });
  podiumGroup = null;
  podiumTrophyMesh = null;
}

export function disposeStageGroup() {
  disposeSceneResources(stageGroup, { skipSharedGeo: true, disposeMaterials: false });
  for (const tex of stageTextures) tex.dispose?.();
  for (const mat of stageMaterials) mat.dispose?.();
  stageTextures = [];
  stageMaterials = [];
  itemCubes = [];
  itemCubeBatches = null;
  stageHazards = [];
  activeAerialShortcuts = [];
  waterfallParticles = null;
  solarCollectorRings = null;
  solarHarvesterGroup = null;
  syncWorldTrackState();
}

function getZoneInfoAtProgress(stage, u) {
  for (const z of stage.specialZones) {
    if (u >= z.start && u <= z.end) {
      return { type: z.type, localT: (u - z.start) / Math.max(0.0001, z.end - z.start) };
    }
  }
  return { type: 'normal', localT: 0 };
}

function isClearOfTrack(x, z, minDist) {
  const minSq = minDist * minDist;
  for (let i = 0; i < TRACK_SAMPLES; i += 3) {
    const p = trackPts[i];
    const dx = x - p.x;
    const dz = z - p.z;
    if (dx * dx + dz * dz < minSq) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Road, Curb & Guardrail Geometry Builders
// ---------------------------------------------------------------------------
function buildExtrudedRoadGeometry(hw) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const cols = [-hw, -hw * 0.85, hw * 0.85, hw];
  const aoWeights = [0.68, 1.0, 1.0, 0.68];
  const uCoords = [0, 0.075, 0.925, 1];

  for (let i = 0; i <= TRACK_SAMPLES; i++) {
    const idx = i % TRACK_SAMPLES;
    const p = trackPts[idx];
    const b = trackBinormals[idx];
    const vCoord = i / TRACK_SAMPLES;

    for (let c = 0; c < 4; c++) {
      _v1.copy(p).addScaledVector(b, cols[c]);
      positions.push(_v1.x, _v1.y, _v1.z);
      uvs.push(uCoords[c], vCoord);
      const ao = aoWeights[c];
      colors.push(ao, ao, ao);
    }

    if (i < TRACK_SAMPLES) {
      const row0 = i * 4;
      const row1 = (i + 1) * 4;
      for (let c = 0; c < 3; c++) {
        indices.push(row0 + c, row0 + c + 1, row1 + c, row0 + c + 1, row1 + c + 1, row1 + c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('uv1', geo.attributes.uv); // Ensures Three r170 aoMap uses same UV cleanly
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildViaductBellyGeometry(hw) {
  const profile = [
    [-hw - 1.38, -0.05, 0.78],
    [-hw * 0.65, -1.65, 0.42],
    [hw * 0.65, -1.65, 0.42],
    [hw + 1.38, -0.05, 0.78],
  ];
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  const cols = profile.length;

  for (let i = 0; i <= TRACK_SAMPLES; i++) {
    const idx = i % TRACK_SAMPLES;
    const p = trackPts[idx];
    const b = trackBinormals[idx];
    const n = trackNormals[idx];
    const vCoord = i / TRACK_SAMPLES;
    for (let c = 0; c < cols; c++) {
      _v1.copy(p).addScaledVector(b, profile[c][0]).addScaledVector(n, profile[c][1]);
      positions.push(_v1.x, _v1.y, _v1.z);
      uvs.push(c / (cols - 1), vCoord);
      const ao = profile[c][2];
      colors.push(ao, ao, ao);
    }
    if (i < TRACK_SAMPLES) {
      const row0 = i * cols;
      const row1 = (i + 1) * cols;
      for (let c = 0; c < cols - 1; c++) {
        indices.push(row0 + c, row1 + c, row0 + c + 1, row0 + c + 1, row1 + c, row1 + c + 1);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildExtrudedCurbsGeometry(hw) {
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  let vertOffset = 0;

  for (const side of [-1, 1]) {
    const prof = [
      [side * hw, -0.04, 0.56],
      [side * (hw + 0.34), 0.56, 1.0],
      [side * (hw + 1.12), 0.56, 1.0],
      [side * (hw + 1.38), -0.04, 0.58],
    ];
    const cols = prof.length;
    for (let i = 0; i <= TRACK_SAMPLES; i++) {
      const idx = i % TRACK_SAMPLES;
      const p = trackPts[idx];
      const b = trackBinormals[idx];
      const n = trackNormals[idx];
      const vCoord = i / TRACK_SAMPLES;
      for (let c = 0; c < cols; c++) {
        _v1.copy(p).addScaledVector(b, prof[c][0]).addScaledVector(n, prof[c][1]);
        positions.push(_v1.x, _v1.y, _v1.z);
        uvs.push(c / (cols - 1), vCoord);
        const ao = prof[c][2];
        colors.push(ao, ao, ao);
      }
      if (i < TRACK_SAMPLES) {
        const row0 = vertOffset + i * cols;
        const row1 = vertOffset + (i + 1) * cols;
        for (let c = 0; c < cols - 1; c++) {
          indices.push(row0 + c, row0 + c + 1, row1 + c, row0 + c + 1, row1 + c + 1, row1 + c);
        }
      }
    }
    vertOffset += (TRACK_SAMPLES + 1) * cols;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildGuardrailBeamsGeometry(hw) {
  // Twin glowing hard-light rails suspended cleanly above left & right safety curbs
  const positions = [];
  const uvs = [];
  const indices = [];
  let vertOffset = 0;

  for (const side of [-1, 1]) {
    const lat = side * (hw + 1.02);
    for (let i = 0; i <= TRACK_SAMPLES; i++) {
      const idx = i % TRACK_SAMPLES;
      const p = trackPts[idx];
      const b = trackBinormals[idx];
      const n = trackNormals[idx];
      const vCoord = i / TRACK_SAMPLES;
      _v1.copy(p).addScaledVector(b, lat).addScaledVector(n, 0.92);
      _v2.copy(p).addScaledVector(b, lat).addScaledVector(n, 1.18);
      positions.push(_v1.x, _v1.y, _v1.z, _v2.x, _v2.y, _v2.z);
      uvs.push(0, vCoord, 1, vCoord);
      if (i < TRACK_SAMPLES) {
        const row0 = vertOffset + i * 2;
        const row1 = vertOffset + (i + 1) * 2;
        indices.push(row0, row0 + 1, row1, row0 + 1, row1 + 1, row1);
      }
    }
    vertOffset += (TRACK_SAMPLES + 1) * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildZoneRibbonGeometry(startU, endU, width, lateralShift, normalLift) {
  const startIdx = Math.max(0, Math.floor(startU * TRACK_SAMPLES));
  const endIdx = Math.min(TRACK_SAMPLES - 1, Math.ceil(endU * TRACK_SAMPLES));
  const positions = [];
  const uvs = [];
  const indices = [];
  const halfW = width * 0.5;
  const count = endIdx - startIdx;

  for (let k = 0; k <= count; k++) {
    const idx = (startIdx + k) % TRACK_SAMPLES;
    const p = trackPts[idx];
    const b = trackBinormals[idx];
    const n = trackNormals[idx];
    const vCoord = k / Math.max(1, count);

    _v1.copy(p).addScaledVector(b, lateralShift - halfW).addScaledVector(n, normalLift);
    _v2.copy(p).addScaledVector(b, lateralShift + halfW).addScaledVector(n, normalLift);
    positions.push(_v1.x, _v1.y, _v1.z, _v2.x, _v2.y, _v2.z);
    uvs.push(0, vCoord, 1, vCoord);

    if (k < count) {
      const base = k * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createCrossedFoliageClumpGeo(width = 2.4, height = 1.65) {
  const p1 = new THREE.PlaneGeometry(width, height, 1, 2);
  p1.translate(0, height * 0.5, 0);
  const p2 = p1.clone().rotateY(Math.PI / 3);
  const p3 = p1.clone().rotateY((Math.PI * 2) / 3);
  const planes = [p1, p2, p3];
  const positions = [];
  const normals = [];
  const uvs = [];
  const indices = [];
  let vertOff = 0;
  for (const pl of planes) {
    const pos = pl.attributes.position.array;
    const nrm = pl.attributes.normal.array;
    const uv = pl.attributes.uv.array;
    const idx = pl.index.array;
    for (let i = 0; i < pos.length; i++) positions.push(pos[i]);
    for (let i = 0; i < nrm.length; i++) normals.push(nrm[i]);
    for (let i = 0; i < uv.length; i++) uvs.push(uv[i]);
    for (let i = 0; i < idx.length; i++) indices.push(idx[i] + vertOff);
    vertOff += pos.length / 3;
    pl.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// ---------------------------------------------------------------------------
// Procedural Fallback Textures + Multi-Layer PBR Road Material Builder
// ---------------------------------------------------------------------------
function buildStageRoadTextures(stage) {
  const map = makeCanvasTexture(1024, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#0c0914');
    grad.addColorStop(0.05, stage.roadBase);
    grad.addColorStop(0.5, stage.roadBase);
    grad.addColorStop(0.95, stage.roadBase);
    grad.addColorStop(1, '#0c0914');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    for (let i = 0; i < 6500; i++) {
      const rx = pseudoNoise(i * 1.13) * w;
      const ry = pseudoNoise(i * 2.71) * h;
      const sz = 1 + pseudoNoise(i * 3.91) * 3;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.13)';
      ctx.fillRect(rx, ry, sz, sz);
    }

    for (const laneX of [0.27, 0.36, 0.64, 0.73]) {
      const lg = ctx.createLinearGradient((laneX - 0.04) * w, 0, (laneX + 0.04) * w, 0);
      lg.addColorStop(0, 'rgba(0,0,0,0)');
      lg.addColorStop(0.5, 'rgba(0,0,0,0.22)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = lg;
      ctx.fillRect((laneX - 0.04) * w, 0, 0.08 * w, h);
    }

    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fillRect(w * 0.472, 0, w * 0.056, h);
    ctx.fillStyle = stage.roadInlay;
    ctx.fillRect(w * 0.484, 0, w * 0.008, h);
    ctx.fillRect(w * 0.508, 0, w * 0.008, h);

    ctx.fillStyle = stage.roadStripe;
    for (let y = 24; y < h; y += 128) {
      ctx.fillRect(w * 0.23, y, w * 0.012, 72);
      ctx.fillRect(w * 0.758, y, w * 0.012, 72);
    }

    ctx.fillStyle = stage.curbA;
    ctx.fillRect(w * 0.025, 0, w * 0.014, h);
    ctx.fillRect(w * 0.961, 0, w * 0.014, h);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let y = 0; y < h; y += 256) {
      ctx.fillRect(w * 0.04, y, w * 0.92, 3);
    }
  }, { repeatX: 1, repeatY: 64, srgb: true });

  const bumpMap = makeCanvasTexture(512, (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 5000; i++) {
      const rx = pseudoNoise(i * 1.7 + 11) * w;
      const ry = pseudoNoise(i * 3.1 + 23) * h;
      const v = Math.floor(105 + pseudoNoise(i * 5.3) * 55);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rx, ry, 2, 2);
    }
  }, { repeatX: 1, repeatY: 64, srgb: false });

  const roughnessMap = makeCanvasTexture(512, (ctx, w, h) => {
    const baseVal = stage.theme === 'kilimanjaro' ? 110 : 185;
    ctx.fillStyle = `rgb(${baseVal},${baseVal},${baseVal})`;
    ctx.fillRect(0, 0, w, h);
  }, { repeatX: 1, repeatY: 64, srgb: false });

  return { map, bumpMap, roughnessMap };
}

function createRoadPBRMaterial(stage) {
  const themeKeyMap = {
    meroe: 'asphalt',
    serengeti: 'red_dirt',
    kilimanjaro: 'ice',
    victoria: 'asphalt',
    caldera: 'volcanic',
  };
  const pbrKey = themeKeyMap[stage.theme] || 'asphalt';
  const pbr = pbrSets[pbrKey];

  if (!pbr || !pbr.albedo) {
    const roadTexSet = buildStageRoadTextures(stage);
    stageTextures.push(roadTexSet.map, roadTexSet.bumpMap, roadTexSet.roughnessMap);
    return new THREE.MeshStandardMaterial({
      map: roadTexSet.map,
      bumpMap: roadTexSet.bumpMap,
      bumpScale: 0.08,
      roughnessMap: roadTexSet.roughnessMap,
      roughness: stage.roadRoughness ?? 0.72,
      metalness: stage.roadMetalness ?? 0.16,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
  }

  const repeatY = 56;
  const repeatX = 1.5;
  const tintHex = new THREE.Color(stage.roadBase);
  // Lift brightness so PBR albedo multiplies into rich, readable surface instead of mud
  tintHex.lerp(_color.setHex(0xffffff), 0.58);

  const usePaverPBR =
    (stage.theme === 'meroe' || stage.theme === 'victoria' || stage.theme === 'caldera') &&
    extraMaps.paver_roughness &&
    extraMaps.paver_normal;

  const roadMat = new THREE.MeshStandardMaterial({
    color: tintHex,
    map: getRepeatedTex(pbr.albedo, repeatX, repeatY),
    normalMap: getRepeatedTex(usePaverPBR ? extraMaps.paver_normal : pbr.normal, repeatX, repeatY),
    normalScale: new THREE.Vector2(stage.theme === 'kilimanjaro' ? 0.55 : 0.95, stage.theme === 'kilimanjaro' ? 0.55 : 0.95),
    roughnessMap: getRepeatedTex(usePaverPBR ? extraMaps.paver_roughness : pbr.roughness, repeatX, repeatY),
    aoMap: pbr.ao ? getRepeatedTex(pbr.ao, repeatX, repeatY) : null,
    aoMapIntensity: 0.55,
    roughness: usePaverPBR ? 0.92 : stage.theme === 'kilimanjaro' ? 0.26 : stage.roadRoughness ?? 0.72,
    metalness: stage.theme === 'kilimanjaro' ? 0.28 : stage.theme === 'meroe' ? 0.22 : stage.roadMetalness ?? 0.16,
    vertexColors: true,
    side: THREE.DoubleSide,
  });

  const themeId =
    stage.theme === 'kilimanjaro' ? 2 : stage.theme === 'victoria' ? 3 : stage.theme === 'caldera' ? 4 : 0;
  const inlayCol = new THREE.Color(stage.roadInlay);
  const stripeCol = new THREE.Color(stage.roadStripe);
  const curbCol = new THREE.Color(stage.curbA);

  roadMat.customProgramCacheKey = () => `road-pbr-layers-v2-${stage.theme}`;
  roadMat.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadTime = globalShaderTime;
    shader.uniforms.uInlayCol = { value: inlayCol };
    shader.uniforms.uStripeCol = { value: stripeCol };
    shader.uniforms.uCurbCol = { value: curbCol };
    shader.uniforms.uThemeId = { value: themeId };
    shader.uniforms.uIsWet = { value: stage.isNightStorm || stage.theme === 'victoria' ? 1.0 : 0.0 };

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRoadUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadUv = uv;');

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vRoadUv;
        uniform float uRoadTime;
        uniform vec3 uInlayCol;
        uniform vec3 uStripeCol;
        uniform vec3 uCurbCol;
        uniform float uThemeId;
        uniform float uIsWet;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Tire-scorch & plasma racing grooves along 4 drift lanes
        float groove = 0.0;
        groove += smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.27));
        groove += smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.36));
        groove += smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.64));
        groove += smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.73));
        diffuseColor.rgb *= mix(1.0, 0.76, clamp(groove, 0.0, 1.0));

        // Center telemetry circuit channel & 24k gold inlay rails
        float centerBand = smoothstep(0.032, 0.025, abs(vRoadUv.x - 0.5));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.04, 0.03, 0.06), centerBand * 0.75);
        float inlayRails = smoothstep(0.0055, 0.002, abs(abs(vRoadUv.x - 0.5) - 0.013));
        diffuseColor.rgb = mix(diffuseColor.rgb, uInlayCol * 1.15, inlayRails);

        // Dashed glowing telemetry lane dividers
        float dashMask = step(0.42, fract(vRoadUv.y * 56.0));
        float laneLine = max(
          smoothstep(0.007, 0.003, abs(vRoadUv.x - 0.23)),
          smoothstep(0.007, 0.003, abs(vRoadUv.x - 0.77))
        ) * dashMask;
        diffuseColor.rgb = mix(diffuseColor.rgb, uStripeCol, laneLine * 0.88);

        // Outer beveled shoulder trim lines
        float shoulder = max(
          smoothstep(0.011, 0.006, abs(vRoadUv.x - 0.032)),
          smoothstep(0.011, 0.006, abs(vRoadUv.x - 0.968))
        );
        diffuseColor.rgb = mix(diffuseColor.rgb, uCurbCol, shoulder * 0.85);

        // Caldera volcanic sub-crack warmth
        if (uThemeId > 3.5) {
          float heatPulse = 0.55 + 0.45 * sin(uRoadTime * 2.4 + vRoadUv.y * 90.0);
          float crackHint = smoothstep(0.55, 0.15, diffuseColor.g) * (1.0 - centerBand);
          diffuseColor.rgb += vec3(0.55, 0.12, 0.01) * crackHint * heatPulse * 0.42;
        }`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        // High-contrast glossy/matte surface storytelling:
        // Polished stone pavers & damp reflection patches (0.20-0.32) vs. matte tire rubber & dusty shoulders (0.85-0.95)
        float wetWave = sin(vRoadUv.y * 72.0 + vRoadUv.x * 18.0) * 0.5 + 0.5;
        float skidBand = clamp(
          smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.27)) +
          smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.36)) +
          smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.64)) +
          smoothstep(0.055, 0.0, abs(vRoadUv.x - 0.73)),
          0.0, 1.0
        );
        float shoulderDust = smoothstep(0.39, 0.48, abs(vRoadUv.x - 0.5));
        if (uIsWet > 0.5) {
          roughnessFactor = mix(roughnessFactor, 0.20, smoothstep(0.45, 0.85, wetWave) * 0.72);
        } else {
          roughnessFactor = mix(roughnessFactor, 0.26, smoothstep(0.58, 0.90, wetWave) * 0.42);
        }
        roughnessFactor = mix(roughnessFactor, 0.89, skidBand * 0.65);
        roughnessFactor = mix(roughnessFactor, 0.93, shoulderDust * 0.82);
        float centerGloss = smoothstep(0.018, 0.010, abs(vRoadUv.x - 0.5));
        roughnessFactor = mix(roughnessFactor, 0.18, centerGloss);`
      );
  };

  return roadMat;
}

function buildCurbTextures(stage) {
  const map = makeCanvasTexture(512, (ctx, w, h) => {
    ctx.fillStyle = stage.curbB;
    ctx.fillRect(0, 0, w, h);
    const rows = 4;
    const rowH = h / rows;
    for (let r = 0; r < rows; r++) {
      const y0 = r * rowH;
      const primary = r % 2 === 0 ? stage.curbA : stage.curbB;
      const secondary = r % 2 === 0 ? stage.curbB : stage.curbA;
      ctx.fillStyle = primary;
      ctx.fillRect(0, y0, w, rowH);
      ctx.fillStyle = secondary;
      ctx.beginPath();
      ctx.moveTo(0, y0 + rowH * 0.5);
      ctx.lineTo(w * 0.5, y0 + 10);
      ctx.lineTo(w, y0 + rowH * 0.5);
      ctx.lineTo(w * 0.5, y0 + rowH - 10);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = stage.roadInlay;
      ctx.fillRect(w * 0.43, y0 + rowH * 0.28, w * 0.14, rowH * 0.44);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      ctx.fillRect(0, y0, w, 4);
    }
  }, { repeatX: 1, repeatY: 96, srgb: true });

  const bumpMap = makeCanvasTexture(512, (ctx, w, h) => {
    ctx.fillStyle = '#909090';
    ctx.fillRect(0, 0, w, h);
    const rows = 4;
    const rowH = h / rows;
    for (let r = 0; r < rows; r++) {
      const y0 = r * rowH;
      ctx.fillStyle = '#404040';
      ctx.fillRect(0, y0, w, 5);
      ctx.fillStyle = '#cfcfcf';
      ctx.fillRect(w * 0.43, y0 + rowH * 0.28, w * 0.14, rowH * 0.44);
    }
  }, { repeatX: 1, repeatY: 96, srgb: false });

  return { map, bumpMap };
}

function buildStageGroundTexture(stage) {
  return makeCanvasTexture(512, (ctx, w, h) => {
    ctx.fillStyle = '#' + stage.groundColor.toString(16).padStart(6, '0');
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 4000; i++) {
      const rx = pseudoNoise(i * 1.43) * w;
      const ry = pseudoNoise(i * 3.17) * h;
      const rad = 2 + pseudoNoise(i * 5.01) * 10;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.09)';
      ctx.beginPath();
      ctx.arc(rx, ry, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }, { repeatX: 28, repeatY: 28, srgb: true });
}

// ---------------------------------------------------------------------------
// Active Variant Flag Resolver
// ---------------------------------------------------------------------------
export function buildActiveStageVariant(baseStage) {
  const { isReverse, isMirror, isNightStorm } = getActiveTrackVariantFlags();
  const latSign = isReverse !== isMirror ? -1 : 1;

  let waypoints = baseStage.waypoints.map((p) => [isMirror ? -p[0] : p[0], p[1], p[2]]);
  if (isReverse && waypoints.length > 2) {
    waypoints = [waypoints[0], ...waypoints.slice(1).reverse()];
  }

  const aerialShortcuts = (baseStage.aerialShortcuts || []).map((sc) => {
    if (!isReverse) {
      return { ...sc, lateralShift: (sc.lateralShift || 0) * latSign };
    }
    const revStart = Number((1 - sc.end).toFixed(4));
    const revEnd = Number((1 - sc.start).toFixed(4));
    const revCubes = (sc.cubeU || []).map((u) => Number((1 - u).toFixed(4))).sort((a, b) => a - b);
    return {
      ...sc,
      start: revStart,
      end: revEnd,
      lateralShift: (sc.lateralShift || 0) * latSign,
      cubeU: revCubes,
    };
  });

  let specialZones;
  if (!isReverse) {
    specialZones = (baseStage.specialZones || []).map((z) => ({ ...z, latSign }));
  } else {
    specialZones = (baseStage.specialZones || [])
      .filter((z) => z.type !== 'gliderRamp')
      .map((z) => ({
        ...z,
        start: Number((1 - z.end).toFixed(4)),
        end: Number((1 - z.start).toFixed(4)),
        latSign,
      }));
    for (const sc of aerialShortcuts) {
      if (sc.style === 'solar') {
        const rEnd = clamp(sc.start - 0.008, 0.04, 0.96);
        const rStart = clamp(rEnd - 0.032, 0.01, rEnd - 0.015);
        specialZones.push({
          start: Number(rStart.toFixed(4)),
          end: Number(rEnd.toFixed(4)),
          type: 'gliderRamp',
          latSign,
        });
      }
    }
    specialZones.sort((a, b) => a.start - b.start);
  }

  const ns = isNightStorm ? NIGHT_STORM_VARIANTS[baseStage.theme] : null;
  return {
    ...baseStage,
    isReverse,
    isMirror,
    isNightStorm,
    latSign,
    variantTitle: ns ? ns.variantTitle : 'Standard',
    skyTop: ns ? ns.skyTop : baseStage.skyTop,
    skyMid: ns ? ns.skyMid : baseStage.skyMid,
    skyBot: ns ? ns.skyBot : baseStage.skyBot,
    sunDir: ns ? ns.sunDir : baseStage.sunDir,
    sunColor: ns ? ns.sunColor : baseStage.sunColor,
    hemiSky: ns ? ns.hemiSky : baseStage.hemiSky,
    hemiGround: ns ? ns.hemiGround : baseStage.hemiGround,
    dirColor: ns ? ns.dirColor : baseStage.dirColor,
    dirIntensity: ns ? ns.dirIntensity : baseStage.dirIntensity,
    fogColor: ns ? ns.fogColor : baseStage.fogColor,
    fogDensity: ns ? ns.fogDensity : baseStage.fogDensity,
    roadRoughness: ns ? ns.roadRoughness : 0.72,
    roadMetalness: ns ? ns.roadMetalness : 0.16,
    gripMult: ns ? ns.gripMult : 1.0,
    eclipse: ns ? ns.eclipse : 0.0,
    hasLightning: Boolean(ns && ns.lightning),
    waypoints,
    specialZones,
    aerialShortcuts,
  };
}

// ---------------------------------------------------------------------------
// Build Full Stage Geometry, Arches, Aerial Shortcuts, Hazards & Biome Props
// ---------------------------------------------------------------------------
export function buildStageEnvironment(stageIndex, customStageOverride = null) {
  disposeStageGroup();
  if (customStageOverride) {
    currentStage = customStageOverride.forceStandardVariant
      ? {
          ...customStageOverride,
          isReverse: false,
          isMirror: false,
          isNightStorm: false,
          latSign: 1,
          variantTitle: 'Proving Ground',
          roadRoughness: 0.72,
          roadMetalness: 0.16,
          gripMult: 1.0,
          eclipse: 0.0,
          hasLightning: false,
        }
      : buildActiveStageVariant(customStageOverride);
  } else {
    currentStage = buildActiveStageVariant(STAGES[stageIndex]);
  }

  // Sky, Lighting, Fog, Eclipse/Lightning & PMREM Reflection Environment update
  skyUniforms.uTop.value.setHex(currentStage.skyTop);
  skyUniforms.uMid.value.setHex(currentStage.skyMid);
  skyUniforms.uBot.value.setHex(currentStage.skyBot);
  skyUniforms.uSunDir.value.set(currentStage.sunDir[0], currentStage.sunDir[1], currentStage.sunDir[2]).normalize();
  skyUniforms.uSunColor.value.setHex(currentStage.sunColor);
  skyUniforms.uEclipse.value = currentStage.eclipse || 0.0;
  skyUniforms.uLightning.value = 0.0;

  hemiLight.color.setHex(currentStage.hemiSky);
  hemiLight.groundColor.setHex(currentStage.hemiGround);
  dirLight.color.setHex(currentStage.dirColor);
  dirLight.intensity = currentStage.dirIntensity;
  dirLight.position.copy(skyUniforms.uSunDir.value).multiplyScalar(180);

  fog.color.setHex(currentStage.fogColor);
  fog.density = currentStage.fogDensity;
  updateStageEnvMap(currentStage);
  updateCelestialVista(currentStage);

  // Build closed Catmull-Rom track spline with smooth ramp elevation & curve banking
  const ctrlPts = currentStage.waypoints.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  trackCurve = new THREE.CatmullRomCurve3(ctrlPts, true, 'centripetal', 0.5);
  trackLength = trackCurve.getLength();

  trackPts = [];
  trackTangents = [];
  trackBinormals = [];
  trackNormals = [];
  trackRolls = [];
  trackZones = [];
  trackZoneLocalT = [];

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const u = i / TRACK_SAMPLES;
    const pt = trackCurve.getPointAt(u);
    const zInfo = getZoneInfoAtProgress(currentStage, u);
    if (zInfo.type === 'ramp' || zInfo.type === 'gliderRamp') {
      const lt = zInfo.localT;
      const peak = zInfo.type === 'gliderRamp' ? 4.2 : 3.8;
      const lift =
        lt <= 0.78 ? Math.pow(lt / 0.78, 1.45) * peak : (1 - (lt - 0.78) / 0.22) * peak;
      pt.y += lift;
    }
    trackPts.push(pt);
    trackZones.push(zInfo.type);
    trackZoneLocalT.push(zInfo.localT);
  }

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const pPrev = trackPts[(i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES];
    const pNext = trackPts[(i + 1) % TRACK_SAMPLES];
    trackTangents.push(new THREE.Vector3().subVectors(pNext, pPrev).normalize());
  }

  // Smooth horizontal curvature banking (±0.24 rad max)
  let rawRolls = [];
  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const tPrev = trackTangents[(i - 4 + TRACK_SAMPLES) % TRACK_SAMPLES];
    const tNext = trackTangents[(i + 4) % TRACK_SAMPLES];
    const curv = tPrev.z * tNext.x - tPrev.x * tNext.z;
    rawRolls.push(clamp(-curv * 1.45, -0.24, 0.24));
  }
  for (let pass = 0; pass < 6; pass++) {
    const smoothed = new Array(TRACK_SAMPLES);
    for (let i = 0; i < TRACK_SAMPLES; i++) {
      const prev = rawRolls[(i - 1 + TRACK_SAMPLES) % TRACK_SAMPLES];
      const next = rawRolls[(i + 1) % TRACK_SAMPLES];
      smoothed[i] = prev * 0.25 + rawRolls[i] * 0.5 + next * 0.25;
    }
    rawRolls = smoothed;
  }
  trackRolls = rawRolls;

  for (let i = 0; i < TRACK_SAMPLES; i++) {
    const tan = trackTangents[i];
    const flatBin = new THREE.Vector3().crossVectors(tan, _up).normalize();
    _q1.setFromAxisAngle(tan, trackRolls[i]);
    flatBin.applyQuaternion(_q1).normalize();
    const norm = new THREE.Vector3().crossVectors(flatBin, tan).normalize();
    trackBinormals.push(flatBin);
    trackNormals.push(norm);
  }

  const hw = currentStage.trackHalfWidth;

  // 1. Multi-layer CC0 PBR Racing Road Surface
  const roadMat = createRoadPBRMaterial(currentStage);
  stageMaterials.push(roadMat);
  const roadMesh = new THREE.Mesh(buildExtrudedRoadGeometry(hw), roadMat);
  roadMesh.receiveShadow = true;
  stageGroup.add(roadMesh);

  // 2. Sculpted underside viaduct hull with baked keel AO
  const viaductMat = obsidianMat.clone();
  viaductMat.vertexColors = true;
  stageMaterials.push(viaductMat);
  stageGroup.add(new THREE.Mesh(buildViaductBellyGeometry(hw), viaductMat));

  // 3. Continuous Beveled Kente / Ndebele Curbs (extraMaps.kente_curb + stone_relief PBR)
  let curbMat;
  if (extraMaps.kente_curb) {
    const stPbr = pbrSets.stone_relief;
    curbMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(currentStage.curbA).lerp(_color.setHex(0xffffff), 0.72),
      map: getRepeatedTex(extraMaps.kente_curb, 1, 72),
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 1, 72) : null,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: stPbr?.roughness ? getRepeatedTex(stPbr.roughness, 1, 72) : null,
      roughness: 0.42,
      metalness: 0.24,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
  } else {
    const curbTexSet = buildCurbTextures(currentStage);
    stageTextures.push(curbTexSet.map, curbTexSet.bumpMap);
    curbMat = new THREE.MeshStandardMaterial({
      map: curbTexSet.map,
      bumpMap: curbTexSet.bumpMap,
      bumpScale: 0.06,
      roughness: 0.42,
      metalness: 0.22,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
  }
  stageMaterials.push(curbMat);
  const curbMesh = new THREE.Mesh(buildExtrudedCurbsGeometry(hw), curbMat);
  curbMesh.receiveShadow = true;
  stageGroup.add(curbMesh);

  // 3B. Instanced Hard-Light Barrier Posts + Continuous Guardrail Beams (2 draw calls)
  const postStep = 6; // 60 post pairs = 120 posts
  const postCount = Math.floor(TRACK_SAMPLES / postStep) * 2;
  const postGeo = new THREE.CylinderGeometry(0.11, 0.16, 1.32, 6);
  const postMat = goldMat.clone();
  stageMaterials.push(postMat);
  const barrierPosts = new THREE.InstancedMesh(postGeo, postMat, postCount);
  let pIdx = 0;
  for (let i = 0; i < TRACK_SAMPLES; i += postStep) {
    const p = trackPts[i];
    const b = trackBinormals[i];
    const n = trackNormals[i];
    const t = trackTangents[i];
    _m4.makeBasis(b, n, t);
    _q1.setFromRotationMatrix(_m4);
    for (const side of [-1, 1]) {
      if (pIdx >= postCount) break;
      _v1.copy(p).addScaledVector(b, side * (hw + 1.02)).addScaledVector(n, 0.72);
      _v2.set(1, 1, 1);
      _m4.compose(_v1, _q1, _v2);
      barrierPosts.setMatrixAt(pIdx++, _m4);
    }
  }
  barrierPosts.count = pIdx;
  barrierPosts.instanceMatrix.needsUpdate = true;

  const railBeamMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(currentStage.roadInlay),
    transparent: true,
    opacity: currentStage.isNightStorm ? 0.85 : 0.52,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  stageMaterials.push(railBeamMat);
  const guardrailMesh = new THREE.Mesh(buildGuardrailBeamsGeometry(hw), railBeamMat);
  stageGroup.add(barrierPosts, guardrailMesh);

  // 4. Spline-conforming Special Surface Overlays
  for (const z of currentStage.specialZones) {
    const w = z.type === 'ice' ? hw * 1.65 : z.type === 'shortcut' ? 7.2 : 8.4;
    const latShift = z.type === 'shortcut' ? -hw * 0.46 * (z.latSign || 1) : 0;
    const zoneGeo = buildZoneRibbonGeometry(z.start, z.end, w, latShift, 0.07);
    let zoneMat;
    if (z.type === 'boost' || z.type === 'ramp' || z.type === 'gliderRamp') {
      const isGlider = z.type === 'gliderRamp';
      zoneMat = new THREE.MeshStandardMaterial({
        map: isGlider ? gliderRampTex : boostPadTex,
        emissiveMap: isGlider ? gliderRampTex : boostPadTex,
        emissive: new THREE.Color(isGlider ? 0x38bdf8 : 0xffc83d),
        emissiveIntensity: isGlider ? 1.6 : 1.45,
        roughness: 0.2,
        metalness: 0.45,
      });
      if (isGlider) {
        const lipU = z.start + (z.end - z.start) * 0.76;
        const lipIdx = Math.floor(lipU * TRACK_SAMPLES) % TRACK_SAMPLES;
        const lp = trackPts[lipIdx];
        const lt = trackTangents[lipIdx];
        const lb = trackBinormals[lipIdx];
        const ln = trackNormals[lipIdx];
        const gliderGate = new THREE.Mesh(
          new THREE.TorusGeometry(4.8, 0.22, 8, 24, Math.PI),
          cyanGlowMat
        );
        _m4.makeBasis(lb, ln, lt);
        gliderGate.quaternion.setFromRotationMatrix(_m4);
        gliderGate.position.copy(lp).addScaledVector(ln, 0.15);
        stageGroup.add(gliderGate);
      }
    } else if (z.type === 'ice') {
      const icePbr = pbrSets.ice;
      zoneMat = new THREE.MeshStandardMaterial({
        map: icePatchTex,
        normalMap: icePbr?.normal ? getRepeatedTex(icePbr.normal, 2, 8) : null,
        bumpMap: icePbr?.normal ? null : iceBumpTex,
        bumpScale: 0.04,
        roughness: 0.07,
        metalness: 0.3,
        transparent: true,
        opacity: 0.92,
      });
      zoneMat.customProgramCacheKey = () => 'ice-fresnel-v1';
      zoneMat.onBeforeCompile = (shader) => {
        shader.uniforms.uIceTime = globalShaderTime;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nuniform float uIceTime;`)
          .replace(
            '#include <dithering_fragment>',
            `float iceF = pow(1.0 - clamp(abs(dot(normalize(normal), normalize(vViewPosition))), 0.0, 1.0), 2.2);
            float glint = 0.8 + 0.2 * sin(vViewPosition.x * 12.0 + uIceTime * 3.0);
            gl_FragColor.rgb += vec3(0.45, 0.88, 1.0) * iceF * 0.65 * glint;
            #include <dithering_fragment>`
          );
      };
    } else {
      const dirtPbr = pbrSets.red_dirt;
      zoneMat = new THREE.MeshStandardMaterial({
        map: dirtPbr?.albedo ? getRepeatedTex(dirtPbr.albedo, 1.5, 6) : shortcutDirtTex,
        normalMap: dirtPbr?.normal ? getRepeatedTex(dirtPbr.normal, 1.5, 6) : null,
        roughness: 0.9,
        metalness: 0.04,
      });
    }
    stageMaterials.push(zoneMat);
    const zMesh = new THREE.Mesh(zoneGeo, zoneMat);
    zMesh.receiveShadow = true;
    stageGroup.add(zMesh);
  }

  // 5. Monumental Holographic Adinkra Arches (meroe_arch.glb InstancedMeshes)
  const archIndices = [36, 72, 108, 144, 180, 216, 252, 288, 324];
  const archStoneSrc = getModelSubmesh('meroe_arch', 'stone');
  const archGoldSrc = getModelSubmesh('meroe_arch', 'gold_inlay');
  const stPbr = pbrSets.stone_relief;
  const gldPbr = pbrSets.gold_metal;

  const archStoneMat = new THREE.MeshStandardMaterial({
    color: currentStage.theme === 'kilimanjaro' ? 0xcbd5e1 : 0xd6b07c,
    map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 2, 2) : null,
    normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 2, 2) : null,
    roughnessMap: stPbr?.roughness ? getRepeatedTex(stPbr.roughness, 2, 2) : null,
    roughness: 0.68,
    metalness: 0.14,
  });
  const archGoldMat = new THREE.MeshStandardMaterial({
    color: 0xffd564,
    normalMap: gldPbr?.normal || null,
    roughnessMap: gldPbr?.roughness || null,
    roughness: 0.22,
    metalness: 0.92,
  });
  const holoGateMat = new THREE.MeshBasicMaterial({
    map: holoGateTex,
    color: currentStage.isNightStorm && currentStage.theme === 'meroe' ? 0xffe066 : 0xffffff,
    transparent: true,
    opacity: currentStage.isNightStorm ? 0.94 : 0.72,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  stageMaterials.push(archStoneMat, archGoldMat, holoGateMat);

  const archHoloGeo = new THREE.CylinderGeometry(hw + 0.6, hw + 0.6, 1.35, 24, 1, true, 0, Math.PI);
  archHoloGeo.rotateZ(Math.PI / 2);
  archHoloGeo.rotateY(Math.PI / 2);
  const archHoloInst = new THREE.InstancedMesh(archHoloGeo, holoGateMat, archIndices.length);

  let archStoneInst;
  let archGoldInst = null;
  const archScaleXZ = (hw + 1.35) / 5.2;
  const archScaleY = 0.92;
  if (archStoneSrc && archGoldSrc) {
    archStoneInst = new THREE.InstancedMesh(archStoneSrc, archStoneMat, archIndices.length);
    archStoneInst.userData.sharedGeo = true;
    archGoldInst = new THREE.InstancedMesh(archGoldSrc, archGoldMat, archIndices.length);
    archGoldInst.userData.sharedGeo = true;
  } else {
    const fallbackFrameGeo = new THREE.TorusGeometry(hw + 1.25, 0.34, 8, 28, Math.PI);
    archStoneInst = new THREE.InstancedMesh(fallbackFrameGeo, goldMat, archIndices.length);
  }

  archIndices.forEach((sIdx, k) => {
    const p = trackPts[sIdx];
    const t = trackTangents[sIdx];
    const b = trackBinormals[sIdx];
    const n = trackNormals[sIdx];
    _m4.makeBasis(b, n, t);
    _q1.setFromRotationMatrix(_m4);

    _v1.copy(p).addScaledVector(n, 0.2);
    _v2.set(1, 1, 1);
    _m4.compose(_v1, _q1, _v2);
    archHoloInst.setMatrixAt(k, _m4);

    if (archGoldInst) {
      _v2.set(archScaleXZ, archScaleY, 1.0);
      _m4.compose(p, _q1, _v2);
      archStoneInst.setMatrixAt(k, _m4);
      archGoldInst.setMatrixAt(k, _m4);
    } else {
      archStoneInst.setMatrixAt(k, _m4);
    }
  });
  archStoneInst.instanceMatrix.needsUpdate = true;
  archHoloInst.instanceMatrix.needsUpdate = true;
  stageGroup.add(archStoneInst, archHoloInst);
  if (archGoldInst) {
    archGoldInst.instanceMatrix.needsUpdate = true;
    stageGroup.add(archGoldInst);
  }

  // 6. Sculpted Afrofuturist Grand Start/Finish Portal at sample 0
  const startP = trackPts[0];
  const startT = trackTangents[0];
  const startArch = new THREE.Group();
  startArch.position.copy(startP);
  startArch.rotation.y = Math.atan2(startT.x, startT.z);

  if (archStoneSrc && archGoldSrc) {
    const portalStone = new THREE.Mesh(archStoneSrc, archStoneMat);
    portalStone.userData.sharedGeo = true;
    portalStone.scale.set((hw + 1.45) / 5.2, 1.15, 1.35);
    portalStone.castShadow = true;
    const portalGold = new THREE.Mesh(archGoldSrc, archGoldMat);
    portalGold.userData.sharedGeo = true;
    portalGold.scale.set((hw + 1.45) / 5.2, 1.15, 1.35);
    startArch.add(portalStone, portalGold);
  } else {
    const pylonGeo = new THREE.CylinderGeometry(0.75, 1.45, 12.2, 8);
    const pilL = new THREE.Mesh(pylonGeo, obsidianMat);
    pilL.position.set(-(hw + 1.35), 5.9, 0);
    const pilR = pilL.clone();
    pilR.position.x = hw + 1.35;
    const spanArch = new THREE.Mesh(new THREE.TorusGeometry(hw + 1.35, 0.65, 10, 32, Math.PI), goldMat);
    spanArch.position.set(0, 8.8, 0);
    startArch.add(pilL, pilR, spanArch);
  }

  const crestRing = new THREE.Mesh(new THREE.TorusGeometry(2.3, 0.2, 10, 28), holoGateMat);
  crestRing.position.set(0, 15.6, 0);
  const crestHalo = createSelectiveGlowSprite(0xf5c542, 6.2, 0.45);
  crestHalo.position.set(0, 15.6, 0);

  const checkMat = new THREE.MeshStandardMaterial({
    map: checkeredTex,
    emissive: 0x332810,
    emissiveIntensity: 0.35,
    roughness: 0.35,
  });
  stageMaterials.push(checkMat);
  const checkStrip = new THREE.Mesh(new THREE.PlaneGeometry(hw * 1.98, 3.2), checkMat);
  checkStrip.rotation.x = -Math.PI / 2;
  checkStrip.position.y = 0.08;
  checkStrip.receiveShadow = true;
  startArch.add(crestRing, crestHalo, checkStrip);
  stageGroup.add(startArch);

  // 7. Sculpted Biome Terrain / Gorge River / Animated Magma Floor
  const floorY = currentStage.theme === 'victoria' ? -15 : currentStage.theme === 'caldera' ? -8.5 : -5.0;
  const groundGeo = new THREE.PlaneGeometry(940, 940, 56, 56);
  groundGeo.rotateX(-Math.PI / 2);
  const gPos = groundGeo.attributes.position;
  for (let i = 0; i < gPos.count; i++) {
    const gx = gPos.getX(i) + 75;
    const gz = gPos.getZ(i);
    let gy = floorY;
    if (currentStage.theme !== 'victoria' && currentStage.theme !== 'caldera') {
      const hill =
        Math.sin(gx * 0.018) * Math.cos(gz * 0.018) * 6.5 + Math.sin(gx * 0.045 + gz * 0.035) * 2.2;
      gy += hill;
      for (let s = 0; s < TRACK_SAMPLES; s += 8) {
        const tp = trackPts[s];
        const dSq = (gx - tp.x) * (gx - tp.x) + (gz - tp.z) * (gz - tp.z);
        if (dSq < 625) {
          gy = Math.min(gy, tp.y - 3.6);
        }
      }
    }
    gPos.setY(i, gy);
  }
  groundGeo.computeVertexNormals();

  let groundMat;
  if (currentStage.theme === 'caldera') {
    groundMat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: magmaTex },
        uTime: globalShaderTime,
        uHyper: { value: currentStage.isNightStorm ? 1.95 : 1.45 },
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
        uniform float uHyper;
        void main() {
          vec2 uvA = vUv * 12.0 + vec2(uTime * 0.032, uTime * 0.018);
          vec2 uvB = vUv * 20.0 + vec2(-uTime * 0.024, uTime * 0.029);
          vec3 c1 = texture2D(uMap, uvA).rgb;
          vec3 c2 = texture2D(uMap, uvB).rgb;
          float conv = 0.72 + 0.28 * sin(vUv.x * 48.0 + uTime * 2.2) * cos(vUv.y * 48.0 - uTime * 1.9);
          vec3 col = mix(vec3(0.08, 0.02, 0.02), (c1 * 0.6 + c2 * 0.4) * uHyper, conv);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
  } else if (currentStage.theme === 'victoria') {
    groundMat = createSkyReflectingWaterMaterial(currentStage);
  } else {
    const gPbrKey =
      currentStage.theme === 'serengeti'
        ? 'red_dirt'
        : currentStage.theme === 'kilimanjaro'
        ? 'ice'
        : 'stone_relief';
    const gPbr = pbrSets[gPbrKey];
    if (gPbr?.albedo) {
      const tint = new THREE.Color(currentStage.groundColor).lerp(_color.setHex(0xffffff), 0.5);
      groundMat = new THREE.MeshStandardMaterial({
        color: tint,
        map: getRepeatedTex(gPbr.albedo, 36, 36),
        normalMap: gPbr.normal ? getRepeatedTex(gPbr.normal, 36, 36) : null,
        roughness: 0.86,
        metalness: 0.06,
      });
    } else {
      const gTex = buildStageGroundTexture(currentStage);
      stageTextures.push(gTex);
      groundMat = new THREE.MeshStandardMaterial({
        map: gTex,
        roughness: 0.88,
        metalness: 0.04,
      });
    }
  }
  stageMaterials.push(groundMat);
  const groundPlane = new THREE.Mesh(groundGeo, groundMat);
  groundPlane.position.set(75, 0, 0);
  groundPlane.receiveShadow = true;
  stageGroup.add(groundPlane);

  // 8. Stage-Specific Sculpted African Biome Landmarks (InstancedMesh for 72–90 FPS)
  buildStageBiomeProps(currentStage, hw);

  // 8B. World-Density Trackside Micro-Clutter, City Blocks, Monorails, Skylines & Contact Shadows
  buildTracksideClutterAndSkylines(currentStage, hw);

  // 8C. Monumental Shattered Arches, Cliffside Megacities, Waterfalls, Oasis Reflections & Lush Framing
  buildMonumentalMegastructures(currentStage, hw);

  // 9 & 10. Instanced Crystalline Adinkra Holo-Pickups & High-Altitude Aerial Shortcut Decks
  const gateFractions = [0.14, 0.38, 0.64, 0.86];
  for (const gf of gateFractions) {
    const sIdx = Math.floor(gf * TRACK_SAMPLES) % TRACK_SAMPLES;
    const gp = trackPts[sIdx];
    const gb = trackBinormals[sIdx];
    const gn = trackNormals[sIdx];
    for (const lane of [-0.52, 0, 0.52]) {
      const pos = gp.clone().addScaledVector(gb, lane * hw).addScaledVector(gn, 1.65);
      itemCubes.push({
        basePos: pos.clone(),
        pos: pos.clone(),
        cooldown: 0,
        visible: true,
        isDouble: false,
        phase: pos.x * 0.25 + pos.z * 0.17,
      });
    }
  }

  // 11. Stage-Specific Dynamic Telegraph-Warned Track Hazards (built before aerial shortcuts so Crystal Locks append cleanly)
  buildStageHazards(currentStage, hw);

  buildAerialShortcuts(currentStage);
  buildInstancedItemCubeMeshes();

  // 12. Rebuild Miniature Wireframe Radar, Foreground Motes & Stage Acoustics
  trackArchSamples = new Set([0, 36, 72, 108, 144, 180, 216, 252, 288, 324]);
  if (currentStage.theme === 'victoria') {
    trackArchSamples.add(45);
    trackArchSamples.add(165);
    trackArchSamples.add(285);
  }
  syncWorldTrackState();
  sound.setStageAcoustics(currentStage, trackPts);
  rebuildCockpitRadar();
  configureCockpitMotes(currentStage);
}

function buildAerialShortcuts(stage) {
  if (!stage.aerialShortcuts || stage.aerialShortcuts.length === 0) return;
  const railGeoMatCyan = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
  const railGeoMatGold = new THREE.MeshBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.9 });
  stageMaterials.push(railGeoMatCyan, railGeoMatGold);

  for (const sc of stage.aerialShortcuts) {
    const isCanopy = sc.style === 'canopy';
    const deckGeo = buildZoneRibbonGeometry(sc.start, sc.end, sc.width, sc.lateralShift, sc.height);
    const deckMat = new THREE.MeshStandardMaterial({
      map: isCanopy ? boostPadTex : gliderRampTex,
      emissive: new THREE.Color(isCanopy ? 0x10b981 : 0x0ea5e9),
      emissiveIntensity: 0.55,
      roughness: 0.25,
      metalness: 0.65,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    stageMaterials.push(deckMat);
    stageGroup.add(new THREE.Mesh(deckGeo, deckMat));

    for (const side of [-1, 1]) {
      const railGeo = buildZoneRibbonGeometry(
        sc.start,
        sc.end,
        0.35,
        sc.lateralShift + side * (sc.width * 0.5 - 0.15),
        sc.height + 0.22
      );
      stageGroup.add(new THREE.Mesh(railGeo, isCanopy ? railGeoMatGold : railGeoMatCyan));
    }

    for (const endU of [sc.start, sc.end]) {
      const sIdx = Math.floor(endU * TRACK_SAMPLES) % TRACK_SAMPLES;
      const gate = new THREE.Mesh(
        new THREE.TorusGeometry(sc.width * 0.52, 0.16, 6, 20, Math.PI),
        isCanopy ? goldGlowMat : cyanGlowMat
      );
      _m4.makeBasis(trackBinormals[sIdx], trackNormals[sIdx], trackTangents[sIdx]);
      gate.quaternion.setFromRotationMatrix(_m4);
      gate.position
        .copy(trackPts[sIdx])
        .addScaledVector(trackBinormals[sIdx], sc.lateralShift)
        .addScaledVector(trackNormals[sIdx], sc.height + 0.1);
      stageGroup.add(gate);
    }

    const scRecord = { ...sc, unlockedTimer: 0 };
    activeAerialShortcuts.push(scRecord);

    // Shootable Adinkra Crystal Lock Pylon + Overdrive Shortcut Launch Pad ahead of each aerial deck
    if (!stage.isTutorialStage) {
      const hw = stage.trackHalfWidth;
      const lockU = (sc.start - 0.032 + 1) % 1;
      const lockIdx = Math.floor(lockU * TRACK_SAMPLES) % TRACK_SAMPLES;
      const lockLat = clamp(sc.lateralShift * 0.85, -hw + 1.6, hw - 1.6);
      const lockPos = trackPts[lockIdx]
        .clone()
        .addScaledVector(trackBinormals[lockIdx], lockLat)
        .addScaledVector(trackNormals[lockIdx], 1.85);

      const lockGroup = new THREE.Group();
      lockGroup.position.copy(lockPos);
      const crystalSrc =
        getModelSubmesh('crystal_cluster', 'crystal') || getModelSubmesh('crystal_cluster', 'cluster');
      const crystalMat = new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 1.15,
        roughness: 0.14,
        metalness: 0.35,
      });
      const lockRingMat = new THREE.MeshBasicMaterial({
        color: 0xf5c542,
        transparent: true,
        opacity: 0.92,
      });
      stageMaterials.push(crystalMat, lockRingMat);

      let crystalMesh;
      if (crystalSrc) {
        crystalMesh = new THREE.Mesh(crystalSrc, crystalMat);
        crystalMesh.userData.sharedGeo = true;
        crystalMesh.scale.setScalar(0.85);
      } else {
        crystalMesh = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), crystalMat);
      }
      const lockRing = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.09, 8, 22), lockRingMat);
      const lockPed = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.72, 1.8, 8), obsidianMat);
      lockPed.position.y = -1.35;
      lockGroup.add(lockPed, crystalMesh, lockRing);
      stageGroup.add(lockGroup);

      // Overdrive Launch Gate on the road surface leading up to the aerial deck (activates when Crystal Lock shatters)
      const gateU = (sc.start - 0.011 + 1) % 1;
      const gateIdx = Math.floor(gateU * TRACK_SAMPLES) % TRACK_SAMPLES;
      const gateLat = clamp(sc.lateralShift * 0.72, -hw + 2.4, hw - 2.4);
      const overdriveMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      stageMaterials.push(overdriveMat);
      const overdriveArch = new THREE.Mesh(
        new THREE.TorusGeometry(3.6, 0.18, 8, 24, Math.PI),
        overdriveMat
      );
      _m4.makeBasis(trackBinormals[gateIdx], trackNormals[gateIdx], trackTangents[gateIdx]);
      overdriveArch.quaternion.setFromRotationMatrix(_m4);
      overdriveArch.position
        .copy(trackPts[gateIdx])
        .addScaledVector(trackBinormals[gateIdx], gateLat)
        .addScaledVector(trackNormals[gateIdx], 0.15);
      stageGroup.add(overdriveArch);

      scRecord.gateU = gateU;
      scRecord.gateIdx = gateIdx;
      scRecord.gateLat = gateLat;

      stageHazards.push({
        type: 'crystalLock',
        isCrystalLock: true,
        segIdx: lockIdx,
        pos: lockPos,
        lockGroup,
        crystalMesh,
        lockRing,
        overdriveArch,
        overdriveMat,
        shortcutRef: scRecord,
        disruptedTimer: 0,
      });
    }

    for (const cu of sc.cubeU) {
      const sIdx = Math.floor(cu * TRACK_SAMPLES) % TRACK_SAMPLES;
      const gp = trackPts[sIdx];
      const gb = trackBinormals[sIdx];
      const gn = trackNormals[sIdx];
      for (const laneLat of [-2.0, 2.0]) {
        const pos = gp
          .clone()
          .addScaledVector(gb, sc.lateralShift + laneLat)
          .addScaledVector(gn, sc.height + 1.65);
        itemCubes.push({
          basePos: pos.clone(),
          pos: pos.clone(),
          cooldown: 0,
          visible: true,
          isDouble: true,
          phase: pos.x * 0.25 + pos.z * 0.17,
        });
      }
    }
  }
}

function buildInstancedItemCubeMeshes() {
  if (itemCubes.length === 0) return;
  const outerGeo = new THREE.OctahedronGeometry(1.18, 0);
  const innerGeo = new THREE.OctahedronGeometry(0.66, 0);
  const doubleRingGeo = new THREE.TorusGeometry(1.55, 0.08, 8, 22);
  doubleRingGeo.rotateX(Math.PI / 2);

  const outerMat = new THREE.MeshStandardMaterial({
    color: 0xf5c542,
    emissive: 0xb45309,
    emissiveIntensity: 0.65,
    roughness: 0.15,
    metalness: 0.9,
    wireframe: true,
  });
  const innerMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
  });
  const haloMat = new THREE.MeshBasicMaterial({
    color: 0xffdf6b,
    transparent: true,
    opacity: 0.88,
  });
  stageMaterials.push(outerMat, innerMat, haloMat);

  let outerTotal = 0;
  let doubleTotal = 0;
  for (const ic of itemCubes) {
    ic.outerOffset = outerTotal;
    outerTotal += ic.isDouble ? 2 : 1;
    if (ic.isDouble) {
      ic.haloIdx = doubleTotal++;
    } else {
      ic.haloIdx = -1;
    }
  }

  const outerInst = new THREE.InstancedMesh(outerGeo, outerMat, outerTotal);
  const innerInst = new THREE.InstancedMesh(innerGeo, innerMat, itemCubes.length);
  itemCubes.forEach((ic, i) => {
    innerInst.setColorAt(i, _color.setHex(ic.isDouble ? 0x38bdf8 : 0xe879f9));
  });
  if (innerInst.instanceColor) innerInst.instanceColor.needsUpdate = true;

  let haloInst = null;
  if (doubleTotal > 0) {
    haloInst = new THREE.InstancedMesh(doubleRingGeo, haloMat, doubleTotal);
  }

  itemCubeBatches = { outerInst, innerInst, haloInst };
  stageGroup.add(outerInst, innerInst);
  if (haloInst) stageGroup.add(haloInst);
  syncItemCubeInstances(performance.now());
}

function syncItemCubeInstances(nowMs) {
  if (!itemCubeBatches || itemCubes.length === 0) return;
  const tSec = nowMs * 0.001;
  const { outerInst, innerInst, haloInst } = itemCubeBatches;

  for (let i = 0; i < itemCubes.length; i++) {
    const ic = itemCubes[i];
    if (!ic.visible) {
      _m4.makeScale(0, 0, 0);
      innerInst.setMatrixAt(i, _m4);
      outerInst.setMatrixAt(ic.outerOffset, _m4);
      if (ic.isDouble) {
        outerInst.setMatrixAt(ic.outerOffset + 1, _m4);
        if (haloInst && ic.haloIdx >= 0) haloInst.setMatrixAt(ic.haloIdx, _m4);
      }
      continue;
    }

    const yaw = tSec * 2.1 + ic.phase;
    const innerSpin = tSec * 2.8 + ic.phase;
    _v1.copy(ic.pos);

    _q1.setFromEuler(_tmpEuler.set(innerSpin, yaw * 0.7, 0));
    _v2.setScalar(1);
    _m4.compose(_v1, _q1, _v2);
    innerInst.setMatrixAt(i, _m4);

    _q2.setFromAxisAngle(_up, yaw);
    if (ic.isDouble) {
      const cosY = Math.cos(yaw) * 0.45;
      const sinY = Math.sin(yaw) * 0.45;
      _v3.set(_v1.x - cosY, _v1.y, _v1.z + sinY);
      _m4.compose(_v3, _q2, _v2);
      outerInst.setMatrixAt(ic.outerOffset, _m4);

      _v3.set(_v1.x + cosY, _v1.y, _v1.z - sinY);
      _m4.compose(_v3, _q2, _v2);
      outerInst.setMatrixAt(ic.outerOffset + 1, _m4);

      if (haloInst && ic.haloIdx >= 0) {
        _m4.compose(_v1, _q2, _v2);
        haloInst.setMatrixAt(ic.haloIdx, _m4);
      }
    } else {
      _m4.compose(_v1, _q2, _v2);
      outerInst.setMatrixAt(ic.outerOffset, _m4);
    }
  }

  outerInst.instanceMatrix.needsUpdate = true;
  innerInst.instanceMatrix.needsUpdate = true;
  if (haloInst) haloInst.instanceMatrix.needsUpdate = true;
}

// ---------------------------------------------------------------------------
// Track Hazards
// ---------------------------------------------------------------------------
export function buildStageHazards(stage, hw) {
  stageHazards = [];
  const theme = stage.theme;

  if (theme === 'meroe') {
    const beamGeo = new THREE.CylinderGeometry(0.18, 0.18, hw * 0.94, 10);
    beamGeo.rotateZ(Math.PI / 2);
    const stripGeo = new THREE.PlaneGeometry(hw * 0.96, 1.5);
    stripGeo.rotateX(-Math.PI / 2);
    const emitterGeo = new THREE.CylinderGeometry(0.32, 0.48, 2.2, 8);
    const beamMatActive = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
    });
    const warnMat = new THREE.MeshBasicMaterial({
      map: hazardStripeTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    stageMaterials.push(beamMatActive, warnMat);

    const laserFractions = [0.11, 0.34, 0.56, 0.80];
    laserFractions.forEach((uf, i) => {
      const sIdx = Math.floor(uf * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[sIdx];
      const b = trackBinormals[sIdx];
      const n = trackNormals[sIdx];
      const t = trackTangents[sIdx];

      const grp = new THREE.Group();
      grp.position.copy(p);
      _m4.makeBasis(b, n, t);
      grp.quaternion.setFromRotationMatrix(_m4);

      const emL = new THREE.Mesh(emitterGeo, obsidianMat);
      emL.position.set(-hw * 0.96, 1.1, 0);
      const emC = new THREE.Mesh(emitterGeo, goldMat);
      emC.position.set(0, 1.1, 0);
      const emR = new THREE.Mesh(emitterGeo, obsidianMat);
      emR.position.set(hw * 0.96, 1.1, 0);

      const stripL = new THREE.Mesh(stripGeo, warnMat.clone());
      stripL.position.set(-hw * 0.48, 0.09, 0);
      const stripR = new THREE.Mesh(stripGeo, warnMat.clone());
      stripR.position.set(hw * 0.48, 0.09, 0);
      stageMaterials.push(stripL.material, stripR.material);

      const beamsL = new THREE.Group();
      const beamsR = new THREE.Group();
      for (const hOff of [0.65, 1.35]) {
        const bl = new THREE.Mesh(beamGeo, beamMatActive);
        bl.position.set(-hw * 0.48, hOff, 0);
        const br = new THREE.Mesh(beamGeo, beamMatActive);
        br.position.set(hw * 0.48, hOff, 0);
        beamsL.add(bl);
        beamsR.add(br);
      }

      grp.add(emL, emC, emR, stripL, stripR, beamsL, beamsR);
      stageGroup.add(grp);

      stageHazards.push({
        type: 'laser',
        segIdx: sIdx,
        halfWidth: hw,
        phase: i * 1.4,
        cyclePeriod: 5.8,
        beamsL,
        beamsR,
        stripLMat: stripL.material,
        stripRMat: stripR.material,
        activeSide: -1,
      });
    });
  } else if (theme === 'serengeti') {
    const funnelGeo = new THREE.CylinderGeometry(2.6, 0.45, 7.5, 14, 1, true);
    const swirlRingGeo = new THREE.TorusGeometry(1.75, 0.14, 6, 18);
    swirlRingGeo.rotateX(Math.PI / 2);
    const baseWarnGeo = new THREE.RingGeometry(1.6, 2.5, 24);
    baseWarnGeo.rotateX(-Math.PI / 2);
    const funnelMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.78 });
    const warnRingMat = new THREE.MeshBasicMaterial({
      color: 0xf5c542,
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
    });
    stageMaterials.push(funnelMat, ringMat, warnRingMat);

    const devilFractions = [0.24, 0.46, 0.68, 0.88];
    devilFractions.forEach((uf, i) => {
      const sIdx = Math.floor(uf * TRACK_SAMPLES) % TRACK_SAMPLES;
      const grp = new THREE.Group();
      const spinCore = new THREE.Group();
      const funnel = new THREE.Mesh(funnelGeo, funnelMat);
      funnel.position.y = 3.85;
      spinCore.add(funnel);
      for (let r = 0; r < 3; r++) {
        const sr = new THREE.Mesh(swirlRingGeo, ringMat);
        sr.position.y = 1.1 + r * 2.1;
        sr.scale.setScalar(0.55 + r * 0.32);
        sr.rotation.z = (r - 1) * 0.16;
        spinCore.add(sr);
      }
      const warnRing = new THREE.Mesh(baseWarnGeo, warnRingMat);
      warnRing.position.y = 0.12;
      grp.add(spinCore, warnRing);
      stageGroup.add(grp);

      stageHazards.push({
        type: 'dustDevil',
        segIdx: sIdx,
        group: grp,
        spinCore,
        phase: i * 1.7,
        patrolSpeed: 1.35 + i * 0.12,
        latRange: hw * 0.68,
        currentLat: 0,
        pos: new THREE.Vector3(),
      });
    });
  } else if (theme === 'kilimanjaro') {
    const boulderGeo = new THREE.DodecahedronGeometry(1.42, 2);
    const warnGeo = new THREE.RingGeometry(1.4, 2.1, 22);
    warnGeo.rotateX(-Math.PI / 2);
    const icePbr = pbrSets.ice;
    const boulderMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      normalMap: icePbr?.normal || null,
      emissive: 0x0284c7,
      emissiveIntensity: 0.35,
      roughness: 0.14,
      metalness: 0.24,
    });
    const shadowGeo = new THREE.PlaneGeometry(3.4, 3.4);
    shadowGeo.rotateX(-Math.PI / 2);
    const boulderShadowMat = new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const iceWarnMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });
    stageMaterials.push(boulderMat, boulderShadowMat, iceWarnMat);

    const boulderStarts = [0.16, 0.37, 0.59, 0.85];
    boulderStarts.forEach((uf, i) => {
      const mesh = new THREE.Mesh(boulderGeo, boulderMat);
      const shadow = new THREE.Mesh(shadowGeo, boulderShadowMat);
      const warnRing = new THREE.Mesh(warnGeo, iceWarnMat);
      stageGroup.add(mesh, shadow, warnRing);
      stageHazards.push({
        type: 'iceBoulder',
        baseU: uf,
        spanU: 0.065,
        latBase: (i % 2 === 0 ? -0.45 : 0.45) * hw,
        phase: i * 0.85,
        speed: 0.42,
        mesh,
        shadow,
        warnRing,
        pos: new THREE.Vector3(),
      });
    });
  } else if (theme === 'victoria') {
    const rimGeo = new THREE.TorusGeometry(2.3, 0.42, 8, 20);
    rimGeo.rotateX(Math.PI / 2);
    const plumeGeo = new THREE.CylinderGeometry(1.65, 0.95, 13.5, 14, 1, true);
    const geyserWarnGeo = new THREE.RingGeometry(2.2, 3.2, 24);
    geyserWarnGeo.rotateX(-Math.PI / 2);
    const plumeMat = new THREE.MeshBasicMaterial({
      map: waterfallTex,
      color: 0xa7f3d0,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const warnMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
    });
    stageMaterials.push(plumeMat, warnMat);

    const canopyShortcuts = (stage.aerialShortcuts || []).filter((s) => s.style === 'canopy');
    const geyserPoints =
      canopyShortcuts.length >= 2
        ? [
            { u: clamp(canopyShortcuts[0].start - 0.015, 0.02, 0.98), phase: 0.0, canopy: true },
            { u: clamp(canopyShortcuts[1].start - 0.015, 0.02, 0.98), phase: 1.6, canopy: true },
            { u: stage.isReverse ? 0.24 : 0.76, phase: 0.8, canopy: false },
          ]
        : [
            { u: 0.155, phase: 0.0, canopy: true },
            { u: 0.485, phase: 1.6, canopy: true },
            { u: 0.76, phase: 0.8, canopy: false },
          ];
    geyserPoints.forEach((gp) => {
      const sIdx = Math.floor(gp.u * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[sIdx];
      const grp = new THREE.Group();
      grp.position.copy(p);
      const rim = new THREE.Mesh(rimGeo, obsidianMat);
      rim.position.y = 0.2;
      const warnRing = new THREE.Mesh(geyserWarnGeo, warnMat.clone());
      warnRing.position.y = 0.12;
      stageMaterials.push(warnRing.material);
      const plume = new THREE.Mesh(plumeGeo, plumeMat);
      plume.position.y = 6.75;
      plume.visible = false;
      grp.add(rim, warnRing, plume);
      stageGroup.add(grp);

      stageHazards.push({
        type: 'geyser',
        segIdx: sIdx,
        pos: p.clone(),
        phase: gp.phase,
        cyclePeriod: 5.2,
        plume,
        warnRing,
        warnMat: warnRing.material,
        isActive: false,
        isCanopy: gp.canopy,
      });
    });
  } else if (theme === 'caldera') {
    const fissureGeo = new THREE.PlaneGeometry(hw * 1.9, 2.4);
    fissureGeo.rotateX(-Math.PI / 2);
    const wallGeo = new THREE.CylinderGeometry(1.1, 1.35, 6.2, 12, 1, true);
    wallGeo.rotateZ(Math.PI / 2);
    const wallMat = new THREE.MeshBasicMaterial({
      color: 0xff6b1a,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    stageMaterials.push(wallMat);

    [0.28, 0.67, 0.9].forEach((uf, i) => {
      const sIdx = Math.floor(uf * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[sIdx];
      const grp = new THREE.Group();
      grp.position.copy(p);
      _m4.makeBasis(trackBinormals[sIdx], trackNormals[sIdx], trackTangents[sIdx]);
      grp.quaternion.setFromRotationMatrix(_m4);

      const fisMat = new THREE.MeshBasicMaterial({
        map: hazardStripeTex,
        color: 0xff9f43,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      stageMaterials.push(fisMat);
      const floorStrip = new THREE.Mesh(fissureGeo, fisMat);
      floorStrip.position.y = 0.09;
      const lavaJet = new THREE.Mesh(wallGeo, wallMat);
      lavaJet.scale.y = (hw * 1.85) / 6.2;
      lavaJet.position.y = 1.1;
      lavaJet.visible = false;
      grp.add(floorStrip, lavaJet);
      stageGroup.add(grp);

      stageHazards.push({
        type: 'fissure',
        segIdx: sIdx,
        pos: p.clone(),
        halfWidth: hw,
        phase: i * 1.5,
        cyclePeriod: 5.0,
        lavaJet,
        fisMat,
        isActive: false,
      });
    });

    const emberGeo = new THREE.DodecahedronGeometry(1.1, 1);
    const impactGeo = new THREE.RingGeometry(1.6, 2.8, 24);
    impactGeo.rotateX(-Math.PI / 2);
    const emberMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
    stageMaterials.push(emberMat);

    [
      { u: 0.1, lat: -0.35, phase: 0.2 },
      { u: 0.42, lat: 0.35, phase: 1.4 },
      { u: 0.76, lat: 0.0, phase: 2.3 },
      { u: 0.94, lat: -0.25, phase: 3.1 },
    ].forEach((em) => {
      const sIdx = Math.floor(em.u * TRACK_SAMPLES) % TRACK_SAMPLES;
      const tp = trackPts[sIdx];
      const groundPos = tp.clone().addScaledVector(trackBinormals[sIdx], em.lat * hw);
      const impactMat = new THREE.MeshBasicMaterial({
        color: 0xff4500,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      });
      stageMaterials.push(impactMat);
      const impactRing = new THREE.Mesh(impactGeo, impactMat);
      impactRing.position.copy(groundPos).addScaledVector(trackNormals[sIdx], 0.11);
      const meteor = new THREE.Mesh(emberGeo, emberMat);
      meteor.position.copy(groundPos);
      stageGroup.add(impactRing, meteor);

      stageHazards.push({
        type: 'ember',
        segIdx: sIdx,
        groundPos,
        phase: em.phase,
        cyclePeriod: 4.2,
        meteor,
        impactRing,
        impactMat,
        impactTriggered: false,
        isHazardWindow: false,
      });
    });
  }
}

export function handleHazardStrike(r, hazardLabel, burstHex, tossY = 0) {
  if (gpState.mode === 'timeTrial' && !r.def.isPlayer) return;
  if (r.hazardHitCooldown > 0) return;
  r.hazardHitCooldown = 1.05;
  if (r.aegisTimer > 0) {
    spawnVoxelBurst(r.pos, 0xf5c542, 14);
    spawnShockwave(r.pos, 0xf5c542, 4.8);
    if (r.def.isPlayer) worldState.onShowBanner?.('AEGIS DEFLECTED HAZARD!', 1.0);
    return;
  }
  worldState.onTriggerSpinOut?.(r);
  spawnVoxelBurst(r.pos, burstHex, 20);
  if (tossY > 0) {
    r.velY = tossY;
    r.grounded = false;
  }
  if (r.def.isPlayer) {
    worldState.onShowBanner?.(hazardLabel, 1.25);
    haptics.pulse('both', 0.88, 240, true);
  }
}

export function updateStageHazards(dt, nowMs) {
  const tSec = nowMs * 0.001;
  const racingActive = gpState.phase === 'racing';
  const racers = worldState.racers;

  for (const h of stageHazards) {
    if (h.disruptedTimer > 0) {
      h.disruptedTimer = Math.max(0, h.disruptedTimer - dt);
    }
    const isDisrupted = h.disruptedTimer > 0;

    if (h.type === 'crystalLock') {
      if (h.shortcutRef) {
        h.shortcutRef.unlockedTimer = h.disruptedTimer;
      }
      if (h.crystalMesh) {
        h.crystalMesh.visible = !isDisrupted;
        if (!isDisrupted) {
          h.crystalMesh.rotation.y += dt * 2.1;
          h.crystalMesh.position.y = Math.sin(tSec * 3.2 + h.segIdx) * 0.18;
        }
      }
      if (h.lockRing) {
        h.lockRing.visible = !isDisrupted;
        if (!isDisrupted) {
          h.lockRing.rotation.x = tSec * 1.7;
          h.lockRing.rotation.y = tSec * 2.3;
        }
      }
      if (h.overdriveMat && h.overdriveArch) {
        h.overdriveMat.color.setHex(isDisrupted ? 0x10b981 : 0x38bdf8);
        h.overdriveMat.opacity = isDisrupted ? 0.78 + Math.sin(tSec * 12) * 0.18 : 0.18;
        h.overdriveArch.scale.setScalar(isDisrupted ? 1.12 : 0.92);
      }
      continue;
    }

    if (h.type === 'laser') {
      const cycle = (tSec + h.phase) % h.cyclePeriod;
      const halfP = h.cyclePeriod * 0.5;
      const sub = cycle % halfP;
      const isLeftPhase = cycle < halfP;
      const isTelegraph = sub > halfP - 0.85;

      if (isDisrupted) {
        h.activeSide = 0;
        h.beamsL.visible = false;
        h.beamsR.visible = false;
        h.stripLMat.opacity = 0.14;
        h.stripRMat.opacity = 0.14;
      } else if (isTelegraph) {
        h.activeSide = 0;
        h.beamsL.visible = false;
        h.beamsR.visible = false;
        const pulse = Math.sin(tSec * 22) > 0 ? 1.0 : 0.25;
        h.stripLMat.opacity = isLeftPhase ? 0.18 : pulse;
        h.stripRMat.opacity = isLeftPhase ? pulse : 0.18;
      } else {
        h.activeSide = isLeftPhase ? -1 : 1;
        h.beamsL.visible = isLeftPhase;
        h.beamsR.visible = !isLeftPhase;
        h.stripLMat.opacity = isLeftPhase ? 0.92 : 0.16;
        h.stripRMat.opacity = isLeftPhase ? 0.16 : 0.92;
      }

      if (racingActive && !isDisrupted && h.activeSide !== 0) {
        for (const r of racers) {
          if (r.onAerialShortcut || r.pos.y > trackPts[h.segIdx].y + 3.2) continue;
          const ds = Math.abs(r.segIdx - h.segIdx);
          if (ds <= 2 || ds >= TRACK_SAMPLES - 2) {
            if ((h.activeSide === -1 && r.lateral < -0.5) || (h.activeSide === 1 && r.lateral > 0.5)) {
              handleHazardStrike(r, 'LASER BARRIER HIT!', 0xef4444);
            }
          }
        }
      }
    } else if (h.type === 'dustDevil') {
      const lat = Math.sin(tSec * h.patrolSpeed + h.phase) * h.latRange;
      h.currentLat = lat;
      h.pos.copy(trackPts[h.segIdx]).addScaledVector(trackBinormals[h.segIdx], lat);
      h.group.position.copy(h.pos);
      h.group.visible = !isDisrupted;
      h.spinCore.rotation.y += dt * 7.5;
      if (!isDisrupted && Math.random() < 0.22) {
        _v4.set((Math.random() - 0.5) * 4, 4.5, (Math.random() - 0.5) * 4);
        spawnSpark(h.pos, _v4, 0xfbbf24, 0.38, 1.05, -2);
      }

      if (racingActive && !isDisrupted) {
        for (const r of racers) {
          if (r.onAerialShortcut) continue;
          if (r.pos.distanceTo(h.pos) < 3.1 && Math.abs(r.pos.y - h.pos.y) < 5.5) {
            handleHazardStrike(r, 'DUST DEVIL TOSS!', 0xfbbf24, 14.5);
          }
        }
      }
    } else if (h.type === 'iceBoulder') {
      const rollT = (tSec * h.speed + h.phase) % 1.0;
      const u = (h.baseU + rollT * h.spanU) % 1.0;
      const idxFloat = u * TRACK_SAMPLES;
      const idx0 = Math.floor(idxFloat) % TRACK_SAMPLES;
      const idx1 = (idx0 + 1) % TRACK_SAMPLES;
      const frac = idxFloat - Math.floor(idxFloat);
      const latOffset = h.latBase + Math.sin(rollT * Math.PI * 2 + h.phase) * 2.2;
      _v1.lerpVectors(trackPts[idx0], trackPts[idx1], frac).addScaledVector(trackBinormals[idx0], latOffset);
      const bounceH = Math.abs(Math.sin(tSec * 4.5 + h.phase)) * 2.8;
      h.pos.copy(_v1);
      h.pos.y += 1.42 + bounceH;
      h.mesh.visible = !isDisrupted;
      h.shadow.visible = !isDisrupted;
      h.warnRing.visible = !isDisrupted;
      h.mesh.position.copy(h.pos);
      h.mesh.rotation.x += dt * 5.2;
      h.mesh.rotation.z += dt * 2.4;

      h.shadow.position.set(_v1.x, _v1.y + 0.08, _v1.z);
      h.shadow.material.opacity = clamp(0.82 - bounceH * 0.16, 0.25, 0.82);
      h.warnRing.position.set(_v1.x, _v1.y + 0.1, _v1.z);
      h.warnRing.scale.setScalar(0.85 + Math.sin(tSec * 8 + h.phase) * 0.15);

      if (racingActive && !isDisrupted) {
        for (const r of racers) {
          if (r.onAerialShortcut) continue;
          if (r.pos.distanceTo(h.pos) < 2.65) {
            handleHazardStrike(r, 'ICE BOULDER IMPACT!', 0x7dd3fc);
          }
        }
      }
    } else if (h.type === 'geyser') {
      const cyc = (tSec + h.phase) % h.cyclePeriod;
      const telegraphPhase = cyc < 1.3;
      const eruptPhase = cyc >= 1.3 && cyc < 4.2;
      h.isActive = eruptPhase;

      if (eruptPhase) {
        h.plume.visible = true;
        h.plume.rotation.y += dt * 5.5;
        const pulseScale = 0.9 + Math.sin(tSec * 18) * 0.1;
        h.plume.scale.set(pulseScale, 1, pulseScale);
        h.warnRing.scale.setScalar(1.18);
        h.warnMat.opacity = 0.9;
        if (Math.random() < 0.35) {
          _v3.copy(h.pos).setY(h.pos.y + 1.5);
          _v4.set((Math.random() - 0.5) * 4, 15, (Math.random() - 0.5) * 4);
          spawnSpark(_v3, _v4, 0x99f6e4, 0.45, 1.3, 6);
        }
      } else {
        h.plume.visible = false;
        h.warnRing.scale.setScalar(telegraphPhase ? 0.75 + Math.sin(tSec * 16) * 0.25 : 0.65);
        h.warnMat.opacity = telegraphPhase ? 0.95 : 0.35;
      }

      if (racingActive && h.isActive) {
        for (const r of racers) {
          if (gpState.mode === 'timeTrial' && !r.def.isPlayer) continue;
          if (r.hazardHitCooldown > 0) continue;
          const horizDistSq = (r.pos.x - h.pos.x) ** 2 + (r.pos.z - h.pos.z) ** 2;
          if (horizDistSq < 12.25 && Math.abs(r.pos.y - h.pos.y) < 3.6) {
            r.hazardHitCooldown = 1.25;
            r.velY = 16.5;
            r.grounded = false;
            r.gliding = true;
            r.boostTimer = Math.max(r.boostTimer, 1.25);
            r.boostBonus = Math.max(r.boostBonus, 14);
            spawnVoxelBurst(r.pos, 0x2dd4bf, 18);
            spawnShockwave(r.pos, 0x99f6e4, 5.5);
            if (r.def.isPlayer) {
              sound.playGeyserLaunch();
              haptics.pulse('both', 0.72, 180, true);
              worldState.onShowBanner?.(
                h.isCanopy ? 'GEYSER LAUNCH — CANOPY SHORTCUT!' : 'GEYSER BOOST LAUNCH!',
                1.4
              );
            }
          }
        }
      }
    } else if (h.type === 'fissure') {
      const cyc = (tSec + h.phase) % h.cyclePeriod;
      const isTelegraph = cyc >= 1.9 && cyc < 3.1;
      h.isActive = !isDisrupted && cyc >= 3.1;

      h.lavaJet.visible = h.isActive;
      if (h.isActive) {
        h.lavaJet.scale.x = 0.88 + Math.sin(tSec * 20) * 0.14;
        h.fisMat.opacity = 1.0;
      } else if (!isDisrupted && isTelegraph) {
        h.fisMat.opacity = Math.sin(tSec * 20) > 0 ? 0.95 : 0.25;
      } else {
        h.fisMat.opacity = 0.22;
      }

      if (racingActive && h.isActive) {
        for (const r of racers) {
          if (r.onAerialShortcut || r.pos.y > h.pos.y + 3.4) continue;
          const ds = Math.abs(r.segIdx - h.segIdx);
          if (ds <= 2 || ds >= TRACK_SAMPLES - 2) {
            handleHazardStrike(r, 'MAGMA FISSURE ERUPTION!', 0xf97316);
          }
        }
      }
    } else if (h.type === 'ember') {
      const cyc = (tSec + h.phase) % h.cyclePeriod;
      const fallDuration = 2.6;
      if (cyc < fallDuration) {
        h.impactTriggered = false;
        h.isHazardWindow = false;
        const prog = cyc / fallDuration;
        const altitude = (1 - prog * prog) * 34;
        h.meteor.visible = !isDisrupted;
        h.meteor.position.set(h.groundPos.x, h.groundPos.y + altitude + 0.9, h.groundPos.z);
        h.meteor.rotation.y += dt * 7;
        h.meteor.rotation.x += dt * 5;
        h.impactRing.scale.setScalar(0.35 + prog * 0.72);
        h.impactMat.opacity = isDisrupted ? 0.15 : 0.25 + prog * 0.7;
      } else {
        h.meteor.visible = false;
        h.isHazardWindow = !isDisrupted && cyc < fallDuration + 0.55;
        h.impactRing.scale.setScalar(1.1);
        h.impactMat.opacity = h.isHazardWindow ? 0.95 : 0.15;
        if (!isDisrupted && !h.impactTriggered) {
          h.impactTriggered = true;
          spawnVoxelBurst(h.groundPos, 0xff6b1a, 16);
          spawnShockwave(h.groundPos, 0xff4500, 5.2);
        }
      }

      if (racingActive && h.isHazardWindow) {
        for (const r of racers) {
          if (r.onAerialShortcut || r.pos.y > h.groundPos.y + 3.2) continue;
          if (r.pos.distanceTo(h.groundPos) < 3.2) {
            handleHazardStrike(r, 'VOLCANIC EMBER STRIKE!', 0xff4500);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Sculpted African Biome Landmarks via InstancedMesh (.glb + alpha-cutout)
// ---------------------------------------------------------------------------
export function buildStageBiomeProps(stage, hw) {
  const N = 84;
  const positions = [];
  for (let i = 0; i < N; i++) {
    const sIdx = Math.floor((i / N) * TRACK_SAMPLES) % TRACK_SAMPLES;
    const p = trackPts[sIdx];
    const b = trackBinormals[sIdx];
    const side = i % 2 === 0 ? 1 : -1;
    const dist = hw + 13 + ((i * 23) % 44);
    const wx = p.x + b.x * side * dist;
    const wz = p.z + b.z * side * dist;
    if (!isClearOfTrack(wx, wz, hw + 7.2)) continue;
    positions.push({ x: wx, y: p.y, z: wz, i });
  }
  const count = positions.length || 1;

  const barkPbr = pbrSets.bark;
  const stPbr = pbrSets.stone_relief;
  const volPbr = pbrSets.volcanic;
  const gldPbr = pbrSets.gold_metal;

  const makeBarkMat = (tint = 0xffffff) => {
    const m = new THREE.MeshStandardMaterial({
      color: tint,
      map: barkPbr?.albedo ? getRepeatedTex(barkPbr.albedo, 1, 2) : null,
      normalMap: barkPbr?.normal ? getRepeatedTex(barkPbr.normal, 1, 2) : null,
      roughnessMap: barkPbr?.roughness ? getRepeatedTex(barkPbr.roughness, 1, 2) : null,
      roughness: 0.88,
      metalness: 0.04,
    });
    stageMaterials.push(m);
    return m;
  };

  const makeFoliageMat = (mapTex, emissiveHex = 0x000000, emissiveInt = 0.0) => {
    const m = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: mapTex || null,
      alphaTest: mapTex ? 0.45 : 0.0,
      emissive: emissiveHex,
      emissiveIntensity: emissiveInt,
      roughness: 0.72,
      metalness: 0.04,
      side: THREE.DoubleSide,
    });
    stageMaterials.push(m);
    return m;
  };

  // Add crossed-quad trackside grass/fern clumps on vegetated stages (1 draw call)
  if (extraMaps.foliage_fern && stage.theme !== 'caldera') {
    const tuftGeo = createCrossedFoliageClumpGeo(2.8, 1.85);
    const tuftMat = makeFoliageMat(
      extraMaps.foliage_fern,
      stage.isNightStorm ? 0x0f766e : 0x000000,
      stage.isNightStorm ? 0.35 : 0.0
    );
    const tuftCount = 120;
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, tuftCount);
    let tPlaced = 0;
    for (let i = 0; i < tuftCount; i++) {
      const sIdx = Math.floor((i / tuftCount) * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[sIdx];
      const b = trackBinormals[sIdx];
      const side = i % 2 === 0 ? 1 : -1;
      const dist = hw + 3.8 + ((i * 7) % 14);
      const tx = p.x + b.x * side * dist;
      const tz = p.z + b.z * side * dist;
      if (!isClearOfTrack(tx, tz, hw + 2.4)) continue;
      const sc = 0.75 + (i % 4) * 0.25;
      _q1.setFromAxisAngle(_up, (i * 1.37) % (Math.PI * 2));
      _v1.set(tx, stage.theme === 'victoria' ? p.y - 2.2 : -4.8, tz);
      _v2.set(sc, sc, sc);
      _m4.compose(_v1, _q1, _v2);
      tufts.setMatrixAt(tPlaced, _m4);
      const tint =
        stage.theme === 'kilimanjaro'
          ? 0x64748b
          : stage.theme === 'victoria'
          ? 0x16a34a
          : i % 3 === 0
          ? 0x84cc16
          : 0x65a30d;
      tufts.setColorAt(tPlaced, _color.setHex(tint));
      tPlaced++;
    }
    tufts.count = tPlaced;
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    if (tPlaced > 0) stageGroup.add(tufts);
  }

  if (stage.theme === 'meroe') {
    const stoneSrc = getModelSubmesh('meroe_arch', 'stone');
    const goldSrc = getModelSubmesh('meroe_arch', 'gold_inlay');
    const baobabTrunkSrc = getModelSubmesh('baobab_hero', 'trunk');
    const baobabCanopySrc = getModelSubmesh('baobab_hero', 'canopy');

    const monumentStoneMat = new THREE.MeshStandardMaterial({
      color: 0xd4a36a,
      map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 1, 1) : null,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 1, 1) : null,
      roughnessMap: stPbr?.roughness ? getRepeatedTex(stPbr.roughness, 1, 1) : null,
      roughness: 0.72,
      metalness: 0.14,
    });
    const monumentGoldMat = new THREE.MeshStandardMaterial({
      color: 0xf5c542,
      normalMap: gldPbr?.normal || null,
      emissive: stage.isNightStorm ? 0xb45309 : 0x221400,
      emissiveIntensity: stage.isNightStorm ? 0.9 : 0.25,
      roughness: 0.22,
      metalness: 0.9,
    });
    stageMaterials.push(monumentStoneMat, monumentGoldMat);

    const archCount = Math.ceil(count / 2);
    const treeCount = count;
    const mStones = new THREE.InstancedMesh(
      stoneSrc || applyVerticalVertexAO(new THREE.CylinderGeometry(1.6, 3.2, 14, 8), 0, 14),
      monumentStoneMat,
      archCount
    );
    const mGolds = new THREE.InstancedMesh(
      goldSrc || new THREE.OctahedronGeometry(1.2, 1),
      monumentGoldMat,
      archCount
    );
    const trunks = new THREE.InstancedMesh(
      baobabTrunkSrc || new THREE.CylinderGeometry(0.45, 0.9, 8, 8),
      makeBarkMat(0x8a6445),
      treeCount
    );
    const canopies = new THREE.InstancedMesh(
      baobabCanopySrc || new THREE.DodecahedronGeometry(3.5, 1),
      makeFoliageMat(extraMaps.foliage_baobab, stage.isNightStorm ? 0x0f766e : 0x000000, 0.3),
      treeCount
    );
    if (stoneSrc) mStones.userData.sharedGeo = true;
    if (goldSrc) mGolds.userData.sharedGeo = true;
    if (baobabTrunkSrc) trunks.userData.sharedGeo = true;
    if (baobabCanopySrc) canopies.userData.sharedGeo = true;

    const ringGeo = new THREE.TorusGeometry(3.4, 0.24, 10, 28);
    const rings = new THREE.InstancedMesh(ringGeo, stage.isNightStorm ? goldGlowMat : goldMat, archCount);

    let aIdx = 0;
    let rIdx = 0;
    let tIdx = 0;
    positions.forEach((pos, idx) => {
      const baseY = pos.y - 5.2;
      _q1.setFromAxisAngle(_up, (pos.i * 0.7) % Math.PI);
      if (idx % 2 === 0 && aIdx < archCount) {
        const sc = 0.85 + (pos.i % 4) * 0.22;
        _v1.set(pos.x, baseY, pos.z);
        _v2.setScalar(sc);
        _m4.compose(_v1, _q1, _v2);
        mStones.setMatrixAt(aIdx, _m4);
        mGolds.setMatrixAt(aIdx, _m4);
        aIdx++;

        _v1.set(pos.x, pos.y + 13 + (pos.i % 3) * 2.8, pos.z);
        _v2.setScalar(0.85 + (pos.i % 3) * 0.22);
        _m4.compose(_v1, _q1, _v2);
        rings.setMatrixAt(rIdx++, _m4);
      } else {
        const sc = 0.85 + (pos.i % 3) * 0.25;
        _v1.set(pos.x, baseY, pos.z);
        _v2.setScalar(sc);
        _m4.compose(_v1, _q1, _v2);
        trunks.setMatrixAt(tIdx, _m4);
        canopies.setMatrixAt(tIdx, _m4);
        canopies.setColorAt(tIdx, _color.setHex(stage.isNightStorm ? 0x2dd4bf : 0x22c55e));
        tIdx++;
      }
    });
    mStones.count = aIdx;
    mGolds.count = aIdx;
    rings.count = rIdx;
    trunks.count = tIdx;
    canopies.count = tIdx;
    [mStones, mGolds, rings, trunks, canopies].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      stageGroup.add(m);
    });
    solarCollectorRings = rings;
  } else if (stage.theme === 'serengeti') {
    const baobabTrunkSrc = getModelSubmesh('baobab_hero', 'trunk');
    const baobabCanopySrc = getModelSubmesh('baobab_hero', 'canopy');
    const acaciaTrunkSrc = getModelSubmesh('acacia_canopy', 'trunk');
    const acaciaCanopySrc = getModelSubmesh('acacia_canopy', 'canopy');
    const kopjeSrc = getModelSubmesh('obsidian_spire', 'basalt');

    const kopjeMat = new THREE.MeshStandardMaterial({
      color: 0xa17c52,
      map: volPbr?.albedo ? getRepeatedTex(volPbr.albedo, 1, 1) : null,
      normalMap: volPbr?.normal ? getRepeatedTex(volPbr.normal, 1, 1) : null,
      roughness: 0.86,
      metalness: 0.08,
    });
    const rayGeo = new THREE.ConeGeometry(7.5, 58, 12, 1, true);
    const rayMat = new THREE.MeshBasicMaterial({
      color: stage.isNightStorm ? 0x67e8f9 : 0xfde68a,
      transparent: true,
      opacity: stage.isNightStorm ? 0.06 : 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    stageMaterials.push(kopjeMat, rayMat);

    const bTrunks = new THREE.InstancedMesh(
      baobabTrunkSrc || new THREE.CylinderGeometry(1.2, 2.2, 10, 10),
      makeBarkMat(0xffffff),
      count
    );
    const bCanopies = new THREE.InstancedMesh(
      baobabCanopySrc || new THREE.IcosahedronGeometry(4, 1),
      makeFoliageMat(extraMaps.foliage_baobab, stage.isNightStorm ? 0x0d9488 : 0x000000, stage.isNightStorm ? 0.6 : 0.0),
      count
    );
    const aTrunks = new THREE.InstancedMesh(
      acaciaTrunkSrc || new THREE.CylinderGeometry(0.32, 0.62, 8, 8),
      makeBarkMat(0xd6c3ad),
      count
    );
    const aCanopies = new THREE.InstancedMesh(
      acaciaCanopySrc || new THREE.IcosahedronGeometry(4, 1),
      makeFoliageMat(extraMaps.foliage_acacia, stage.isNightStorm ? 0x0d9488 : 0x000000, stage.isNightStorm ? 0.55 : 0.0),
      count
    );
    const kopjes = new THREE.InstancedMesh(
      kopjeSrc || new THREE.DodecahedronGeometry(3.2, 1),
      kopjeMat,
      count
    );
    const rays = new THREE.InstancedMesh(rayGeo, rayMat, 10);

    if (baobabTrunkSrc) bTrunks.userData.sharedGeo = true;
    if (baobabCanopySrc) bCanopies.userData.sharedGeo = true;
    if (acaciaTrunkSrc) aTrunks.userData.sharedGeo = true;
    if (acaciaCanopySrc) aCanopies.userData.sharedGeo = true;
    if (kopjeSrc) kopjes.userData.sharedGeo = true;

    let bCount = 0;
    let aCount = 0;
    let kCount = 0;
    positions.forEach((pos) => {
      _q1.setFromAxisAngle(_up, (pos.i * 1.1) % (Math.PI * 2));
      const kind = pos.i % 3;
      const floor = -5.0;
      if (kind === 0) {
        const sc = 0.95 + (pos.i % 3) * 0.25;
        _v1.set(pos.x, floor, pos.z);
        _v2.setScalar(sc);
        _m4.compose(_v1, _q1, _v2);
        bTrunks.setMatrixAt(bCount, _m4);
        bCanopies.setMatrixAt(bCount, _m4);
        bCanopies.setColorAt(bCount, _color.setHex(stage.isNightStorm ? 0x2dd4bf : 0x3f8f29));
        bCount++;
      } else if (kind === 1) {
        const sc = 0.95 + (pos.i % 4) * 0.2;
        _v1.set(pos.x, floor, pos.z);
        _v2.setScalar(sc);
        _m4.compose(_v1, _q1, _v2);
        aTrunks.setMatrixAt(aCount, _m4);
        aCanopies.setMatrixAt(aCount, _m4);
        aCanopies.setColorAt(aCount, _color.setHex(stage.isNightStorm ? 0xfacc15 : 0x65a30d));
        aCount++;
      } else {
        const sc = 0.65 + (pos.i % 4) * 0.18;
        _v1.set(pos.x, floor, pos.z);
        _v2.set(sc * 1.5, sc * 0.65, sc * 1.4);
        _m4.compose(_v1, _q1, _v2);
        kopjes.setMatrixAt(kCount++, _m4);
      }
    });
    bTrunks.count = bCount;
    bCanopies.count = bCount;
    aTrunks.count = aCount;
    aCanopies.count = aCount;
    kopjes.count = kCount;

    for (let r = 0; r < 10; r++) {
      const p = trackPts[Math.floor((r / 10) * TRACK_SAMPLES)];
      _v1.set(p.x + 15, p.y + 22, p.z - 10);
      _q1.setFromEuler(new THREE.Euler(0.25, 0, -0.45));
      _v2.set(1, 1, 1);
      _m4.compose(_v1, _q1, _v2);
      rays.setMatrixAt(r, _m4);
    }

    [bTrunks, bCanopies, aTrunks, aCanopies, kopjes, rays].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      stageGroup.add(m);
    });
  } else if (stage.theme === 'kilimanjaro') {
    const peakSrc = getModelSubmesh('obsidian_spire', 'basalt');
    const cryRockSrc = getModelSubmesh('crystal_cluster', 'rock_base');
    const crySrc = getModelSubmesh('crystal_cluster', 'crystal');
    const icePbr = pbrSets.ice;

    const snowMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      map: icePbr?.albedo ? getRepeatedTex(icePbr.albedo, 1, 2) : null,
      normalMap: icePbr?.normal ? getRepeatedTex(icePbr.normal, 1, 2) : null,
      roughness: 0.48,
      metalness: 0.14,
    });
    const cryBaseMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      map: stPbr?.albedo || null,
      normalMap: stPbr?.normal || null,
      roughness: 0.78,
      metalness: 0.1,
    });
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: 0x7dd3fc,
      emissive: 0x0369a1,
      emissiveIntensity: 0.35,
      roughness: 0.08,
      metalness: 0.15,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.86,
    });
    const fireMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    stageMaterials.push(snowMat, cryBaseMat, crystalMat, fireMat);

    const peaks = new THREE.InstancedMesh(
      peakSrc || applyVerticalVertexAO(new THREE.ConeGeometry(9.5, 28, 12), -14, 14),
      snowMat,
      count
    );
    const cryRocks = new THREE.InstancedMesh(
      cryRockSrc || new THREE.DodecahedronGeometry(1.8, 1),
      cryBaseMat,
      count
    );
    const crystals = new THREE.InstancedMesh(
      crySrc || new THREE.CylinderGeometry(0.18, 1.35, 9.5, 6),
      crystalMat,
      count
    );
    const fires = new THREE.InstancedMesh(new THREE.SphereGeometry(0.95, 10, 8), fireMat, Math.ceil(count / 3));

    if (peakSrc) peaks.userData.sharedGeo = true;
    if (cryRockSrc) cryRocks.userData.sharedGeo = true;
    if (crySrc) crystals.userData.sharedGeo = true;

    let pkIdx = 0;
    let cIdx = 0;
    let fIdx = 0;
    positions.forEach((pos) => {
      _q1.setFromAxisAngle(_up, (pos.i * 0.9) % (Math.PI * 2));
      if (pos.i % 2 === 0) {
        const sc = 1.6 + (pos.i % 4) * 0.4;
        _v1.set(pos.x, pos.y - 7.5, pos.z);
        _v2.set(sc * 1.4, sc * 1.8, sc * 1.4);
        _m4.compose(_v1, _q1, _v2);
        peaks.setMatrixAt(pkIdx++, _m4);
      } else {
        const sc = 1.0 + (pos.i % 4) * 0.35;
        _v1.set(pos.x, pos.y - 2.2, pos.z);
        _v2.set(sc, sc * 1.25, sc);
        _m4.compose(_v1, _q1, _v2);
        cryRocks.setMatrixAt(cIdx, _m4);
        crystals.setMatrixAt(cIdx, _m4);
        cIdx++;

        if (fIdx < fires.count && pos.i % 3 === 1) {
          _v1.set(pos.x, pos.y + 1.5, pos.z);
          _v2.setScalar(1);
          _m4.compose(_v1, _q1, _v2);
          fires.setMatrixAt(fIdx++, _m4);
        }
      }
    });
    peaks.count = pkIdx;
    cryRocks.count = cIdx;
    crystals.count = cIdx;
    fires.count = fIdx;
    [peaks, cryRocks, crystals, fires].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      stageGroup.add(m);
    });
  } else if (stage.theme === 'victoria') {
    const cliffRockSrc = getModelSubmesh('waterfall_cliff', 'rock');
    const mossSrc = getModelSubmesh('waterfall_cliff', 'moss_ledge');
    const cliffMat = new THREE.MeshStandardMaterial({
      color: 0x52525b,
      map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 1, 2) : null,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 1, 2) : null,
      roughness: 0.8,
      metalness: 0.14,
    });
    const mossMat = makeFoliageMat(extraMaps.foliage_fern);
    const fallGeo = new THREE.PlaneGeometry(11, 28);
    const fallMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: {
        uMap: { value: waterfallTex },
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
          vec3 c1 = texture2D(uMap, vUv * vec2(1.0, 2.0) + vec2(0.0, uTime * 1.15)).rgb;
          vec3 c2 = texture2D(uMap, vUv * vec2(1.6, 3.0) + vec2(0.15, uTime * 0.72)).rgb;
          float feather = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.88, vUv.y);
          vec3 foam = mix(c1 * 0.6 + c2 * 0.4, vec3(0.85, 0.99, 0.97), 0.25);
          gl_FragColor = vec4(foam, 0.88 * feather);
        }
      `,
    });
    stageMaterials.push(cliffMat, fallMat);

    const cliffs = new THREE.InstancedMesh(
      cliffRockSrc || applyVerticalVertexAO(new THREE.CylinderGeometry(3.8, 5.6, 30, 6), -15, 15),
      cliffMat,
      count
    );
    const moss = new THREE.InstancedMesh(
      mossSrc || new THREE.CylinderGeometry(4.2, 4.4, 0.6, 10),
      mossMat,
      count
    );
    const falls = new THREE.InstancedMesh(fallGeo, fallMat, Math.ceil(count / 3));
    if (cliffRockSrc) cliffs.userData.sharedGeo = true;
    if (mossSrc) moss.userData.sharedGeo = true;

    let wfIdx = 0;
    positions.forEach((pos, idx) => {
      _q1.setFromAxisAngle(_up, (pos.i * 0.8) % (Math.PI * 2));
      const sc = 1.65 + (pos.i % 4) * 0.35;
      _v1.set(pos.x, -15, pos.z);
      _v2.set(sc, sc * 1.4, sc);
      _m4.compose(_v1, _q1, _v2);
      cliffs.setMatrixAt(idx, _m4);
      moss.setMatrixAt(idx, _m4);

      if (pos.i % 3 === 0 && wfIdx < falls.count) {
        const lookAng = Math.atan2(75 - pos.x, -pos.z);
        _q2.setFromAxisAngle(_up, lookAng);
        _v1.set(pos.x, -1, pos.z);
        _v2.set(1, 1, 1);
        _m4.compose(_v1, _q2, _v2);
        falls.setMatrixAt(wfIdx++, _m4);
      }
    });
    falls.count = wfIdx;
    [cliffs, moss, falls].forEach((m) => {
      m.instanceMatrix.needsUpdate = true;
      stageGroup.add(m);
    });

    const bridgeSamples = [45, 165, 285];
    const cableGeo = new THREE.TorusGeometry(hw + 4.5, 0.22, 8, 28, Math.PI);
    const cableInst = new THREE.InstancedMesh(cableGeo, cyanGlowMat, bridgeSamples.length);
    bridgeSamples.forEach((sIdx, k) => {
      const p = trackPts[sIdx];
      const t = trackTangents[sIdx];
      const b = trackBinormals[sIdx];
      const n = trackNormals[sIdx];
      _m4.makeBasis(b, n, t);
      _q1.setFromRotationMatrix(_m4);
      _v1.copy(p).addScaledVector(n, 0.5);
      _v2.set(1, 1.35, 1);
      _m4.compose(_v1, _q1, _v2);
      cableInst.setMatrixAt(k, _m4);
    });
    cableInst.instanceMatrix.needsUpdate = true;
    stageGroup.add(cableInst);
  } else {
    // Stage 5: Caldera — sculpted obsidian_spire.glb + glowing magma veins
    const basaltSrc = getModelSubmesh('obsidian_spire', 'basalt');
    const veinSrc = getModelSubmesh('obsidian_spire', 'magma_vein');
    const spireMat = new THREE.MeshStandardMaterial({
      color: 0x1e172a,
      map: volPbr?.albedo ? getRepeatedTex(volPbr.albedo, 1, 2) : null,
      normalMap: volPbr?.normal ? getRepeatedTex(volPbr.normal, 1, 2) : null,
      roughnessMap: volPbr?.roughness ? getRepeatedTex(volPbr.roughness, 1, 2) : null,
      roughness: 0.26,
      metalness: 0.52,
    });
    const seamMat = new THREE.MeshStandardMaterial({
      color: 0xff6b1a,
      emissive: 0xff5500,
      emissiveIntensity: stage.isNightStorm ? 2.2 : 1.55,
      roughness: 0.2,
    });
    stageMaterials.push(spireMat, seamMat);

    const spires = new THREE.InstancedMesh(
      basaltSrc || applyVerticalVertexAO(new THREE.ConeGeometry(4.2, 26, 7), -13, 13),
      spireMat,
      count
    );
    const seams = new THREE.InstancedMesh(
      veinSrc || new THREE.ConeGeometry(1.6, 12, 5),
      seamMat,
      count
    );
    if (basaltSrc) spires.userData.sharedGeo = true;
    if (veinSrc) seams.userData.sharedGeo = true;

    positions.forEach((pos, idx) => {
      _q1.setFromAxisAngle(_up, (pos.i * 1.3) % (Math.PI * 2));
      const sc = 1.45 + (pos.i % 5) * 0.35;
      _v1.set(pos.x, -8.5, pos.z);
      _v2.set(sc, sc * 1.5, sc);
      _m4.compose(_v1, _q1, _v2);
      spires.setMatrixAt(idx, _m4);
      seams.setMatrixAt(idx, _m4);
    });
    spires.instanceMatrix.needsUpdate = true;
    seams.instanceMatrix.needsUpdate = true;
    stageGroup.add(spires, seams);

    for (const sIdx of [62, 196, 300]) {
      const p = trackPts[sIdx];
      const pl = new THREE.PointLight(0xff6b1a, stage.isNightStorm ? 88 : 55, 125, 1.5);
      pl.position.set(p.x, p.y - 3.5, p.z);
      stageGroup.add(pl);
    }
  }

  // Smooth Atmospheric Biome Particle System
  const isNight = Boolean(stage.isNightStorm);
  const isSnow = stage.theme === 'kilimanjaro';
  const isRain = isNight && stage.theme === 'victoria';
  const isAsh = isNight && stage.theme === 'caldera';
  const isFireflies = isNight && stage.theme === 'serengeti';
  const isMist = stage.theme === 'victoria' && !isRain;
  const moteCount = isNight && (isSnow || isRain) ? 150 : 110;
  const moteColor = isSnow
    ? 0xffffff
    : isRain
    ? 0xbae6fd
    : isMist
    ? 0xccfbf1
    : isFireflies
    ? 0x5eead4
    : isAsh
    ? 0xfdba74
    : stage.theme === 'caldera'
    ? 0xff7b29
    : isNight && stage.theme === 'meroe'
    ? 0xfde047
    : 0xfcd34d;
  const moteMat = new THREE.MeshBasicMaterial({
    color: moteColor,
    transparent: true,
    opacity: isMist ? 0.42 : isRain ? 0.68 : 0.78,
    blending: isMist ? THREE.NormalBlending : THREE.AdditiveBlending,
    depthWrite: false,
  });
  stageMaterials.push(moteMat);
  const motes = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(isMist ? 0.72 : isRain ? 0.16 : 0.34, 1),
    moteMat,
    moteCount
  );
  const moteMeta = [];
  const fallsDown = isSnow || isRain || isAsh;
  for (let i = 0; i < moteCount; i++) {
    const p = trackPts[(i * 3) % TRACK_SAMPLES];
    moteMeta.push({
      x: p.x + (Math.random() - 0.5) * 48,
      y: p.y + Math.random() * 18,
      z: p.z + (Math.random() - 0.5) * 48,
      baseY: p.y - 2,
      vy: isRain
        ? -(16.0 + Math.random() * 6.0)
        : isSnow
        ? -(isNight ? 4.2 + Math.random() * 3.2 : 1.5 + Math.random() * 2.0)
        : isAsh
        ? -(1.4 + Math.random() * 1.6)
        : isFireflies
        ? 0.45 + Math.random() * 0.7
        : 1.3 + Math.random() * 2.2,
      phase: Math.random() * Math.PI * 2,
    });
  }
  motes.userData.meta = moteMeta;
  motes.userData.isSnow = fallsDown;
  motes.userData.isRain = isRain;
  motes.userData.isBlizzard = isNight && isSnow;
  waterfallParticles = motes;
  stageGroup.add(motes);
}

// ---------------------------------------------------------------------------
// World-Density Pass: Trackside Micro-Clutter, City Blocks, Monorails,
// Biome Clusters, Road Studs, Horizon Skylines & Batched Contact Shadows
// ---------------------------------------------------------------------------
function buildTracksideClutterAndSkylines(stage, hw) {
  const stPbr = pbrSets.stone_relief;
  const gldPbr = pbrSets.gold_metal;
  const volPbr = pbrSets.volcanic;
  const shadowEntries = [];

  const registerShadow = (x, y, z, sx, sz = sx, yaw = 0) => {
    shadowEntries.push({ x, y: y + 0.03, z, sx, sz, yaw });
  };

  // Helper to place an array of transforms into an InstancedMesh safely
  const makeInstanced = (geo, mat, matrices, isShared = false, castShad = false, recShad = true) => {
    if (!geo || !matrices || matrices.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      mesh.setMatrixAt(i, matrices[i]);
    }
    mesh.count = matrices.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShad;
    mesh.receiveShadow = recShad;
    if (isShared) mesh.userData.sharedGeo = true;
    stageGroup.add(mesh);
    return mesh;
  };

  const buildTransform = (x, y, z, yaw, sx = 1, sy = sx, sz = sx) => {
    const m = new THREE.Matrix4();
    _v1.set(x, y, z);
    _q1.setFromAxisAngle(_up, yaw);
    _v2.set(sx, sy, sz);
    m.compose(_v1, _q1, _v2);
    return m;
  };

  // 1. Recessed Glowing Road-Stud Reflectors (Cat's Eyes along curve edges, 1 draw call)
  const studMats = [];
  const studStep = 5;
  for (let i = 0; i < TRACK_SAMPLES; i += studStep) {
    const p = trackPts[i];
    const b = trackBinormals[i];
    const n = trackNormals[i];
    const t = trackTangents[i];
    const yaw = Math.atan2(t.x, t.z);
    for (const side of [-1, 1]) {
      const sx = p.x + b.x * side * (hw - 0.35) + n.x * 0.05;
      const sy = p.y + b.y * side * (hw - 0.35) + n.y * 0.05;
      const sz = p.z + b.z * side * (hw - 0.35) + n.z * 0.05;
      studMats.push(buildTransform(sx, sy, sz, yaw, 1, 1, 1));
    }
  }
  const studGeo = new THREE.BoxGeometry(0.28, 0.08, 0.42);
  const studMat = new THREE.MeshBasicMaterial({
    color: stage.theme === 'kilimanjaro' || stage.theme === 'victoria' ? 0x38bdf8 : 0xf5c542,
  });
  stageMaterials.push(studMat);
  makeInstanced(studGeo, studMat, studMats, false, false, false);

  // 2. Trackside Pit-Lane & Street-Level Micro-Clutter (pit_clutter_pack.glb — 4 draw calls)
  const bollardGeo = getModelSubmesh('pit_clutter_pack', 'bollard');
  const cratesGeo = getModelSubmesh('pit_clutter_pack', 'crates');
  const planterGeo = getModelSubmesh('pit_clutter_pack', 'planter');
  const chevronGeo = getModelSubmesh('pit_clutter_pack', 'chevron');

  const bollardTransforms = [];
  const crateTransforms = [];
  const planterTransforms = [];
  const chevronTransforms = [];

  for (let i = 0; i < TRACK_SAMPLES; i += 4) {
    const p = trackPts[i];
    const b = trackBinormals[i];
    const t = trackTangents[i];
    const yaw = Math.atan2(t.x, t.z);
    const inPitZone = i >= TRACK_SAMPLES - 28 || i <= 22;
    const rollMag = Math.abs(trackRolls[i] || 0);

    for (const side of [-1, 1]) {
      const edgeDist = hw + 2.35;
      const wx = p.x + b.x * side * edgeDist;
      const wy = p.y + b.y * side * edgeDist;
      const wz = p.z + b.z * side * edgeDist;
      const faceInYaw = yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);

      if (inPitZone) {
        if (i % 8 === 0) {
          bollardTransforms.push(buildTransform(wx, wy, wz, yaw, 1.0));
          registerShadow(wx, wy, wz, 3.6, 1.4, yaw);
        } else {
          const cx = p.x + b.x * side * (hw + 4.4);
          const cz = p.z + b.z * side * (hw + 4.4);
          if (isClearOfTrack(cx, cz, hw + 2.6)) {
            crateTransforms.push(buildTransform(cx, wy, cz, faceInYaw, 1.05));
            registerShadow(cx, wy, cz, 4.4, 2.4, faceInYaw);
          }
        }
      } else if (rollMag > 0.075 && Math.sign(trackRolls[i]) === -side && i % 8 === 0) {
        // Outer curve apex: reflective turn chevron gantry
        const gx = p.x + b.x * side * (hw + 2.6);
        const gz = p.z + b.z * side * (hw + 2.6);
        if (isClearOfTrack(gx, gz, hw + 1.8)) {
          chevronTransforms.push(buildTransform(gx, wy, gz, yaw + Math.PI, 1.15));
          registerShadow(gx, wy, gz, 3.2, 1.3, yaw);
        }
      } else if (i % 16 === 0) {
        // Concrete palm/fern jersey planters along straightaways
        const px = p.x + b.x * side * (hw + 2.8);
        const pz = p.z + b.z * side * (hw + 2.8);
        if (isClearOfTrack(px, pz, hw + 2.0)) {
          planterTransforms.push(buildTransform(px, wy, pz, yaw, 1.05));
          registerShadow(px, wy, pz, 3.0, 1.8, yaw);
        }
      } else if (i % 20 === 4 && side === 1) {
        const bx = p.x + b.x * side * (hw + 3.4);
        const bz = p.z + b.z * side * (hw + 3.4);
        if (isClearOfTrack(bx, bz, hw + 2.2)) {
          bollardTransforms.push(buildTransform(bx, wy, bz, yaw, 0.95));
          registerShadow(bx, wy, bz, 3.2, 1.3, yaw);
        }
      }
    }
  }

  const hazardMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: extraMaps.hazard_chevron || hazardStripeTex,
    roughness: 0.42,
    metalness: 0.22,
    vertexColors: Boolean(bollardGeo),
  });
  const crateMat = new THREE.MeshStandardMaterial({
    color: 0x64748b,
    map: gldPbr?.albedo ? getRepeatedTex(gldPbr.albedo, 1, 1) : null,
    normalMap: gldPbr?.normal ? getRepeatedTex(gldPbr.normal, 1, 1) : null,
    roughness: 0.48,
    metalness: 0.42,
    vertexColors: Boolean(cratesGeo),
  });
  const planterMat = new THREE.MeshStandardMaterial({
    color: stage.theme === 'kilimanjaro' ? 0x64748b : 0x2d7a47,
    map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 1, 1) : null,
    normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 1, 1) : null,
    roughness: 0.78,
    metalness: 0.08,
    vertexColors: Boolean(planterGeo),
  });
  const chevronMat = new THREE.MeshStandardMaterial({
    color: 0xffd564,
    map: extraMaps.hazard_chevron || hazardStripeTex,
    emissive: 0xf59e0b,
    emissiveIntensity: stage.isNightStorm ? 1.1 : 0.48,
    roughness: 0.28,
    metalness: 0.35,
    vertexColors: Boolean(chevronGeo),
  });
  stageMaterials.push(hazardMat, crateMat, planterMat, chevronMat);

  makeInstanced(bollardGeo, hazardMat, bollardTransforms, true, false, true);
  makeInstanced(cratesGeo, crateMat, crateTransforms, true, false, true);
  makeInstanced(planterGeo, planterMat, planterTransforms, true, false, true);
  makeInstanced(chevronGeo, chevronMat, chevronTransforms, true, false, true);

  // 3. Multi-Tiered Afrofuturist City Skyscrapers, Commercial Blocks & Twin Sky-Bridge Towers
  //    (Replaces all plain box buildings with 4 hero .glb archetypes + 1024px curtain-wall PBR)
  const cityStructMat = new THREE.MeshStandardMaterial({
    color: stage.theme === 'meroe' ? 0x3b3348 : 0x475569,
    map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 2, 3) : null,
    normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 2, 3) : null,
    roughnessMap: stPbr?.roughness ? getRepeatedTex(stPbr.roughness, 2, 3) : null,
    roughness: 0.84,
    metalness: 0.14,
    vertexColors: true,
  });
  const cityGlassMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    map: extraMaps.facade_albedo || null,
    normalMap: extraMaps.facade_normal || null,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: extraMaps.facade_roughness || null,
    roughness: extraMaps.facade_roughness ? 0.96 : 0.22,
    metalness: 0.58,
    emissive: new THREE.Color(stage.isNightStorm ? 0xffe2a8 : 0xfff0cc),
    emissiveMap: extraMaps.facade_emissive || extraMaps.building_windows || null,
    emissiveIntensity: stage.isNightStorm ? 1.55 : 0.82,
  });
  const cityGoldMat = new THREE.MeshStandardMaterial({
    color: 0xd4a448,
    map: gldPbr?.albedo ? getRepeatedTex(gldPbr.albedo, 1, 2) : null,
    normalMap: gldPbr?.normal ? getRepeatedTex(gldPbr.normal, 1, 2) : null,
    roughness: 0.26,
    metalness: 0.84,
    vertexColors: true,
  });
  const cityEmissiveMat = new THREE.MeshBasicMaterial({
    color: stage.theme === 'kilimanjaro' ? 0x38bdf8 : stage.theme === 'victoria' ? 0x2dd4bf : 0xf5c542,
  });
  stageMaterials.push(cityStructMat, cityGlassMat, cityGoldMat, cityEmissiveMat);

  const spireMats = [];
  const cantMats = [];
  const storeMats = [];
  const cityStep = stage.theme === 'meroe' ? 10 : 42;
  let bSlot = 0;
  for (let i = 0; i < TRACK_SAMPLES; i += cityStep) {
    const p = trackPts[i];
    const b = trackBinormals[i];
    const t = trackTangents[i];
    const trackYaw = Math.atan2(t.x, t.z);
    const sides = stage.theme === 'meroe' ? [-1, 1] : [i % 84 === 0 ? 1 : -1];
    for (const side of sides) {
      const dist = hw + (stage.theme === 'meroe' ? 17.5 + (bSlot % 3) * 5.8 : 25.0);
      const cx = p.x + b.x * side * dist;
      const cz = p.z + b.z * side * dist;
      if (!isClearOfTrack(cx, cz, hw + 12.0)) continue;
      const sy = 0.88 + ((i * 17) % 9) * 0.065;
      const sxz = 0.94 + ((i * 13) % 5) * 0.06;
      const faceYaw = trackYaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      const baseY = stage.theme === 'meroe' ? -5.0 : p.y - 6.2;
      const tm = buildTransform(cx, baseY, cz, faceYaw, sxz, sy, sxz);
      const archIdx = bSlot % 3;
      if (archIdx === 0) {
        storeMats.push(tm);
        registerShadow(cx, baseY, cz, 20.5 * sxz, 16.0 * sxz, faceYaw);
      } else if (archIdx === 1) {
        cantMats.push(tm);
        registerShadow(cx, baseY, cz, 19.0 * sxz, 17.5 * sxz, faceYaw);
      } else {
        spireMats.push(tm);
        registerShadow(cx, baseY, cz, 19.5 * sxz, 19.5 * sxz, faceYaw);
      }
      bSlot++;
    }
  }

  const placeCityArchetype = (modelName, transforms) => {
    if (!transforms || transforms.length === 0) return;
    makeInstanced(getModelSubmesh(modelName, 'structure'), cityStructMat, transforms, true, false, true);
    makeInstanced(getModelSubmesh(modelName, 'glass_facade'), cityGlassMat, transforms, true, false, false);
    makeInstanced(getModelSubmesh(modelName, 'gold_trim'), cityGoldMat, transforms, true, false, true);
    makeInstanced(getModelSubmesh(modelName, 'emissive_accents'), cityEmissiveMat, transforms, true, false, false);
  };
  placeCityArchetype('city_block_storefront', storeMats);
  placeCityArchetype('city_tower_cantilever', cantMats);
  placeCityArchetype('city_tower_spire', spireMats);

  // Twin Sky-Bridge Towers straddling dramatic track straightaways
  if (stage.theme === 'meroe') {
    const twinMats = [];
    for (const f of [0.04, 0.48, 0.78]) {
      const idx = Math.floor(f * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[idx];
      const t = trackTangents[idx];
      const yaw = Math.atan2(t.x, t.z);
      twinMats.push(buildTransform(p.x, p.y - 5.0, p.z, yaw, 1.0));
    }
    placeCityArchetype('city_twin_bridge', twinMats);
  }

  // 4. Elevated Monorail & Twin-Pylon Suspension Bridges (monorail_bridge.glb — 2 draw calls)
  const monoStructGeo = getModelSubmesh('monorail_bridge', 'structure');
  const monoGlowGeo = getModelSubmesh('monorail_bridge', 'rail_glow');
  if (monoStructGeo && monoGlowGeo) {
    const bridgeFractions = stage.theme === 'meroe' ? [0.11, 0.34, 0.61, 0.84] : [0.22, 0.76];
    const bridgeTransforms = [];
    for (const f of bridgeFractions) {
      const idx = Math.floor(f * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[idx];
      const t = trackTangents[idx];
      const yaw = Math.atan2(t.x, t.z);
      bridgeTransforms.push(buildTransform(p.x, p.y - 4.5, p.z, yaw, 1.08));
    }
    const monoStructMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 2, 2) : null,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 2, 2) : null,
      roughness: 0.42,
      metalness: 0.52,
      vertexColors: true,
    });
    const monoGlowMat = new THREE.MeshBasicMaterial({
      color: stage.theme === 'caldera' ? 0xf97316 : 0x38bdf8,
    });
    stageMaterials.push(monoStructMat, monoGlowMat);
    makeInstanced(monoStructGeo, monoStructMat, bridgeTransforms, true, false, true);
    makeInstanced(monoGlowGeo, monoGlowMat, bridgeTransforms, true, false, false);
  }

  // 5. Biome-Specific Clutter Clusters (2 draw calls per non-Meroë biome)
  const biomeClusterTransforms = [];
  for (let i = 0; i < TRACK_SAMPLES; i += 18) {
    const p = trackPts[i];
    const b = trackBinormals[i];
    const t = trackTangents[i];
    const yaw = Math.atan2(t.x, t.z);
    const side = (i / 18) % 2 === 0 ? 1 : -1;
    const dist = hw + 9.5 + ((i * 7) % 8);
    const bx = p.x + b.x * side * dist;
    const bz = p.z + b.z * side * dist;
    if (!isClearOfTrack(bx, bz, hw + 5.8)) continue;
    const baseY = stage.theme === 'victoria' ? p.y - 1.2 : stage.theme === 'kilimanjaro' ? p.y - 2.2 : p.y - 2.8;
    const faceYaw = yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
    biomeClusterTransforms.push(buildTransform(bx, baseY, bz, faceYaw, 1.15));
    registerShadow(bx, baseY, bz, 8.4, 6.2, faceYaw);
  }

  if (stage.theme === 'serengeti') {
    const ruinStoneGeo = getModelSubmesh('serengeti_ruins', 'stone');
    const ruinCanopyGeo = getModelSubmesh('serengeti_ruins', 'canopy');
    const ruinStoneMat = new THREE.MeshStandardMaterial({
      color: 0xd6a66c,
      map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 1, 1) : null,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 1, 1) : null,
      roughness: 0.84,
      metalness: 0.06,
      vertexColors: true,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0xd97706,
      roughness: 0.88,
      metalness: 0.02,
      vertexColors: true,
    });
    stageMaterials.push(ruinStoneMat, canopyMat);
    makeInstanced(ruinStoneGeo, ruinStoneMat, biomeClusterTransforms, true);
    makeInstanced(ruinCanopyGeo, canopyMat, biomeClusterTransforms, true);
  } else if (stage.theme === 'kilimanjaro') {
    const statGeo = getModelSubmesh('alpine_station', 'station');
    const fenceGeo = getModelSubmesh('alpine_station', 'fence');
    const statMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.36,
      metalness: 0.45,
      vertexColors: true,
    });
    const fenceMat = new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.65,
      metalness: 0.15,
      vertexColors: true,
    });
    stageMaterials.push(statMat, fenceMat);
    makeInstanced(statGeo, statMat, biomeClusterTransforms, true);
    makeInstanced(fenceGeo, fenceMat, biomeClusterTransforms, true);
  } else if (stage.theme === 'victoria') {
    const woodGeo = getModelSubmesh('victoria_walkway', 'wood');
    const mossGeo = getModelSubmesh('victoria_walkway', 'moss_rock');
    const woodMat = new THREE.MeshStandardMaterial({
      color: 0x7c4a26,
      map: pbrSets.bark?.albedo ? getRepeatedTex(pbrSets.bark.albedo, 1, 1) : null,
      normalMap: pbrSets.bark?.normal ? getRepeatedTex(pbrSets.bark.normal, 1, 1) : null,
      roughness: 0.62,
      metalness: 0.05,
      vertexColors: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: 0x2f6b48,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 1, 1) : null,
      roughness: 0.28,
      metalness: 0.12,
      vertexColors: true,
    });
    stageMaterials.push(woodMat, mossMat);
    makeInstanced(woodGeo, woodMat, biomeClusterTransforms, true);
    makeInstanced(mossGeo, mossMat, biomeClusterTransforms, true);
  } else if (stage.theme === 'caldera') {
    const rigGeo = getModelSubmesh('caldera_rig', 'rig');
    const heatGeo = getModelSubmesh('caldera_rig', 'heat_glow');
    const rigMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      map: volPbr?.albedo ? getRepeatedTex(volPbr.albedo, 1, 1) : null,
      normalMap: volPbr?.normal ? getRepeatedTex(volPbr.normal, 1, 1) : null,
      roughness: 0.52,
      metalness: 0.58,
      vertexColors: true,
    });
    const heatMat = new THREE.MeshBasicMaterial({ color: 0xf97316 });
    stageMaterials.push(rigMat, heatMat);
    makeInstanced(rigGeo, rigMat, biomeClusterTransforms, true);
    makeInstanced(heatGeo, heatMat, biomeClusterTransforms, true, false, false);
  }

  // 6. Distant Layered Atmospheric Skyline Megastructures / Mountain Silhouette Ring (Zero BoxGeometry!)
  const horizonTransforms = [];
  const horizonCount = stage.theme === 'meroe' ? 32 : 44;
  for (let i = 0; i < horizonCount; i++) {
    const ang = (i / horizonCount) * Math.PI * 2;
    const rad = 285 + (i % 4) * 38;
    const hx = 75 + Math.cos(ang) * rad;
    const hz = Math.sin(ang) * rad;
    if (stage.theme === 'meroe') {
      const sc = 1.15 + (i % 4) * 0.35;
      horizonTransforms.push(buildTransform(hx, -10, hz, ang + (i % 3) * 0.4, sc, sc * (0.9 + (i % 3) * 0.28), sc));
    } else {
      const hScaleY = 55 + (i % 4) * 32;
      const hScaleXZ = 46 + (i % 3) * 18;
      horizonTransforms.push(buildTransform(hx, hScaleY * 0.42 - 12, hz, ang, hScaleXZ, hScaleY, hScaleXZ));
    }
  }
  const distantSilGeo = getModelSubmesh('city_skyline_distant', 'silhouette');
  const distantLightsGeo = getModelSubmesh('city_skyline_distant', 'light_strips');
  if (stage.theme === 'meroe' && distantSilGeo && distantLightsGeo) {
    const skySilMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(stage.fogColor).lerp(_color.setHex(0x28233d), 0.55),
      roughness: 0.72,
      metalness: 0.28,
      vertexColors: true,
    });
    const skyLightMat = new THREE.MeshBasicMaterial({
      color: stage.isNightStorm ? 0x38bdf8 : 0xf5c542,
    });
    stageMaterials.push(skySilMat, skyLightMat);
    makeInstanced(distantSilGeo, skySilMat, horizonTransforms, true, false, false);
    makeInstanced(distantLightsGeo, skyLightMat, horizonTransforms, true, false, false);
  } else {
    const horizonGeo = new THREE.ConeGeometry(0.95, 1.0, 5);
    const horizonMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(stage.fogColor).lerp(_color.setHex(0x475569), 0.45),
      roughness: 0.92,
      metalness: 0.08,
    });
    stageMaterials.push(horizonMat);
    makeInstanced(horizonGeo, horizonMat, horizonTransforms, false, false, false);
  }

  // 7. Single-Draw-Call Batched Radial AO Contact Shadows beneath all placed props
  const shadowMesh = createInstancedContactShadows(shadowEntries, 0.62);
  if (shadowMesh) {
    stageMaterials.push(shadowMesh.material);
    stageGroup.add(shadowMesh);
  }
}

// ---------------------------------------------------------------------------
// 8C. Astra-Beater Landmarks: Shattered Overgrown Arches, Cliffside Megacities,
// Dual-Layer Waterfalls, Mist Plumes, Oasis Water & Lush Canyon Framing
// ---------------------------------------------------------------------------
function buildMonumentalMegastructures(stage, hw) {
  const stPbr = pbrSets.stone_relief;
  const gldPbr = pbrSets.gold_metal;
  const theme = stage.theme;

  const makeInst = (geo, mat, matrices, shared = false, renderOrd = 0) => {
    if (!geo || !matrices || matrices.length === 0) return null;
    const m = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) m.setMatrixAt(i, matrices[i]);
    m.count = matrices.length;
    m.instanceMatrix.needsUpdate = true;
    if (shared) m.userData.sharedGeo = true;
    if (renderOrd) m.renderOrder = renderOrd;
    stageGroup.add(m);
    return m;
  };

  const makeMat4 = (x, y, z, yaw, sx = 1, sy = sx, sz = sx) => {
    const m = new THREE.Matrix4();
    _v1.set(x, y, z);
    _q1.setFromAxisAngle(_up, yaw);
    _v2.set(sx, sy, sz);
    m.compose(_v1, _q1, _v2);
    return m;
  };

  // 1. Shattered Overgrown Megalithic Arches straddling key track vistas (3 draw calls)
  const archStoneGeo = getModelSubmesh('shattered_arch', 'stone');
  const archMossGeo = getModelSubmesh('shattered_arch', 'moss_vines');
  const archKeyGeo = getModelSubmesh('shattered_arch', 'energy_keystone');
  if (archStoneGeo && archMossGeo && archKeyGeo) {
    const archFracs =
      theme === 'victoria' || theme === 'meroe' || theme === 'serengeti'
        ? [0.16, 0.42, 0.68, 0.89]
        : [0.28, 0.72];
    const archMatrices = [];
    const ledgeTreeMatrices = [];

    for (const f of archFracs) {
      const idx = Math.floor(f * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[idx];
      const t = trackTangents[idx];
      const b = trackBinormals[idx];
      const yaw = Math.atan2(t.x, t.z);
      const sc = 0.98 + (idx % 3) * 0.08;
      archMatrices.push(makeMat4(p.x, p.y - 4.8, p.z, yaw, sc));

      // Perched palm/baobab trees growing right along the upper shattered arch ledges
      for (const side of [-1, 1]) {
        const lx = p.x + b.x * side * (13.5 * sc);
        const lz = p.z + b.z * side * (13.5 * sc);
        ledgeTreeMatrices.push(makeMat4(lx, p.y + 13.5 * sc, lz, yaw + side, 0.58 * sc));
      }
    }

    const stoneMat = new THREE.MeshStandardMaterial({
      color: theme === 'kilimanjaro' ? 0xb8c4d4 : theme === 'caldera' ? 0x3b3342 : 0xb59572,
      map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 3, 3) : null,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 3, 3) : null,
      roughnessMap: stPbr?.roughness ? getRepeatedTex(stPbr.roughness, 3, 3) : null,
      roughness: 0.78,
      metalness: 0.08,
      vertexColors: true,
    });
    const mossMat = new THREE.MeshStandardMaterial({
      color: theme === 'kilimanjaro' ? 0xe2e8f0 : theme === 'caldera' ? 0x7c2d12 : 0x227a42,
      roughness: 0.82,
      metalness: 0.04,
      vertexColors: true,
    });
    const keyMat = new THREE.MeshStandardMaterial({
      color: 0xffdf73,
      emissive: new THREE.Color(theme === 'victoria' ? 0x2dd4bf : 0xf5c542),
      emissiveIntensity: stage.isNightStorm ? 1.85 : 1.15,
      roughness: 0.18,
      metalness: 0.85,
    });
    stageMaterials.push(stoneMat, mossMat, keyMat);
    makeInst(archStoneGeo, stoneMat, archMatrices, true);
    makeInst(archMossGeo, mossMat, archMatrices, true);
    makeInst(archKeyGeo, keyMat, archMatrices, true);

    const baobabCanopyGeo = getModelSubmesh('baobab_hero', 'canopy');
    if (baobabCanopyGeo && theme !== 'caldera') {
      const ledgeFoliageMat = new THREE.MeshStandardMaterial({
        color: theme === 'kilimanjaro' ? 0x94a3b8 : 0x22c55e,
        map: extraMaps.foliage_baobab || null,
        alphaTest: extraMaps.foliage_baobab ? 0.45 : 0,
        roughness: 0.74,
        side: THREE.DoubleSide,
      });
      stageMaterials.push(ledgeFoliageMat);
      makeInst(baobabCanopyGeo, ledgeFoliageMat, ledgeTreeMatrices, true);
    }
  }

  // 2. Cliffside Afrofuturist Megacities & Cascading Waterfalls (cliff_citadel.glb — 4+2 draw calls)
  const citCliffGeo = getModelSubmesh('cliff_citadel', 'cliff');
  const citTowerGeo = getModelSubmesh('cliff_citadel', 'towers');
  const citWinGeo = getModelSubmesh('cliff_citadel', 'windows');
  const citBridgeGeo = getModelSubmesh('cliff_citadel', 'gold_bridges');

  if (citCliffGeo && citTowerGeo && citWinGeo && citBridgeGeo) {
    const citMatrices = [];
    const fallMatrices = [];
    const mistMatrices = [];
    const citFracs = [0.08, 0.27, 0.51, 0.73, 0.91];

    for (let k = 0; k < citFracs.length; k++) {
      const idx = Math.floor(citFracs[k] * TRACK_SAMPLES) % TRACK_SAMPLES;
      const p = trackPts[idx];
      const b = trackBinormals[idx];
      const side = k % 2 === 0 ? 1 : -1;
      const dist = hw + 62 + (k % 3) * 18;
      const cx = p.x + b.x * side * dist;
      const cz = p.z + b.z * side * dist;
      if (!isClearOfTrack(cx, cz, hw + 28)) continue;

      const faceYaw = Math.atan2(p.x - cx, p.z - cz);
      const sc = 1.12 + (k % 3) * 0.22;
      const baseY = theme === 'victoria' ? p.y - 16 : -6.0;
      citMatrices.push(makeMat4(cx, baseY, cz, faceYaw, sc));

      // Cascading waterfall curtain pouring off the cliff face + billowing splash mist plume
      if (theme === 'victoria' || theme === 'meroe' || theme === 'serengeti') {
        const wfX = cx + Math.sin(faceYaw) * (13.2 * sc);
        const wfZ = cz + Math.cos(faceYaw) * (13.2 * sc);
        fallMatrices.push(makeMat4(wfX, baseY + 12.5 * sc, wfZ, faceYaw, 5.8 * sc, 24.0 * sc, 1));
        mistMatrices.push(makeMat4(wfX, baseY + 3.5, wfZ, faceYaw, 16.0 * sc, 9.5 * sc, 1));
      }
    }

    const cliffMat = new THREE.MeshStandardMaterial({
      color: theme === 'kilimanjaro' ? 0x94a3b8 : theme === 'caldera' ? 0x2a1f2d : 0x5c5346,
      map: stPbr?.albedo ? getRepeatedTex(stPbr.albedo, 3, 3) : null,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 3, 3) : null,
      roughness: 0.84,
      metalness: 0.06,
      vertexColors: true,
    });
    const towerMat = new THREE.MeshStandardMaterial({
      color: theme === 'caldera' ? 0x475569 : 0xd8c6a8,
      map: gldPbr?.albedo ? getRepeatedTex(gldPbr.albedo, 1, 2) : null,
      normalMap: gldPbr?.normal ? getRepeatedTex(gldPbr.normal, 1, 2) : null,
      roughness: 0.34,
      metalness: 0.48,
      vertexColors: true,
    });
    const winTex = extraMaps.building_windows || null;
    const citWinMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      map: winTex,
      emissive: new THREE.Color(stage.isNightStorm ? 0xffd580 : 0xffe4b5),
      emissiveMap: winTex,
      emissiveIntensity: stage.isNightStorm ? 1.5 : 0.78,
      roughness: 0.14,
      metalness: 0.72,
    });
    const bridgeMat = new THREE.MeshStandardMaterial({
      color: 0xf5c542,
      emissive: 0xb45309,
      emissiveIntensity: 0.45,
      roughness: 0.22,
      metalness: 0.9,
    });
    stageMaterials.push(cliffMat, towerMat, citWinMat, bridgeMat);

    makeInst(citCliffGeo, cliffMat, citMatrices, true);
    makeInst(citTowerGeo, towerMat, citMatrices, true);
    makeInst(citWinGeo, citWinMat, citMatrices, true);
    makeInst(citBridgeGeo, bridgeMat, citMatrices, true);

    if (fallMatrices.length > 0) {
      const fallGeo = new THREE.PlaneGeometry(1, 1);
      const fallMat = new THREE.MeshBasicMaterial({
        color: 0xdff9ff,
        map: waterfallTex,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mistGeo = new THREE.PlaneGeometry(1, 1);
      const mistMat = new THREE.MeshBasicMaterial({
        color: 0xe6f8ff,
        map: extraMaps.cloud_bank || null,
        transparent: true,
        opacity: 0.44,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      stageMaterials.push(fallMat, mistMat);
      makeInst(fallGeo, fallMat, fallMatrices, false, 3);
      makeInst(mistGeo, mistMat, mistMatrices, false, 4);
    }
  }

  // 3. Coastal / Oasis Sky-Reflecting Water Lagoon on Neo-Meroë & Serengeti (1 draw call)
  if (theme === 'meroe' || theme === 'serengeti') {
    const oasisMat = createSkyReflectingWaterMaterial(stage);
    stageMaterials.push(oasisMat);
    const oasisGeo = new THREE.PlaneGeometry(520, 520, 1, 1);
    oasisGeo.rotateX(-Math.PI / 2);
    const oasisMesh = new THREE.Mesh(oasisGeo, oasisMat);
    oasisMesh.position.set(theme === 'meroe' ? 95 : 110, -4.35, -35);
    stageGroup.add(oasisMesh);
  }

  // 4. Lush Foreground Canyon & Jungle Framing (Overhanging Palm/Fern Fronds & Mossy Boulders — 2 draw calls)
  if (theme === 'victoria' || theme === 'serengeti' || theme === 'meroe') {
    const frondGeo = createCrossedFoliageClumpGeo(3.6, 2.85);
    const frondMat = new THREE.MeshStandardMaterial({
      color: theme === 'victoria' ? 0x16a34a : 0x4d7c0f,
      map: extraMaps.foliage_fern || null,
      alphaTest: extraMaps.foliage_fern ? 0.42 : 0,
      roughness: 0.72,
      side: THREE.DoubleSide,
    });
    const boulderGeo = new THREE.DodecahedronGeometry(1.4, 1);
    const boulderMat = new THREE.MeshStandardMaterial({
      color: theme === 'victoria' ? 0x2f6b48 : 0x7c6a56,
      normalMap: stPbr?.normal ? getRepeatedTex(stPbr.normal, 1, 1) : null,
      roughness: theme === 'victoria' ? 0.28 : 0.78,
      metalness: 0.1,
    });
    stageMaterials.push(frondMat, boulderMat);

    const frondMats = [];
    const boulderMats = [];
    for (let i = 0; i < TRACK_SAMPLES; i += 6) {
      const p = trackPts[i];
      const b = trackBinormals[i];
      const side = (i / 6) % 2 === 0 ? 1 : -1;
      const dist = hw + 3.2 + (i % 5) * 0.9;
      const fx = p.x + b.x * side * dist;
      const fz = p.z + b.z * side * dist;
      if (!isClearOfTrack(fx, fz, hw + 2.2)) continue;
      const fy = p.y - 0.55;
      const sc = 0.9 + (i % 4) * 0.22;
      frondMats.push(makeMat4(fx, fy, fz, i * 0.9, sc));
      if (i % 12 === 0) {
        boulderMats.push(makeMat4(fx + b.x * side * 1.4, fy - 0.2, fz + b.z * side * 1.4, i * 1.3, sc * 0.95, sc * 0.65, sc * 0.9));
      }
    }
    makeInst(frondGeo, frondMat, frondMats, false);
    makeInst(boulderGeo, boulderMat, boulderMats, false);
  }

  // 5. Multi-Scale VR Set-Piece A: Claustrophobic High-Speed Solar Colonnade Compression Tunnel (2 draw calls)
  // Compresses space tightly around the player before bursting abruptly out into the 300m open vista!
  if (!stage.isTutorialStage) {
    const ribGeo = new THREE.TorusGeometry(hw + 1.15, 0.42, 6, 18, Math.PI);
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0x17132a,
      roughness: 0.42,
      metalness: 0.68,
    });
    const slatGeo = new THREE.TorusGeometry(hw + 0.86, 0.11, 6, 18, Math.PI);
    const slatMat = new THREE.MeshBasicMaterial({
      color: stage.isNightStorm ? 0x38bdf8 : 0xf5c542,
    });
    stageMaterials.push(ribMat, slatMat);

    const ribMats = [];
    const slatMats = [];
    const tunnelStartIdx = Math.floor(0.045 * TRACK_SAMPLES);
    const tunnelEndIdx = Math.floor(0.115 * TRACK_SAMPLES);
    for (let sIdx = tunnelStartIdx; sIdx <= tunnelEndIdx; sIdx += 2) {
      const idx = sIdx % TRACK_SAMPLES;
      if (trackArchSamples.has(idx)) continue;
      const p = trackPts[idx];
      _m4.makeBasis(trackBinormals[idx], trackNormals[idx], trackTangents[idx]);
      _q1.setFromRotationMatrix(_m4);
      _v2.set(1, 0.82, 1.35);
      const m = new THREE.Matrix4().compose(p, _q1, _v2);
      ribMats.push(m);
      if (sIdx % 4 === 0) slatMats.push(m);
    }
    makeInst(ribGeo, ribMat, ribMats, true);
    makeInst(slatGeo, slatMat, slatMats, false);

    // 6. Multi-Scale VR Set-Piece B: Colossal Overhead Solar Harvester Airship Flagship (3 meshes)
    solarHarvesterGroup = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({
      color: 0x18152b,
      roughness: 0.34,
      metalness: 0.78,
    });
    const sailMat = new THREE.MeshStandardMaterial({
      color: 0xf5c542,
      emissive: 0xb45309,
      emissiveIntensity: 0.48,
      roughness: 0.24,
      metalness: 0.82,
      side: THREE.DoubleSide,
    });
    const beaconCoreMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
    });
    stageMaterials.push(hullMat, sailMat, beaconCoreMat);

    const keelGeo = new THREE.OctahedronGeometry(18, 1);
    keelGeo.scale(0.85, 0.48, 4.2);
    const keelMesh = new THREE.Mesh(keelGeo, hullMat);

    const sailWingGeo = new THREE.BoxGeometry(118, 1.1, 22);
    const sailWing = new THREE.Mesh(sailWingGeo, sailMat);
    sailWing.position.set(0, 3.5, -4);

    const engineCoreGeo = new THREE.CylinderGeometry(4.2, 6.4, 24, 10);
    engineCoreGeo.rotateX(Math.PI / 2);
    const engineCore = new THREE.Mesh(engineCoreGeo, beaconCoreMat);
    engineCore.position.set(0, -1.2, 62);

    solarHarvesterGroup.add(keelMesh, sailWing, engineCore);
    solarHarvesterGroup.position.set(45, 114, -40);
    stageGroup.add(solarHarvesterGroup);
  }
}

export function updateStageAnimations(dt, nowMs) {
  updateCelestialVistaAnim(dt, worldState.player?.pos);
  boostPadTex.offset.y = (boostPadTex.offset.y - dt * 2.4) % 1;
  gliderRampTex.offset.y = (gliderRampTex.offset.y - dt * 2.8) % 1;
  holoGateTex.offset.x = (holoGateTex.offset.x + dt * 0.35) % 1;
  if (currentStage.theme === 'victoria') {
    waterfallTex.offset.y = (waterfallTex.offset.y + dt * 1.45) % 1;
  } else if (currentStage.theme === 'caldera') {
    magmaTex.offset.x = (magmaTex.offset.x + dt * 0.03) % 1;
    magmaTex.offset.y = (magmaTex.offset.y + dt * 0.02) % 1;
  }

  syncItemCubeInstances(nowMs);

  if (solarHarvesterGroup) {
    const orbitAngle = nowMs * 0.000095;
    const prevX = solarHarvesterGroup.position.x;
    const prevZ = solarHarvesterGroup.position.z;
    const nextX = Math.cos(orbitAngle) * 165 + 40;
    const nextZ = Math.sin(orbitAngle) * 145 - 20;
    solarHarvesterGroup.position.set(nextX, 114 + Math.sin(nowMs * 0.0006) * 2.5, nextZ);
    const dx = nextX - prevX;
    const dz = nextZ - prevZ;
    if (dx * dx + dz * dz > 0.000001) {
      solarHarvesterGroup.rotation.y = Math.atan2(-dx, -dz);
    }
    solarHarvesterGroup.rotation.z = 0.08;
  }

  if (solarCollectorRings) {
    for (let i = 0; i < solarCollectorRings.count; i++) {
      solarCollectorRings.getMatrixAt(i, _m4b);
      _m4b.decompose(_v1, _q1, _v2);
      _q2.setFromAxisAngle(_up, dt * 0.55);
      _q1.multiply(_q2);
      _m4.compose(_v1, _q1, _v2);
      solarCollectorRings.setMatrixAt(i, _m4);
    }
    solarCollectorRings.instanceMatrix.needsUpdate = true;
  }

  if (waterfallParticles) {
    const meta = waterfallParticles.userData.meta;
    const isSnow = waterfallParticles.userData.isSnow;
    const isRain = waterfallParticles.userData.isRain;
    const isBlizzard = waterfallParticles.userData.isBlizzard;
    const tNow = nowMs * 0.001;
    for (let i = 0; i < meta.length; i++) {
      const m = meta[i];
      m.y += m.vy * dt;
      if (isBlizzard) {
        m.x += Math.sin(tNow * 2.5 + m.phase) * 9.5 * dt;
      }
      if (isSnow) {
        if (m.y < m.baseY) m.y = m.baseY + 18;
      } else {
        if (m.y > m.baseY + 18) m.y = m.baseY;
      }
      const sway = isRain ? 0.12 : Math.sin(tNow * 1.6 + m.phase) * 0.6;
      _v1.set(m.x + sway, m.y, m.z + (isRain ? 0 : Math.cos(tNow * 1.3 + m.phase) * 0.6));
      _q1.identity();
      if (isRain) {
        _v2.set(0.25, 3.6, 0.25);
      } else {
        _v2.setScalar(1);
      }
      _m4.compose(_v1, _q1, _v2);
      waterfallParticles.setMatrixAt(i, _m4);
    }
    waterfallParticles.instanceMatrix.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// 3D Sovereign Podium Celebration Arena
// ---------------------------------------------------------------------------
export function enterSovereignPodium() {
  disposeStageGroup();
  disposePodiumGroup();
  worldState.onClearCombatEntities?.();
  gpState.phase = 'podium';
  gpState.xrCalibrated = false;

  const racers = worldState.racers;
  const player = worldState.player;
  const cupSorted = [...racers].sort((a, b) => {
    const diff = (gpState.cupPoints[b.def.id] || 0) - (gpState.cupPoints[a.def.id] || 0);
    return diff !== 0 ? diff : a.rank - b.rank;
  });
  const playerCupIdx = cupSorted.findIndex((r) => r.def.isPlayer);
  const playerCupRank = playerCupIdx + 1;
  const playerPts = gpState.cupPoints[player.def.id] || 0;

  const trophyName =
    playerCupRank === 1
      ? 'Gold Sovereign Trophy'
      : playerCupRank === 2
      ? 'Silver Sovereign Trophy'
      : playerCupRank === 3
      ? 'Bronze Sovereign Trophy'
      : 'Grand Prix Finisher Ribbon';

  const trophyRankScore = {
    'Gold Sovereign Trophy': 4,
    'Silver Sovereign Trophy': 3,
    'Bronze Sovereign Trophy': 2,
    'Grand Prix Finisher Ribbon': 1,
    None: 0,
  };
  if ((trophyRankScore[trophyName] || 0) >= (trophyRankScore[saveData.bestCupTrophy] || 0)) {
    saveData.bestCupTrophy = trophyName;
  }
  const clsObj = CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc'];
  const prevClsTrophy = saveData.cupTrophiesByClass?.[clsObj.id] || 'None';
  if (!saveData.cupTrophiesByClass) saveData.cupTrophiesByClass = {};
  if ((trophyRankScore[trophyName] || 0) >= (trophyRankScore[prevClsTrophy] || 0)) {
    saveData.cupTrophiesByClass[clsObj.id] = trophyName;
  }
  if (playerCupRank <= 3 && (clsObj.id === '200cc' || clsObj.id === '200cc_mirror')) {
    awardMasteryBadge('eclipse_sovereign');
  }
  const cupBonusShards = Math.round(
    (playerCupRank === 1 ? 180 : playerCupRank === 2 ? 125 : playerCupRank === 3 ? 85 : 50) * clsObj.shardMult
  );
  awardSolarShards(cupBonusShards, true);

  if (playerPts > saveData.bestCupPoints) {
    saveData.bestCupPoints = playerPts;
  }
  saveData.cupsCompleted += 1;
  worldState.onCheckProgressionUnlocks?.(player.rank, playerPts, playerCupRank);

  skyUniforms.uTop.value.setHex(0x0b0524);
  skyUniforms.uMid.value.setHex(0x4c1d95);
  skyUniforms.uBot.value.setHex(0xf59e0b);
  skyUniforms.uSunDir.value.set(0, 0.35, -0.92).normalize();
  skyUniforms.uSunColor.value.setHex(0xfde047);
  hemiLight.color.setHex(0xe9d5ff);
  hemiLight.groundColor.setHex(0x451a03);
  dirLight.color.setHex(0xfef08a);
  dirLight.intensity = 1.9;
  fog.color.setHex(0x1e0e38);
  fog.density = 0.004;

  podiumGroup = new THREE.Group();
  scene.add(podiumGroup);

  const plazaMat = new THREE.MeshStandardMaterial({ color: 0x130d24, roughness: 0.28, metalness: 0.65 });
  const plaza = new THREE.Mesh(new THREE.CylinderGeometry(28, 30, 1.2, 36), plazaMat);
  plaza.position.set(0, -0.6, -12);
  plaza.receiveShadow = true;
  const plazaRing = new THREE.Mesh(
    new THREE.TorusGeometry(24, 0.28, 10, 48),
    new THREE.MeshBasicMaterial({ color: 0xf5c542 })
  );
  plazaRing.rotation.x = Math.PI / 2;
  plazaRing.position.set(0, 0.06, -12);
  podiumGroup.add(plaza, plazaRing);

  const obGeo = new THREE.CylinderGeometry(0.45, 0.95, 11, 6);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + 0.3;
    const ob = new THREE.Mesh(obGeo, obsidianMat);
    ob.position.set(Math.cos(ang) * 19, 5.5, -12 + Math.sin(ang) * 19);
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.9, 0), goldGlowMat);
    cap.position.set(ob.position.x, 11.8, ob.position.z);
    podiumGroup.add(ob, cap);
  }

  const tierSpecs = [
    { idx: 0, rankLabel: '1ST', x: 0, z: -13.5, h: 2.6, col: 0xf5c542 },
    { idx: 1, rankLabel: '2ND', x: -5.2, z: -14.2, h: 1.85, col: 0xe2e8f0 },
    { idx: 2, rankLabel: '3RD', x: 5.2, z: -14.2, h: 1.25, col: 0xd97706 },
  ];
  podiumGroup.userData = { skiffDisplays: [] };

  tierSpecs.forEach((tier) => {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.65, tier.h, 8), obsidianMat);
    base.position.set(tier.x, tier.h * 0.5, tier.z);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(2.34, 0.12, 8, 24),
      new THREE.MeshStandardMaterial({
        color: tier.col,
        emissive: tier.col,
        emissiveIntensity: 0.4,
        metalness: 0.9,
        roughness: 0.18,
      })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(tier.x, tier.h, tier.z);
    podiumGroup.add(base, rim);

    const finalist = cupSorted[tier.idx];
    if (finalist) {
      const dispDef = finalist.def.isPlayer ? getSelectedSkiff() : finalist.def;
      const dispMesh = buildRivalSkiffMesh({ ...dispDef, isPlayer: false });
      dispMesh.position.set(tier.x, tier.h + 0.15, tier.z);
      dispMesh.rotation.y = Math.PI + (tier.idx === 1 ? 0.25 : tier.idx === 2 ? -0.25 : 0);
      if (dispMesh.userData.tagSprite) dispMesh.userData.tagSprite.visible = true;
      podiumGroup.add(dispMesh);
      podiumGroup.userData.skiffDisplays.push({
        mesh: dispMesh,
        baseY: tier.h + 0.15,
        phase: tier.idx * 1.4,
      });
    }
  });

  const trophyHex =
    playerCupRank === 1 ? 0xf5c542 : playerCupRank === 2 ? 0xe2e8f0 : playerCupRank === 3 ? 0xd97706 : 0x38bdf8;
  const trophyMat = new THREE.MeshStandardMaterial({
    color: trophyHex,
    emissive: trophyHex,
    emissiveIntensity: 0.35,
    metalness: 0.94,
    roughness: 0.12,
  });
  const cupPts = [
    new THREE.Vector2(0.01, 0),
    new THREE.Vector2(0.75, 0.08),
    new THREE.Vector2(0.24, 0.45),
    new THREE.Vector2(0.22, 1.05),
    new THREE.Vector2(0.95, 1.65),
    new THREE.Vector2(1.08, 2.35),
    new THREE.Vector2(0.88, 2.35),
  ];
  podiumTrophyMesh = new THREE.Group();
  const cupBody = new THREE.Mesh(new THREE.LatheGeometry(cupPts, 24), trophyMat);
  const handleGeo = new THREE.TorusGeometry(0.45, 0.08, 8, 20, Math.PI);
  const hL = new THREE.Mesh(handleGeo, trophyMat);
  hL.rotation.z = Math.PI * 0.5;
  hL.position.set(-0.92, 1.82, 0);
  const hR = new THREE.Mesh(handleGeo, trophyMat);
  hR.rotation.z = -Math.PI * 0.5;
  hR.position.set(0.92, 1.82, 0);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.55, 0.06, 8, 32),
    new THREE.MeshBasicMaterial({
      color: trophyHex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
    })
  );
  halo.position.y = 1.4;
  podiumTrophyMesh.add(cupBody, hL, hR, halo);
  podiumTrophyMesh.position.set(0, 5.4, -13.5);
  podiumGroup.add(podiumTrophyMesh);

  playerSkiffRoot.position.set(0, 1.2, -1.5);
  playerSkiffRoot.rotation.set(0, 0, 0);
  if (worldState.playerSkiffBody) {
    worldState.playerSkiffBody.rotation.set(0, 0, 0);
    worldState.playerSkiffBody.visible = true;
  }
  for (const r of racers) {
    if (!r.def.isPlayer && r.mesh) r.mesh.visible = false;
  }

  sound.playLapFanfare(playerCupRank <= 2);
  podiumFireworkTimer = 0.2;

  const rows = cupSorted.map((r, i) => ({
    isPlayer: r.def.isPlayer,
    left: `${ordinal(i + 1)} · ${r.def.name}`,
    right: `${gpState.cupPoints[r.def.id] || 0} PTS`,
  }));
  const unlockText =
    gpState.newlyUnlockedSkiffs.length > 0
      ? `UNLOCKED: ${gpState.newlyUnlockedSkiffs.join(', ')}!`
      : `${trophyName.toUpperCase()} EARNED!`;
  renderCupHoloBoard(
    `SOVEREIGN PODIUM — ${ordinal(playerCupRank)} OVERALL`,
    unlockText,
    rows,
    'PRESS GRIP / A / SPACE TO RETURN TO HANGAR MENU'
  );

  worldState.onPodiumEntered?.({ trophyName, playerCupRank, playerPts, unlockText, cupSorted });
}

export function updatePodiumCelebration(dt, nowMs) {
  if (!podiumGroup) return;
  const tSec = nowMs * 0.001;
  if (podiumTrophyMesh) {
    podiumTrophyMesh.rotation.y += dt * 1.1;
    podiumTrophyMesh.position.y = 5.5 + Math.sin(tSec * 2.2) * 0.28;
  }
  const displays = podiumGroup.userData?.skiffDisplays || [];
  for (const sd of displays) {
    sd.mesh.position.y = sd.baseY + Math.sin(tSec * 2.4 + sd.phase) * 0.14;
  }
  podiumFireworkTimer -= dt;
  if (podiumFireworkTimer <= 0) {
    podiumFireworkTimer = 0.85;
    const colors = [0xf5c542, 0x10b981, 0xef4444, 0x38bdf8];
    const c = colors[Math.floor(Math.random() * colors.length)];
    _v3.set((Math.random() - 0.5) * 18, 7 + Math.random() * 6, -15 + (Math.random() - 0.5) * 8);
    spawnVoxelBurst(_v3, c, 24);
    spawnShockwave(_v3, c, 6.2);
  }
}
