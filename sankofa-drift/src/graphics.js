/**
 * @fileoverview Core WebGL / WebXR renderer, HDRI IBL skybox, celestial vista,
 * CC0 PBR texture & Draco .glb asset loaders, custom shaders, and GPU resource disposal.
 */
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { CAMERA_CONFIG, RENDER_CONFIG } from './config.js';
import { worldState, clamp, lerp, _v1, _v2, _m4, _q1, _color } from './constants.js';
import { sound } from './audio.js';

export const graphicsState = {
  hdriLoaded: false,
  modelsLoaded: false,
  pbrSetsLoaded: false,
  activeHdriName: '',
};

// ---------------------------------------------------------------------------
// 1. RENDERER, ACES FILMIC TONE MAPPING, SOFT SHADOWS & COOL HEMISPHERE LIGHT
// ---------------------------------------------------------------------------
export const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, RENDER_CONFIG.MAX_PIXEL_RATIO));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = RENDER_CONFIG.TONE_MAPPING_EXPOSURE;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local-floor');
document.body.appendChild(renderer.domElement);
worldState.renderer = renderer;

export const maxTexAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

export const vrButton = VRButton.createButton(renderer);
vrButton.addEventListener('click', () => sound.unlock());
document.body.appendChild(vrButton);

export const scene = new THREE.Scene();
worldState.scene = scene;

export const fog = new THREE.FogExp2(0x2d164a, 0.0017);
scene.fog = fog;

// Cool slate-blue HemisphereLight provides photographic cool shadow fill against warm sunlight
export const hemiLight = new THREE.HemisphereLight(
  RENDER_CONFIG.HEMI_SKY_HEX,
  RENDER_CONFIG.HEMI_GROUND_HEX,
  RENDER_CONFIG.HEMI_INTENSITY
);
scene.add(hemiLight);

// Warm golden-white directional sunlight with tight player-tracking soft shadow frustum (Quest-safe 1024x1024)
export const dirLight = new THREE.DirectionalLight(
  RENDER_CONFIG.SUN_COLOR_HEX,
  RENDER_CONFIG.SUN_INTENSITY
);
dirLight.position.set(45, 72, -55);
dirLight.castShadow = true;
dirLight.shadow.mapSize.set(RENDER_CONFIG.SHADOW_MAP_SIZE, RENDER_CONFIG.SHADOW_MAP_SIZE);
dirLight.shadow.camera.near = 6;
dirLight.shadow.camera.far = 160;
dirLight.shadow.camera.left = -RENDER_CONFIG.SHADOW_EXTENT;
dirLight.shadow.camera.right = RENDER_CONFIG.SHADOW_EXTENT;
dirLight.shadow.camera.top = RENDER_CONFIG.SHADOW_EXTENT;
dirLight.shadow.camera.bottom = -RENDER_CONFIG.SHADOW_EXTENT;
dirLight.shadow.bias = -0.0005;
dirLight.shadow.normalBias = 0.025;
scene.add(dirLight);
scene.add(dirLight.target);

const _sunDirNorm = new THREE.Vector3(0.45, 0.28, -0.85).normalize();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _tmpEuler = new THREE.Euler();
export function updateSunShadowTarget(focusPos) {
  if (!focusPos) return;
  dirLight.target.position.copy(focusPos);
  dirLight.position.copy(focusPos).addScaledVector(_sunDirNorm, 78);
  dirLight.target.updateMatrixWorld();
}

export const camera = new THREE.PerspectiveCamera(
  CAMERA_CONFIG.DESKTOP_BASE_FOV,
  window.innerWidth / window.innerHeight,
  CAMERA_CONFIG.NEAR_CLIP,
  CAMERA_CONFIG.FAR_CLIP
);
camera.position.fromArray(CAMERA_CONFIG.DESKTOP_EYE_POS);
worldState.camera = camera;

export const audioListener = new THREE.AudioListener();
camera.add(audioListener);
sound.attachListener(audioListener);

// ---------------------------------------------------------------------------
// 2. TRUE HDRI IMAGE-BASED LIGHTING (RGBELoader + PMREMGenerator)
// ---------------------------------------------------------------------------
const pmremGen = new THREE.PMREMGenerator(renderer);
pmremGen.compileEquirectangularShader();
const rgbeLoader = new RGBELoader();
const hdrCache = new Map();
let activeEnvToken = 0;

export const skyUniforms = {
  uTop: { value: new THREE.Color(0x12082b) },
  uMid: { value: new THREE.Color(0x5b2482) },
  uBot: { value: new THREE.Color(0xf59e0b) },
  uSunDir: { value: new THREE.Vector3(0.45, 0.28, -0.85).normalize() },
  uSunColor: { value: new THREE.Color(0xffd166) },
  uEclipse: { value: 0.0 },
  uLightning: { value: 0.0 },
};

// Fallback procedural sky dome (active only before .hdr finishes loading or if offline)
export const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(540, 32, 20),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: skyUniforms,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vDir;
      uniform vec3 uTop;
      uniform vec3 uMid;
      uniform vec3 uBot;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uEclipse;
      uniform float uLightning;
      void main() {
        vec3 d = normalize(vDir);
        float h = clamp(d.y, -0.25, 1.0);
        vec3 col = h >= 0.0
          ? mix(uMid, uTop, smoothstep(0.0, 0.76, h))
          : mix(uMid, uBot, smoothstep(0.0, -0.22, h));
        col = mix(uBot, col, smoothstep(-0.04, 0.28, h));
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        if (uEclipse > 0.5) {
          float coronaOuter = pow(sunDot, 16.0) * 0.65 + pow(sunDot, 110.0) * 2.4;
          float coronaRing = smoothstep(0.9942, 0.9972, sunDot) * (1.0 - smoothstep(0.9974, 0.9983, sunDot)) * 3.2;
          float blackMoon = smoothstep(0.9974, 0.9984, sunDot);
          col += uSunColor * (coronaOuter + coronaRing);
          col = mix(col, vec3(0.015, 0.005, 0.02), blackMoon);
        } else {
          float mie = pow(sunDot, 10.0) * 0.42 + pow(sunDot, 180.0) * 1.15;
          float disc = smoothstep(0.9975, 0.9992, sunDot) * 1.4;
          col += uSunColor * (mie + disc);
        }
        col += vec3(0.72, 0.88, 1.0) * uLightning * (0.45 + 0.55 * clamp(h + 0.2, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
);
scene.add(skyDome);

function applyProceduralEnvFallback(stage) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#' + stage.skyTop.toString(16).padStart(6, '0'));
  g.addColorStop(0.52, '#' + stage.skyMid.toString(16).padStart(6, '0'));
  g.addColorStop(0.76, '#' + stage.skyBot.toString(16).padStart(6, '0'));
  g.addColorStop(1, '#' + stage.groundColor.toString(16).padStart(6, '0'));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 128);

  const sd = _v1.set(stage.sunDir[0], stage.sunDir[1], stage.sunDir[2]).normalize();
  const sunU = (Math.atan2(sd.z, sd.x) / (Math.PI * 2) + 0.5) * 256;
  const sunV = (0.5 - Math.asin(clamp(sd.y, -1, 1)) / Math.PI) * 128;
  const sg = ctx.createRadialGradient(sunU, sunV, 2, sunU, sunV, 36);
  sg.addColorStop(0, 'rgba(255,255,245,1)');
  sg.addColorStop(0.28, '#' + stage.sunColor.toString(16).padStart(6, '0'));
  sg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sg;
  ctx.beginPath();
  ctx.arc(sunU, sunV, 36, 0, Math.PI * 2);
  ctx.fill();

  const equirectTex = new THREE.CanvasTexture(c);
  equirectTex.mapping = THREE.EquirectangularReflectionMapping;
  equirectTex.colorSpace = THREE.SRGBColorSpace;
  const rt = pmremGen.fromEquirectangular(equirectTex);
  equirectTex.dispose();
  scene.environment = rt.texture;
  skyDome.visible = true;
}

export async function updateStageEnvMap(stage) {
  _sunDirNorm.set(stage.sunDir[0], stage.sunDir[1], stage.sunDir[2]).normalize();
  const hdriFile = stage.isNightStorm ? 'caldera.hdr' : `${stage.theme || 'meroe'}.hdr`;
  const hdriUrl = `./textures/hdr/${hdriFile}`;
  const token = ++activeEnvToken;

  if (hdrCache.has(hdriUrl)) {
    const rt = hdrCache.get(hdriUrl);
    scene.environment = rt.texture;
    scene.background = rt.texture;
    scene.backgroundBlurriness = 0.025;
    scene.environmentIntensity = stage.isNightStorm ? 0.92 : 1.18;
    scene.backgroundIntensity = stage.isNightStorm ? 0.65 : 0.98;
    skyDome.visible = Boolean(stage.isEclipse);
    graphicsState.hdriLoaded = true;
    graphicsState.activeHdriName = hdriFile;
    return rt.texture;
  }

  // Immediate procedural IBL while .hdr streams in on first visit
  if (!scene.environment) applyProceduralEnvFallback(stage);

  try {
    const hdrTex = await new Promise((resolve, reject) => {
      rgbeLoader.load(hdriUrl, resolve, undefined, reject);
    });
    const rt = pmremGen.fromEquirectangular(hdrTex);
    hdrTex.dispose();
    hdrCache.set(hdriUrl, rt);
    if (token === activeEnvToken) {
      scene.environment = rt.texture;
      scene.background = rt.texture;
      scene.backgroundBlurriness = 0.025;
      scene.environmentIntensity = stage.isNightStorm ? 0.92 : 1.18;
      scene.backgroundIntensity = stage.isNightStorm ? 0.65 : 0.98;
      skyDome.visible = Boolean(stage.isEclipse);
      graphicsState.hdriLoaded = true;
      graphicsState.activeHdriName = hdriFile;
    }
    return rt.texture;
  } catch {
    if (token === activeEnvToken) applyProceduralEnvFallback(stage);
    return null;
  }
}

// ---------------------------------------------------------------------------
// 3. REAL CC0 PBR TEXTURE SETS & DRACO-COMPRESSED .GLB ASSET LOADER
// ---------------------------------------------------------------------------
const texLoader = new THREE.TextureLoader();
export const pbrSets = {};
export const extraMaps = {};
export const modelAssets = {};

function loadTex(url, { srgb = false, repeatX = 1, repeatY = 1 } = {}) {
  return new Promise((resolve, reject) => {
    texLoader.load(
      url,
      (tex) => {
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeatX, repeatY);
        tex.anisotropy = maxTexAnisotropy;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject
    );
  });
}

let pbrPromise = null;
export function loadPBRTextureSets() {
  if (pbrPromise) return pbrPromise;
  const sets = [
    { key: 'asphalt', hasAlbedo: true, rx: 1, ry: 4 },
    { key: 'red_dirt', hasAlbedo: true, rx: 2, ry: 6 },
    { key: 'volcanic', hasAlbedo: true, rx: 2, ry: 6 },
    { key: 'ice', hasAlbedo: true, rx: 2, ry: 6 },
    { key: 'stone_relief', hasAlbedo: true, rx: 1, ry: 1 },
    { key: 'gold_metal', hasAlbedo: true, rx: 1, ry: 1 },
    { key: 'carbon_weave', hasAlbedo: false, rx: 3, ry: 3 },
    { key: 'bark', hasAlbedo: true, rx: 1, ry: 2 },
  ];

  const singleExtras = [
    { key: 'foliage_baobab', url: './textures/pbr/foliage_baobab.webp', srgb: true },
    { key: 'foliage_acacia', url: './textures/pbr/foliage_acacia.webp', srgb: true },
    { key: 'foliage_fern', url: './textures/pbr/foliage_fern.webp', srgb: true },
    { key: 'kente_curb', url: './textures/pbr/kente_curb_albedo.webp', srgb: true, rx: 1, ry: 16 },
    { key: 'building_windows', url: './textures/pbr/building_windows_emissive.webp', srgb: true, rx: 1, ry: 2 },
    { key: 'paver_roughness', url: './textures/pbr/paver_highcontrast_roughness.webp', srgb: false, rx: 2, ry: 6 },
    { key: 'paver_normal', url: './textures/pbr/paver_highcontrast_normal.webp', srgb: false, rx: 2, ry: 6 },
    { key: 'hazard_chevron', url: './textures/pbr/hazard_chevron_albedo.webp', srgb: true, rx: 2, ry: 1 },
    { key: 'ringed_planet', url: './textures/pbr/ringed_planet_albedo.webp', srgb: true, rx: 1, ry: 1 },
    { key: 'planet_rings', url: './textures/pbr/planet_rings_alpha.webp', srgb: true, rx: 1, ry: 1 },
    { key: 'cloud_bank', url: './textures/pbr/cloud_bank_alpha.webp', srgb: true, rx: 1, ry: 1 },
    { key: 'facade_albedo', url: './textures/pbr/facade_curtain_albedo.webp', srgb: true, rx: 2, ry: 3 },
    { key: 'facade_normal', url: './textures/pbr/facade_curtain_normal.webp', srgb: false, rx: 2, ry: 3 },
    { key: 'facade_roughness', url: './textures/pbr/facade_curtain_roughness.webp', srgb: false, rx: 2, ry: 3 },
    { key: 'facade_emissive', url: './textures/pbr/facade_curtain_emissive.webp', srgb: true, rx: 2, ry: 3 },
  ];

  pbrPromise = Promise.all([
    ...sets.map(async (s) => {
      try {
        const [albedo, normal, roughness, ao] = await Promise.all([
          s.hasAlbedo ? loadTex(`./textures/pbr/${s.key}_albedo.webp`, { srgb: true, repeatX: s.rx, repeatY: s.ry }) : Promise.resolve(null),
          loadTex(`./textures/pbr/${s.key}_normal.webp`, { srgb: false, repeatX: s.rx, repeatY: s.ry }),
          loadTex(`./textures/pbr/${s.key}_roughness.webp`, { srgb: false, repeatX: s.rx, repeatY: s.ry }),
          loadTex(`./textures/pbr/${s.key}_ao.webp`, { srgb: false, repeatX: s.rx, repeatY: s.ry }),
        ]);
        pbrSets[s.key] = { albedo, normal, roughness, ao };
      } catch {
        // Procedural fallback stays available if a texture fails offline
      }
    }),
    ...singleExtras.map(async (e) => {
      try {
        extraMaps[e.key] = await loadTex(e.url, { srgb: e.srgb, repeatX: e.rx || 1, repeatY: e.ry || 1 });
      } catch {
        // Ignore
      }
    }),
  ]).then(() => {
    graphicsState.pbrSetsLoaded = Object.keys(pbrSets).length >= 6;
    return pbrSets;
  });

  return pbrPromise;
}

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('./models/draco/');
const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);

let modelsPromise = null;
export function loadSculptedModels() {
  if (modelsPromise) return modelsPromise;
  const names = [
    'skiff_kaelo',
    'skiff_zuri',
    'skiff_kwame',
    'skiff_nia',
    'cockpit_hero',
    'baobab_hero',
    'acacia_canopy',
    'meroe_arch',
    'obsidian_spire',
    'crystal_cluster',
    'waterfall_cliff',
    'afro_city_block',
    'monorail_bridge',
    'pit_clutter_pack',
    'serengeti_ruins',
    'alpine_station',
    'victoria_walkway',
    'caldera_rig',
    'shattered_arch',
    'cliff_citadel',
    'city_tower_spire',
    'city_tower_cantilever',
    'city_block_storefront',
    'city_twin_bridge',
    'city_skyline_distant',
  ];
  modelsPromise = Promise.all(
    names.map(
      (name) =>
        new Promise((resolve) => {
          gltfLoader.load(
            `./models/${name}.glb`,
            (gltf) => {
              const submeshes = {};
              gltf.scene.traverse((obj) => {
                if (obj.isMesh && obj.geometry) {
                  submeshes[obj.name || 'mesh'] = obj.geometry;
                }
              });
              modelAssets[name] = { scene: gltf.scene, submeshes };
              resolve();
            },
            undefined,
            () => resolve()
          );
        })
    )
  ).then(() => {
    graphicsState.modelsLoaded = Object.keys(modelAssets).length >= 8;
    return modelAssets;
  });
  return modelsPromise;
}

export function getModelSubmesh(modelName, partName) {
  return modelAssets[modelName]?.submeshes?.[partName] || null;
}

// ---------------------------------------------------------------------------
// 4. PROCEDURAL CANVAS TEXTURES, PBR MATERIALS & CUSTOM SHADERS
// ---------------------------------------------------------------------------
export function pseudoNoise(seed) {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function makeCanvasTexture(size, drawFn, opts = {}) {
  const { repeatX = 1, repeatY = 1, srgb = true, height = size } = opts;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = height;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  drawFn(ctx, size, height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxTexAnisotropy;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

const liveryTextureCache = {};
export function getLiveryHullTexture(liveryId) {
  if (liveryTextureCache[liveryId]) return liveryTextureCache[liveryId];
  const tex = makeCanvasTexture(
    512,
    (ctx, w, h) => {
      if (liveryId === 'kente') {
        ctx.fillStyle = '#d97706';
        ctx.fillRect(0, 0, w, h);
        const bands = ['#facc15', '#110c1c', '#16a34a', '#dc2626', '#facc15', '#110c1c'];
        const bh = h / 8;
        for (let r = 0; r < 8; r++) {
          ctx.fillStyle = bands[r % bands.length];
          ctx.fillRect(0, r * bh, w, bh * 0.78);
          ctx.fillStyle = '#0b0816';
          ctx.fillRect(0, r * bh + bh * 0.78, w, bh * 0.22);
          for (let c = 0; c < 16; c++) {
            if ((r + c) % 2 === 0) {
              ctx.fillStyle = '#fde047';
              ctx.fillRect(c * (w / 16) + 6, r * bh + 6, w / 32 - 4, bh * 0.55);
            }
          }
        }
      } else if (liveryId === 'ndebele') {
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, w, h);
        const cols = ['#0284c7', '#f43f5e', '#facc15', '#10b981', '#a855f7'];
        const cell = w / 4;
        ctx.lineWidth = 8;
        ctx.strokeStyle = '#090612';
        for (let y = 0; y < 4; y++) {
          for (let x = 0; x < 4; x++) {
            const cx = x * cell;
            const cy = y * cell;
            ctx.fillStyle = cols[(x + y) % cols.length];
            ctx.fillRect(cx + 6, cy + 6, cell - 12, cell - 12);
            ctx.strokeRect(cx + 6, cy + 6, cell - 12, cell - 12);
            ctx.beginPath();
            ctx.moveTo(cx + 10, cy + 10);
            ctx.lineTo(cx + cell / 2, cy + cell / 2);
            ctx.lineTo(cx + 10, cy + cell - 10);
            ctx.closePath();
            ctx.fillStyle = cols[(x + y + 2) % cols.length];
            ctx.fill();
            ctx.stroke();
          }
        }
      } else if (liveryId === 'sahel') {
        const g = ctx.createLinearGradient(0, 0, w, h);
        g.addColorStop(0, '#d97706');
        g.addColorStop(0.5, '#92400e');
        g.addColorStop(1, '#b45309');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#2dd4bf';
        ctx.lineWidth = 7;
        for (let y = 64; y < h; y += 128) {
          for (let x = 64; x < w; x += 128) {
            ctx.strokeRect(x - 30, y - 30, 60, 60);
            ctx.beginPath();
            ctx.arc(x, y, 16, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      } else if (liveryId === 'eclipse') {
        ctx.fillStyle = '#140d24';
        ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = '#f97316';
        ctx.lineWidth = 6;
        for (let r = 36; r <= 220; r += 46) {
          ctx.beginPath();
          ctx.arc(w / 2, h / 2, r, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.strokeStyle = '#c084fc';
        ctx.lineWidth = 4;
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(w / 2 + Math.cos(a) * 42, h / 2 + Math.sin(a) * 42);
          ctx.lineTo(w / 2 + Math.cos(a) * 240, h / 2 + Math.sin(a) * 240);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(w * 0.42, 0, w * 0.16, h);
        ctx.fillStyle = 'rgba(255,235,170,0.34)';
        ctx.fillRect(w * 0.48, 0, w * 0.04, h);
      }
    },
    { repeatX: 2, repeatY: 2 }
  );
  liveryTextureCache[liveryId] = tex;
  return tex;
}

export const vehicleFlakeRoughnessTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.fillStyle = '#383838';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 12000; i++) {
      const x = pseudoNoise(i * 1.19) * w;
      const y = pseudoNoise(i * 2.83) * h;
      const v = Math.floor(40 + pseudoNoise(i * 4.17) * 42);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x, y, 2, 2);
    }
  },
  { repeatX: 2, repeatY: 2, srgb: false }
);

export const vehiclePanelBumpTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#505050';
    ctx.lineWidth = 4;
    for (let y = 64; y < h; y += 128) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#a8a8a8';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, w - 36, h - 36);
  },
  { repeatX: 1, repeatY: 1, srgb: false }
);

export const boostPadTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.fillStyle = '#120a1c';
    ctx.fillRect(0, 0, w, h);
    const bands = 4;
    const bandH = h / bands;
    for (let b = 0; b < bands; b++) {
      const y0 = b * bandH;
      const g = ctx.createLinearGradient(0, y0, 0, y0 + bandH);
      g.addColorStop(0, '#f59e0b');
      g.addColorStop(0.5, '#fef08a');
      g.addColorStop(1, '#ea580c');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y0 + 10);
      ctx.lineTo(w * 0.92, y0 + bandH * 0.72);
      ctx.lineTo(w * 0.92, y0 + bandH - 8);
      ctx.lineTo(w * 0.5, y0 + bandH * 0.36);
      ctx.lineTo(w * 0.08, y0 + bandH - 8);
      ctx.lineTo(w * 0.08, y0 + bandH * 0.72);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#fef08a';
    ctx.fillRect(8, 0, 12, h);
    ctx.fillRect(w - 20, 0, 12, h);
  },
  { repeatX: 1, repeatY: 3, srgb: true }
);

export const gliderRampTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.fillStyle = '#082032';
    ctx.fillRect(0, 0, w, h);
    const bands = 4;
    const bandH = h / bands;
    for (let b = 0; b < bands; b++) {
      const y0 = b * bandH;
      const g = ctx.createLinearGradient(0, y0, 0, y0 + bandH);
      g.addColorStop(0, '#38bdf8');
      g.addColorStop(0.55, '#fef08a');
      g.addColorStop(1, '#06b6d4');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(w * 0.5, y0 + 8);
      ctx.lineTo(w * 0.9, y0 + bandH * 0.7);
      ctx.lineTo(w * 0.9, y0 + bandH - 6);
      ctx.lineTo(w * 0.5, y0 + bandH * 0.34);
      ctx.lineTo(w * 0.1, y0 + bandH - 6);
      ctx.lineTo(w * 0.1, y0 + bandH * 0.7);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(6, 0, 14, h);
    ctx.fillRect(w - 20, 0, 14, h);
  },
  { repeatX: 1, repeatY: 3, srgb: true }
);

export const hazardStripeTex = makeCanvasTexture(
  256,
  (ctx, w, h) => {
    ctx.fillStyle = '#180c12';
    ctx.fillRect(0, 0, w, h);
    ctx.save();
    ctx.fillStyle = '#f5c542';
    for (let x = -w; x < w * 2; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 24, 0);
      ctx.lineTo(x - h + 24, h);
      ctx.lineTo(x - h, h);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
    ctx.fillStyle = 'rgba(239, 68, 68, 0.38)';
    ctx.fillRect(0, 0, w, 14);
    ctx.fillRect(0, h - 14, w, 14);
  },
  { repeatX: 2, repeatY: 1, height: 128, srgb: true }
);

export const icePatchTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, '#7dd3fc');
    g.addColorStop(0.5, '#bae6fd');
    g.addColorStop(1, '#38bdf8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,255,255,0.65)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      ctx.beginPath();
      ctx.moveTo(pseudoNoise(i * 1.7) * w, pseudoNoise(i * 2.3) * h);
      ctx.lineTo(pseudoNoise(i * 3.9) * w, pseudoNoise(i * 5.1) * h);
      ctx.stroke();
    }
  },
  { repeatX: 1, repeatY: 4, srgb: true }
);

export const iceBumpTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#d0d0d0';
    ctx.lineWidth = 2;
    for (let i = 0; i < 24; i++) {
      ctx.beginPath();
      ctx.moveTo(pseudoNoise(i * 1.7) * w, pseudoNoise(i * 2.3) * h);
      ctx.lineTo(pseudoNoise(i * 3.9) * w, pseudoNoise(i * 5.1) * h);
      ctx.stroke();
    }
  },
  { repeatX: 1, repeatY: 4, srgb: false }
);

export const shortcutDirtTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.fillStyle = '#8c3b19';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 3800; i++) {
      const x = pseudoNoise(i * 1.31) * w;
      const y = pseudoNoise(i * 2.97) * h;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(217, 119, 6, 0.25)' : 'rgba(67, 20, 7, 0.35)';
      ctx.beginPath();
      ctx.arc(x, y, 1.5 + pseudoNoise(i * 4.3) * 4, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  { repeatX: 1, repeatY: 4, srgb: true }
);

export const waterfallTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, '#0d9488');
    g.addColorStop(0.3, '#2dd4bf');
    g.addColorStop(0.5, '#ccfbf1');
    g.addColorStop(0.7, '#2dd4bf');
    g.addColorStop(1, '#0d9488');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 160; i++) {
      const x = pseudoNoise(i * 2.13) * w;
      const y = pseudoNoise(i * 3.77) * h;
      const len = 45 + pseudoNoise(i * 5.11) * 140;
      ctx.fillStyle = i % 3 === 0 ? 'rgba(255,255,255,0.55)' : 'rgba(153,246,228,0.3)';
      ctx.fillRect(x, y, 4 + pseudoNoise(i * 1.9) * 8, len);
    }
  },
  { repeatX: 2, repeatY: 2, srgb: true }
);

export const magmaTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.fillStyle = '#1f0808';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 95; i++) {
      const x = pseudoNoise(i * 1.91) * w;
      const y = pseudoNoise(i * 3.13) * h;
      const r = 18 + pseudoNoise(i * 4.71) * 46;
      const rg = ctx.createRadialGradient(x, y, 2, x, y, r);
      rg.addColorStop(0, 'rgba(254, 240, 138, 0.95)');
      rg.addColorStop(0.35, 'rgba(249, 115, 22, 0.8)');
      rg.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  },
  { repeatX: 14, repeatY: 14, srgb: true }
);

export const contactShadowTex = makeCanvasTexture(
  256,
  (ctx, w, h) => {
    const rg = ctx.createRadialGradient(w * 0.5, h * 0.5, 10, w * 0.5, h * 0.5, w * 0.48);
    rg.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
    rg.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
    rg.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  },
  { repeatX: 1, repeatY: 1, srgb: true }
);

export const selectiveGlowTex = makeCanvasTexture(
  128,
  (ctx, w, h) => {
    const rg = ctx.createRadialGradient(w * 0.5, h * 0.5, 2, w * 0.5, h * 0.5, w * 0.48);
    rg.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
    rg.addColorStop(0.32, 'rgba(255, 255, 255, 0.55)');
    rg.addColorStop(0.68, 'rgba(255, 255, 255, 0.14)');
    rg.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, w, h);
  },
  { repeatX: 1, repeatY: 1, srgb: true }
);

export const holoGateTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(245, 197, 66, 0.0)');
    g.addColorStop(0.5, 'rgba(245, 197, 66, 0.85)');
    g.addColorStop(1, 'rgba(56, 189, 248, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255, 250, 220, 0.9)';
    for (let x = 0; x < w; x += 48) {
      ctx.fillRect(x, h * 0.36, 22, h * 0.28);
    }
  },
  { repeatX: 2, repeatY: 1, height: 128, srgb: true }
);

export const checkeredTex = makeCanvasTexture(
  512,
  (ctx, w, h) => {
    const cols = 16;
    const rows = 4;
    const cw = w / cols;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#fffbeb' : '#140c24';
        ctx.fillRect(c * cw, r * rh, cw, rh);
      }
    }
  },
  { repeatX: 1, repeatY: 1, height: 128, srgb: true }
);

// Shared High-Gloss PBR Materials (upgraded dynamically once CC0 PBR maps finish loading)
export const obsidianMat = new THREE.MeshPhysicalMaterial({
  color: 0x1a1529,
  roughness: 0.32,
  metalness: 0.72,
  clearcoat: 0.55,
  clearcoatRoughness: 0.22,
  roughnessMap: vehicleFlakeRoughnessTex,
  bumpMap: vehiclePanelBumpTex,
  bumpScale: 0.025,
});

export const goldMat = new THREE.MeshStandardMaterial({
  color: 0xf5c542,
  emissive: 0x6b4704,
  emissiveIntensity: 0.32,
  roughness: 0.22,
  metalness: 0.92,
});

export const chromeMat = new THREE.MeshStandardMaterial({
  color: 0xe2e8f0,
  roughness: 0.16,
  metalness: 0.92,
});

export const violetGlowMat = new THREE.MeshBasicMaterial({ color: 0xc084fc });
export const cyanGlowMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
export const goldGlowMat = new THREE.MeshBasicMaterial({ color: 0xffdf6b });

export function upgradeSharedMaterialsWithPBR() {
  const cw = pbrSets.carbon_weave;
  if (cw) {
    obsidianMat.normalMap = cw.normal;
    obsidianMat.normalScale.set(0.75, 0.75);
    obsidianMat.roughnessMap = cw.roughness;
    obsidianMat.aoMap = cw.ao;
    obsidianMat.aoMapIntensity = 0.75;
    obsidianMat.needsUpdate = true;
  }
  const gm = pbrSets.gold_metal;
  if (gm) {
    goldMat.map = gm.albedo;
    goldMat.normalMap = gm.normal;
    goldMat.normalScale.set(0.55, 0.55);
    goldMat.roughnessMap = gm.roughness;
    goldMat.aoMap = gm.ao;
    goldMat.aoMapIntensity = 0.65;
    goldMat.needsUpdate = true;
  }
}

export const globalShaderTime = { value: 0 };
export const aegisUniforms = {
  uTime: { value: 0 },
  uColorA: { value: new THREE.Color(0xf5c542) },
  uColorB: { value: new THREE.Color(0x38bdf8) },
};

export function applySkiffFresnelShader(mat, rimHex = 0xf5c542, power = 2.6, intensity = 0.88) {
  const uniforms = {
    uRimColor: { value: new THREE.Color(rimHex) },
    uRimPower: { value: power },
    uRimIntensity: { value: intensity },
    uFlakeTime: globalShaderTime,
  };
  mat.userData.rimUniforms = uniforms;
  mat.customProgramCacheKey = () => 'skiff-fresnel-rim-v2';
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = uniforms.uRimColor;
    shader.uniforms.uRimPower = uniforms.uRimPower;
    shader.uniforms.uRimIntensity = uniforms.uRimIntensity;
    shader.uniforms.uFlakeTime = uniforms.uFlakeTime;
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform vec3 uRimColor;
        uniform float uRimPower;
        uniform float uRimIntensity;
        uniform float uFlakeTime;`
      )
      .replace(
        '#include <dithering_fragment>',
        `vec3 viewDirF = normalize(vViewPosition);
        float fresnelRim = pow(1.0 - clamp(abs(dot(normalize(normal), viewDirF)), 0.0, 1.0), uRimPower);
        float flakeSparkle = 0.88 + 0.12 * sin(vViewPosition.x * 46.0 + vViewPosition.z * 39.0 + uFlakeTime * 2.2);
        gl_FragColor.rgb += uRimColor * fresnelRim * uRimIntensity * flakeSparkle;
        #include <dithering_fragment>`
      );
  };
  return mat;
}

export function createPlasmaThrusterMaterial(tailHex = 0xa855f7, midHex = 0xf5c542) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: globalShaderTime,
      uIntensity: { value: 0.7 },
      uCoreColor: { value: new THREE.Color(0xfffbeb) },
      uMidColor: { value: new THREE.Color(midHex) },
      uTailColor: { value: new THREE.Color(tailHex) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying float vAxial;
      uniform float uTime;
      uniform float uIntensity;
      void main() {
        vUv = uv;
        vAxial = clamp(1.0 - (position.z + 0.36) / 0.82, 0.0, 1.0);
        vec3 p = position;
        float tipFactor = 1.0 - vAxial;
        float shim = sin(p.z * 14.0 - uTime * 28.0 + p.x * 9.0) * 0.032 * tipFactor * uIntensity;
        p.x += shim;
        p.y += cos(p.z * 12.0 - uTime * 24.0) * 0.028 * tipFactor * uIntensity;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying float vAxial;
      uniform float uTime;
      uniform float uIntensity;
      uniform vec3 uCoreColor;
      uniform vec3 uMidColor;
      uniform vec3 uTailColor;
      void main() {
        float axial = vAxial;
        float pulse = 0.72 + 0.28 * sin(axial * 16.0 - uTime * 34.0 + vUv.x * 6.2831);
        vec3 col = mix(uTailColor, uMidColor, smoothstep(0.08, 0.58, axial));
        col = mix(col, uCoreColor, smoothstep(0.55, 0.96, axial));
        float alpha = pow(axial, 1.15) * pulse * clamp(uIntensity, 0.25, 1.65);
        gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.95));
      }
    `,
  });
}

export function createHeatHazeRibbonMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: globalShaderTime,
      uBoost: { value: 0.0 },
      uTint: { value: new THREE.Color(0xfde68a) },
    },
    vertexShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uBoost;
      void main() {
        vUv = uv;
        vec3 p = position;
        float wave = sin(p.z * 7.5 - uTime * 32.0) * 0.045 * (1.0 - uv.y) * (0.4 + uBoost);
        p.x += wave;
        p.y += cos(p.z * 6.5 - uTime * 27.0) * 0.035 * (1.0 - uv.y);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime;
      uniform float uBoost;
      uniform vec3 uTint;
      void main() {
        float edge = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float shimmer = 0.55 + 0.45 * sin(vUv.y * 28.0 - uTime * 36.0);
        float alpha = pow(edge, 1.8) * pow(vUv.y, 1.3) * shimmer * (0.12 + uBoost * 0.28);
        gl_FragColor = vec4(uTint, clamp(alpha, 0.0, 0.45));
      }
    `,
  });
}

export function createSelectiveGlowSprite(hexColor = 0xf5c542, scale = 1.4, opacity = 0.72) {
  const mat = new THREE.SpriteMaterial({
    map: selectiveGlowTex,
    color: hexColor,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scale, scale, 1);
  return sp;
}

export class WingtipTrail {
  constructor(maxPts = 14) {
    this.maxPts = maxPts;
    this.points = [];
    for (let i = 0; i < maxPts; i++) {
      this.points.push({ p: new THREE.Vector3(), u: new THREE.Vector3(0, 1, 0), w: 0.14 });
    }
    this.count = 0;
    this.emitTimer = 0;
    this.opacity = 0;
    const posArr = new Float32Array(maxPts * 2 * 3);
    const uvArr = new Float32Array(maxPts * 2 * 2);
    const indices = [];
    for (let i = 0; i < maxPts; i++) {
      const t = i / (maxPts - 1);
      uvArr[i * 4] = 0;
      uvArr[i * 4 + 1] = t;
      uvArr[i * 4 + 2] = 1;
      uvArr[i * 4 + 3] = t;
      if (i < maxPts - 1) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(posArr, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
    this.geo.setIndex(indices);
    this.mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(0x38bdf8) },
        uOpacity: { value: 0.0 },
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
        uniform vec3 uColor;
        uniform float uOpacity;
        void main() {
          float edgeFade = 1.0 - abs(vUv.x - 0.5) * 2.0;
          float lenFade = vUv.y;
          gl_FragColor = vec4(uColor, edgeFade * lenFade * uOpacity);
        }
      `,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  reset() {
    this.count = 0;
    this.opacity = 0;
    this.mesh.visible = false;
  }

  update(dt, emitActive, worldPos, upDir, hexColor, width = 0.16) {
    if (emitActive) {
      this.mat.uniforms.uColor.value.setHex(hexColor);
      this.opacity = lerp(this.opacity, 0.72, clamp(dt * 12, 0, 1));
      this.emitTimer += dt;
      if (this.count === 0) {
        for (let i = 0; i < this.maxPts; i++) {
          this.points[i].p.copy(worldPos);
          this.points[i].u.copy(upDir);
          this.points[i].w = width;
        }
        this.count = this.maxPts;
      } else if (this.emitTimer >= 0.018) {
        this.emitTimer = 0;
        for (let i = 0; i < this.maxPts - 1; i++) {
          this.points[i].p.copy(this.points[i + 1].p);
          this.points[i].u.copy(this.points[i + 1].u);
          this.points[i].w = this.points[i + 1].w;
        }
      }
      const head = this.points[this.maxPts - 1];
      head.p.copy(worldPos);
      head.u.copy(upDir);
      head.w = width;
    } else {
      this.opacity = Math.max(0, this.opacity - dt * 2.4);
      if (this.opacity <= 0.02) {
        this.count = 0;
        this.mesh.visible = false;
        return;
      }
    }

    if (this.count < 2) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mat.uniforms.uOpacity.value = this.opacity;
    const arr = this.posAttr.array;
    for (let i = 0; i < this.maxPts; i++) {
      const pt = this.points[i];
      const taper = (i / (this.maxPts - 1)) * pt.w;
      const idx = i * 6;
      arr[idx] = pt.p.x;
      arr[idx + 1] = pt.p.y - taper;
      arr[idx + 2] = pt.p.z;
      arr[idx + 3] = pt.p.x;
      arr[idx + 4] = pt.p.y + taper;
      arr[idx + 5] = pt.p.z;
    }
    this.posAttr.needsUpdate = true;
  }
}

export function createDualContactShadow(w, l) {
  const grp = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.78,
  });
  const penMat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.42,
  });
  const coreMesh = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.84, l * 0.84), coreMat);
  coreMesh.rotation.x = -Math.PI / 2;
  const penumbraMesh = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.44, l * 1.44), penMat);
  penumbraMesh.rotation.x = -Math.PI / 2;
  penumbraMesh.position.y = -0.01;
  grp.add(penumbraMesh, coreMesh);
  grp.userData = { coreMesh, penumbraMesh, coreMat, penMat };
  return grp;
}

export function updateDualContactShadow(shadowObj, heightGap) {
  const { coreMesh, penumbraMesh, coreMat, penMat } = shadowObj.userData;
  shadowObj.position.y = Math.min(-0.02, -heightGap + 0.04);
  const coreScale = lerp(1.0, 0.55, clamp(heightGap / 8, 0, 1));
  const penScale = lerp(1.0, 1.85, clamp(heightGap / 10, 0, 1));
  coreMesh.scale.setScalar(coreScale);
  penumbraMesh.scale.setScalar(penScale);
  coreMat.opacity = clamp(0.78 - heightGap * 0.16, 0.04, 0.78);
  penMat.opacity = clamp(0.42 - heightGap * 0.042, 0.08, 0.42);
}

/** Single-draw-call batched radial AO contact shadows beneath trackside props, buildings & hangar clutter. */
export function createInstancedContactShadows(entries, opacity = 0.64) {
  if (!entries || entries.length === 0) return null;
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    map: contactShadowTex,
    transparent: true,
    opacity,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(geo, mat, entries.length);
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    _v1.set(e.x, e.y, e.z);
    _q1.setFromAxisAngle(_upAxis, e.yaw || 0);
    _v2.set(e.sx || 2.0, 1, e.sz || e.sx || 2.0);
    _m4.compose(_v1, _q1, _v2);
    mesh.setMatrixAt(i, _m4);
  }
  mesh.count = entries.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.renderOrder = 2;
  return mesh;
}

function collectMaterialResources(material, resources) {
  if (!material) return;
  for (const value of Object.values(material)) {
    if (value?.isTexture) resources.textures.add(value);
    if (value?.isWebGLRenderTarget) resources.renderTargets.add(value);
  }
  for (const uniform of Object.values(material.uniforms || {})) {
    const value = uniform?.value;
    if (value?.isTexture) resources.textures.add(value);
    if (value?.isWebGLRenderTarget) resources.renderTargets.add(value);
    if (Array.isArray(value)) {
      for (const entry of value) {
        if (entry?.isTexture) resources.textures.add(entry);
        if (entry?.isWebGLRenderTarget) resources.renderTargets.add(entry);
      }
    }
  }
}

function collectObjectResources(object, resources) {
  if (object.geometry) resources.geometries.add(object.geometry);
  if (object.material) {
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      resources.materials.add(material);
      collectMaterialResources(material, resources);
    }
  }
  for (const target of Array.isArray(object.userData?.renderTargets) ? object.userData.renderTargets : []) {
    if (target?.isWebGLRenderTarget) resources.renderTargets.add(target);
  }
}

/**
 * Recursively dispose non-shared geometries, materials, and optional textures
 * inside a Three.js container so scene transitions keep GPU memory flat.
 * @param {THREE.Object3D | null} root - Container group to clear and dispose.
 * @param {object} [opts]
 * @param {boolean} [opts.skipSharedGeo=true] - Skip cached .glb geometries marked `userData.sharedGeo`.
 * @param {boolean} [opts.disposeMaterials=false] - Dispose materials directly on meshes.
 * @param {boolean} [opts.disposeMaps=false] - Also dispose `.map` textures on disposed materials.
 */
export function disposeSceneResources(
  root,
  { skipSharedGeo = true, disposeMaterials = false, disposeMaps = false } = {}
) {
  if (!root) return;

  const subtree = new Set();
  const owned = {
    geometries: new Set(),
    materials: new Set(),
    textures: new Set(),
    renderTargets: new Set(),
  };
  const sharedGeometries = new Set();
  root.traverse((object) => {
    subtree.add(object);
    collectObjectResources(object, owned);
    if (object.geometry && object.userData?.sharedGeo) sharedGeometries.add(object.geometry);
  });

  const external = {
    geometries: new Set(),
    materials: new Set(),
    textures: new Set(),
    renderTargets: new Set(),
  };
  scene.traverse((object) => {
    if (!subtree.has(object)) collectObjectResources(object, external);
  });

  for (const geometry of owned.geometries) {
    if ((!skipSharedGeo || !sharedGeometries.has(geometry)) && !external.geometries.has(geometry)) {
      geometry.dispose();
    }
  }
  if (disposeMaterials) {
    for (const material of owned.materials) {
      if (!external.materials.has(material)) material.dispose();
    }
  }
  if (disposeMaps) {
    const targetTextures = new Set([...owned.renderTargets].map((target) => target.texture));
    for (const texture of owned.textures) {
      if (!targetTextures.has(texture) && !external.textures.has(texture)) texture.dispose();
    }
  }
  for (const target of owned.renderTargets) {
    if (!external.renderTargets.has(target)) target.dispose();
  }

  while (root.children.length > 0) {
    root.remove(root.children[0]);
  }
}

// ---------------------------------------------------------------------------
// 7B. COLOSSAL RINGED PLANET, CRESCENT MEGA-MOON, CLOUD BANKS & GOD-RAY SHAFTS
// ---------------------------------------------------------------------------
export const celestialVistaGroup = new THREE.Group();
scene.add(celestialVistaGroup);

const celestialState = {
  built: false,
  planetMesh: null,
  planetRingMesh: null,
  planetGlowMesh: null,
  moonMesh: null,
  cloudMesh: null,
  cloudRingPivot: null,
  godRaysMesh: null,
  planetMat: null,
  ringMat: null,
  glowMat: null,
  moonMat: null,
  cloudMat: null,
  godRayMat: null,
};

function ensureCelestialVista() {
  if (celestialState.built) return;
  celestialState.built = true;

  // 1. Colossal Ringed Gas Giant (radius 420, low on horizon behind clouds)
  const planetGeo = new THREE.SphereGeometry(420, 40, 28);
  const planetMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: extraMaps.ringed_planet || null },
      uHasMap: { value: extraMaps.ringed_planet ? 1.0 : 0.0 },
      uSunDir: skyUniforms.uSunDir,
      uTint: { value: new THREE.Color(0xfff0d4) },
      uAtmoCol: { value: new THREE.Color(0x38bdf8) },
      uHazeCol: { value: new THREE.Color(0x4b335c) },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vViewDir;
      uniform sampler2D uMap;
      uniform float uHasMap;
      uniform vec3 uSunDir;
      uniform vec3 uTint;
      uniform vec3 uAtmoCol;
      uniform vec3 uHazeCol;
      void main() {
        vec3 base = uHasMap > 0.5
          ? texture2D(uMap, vUv).rgb
          : mix(vec3(0.24, 0.14, 0.42), vec3(0.92, 0.68, 0.32), smoothstep(0.2, 0.8, sin(vUv.y * 18.0) * 0.5 + 0.5));
        float ndl = dot(normalize(vWorldNormal), normalize(uSunDir));
        float lit = smoothstep(-0.18, 0.55, ndl);
        float fresnel = pow(1.0 - max(0.0, dot(normalize(vWorldNormal), normalize(vViewDir))), 2.6);
        vec3 col = base * uTint * mix(0.14, 1.15, lit);
        col += uAtmoCol * fresnel * (0.35 + 0.65 * lit);
        // Atmospheric aerial haze integration near horizon
        col = mix(col, uHazeCol, 0.18);
        float alpha = clamp(0.42 + lit * 0.52 + fresnel * 0.35, 0.0, 0.96);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  const planetMesh = new THREE.Mesh(planetGeo, planetMat);
  planetMesh.position.set(-540, 190, -1120);
  planetMesh.rotation.set(0.18, 0.35, 0.24);
  planetMesh.renderOrder = -12;
  planetMesh.frustumCulled = false;

  // Atmospheric Rim-Glow Shell around planet
  const glowMat = new THREE.ShaderMaterial({
    uniforms: {
      uGlowCol: { value: new THREE.Color(0xf5c542) },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
    side: THREE.BackSide,
    vertexShader: `
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vNorm = normalize(mat3(modelMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vNorm;
      varying vec3 vView;
      uniform vec3 uGlowCol;
      void main() {
        float rim = pow(clamp(1.0 + dot(vNorm, vView), 0.0, 1.0), 3.2);
        gl_FragColor = vec4(uGlowCol, rim * 0.52);
      }
    `,
  });
  const planetGlowMesh = new THREE.Mesh(new THREE.SphereGeometry(454, 32, 20), glowMat);
  planetGlowMesh.position.copy(planetMesh.position);
  planetGlowMesh.renderOrder = -13;
  planetGlowMesh.frustumCulled = false;

  // Translucent Concentric Planetary Rings (radial UVs mapped across ring width)
  const ringGeo = new THREE.RingGeometry(525, 845, 72, 1);
  const rPos = ringGeo.attributes.position;
  const rUv = ringGeo.attributes.uv;
  for (let i = 0; i < rPos.count; i++) {
    const r = Math.hypot(rPos.getX(i), rPos.getY(i));
    const u = clamp((r - 525) / (845 - 525), 0, 1);
    rUv.setXY(i, u, 0.5);
  }
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xfff3d6,
    map: extraMaps.planet_rings || null,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  const planetRingMesh = new THREE.Mesh(ringGeo, ringMat);
  planetRingMesh.position.copy(planetMesh.position);
  planetRingMesh.rotation.set(1.22, 0.28, -0.34);
  planetRingMesh.renderOrder = -11;
  planetRingMesh.frustumCulled = false;

  // 2. Sculpted Crescent Mega-Moon
  const moonMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: skyUniforms.uSunDir,
      uMoonCol: { value: new THREE.Color(0xfef3c7) },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying vec3 vWorldNormal;
      varying vec3 vUvPos;
      void main() {
        vUvPos = position;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vWorldNormal;
      varying vec3 vUvPos;
      uniform vec3 uSunDir;
      uniform vec3 uMoonCol;
      void main() {
        float ndl = dot(normalize(vWorldNormal), normalize(uSunDir));
        float crescent = smoothstep(-0.04, 0.28, ndl);
        float craters = 0.88 + 0.12 * sin(vUvPos.x * 0.09) * cos(vUvPos.y * 0.11 + vUvPos.z * 0.08);
        vec3 col = uMoonCol * craters * mix(0.08, 1.25, crescent);
        gl_FragColor = vec4(col, clamp(0.18 + crescent * 0.82, 0.0, 0.96));
      }
    `,
  });
  const moonMesh = new THREE.Mesh(new THREE.SphereGeometry(118, 28, 20), moonMat);
  moonMesh.position.set(560, 340, -890);
  moonMesh.renderOrder = -10;
  moonMesh.frustumCulled = false;

  // 3. Multi-Layered Drifting Sunlit Cloud Banks (1 InstancedMesh draw call)
  const cloudRingPivot = new THREE.Group();
  const cloudGeo = new THREE.PlaneGeometry(185, 92);
  const cloudMat = new THREE.MeshBasicMaterial({
    color: 0xfff5e0,
    map: extraMaps.cloud_bank || null,
    transparent: true,
    opacity: 0.68,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  const cloudCount = 28;
  const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  for (let i = 0; i < cloudCount; i++) {
    const ang = (i / cloudCount) * Math.PI * 2;
    const rad = 490 + (i % 3) * 85;
    const cy = 62 + (i % 4) * 36;
    const cx = Math.cos(ang) * rad;
    const cz = Math.sin(ang) * rad;
    const sc = 0.85 + (i % 5) * 0.22;
    _v1.set(cx, cy, cz);
    _q1.setFromAxisAngle(_upAxis, -ang + Math.PI / 2);
    _v2.set(sc, sc * (0.85 + (i % 2) * 0.2), 1);
    _m4.compose(_v1, _q1, _v2);
    cloudMesh.setMatrixAt(i, _m4);
  }
  cloudMesh.count = cloudCount;
  cloudMesh.instanceMatrix.needsUpdate = true;
  cloudMesh.renderOrder = -8;
  cloudMesh.frustumCulled = false;
  cloudRingPivot.add(cloudMesh);

  // 4. Subtle Additive Volumetric God-Ray Sun Shafts (1 InstancedMesh draw call)
  const rayGeo = new THREE.ConeGeometry(42, 340, 12, 1, true);
  const godRayMat = new THREE.ShaderMaterial({
    uniforms: {
      uRayCol: { value: new THREE.Color(0xffe7a8) },
      uIntensity: { value: 0.14 },
    },
    transparent: true,
    depthWrite: false,
    fog: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vNorm = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
        vView = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      varying vec3 vNorm;
      varying vec3 vView;
      uniform vec3 uRayCol;
      uniform float uIntensity;
      void main() {
        float edge = pow(abs(dot(normalize(vNorm), normalize(vView))), 1.6);
        float vertical = smoothstep(0.0, 0.32, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
        gl_FragColor = vec4(uRayCol, edge * vertical * uIntensity);
      }
    `,
  });
  const rayCount = 8;
  const godRaysMesh = new THREE.InstancedMesh(rayGeo, godRayMat, rayCount);
  for (let i = 0; i < rayCount; i++) {
    const ang = -0.65 + (i / (rayCount - 1)) * 1.3;
    const rad = 260 + (i % 3) * 65;
    _v1.set(Math.sin(ang) * rad, 115, -Math.cos(ang) * rad);
    _tmpEuler.set(0.32, ang * 0.2, -0.28);
    _q1.setFromEuler(_tmpEuler);
    _v2.set(0.85 + (i % 3) * 0.3, 1.0, 0.85 + (i % 2) * 0.25);
    _m4.compose(_v1, _q1, _v2);
    godRaysMesh.setMatrixAt(i, _m4);
  }
  godRaysMesh.count = rayCount;
  godRaysMesh.instanceMatrix.needsUpdate = true;
  godRaysMesh.renderOrder = -6;
  godRaysMesh.frustumCulled = false;

  celestialVistaGroup.add(planetGlowMesh, planetMesh, planetRingMesh, moonMesh, cloudRingPivot, godRaysMesh);
  Object.assign(celestialState, {
    planetMesh,
    planetRingMesh,
    planetGlowMesh,
    moonMesh,
    cloudMesh,
    cloudRingPivot,
    godRaysMesh,
    planetMat,
    ringMat,
    glowMat,
    moonMat,
    cloudMat,
    godRayMat,
  });
}

export function updateCelestialVista(stage) {
  ensureCelestialVista();
  if (extraMaps.ringed_planet) {
    celestialState.planetMat.uniforms.uMap.value = extraMaps.ringed_planet;
    celestialState.planetMat.uniforms.uHasMap.value = 1.0;
  }
  if (extraMaps.planet_rings) {
    celestialState.ringMat.map = extraMaps.planet_rings;
    celestialState.ringMat.needsUpdate = true;
  }
  if (extraMaps.cloud_bank) {
    celestialState.cloudMat.map = extraMaps.cloud_bank;
    celestialState.cloudMat.needsUpdate = true;
  }

  const theme = stage?.theme || 'meroe';
  const isNight = Boolean(stage?.isNightStorm);
  const atmoHex =
    theme === 'kilimanjaro'
      ? 0x7dd3fc
      : theme === 'victoria'
      ? 0x2dd4bf
      : theme === 'caldera'
      ? 0xf97316
      : 0xf5c542;
  celestialState.planetMat.uniforms.uAtmoCol.value.setHex(atmoHex);
  celestialState.planetMat.uniforms.uHazeCol.value.setHex(stage?.fogColor || 0x4b335c);
  celestialState.glowMat.uniforms.uGlowCol.value.setHex(atmoHex);
  celestialState.cloudMat.color.setHex(isNight ? 0x64748b : theme === 'caldera' ? 0xfdba74 : 0xfff7e6);
  celestialState.cloudMat.opacity = isNight ? 0.36 : 0.64;
  celestialState.godRayMat.uniforms.uRayCol.value.setHex(stage?.sunColor || 0xffe7a8);
  celestialState.godRayMat.uniforms.uIntensity.value = isNight ? 0.04 : 0.13;
}

export function updateCelestialVistaAnim(dt, focusPos = null) {
  if (!celestialState.built) return;
  if (focusPos) {
    celestialVistaGroup.position.set(focusPos.x, 0, focusPos.z);
  }
  if (celestialState.planetMesh) {
    celestialState.planetMesh.rotation.y += dt * 0.008;
  }
  if (celestialState.cloudRingPivot) {
    celestialState.cloudRingPivot.rotation.y += dt * 0.006;
  }
}

/** Animated Dual-Normal-Scrolling Sky & Planet Reflecting Rippled Water Shader (roughness ~0.08 feel). */
export function createSkyReflectingWaterMaterial(stage) {
  const isNight = Boolean(stage?.isNightStorm);
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: globalShaderTime,
      uSunDir: skyUniforms.uSunDir,
      uSunCol: { value: new THREE.Color(stage?.sunColor || 0xffe8a3) },
      uSkyTop: { value: new THREE.Color(stage?.skyTop || 0x0c4a6e) },
      uSkyBot: { value: new THREE.Color(stage?.skyBot || 0xbae6fd) },
      uDeepCol: { value: new THREE.Color(isNight ? 0x061a26 : 0x0a4d5c) },
      uShallowCol: { value: new THREE.Color(isNight ? 0x0d4f5c : 0x16a39a) },
      uFogCol: { value: new THREE.Color(stage?.fogColor || 0x4796a8) },
      uFogDensity: { value: stage?.fogDensity || 0.0016 },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunCol;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyBot;
      uniform vec3 uDeepCol;
      uniform vec3 uShallowCol;
      uniform vec3 uFogCol;
      uniform float uFogDensity;

      void main() {
        // Dual scrolling analytic ripple normals (zero extra texture fetch overhead on Quest 3S)
        vec2 pA = vWorldPos.xz * 0.085 + vec2(uTime * 0.42, -uTime * 0.28);
        vec2 pB = vWorldPos.xz * 0.145 + vec2(-uTime * 0.31, uTime * 0.37);
        float wA = sin(pA.x * 2.4 + cos(pA.y * 1.9));
        float wB = cos(pB.y * 2.8 - sin(pB.x * 2.1));
        vec3 N = normalize(vec3(
          (cos(pA.x * 2.4) * 0.12 + sin(pB.x * 2.1) * 0.09),
          1.0,
          (sin(pA.y * 1.9) * 0.12 + cos(pB.y * 2.8) * 0.09)
        ));

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 R = reflect(-V, N);
        float fresnel = pow(1.0 - max(0.0, dot(N, V)), 3.2);

        // Sky, sunlit cloud & ringed-planet warm reflection gradient
        vec3 skyRefl = mix(uSkyBot, uSkyTop, clamp(R.y * 1.6, 0.0, 1.0));
        float cloudGlint = smoothstep(0.35, 0.85, sin(R.x * 6.0 + uTime * 0.15) * cos(R.z * 5.0));
        skyRefl = mix(skyRefl, uSunCol * 1.15, cloudGlint * 0.24);

        // Crisp sun specular sparkle (roughness ~0.08 feel)
        vec3 H = normalize(normalize(uSunDir) + V);
        float spec = pow(max(0.0, dot(N, H)), 140.0) * 1.85;

        // Water depth & subtle shoreline/wave-crest foam
        float foamWave = smoothstep(0.66, 0.96, (wA * 0.5 + wB * 0.5) * 0.5 + 0.5);
        vec3 waterBase = mix(uDeepCol, uShallowCol, clamp(0.35 + (wA + wB) * 0.2, 0.0, 1.0));
        vec3 col = mix(waterBase, skyRefl, clamp(0.24 + fresnel * 0.72, 0.0, 0.94));
        col += uSunCol * spec;
        col = mix(col, vec3(0.92, 0.98, 1.0), foamWave * 0.18);

        // Atmospheric distance fog
        float dist = length(cameraPosition - vWorldPos);
        float fogF = 1.0 - exp(-pow(dist * uFogDensity, 2.0));
        col = mix(col, uFogCol, clamp(fogF, 0.0, 1.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

export function applyVerticalVertexAO(geo, minY, maxY, darkVal = 0.45, brightVal = 1.0) {
  const pos = geo.attributes.position;
  const count = pos.count;
  const colors = new Float32Array(count * 3);
  const span = Math.max(0.001, maxY - minY);
  for (let i = 0; i < count; i++) {
    const t = clamp((pos.getY(i) - minY) / span, 0, 1);
    const shade = lerp(darkVal, brightVal, Math.pow(t, 0.75));
    colors[i * 3] = shade;
    colors[i * 3 + 1] = shade;
    colors[i * 3 + 2] = shade;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export function createAegisBubbleMesh(radius, isCockpit = false) {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: aegisUniforms.uTime,
      uColorA: aegisUniforms.uColorA,
      uColorB: aegisUniforms.uColorB,
      uCenterFade: { value: isCockpit ? 0.03 : 0.12 },
    },
    vertexShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vNormalW = normalize(mat3(modelMatrix) * normal);
        vViewDir = normalize(cameraPosition - worldPos.xyz);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      varying vec3 vNormalW;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      uniform float uTime;
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uCenterFade;
      void main() {
        float fresnel = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 2.6);
        float hex = 0.5 + 0.5 * sin(vLocalPos.x * 8.0 + uTime * 3.0) * cos(vLocalPos.y * 8.0 - uTime * 2.4) * sin(vLocalPos.z * 8.0);
        vec3 col = mix(uColorA, uColorB, hex * 0.55 + fresnel * 0.35);
        float alpha = clamp(uCenterFade + fresnel * (0.62 + hex * 0.25), 0.0, 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
  return new THREE.Mesh(new THREE.SphereGeometry(radius, 28, 20), mat);
}

export function createWingGeometry(span, chordRoot, chordTip, sweep, thickness) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(span, -sweep);
  shape.lineTo(span, -sweep - chordTip);
  shape.lineTo(0, -chordRoot);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.35,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

// ---------------------------------------------------------------------------
// 5. POOLED INSTANCED PARTICLES & SHOCKWAVES (ZERO PER-FRAME ALLOCATION)
// ---------------------------------------------------------------------------
export const sparkParticles = [];
const MAX_SPARKS = 280;
const sparkGeo = new THREE.OctahedronGeometry(0.18, 0);
export const sparkInstanced = new THREE.InstancedMesh(
  sparkGeo,
  new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  }),
  MAX_SPARKS
);
sparkInstanced.frustumCulled = false;
scene.add(sparkInstanced);

for (let i = 0; i < MAX_SPARKS; i++) {
  sparkParticles.push({
    active: false,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    life: 0,
    maxLife: 0.5,
    scale: 1,
    gravity: 20,
  });
  _m4.makeScale(0, 0, 0);
  sparkInstanced.setMatrixAt(i, _m4);
}
sparkInstanced.instanceMatrix.needsUpdate = true;
let sparkCursor = 0;

export function spawnSpark(pos, vel, hexColor, maxLife = 0.35, scale = 1.0, gravity = 18) {
  const idx = sparkCursor;
  sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
  const p = sparkParticles[idx];
  p.active = true;
  p.pos.copy(pos);
  p.vel.copy(vel);
  p.life = 0;
  p.maxLife = maxLife;
  p.scale = scale;
  p.gravity = gravity;
  sparkInstanced.setColorAt(idx, _color.setHex(hexColor));
  if (sparkInstanced.instanceColor) sparkInstanced.instanceColor.needsUpdate = true;
}

export function spawnVoxelBurst(pos, hexColor, count = 18) {
  for (let i = 0; i < count; i++) {
    _v1.set((Math.random() - 0.5) * 16, 3 + Math.random() * 10, (Math.random() - 0.5) * 16);
    spawnSpark(pos, _v1, hexColor, 0.42 + Math.random() * 0.32, 1.35, 22);
  }
}

export const shockwaves = [];
const shockGeo = new THREE.RingGeometry(0.65, 1.0, 28);
shockGeo.rotateX(-Math.PI / 2);
for (let i = 0; i < 10; i++) {
  const swMesh = new THREE.Mesh(
    shockGeo,
    new THREE.MeshBasicMaterial({
      color: 0xf5c542,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  swMesh.visible = false;
  scene.add(swMesh);
  shockwaves.push({ mesh: swMesh, active: false, life: 0, maxLife: 0.45, maxScale: 6.5 });
}
let shockCursor = 0;

export function spawnShockwave(pos, hexColor = 0xf5c542, maxScale = 6.5) {
  const sw = shockwaves[shockCursor];
  shockCursor = (shockCursor + 1) % shockwaves.length;
  sw.active = true;
  sw.life = 0;
  sw.maxLife = 0.45;
  sw.maxScale = maxScale;
  sw.mesh.position.copy(pos);
  sw.mesh.position.y += 0.25;
  sw.mesh.scale.setScalar(0.5);
  sw.mesh.material.color.setHex(hexColor);
  sw.mesh.material.opacity = 0.92;
  sw.mesh.visible = true;
}

export function updateVFXPools(dt) {
  let sparksDirty = false;
  _q1.identity();
  for (let i = 0; i < MAX_SPARKS; i++) {
    const p = sparkParticles[i];
    if (!p.active) continue;
    sparksDirty = true;
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      _m4.makeScale(0, 0, 0);
      sparkInstanced.setMatrixAt(i, _m4);
      continue;
    }
    p.vel.y -= p.gravity * dt;
    p.pos.addScaledVector(p.vel, dt);
    const s = p.scale * (1 - p.life / p.maxLife);
    _v2.setScalar(Math.max(0.001, s));
    _m4.compose(p.pos, _q1, _v2);
    sparkInstanced.setMatrixAt(i, _m4);
  }
  if (sparksDirty) sparkInstanced.instanceMatrix.needsUpdate = true;

  for (const sw of shockwaves) {
    if (!sw.active) continue;
    sw.life += dt;
    if (sw.life >= sw.maxLife) {
      sw.active = false;
      sw.mesh.visible = false;
      continue;
    }
    const t = sw.life / sw.maxLife;
    sw.mesh.scale.setScalar(lerp(0.6, sw.maxScale, t));
    sw.mesh.material.opacity = 0.92 * (1 - t);
  }
}
