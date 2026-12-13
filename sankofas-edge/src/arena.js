import * as THREE from 'three';
import {
  _v1,
  _v2,
  _q1,
  _m4,
  _up,
  _colorA,
  applyFresnelRim,
  createAdinkraTexture,
  createSoftGlowTexture,
  loadDracoGlb,
  loadPbrMaterialSet,
} from './graphics.js';

function createAdinkraCircuitOverlay() {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  const cx = size / 2;
  const cy = size / 2;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, size, size);

  const drawOct = (r, w, col) => {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.lineWidth = w;
    ctx.strokeStyle = col;
    ctx.stroke();
    ctx.restore();
  };

  // Recessed glowing gold & violet Adinkra circuit channels
  drawOct(456, 7, '#f5c542');
  drawOct(392, 5, '#a855f7');
  drawOct(280, 5, '#f5c542');
  drawOct(166, 5, '#a855f7');

  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((i * Math.PI) / 4);
    ctx.strokeStyle = '#f5c542';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(74, -10);
    ctx.lineTo(392, -10);
    ctx.moveTo(74, 10);
    ctx.lineTo(392, 10);
    ctx.stroke();
    for (let s = 115; s <= 365; s += 42) {
      ctx.fillStyle = (s / 42 + i) % 2 === 0 ? '#a855f7' : '#f5c542';
      ctx.fillRect(s, -6, 16, 12);
    }
    ctx.restore();
  }

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = '#f5c542';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 72, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createLeafSprayTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2 + (i % 3) * 0.22;
    const d = 14 + ((i * 23) % 76);
    ctx.save();
    ctx.translate(128 + Math.cos(a) * d, 128 + Math.sin(a) * d);
    ctx.rotate(a + ((i % 2 === 0 ? 1 : -1) * 0.35));
    const shades = ['#2e662b', '#417e33', '#56943a', '#7da63c', '#255224'];
    ctx.fillStyle = shades[i % shades.length];
    ctx.beginPath();
    ctx.ellipse(0, 0, 24 + (i % 4) * 5, 11 + (i % 3) * 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export async function buildArena(scene) {
  const teleportFloorMeshes = [];
  const blockerMeshes = [];

  // Load real CC0 PBR Material Sets
  const tilesMat = loadPbrMaterialSet('tiles', {
    repeat: [4, 4],
    color: 0xb6a9c9,
    roughness: 0.72,
    metalness: 0.14,
    hasAo: true,
    vertexColors: false,
  });
  tilesMat.emissive = new THREE.Color(0xffffff);
  tilesMat.emissiveMap = createAdinkraCircuitOverlay();
  tilesMat.emissiveIntensity = 1.05;

  const sandstoneMat = loadPbrMaterialSet('sandstone', {
    repeat: [2, 3],
    color: 0xd9b38c,
    roughness: 0.82,
    metalness: 0.05,
    hasAo: true,
  });
  const obsidianMat = loadPbrMaterialSet('obsidian', {
    repeat: [2, 2],
    color: 0x3b2d54,
    roughness: 0.45,
    metalness: 0.35,
    rimColor: 0xa855f7,
    rimStrength: 0.45,
  });
  const barkMat = loadPbrMaterialSet('bark', {
    repeat: [3, 4],
    color: 0x8f6b53,
    roughness: 0.88,
    metalness: 0.03,
  });
  const goldMat = loadPbrMaterialSet('gold', {
    repeat: [1, 1],
    color: 0xf5c542,
    roughness: 0.24,
    metalness: 0.88,
    rimColor: 0xffe484,
    rimStrength: 0.55,
  });
  goldMat.emissive = new THREE.Color(0x523404);
  goldMat.emissiveIntensity = 0.28;

  const solarCoreMat = new THREE.MeshBasicMaterial({ color: 0xffe484 });

  // Load sculpted Draco GLBs in parallel with Promise.allSettled + procedural fallbacks
  const fallbackIsland = () => {
    const g = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.CylinderGeometry(13.4, 2.2, 9.0, 8), sandstoneMat);
    hull.rotation.y = Math.PI / 8;
    hull.position.y = -4.6;
    g.add(hull);
    return g;
  };
  const fallbackBaobab = () => {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 4.2, 18.5, 12), barkMat);
    trunk.position.y = 9.0;
    g.add(trunk);
    return g;
  };
  const fallbackPillar = () => {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.68, 5.0, 8), sandstoneMat);
    shaft.position.y = 2.5;
    const cap = new THREE.Mesh(new THREE.OctahedronGeometry(0.4, 0), solarCoreMat);
    cap.position.y = 5.6;
    g.add(shaft, cap);
    return g;
  };
  const fallbackArch = () => {
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const col = fallbackPillar();
      col.scale.set(1.25, 1.45, 1.25);
      col.position.set(s * 6.2, 0, 0);
      g.add(col);
    }
    const lintel = new THREE.Mesh(new THREE.TorusGeometry(6.2, 0.5, 8, 24, Math.PI), obsidianMat);
    lintel.position.y = 7.2;
    g.add(lintel);
    return g;
  };

  const results = await Promise.allSettled([
    loadDracoGlb('./models/floating_island.glb', fallbackIsland),
    loadDracoGlb('./models/sacred_baobab.glb', fallbackBaobab),
    loadDracoGlb('./models/citadel_pillar.glb', fallbackPillar),
    loadDracoGlb('./models/adinkra_arch.glb', fallbackArch),
  ]);
  const islandGlb = results[0].status === 'fulfilled' ? results[0].value : fallbackIsland();
  const baobabGlb = results[1].status === 'fulfilled' ? results[1].value : fallbackBaobab();
  const pillarGlb = results[2].status === 'fulfilled' ? results[2].value : fallbackPillar();
  const archGlb = results[3].status === 'fulfilled' ? results[3].value : fallbackArch();

  function applyCitadelMaterials(obj) {
    obj.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const matName = child.material?.name || '';
      if (matName.includes('Gold')) child.material = goldMat;
      else if (matName.includes('Sandstone')) child.material = sandstoneMat;
      else if (matName.includes('Bark')) child.material = barkMat;
      else if (matName.includes('Solar')) child.material = solarCoreMat;
      else child.material = obsidianMat;
    });
  }

  // 1. Main Floating Citadel Island + Inlaid Stone Floor
  applyCitadelMaterials(islandGlb);
  scene.add(islandGlb);

  const floorGeo = new THREE.CylinderGeometry(13.35, 13.35, 0.08, 8);
  floorGeo.rotateY(Math.PI / 8);
  const floorMesh = new THREE.Mesh(floorGeo, tilesMat);
  floorMesh.position.y = -0.02;
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);
  teleportFloorMeshes.push(floorMesh);

  // Volumetric-style holographic range rings on the courtyard
  const rangeGroup = new THREE.Group();
  for (const r of [5.5, 9.5, 12.2]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.05, r + 0.05, 48),
      new THREE.MeshBasicMaterial({
        color: r > 10 ? 0xa855f7 : 0xf5c542,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.03;
    rangeGroup.add(ring);
  }
  scene.add(rangeGroup);

  // 2. Four Perimeter Teleport Islands + Fresnel-Rimmed Hard-Light Bridges
  const satPositions = [
    { x: -15, y: 0.25, z: -4 },
    { x: 15, y: 0.25, z: -4 },
    { x: -11, y: 0.5, z: -14 },
    { x: 11, y: 0.5, z: -14 },
  ];
  const padRimMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: 0xf5c542,
      emissive: 0x7c4e06,
      emissiveIntensity: 0.5,
      roughness: 0.25,
      metalness: 0.85,
    }),
    0xffe484,
    2.2,
    1.1
  );
  const bridgeMat = applyFresnelRim(
    new THREE.MeshStandardMaterial({
      color: 0xa855f7,
      emissive: 0x6d28d9,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.42,
      roughness: 0.2,
      metalness: 0.3,
    }),
    0xf5c542,
    2.0,
    1.2
  );

  for (const sp of satPositions) {
    const sat = islandGlb.clone(true);
    sat.scale.setScalar(0.26);
    sat.position.set(sp.x, sp.y, sp.z);
    scene.add(sat);

    const padTop = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.08, 8), tilesMat);
    padTop.rotation.y = Math.PI / 8;
    padTop.position.set(sp.x, sp.y - 0.02, sp.z);
    padTop.receiveShadow = true;
    scene.add(padTop);
    teleportFloorMeshes.push(padTop);

    const padRim = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.07, 8, 8), padRimMat);
    padRim.rotation.x = Math.PI / 2;
    padRim.rotation.z = Math.PI / 8;
    padRim.position.set(sp.x, sp.y + 0.04, sp.z);
    scene.add(padRim);

    const start = new THREE.Vector3(sp.x * 0.68, 0.03, sp.z * 0.68);
    const end = new THREE.Vector3(sp.x * 0.86, sp.y, sp.z * 0.86);
    const dist = start.distanceTo(end) + 2.6;
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.06, dist), bridgeMat);
    bridge.position.copy(start).add(end).multiplyScalar(0.5);
    bridge.lookAt(end);
    scene.add(bridge);
    teleportFloorMeshes.push(bridge);
  }

  // 3. Sculpted Citadel Pillars (citadel_pillar.glb)
  applyCitadelMaterials(pillarGlb);
  const pillarCoords = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    const x = Math.cos(a) * 12.5;
    const z = Math.sin(a) * 12.5;
    if (z > 8 && Math.abs(x) < 5) continue;
    pillarCoords.push({ x, y: 0, z, rotY: -a + Math.PI / 2, scale: 0.95 + (i % 3) * 0.14 });
  }
  for (const sp of satPositions) {
    pillarCoords.push({
      x: sp.x + Math.sign(sp.x) * 2.5,
      y: sp.y,
      z: sp.z - 1.6,
      rotY: Math.atan2(-sp.x, -sp.z),
      scale: 0.88,
    });
  }
  for (const pc of pillarCoords) {
    const p = pillarGlb.clone(true);
    p.position.set(pc.x, pc.y, pc.z);
    p.rotation.y = pc.rotY;
    p.scale.setScalar(pc.scale);
    scene.add(p);
    blockerMeshes.push(p);
  }

  // 4. Sculpted Adinkra Sanctuary Arch + Floating Holographic Scoreboard
  applyCitadelMaterials(archGlb);
  archGlb.position.set(0, 0, -13);
  scene.add(archGlb);
  blockerMeshes.push(archGlb);

  const sbCanvas = document.createElement('canvas');
  sbCanvas.width = 1024;
  sbCanvas.height = 384;
  const sbTex = new THREE.CanvasTexture(sbCanvas);
  sbTex.colorSpace = THREE.SRGBColorSpace;
  sbTex.anisotropy = 4;

  const sbMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 2.1),
    new THREE.MeshBasicMaterial({ map: sbTex, transparent: true, side: THREE.DoubleSide })
  );
  sbMesh.position.set(0, 6.1, -12.5);
  scene.add(sbMesh);

  // 5. Deeply Sculpted Sacred Baobab + Layered Golden-Green Leaf Canopy
  applyCitadelMaterials(baobabGlb);
  baobabGlb.position.set(0, 0, -24);
  scene.add(baobabGlb);
  blockerMeshes.push(baobabGlb);

  const leafMat = new THREE.MeshStandardMaterial({
    map: createLeafSprayTexture(),
    alphaTest: 0.36,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.04,
  });
  const leafGeo = new THREE.PlaneGeometry(3.4, 3.4);
  const leafCount = 340;
  const leafMesh = new THREE.InstancedMesh(leafGeo, leafMat, leafCount);
  leafMesh.castShadow = true;
  const leafPalette = [0x4c8a42, 0x629e47, 0x3b7434, 0x86ab42, 0x2e6129];
  for (let i = 0; i < leafCount; i++) {
    const a = i * 2.39996;
    const rad = 1.4 + (i % 9) * 1.15;
    _v1.set(Math.cos(a) * rad, 19.6 + (i % 6) * 1.05, Math.sin(a) * rad - 24);
    _q1.setFromEuler(new THREE.Euler(((i % 7) - 3) * 0.34, a, ((i % 5) - 2) * 0.32));
    const sc = 0.85 + (i % 4) * 0.28;
    _v2.set(sc, sc, sc);
    _m4.compose(_v1, _q1, _v2);
    leafMesh.setMatrixAt(i, _m4);
    leafMesh.setColorAt(i, _colorA.setHex(leafPalette[i % leafPalette.length]));
  }
  leafMesh.instanceMatrix.needsUpdate = true;
  if (leafMesh.instanceColor) leafMesh.instanceColor.needsUpdate = true;
  scene.add(leafMesh);

  // Orbiting Holographic Adinkra Rings around the Baobab
  const skyAdinkraTex = createAdinkraTexture('ring', '#f5c542', '#a855f7');
  const skyRings = [
    { y: 11, r: 8.2, tiltX: Math.PI / 2 - 0.16, tiltZ: 0.12, speed: 0.22 },
    { y: 17, r: 10.2, tiltX: Math.PI / 2 + 0.20, tiltZ: -0.15, speed: -0.16 },
    { y: 23, r: 11.6, tiltX: Math.PI / 2 - 0.10, tiltZ: 0.18, speed: 0.14 },
  ].map((cfg) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(cfg.r * 2, cfg.r * 2),
      new THREE.MeshBasicMaterial({
        map: skyAdinkraTex,
        transparent: true,
        opacity: 0.38,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    mesh.position.set(0, cfg.y, -24);
    mesh.rotation.set(cfg.tiltX, 0, cfg.tiltZ);
    scene.add(mesh);
    return { mesh, speed: cfg.speed };
  });

  // 6. Soft Glowing Golden-Amber Pollen / Ember Motes + Cloud Sea
  const glowTex = createSoftGlowTexture();
  const moteCount = 260;
  const moteGeo = new THREE.PlaneGeometry(0.24, 0.24);
  const moteMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
  const moteData = [];
  for (let i = 0; i < moteCount; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = 2 + Math.random() * 22;
    moteData.push({
      x: Math.cos(a) * r,
      y: -1 + Math.random() * 23,
      z: Math.sin(a) * r - 10,
      vy: 0.28 + Math.random() * 0.42,
      phase: Math.random() * Math.PI * 2,
      scale: 0.65 + Math.random() * 1.15,
    });
    moteMesh.setColorAt(i, _colorA.setHex(i % 3 === 0 ? 0xc084fc : 0xffdf70));
  }
  if (moteMesh.instanceColor) moteMesh.instanceColor.needsUpdate = true;
  scene.add(moteMesh);

  const cloudCount = 44;
  const cloudGeo = new THREE.PlaneGeometry(36, 36);
  cloudGeo.rotateX(-Math.PI / 2);
  const cloudMat = new THREE.MeshBasicMaterial({
    map: glowTex,
    color: 0xf59e0b,
    transparent: true,
    opacity: 0.34,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, cloudCount);
  const cloudData = [];
  for (let i = 0; i < cloudCount; i++) {
    const angle = (i / cloudCount) * Math.PI * 2 + (i % 3) * 0.4;
    const radius = 18 + ((i * 19) % 88);
    const y = -11 - ((i * 7) % 20);
    const scale = 0.85 + ((i * 11) % 10) * 0.14;
    cloudData.push({ angle, radius, y, scale, speed: 0.008 + (i % 5) * 0.003 });
    _v1.set(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
    _q1.setFromAxisAngle(_up, angle);
    _v2.set(scale, 1, scale * 0.85);
    _m4.compose(_v1, _q1, _v2);
    cloudMesh.setMatrixAt(i, _m4);
  }
  cloudMesh.instanceMatrix.needsUpdate = true;
  scene.add(cloudMesh);

  function updateArena(dt, elapsed, camera) {
    for (const r of skyRings) r.mesh.rotation.z += r.speed * dt;
    for (let i = 0; i < cloudCount; i++) {
      const c = cloudData[i];
      c.angle += c.speed * dt;
      _v1.set(Math.cos(c.angle) * c.radius, c.y, Math.sin(c.angle) * c.radius);
      _q1.setFromAxisAngle(_up, c.angle);
      _v2.set(c.scale, 1, c.scale * 0.85);
      _m4.compose(_v1, _q1, _v2);
      cloudMesh.setMatrixAt(i, _m4);
    }
    cloudMesh.instanceMatrix.needsUpdate = true;

    _q1.copy(camera.quaternion);
    for (let i = 0; i < moteCount; i++) {
      const m = moteData[i];
      m.y += m.vy * dt;
      if (m.y > 22) m.y = -1;
      _v1.set(
        m.x + Math.sin(elapsed * 0.8 + m.phase) * 0.35,
        m.y,
        m.z + Math.cos(elapsed * 0.7 + m.phase) * 0.35
      );
      _v2.setScalar(m.scale);
      _m4.compose(_v1, _q1, _v2);
      moteMesh.setMatrixAt(i, _m4);
    }
    moteMesh.instanceMatrix.needsUpdate = true;
  }

  return {
    teleportFloorMeshes,
    blockerMeshes,
    sbCanvas,
    sbCtx: sbCanvas.getContext('2d'),
    sbTex,
    updateArena,
  };
}
