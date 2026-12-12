/**
 * SANKOFA DRIFT VR: Zero-Login CC0 Asset Pipeline
 *
 * Reproducible Node.js script that:
 *   1. Downloads 5 verified CC0 equirectangular .hdr sky maps from Poly Haven.
 *   2. Downloads & sharp-optimizes real CC0 PBR texture sets (.webp, 1024px / 512px)
 *      plus high-detail alpha-cutout foliage atlases & Kente curbstone maps.
 *   3. Sculpts, smooth-shades, vertex-AO bakes, and Draco-compresses 11 .glb models
 *      into models/ using three + @gltf-transform + draco3dgltf.
 *   4. Copies self-hosted Draco WASM decoders into models/draco/.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { dedup, prune, draco } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const FORCE = process.argv.includes('--force');

const HDR_DIR = path.join(ROOT, 'textures', 'hdr');
const PBR_DIR = path.join(ROOT, 'textures', 'pbr');
const MODELS_DIR = path.join(ROOT, 'models');
const DRACO_DIR = path.join(MODELS_DIR, 'draco');

// ---------------------------------------------------------------------------
// 1. VERIFIED CC0 POLY HAVEN SOURCES (UNAUTHENTICATED DIRECT CDN)
// ---------------------------------------------------------------------------
const HDRI_SOURCES = [
  { name: 'meroe.hdr', url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/dikhololo_sunset_1k.hdr' },
  { name: 'serengeti.hdr', url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/grasslands_sunset_1k.hdr' },
  { name: 'kilimanjaro.hdr', url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/drakensberg_solitary_mountain_puresky_1k.hdr' },
  { name: 'victoria.hdr', url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/kloofendal_28d_misty_puresky_1k.hdr' },
  { name: 'caldera.hdr', url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/dikhololo_night_1k.hdr' },
];

const PBR_SOURCES = [
  {
    prefix: 'asphalt',
    size: 1024,
    maps: {
      albedo: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_diff_1k.jpg',
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/asphalt_02/asphalt_02_ao_1k.jpg',
    },
  },
  {
    prefix: 'red_dirt',
    size: 1024,
    maps: {
      albedo: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cracked_red_ground/cracked_red_ground_diff_1k.jpg',
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cracked_red_ground/cracked_red_ground_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cracked_red_ground/cracked_red_ground_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cracked_red_ground/cracked_red_ground_ao_1k.jpg',
    },
  },
  {
    prefix: 'volcanic',
    size: 1024,
    maps: {
      albedo: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/burned_ground_01/burned_ground_01_diff_1k.jpg',
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/burned_ground_01/burned_ground_01_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/burned_ground_01/burned_ground_01_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/burned_ground_01/burned_ground_01_ao_1k.jpg',
    },
  },
  {
    prefix: 'ice',
    size: 1024,
    maps: {
      albedo: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/snow_02/snow_02_diff_1k.jpg',
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/snow_02/snow_02_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/snow_02/snow_02_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/snow_02/snow_02_ao_1k.jpg',
    },
  },
  {
    prefix: 'stone_relief',
    size: 512,
    maps: {
      albedo: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_diff_1k.jpg',
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/cobblestone_02/cobblestone_02_ao_1k.jpg',
    },
  },
  {
    prefix: 'gold_metal',
    size: 512,
    maps: {
      albedo: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/metal_plate/metal_plate_diff_1k.jpg',
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/metal_plate/metal_plate_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/metal_plate/metal_plate_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/metal_plate/metal_plate_ao_1k.jpg',
    },
  },
  {
    prefix: 'carbon_weave',
    size: 512,
    maps: {
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/fabric_pattern_07/fabric_pattern_07_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/fabric_pattern_07/fabric_pattern_07_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/fabric_pattern_07/fabric_pattern_07_ao_1k.jpg',
    },
  },
  {
    prefix: 'bark',
    size: 512,
    maps: {
      albedo: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_02/bark_brown_02_diff_1k.jpg',
      normal: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_02/bark_brown_02_nor_gl_1k.jpg',
      roughness: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_02/bark_brown_02_rough_1k.jpg',
      ao: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_02/bark_brown_02_ao_1k.jpg',
    },
  },
];

async function fileReady(filePath) {
  if (FORCE) return false;
  try {
    const st = await fs.stat(filePath);
    return st.size > 256;
  } catch {
    return false;
  }
}

async function fetchBuffer(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function ensureDirectories() {
  await fs.mkdir(HDR_DIR, { recursive: true });
  await fs.mkdir(PBR_DIR, { recursive: true });
  await fs.mkdir(MODELS_DIR, { recursive: true });
  await fs.mkdir(DRACO_DIR, { recursive: true });
}

async function downloadHDRIs() {
  console.log('[1/4] Fetching CC0 equirectangular .hdr sky maps...');
  await Promise.all(
    HDRI_SOURCES.map(async ({ name, url }) => {
      const dest = path.join(HDR_DIR, name);
      if (await fileReady(dest)) {
        console.log(`  - cached ${name}`);
        return;
      }
      const buf = await fetchBuffer(url);
      await fs.writeFile(dest, buf);
      console.log(`  + downloaded ${name} (${(buf.length / 1024).toFixed(0)} KB)`);
    })
  );
}

async function downloadAndOptimizePBRTextures() {
  console.log('[2/4] Fetching & optimizing CC0 PBR textures to .webp...');
  const tasks = [];
  for (const set of PBR_SOURCES) {
    for (const [kind, url] of Object.entries(set.maps)) {
      const outPath = path.join(PBR_DIR, `${set.prefix}_${kind}.webp`);
      tasks.push(
        (async () => {
          if (await fileReady(outPath)) {
            return;
          }
          const srcBuf = await fetchBuffer(url);
          let img = sharp(srcBuf).resize(set.size, set.size, { fit: 'cover' });
          if (set.prefix === 'gold_metal' && kind === 'albedo') {
            img = img.modulate({ brightness: 1.12, saturation: 1.25 }).tint({ r: 245, g: 196, b: 68 });
          }
          await img.webp({ quality: 82, effort: 4 }).toFile(outPath);
          const st = await fs.stat(outPath);
          console.log(`  + ${set.prefix}_${kind}.webp (${(st.size / 1024).toFixed(0)} KB)`);
        })()
      );
    }
  }
  await Promise.all(tasks);

  // Botanical alpha-cutout foliage atlases & Afrofuturist Kente curbstone rasterized via sharp SVG
  await buildFoliageAndCurbAtlases();
}

async function buildFoliageAndCurbAtlases() {
  const leafSeeds = (count, opts) => {
    const parts = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + (i % 3) * 0.21;
      const r = opts.minR + ((i * 37) % 100) / 100 * (opts.maxR - opts.minR);
      const cx = 256 + Math.cos(a) * r;
      const cy = 256 + Math.sin(a) * r;
      const rot = (a * 180) / Math.PI + 90 + ((i % 5) - 2) * 14;
      const rx = opts.rx * (0.85 + ((i * 19) % 30) / 100);
      const ry = opts.ry * (0.85 + ((i * 23) % 30) / 100);
      const col = opts.palette[i % opts.palette.length];
      parts.push(
        `<g transform="translate(${cx.toFixed(1)},${cy.toFixed(1)}) rotate(${rot.toFixed(1)})">` +
          `<ellipse cx="0" cy="0" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="${col}" />` +
          `<line x1="0" y1="${(-ry * 0.85).toFixed(1)}" x2="0" y2="${(ry * 0.85).toFixed(1)}" stroke="${opts.vein}" stroke-width="2.2" opacity="0.65" />` +
        `</g>`
      );
    }
    return parts.join('');
  };

  const baobabSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <g opacity="0.98">
      ${leafSeeds(96, {
        minR: 18,
        maxR: 175,
        rx: 26,
        ry: 48,
        palette: ['#2f6b24', '#3d7f2c', '#4d9435', '#65a83b', '#27591d'],
        vein: '#9ad154',
      })}
    </g>
  </svg>`;

  const acaciaSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
    <g opacity="0.98">
      ${leafSeeds(140, {
        minR: 14,
        maxR: 196,
        rx: 13,
        ry: 34,
        palette: ['#4b7a24', '#5c8d2d', '#73a338', '#8ab342', '#3d661b'],
        vein: '#b8d464',
      })}
    </g>
  </svg>`;

  const fernFronds = [];
  for (let i = 0; i < 14; i++) {
    const angle = -78 + (i / 13) * 156;
    const h = 230 + (i % 4) * 35;
    const col = ['#15803d', '#16a34a', '#22c55e', '#4d7c0f'][i % 4];
    fernFronds.push(
      `<g transform="translate(256,492) rotate(${angle.toFixed(1)})">` +
        `<path d="M 0 0 Q -24 ${(-h * 0.5).toFixed(1)} 0 ${-h} Q 24 ${(-h * 0.5).toFixed(1)} 0 0 Z" fill="${col}" />` +
        `<line x1="0" y1="0" x2="0" y2="${-h + 16}" stroke="#86efac" stroke-width="2.5" opacity="0.6" />` +
      `</g>`
    );
  }
  const fernSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${fernFronds.join('')}</svg>`;

  const kenteRows = [];
  const colors = ['#dc2626', '#f5c542', '#10b981', '#141024'];
  for (let i = 0; i < 8; i++) {
    const y = i * 64;
    const c = colors[i % colors.length];
    kenteRows.push(`<rect x="0" y="${y}" width="512" height="64" fill="${c}" />`);
    kenteRows.push(`<rect x="0" y="${y}" width="512" height="5" fill="#fff8df" opacity="0.22" />`);
    kenteRows.push(`<rect x="0" y="${y + 58}" width="512" height="6" fill="#090714" opacity="0.4" />`);
    for (let x = 16; x < 512; x += 64) {
      kenteRows.push(`<polygon points="${x + 16},${y + 12} ${x + 32},${y + 32} ${x + 16},${y + 52} ${x},${y + 32}" fill="#090714" opacity="0.34" />`);
    }
  }
  const kenteSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${kenteRows.join('')}</svg>`;

  const customMaps = [
    ['foliage_baobab.webp', baobabSvg, true],
    ['foliage_acacia.webp', acaciaSvg, true],
    ['foliage_fern.webp', fernSvg, true],
    ['kente_curb_albedo.webp', kenteSvg, false],
  ];

  for (const [filename, svg, hasAlpha] of customMaps) {
    const outPath = path.join(PBR_DIR, filename);
    if (await fileReady(outPath)) continue;
    await sharp(Buffer.from(svg))
      .webp({ quality: 86, alphaQuality: hasAlpha ? 92 : 80 })
      .toFile(outPath);
    const st = await fs.stat(outPath);
    console.log(`  + ${filename} (${(st.size / 1024).toFixed(0)} KB)`);
  }
}

// ---------------------------------------------------------------------------
// 2. SCULPTED GEOMETRY & VERTEX-AO BAKING HELPERS (SMOOTH PS4-GRADE MESHES)
// ---------------------------------------------------------------------------

/** Normalize geometry attributes so mergeGeometries works reliably. */
function normalizeGeo(rawGeo) {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const pos = geo.getAttribute('position');
  if (!geo.getAttribute('uv')) {
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uvs[i * 2] = pos.getX(i) * 0.25 + 0.5;
      uvs[i * 2 + 1] = pos.getZ(i) * 0.25 + 0.5;
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  }
  geo.deleteAttribute('color');
  return geo;
}

/** Bake smooth hemisphere + cavity Vertex Ambient Occlusion into COLOR_0. */
function bakeVertexAO(geo, minShade = 0.44, maxShade = 1.0) {
  const pos = geo.getAttribute('position');
  const norm = geo.getAttribute('normal');
  geo.computeBoundingBox();
  const minY = geo.boundingBox.min.y;
  const spanY = Math.max(0.05, geo.boundingBox.max.y - minY);
  const colors = new Float32Array(pos.count * 3);

  for (let i = 0; i < pos.count; i++) {
    const yNorm = THREE.MathUtils.clamp((pos.getY(i) - minY) / spanY, 0, 1);
    const ny = norm ? norm.getY(i) : 0.5;
    const hemi = 0.5 + 0.5 * ny;
    const ao = THREE.MathUtils.clamp(minShade + (maxShade - minShade) * (0.48 * yNorm + 0.52 * hemi), minShade, maxShade);
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function mergeParts(parts) {
  const normalized = parts.map(normalizeGeo);
  const merged = mergeGeometries(normalized, false);
  if (!merged) throw new Error('mergeGeometries failed');
  merged.computeVertexNormals();
  return bakeVertexAO(merged);
}

/**
 * Smooth multi-station super-ellipse lofted hull along Z (front is -Z, rear is +Z).
 * Each station: { z, rx, ry, yOff, power, camber }
 */
function buildLoftedHull(stations, radialSegs = 28) {
  const ringCount = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s < ringCount; s++) {
    const st = stations[s];
    const p = st.power ?? 2.2;
    const vCoord = s / Math.max(1, ringCount - 1);
    for (let r = 0; r <= radialSegs; r++) {
      const u = r / radialSegs;
      const theta = u * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);
      const sx = Math.sign(cosT) * Math.pow(Math.abs(cosT), 2 / p) * st.rx;
      let sy = Math.sign(sinT) * Math.pow(Math.abs(sinT), 2 / p) * st.ry;
      if (st.flatBottom && sy < 0) sy *= 0.45;
      if (st.cockpitCut && sinT > 0.25) sy *= 0.35;
      positions.push(sx, sy + (st.yOff ?? 0), st.z);
      uvs.push(u, vCoord);
    }
  }

  const stride = radialSegs + 1;
  for (let s = 0; s < ringCount - 1; s++) {
    for (let r = 0; r < radialSegs; r++) {
      const a = s * stride + r;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth cambered swept airfoil wing (builds right side when side=1, mirrored when side=-1). */
function buildSweptAirfoil({ span, rootChord, tipChord, sweepZ, dihedralY, thickness, side = 1, stations = 10 }) {
  const segs = 16;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let s = 0; s <= stations; s++) {
    const t = s / stations;
    const x = side * t * span;
    const chord = THREE.MathUtils.lerp(rootChord, tipChord, t);
    const zLead = t * sweepZ;
    const yBase = t * dihedralY;
    const thick = thickness * THREE.MathUtils.lerp(1.0, 0.38, t);

    for (let r = 0; r <= segs; r++) {
      const u = r / segs;
      const ang = u * Math.PI * 2;
      const xc = 0.5 - 0.5 * Math.cos(ang); // 0 leading edge -> 1 trailing edge
      const profile = Math.sin(ang) * (0.28 + 0.72 * (1 - xc * 0.65));
      const z = zLead + (xc - 0.25) * chord;
      const y = yBase + profile * thick;
      positions.push(x, y, z);
      uvs.push(t, u);
    }
  }

  const stride = segs + 1;
  for (let s = 0; s < stations; s++) {
    for (let r = 0; r < segs; r++) {
      const a = s * stride + r;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      if (side > 0) {
        indices.push(a, b, d, b, c, d);
      } else {
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth Lathe nozzle / intake nacelle. */
function buildNozzleGeo(outerR, innerR, length, radialSegs = 22) {
  const pts = [
    new THREE.Vector2(innerR * 0.75, -length * 0.5),
    new THREE.Vector2(outerR * 0.92, -length * 0.48),
    new THREE.Vector2(outerR * 1.06, 0),
    new THREE.Vector2(outerR * 0.98, length * 0.48),
    new THREE.Vector2(innerR, length * 0.5),
    new THREE.Vector2(innerR * 0.85, length * 0.15),
    new THREE.Vector2(innerR * 0.72, -length * 0.45),
  ];
  const geo = new THREE.LatheGeometry(pts, radialSegs);
  geo.rotateX(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// ---------------------------------------------------------------------------
// 3. SCULPTED SOLAR SKIFFS & HERO COCKPIT DEFINITIONS
// ---------------------------------------------------------------------------
function buildSkiffKaeloParts() {
  const hull = mergeParts([
    buildLoftedHull([
      { z: -2.42, rx: 0.04, ry: 0.03, yOff: 0.36, power: 2.0 },
      { z: -2.05, rx: 0.30, ry: 0.16, yOff: 0.40, power: 2.2, flatBottom: true },
      { z: -1.35, rx: 0.56, ry: 0.25, yOff: 0.44, power: 2.4, flatBottom: true },
      { z: -0.55, rx: 0.72, ry: 0.30, yOff: 0.45, power: 2.3, cockpitCut: true },
      { z: 0.45, rx: 0.68, ry: 0.29, yOff: 0.46, power: 2.2, cockpitCut: true },
      { z: 1.35, rx: 0.54, ry: 0.25, yOff: 0.45, power: 2.2 },
      { z: 1.88, rx: 0.34, ry: 0.18, yOff: 0.44, power: 2.0 },
    ]),
    buildSweptAirfoil({ span: 1.48, rootChord: 1.45, tipChord: 0.46, sweepZ: 0.65, dihedralY: 0.14, thickness: 0.08, side: 1 }),
    buildSweptAirfoil({ span: 1.48, rootChord: 1.45, tipChord: 0.46, sweepZ: 0.65, dihedralY: 0.14, thickness: 0.08, side: -1 }),
  ]);

  const trim = mergeParts([
    buildSweptAirfoil({ span: 0.48, rootChord: 0.62, tipChord: 0.20, sweepZ: 0.32, dihedralY: 0.18, thickness: 0.045, side: 1 }).translate(0.32, 0.48, -1.55),
    buildSweptAirfoil({ span: 0.48, rootChord: 0.62, tipChord: 0.20, sweepZ: 0.32, dihedralY: 0.18, thickness: 0.045, side: -1 }).translate(-0.32, 0.48, -1.55),
    new THREE.TorusGeometry(0.18, 0.022, 10, 24).translate(0, 0.62, -1.72),
    buildSweptAirfoil({ span: 0.36, rootChord: 0.72, tipChord: 0.24, sweepZ: 0.35, dihedralY: 0.38, thickness: 0.036, side: 1 }).translate(0.45, 0.56, 1.05),
    buildSweptAirfoil({ span: 0.36, rootChord: 0.72, tipChord: 0.24, sweepZ: 0.35, dihedralY: 0.38, thickness: 0.036, side: -1 }).translate(-0.45, 0.56, 1.05),
  ]);

  const intake = mergeParts([
    buildNozzleGeo(0.22, 0.14, 0.68).translate(-0.56, 0.42, -0.82),
    buildNozzleGeo(0.22, 0.14, 0.68).translate(0.56, 0.42, -0.82),
  ]);

  const canopy = mergeParts([
    new THREE.SphereGeometry(0.46, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.95, 0.68, 1.85).translate(0, 0.64, -0.35),
  ]);

  const thruster_l = mergeParts([buildNozzleGeo(0.24, 0.16, 0.52).translate(-0.42, 0.45, 1.72)]);
  const thruster_r = mergeParts([buildNozzleGeo(0.24, 0.16, 0.52).translate(0.42, 0.45, 1.72)]);
  const cockpit_tub = mergeParts([
    new THREE.CylinderGeometry(0.48, 0.42, 0.16, 20).scale(1.0, 1, 1.75).translate(0, 0.52, -0.05),
  ]);

  return { hull, trim, intake, canopy, thruster_l, thruster_r, cockpit_tub };
}

function buildSkiffZuriParts() {
  const hull = mergeParts([
    buildLoftedHull([
      { z: -2.35, rx: 0.05, ry: 0.04, yOff: 0.38, power: 2.0 },
      { z: -1.85, rx: 0.26, ry: 0.15, yOff: 0.41, power: 2.1, flatBottom: true },
      { z: -1.05, rx: 0.52, ry: 0.24, yOff: 0.45, power: 2.2 },
      { z: -0.25, rx: 0.62, ry: 0.28, yOff: 0.46, power: 2.2, cockpitCut: true },
      { z: 0.75, rx: 0.56, ry: 0.26, yOff: 0.46, power: 2.2, cockpitCut: true },
      { z: 1.72, rx: 0.28, ry: 0.16, yOff: 0.44, power: 2.0 },
    ]),
    // Forward-swept gull-wing agility profile
    buildSweptAirfoil({ span: 1.56, rootChord: 1.25, tipChord: 0.36, sweepZ: -0.45, dihedralY: 0.24, thickness: 0.075, side: 1 }).translate(0, 0.44, 0.15),
    buildSweptAirfoil({ span: 1.56, rootChord: 1.25, tipChord: 0.36, sweepZ: -0.45, dihedralY: 0.24, thickness: 0.075, side: -1 }).translate(0, 0.44, 0.15),
  ]);

  const trim = mergeParts([
    buildSweptAirfoil({ span: 0.54, rootChord: 0.52, tipChord: 0.18, sweepZ: -0.18, dihedralY: 0.12, thickness: 0.04, side: 1 }).translate(0.24, 0.46, -1.62),
    buildSweptAirfoil({ span: 0.54, rootChord: 0.52, tipChord: 0.18, sweepZ: -0.18, dihedralY: 0.12, thickness: 0.04, side: -1 }).translate(-0.24, 0.46, -1.62),
    new THREE.TorusGeometry(0.24, 0.022, 10, 24).rotateX(Math.PI / 2).translate(0, 0.60, 0.85),
  ]);

  const intake = mergeParts([
    buildNozzleGeo(0.19, 0.12, 0.56).translate(-0.46, 0.44, -0.78),
    buildNozzleGeo(0.19, 0.12, 0.56).translate(0.46, 0.44, -0.78),
  ]);
  const canopy = mergeParts([
    new THREE.SphereGeometry(0.42, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.88, 0.65, 1.75).translate(0, 0.64, -0.28),
  ]);
  const thruster_l = mergeParts([buildNozzleGeo(0.21, 0.14, 0.48).translate(-0.34, 0.45, 1.65)]);
  const thruster_r = mergeParts([buildNozzleGeo(0.21, 0.14, 0.48).translate(0.34, 0.45, 1.65)]);
  const cockpit_tub = mergeParts([new THREE.CylinderGeometry(0.44, 0.38, 0.16, 20).scale(0.95, 1, 1.65).translate(0, 0.52, -0.05)]);
  return { hull, trim, intake, canopy, thruster_l, thruster_r, cockpit_tub };
}

function buildSkiffKwameParts() {
  const hull = mergeParts([
    // Central fuselage
    buildLoftedHull([
      { z: -2.50, rx: 0.14, ry: 0.08, yOff: 0.42, power: 2.6, flatBottom: true },
      { z: -1.75, rx: 0.46, ry: 0.24, yOff: 0.45, power: 2.6, flatBottom: true },
      { z: -0.60, rx: 0.68, ry: 0.31, yOff: 0.47, power: 2.5, cockpitCut: true },
      { z: 0.70, rx: 0.66, ry: 0.30, yOff: 0.47, power: 2.5, cockpitCut: true },
      { z: 1.85, rx: 0.46, ry: 0.22, yOff: 0.46, power: 2.4 },
    ]),
    // Twin catamaran outrigger pontoons
    buildLoftedHull([
      { z: -2.25, rx: 0.08, ry: 0.07, yOff: 0.36, power: 2.2 },
      { z: -1.45, rx: 0.24, ry: 0.18, yOff: 0.38, power: 2.4 },
      { z: 0.40, rx: 0.28, ry: 0.20, yOff: 0.38, power: 2.4 },
      { z: 1.75, rx: 0.22, ry: 0.16, yOff: 0.38, power: 2.2 },
    ]).translate(-0.96, 0, 0),
    buildLoftedHull([
      { z: -2.25, rx: 0.08, ry: 0.07, yOff: 0.36, power: 2.2 },
      { z: -1.45, rx: 0.24, ry: 0.18, yOff: 0.38, power: 2.4 },
      { z: 0.40, rx: 0.28, ry: 0.20, yOff: 0.38, power: 2.4 },
      { z: 1.75, rx: 0.22, ry: 0.16, yOff: 0.38, power: 2.2 },
    ]).translate(0.96, 0, 0),
    buildSweptAirfoil({ span: 1.38, rootChord: 1.55, tipChord: 0.72, sweepZ: 0.42, dihedralY: 0.06, thickness: 0.09, side: 1 }).translate(0, 0.44, -0.15),
    buildSweptAirfoil({ span: 1.38, rootChord: 1.55, tipChord: 0.72, sweepZ: 0.42, dihedralY: 0.06, thickness: 0.09, side: -1 }).translate(0, 0.44, -0.15),
  ]);

  const trim = mergeParts([
    new THREE.BoxGeometry(2.1, 0.07, 0.28).translate(0, 0.86, 1.38),
    new THREE.BoxGeometry(0.08, 0.42, 0.48).translate(-0.95, 0.66, 1.32),
    new THREE.BoxGeometry(0.08, 0.42, 0.48).translate(0.95, 0.66, 1.32),
    new THREE.TorusGeometry(0.28, 0.028, 10, 24).translate(0, 0.52, -1.95),
  ]);
  const intake = mergeParts([
    buildNozzleGeo(0.22, 0.14, 0.72).translate(-0.96, 0.42, -1.25),
    buildNozzleGeo(0.22, 0.14, 0.72).translate(0.96, 0.42, -1.25),
    buildNozzleGeo(0.18, 0.11, 0.62).translate(0, 0.50, -1.65),
  ]);
  const canopy = mergeParts([
    new THREE.SphereGeometry(0.48, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.96, 0.66, 1.75).translate(0, 0.66, -0.25),
  ]);
  const thruster_l = mergeParts([buildNozzleGeo(0.26, 0.17, 0.56).translate(-0.56, 0.46, 1.78)]);
  const thruster_r = mergeParts([buildNozzleGeo(0.26, 0.17, 0.56).translate(0.56, 0.46, 1.78)]);
  const cockpit_tub = mergeParts([new THREE.CylinderGeometry(0.48, 0.44, 0.16, 20).scale(1.02, 1, 1.7).translate(0, 0.54, -0.05)]);
  return { hull, trim, intake, canopy, thruster_l, thruster_r, cockpit_tub };
}

function buildSkiffNiaParts() {
  const hull = mergeParts([
    buildLoftedHull([
      { z: -2.28, rx: 0.05, ry: 0.04, yOff: 0.39, power: 2.0 },
      { z: -1.65, rx: 0.34, ry: 0.18, yOff: 0.43, power: 2.1 },
      { z: -0.65, rx: 0.64, ry: 0.27, yOff: 0.46, power: 2.2, cockpitCut: true },
      { z: 0.65, rx: 0.60, ry: 0.25, yOff: 0.46, power: 2.2, cockpitCut: true },
      { z: 1.62, rx: 0.32, ry: 0.17, yOff: 0.44, power: 2.0 },
    ]),
    buildSweptAirfoil({ span: 1.62, rootChord: 1.35, tipChord: 0.32, sweepZ: 0.88, dihedralY: 0.20, thickness: 0.075, side: 1 }).translate(0, 0.44, -0.22),
    buildSweptAirfoil({ span: 1.62, rootChord: 1.35, tipChord: 0.32, sweepZ: 0.88, dihedralY: 0.20, thickness: 0.075, side: -1 }).translate(0, 0.44, -0.22),
  ]);
  const trim = mergeParts([
    new THREE.TorusGeometry(0.42, 0.032, 12, 32).rotateX(Math.PI / 2).translate(0, 0.58, 1.32),
    new THREE.TorusGeometry(0.22, 0.02, 10, 24).translate(-1.05, 0.56, 0.55),
    new THREE.TorusGeometry(0.22, 0.02, 10, 24).translate(1.05, 0.56, 0.55),
  ]);
  const intake = mergeParts([
    buildNozzleGeo(0.20, 0.13, 0.58).translate(-0.52, 0.43, -0.86),
    buildNozzleGeo(0.20, 0.13, 0.58).translate(0.52, 0.43, -0.86),
  ]);
  const canopy = mergeParts([
    new THREE.SphereGeometry(0.44, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(0.9, 0.66, 1.78).translate(0, 0.64, -0.30),
  ]);
  const thruster_l = mergeParts([buildNozzleGeo(0.22, 0.15, 0.50).translate(-0.38, 0.46, 1.66)]);
  const thruster_r = mergeParts([buildNozzleGeo(0.22, 0.15, 0.50).translate(0.38, 0.46, 1.66)]);
  const cockpit_tub = mergeParts([new THREE.CylinderGeometry(0.45, 0.40, 0.16, 20).scale(0.98, 1, 1.68).translate(0, 0.52, -0.05)]);
  return { hull, trim, intake, canopy, thruster_l, thruster_r, cockpit_tub };
}

function buildCockpitHeroParts() {
  // Curved ergonomic cockpit cowling & nose hood sculpted cleanly around pilot sightline
  const hood = mergeParts([
    buildLoftedHull([
      { z: -2.42, rx: 0.06, ry: 0.04, yOff: 0.36, power: 2.0 },
      { z: -1.90, rx: 0.40, ry: 0.20, yOff: 0.40, power: 2.3, flatBottom: true },
      { z: -1.25, rx: 0.68, ry: 0.27, yOff: 0.44, power: 2.4, flatBottom: true },
      { z: -0.78, rx: 0.78, ry: 0.29, yOff: 0.45, power: 2.4, flatBottom: true },
    ]),
  ]);

  const bolsters = mergeParts([
    buildLoftedHull([
      { z: -0.95, rx: 0.14, ry: 0.14, yOff: 0.50, power: 2.2 },
      { z: -0.35, rx: 0.16, ry: 0.16, yOff: 0.50, power: 2.2 },
      { z: 0.35, rx: 0.15, ry: 0.15, yOff: 0.48, power: 2.2 },
    ]).translate(-0.62, 0, 0),
    buildLoftedHull([
      { z: -0.95, rx: 0.14, ry: 0.14, yOff: 0.50, power: 2.2 },
      { z: -0.35, rx: 0.16, ry: 0.16, yOff: 0.50, power: 2.2 },
      { z: 0.35, rx: 0.15, ry: 0.15, yOff: 0.48, power: 2.2 },
    ]).translate(0.62, 0, 0),
    new THREE.CylinderGeometry(0.76, 0.76, 0.16, 28, 1, true, Math.PI * 0.55, Math.PI * 0.90)
      .rotateX(-0.18)
      .translate(0, 0.54, 0.14),
  ]);

  const hud_visor = mergeParts([
    new THREE.TorusGeometry(0.56, 0.022, 10, 32, Math.PI * 0.68)
      .rotateZ(Math.PI * 0.16)
      .rotateX(-0.32)
      .scale(1.0, 0.48, 1.0)
      .translate(0, 0.62, -0.84),
  ]);

  const trim = mergeParts([
    new THREE.TorusGeometry(0.11, 0.015, 8, 20).rotateX(-0.55).rotateY(0.22).translate(-0.34, 0.57, -0.75),
    new THREE.TorusGeometry(0.11, 0.015, 8, 20).rotateX(-0.55).rotateY(-0.22).translate(0.34, 0.57, -0.75),
    new THREE.CylinderGeometry(0.016, 0.016, 1.15, 10).rotateX(Math.PI / 2).translate(-0.52, 0.61, -0.32),
    new THREE.CylinderGeometry(0.016, 0.016, 1.15, 10).rotateX(Math.PI / 2).translate(0.52, 0.61, -0.32),
  ]);

  return { hood, bolsters, hud_visor, trim };
}

// ---------------------------------------------------------------------------
// 4. SCULPTED AFRICAN BIOME PROPS (ORGANIC TRUNKS, ALPHA-CARDS, ARCHES)
// ---------------------------------------------------------------------------
function buildTaperedSplineTube(points, radiusStart, radiusEnd, tubularSegs = 16, radialSegs = 10) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegs, 1.0, radialSegs, false);
  const pos = geo.getAttribute('position');
  const ringStride = radialSegs + 1;
  for (let tIdx = 0; tIdx <= tubularSegs; tIdx++) {
    const t = tIdx / tubularSegs;
    const center = curve.getPointAt(t);
    const rad = THREE.MathUtils.lerp(radiusStart, radiusEnd, t) * (1.0 + 0.12 * Math.sin(t * Math.PI * 3));
    for (let r = 0; r < ringStride; r++) {
      const idx = tIdx * ringStride + r;
      const vx = (pos.getX(idx) - center.x) * rad + center.x;
      const vy = (pos.getY(idx) - center.y) * rad + center.y;
      const vz = (pos.getZ(idx) - center.z) * rad + center.z;
      pos.setXYZ(idx, vx, vy, vz);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function buildCurvedFoliageCard(cx, cy, cz, rx, ry, tiltX, tiltY) {
  const geo = new THREE.SphereGeometry(1, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58);
  geo.scale(rx, ry, rx);
  const pos = geo.getAttribute('position');
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const ux = pos.getX(i) / (2 * Math.max(0.1, rx)) + 0.5;
    const uz = pos.getZ(i) / (2 * Math.max(0.1, rx)) + 0.5;
    uvs[i * 2] = THREE.MathUtils.clamp(ux, 0.02, 0.98);
    uvs[i * 2 + 1] = THREE.MathUtils.clamp(uz, 0.02, 0.98);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.rotateX(tiltX);
  geo.rotateY(tiltY);
  geo.translate(cx, cy, cz);
  geo.computeVertexNormals();
  return geo;
}

function buildBaobabHeroParts() {
  const trunkParts = [
    buildTaperedSplineTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.15, 2.2, 0.1),
        new THREE.Vector3(-0.12, 4.8, -0.08),
        new THREE.Vector3(0.05, 7.2, 0.04),
      ],
      1.65,
      0.88,
      18,
      14
    ),
  ];
  const canopyParts = [];
  const branches = 6;
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + 0.25;
    const bx = Math.cos(a) * 3.1;
    const bz = Math.sin(a) * 3.1;
    const by = 8.4 + (i % 2) * 1.1;
    trunkParts.push(
      buildTaperedSplineTube(
        [
          new THREE.Vector3(Math.cos(a) * 0.4, 6.2, Math.sin(a) * 0.4),
          new THREE.Vector3(Math.cos(a) * 1.7, 7.4, Math.sin(a) * 1.7),
          new THREE.Vector3(bx, by, bz),
        ],
        0.58,
        0.22,
        10,
        9
      )
    );
    canopyParts.push(buildCurvedFoliageCard(bx, by + 0.35, bz, 2.4, 1.15, 0.14, a));
    canopyParts.push(buildCurvedFoliageCard(bx * 0.72, by + 0.95, bz * 0.72, 2.1, 1.05, -0.1, a + 1.1));
  }
  canopyParts.push(buildCurvedFoliageCard(0, 9.6, 0, 3.2, 1.35, 0, 0));
  return { trunk: mergeParts(trunkParts), canopy: mergeParts(canopyParts) };
}

function buildAcaciaCanopyParts() {
  const trunkParts = [
    buildTaperedSplineTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0.28, 2.1, -0.15),
        new THREE.Vector3(-0.18, 4.4, 0.14),
        new THREE.Vector3(0.04, 6.4, 0),
      ],
      0.56,
      0.28,
      14,
      10
    ),
  ];
  const canopyParts = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const ex = Math.cos(a) * 3.6;
    const ez = Math.sin(a) * 3.6;
    const ey = 7.4 + (i % 2) * 0.45;
    trunkParts.push(
      buildTaperedSplineTube(
        [
          new THREE.Vector3(0, 5.8, 0),
          new THREE.Vector3(ex * 0.52, 6.8, ez * 0.52),
          new THREE.Vector3(ex, ey, ez),
        ],
        0.24,
        0.09,
        8,
        8
      )
    );
    canopyParts.push(buildCurvedFoliageCard(ex, ey + 0.25, ez, 2.7, 0.65, 0.08, a));
  }
  canopyParts.push(buildCurvedFoliageCard(0, 7.95, 0, 3.8, 0.72, 0, 0.4));
  return { trunk: mergeParts(trunkParts), canopy: mergeParts(canopyParts) };
}

function buildMeroeArchParts() {
  const stoneParts = [
    // Stepped Nubian pylon pillars
    new THREE.BoxGeometry(2.6, 1.2, 2.6).translate(-5.2, 0.6, 0),
    new THREE.BoxGeometry(2.2, 10.6, 2.2).translate(-5.2, 6.2, 0),
    new THREE.BoxGeometry(2.6, 1.2, 2.6).translate(5.2, 0.6, 0),
    new THREE.BoxGeometry(2.2, 10.6, 2.2).translate(5.2, 6.2, 0),
    // Smooth chamfered curved arch crown
    new THREE.TorusGeometry(5.2, 0.92, 12, 28, Math.PI).translate(0, 11.2, 0),
    new THREE.BoxGeometry(13.2, 1.1, 2.5).translate(0, 11.5, 0),
  ];
  const goldParts = [
    new THREE.TorusGeometry(1.55, 0.14, 10, 28).translate(0, 13.6, 0),
    new THREE.OctahedronGeometry(0.68, 1).translate(0, 13.6, 0),
    new THREE.BoxGeometry(2.35, 0.28, 2.35).translate(-5.2, 8.8, 0),
    new THREE.BoxGeometry(2.35, 0.28, 2.35).translate(5.2, 8.8, 0),
  ];
  return { stone: mergeParts(stoneParts), gold_inlay: mergeParts(goldParts) };
}

function buildObsidianSpireParts() {
  const basaltParts = [];
  const magmaParts = [];
  const specs = [
    { x: 0, z: 0, rTop: 0.28, rBot: 2.1, h: 12.5, tx: 0.06, tz: -0.05 },
    { x: -1.6, z: 0.9, rTop: 0.22, rBot: 1.45, h: 8.8, tx: -0.14, tz: 0.12 },
    { x: 1.7, z: -0.7, rTop: 0.20, rBot: 1.35, h: 7.9, tx: 0.16, tz: -0.10 },
  ];
  specs.forEach((sp, idx) => {
    const col = new THREE.CylinderGeometry(sp.rTop, sp.rBot, sp.h, 6, 4);
    const pos = col.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      const twist = (y / sp.h) * 0.35;
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const nx = x * Math.cos(twist) - z * Math.sin(twist);
      const nz = x * Math.sin(twist) + z * Math.cos(twist);
      pos.setXYZ(i, nx, y + sp.h * 0.5, nz);
    }
    col.rotateX(sp.tx);
    col.rotateZ(sp.tz);
    col.translate(sp.x, 0, sp.z);
    col.computeVertexNormals();
    basaltParts.push(col);

    const vein = new THREE.CylinderGeometry(0.12, 0.42, sp.h * 0.72, 6);
    vein.rotateX(sp.tx);
    vein.rotateZ(sp.tz);
    vein.translate(sp.x + (idx === 0 ? 0.35 : 0.18), sp.h * 0.38, sp.z + 0.25);
    magmaParts.push(vein);
  });
  return { basalt: mergeParts(basaltParts), magma_vein: mergeParts(magmaParts) };
}

function buildCrystalClusterParts() {
  const rockBase = new THREE.DodecahedronGeometry(2.1, 1);
  rockBase.scale(1.3, 0.55, 1.15);
  rockBase.translate(0, 0.5, 0);
  rockBase.computeVertexNormals();

  const crystalParts = [];
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const h = i === 0 ? 5.6 : 2.8 + (i % 3) * 0.95;
    const r = i === 0 ? 0.72 : 0.42 + (i % 2) * 0.14;
    const shard = new THREE.CylinderGeometry(0.05, r, h, 6);
    shard.translate(0, h * 0.5, 0);
    if (i > 0) {
      shard.rotateZ(0.28 + (i % 2) * 0.16);
      shard.rotateY(a);
      shard.translate(Math.cos(a) * 0.9, 0.4, Math.sin(a) * 0.9);
    } else {
      shard.translate(0, 0.6, 0);
    }
    crystalParts.push(shard);
  }
  return { rock_base: mergeParts([rockBase]), crystal: mergeParts(crystalParts) };
}

function buildWaterfallCliffParts() {
  const rockParts = [];
  const mossParts = [];
  const tiers = [
    { rx: 5.5, ry: 3.4, rz: 4.8, y: 2.2, x: 0, z: 0 },
    { rx: 4.2, ry: 4.2, rz: 3.6, y: 6.0, x: -0.6, z: -0.3 },
    { rx: 3.1, ry: 3.6, rz: 2.8, y: 9.8, x: 0.4, z: 0.2 },
  ];
  for (const t of tiers) {
    const rock = new THREE.IcosahedronGeometry(1.0, 2);
    const pos = rock.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const jag = 1.0 + 0.18 * Math.sin(vx * 4.3 + vz * 3.7) * Math.cos(vy * 3.1);
      pos.setXYZ(i, vx * t.rx * jag, vy * t.ry * jag, vz * t.rz * jag);
    }
    rock.translate(t.x, t.y, t.z);
    rock.computeVertexNormals();
    rockParts.push(rock);

    const ledge = new THREE.CylinderGeometry(t.rx * 0.88, t.rx * 0.96, 0.55, 14);
    ledge.scale(1.0, 1.0, t.rz / t.rx);
    ledge.translate(t.x, t.y + t.ry * 0.72, t.z);
    mossParts.push(ledge);
  }
  return { rock: mergeParts(rockParts), moss_ledge: mergeParts(mossParts) };
}

// ---------------------------------------------------------------------------
// 5. EXPORT TO DRACO-COMPRESSED .GLB USING @gltf-transform
// ---------------------------------------------------------------------------
async function exportDracoGLB(io, modelName, namedGeometries) {
  const outPath = path.join(MODELS_DIR, `${modelName}.glb`);
  const doc = new Document();
  doc.createExtension(KHRDracoMeshCompression).setRequired(true);
  const buffer = doc.createBuffer();
  const scene = doc.createScene(modelName);

  for (const [partName, geo] of Object.entries(namedGeometries)) {
    const mesh = doc.createMesh(partName);
    const prim = doc.createPrimitive();

    const posArr = new Float32Array(geo.getAttribute('position').array);
    const normArr = new Float32Array(geo.getAttribute('normal').array);
    const uvArr = new Float32Array(geo.getAttribute('uv').array);
    const colArr = new Float32Array(geo.getAttribute('color').array);

    prim.setAttribute('POSITION', doc.createAccessor(`${partName}_pos`).setType('VEC3').setArray(posArr).setBuffer(buffer));
    prim.setAttribute('NORMAL', doc.createAccessor(`${partName}_norm`).setType('VEC3').setArray(normArr).setBuffer(buffer));
    prim.setAttribute('TEXCOORD_0', doc.createAccessor(`${partName}_uv`).setType('VEC2').setArray(uvArr).setBuffer(buffer));
    prim.setAttribute('COLOR_0', doc.createAccessor(`${partName}_col`).setType('VEC3').setArray(colArr).setBuffer(buffer));

    if (geo.index) {
      const idxSrc = geo.index.array;
      const idxArr = idxSrc.length > 65535 ? new Uint32Array(idxSrc) : new Uint16Array(idxSrc);
      prim.setIndices(doc.createAccessor(`${partName}_idx`).setType('SCALAR').setArray(idxArr).setBuffer(buffer));
    }

    mesh.addPrimitive(prim);
    const node = doc.createNode(partName).setMesh(mesh);
    scene.addChild(node);
  }

  await doc.transform(
    dedup(),
    prune(),
    draco({ method: 'edgebreaker', encodeSpeed: 5, decodeSpeed: 5 })
  );

  const glbBytes = await io.writeBinary(doc);
  await fs.writeFile(outPath, glbBytes);
  console.log(`  + ${modelName}.glb (${(glbBytes.length / 1024).toFixed(1)} KB, Draco edgebreaker)`);
}

async function buildSculptedGLBs() {
  console.log('[3/4] Sculpting, AO-baking, and Draco-compressing 11 .glb models...');
  const io = new NodeIO()
    .registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({
      'draco3d.encoder': await draco3d.createEncoderModule(),
      'draco3d.decoder': await draco3d.createDecoderModule(),
    });

  const modelCatalog = [
    ['skiff_kaelo', buildSkiffKaeloParts],
    ['skiff_zuri', buildSkiffZuriParts],
    ['skiff_kwame', buildSkiffKwameParts],
    ['skiff_nia', buildSkiffNiaParts],
    ['cockpit_hero', buildCockpitHeroParts],
    ['baobab_hero', buildBaobabHeroParts],
    ['acacia_canopy', buildAcaciaCanopyParts],
    ['meroe_arch', buildMeroeArchParts],
    ['obsidian_spire', buildObsidianSpireParts],
    ['crystal_cluster', buildCrystalClusterParts],
    ['waterfall_cliff', buildWaterfallCliffParts],
  ];

  for (const [name, builder] of modelCatalog) {
    await exportDracoGLB(io, name, builder());
  }
}

async function copyDracoDecoders() {
  console.log('[4/4] Copying self-hosted Draco WASM decoders...');
  const srcDir = path.join(ROOT, 'node_modules', 'three', 'examples', 'jsm', 'libs', 'draco', 'gltf');
  for (const file of ['draco_decoder.wasm', 'draco_decoder.js', 'draco_wasm_wrapper.js']) {
    await fs.copyFile(path.join(srcDir, file), path.join(DRACO_DIR, file));
  }
  console.log('  + Copied draco_decoder.wasm, draco_decoder.js, draco_wasm_wrapper.js');
}

async function main() {
  await ensureDirectories();
  await downloadHDRIs();
  await downloadAndOptimizePBRTextures();
  await buildSculptedGLBs();
  await copyDracoDecoders();
  console.log('Asset pipeline complete!');
}

main().catch((err) => {
  console.error('Asset pipeline failed:', err);
  process.exit(1);
});
