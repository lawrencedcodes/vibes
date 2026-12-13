import * as THREE from 'three';
import {
  _v1,
  _v2,
  _q1,
  _m4,
  _colorA,
  applyFresnelRim,
  createAdinkraTexture,
  createSoftGlowTexture,
  lerp,
  loadDracoGlb,
} from './graphics.js';

function fallbackConstruct() {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.08, 8, 24), new THREE.MeshStandardMaterial({ name: 'Obsidian', color: 0x241a38 }));
  const gyro1 = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 8, 20), new THREE.MeshStandardMaterial({ name: 'Gold', color: 0xf5c542 }));
  gyro1.name = 'GyroOuter';
  const gyro2 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.04, 8, 18), new THREE.MeshBasicMaterial({ color: 0xa855f7 }));
  gyro2.name = 'GyroInner';
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.32, 0), new THREE.MeshBasicMaterial({ color: 0xffe484 }));
  core.name = 'Core';
  g.add(outer, gyro1, gyro2, core);
  return g;
}

export async function createEnemySystem(scene, playerRig, sound, getModeConfig, onHitCallback) {
  const [res] = await Promise.allSettled([
    loadDracoGlb('./models/target_construct.glb', fallbackConstruct),
  ]);
  const constructPrototype = res.status === 'fulfilled' ? res.value : fallbackConstruct();
  constructPrototype.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    const matName = child.material?.name || '';
    if (matName.includes('Obsidian')) {
      child.material = applyFresnelRim(
        new THREE.MeshStandardMaterial({ color: 0x241a38, roughness: 0.38, metalness: 0.45 }),
        0xc084fc,
        2.4,
        0.95
      );
    } else if (matName.includes('Gold')) {
      child.material = applyFresnelRim(
        new THREE.MeshStandardMaterial({
          color: 0xf5c542,
          roughness: 0.22,
          metalness: 0.88,
          emissive: 0x6b4506,
          emissiveIntensity: 0.4,
        }),
        0xfff2a6,
        2.2,
        0.9
      );
    }
  });

  const targetRingTex = createAdinkraTexture('ring', '#f5c542', '#a855f7');
  const bonusRingTex = createAdinkraTexture('bonus', '#ffe066', '#f97316');
  const softGlowTex = createSoftGlowTexture();

  // Crystalline Shard Explosion Pool (InstancedMesh)
  const MAX_SHARDS = 280;
  const shardGeo = new THREE.OctahedronGeometry(0.11, 0);
  shardGeo.scale(0.6, 1.7, 0.5);
  const shardMesh = new THREE.InstancedMesh(
    shardGeo,
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.7,
      emissive: 0x3b1f0a,
      emissiveIntensity: 0.45,
    }),
    MAX_SHARDS
  );
  shardMesh.frustumCulled = false;
  scene.add(shardMesh);

  const shards = [];
  for (let i = 0; i < MAX_SHARDS; i++) {
    shards.push({
      active: false,
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      rot: new THREE.Euler(),
      life: 0,
      maxLife: 0.9,
      scale: 1,
    });
    _m4.makeScale(0, 0, 0);
    shardMesh.setMatrixAt(i, _m4);
  }
  shardMesh.instanceMatrix.needsUpdate = true;
  let shardCursor = 0;

  // Soft Glowing Ember Burst Pool
  const MAX_EMBERS = 180;
  const emberMesh = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.28, 0.28),
    new THREE.MeshBasicMaterial({
      map: softGlowTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    MAX_EMBERS
  );
  emberMesh.frustumCulled = false;
  scene.add(emberMesh);

  const embers = [];
  for (let i = 0; i < MAX_EMBERS; i++) {
    embers.push({ active: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, maxLife: 0.7, scale: 1 });
    _m4.makeScale(0, 0, 0);
    emberMesh.setMatrixAt(i, _m4);
  }
  emberMesh.instanceMatrix.needsUpdate = true;
  let emberCursor = 0;

  // Expanding Shockwave Rings Pool
  const shockwaves = [];
  for (let i = 0; i < 8; i++) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.62, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf5c542,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.visible = false;
    scene.add(ring);
    shockwaves.push({ mesh: ring, active: false, life: 0 });
  }
  let shockCursor = 0;

  // Floating 3D Score Popups
  const popupPool = [];
  for (let i = 0; i < 8; i++) {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 128;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.visible = false;
    sprite.scale.set(2.4, 0.96, 1);
    scene.add(sprite);
    popupPool.push({ sprite, ctx: c.getContext('2d'), tex, active: false, life: 0 });
  }
  let popupCursor = 0;

  function spawnEmber(pos, vel, hex = 0xf5c542, scale = 1, maxLife = 0.55) {
    const idx = emberCursor;
    emberCursor = (emberCursor + 1) % MAX_EMBERS;
    const e = embers[idx];
    e.active = true;
    e.pos.copy(pos);
    e.vel.copy(vel);
    e.life = 0;
    e.maxLife = maxLife;
    e.scale = scale;
    emberMesh.setColorAt(idx, _colorA.setHex(hex));
    if (emberMesh.instanceColor) emberMesh.instanceColor.needsUpdate = true;
  }

  function spawnShatterVfx(origin, isBonus, isBullseye) {
    // Crystalline shard explosion
    const shardCount = isBonus ? 32 : 24;
    for (let i = 0; i < shardCount; i++) {
      const idx = shardCursor;
      shardCursor = (shardCursor + 1) % MAX_SHARDS;
      const s = shards[idx];
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 3.2 + Math.random() * (isBonus ? 8.5 : 6.4);
      s.active = true;
      s.pos.copy(origin);
      s.vel.set(Math.sin(phi) * Math.cos(theta) * speed, Math.cos(phi) * speed + 2.2, Math.sin(phi) * Math.sin(theta) * speed);
      s.rot.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
      s.life = 0;
      s.maxLife = 0.65 + Math.random() * 0.45;
      s.scale = 0.8 + Math.random() * 1.1;
      const col = i % 3 === 0 ? 0xc084fc : i % 3 === 1 ? 0xf5c542 : 0xfff3b0;
      shardMesh.setColorAt(idx, _colorA.setHex(col));
    }
    if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true;

    // Soft glowing ember burst
    for (let i = 0; i < 16; i++) {
      _v1.set((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4);
      spawnEmber(origin, _v1, isBullseye || isBonus ? 0xffe484 : 0xc084fc, 1.4, 0.6);
    }

    // Expanding shockwave ring
    const sw = shockwaves[shockCursor];
    shockCursor = (shockCursor + 1) % shockwaves.length;
    sw.active = true;
    sw.life = 0;
    sw.mesh.position.copy(origin);
    sw.mesh.lookAt(playerRig.position.x, 1.65, playerRig.position.z);
    sw.mesh.scale.setScalar(0.5);
    sw.mesh.material.color.setHex(isBonus ? 0xffe484 : 0xc084fc);
    sw.mesh.material.opacity = 0.95;
    sw.mesh.visible = true;
  }

  function spawnScorePopup(pos, label, sublabel, color = '#f5c542') {
    const p = popupPool[popupCursor];
    popupCursor = (popupCursor + 1) % popupPool.length;
    const { ctx, tex, sprite } = p;
    ctx.clearRect(0, 0, 320, 128);
    ctx.textAlign = 'center';
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(10, 6, 20, 0.9)';
    ctx.lineWidth = 8;
    ctx.strokeText(label, 160, 62);
    ctx.fillStyle = color;
    ctx.fillText(label, 160, 62);
    if (sublabel) {
      ctx.font = '700 24px system-ui, sans-serif';
      ctx.strokeText(sublabel, 160, 98);
      ctx.fillStyle = '#fff5cc';
      ctx.fillText(sublabel, 160, 98);
    }
    tex.needsUpdate = true;
    sprite.position.copy(pos);
    sprite.position.y += 0.6;
    sprite.material.opacity = 1;
    sprite.visible = true;
    p.active = true;
    p.life = 0;
  }

  const activeTargets = [];
  let bonusCooldown = 14;

  function createTargetObject(kind) {
    if (kind === 'drone') {
      const group = constructPrototype.clone(true);
      return {
        kind,
        group,
        gyro1: group.getObjectByName('GyroOuter'),
        gyro2: group.getObjectByName('GyroInner'),
        core: group.getObjectByName('Core'),
        radius: 1.06,
        bullseyeRadius: 0.40,
        basePoints: 125,
      };
    }

    const isBonus = kind === 'bonus';
    const r = isBonus ? 0.85 : 1.05;
    const group = new THREE.Group();
    const ringMat = applyFresnelRim(
      new THREE.MeshStandardMaterial({
        color: isBonus ? 0xffe478 : 0xf5c542,
        emissive: isBonus ? 0xf97316 : 0x7c4e06,
        emissiveIntensity: 0.55,
        roughness: 0.22,
        metalness: 0.88,
      }),
      0xffffff,
      2.4,
      0.8
    );
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.075, 10, 32), ringMat);
    const disc = new THREE.Mesh(
      new THREE.PlaneGeometry(r * 2.05, r * 2.05),
      new THREE.MeshBasicMaterial({
        map: isBonus ? bonusRingTex : targetRingTex,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(r * 1.18, 0.028, 6, 32),
      new THREE.MeshBasicMaterial({ color: isBonus ? 0xf97316 : 0xc084fc, transparent: true, opacity: 0.78 })
    );
    group.add(ring, disc, halo);
    return { kind, group, disc, halo, radius: r * 1.14, bullseyeRadius: r * 0.36, basePoints: isBonus ? 250 : 100 };
  }

  function spawnTarget(forceBonus = false) {
    const cfg = getModeConfig();
    const kind = forceBonus ? 'bonus' : Math.random() < 0.45 ? 'drone' : 'ring';
    const target = createTargetObject(kind);

    const wide = cfg.id === 'eclipse';
    const angle = lerp(wide ? -Math.PI * 0.72 : -Math.PI * 0.36, wide ? Math.PI * 0.72 : Math.PI * 0.36, Math.random());
    const dist = wide ? 12.5 + Math.random() * 11.5 : 11.0 + Math.random() * 10.5;

    target.anchor = new THREE.Vector3(Math.sin(angle) * dist, 2.0 + Math.random() * (wide ? 5.2 : 3.6), -Math.cos(angle) * dist - 1.5);
    target.group.position.copy(target.anchor);
    target.group.lookAt(0, 1.65, 6);
    target.phase = Math.random() * Math.PI * 2;
    target.speed = (0.7 + Math.random() * 0.65) * cfg.speedMul * (kind === 'bonus' ? 1.25 : 1);
    target.ampX = cfg.id === 'zen' ? 0.6 : wide ? 4.4 : 2.6;
    target.ampY = cfg.id === 'zen' ? 0.45 : wide ? 1.8 : 1.05;
    target.pattern = Math.random() < 0.5 ? 'figure8' : 'orbit';
    target.ttl = kind === 'bonus' ? 11.0 : Infinity;
    target.humHandle = null;
    target.chargeTimer = 4.5 + Math.random() * 5.0;
    if (kind === 'drone') {
      const activeHums = activeTargets.filter((x) => x.humHandle).length;
      if (activeHums < 4) {
        target.humHandle = sound.createConstructEmitter(target.anchor);
      }
    }

    scene.add(target.group);
    activeTargets.push(target);
  }

  function clearTargets() {
    for (const t of activeTargets) {
      if (t.humHandle) sound.stopConstructEmitter(t.humHandle);
      scene.remove(t.group);
    }
    activeTargets.length = 0;
  }

  function resetTargetsForMode() {
    const cfg = getModeConfig();
    bonusCooldown = cfg.bonusInterval * 0.6;
    clearTargets();
    for (let i = 0; i < cfg.maxTargets; i++) spawnTarget(false);
  }

  function hitTargetAt(idx, distFromCenter) {
    const t = activeTargets[idx];
    const hitPos = t.group.position.clone();
    const isBonus = t.kind === 'bonus';
    const isBullseye = distFromCenter <= t.bullseyeRadius;

    const result = onHitCallback(t.basePoints, isBonus, isBullseye);
    spawnShatterVfx(hitPos, isBonus, isBullseye);
    const sub = isBonus ? 'SOLAR BONUS!' : isBullseye ? `BULLSEYE! ×${result.multiplier}` : `STREAK ×${result.multiplier}`;
    spawnScorePopup(hitPos, `+${result.pts}`, sub, isBonus ? '#fff3a1' : isBullseye ? '#f5c542' : '#e9d5ff');
    sound.playTargetHit(hitPos, result.streak, isBonus, isBullseye);

    if (t.humHandle) {
      sound.stopConstructEmitter(t.humHandle);
      t.humHandle = null;
    }
    scene.remove(t.group);
    activeTargets.splice(idx, 1);
  }

  function updateEnemies(dt, trialOver, camera) {
    const cfg = getModeConfig();
    if (!trialOver) {
      while (activeTargets.length < cfg.maxTargets) spawnTarget(false);
      if (cfg.id !== 'zen') {
        bonusCooldown -= dt;
        if (bonusCooldown <= 0) {
          bonusCooldown = cfg.bonusInterval;
          spawnTarget(true);
        }
      }
    }

    for (let i = activeTargets.length - 1; i >= 0; i--) {
      const t = activeTargets[i];
      t.phase += dt * t.speed;
      if (t.ttl !== Infinity) {
        t.ttl -= dt;
        if (t.ttl <= 0) {
          if (t.humHandle) sound.stopConstructEmitter(t.humHandle);
          scene.remove(t.group);
          activeTargets.splice(i, 1);
          continue;
        }
      }
      if (t.pattern === 'figure8') {
        t.group.position.x = t.anchor.x + Math.sin(t.phase) * t.ampX;
        t.group.position.y = t.anchor.y + Math.sin(t.phase * 2) * t.ampY * 0.65;
        t.group.position.z = t.anchor.z + Math.cos(t.phase * 0.7) * 1.4;
      } else {
        t.group.position.x = t.anchor.x + Math.cos(t.phase) * t.ampX;
        t.group.position.y = t.anchor.y + Math.sin(t.phase * 1.3) * t.ampY;
        t.group.position.z = t.anchor.z + Math.sin(t.phase) * (cfg.id === 'eclipse' ? 2.4 : 1.0);
      }
      if (t.kind === 'drone') {
        if (t.gyro1) {
          t.gyro1.rotation.x += dt * 1.9;
          t.gyro1.rotation.y += dt * 1.4;
        }
        if (t.gyro2) t.gyro2.rotation.z -= dt * 2.2;
        if (t.core) t.core.rotation.y += dt * 2.8;
        if (t.humHandle) sound.updateConstructEmitter(t.humHandle, t.group.position);
        if (cfg.id === 'eclipse') {
          t.chargeTimer -= dt;
          if (t.chargeTimer <= 0) {
            t.chargeTimer = 6.5 + Math.random() * 5.0;
            sound.playConstructCharge(t.group.position);
          }
        }
      } else {
        t.disc.rotation.z += dt * 0.9;
        t.halo.rotation.x = Math.sin(t.phase) * 0.45;
        t.halo.rotation.y += dt * 1.6;
        t.group.lookAt(playerRig.position.x, 1.65, playerRig.position.z);
      }
    }

    // Update crystalline shards
    let sDirty = false;
    for (let i = 0; i < MAX_SHARDS; i++) {
      const s = shards[i];
      if (!s.active) continue;
      sDirty = true;
      s.life += dt;
      if (s.life >= s.maxLife) {
        s.active = false;
        _m4.makeScale(0, 0, 0);
        shardMesh.setMatrixAt(i, _m4);
        continue;
      }
      s.vel.y -= 9.5 * dt;
      s.pos.addScaledVector(s.vel, dt);
      s.rot.x += dt * 6;
      s.rot.y += dt * 5;
      const sc = s.scale * (1 - s.life / s.maxLife);
      _q1.setFromEuler(s.rot);
      _v2.setScalar(sc);
      _m4.compose(s.pos, _q1, _v2);
      shardMesh.setMatrixAt(i, _m4);
    }
    if (sDirty) shardMesh.instanceMatrix.needsUpdate = true;

    // Update soft embers
    let eDirty = false;
    _q1.copy(camera.quaternion);
    for (let i = 0; i < MAX_EMBERS; i++) {
      const e = embers[i];
      if (!e.active) continue;
      eDirty = true;
      e.life += dt;
      if (e.life >= e.maxLife) {
        e.active = false;
        _m4.makeScale(0, 0, 0);
        emberMesh.setMatrixAt(i, _m4);
        continue;
      }
      e.vel.y -= 2.4 * dt;
      e.pos.addScaledVector(e.vel, dt);
      _v2.setScalar(e.scale * (1 - e.life / e.maxLife));
      _m4.compose(e.pos, _q1, _v2);
      emberMesh.setMatrixAt(i, _m4);
    }
    if (eDirty) emberMesh.instanceMatrix.needsUpdate = true;

    // Update shockwaves
    for (const sw of shockwaves) {
      if (!sw.active) continue;
      sw.life += dt;
      if (sw.life >= 0.42) {
        sw.active = false;
        sw.mesh.visible = false;
        continue;
      }
      const p = sw.life / 0.42;
      sw.mesh.scale.setScalar(0.5 + p * 4.8);
      sw.mesh.material.opacity = (1 - p) * 0.9;
    }

    // Update score popups
    for (const p of popupPool) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= 0.9) {
        p.active = false;
        p.sprite.visible = false;
        continue;
      }
      p.sprite.position.y += 1.25 * dt;
      p.sprite.material.opacity = 1 - p.life / 0.9;
    }
  }

  return { activeTargets, resetTargetsForMode, clearTargets, hitTargetAt, updateEnemies, spawnEmber, spawnShatterVfx };
}
