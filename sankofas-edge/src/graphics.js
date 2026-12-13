import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

export const _v1 = new THREE.Vector3();
export const _v2 = new THREE.Vector3();
export const _v3 = new THREE.Vector3();
export const _v4 = new THREE.Vector3();
export const _nockLocal = new THREE.Vector3();
export const _q1 = new THREE.Quaternion();
export const _m4 = new THREE.Matrix4();
export const _up = new THREE.Vector3(0, 1, 0);
export const _forward = new THREE.Vector3(0, 0, -1);
export const _raycaster = new THREE.Raycaster();
export const _colorA = new THREE.Color();
export const _colorB = new THREE.Color();

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * Injects a view-dependent Fresnel rim-light glow into any MeshStandardMaterial
 * so silhouettes pop crisply against the twilight sky.
 */
export function applyFresnelRim(material, rimColorHex = 0xf5c542, power = 2.8, strength = 0.85) {
  if (!material || material.userData?.hasFresnel) return material;
  material.userData = material.userData || {};
  material.userData.hasFresnel = true;
  const rimCol = new THREE.Color(rimColorHex);

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRimColor = { value: rimCol };
    shader.uniforms.uRimPower = { value: power };
    shader.uniforms.uRimStrength = { value: strength };

    shader.fragmentShader =
      `uniform vec3 uRimColor;\nuniform float uRimPower;\nuniform float uRimStrength;\n` +
      shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        vec3 fresnelViewDir = normalize(vViewPosition);
        float fresnelTerm = pow(1.0 - clamp(dot(normalize(normal), fresnelViewDir), 0.0, 1.0), uRimPower);
        gl_FragColor.rgb += uRimColor * fresnelTerm * uRimStrength;
        #include <dithering_fragment>
        `
      );
  };
  material.needsUpdate = true;
  return material;
}

const texLoader = new THREE.TextureLoader();

export function loadTexture(url, isColor = true, repeatX = 1, repeatY = 1) {
  const tex = texLoader.load(
    url,
    undefined,
    undefined,
    () => console.warn(`[Sankofa's Edge] Texture failed to load, using material fallback: ${url}`)
  );
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = 4;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  return tex;
}

export function loadPbrMaterialSet(prefix, options = {}) {
  const {
    repeat = [1, 1],
    color = 0xffffff,
    roughness = 0.85,
    metalness = 0.08,
    hasAo = false,
    vertexColors = true,
    rimColor = null,
    rimStrength = 0.65,
  } = options;

  const mat = new THREE.MeshStandardMaterial({
    color,
    map: loadTexture(`./textures/${prefix}_diff.jpg`, true, repeat[0], repeat[1]),
    normalMap: loadTexture(`./textures/${prefix}_nor.jpg`, false, repeat[0], repeat[1]),
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: loadTexture(`./textures/${prefix}_rough.jpg`, false, repeat[0], repeat[1]),
    roughness,
    metalness,
    vertexColors,
  });

  if (hasAo) {
    mat.aoMap = loadTexture(`./textures/${prefix}_ao.jpg`, false, repeat[0], repeat[1]);
    mat.aoMapIntensity = 0.85;
  }

  if (rimColor !== null) {
    applyFresnelRim(mat, rimColor, 2.6, rimStrength);
  }
  return mat;
}

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/');

const gltfLoader = new GLTFLoader();
gltfLoader.setDRACOLoader(dracoLoader);

export function loadDracoGlb(url, fallbackFactory = null, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finishFallback = (reason) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      console.warn(`[Sankofa's Edge] GLB fallback used for ${url}:`, reason);
      if (typeof fallbackFactory === 'function') {
        resolve(fallbackFactory());
      } else {
        resolve(new THREE.Group());
      }
    };

    const timer = setTimeout(() => finishFallback(`timeout after ${timeoutMs}ms`), timeoutMs);

    try {
      gltfLoader.load(
        url,
        (gltf) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve(gltf.scene);
        },
        undefined,
        (err) => {
          if (typeof fallbackFactory === 'function') {
            finishFallback(err?.message || err);
          } else {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
          }
        }
      );
    } catch (err) {
      finishFallback(err?.message || err);
    }
  });
}

export function createAdinkraTexture(style = 'ring', primary = '#f5c542', secondary = '#a855f7') {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.translate(size / 2, size / 2);

  const aura = ctx.createRadialGradient(0, 0, 20, 0, 0, 240);
  aura.addColorStop(0, 'rgba(245, 197, 66, 0.34)');
  aura.addColorStop(0.55, 'rgba(168, 85, 247, 0.16)');
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(0, 0, 240, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = primary;
  ctx.lineWidth = 10;
  for (let i = 0; i < 8; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, 206, (i * Math.PI) / 4 + 0.08, ((i + 1) * Math.PI) / 4 - 0.08);
    ctx.stroke();
  }

  ctx.strokeStyle = secondary;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(0, 0, 154, 0, Math.PI * 2);
  ctx.stroke();

  if (style === 'teleport') {
    ctx.fillStyle = primary;
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(0, -135);
      ctx.lineTo(18, -96);
      ctx.lineTo(-18, -96);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  } else if (style === 'bonus') {
    ctx.fillStyle = primary;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 === 0 ? 124 : 52;
      const a = (i * Math.PI) / 8;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.strokeStyle = primary;
    ctx.lineWidth = 9;
    for (let i = 0; i < 4; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 2);
      ctx.beginPath();
      ctx.moveTo(0, 48);
      ctx.lineTo(0, 146);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 96, 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.fillStyle = '#fff5cc';
  ctx.beginPath();
  ctx.arc(0, 0, 28, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function createSoftGlowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(255, 250, 230, 1.0)');
  g.addColorStop(0.32, 'rgba(245, 197, 66, 0.78)');
  g.addColorStop(0.7, 'rgba(168, 85, 247, 0.22)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export async function initGraphics() {
  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const fog = new THREE.FogExp2(0x24143e, 0.0068);
  scene.fog = fog;

  const playerRig = new THREE.Group();
  playerRig.position.set(0, 0, 7);
  scene.add(playerRig);

  const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.05, 320);
  camera.position.set(0, 1.65, 0);
  playerRig.add(camera);

  // True HDRI Image-Based Lighting (IBL) via RGBELoader + PMREMGenerator
  try {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    new RGBELoader().load(
      './textures/sky_twilight.hdr',
      (hdrTex) => {
        const envMap = pmrem.fromEquirectangular(hdrTex).texture;
        scene.environment = envMap;
        scene.environmentIntensity = 1.15;
        hdrTex.dispose();
        pmrem.dispose();
      },
      undefined,
      (err) => {
        console.warn("[Sankofa's Edge] HDRI sky failed to load, continuing with hemisphere/directional lighting:", err);
        pmrem.dispose();
      }
    );
  } catch (err) {
    console.warn("[Sankofa's Edge] PMREM/RGBELoader skipped:", err);
  }

  // Rich Indigo-Violet Bounce HemisphereLight + Warm Soft-Shadow Sun Light
  const hemiLight = new THREE.HemisphereLight(0xa78bfa, 0xe09638, 1.35);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffd27d, 1.85);
  sunLight.position.set(22, 34, -38);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 115;
  sunLight.shadow.camera.left = -28;
  sunLight.shadow.camera.right = 28;
  sunLight.shadow.camera.top = 28;
  sunLight.shadow.camera.bottom = -28;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const ambientLight = new THREE.AmbientLight(0x3a2463, 0.45);
  scene.add(ambientLight);

  // Golden-Twilight Sky Dome Shader
  const skyUniforms = { uTime: { value: 0 }, uEclipse: { value: 0 } };
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(220, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vWorldDir;
        uniform float uTime;
        uniform float uEclipse;
        float hash(vec3 p) {
          p = fract(p * 0.3183099 + 0.1);
          p *= 17.0;
          return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
        }
        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = dir.y;
          vec3 zenith = mix(vec3(0.05, 0.03, 0.16), vec3(0.02, 0.01, 0.07), uEclipse);
          vec3 midSky = mix(vec3(0.25, 0.13, 0.44), vec3(0.13, 0.05, 0.25), uEclipse);
          vec3 horizon = mix(vec3(0.95, 0.48, 0.25), vec3(0.58, 0.17, 0.34), uEclipse);
          vec3 abyss = mix(vec3(0.62, 0.35, 0.16), vec3(0.26, 0.11, 0.20), uEclipse);
          vec3 col = h >= 0.0
            ? mix(mix(horizon, midSky, smoothstep(0.0, 0.24, h)), zenith, smoothstep(0.20, 0.85, h))
            : mix(horizon, abyss, smoothstep(0.0, -0.35, h));
          if (h > 0.08) {
            float s = hash(floor(dir * 165.0));
            if (s > 0.992) {
              col += vec3(1.0, 0.92, 0.78) * (0.6 + 0.4 * sin(uTime * 2.2 + s * 120.0)) * smoothstep(0.08, 0.45, h) * 0.85;
            }
          }
          vec3 sunDir = normalize(vec3(0.22, 0.28, -0.92));
          float d = dot(dir, sunDir);
          float corona = pow(max(d, 0.0), 14.0) * mix(0.7, 1.1, uEclipse);
          float sunDisc = smoothstep(0.994, 0.997, d);
          float eclipseCore = smoothstep(0.9955, 0.9976, d);
          float rimRing = smoothstep(0.9925, 0.9958, d) - eclipseCore;
          col += vec3(1.0, 0.68, 0.28) * corona;
          col += vec3(1.0, 0.92, 0.72) * sunDisc * (1.0 - uEclipse * 0.95);
          col += vec3(1.0, 0.78, 0.32) * rimRing * uEclipse * 2.1;
          col = mix(col, vec3(0.03, 0.01, 0.06), eclipseCore * uEclipse);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
  );
  scene.add(skyDome);

  return { renderer, scene, fog, playerRig, camera, skyUniforms };
}
