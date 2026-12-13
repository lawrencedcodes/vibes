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

  // Recessed interior parallax office/apartment window lighting map (512x512)
  const winCells = [];
  winCells.push('<rect width="512" height="512" fill="#090c14" />');
  const cols = 8;
  const rows = 10;
  const cellW = 512 / cols;
  const cellH = 512 / rows;
  const litPalette = ['#ffe4a8', '#ffd07a', '#f6ad55', '#bae6fd', '#38bdf8', '#fde68a'];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = (r * 31 + c * 17 + r * c * 7) % 100;
      const x = c * cellW + 5;
      const y = r * cellH + 5;
      const w = cellW - 10;
      const h = cellH - 10;
      if (seed < 26) {
        // Dark unlit room with subtle cool sky glass reflection
        winCells.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="#111827" />`);
        winCells.push(`<rect x="${x + 2}" y="${y + 2}" width="${w - 4}" height="${h * 0.35}" fill="#1e293b" opacity="0.6" />`);
      } else {
        const col = litPalette[seed % litPalette.length];
        const op = (0.55 + ((seed * 13) % 45) / 100).toFixed(2);
        // Faux interior parallax: bright ceiling band, warm mid room, darker sill/blinds
        winCells.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${col}" opacity="${op}" />`);
        winCells.push(`<rect x="${x}" y="${y}" width="${w}" height="${(h * 0.24).toFixed(1)}" fill="#ffffff" opacity="0.32" />`);
        winCells.push(`<rect x="${x}" y="${(y + h * 0.72).toFixed(1)}" width="${w}" height="${(h * 0.28).toFixed(1)}" fill="#1e1b2e" opacity="0.48" />`);
        if (seed % 3 === 0) {
          winCells.push(`<rect x="${x}" y="${y}" width="${(w * 0.38).toFixed(1)}" height="${h}" fill="#0f172a" opacity="0.34" />`);
        }
      }
      // Subtle vertical window mullion
      winCells.push(`<rect x="${(x + w * 0.5 - 1).toFixed(1)}" y="${y}" width="2" height="${h}" fill="#090c14" opacity="0.7" />`);
    }
  }
  const buildingWinSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${winCells.join('')}</svg>`;

  // Crisp yellow-and-black hazard striping & glowing chevron signage texture (512x256)
  const hazParts = ['<rect width="512" height="256" fill="#f5c542" />'];
  for (let i = -4; i < 14; i++) {
    const x = i * 56;
    hazParts.push(`<polygon points="${x},0 ${x + 28},0 ${x - 28},256 ${x - 56},256" fill="#11131a" />`);
  }
  hazParts.push('<rect x="0" y="0" width="512" height="12" fill="#11131a" />');
  hazParts.push('<rect x="0" y="244" width="512" height="12" fill="#11131a" />');
  const hazardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="256" viewBox="0 0 512 256">${hazParts.join('')}</svg>`;

  customMaps.push(
    ['building_windows_emissive.webp', buildingWinSvg, false],
    ['hazard_chevron_albedo.webp', hazardSvg, false]
  );

  for (const [filename, svg, hasAlpha] of customMaps) {
    const outPath = path.join(PBR_DIR, filename);
    if (await fileReady(outPath)) continue;
    await sharp(Buffer.from(svg))
      .webp({ quality: 86, alphaQuality: hasAlpha ? 92 : 80 })
      .toFile(outPath);
    const st = await fs.stat(outPath);
    console.log(`  + ${filename} (${(st.size / 1024).toFixed(0)} KB)`);
  }

  // High-contrast Glossy/Matte Paver Roughness & Normal Maps (1024x1024)
  // Polished stone tiles & damp reflection zones: 0.20-0.32; grout seams, tire rubber & dusty edges: 0.85-0.95
  const roughPath = path.join(PBR_DIR, 'paver_highcontrast_roughness.webp');
  const normPath = path.join(PBR_DIR, 'paver_highcontrast_normal.webp');
  if (!(await fileReady(roughPath)) || !(await fileReady(normPath))) {
    const S = 1024;
    const roughBuf = Buffer.alloc(S * S);
    const normBuf = Buffer.alloc(S * S * 3);
    const tileW = 128;
    const tileH = 128;
    for (let y = 0; y < S; y++) {
      const rowIdx = Math.floor(y / tileH);
      const ly = y % tileH;
      const offsetX = (rowIdx % 2) * (tileW >> 1);
      const uY = y / S;
      for (let x = 0; x < S; x++) {
        const sx = (x + offsetX) % S;
        const lx = sx % tileW;
        const colIdx = Math.floor(sx / tileW);
        const uX = x / S;

        const edgeX = Math.min(lx, tileW - 1 - lx);
        const edgeY = Math.min(ly, tileH - 1 - ly);
        const isGrout = edgeX < 4 || edgeY < 4;
        const isBevel = !isGrout && (edgeX < 9 || edgeY < 9);

        // Deterministic per-tile polish variation + broad damp reflection patches
        const tileHash = Math.sin(rowIdx * 127.1 + colIdx * 311.7) * 43758.5453;
        const tileRand = tileHash - Math.floor(tileHash);
        const grain = Math.sin(x * 0.37 + y * 0.29) * Math.cos(x * 0.19 - y * 0.41);
        const dampWave = Math.sin(uX * Math.PI * 4 + Math.cos(uY * Math.PI * 6) * 0.8) * 0.5 + 0.5;
        const edgeDust = Math.abs(uX - 0.5) > 0.42 ? (Math.abs(uX - 0.5) - 0.42) / 0.08 : 0;

        let roughVal;
        if (isGrout) {
          roughVal = 0.90 + grain * 0.04;
        } else if (isBevel) {
          roughVal = 0.62 + grain * 0.06;
        } else {
          // Polished stone pavers (0.21-0.31) with damp sheen patches & dusty outer edges
          const basePolish = 0.22 + tileRand * 0.11 + grain * 0.025;
          roughVal = dampWave > 0.56 ? Math.max(0.19, basePolish - 0.05) : basePolish + 0.04;
          roughVal = roughVal * (1 - edgeDust * 0.75) + 0.91 * (edgeDust * 0.75);
        }
        roughBuf[y * S + x] = Math.max(0, Math.min(255, Math.round(roughVal * 255)));

        // Tangent-space normal for beveled paver joints + subtle micro-grain
        let nx = grain * 0.04;
        let ny = -grain * 0.04;
        let nz = 1.0;
        if (isBevel) {
          if (lx < 9) nx -= 0.55;
          else if (lx > tileW - 10) nx += 0.55;
          if (ly < 9) ny -= 0.55;
          else if (ly > tileH - 10) ny += 0.55;
          nz = 0.75;
        } else if (isGrout) {
          nx = grain * 0.22;
          ny = -grain * 0.22;
          nz = 0.92;
        }
        const invLen = 1 / Math.hypot(nx, ny, nz);
        const pIdx = (y * S + x) * 3;
        normBuf[pIdx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
        normBuf[pIdx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
        normBuf[pIdx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      }
    }
    await sharp(roughBuf, { raw: { width: S, height: S, channels: 1 } })
      .webp({ quality: 84, effort: 4 })
      .toFile(roughPath);
    await sharp(normBuf, { raw: { width: S, height: S, channels: 3 } })
      .webp({ quality: 84, effort: 4 })
      .toFile(normPath);
    console.log('  + paver_highcontrast_roughness.webp & paver_highcontrast_normal.webp (1024x1024)');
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
// 4B. WORLD-DENSITY ARCHITECTURAL CLUSTERS, MONORAILS & BIOME MICRO-CLUTTER
// ---------------------------------------------------------------------------
function buildAfroCityBlockParts() {
  const facadeParts = [];
  const windowParts = [];
  const signParts = [];

  // Ground-floor colonnade plinth + arcade pillars
  const plinth = new THREE.BoxGeometry(14.5, 4.2, 11.2);
  plinth.translate(0, 2.1, 0);
  facadeParts.push(plinth);
  for (let i = -2; i <= 2; i++) {
    const col = new THREE.BoxGeometry(0.95, 4.2, 1.15);
    col.translate(i * 3.1, 2.1, 5.9);
    facadeParts.push(col);
  }
  const colonnadeLintel = new THREE.BoxGeometry(14.9, 0.85, 2.2);
  colonnadeLintel.translate(0, 4.35, 5.5);
  facadeParts.push(colonnadeLintel);

  // Main stepped Afrofuturist tower body + cantilevered balconies
  const mainTower = new THREE.BoxGeometry(12.6, 22.0, 9.6);
  mainTower.translate(0, 15.0, -0.3);
  facadeParts.push(mainTower);

  const crown = new THREE.BoxGeometry(8.8, 5.2, 7.2);
  crown.translate(-1.2, 28.4, -0.5);
  facadeParts.push(crown);

  // Cantilevered mid-rise balcony ledges & sun-louvers
  for (let fl = 0; fl < 4; fl++) {
    const by = 8.4 + fl * 4.4;
    const balc = new THREE.BoxGeometry(13.6, 0.42, 1.65);
    balc.translate(0, by, 5.1);
    facadeParts.push(balc);
    const rail = new THREE.BoxGeometry(13.4, 0.72, 0.14);
    rail.translate(0, by + 0.56, 5.82);
    facadeParts.push(rail);
  }

  // Rooftop AC / solar condenser units & communication mast
  for (let i = 0; i < 3; i++) {
    const unit = new THREE.BoxGeometry(1.9, 1.35, 1.6);
    unit.translate(2.6 + i * 1.1 - 1.5, 26.7, -1.8 + (i % 2) * 2.2);
    facadeParts.push(unit);
  }
  const solarTilt = new THREE.BoxGeometry(4.8, 0.16, 3.2);
  solarTilt.rotateX(-0.34);
  solarTilt.translate(-1.2, 31.6, -0.4);
  facadeParts.push(solarTilt);

  // Recessed emissive window bays (front, back, left, right)
  const winFront = new THREE.PlaneGeometry(11.4, 20.0);
  winFront.translate(0, 15.2, 4.56);
  windowParts.push(winFront);

  const winBack = new THREE.PlaneGeometry(11.4, 20.0);
  winBack.rotateY(Math.PI);
  winBack.translate(0, 15.2, -5.16);
  windowParts.push(winBack);

  const winLeft = new THREE.PlaneGeometry(8.4, 20.0);
  winLeft.rotateY(-Math.PI / 2);
  winLeft.translate(-6.36, 15.2, -0.3);
  windowParts.push(winLeft);

  const winRight = new THREE.PlaneGeometry(8.4, 20.0);
  winRight.rotateY(Math.PI / 2);
  winRight.translate(6.36, 15.2, -0.3);
  windowParts.push(winRight);

  // Storefront glowing awning strip + vertical Adinkra/neon signage blades
  const awningGlow = new THREE.BoxGeometry(13.2, 0.36, 0.28);
  awningGlow.translate(0, 4.35, 6.62);
  signParts.push(awningGlow);

  const bladeR = new THREE.BoxGeometry(0.28, 12.5, 1.85);
  bladeR.translate(6.95, 16.5, 4.8);
  signParts.push(bladeR);

  const bladeL = new THREE.BoxGeometry(0.28, 8.2, 1.45);
  bladeL.translate(-6.95, 12.2, 4.8);
  signParts.push(bladeL);

  const crownHalo = new THREE.BoxGeometry(9.2, 0.35, 7.6);
  crownHalo.translate(-1.2, 30.85, -0.5);
  signParts.push(crownHalo);

  return {
    facade: mergeParts(facadeParts),
    windows: mergeParts(windowParts),
    neon_sign: mergeParts(signParts),
  };
}

function buildMonorailBridgeParts() {
  const structParts = [];
  const glowParts = [];

  // Span width = 46m across the circuit (X from -23 to +23), deck at Y = 14.5m
  const deck = new THREE.BoxGeometry(48.0, 1.6, 5.2);
  deck.translate(0, 14.5, 0);
  structParts.push(deck);

  const keel = new THREE.BoxGeometry(46.0, 1.1, 2.8);
  keel.translate(0, 13.3, 0);
  structParts.push(keel);

  // Twin sculpted suspension pylons at X = ±19.5
  for (const side of [-1, 1]) {
    const px = side * 19.5;
    for (const pz of [-2.4, 2.4]) {
      const leg = new THREE.BoxGeometry(1.7, 29.0, 1.5);
      leg.translate(px, 14.5, pz);
      structParts.push(leg);
    }
    const crossTop = new THREE.BoxGeometry(2.1, 1.6, 7.2);
    crossTop.translate(px, 28.4, 0);
    structParts.push(crossTop);

    const crossMid = new THREE.BoxGeometry(1.8, 1.2, 6.6);
    crossMid.translate(px, 21.0, 0);
    structParts.push(crossMid);

    // Stay cables from pylon apex to deck
    for (let c = 1; c <= 3; c++) {
      const targetX = px - side * c * 4.8;
      const dx = targetX - px;
      const dy = 14.9 - 28.0;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      for (const pz of [-2.3, 2.3]) {
        const cable = new THREE.CylinderGeometry(0.08, 0.08, len, 6);
        cable.rotateZ(ang - Math.PI / 2);
        cable.translate((px + targetX) * 0.5, (28.0 + 14.9) * 0.5, pz);
        structParts.push(cable);
      }
    }
  }

  // Glowing maglev guide rails & transit strip
  for (const rz of [-2.68, 2.68]) {
    const rail = new THREE.BoxGeometry(47.8, 0.34, 0.24);
    rail.translate(0, 14.8, rz);
    glowParts.push(rail);
  }
  const beaconL = new THREE.BoxGeometry(1.2, 0.5, 5.8);
  beaconL.translate(-19.5, 29.4, 0);
  const beaconR = new THREE.BoxGeometry(1.2, 0.5, 5.8);
  beaconR.translate(19.5, 29.4, 0);
  glowParts.push(beaconL, beaconR);

  return {
    structure: mergeParts(structParts),
    rail_glow: mergeParts(glowParts),
  };
}

function buildPitClutterPackParts() {
  // 1. Yellow-and-black hazard bollard + jersey barrier cluster
  const bollardParts = [];
  const barrier = new THREE.BoxGeometry(2.6, 0.92, 0.58);
  barrier.translate(0, 0.46, 0);
  bollardParts.push(barrier);
  for (const bx of [-1.55, 1.55]) {
    const post = new THREE.CylinderGeometry(0.14, 0.17, 1.05, 8);
    post.translate(bx, 0.525, 0);
    bollardParts.push(post);
  }

  // 2. Stacked energy-cell cargo crates + power junction box + tool cart + cable conduit
  const crateParts = [];
  const crateA = new THREE.BoxGeometry(1.4, 1.0, 1.1);
  crateA.translate(-0.75, 0.5, 0);
  const crateB = new THREE.BoxGeometry(1.15, 0.85, 0.95);
  crateB.rotateY(0.24);
  crateB.translate(-0.68, 1.42, 0.04);
  const juncBox = new THREE.BoxGeometry(0.85, 1.45, 0.65);
  juncBox.translate(0.75, 0.725, -0.15);
  const toolCart = new THREE.BoxGeometry(0.95, 0.82, 0.58);
  toolCart.translate(1.85, 0.48, 0.22);
  const conduit = new THREE.CylinderGeometry(0.08, 0.08, 3.2, 6);
  conduit.rotateZ(Math.PI / 2);
  conduit.translate(0.35, 0.08, 0.75);
  crateParts.push(crateA, crateB, juncBox, toolCart, conduit);

  // 3. Concrete jersey planter with sculpted tropical palm fronds
  const planterParts = [];
  const tub = new THREE.BoxGeometry(2.4, 0.72, 1.05);
  tub.translate(0, 0.36, 0);
  planterParts.push(tub);
  const stem = new THREE.CylinderGeometry(0.12, 0.2, 2.2, 7);
  stem.translate(0, 1.75, 0);
  planterParts.push(stem);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const frond = new THREE.ConeGeometry(0.45, 1.75, 4);
    frond.scale(1.0, 1.0, 0.22);
    frond.rotateX(1.18);
    frond.rotateY(a);
    frond.translate(Math.sin(a) * 0.78, 2.65, Math.cos(a) * 0.78);
    planterParts.push(frond);
  }

  // 4. Holographic / reflective turn chevron gantry board
  const chevParts = [];
  const mastL = new THREE.CylinderGeometry(0.09, 0.11, 2.4, 6);
  mastL.translate(-1.1, 1.2, 0);
  const mastR = new THREE.CylinderGeometry(0.09, 0.11, 2.4, 6);
  mastR.translate(1.1, 1.2, 0);
  const board = new THREE.BoxGeometry(2.8, 1.15, 0.16);
  board.translate(0, 2.1, 0);
  chevParts.push(mastL, mastR, board);

  return {
    bollard: mergeParts(bollardParts),
    crates: mergeParts(crateParts),
    planter: mergeParts(planterParts),
    chevron: mergeParts(chevParts),
  };
}

function buildSerengetiRuinsParts() {
  const stoneParts = [];
  const canopyParts = [];

  const wall = new THREE.BoxGeometry(6.8, 2.2, 0.95);
  wall.translate(0, 1.1, -1.2);
  stoneParts.push(wall);
  for (const cx of [-2.8, -0.6, 2.6]) {
    const h = cx === -0.6 ? 4.8 : 3.4;
    const col = new THREE.CylinderGeometry(0.42, 0.56, h, 8);
    col.translate(cx, h * 0.5, 0.8);
    stoneParts.push(col);
  }
  const lintel = new THREE.BoxGeometry(3.4, 0.65, 1.05);
  lintel.rotateZ(0.08);
  lintel.translate(-1.7, 3.8, 0.8);
  stoneParts.push(lintel);

  // Market canopy awning + poles
  for (const px of [-2.2, 2.2]) {
    for (const pz of [-1.2, 1.6]) {
      const pole = new THREE.CylinderGeometry(0.07, 0.08, 3.2, 6);
      pole.translate(px + 2.8, 1.6, pz);
      canopyParts.push(pole);
    }
  }
  const roof = new THREE.BoxGeometry(4.8, 0.14, 3.2);
  roof.rotateX(0.18);
  roof.translate(2.8, 3.25, 0.2);
  canopyParts.push(roof);

  return {
    stone: mergeParts(stoneParts),
    canopy: mergeParts(canopyParts),
  };
}

function buildAlpineStationParts() {
  const stationParts = [];
  const fenceParts = [];

  // Angled alpine research dome/shelter + radar mast
  const hull = new THREE.CylinderGeometry(2.4, 3.0, 2.8, 8);
  hull.translate(0, 1.4, 0);
  const cap = new THREE.CylinderGeometry(1.2, 2.4, 1.1, 8);
  cap.translate(0, 3.35, 0);
  const mast = new THREE.CylinderGeometry(0.1, 0.16, 4.8, 6);
  mast.translate(1.8, 2.4, -1.2);
  const dish = new THREE.ConeGeometry(0.95, 0.45, 10);
  dish.rotateX(-1.1);
  dish.translate(1.8, 4.6, -0.9);
  stationParts.push(hull, cap, mast, dish);

  // Slatted alpine snow-fence
  for (const fx of [-2.4, 0, 2.4]) {
    const post = new THREE.BoxGeometry(0.16, 1.7, 0.16);
    post.translate(fx, 0.85, 0);
    fenceParts.push(post);
  }
  for (const fy of [0.55, 1.0, 1.45]) {
    const slat = new THREE.BoxGeometry(5.4, 0.18, 0.08);
    slat.translate(0, fy, 0.1);
    fenceParts.push(slat);
  }

  return {
    station: mergeParts(stationParts),
    fence: mergeParts(fenceParts),
  };
}

function buildVictoriaWalkwayParts() {
  const woodParts = [];
  const rockParts = [];

  // Wooden suspension walkway deck + rope posts
  const deck = new THREE.BoxGeometry(7.2, 0.28, 2.4);
  deck.translate(0, 1.25, 0);
  woodParts.push(deck);
  for (const px of [-3.2, 0, 3.2]) {
    for (const pz of [-1.05, 1.05]) {
      const post = new THREE.CylinderGeometry(0.11, 0.14, 2.6, 6);
      post.translate(px, 1.3, pz);
      woodParts.push(post);
    }
  }
  for (const rz of [-1.05, 1.05]) {
    const rail = new THREE.CylinderGeometry(0.05, 0.05, 6.8, 6);
    rail.rotateZ(Math.PI / 2);
    rail.translate(0, 2.35, rz);
    woodParts.push(rail);
  }

  // Mist-drenched mossy boulders
  const b1 = new THREE.IcosahedronGeometry(1.7, 1);
  b1.scale(1.3, 0.78, 1.1);
  b1.translate(-2.4, 0.9, 2.4);
  const b2 = new THREE.IcosahedronGeometry(1.2, 1);
  b2.scale(1.2, 0.85, 1.0);
  b2.translate(2.2, 0.65, -2.2);
  rockParts.push(b1, b2);

  return {
    wood: mergeParts(woodParts),
    moss_rock: mergeParts(rockParts),
  };
}

function buildCalderaRigParts() {
  const rigParts = [];
  const glowParts = [];

  // Basalt retaining wall + steel geothermal drill derrick
  const wall = new THREE.BoxGeometry(7.6, 2.6, 1.4);
  wall.translate(0, 1.3, -1.8);
  rigParts.push(wall);

  const base = new THREE.BoxGeometry(3.8, 1.1, 3.8);
  base.translate(0, 0.55, 0.6);
  rigParts.push(base);

  for (const sx of [-1.4, 1.4]) {
    for (const sz of [-1.4, 1.4]) {
      const strut = new THREE.CylinderGeometry(0.12, 0.22, 9.6, 6);
      strut.rotateZ(sx * 0.08);
      strut.rotateX(-sz * 0.08);
      strut.translate(sx * 0.75, 5.2, 0.6 + sz * 0.75);
      rigParts.push(strut);
    }
  }
  const drillPipe = new THREE.CylinderGeometry(0.32, 0.36, 9.0, 8);
  drillPipe.translate(0, 4.8, 0.6);
  rigParts.push(drillPipe);

  // Geothermal heat vents & warning collar
  const ventRing = new THREE.TorusGeometry(0.85, 0.16, 8, 16);
  ventRing.rotateX(Math.PI / 2);
  ventRing.translate(0, 1.35, 0.6);
  const beacon = new THREE.CylinderGeometry(0.45, 0.45, 0.45, 8);
  beacon.translate(0, 9.9, 0.6);
  glowParts.push(ventRing, beacon);

  return {
    rig: mergeParts(rigParts),
    heat_glow: mergeParts(glowParts),
  };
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
  console.log('[3/4] Sculpting, AO-baking, and Draco-compressing 18 .glb models...');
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
    ['afro_city_block', buildAfroCityBlockParts],
    ['monorail_bridge', buildMonorailBridgeParts],
    ['pit_clutter_pack', buildPitClutterPackParts],
    ['serengeti_ruins', buildSerengetiRuinsParts],
    ['alpine_station', buildAlpineStationParts],
    ['victoria_walkway', buildVictoriaWalkwayParts],
    ['caldera_rig', buildCalderaRigParts],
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

async function buildLaunchBrandingAssets() {
  console.log('[5/5] Generating custom SVG favicon & 1200x630 Open Graph preview card...');
  const faviconPath = path.join(ROOT, 'favicon.svg');
  const ogPath = path.join(ROOT, 'textures', 'og-preview.jpg');

  const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#140c29"/>
      <stop offset="100%" stop-color="#07050f"/>
    </linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fff3b0"/>
      <stop offset="50%" stop-color="#f5c542"/>
      <stop offset="100%" stop-color="#b45309"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#bg)"/>
  <rect x="2.5" y="2.5" width="59" height="59" rx="12" fill="none" stroke="#f5c542" stroke-width="2" opacity="0.65"/>
  <circle cx="32" cy="34" r="21" fill="none" stroke="#38bdf8" stroke-width="1.6" stroke-dasharray="6 4" opacity="0.7"/>
  <path d="M32 8 L52 49 L39 43 L32 54 L25 43 L12 49 Z" fill="url(#gold)"/>
  <path d="M32 16 L38 36 L32 33 L26 36 Z" fill="#0b0818"/>
  <circle cx="32" cy="27" r="3.2" fill="#38bdf8"/>
</svg>`;
  await fs.writeFile(faviconPath, faviconSvg, 'utf8');

  const ogSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0d0622"/>
      <stop offset="48%" stop-color="#3c1863"/>
      <stop offset="78%" stop-color="#c2410c"/>
      <stop offset="100%" stop-color="#f59e0b"/>
    </linearGradient>
    <radialGradient id="sun" cx="50%" cy="54%" r="34%">
      <stop offset="0%" stop-color="#fff8d6" stop-opacity="1"/>
      <stop offset="32%" stop-color="#f5c542" stop-opacity="0.88"/>
      <stop offset="68%" stop-color="#f97316" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#f97316" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="road" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#171129"/>
      <stop offset="100%" stop-color="#090612"/>
    </linearGradient>
    <linearGradient id="goldText" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fff8db"/>
      <stop offset="55%" stop-color="#f5c542"/>
      <stop offset="100%" stop-color="#d97706"/>
    </linearGradient>
  </defs>
  <rect width="1200" height="630" fill="url(#sky)"/>
  <rect width="1200" height="630" fill="url(#sun)"/>
  <!-- Distant Afrofuturist Neo-Meroe Skyline Silhouettes -->
  <g fill="#120926" opacity="0.86">
    <rect x="40" y="240" width="66" height="165"/>
    <polygon points="120,405 162,215 204,405"/>
    <rect x="218" y="265" width="74" height="140"/>
    <rect x="910" y="255" width="78" height="150"/>
    <polygon points="1002,405 1044,205 1086,405"/>
    <rect x="1100" y="235" width="66" height="170"/>
  </g>
  <!-- Sweeping Perspective Track Ribbon -->
  <polygon points="505,375 695,375 1130,630 70,630" fill="url(#road)"/>
  <polygon points="500,375 516,375 125,630 62,630" fill="#f5c542" opacity="0.9"/>
  <polygon points="684,375 700,375 1138,630 1075,630" fill="#f5c542" opacity="0.9"/>
  <polygon points="595,375 605,375 628,630 572,630" fill="#38bdf8" opacity="0.82"/>
  <!-- Stylized Solar Skiff Silhouette & Plasma Thrusters -->
  <g transform="translate(600,486)">
    <ellipse cx="0" cy="46" rx="145" ry="18" fill="#000000" opacity="0.58"/>
    <polygon points="0,-68 132,34 46,18 0,44 -46,18 -132,34" fill="#18122b" stroke="#f5c542" stroke-width="4"/>
    <polygon points="0,-54 44,12 0,24 -44,12" fill="url(#goldText)"/>
    <ellipse cx="-48" cy="24" rx="22" ry="11" fill="#38bdf8"/>
    <ellipse cx="48" cy="24" rx="22" ry="11" fill="#38bdf8"/>
    <ellipse cx="-48" cy="24" rx="10" ry="5" fill="#ffffff"/>
    <ellipse cx="48" cy="24" rx="10" ry="5" fill="#ffffff"/>
  </g>
  <!-- Top Kente Accent Bar -->
  <rect x="0" y="0" width="1200" height="10" fill="#f5c542"/>
  <rect x="240" y="0" width="180" height="10" fill="#dc2626"/>
  <rect x="600" y="0" width="180" height="10" fill="#10b981"/>
  <rect x="920" y="0" width="160" height="10" fill="#38bdf8"/>
  <!-- High-Contrast Typography Card -->
  <rect x="74" y="42" width="1052" height="222" rx="20" fill="#090616" fill-opacity="0.72" stroke="#f5c542" stroke-opacity="0.55" stroke-width="2"/>
  <text x="600" y="96" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="800" letter-spacing="8" fill="#38bdf8">META QUEST 3S · WEBXR · DESKTOP · MOBILE</text>
  <text x="600" y="172" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="76" font-weight="900" letter-spacing="4" fill="url(#goldText)">SANKOFA DRIFT VR</text>
  <text x="600" y="218" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="28" font-weight="800" letter-spacing="5" fill="#fff8df">SOLAR SKIFF GRAND PRIX</text>
  <text x="600" y="250" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-size="18" font-weight="600" letter-spacing="2" fill="#cbd5e1">NEO-MEROË · SERENGETI · KILIMANJARO · VICTORIA FALLS · OBSIDIAN CALDERA</text>
</svg>`;

  await sharp(Buffer.from(ogSvg))
    .jpeg({ quality: 90, mozjpeg: true })
    .toFile(ogPath);
  const st = await fs.stat(ogPath);
  console.log(`  + favicon.svg & textures/og-preview.jpg (${(st.size / 1024).toFixed(0)} KB, 1200x630)`);
}

async function main() {
  await ensureDirectories();
  await downloadHDRIs();
  await downloadAndOptimizePBRTextures();
  await buildSculptedGLBs();
  await copyDracoDecoders();
  await buildLaunchBrandingAssets();
  console.log('Asset pipeline complete!');
}

main().catch((err) => {
  console.error('Asset pipeline failed:', err);
  process.exit(1);
});
