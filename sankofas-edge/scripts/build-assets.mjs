#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { Document, NodeIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression } from '@gltf-transform/extensions';
import { draco, quantize, weld } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const MODELS_DIR = path.join(ROOT, 'models');
const TEXTURES_DIR = path.join(ROOT, 'textures');

// -----------------------------------------------------------------------------
// 1. Zero-Login CC0 Asset Sources (Poly Haven Direct CDN)
// -----------------------------------------------------------------------------
const CC0_DOWNLOADS = [
  {
    file: 'sky_twilight.hdr',
    url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/sunset_in_the_chalk_quarry_1k.hdr',
  },
  // Carved Sandstone
  { file: 'sandstone_diff.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sandstone_blocks_05/sandstone_blocks_05_diff_1k.jpg' },
  { file: 'sandstone_nor.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sandstone_blocks_05/sandstone_blocks_05_nor_gl_1k.jpg' },
  { file: 'sandstone_rough.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sandstone_blocks_05/sandstone_blocks_05_rough_1k.jpg' },
  { file: 'sandstone_ao.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sandstone_blocks_05/sandstone_blocks_05_ao_1k.jpg' },
  // Inlaid Stone Floor Tiles
  { file: 'tiles_diff.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/stone_tiles_02/stone_tiles_02_diff_1k.jpg' },
  { file: 'tiles_nor.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/stone_tiles_02/stone_tiles_02_nor_gl_1k.jpg' },
  { file: 'tiles_rough.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/stone_tiles_02/stone_tiles_02_rough_1k.jpg' },
  { file: 'tiles_ao.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/stone_tiles_02/stone_tiles_02_ao_1k.jpg' },
  // Gold-Veined Obsidian / Basalt Rock
  { file: 'obsidian_diff.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rock_06/rock_06_diff_1k.jpg' },
  { file: 'obsidian_nor.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rock_06/rock_06_nor_gl_1k.jpg' },
  { file: 'obsidian_rough.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/rock_06/rock_06_rough_1k.jpg' },
  // Weathered Wood Bark
  { file: 'bark_diff.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_02/bark_brown_02_diff_1k.jpg' },
  { file: 'bark_nor.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_02/bark_brown_02_nor_gl_1k.jpg' },
  { file: 'bark_rough.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/bark_brown_02/bark_brown_02_rough_1k.jpg' },
  // Brushed 24k Gold / Metal
  { file: 'gold_diff.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/metal_plate/metal_plate_diff_1k.jpg' },
  { file: 'gold_nor.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/metal_plate/metal_plate_nor_gl_1k.jpg' },
  { file: 'gold_rough.jpg', url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/metal_plate/metal_plate_rough_1k.jpg' },
];

async function downloadCC0Assets(force = false) {
  await fs.mkdir(TEXTURES_DIR, { recursive: true });
  for (const item of CC0_DOWNLOADS) {
    const outPath = path.join(TEXTURES_DIR, item.file);
    if (!force) {
      try {
        const stat = await fs.stat(outPath);
        if (stat.size > 1024) continue;
      } catch {
        // Needs download
      }
    }
    const res = await fetch(item.url);
    if (!res.ok) {
      throw new Error(`Failed to fetch ${item.url}: ${res.status} ${res.statusText}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(outPath, buf);
    console.log(`  downloaded ${item.file} (${(buf.length / 1024).toFixed(1)} KB)`);
  }
}

// -----------------------------------------------------------------------------
// 2. Geometry & Vertex-AO Baking Helpers
// -----------------------------------------------------------------------------
function bakeVertexAO(geometry, aoFn) {
  const pos = geometry.attributes.position;
  const nor = geometry.attributes.normal;
  const colors = new Float32Array(pos.count * 3);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    if (nor) n.fromBufferAttribute(nor, i);
    else n.set(0, 1, 0);
    const ao = Math.max(0.22, Math.min(1.0, aoFn(v, n)));
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao;
    colors[i * 3 + 2] = ao;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function makeTaperedTube(points, radiusStart, radiusEnd, tubularSegments = 20, radialSegments = 10) {
  const curve = new THREE.CatmullRomCurve3(points);
  const geo = new THREE.TubeGeometry(curve, tubularSegments, 1.0, radialSegments, false);
  const pos = geo.attributes.position;
  const ringVerts = radialSegments + 1;
  for (let tIdx = 0; tIdx <= tubularSegments; tIdx++) {
    const t = tIdx / tubularSegments;
    const center = curve.getPointAt(t);
    const r = radiusStart + (radiusEnd - radiusStart) * t;
    for (let rIdx = 0; rIdx < ringVerts; rIdx++) {
      const i = tIdx * ringVerts + rIdx;
      const x = pos.getX(i) - center.x;
      const y = pos.getY(i) - center.y;
      const z = pos.getZ(i) - center.z;
      pos.setXYZ(i, center.x + x * r, center.y + y * r, center.z + z * r);
    }
  }
  geo.computeVertexNormals();
  return geo;
}

function makeExtrudedBevelPolygon(sides, radius, depth, bevel = 0.08, innerHoleRatio = 0) {
  const shape = new THREE.Shape();
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
    const x = Math.cos(a) * radius;
    const y = Math.sin(a) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();

  if (innerHoleRatio > 0) {
    const hole = new THREE.Path();
    const hr = radius * innerHoleRatio;
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + Math.PI / sides;
      const x = Math.cos(a) * hr;
      const y = Math.sin(a) * hr;
      if (i === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    }
    hole.closePath();
    shape.holes.push(hole);
  }

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geo.rotateX(-Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

// -----------------------------------------------------------------------------
// 3. THREE.Group -> gltf-transform Document + Draco Compression Exporter
// -----------------------------------------------------------------------------
async function createNodeIO() {
  const io = new NodeIO()
    .registerExtensions([KHRDracoMeshCompression])
    .registerDependencies({
      'draco3d.decoder': await draco3d.createDecoderModule(),
      'draco3d.encoder': await draco3d.createEncoderModule(),
    });
  return io;
}

async function exportGroupToDracoGlb(io, rootGroup, outFile) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('Scene');
  const matCache = new Map();

  function toGlbMaterial(threeMat) {
    if (!threeMat) threeMat = new THREE.MeshStandardMaterial({ color: 0xffffff });
    if (matCache.has(threeMat)) return matCache.get(threeMat);

    const m = doc.createMaterial(threeMat.name || 'Mat');
    const col = threeMat.color ? threeMat.color : new THREE.Color(0xffffff);
    const alpha = threeMat.opacity !== undefined ? threeMat.opacity : 1.0;
    m.setBaseColorFactor([col.r, col.g, col.b, alpha]);
    m.setMetallicFactor(threeMat.metalness ?? 0.1);
    m.setRoughnessFactor(threeMat.roughness ?? 0.6);
    if (threeMat.emissive && threeMat.emissiveIntensity !== 0) {
      const em = threeMat.emissive;
      const ei = threeMat.emissiveIntensity ?? 1.0;
      m.setEmissiveFactor([
        Math.min(1, em.r * ei),
        Math.min(1, em.g * ei),
        Math.min(1, em.b * ei),
      ]);
    }
    if (threeMat.side === THREE.DoubleSide) m.setDoubleSided(true);
    if (threeMat.transparent) m.setAlphaMode('BLEND');
    matCache.set(threeMat, m);
    return m;
  }

  function convertNode(obj, parentGlbNode) {
    const node = doc.createNode(obj.name || '');
    node.setTranslation([obj.position.x, obj.position.y, obj.position.z]);
    node.setRotation([obj.quaternion.x, obj.quaternion.y, obj.quaternion.z, obj.quaternion.w]);
    node.setScale([obj.scale.x, obj.scale.y, obj.scale.z]);

    if (obj.isMesh && obj.geometry) {
      let geo = obj.geometry;
      if (!geo.attributes.normal) geo.computeVertexNormals();
      if (!geo.attributes.color) {
        bakeVertexAO(geo, () => 1.0);
      }

      const prim = doc.createPrimitive();
      const posArr = new Float32Array(geo.attributes.position.array);
      const norArr = new Float32Array(geo.attributes.normal.array);
      const colArr = new Float32Array(geo.attributes.color.array);

      prim.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(posArr).setBuffer(buffer));
      prim.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(norArr).setBuffer(buffer));
      prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(colArr).setBuffer(buffer));

      if (geo.attributes.uv) {
        const uvArr = new Float32Array(geo.attributes.uv.array);
        prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(uvArr).setBuffer(buffer));
      }

      if (geo.index) {
        const idxSrc = geo.index.array;
        const idxArr = idxSrc instanceof Uint32Array ? new Uint32Array(idxSrc) : new Uint16Array(idxSrc);
        prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(idxArr).setBuffer(buffer));
      }

      prim.setMaterial(toGlbMaterial(obj.material));
      const mesh = doc.createMesh(obj.name || 'Mesh');
      mesh.addPrimitive(prim);
      node.setMesh(mesh);
    }

    if (parentGlbNode) parentGlbNode.addChild(node);
    else scene.addChild(node);

    for (const child of obj.children) {
      convertNode(child, node);
    }
  }

  rootGroup.updateMatrixWorld(true);
  for (const child of rootGroup.children) {
    convertNode(child, null);
  }

  await doc.transform(
    weld({ tolerance: 0.0001 }),
    quantize(),
    draco({ method: 'edgebreaker' })
  );

  await fs.mkdir(MODELS_DIR, { recursive: true });
  const outPath = path.join(MODELS_DIR, outFile);
  await io.write(outPath, doc);
  const stat = await fs.stat(outPath);
  console.log(`  built ${outFile} (${(stat.size / 1024).toFixed(1)} KB, Draco compressed)`);
}

// -----------------------------------------------------------------------------
// 4. Sculpted Multi-Part GLB Builders
// -----------------------------------------------------------------------------
const MATS = {
  obsidian: new THREE.MeshStandardMaterial({ name: 'Obsidian', color: 0x221933, roughness: 0.38, metalness: 0.45 }),
  sandstone: new THREE.MeshStandardMaterial({ name: 'Sandstone', color: 0xc28e5c, roughness: 0.78, metalness: 0.06 }),
  gold: new THREE.MeshStandardMaterial({ name: 'Gold24k', color: 0xf5c542, roughness: 0.22, metalness: 0.90, emissive: 0x5c3a04, emissiveIntensity: 0.35 }),
  violetEnergy: new THREE.MeshStandardMaterial({ name: 'VioletEnergy', color: 0xb975ff, roughness: 0.2, metalness: 0.3, emissive: 0xa855f7, emissiveIntensity: 1.25 }),
  solarCore: new THREE.MeshStandardMaterial({ name: 'SolarCore', color: 0xffe484, roughness: 0.15, metalness: 0.2, emissive: 0xffc83d, emissiveIntensity: 1.4 }),
  bark: new THREE.MeshStandardMaterial({ name: 'BaobabBark', color: 0x704c36, roughness: 0.88, metalness: 0.03 }),
  foliage: new THREE.MeshStandardMaterial({ name: 'BaobabLeaf', color: 0x457d39, roughness: 0.74, metalness: 0.04, side: THREE.DoubleSide }),
  skin: new THREE.MeshStandardMaterial({ name: 'BrownSkin', color: 0x6f4128, roughness: 0.62, metalness: 0.03, emissive: 0x240f07, emissiveIntensity: 0.18 }),
  palm: new THREE.MeshStandardMaterial({ name: 'PalmSkin', color: 0x885438, roughness: 0.58, metalness: 0.02 }),
  nail: new THREE.MeshStandardMaterial({ name: 'Nail', color: 0xa17056, roughness: 0.34, metalness: 0.05 }),
};

function buildSolarBow() {
  const root = new THREE.Group();

  // Ergonomic sculpted recurve riser
  const riserGeo = makeTaperedTube(
    [
      new THREE.Vector3(0, -0.17, 0.02),
      new THREE.Vector3(0, -0.08, -0.015),
      new THREE.Vector3(0, 0.0, -0.022),
      new THREE.Vector3(0, 0.08, -0.015),
      new THREE.Vector3(0, 0.17, 0.02),
    ],
    0.020,
    0.020,
    18,
    12
  );
  bakeVertexAO(riserGeo, (v) => 0.72 + Math.abs(v.y) * 1.4);
  const riser = new THREE.Mesh(riserGeo, MATS.obsidian);
  riser.name = 'Riser';
  root.add(riser);

  // Sculpted 24k gold grip collar & Adinkra guard
  const gripGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.020, -0.06),
      new THREE.Vector2(0.026, -0.03),
      new THREE.Vector2(0.023, 0.0),
      new THREE.Vector2(0.026, 0.03),
      new THREE.Vector2(0.020, 0.06),
    ],
    16
  );
  const grip = new THREE.Mesh(gripGeo, MATS.gold);
  grip.position.z = -0.02;
  grip.name = 'GripCollar';
  root.add(grip);

  // Carved Adinkra filigree sight ring
  const sightRing = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.0055, 10, 28), MATS.gold);
  sightRing.position.set(0.028, 0.13, -0.058);
  sightRing.name = 'SightRing';
  root.add(sightRing);

  const sightInner = new THREE.Mesh(new THREE.TorusGeometry(0.024, 0.003, 8, 20), MATS.violetEnergy);
  sightInner.position.copy(sightRing.position);
  sightInner.name = 'SightInner';
  root.add(sightInner);

  // Articulated Upper & Lower Recurve Limbs
  for (const dir of [1, -1]) {
    const limbPivot = new THREE.Group();
    limbPivot.name = dir === 1 ? 'UpperLimb' : 'LowerLimb';
    limbPivot.position.set(0, dir * 0.15, 0.015);

    const limbGeo = makeTaperedTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, dir * 0.16, 0.035),
        new THREE.Vector3(0, dir * 0.33, 0.095),
        new THREE.Vector3(0, dir * 0.44, 0.072),
      ],
      0.019,
      0.0085,
      20,
      10
    );
    bakeVertexAO(limbGeo, (v) => 0.65 + Math.abs(v.y) * 0.8);
    const limbMesh = new THREE.Mesh(limbGeo, MATS.obsidian);
    limbPivot.add(limbMesh);

    // Gold inlay spine along outer curve of limb
    const inlayGeo = makeTaperedTube(
      [
        new THREE.Vector3(0, dir * 0.04, -0.01),
        new THREE.Vector3(0, dir * 0.22, 0.045),
        new THREE.Vector3(0, dir * 0.39, 0.078),
      ],
      0.007,
      0.0035,
      14,
      8
    );
    const inlayMesh = new THREE.Mesh(inlayGeo, MATS.gold);
    limbPivot.add(inlayMesh);

    const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.022, 1), MATS.solarCore);
    tip.scale.set(0.75, 1.3, 0.75);
    tip.position.set(0, dir * 0.44, 0.072);
    tip.name = dir === 1 ? 'UpperTip' : 'LowerTip';
    limbPivot.add(tip);

    root.add(limbPivot);
  }

  return root;
}

function buildSolarArrow() {
  const root = new THREE.Group();

  // Tapered aerodynamic shaft along +Z
  const shaftGeo = makeTaperedTube(
    [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.36), new THREE.Vector3(0, 0, 0.70)],
    0.006,
    0.0075,
    12,
    8
  );
  const shaft = new THREE.Mesh(shaftGeo, MATS.gold);
  root.add(shaft);

  // Crystal-tipped plasma broadhead
  const headGeo = new THREE.OctahedronGeometry(0.026, 0);
  headGeo.scale(0.85, 0.55, 2.2);
  const head = new THREE.Mesh(headGeo, MATS.solarCore);
  head.position.z = 0.75;
  root.add(head);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.011, 0.0035, 6, 14), MATS.obsidian);
  collar.position.z = 0.69;
  root.add(collar);

  // 3 swept aerodynamic fletching fins
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0);
  finShape.lineTo(0.11, 0);
  finShape.lineTo(0.13, 0.026);
  finShape.lineTo(0.02, 0.022);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.0025, bevelEnabled: false });
  finGeo.rotateY(-Math.PI / 2);

  for (let i = 0; i < 3; i++) {
    const fin = new THREE.Mesh(finGeo, MATS.violetEnergy);
    fin.position.z = 0.03;
    fin.rotation.z = (i * Math.PI * 2) / 3;
    root.add(fin);
  }

  return root;
}

function buildGauntletHand() {
  const hand = new THREE.Group();

  // Sculpted Afrofuturist wrist vambrace cuff
  const vambraceGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.030, 0.075),
      new THREE.Vector2(0.033, 0.115),
      new THREE.Vector2(0.037, 0.155),
      new THREE.Vector2(0.031, 0.165),
    ],
    18
  );
  vambraceGeo.rotateX(Math.PI / 2);
  vambraceGeo.scale(0.76, 1.04, 1.0);
  bakeVertexAO(vambraceGeo, (v) => 0.72 + (v.z > 0.1 ? 0.25 : 0));
  const vambrace = new THREE.Mesh(vambraceGeo, MATS.obsidian);
  hand.add(vambrace);

  const cuffTrim = new THREE.Mesh(new THREE.TorusGeometry(0.031, 0.004, 8, 22), MATS.gold);
  cuffTrim.scale.set(0.76, 1.04, 1.0);
  cuffTrim.position.set(0.002, -0.002, 0.082);
  hand.add(cuffTrim);

  // Smooth brown human wrist & contoured metacarpal palm
  const wrist = new THREE.Mesh(new THREE.CapsuleGeometry(0.024, 0.04, 8, 14), MATS.skin);
  wrist.rotation.x = Math.PI / 2;
  wrist.scale.set(0.75, 1.02, 1.0);
  wrist.position.set(0.002, -0.002, 0.056);
  hand.add(wrist);

  const dorsalPalm = new THREE.Mesh(new THREE.SphereGeometry(0.044, 18, 14), MATS.skin);
  dorsalPalm.scale.set(0.35, 0.88, 1.04);
  dorsalPalm.position.set(0.003, -0.002, 0.010);
  hand.add(dorsalPalm);

  const innerPalm = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 12), MATS.palm);
  innerPalm.scale.set(0.26, 0.80, 0.92);
  innerPalm.position.set(-0.006, -0.003, 0.008);
  hand.add(innerPalm);

  const knuckleBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.0126, 0.052, 8, 14), MATS.skin);
  knuckleBridge.position.set(0.001, 0, -0.030);
  hand.add(knuckleBridge);

  const thenarPad = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), MATS.skin);
  thenarPad.scale.set(0.62, 0.78, 1.18);
  thenarPad.position.set(-0.007, 0.019, 0.021);
  thenarPad.rotation.set(0.22, 0, -0.24);
  hand.add(thenarPad);

  const makeSeg = (r, len) => {
    const seg = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 10), MATS.skin);
    seg.rotation.x = -Math.PI / 2;
    seg.position.z = -len * 0.5;
    return seg;
  };

  const fingerSpecs = [
    { y: 0.0272, z: -0.033, splay: 0.045, r: [0.0086, 0.0077, 0.0068], l: [0.032, 0.021, 0.016] },
    { y: 0.0092, z: -0.037, splay: 0.012, r: [0.0091, 0.0081, 0.0071], l: [0.036, 0.024, 0.017] },
    { y: -0.0094, z: -0.034, splay: -0.020, r: [0.0085, 0.0076, 0.0067], l: [0.033, 0.022, 0.016] },
    { y: -0.0268, z: -0.028, splay: -0.065, r: [0.0074, 0.0066, 0.0058], l: [0.026, 0.017, 0.014] },
  ];

  fingerSpecs.forEach((fs, idx) => {
    const fRoot = new THREE.Group();
    fRoot.name = `Finger${idx}`;
    fRoot.position.set(0, fs.y, fs.z);
    fRoot.rotation.x = fs.splay;

    const prox = new THREE.Group();
    prox.name = `Finger${idx}_Prox`;
    prox.add(makeSeg(fs.r[0], fs.l[0]));

    const mid = new THREE.Group();
    mid.name = `Finger${idx}_Mid`;
    mid.position.z = -fs.l[0];
    mid.add(makeSeg(fs.r[1], fs.l[1]));

    const dist = new THREE.Group();
    dist.name = `Finger${idx}_Dist`;
    dist.position.z = -fs.l[1];
    dist.add(makeSeg(fs.r[2], fs.l[2]));

    const nail = new THREE.Mesh(new THREE.SphereGeometry(fs.r[2] * 0.80, 8, 6), MATS.nail);
    nail.scale.set(0.22, 0.78, 1.06);
    nail.position.set(fs.r[2] * 0.86, 0, -fs.l[2] * 0.66);
    dist.add(nail);

    mid.add(dist);
    prox.add(mid);
    fRoot.add(prox);
    hand.add(fRoot);
  });

  const thumbRoot = new THREE.Group();
  thumbRoot.name = 'ThumbRoot';
  thumbRoot.position.set(-0.008, 0.024, 0.018);
  thumbRoot.rotation.set(0.56, 0.34, 0);
  thumbRoot.add(makeSeg(0.010, 0.029));

  const thumbDist = new THREE.Group();
  thumbDist.name = 'ThumbDist';
  thumbDist.position.z = -0.029;
  thumbDist.add(makeSeg(0.0086, 0.023));

  const thumbNail = new THREE.Mesh(new THREE.SphereGeometry(0.0072, 8, 6), MATS.nail);
  thumbNail.scale.set(0.24, 0.82, 1.08);
  thumbNail.position.set(0.0076, 0, -0.015);
  thumbDist.add(thumbNail);

  thumbRoot.add(thumbDist);
  hand.add(thumbRoot);

  return hand;
}

function buildSacredBaobab() {
  const root = new THREE.Group();

  // Deeply sculpted fluted ancient Baobab trunk
  const profile = [
    new THREE.Vector2(2.2, -13.0),
    new THREE.Vector2(3.8, -4.0),
    new THREE.Vector2(4.6, 0.0),
    new THREE.Vector2(3.8, 4.6),
    new THREE.Vector2(3.9, 9.5),
    new THREE.Vector2(3.2, 14.2),
    new THREE.Vector2(2.1, 17.0),
    new THREE.Vector2(0.8, 18.8),
  ];
  const trunkGeo = new THREE.LatheGeometry(profile, 28);
  const pos = trunkGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const a = Math.atan2(z, x);
    const twist = a + y * 0.06;
    const flute = 1 + Math.sin(twist * 7) * 0.08 + Math.cos(twist * 3 - y * 0.12) * 0.05;
    pos.setXYZ(i, x * flute, y, z * flute);
  }
  trunkGeo.computeVertexNormals();
  bakeVertexAO(trunkGeo, (v) => 0.45 + Math.min(0.55, Math.max(0, (v.y + 4) / 22)));
  const trunk = new THREE.Mesh(trunkGeo, MATS.bark);
  trunk.name = 'BaobabTrunk';
  root.add(trunk);

  // 7 twisted organic root buttresses
  for (let r = 0; r < 7; r++) {
    const a = (r / 7) * Math.PI * 2 + 0.2;
    const rGeo = makeTaperedTube(
      [
        new THREE.Vector3(Math.cos(a) * 2.8, 4.2, Math.sin(a) * 2.8),
        new THREE.Vector3(Math.cos(a + 0.14) * 4.5, 0.4, Math.sin(a + 0.14) * 4.5),
        new THREE.Vector3(Math.cos(a + 0.25) * 5.2, -5.2, Math.sin(a + 0.25) * 5.2),
      ],
      0.92,
      0.42,
      14,
      8
    );
    bakeVertexAO(rGeo, (v) => 0.4 + Math.max(0, v.y + 3) * 0.08);
    root.add(new THREE.Mesh(rGeo, MATS.bark));
  }

  // 8 curved gnarled primary boughs + forked sub-branches
  for (let b = 0; b < 8; b++) {
    const a = (b / 8) * Math.PI * 2 + (b % 2 === 0 ? 0.12 : -0.12);
    const startY = 15.0 + (b % 3) * 0.9;
    const reach = 7.8 + (b % 3) * 1.4;
    const endY = 20.6 + (b % 3) * 1.3;
    const p0 = new THREE.Vector3(Math.cos(a) * 1.6, startY, Math.sin(a) * 1.6);
    const p1 = new THREE.Vector3(Math.cos(a + 0.16) * reach * 0.5, startY + 2.9, Math.sin(a + 0.16) * reach * 0.5);
    const p2 = new THREE.Vector3(Math.cos(a - 0.08) * reach, endY, Math.sin(a - 0.08) * reach);

    const bGeo = makeTaperedTube([p0, p1, p2], 0.66, 0.20, 14, 8);
    bakeVertexAO(bGeo, (v) => 0.55 + Math.max(0, (v.y - 14) * 0.05));
    const bMesh = new THREE.Mesh(bGeo, MATS.bark);
    bMesh.name = `Bough_${b}`;
    root.add(bMesh);

    // 2 forked secondary limbs per primary bough
    for (const side of [-1, 1]) {
      const fA = a + side * 0.48;
      const fStart = p1.clone().lerp(p2, 0.45);
      const fEnd = new THREE.Vector3(
        fStart.x + Math.cos(fA) * 3.2,
        fStart.y + 2.1,
        fStart.z + Math.sin(fA) * 3.2
      );
      const subGeo = makeTaperedTube([fStart, fEnd], 0.22, 0.07, 8, 6);
      root.add(new THREE.Mesh(subGeo, MATS.bark));
    }
  }

  return root;
}

function buildCitadelPillar() {
  const root = new THREE.Group();

  // Stepped chamfered obsidian base plinth
  const base1 = makeExtrudedBevelPolygon(8, 0.96, 0.36, 0.06);
  bakeVertexAO(base1, (v) => 0.45 + v.y * 0.9);
  const baseMesh = new THREE.Mesh(base1, MATS.obsidian);
  baseMesh.name = 'PillarBase';
  root.add(baseMesh);

  // Fluted sandstone-and-obsidian shaft
  const shaftGeo = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0.68, 0.40),
      new THREE.Vector2(0.58, 1.4),
      new THREE.Vector2(0.52, 3.2),
      new THREE.Vector2(0.46, 4.6),
      new THREE.Vector2(0.64, 5.1),
    ],
    16
  );
  const sPos = shaftGeo.attributes.position;
  for (let i = 0; i < sPos.count; i++) {
    const x = sPos.getX(i);
    const y = sPos.getY(i);
    const z = sPos.getZ(i);
    const a = Math.atan2(z, x);
    const f = 1 + Math.sin(a * 8) * 0.045;
    sPos.setXYZ(i, x * f, y, z * f);
  }
  shaftGeo.computeVertexNormals();
  bakeVertexAO(shaftGeo, (v) => 0.50 + Math.min(0.5, v.y * 0.11));
  const shaftMesh = new THREE.Mesh(shaftGeo, MATS.sandstone);
  shaftMesh.name = 'PillarShaft';
  root.add(shaftMesh);

  // Beveled 24k gold collar rings
  for (const ry of [1.45, 3.25, 4.75]) {
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.055, 8, 20), MATS.gold);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = ry;
    root.add(collar);
  }

  // Sculpted solar crystal capital
  const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 1), MATS.solarCore);
  cap.scale.set(0.85, 1.45, 0.85);
  cap.position.y = 5.75;
  cap.name = 'PillarCrystal';
  root.add(cap);

  return root;
}

function buildAdinkraArch() {
  const root = new THREE.Group();

  // Twin sculpted columns
  for (const side of [-1, 1]) {
    const colGroup = buildCitadelPillar();
    colGroup.scale.set(1.25, 1.45, 1.25);
    colGroup.position.set(side * 6.2, 0, 0);
    root.add(colGroup);
  }

  // Swept curved obsidian arch lintel
  const archCurve = [
    new THREE.Vector3(-6.4, 7.2, 0),
    new THREE.Vector3(-3.4, 8.6, 0),
    new THREE.Vector3(0, 9.0, 0),
    new THREE.Vector3(3.4, 8.6, 0),
    new THREE.Vector3(6.4, 7.2, 0),
  ];
  const lintelGeo = makeTaperedTube(archCurve, 0.56, 0.56, 28, 10);
  bakeVertexAO(lintelGeo, (v) => 0.65 + (v.y - 7.0) * 0.15);
  const lintel = new THREE.Mesh(lintelGeo, MATS.obsidian);
  lintel.name = 'ArchLintel';
  root.add(lintel);

  const goldTrimGeo = makeTaperedTube(
    archCurve.map((p) => new THREE.Vector3(p.x, p.y + 0.42, p.z)),
    0.16,
    0.16,
    28,
    8
  );
  root.add(new THREE.Mesh(goldTrimGeo, MATS.gold));

  // Beveled holographic scoreboard frame
  const frameGeo = makeExtrudedBevelPolygon(4, 3.3, 0.14, 0.06, 0.88);
  frameGeo.rotateX(Math.PI / 2);
  frameGeo.rotateZ(Math.PI / 4);
  frameGeo.scale(1.42, 0.62, 1.0);
  const frame = new THREE.Mesh(frameGeo, MATS.gold);
  frame.position.set(0, 6.1, 0.42);
  frame.name = 'ScoreboardFrame';
  root.add(frame);

  return root;
}

function buildFloatingIsland() {
  const root = new THREE.Group();

  // Terraced octagonal citadel under-hull with vertex-baked AO along step edges
  const deckGeo = makeExtrudedBevelPolygon(8, 13.5, 0.45, 0.12);
  deckGeo.translate(0, -0.45, 0);
  bakeVertexAO(deckGeo, (v) => {
    const r = Math.hypot(v.x, v.z);
    return r > 12.6 ? 0.65 : 0.92;
  });
  const deck = new THREE.Mesh(deckGeo, MATS.obsidian);
  deck.name = 'CitadelDeck';
  root.add(deck);

  // Beveled 24k gold perimeter trim ring
  const trimGeo = makeExtrudedBevelPolygon(8, 13.85, 0.22, 0.06, 0.94);
  trimGeo.translate(0, -0.22, 0);
  root.add(new THREE.Mesh(trimGeo, MATS.gold));

  // Tapered carved basalt cliff hull beneath platform
  const hullProfile = [
    new THREE.Vector2(1.2, -9.8),
    new THREE.Vector2(4.2, -5.8),
    new THREE.Vector2(8.8, -2.8),
    new THREE.Vector2(12.8, -0.5),
  ];
  const hullGeo = new THREE.LatheGeometry(hullProfile, 8);
  hullGeo.rotateY(Math.PI / 8);
  bakeVertexAO(hullGeo, (v) => 0.35 + Math.max(0, (v.y + 9.8) / 10) * 0.62);
  const hull = new THREE.Mesh(hullGeo, MATS.sandstone);
  hull.name = 'IslandHull';
  root.add(hull);

  return root;
}

function buildTargetConstruct() {
  const root = new THREE.Group();

  // Carved obsidian outer octagonal housing
  const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.085, 10, 24), MATS.obsidian);
  outerRing.name = 'OuterRing';
  root.add(outerRing);

  // Beveled 24k gold gyro rings
  const gyro1 = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.055, 8, 24), MATS.gold);
  gyro1.name = 'GyroOuter';
  root.add(gyro1);

  const gyro2 = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.042, 8, 20), MATS.violetEnergy);
  gyro2.rotation.x = Math.PI / 2;
  gyro2.name = 'GyroInner';
  root.add(gyro2);

  // Faceted glowing solar core
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.34, 0), MATS.solarCore);
  core.name = 'Core';
  root.add(core);

  return root;
}

// -----------------------------------------------------------------------------
// 5. Run Full Asset Build
// -----------------------------------------------------------------------------
async function main() {
  const forceDownload = process.argv.includes('--force');
  console.log('1/2 Fetching CC0 HDRI & PBR texture sets (zero auth)...');
  await downloadCC0Assets(forceDownload);

  console.log('2/2 Sculpting, vertex-AO baking & Draco-compressing GLB models...');
  const io = await createNodeIO();
  await exportGroupToDracoGlb(io, buildSolarBow(), 'solar_bow.glb');
  await exportGroupToDracoGlb(io, buildSolarArrow(), 'solar_arrow.glb');
  await exportGroupToDracoGlb(io, buildGauntletHand(), 'gauntlet_hand.glb');
  await exportGroupToDracoGlb(io, buildSacredBaobab(), 'sacred_baobab.glb');
  await exportGroupToDracoGlb(io, buildCitadelPillar(), 'citadel_pillar.glb');
  await exportGroupToDracoGlb(io, buildAdinkraArch(), 'adinkra_arch.glb');
  await exportGroupToDracoGlb(io, buildFloatingIsland(), 'floating_island.glb');
  await exportGroupToDracoGlb(io, buildTargetConstruct(), 'target_construct.glb');
  console.log('All CC0 textures & Draco GLB assets built successfully.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
