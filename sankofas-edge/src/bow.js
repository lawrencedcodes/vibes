import * as THREE from 'three';
import {
  _v1,
  _v2,
  _v3,
  _v4,
  _nockLocal,
  _q1,
  _up,
  _forward,
  _raycaster,
  applyFresnelRim,
  clamp,
  createAdinkraTexture,
  lerp,
  loadDracoGlb,
} from './graphics.js';

function setHandPose(hand, baseCurl = 0.28, indexCurl = baseCurl, thumbCurl = baseCurl) {
  for (let i = 0; i < 4; i++) {
    const c = i === 0 ? indexCurl : clamp(baseCurl + i * 0.045, 0, 1);
    const prox = hand.getObjectByName(`Finger${i}_Prox`);
    const mid = hand.getObjectByName(`Finger${i}_Mid`);
    const dist = hand.getObjectByName(`Finger${i}_Dist`);
    if (prox) prox.rotation.y = c * 1.22;
    if (mid) mid.rotation.y = c * 1.32;
    if (dist) dist.rotation.y = c * 0.88;
  }
  const thumbRoot = hand.getObjectByName('ThumbRoot');
  const thumbDist = hand.getObjectByName('ThumbDist');
  if (thumbRoot) thumbRoot.rotation.set(0.56 - thumbCurl * 0.38, 0.34 + thumbCurl * 0.50, 0);
  if (thumbDist) thumbDist.rotation.y = 0.14 + thumbCurl * 0.68;
}

export async function createBowSystem({
  renderer,
  scene,
  camera,
  playerRig,
  sound,
  arena,
  enemies,
  modes,
}) {
  const fallbackBow = () => {
    const g = new THREE.Group();
    const matObs = new THREE.MeshStandardMaterial({ name: 'Obsidian', color: 0x221933, roughness: 0.4, metalness: 0.45 });
    const matGold = new THREE.MeshStandardMaterial({ name: 'Gold', color: 0xf5c542, roughness: 0.25, metalness: 0.85 });
    const riser = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.3, 10), matObs);
    g.add(riser);
    for (const dir of [1, -1]) {
      const limb = new THREE.Group();
      limb.name = dir === 1 ? 'UpperLimb' : 'LowerLimb';
      limb.position.set(0, dir * 0.15, 0.015);
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.016, 0.44, 8), matGold);
      bar.position.set(0, dir * 0.22, 0.04);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.02, 0), new THREE.MeshBasicMaterial({ color: 0xffe484 }));
      tip.name = dir === 1 ? 'UpperTip' : 'LowerTip';
      tip.position.set(0, dir * 0.44, 0.07);
      limb.add(bar, tip);
      g.add(limb);
    }
    return g;
  };
  const fallbackArrow = () => {
    const g = new THREE.Group();
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.7, 6), new THREE.MeshBasicMaterial({ color: 0xffdf70 }));
    shaft.rotation.x = Math.PI / 2;
    shaft.position.z = 0.35;
    const head = new THREE.Mesh(new THREE.OctahedronGeometry(0.025, 0), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    head.position.z = 0.72;
    g.add(shaft, head);
    return g;
  };
  const fallbackHand = () => {
    const g = new THREE.Group();
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 10), new THREE.MeshStandardMaterial({ color: 0x6f4128, roughness: 0.6 }));
    palm.scale.set(0.4, 0.9, 1.0);
    g.add(palm);
    return g;
  };

  const glbResults = await Promise.allSettled([
    loadDracoGlb('./models/solar_bow.glb', fallbackBow),
    loadDracoGlb('./models/solar_arrow.glb', fallbackArrow),
    loadDracoGlb('./models/gauntlet_hand.glb', fallbackHand),
  ]);
  const bowGlb = glbResults[0].status === 'fulfilled' ? glbResults[0].value : fallbackBow();
  const arrowGlb = glbResults[1].status === 'fulfilled' ? glbResults[1].value : fallbackArrow();
  const handGlb = glbResults[2].status === 'fulfilled' ? glbResults[2].value : fallbackHand();

  // Enhance Solar Bow with Fresnel rim-light shader
  bowGlb.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    const matName = child.material?.name || '';
    if (matName.includes('Obsidian')) {
      applyFresnelRim(child.material, 0xc084fc, 2.5, 0.85);
    } else if (matName.includes('Gold')) {
      applyFresnelRim(child.material, 0xffe484, 2.2, 0.9);
    }
  });

  // Dynamic glowing plasma bowstring
  const stringPositions = new Float32Array([0, 0.59, 0.087, 0, 0, 0.087, 0, -0.59, 0.087]);
  const stringGeo = new THREE.BufferGeometry();
  stringGeo.setAttribute('position', new THREE.BufferAttribute(stringPositions, 3));
  const bowString = new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: 0xffe478 }));
  bowGlb.add(bowString);

  const nockedArrow = arrowGlb.clone(true);
  nockedArrow.visible = false;
  bowGlb.add(nockedArrow);

  const upperLimb = bowGlb.getObjectByName('UpperLimb');
  const lowerLimb = bowGlb.getObjectByName('LowerLimb');
  const upperTip = bowGlb.getObjectByName('UpperTip');
  const lowerTip = bowGlb.getObjectByName('LowerTip');

  // Desktop left archer hand gripping bow riser
  const desktopBowHand = handGlb.clone(true);
  desktopBowHand.scale.x = -1;
  desktopBowHand.position.set(-0.016, -0.008, 0.015);
  desktopBowHand.rotation.set(0, 0.1, 0);
  setHandPose(desktopBowHand, 0.78, 0.74, 0.72);
  bowGlb.add(desktopBowHand);

  function updateBowVisuals(drawAmount, localNockVec = null) {
    const flex = drawAmount * 0.24;
    if (upperLimb) upperLimb.rotation.x = flex;
    if (lowerLimb) lowerLimb.rotation.x = -flex;

    if (upperTip && lowerTip) {
      bowGlb.worldToLocal(upperTip.getWorldPosition(_v1));
      bowGlb.worldToLocal(lowerTip.getWorldPosition(_v2));
      stringPositions[0] = _v1.x;
      stringPositions[1] = _v1.y;
      stringPositions[2] = _v1.z;
      stringPositions[6] = _v2.x;
      stringPositions[7] = _v2.y;
      stringPositions[8] = _v2.z;
    }

    if (localNockVec) {
      stringPositions[3] = localNockVec.x;
      stringPositions[4] = localNockVec.y;
      stringPositions[5] = localNockVec.z;
    } else {
      stringPositions[3] = 0;
      stringPositions[4] = 0;
      stringPositions[5] = 0.09 + drawAmount * 0.42;
    }
    bowString.geometry.attributes.position.needsUpdate = true;

    if (drawAmount > 0.01) {
      nockedArrow.visible = true;
      nockedArrow.position.set(stringPositions[3], stringPositions[4], stringPositions[5]);
      nockedArrow.lookAt(bowGlb.localToWorld(_v3.set(0, 0, -1)));
    } else {
      nockedArrow.visible = false;
    }
  }

  // Pooled Arrow Projectiles with Spiraling Plasma Ribbon Trails
  const TRAIL_LEN = 14;
  const arrowPool = [];
  for (let i = 0; i < 16; i++) {
    const mesh = arrowGlb.clone(true);
    mesh.visible = false;
    scene.add(mesh);

    const trailPos = new Float32Array(TRAIL_LEN * 2 * 3);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    const idx = [];
    for (let s = 0; s < TRAIL_LEN - 1; s++) {
      const a = s * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    trailGeo.setIndex(idx);
    const trailMesh = new THREE.Mesh(
      trailGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf5c542,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    trailMesh.frustumCulled = false;
    trailMesh.visible = false;
    scene.add(trailMesh);

    arrowPool.push({
      mesh,
      trailMesh,
      trailPos,
      history: Array.from({ length: TRAIL_LEN }, () => new THREE.Vector3()),
      active: false,
      stuck: false,
      pos: new THREE.Vector3(),
      prevPos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      life: 0,
      whoosh: null,
    });
  }
  let arrowCursor = 0;

  function fireArrow(origin, dir, speed) {
    const a = arrowPool[arrowCursor];
    arrowCursor = (arrowCursor + 1) % arrowPool.length;
    if (a.whoosh) {
      sound.stopArrowWhoosh(a.whoosh);
      a.whoosh = null;
    }
    a.active = true;
    a.stuck = false;
    a.life = 0;
    a.pos.copy(origin);
    a.prevPos.copy(origin);
    a.vel.copy(dir).normalize().multiplyScalar(speed);
    a.mesh.position.copy(origin);
    a.mesh.lookAt(_v1.copy(origin).add(a.vel));
    a.mesh.visible = true;
    a.trailMesh.visible = true;
    a.whoosh = sound.startArrowWhoosh(origin);
    for (const h of a.history) h.copy(origin);
    modes.registerShot();
  }

  function segmentSphereHit(p0, p1, center) {
    _v1.subVectors(p1, p0);
    const lenSq = _v1.lengthSq();
    if (lenSq < 1e-6) return p0.distanceTo(center);
    _v2.subVectors(center, p0);
    const t = clamp(_v2.dot(_v1) / lenSq, 0, 1);
    return _v3.copy(p0).addScaledVector(_v1, t).distanceTo(center);
  }

  function updateArrows(dt, elapsed) {
    const targets = enemies.activeTargets;
    const listenerPos = camera.getWorldPosition(_v4);
    for (const a of arrowPool) {
      if (!a.active) continue;
      a.life += dt;
      if (a.stuck) {
        a.trailMesh.visible = false;
        if (a.life >= 1.2) {
          a.active = false;
          a.mesh.visible = false;
        }
        continue;
      }
      if (a.life >= 5.5) {
        if (a.whoosh) { sound.stopArrowWhoosh(a.whoosh); a.whoosh = null; }
        a.active = false;
        a.mesh.visible = false;
        a.trailMesh.visible = false;
        continue;
      }

      a.prevPos.copy(a.pos);
      a.vel.y -= 6.2 * dt;
      a.pos.addScaledVector(a.vel, dt);
      a.mesh.position.copy(a.pos);
      a.mesh.lookAt(_v1.copy(a.pos).add(a.vel));

      if (a.whoosh) {
        sound.updateArrowWhoosh(a.whoosh, a.pos, a.vel, listenerPos);
      }

      // Shift trail history & build spiraling plasma ribbon
      for (let s = TRAIL_LEN - 1; s > 0; s--) {
        a.history[s].copy(a.history[s - 1]);
      }
      a.history[0].copy(a.pos);

      for (let s = 0; s < TRAIL_LEN; s++) {
        const pt = a.history[s];
        const phase = elapsed * 18 - s * 0.65;
        const w = 0.045 * (1 - s / TRAIL_LEN);
        const ox = Math.cos(phase) * w;
        const oy = Math.sin(phase) * w;
        a.trailPos[s * 6] = pt.x + ox;
        a.trailPos[s * 6 + 1] = pt.y + oy;
        a.trailPos[s * 6 + 2] = pt.z;
        a.trailPos[s * 6 + 3] = pt.x - ox;
        a.trailPos[s * 6 + 4] = pt.y - oy;
        a.trailPos[s * 6 + 5] = pt.z;
      }
      a.trailMesh.geometry.attributes.position.needsUpdate = true;

      if (Math.random() < 0.65) {
        _v2.set((Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4);
        enemies.spawnEmber(a.pos, _v2, Math.random() < 0.35 ? 0xc084fc : 0xf5c542, 0.55, 0.32);
      }

      let hit = false;
      for (let i = targets.length - 1; i >= 0; i--) {
        const t = targets[i];
        const d = segmentSphereHit(a.prevPos, a.pos, t.group.position);
        if (d <= t.radius) {
          if (a.whoosh) { sound.stopArrowWhoosh(a.whoosh); a.whoosh = null; }
          enemies.hitTargetAt(i, d);
          a.active = false;
          a.mesh.visible = false;
          a.trailMesh.visible = false;
          hit = true;
          break;
        }
      }
      if (hit) continue;

      _v1.subVectors(a.pos, a.prevPos);
      const segLen = _v1.length();
      if (segLen > 0.001) {
        _raycaster.set(a.prevPos, _v1.divideScalar(segLen));
        _raycaster.far = segLen;
        const uiHits = _raycaster.intersectObjects(modes.menuButtons.map((b) => b.mesh), false);
        if (uiHits.length > 0) {
          const btn = modes.menuButtons.find((b) => b.mesh === uiHits[0].object);
          if (btn) {
            if (a.whoosh) { sound.stopArrowWhoosh(a.whoosh); a.whoosh = null; }
            modes.setMode(btn.key, true);
            enemies.spawnShatterVfx(uiHits[0].point, false, true);
            a.active = false;
            a.mesh.visible = false;
            a.trailMesh.visible = false;
            continue;
          }
        }
        const envHits = _raycaster.intersectObjects([...arena.teleportFloorMeshes, ...arena.blockerMeshes], true);
        if (envHits.length > 0) {
          if (a.whoosh) { sound.stopArrowWhoosh(a.whoosh); a.whoosh = null; }
          a.pos.copy(envHits[0].point);
          a.mesh.position.copy(a.pos);
          a.stuck = true;
          a.life = 0;
          sound.playStoneImpact(a.pos);
        }
      }
    }
  }

  // Quest Touch Controllers & Gauntlet Hands
  const controllerSlots = [0, 1].map((idx) => {
    const controller = renderer.xr.getController(idx);
    const grip = renderer.xr.getControllerGrip(idx);
    playerRig.add(controller, grip);

    const hand = handGlb.clone(true);
    hand.scale.x = idx === 1 ? -1 : 1;
    setHandPose(hand, idx === 1 ? 0.76 : 0.28);
    grip.add(hand);

    const rayGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, -0.04),
      new THREE.Vector3(0, 0, -6.5),
    ]);
    const rayLine = new THREE.Line(rayGeo, new THREE.LineBasicMaterial({ color: 0xf5c542, transparent: true, opacity: 0.72 }));
    controller.add(rayLine);

    const reticle = new THREE.Mesh(
      new THREE.RingGeometry(0.018, 0.032, 20),
      new THREE.MeshBasicMaterial({ color: 0xf5c542, side: THREE.DoubleSide })
    );
    reticle.visible = false;
    scene.add(reticle);

    return {
      controller,
      grip,
      hand,
      rayLine,
      reticle,
      handedness: idx === 0 ? 'right' : 'left',
      inputSource: null,
      triggerDown: false,
    };
  });

  const getLeftSlot = () => controllerSlots.find((s) => s.handedness === 'left') || controllerSlots[1];
  const getRightSlot = () => controllerSlots.find((s) => s.handedness === 'right') || controllerSlots[0];

  function triggerHaptic(slot, intensity = 0.5, durationMs = 45) {
    const act = slot?.inputSource?.gamepad?.hapticActuators?.[0];
    if (act && typeof act.pulse === 'function') act.pulse(clamp(intensity, 0, 1), durationMs).catch(() => {});
  }

  // Teleport Parabolic Arc + Fresnel-Rimmed Adinkra Pad
  const ARC_SEGMENTS = 28;
  const arcPositions = new Float32Array((ARC_SEGMENTS + 1) * 3);
  const arcGeo = new THREE.BufferGeometry();
  arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
  const teleportArcLine = new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: 0xffdf70, transparent: true, opacity: 0.92 }));
  teleportArcLine.visible = false;
  teleportArcLine.frustumCulled = false;
  scene.add(teleportArcLine);

  const teleportRing = new THREE.Mesh(
    new THREE.PlaneGeometry(1.45, 1.45),
    new THREE.MeshBasicMaterial({
      map: createAdinkraTexture('teleport', '#f5c542', '#a855f7'),
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  teleportRing.rotation.x = -Math.PI / 2;
  teleportRing.visible = false;
  scene.add(teleportRing);

  const teleportState = { aiming: false, viaTrigger: false, valid: false, target: new THREE.Vector3(), fadeTimer: 0 };
  const bowState = { isDrawing: false, drawAmount: 0, lastHapticStep: 0, desktopCharging: false, desktopChargeTime: 0 };
  let snapTurnReady = true;

  function executeTeleport(targetPos) {
    camera.getWorldPosition(_v1);
    playerRig.position.x += targetPos.x - _v1.x;
    playerRig.position.z += targetPos.z - _v1.z;
    playerRig.position.y = targetPos.y;
    teleportState.fadeTimer = 0.14;
    sound.playTeleport(targetPos);
    triggerHaptic(getLeftSlot(), 0.70, 140);
    triggerHaptic(getRightSlot(), 0.70, 140);
  }

  function snapTurnRig(angleRad) {
    camera.getWorldPosition(_v1);
    playerRig.position.x -= _v1.x;
    playerRig.position.z -= _v1.z;
    playerRig.position.applyAxisAngle(_up, angleRad);
    playerRig.rotateY(angleRad);
    playerRig.position.x += _v1.x;
    playerRig.position.z += _v1.z;
  }

  function updateTeleportArcFromRay(origin, dir) {
    let hitFound = false;
    _v1.copy(origin);
    _v2.copy(dir).normalize().multiplyScalar(13.5);
    arcPositions[0] = _v1.x;
    arcPositions[1] = _v1.y;
    arcPositions[2] = _v1.z;
    let lastIdx = 0;

    for (let i = 1; i <= ARC_SEGMENTS; i++) {
      if (!hitFound) {
        _v3.copy(_v1);
        _v2.y -= 9.8 * 0.065;
        _v1.addScaledVector(_v2, 0.065);
        _v4.subVectors(_v1, _v3);
        const segLen = _v4.length();
        if (segLen > 0.001) {
          _raycaster.set(_v3, _v4.divideScalar(segLen));
          _raycaster.far = segLen;
          const hits = _raycaster.intersectObjects(arena.teleportFloorMeshes, false);
          if (hits.length > 0 && hits[0].face && hits[0].normal.y > 0.5) {
            _v1.copy(hits[0].point);
            teleportState.target.copy(_v1);
            hitFound = true;
          }
        }
        lastIdx = i;
      }
      arcPositions[i * 3] = _v1.x;
      arcPositions[i * 3 + 1] = _v1.y;
      arcPositions[i * 3 + 2] = _v1.z;
    }
    for (let i = lastIdx + 1; i <= ARC_SEGMENTS; i++) {
      arcPositions[i * 3] = _v1.x;
      arcPositions[i * 3 + 1] = _v1.y;
      arcPositions[i * 3 + 2] = _v1.z;
    }
    arcGeo.attributes.position.needsUpdate = true;
    teleportArcLine.visible = true;
    teleportArcLine.material.color.setHex(hitFound ? 0xffdf70 : 0xa855f7);
    teleportState.valid = hitFound;
    teleportRing.visible = hitFound;
    if (hitFound) {
      teleportRing.position.set(teleportState.target.x, teleportState.target.y + 0.03, teleportState.target.z);
      teleportRing.rotation.z += 0.04;
    }
  }

  function attachBowToXR() {
    desktopBowHand.visible = false;
    getLeftSlot().controller.add(bowGlb);
    bowGlb.position.set(0, 0, -0.04);
    bowGlb.rotation.set(0, 0, 0.25);
    bowGlb.scale.setScalar(1);
  }

  function attachBowToDesktop() {
    desktopBowHand.visible = true;
    camera.add(bowGlb);
    bowGlb.position.set(0.24, -0.20, -0.46);
    bowGlb.rotation.set(0.05, 0.08, -0.18);
    bowGlb.scale.setScalar(0.75);
  }
  attachBowToDesktop();

  function checkControllerUiHover(slot) {
    slot.controller.getWorldPosition(_v1);
    _v2.copy(_forward).applyQuaternion(slot.controller.getWorldQuaternion(_q1)).normalize();
    _raycaster.set(_v1, _v2);
    _raycaster.far = 9.0;
    const hits = _raycaster.intersectObjects(modes.menuButtons.map((b) => b.mesh), false);
    if (hits.length > 0) {
      const btn = modes.menuButtons.find((b) => b.mesh === hits[0].object);
      slot.reticle.visible = true;
      slot.reticle.position.copy(hits[0].point).addScaledVector(_v2, -0.02);
      slot.reticle.lookAt(slot.controller.getWorldPosition(_v3));
      return btn || null;
    }
    slot.reticle.visible = false;
    return null;
  }

  for (const slot of controllerSlots) {
    slot.controller.addEventListener('connected', (event) => {
      slot.inputSource = event.data;
      if (event.data?.handedness === 'left' || event.data?.handedness === 'right') {
        slot.handedness = event.data.handedness;
        slot.hand.scale.x = slot.handedness === 'left' ? -1 : 1;
      }
      if (renderer.xr.isPresenting) attachBowToXR();
    });
    slot.controller.addEventListener('disconnected', () => {
      slot.inputSource = null;
      slot.triggerDown = false;
    });
    slot.controller.addEventListener('selectstart', () => {
      sound.unlock();
      slot.triggerDown = true;
      const hoveredBtn = checkControllerUiHover(slot);
      if (hoveredBtn) {
        modes.setMode(hoveredBtn.key, true);
        triggerHaptic(slot, 0.5, 45);
        return;
      }
      if (slot.handedness === 'right') {
        bowGlb.getWorldPosition(_v1);
        slot.controller.getWorldPosition(_v2);
        if (_v1.distanceTo(_v2) <= 0.78) {
          bowState.isDrawing = true;
          bowState.lastHapticStep = 0;
          sound.startDraw();
          triggerHaptic(slot, 0.25, 25);
        }
      } else if (slot.handedness === 'left') {
        _v2.copy(_forward).applyQuaternion(slot.controller.getWorldQuaternion(_q1));
        if (_v2.y < 0.22) {
          teleportState.aiming = true;
          teleportState.viaTrigger = true;
        }
      }
    });
    slot.controller.addEventListener('selectend', () => {
      slot.triggerDown = false;
      if (slot.handedness === 'right' && bowState.isDrawing) {
        if (bowState.drawAmount > 0.08) {
          bowGlb.getWorldPosition(_v1);
          getRightSlot().controller.getWorldPosition(_v2);
          _v3.subVectors(_v1, _v2).normalize();
          fireArrow(_v1, _v3, 18 + bowState.drawAmount * 38);
          sound.playArrowRelease(bowState.drawAmount);
          triggerHaptic(getRightSlot(), 0.85, 65);
          triggerHaptic(getLeftSlot(), 0.60, 55);
        } else {
          sound.stopDraw();
        }
        bowState.isDrawing = false;
        bowState.drawAmount = 0;
        bowGlb.rotation.set(0, 0, 0.25);
        updateBowVisuals(0);
      }
      if (slot.handedness === 'left' && teleportState.viaTrigger) {
        if (teleportState.valid) executeTeleport(teleportState.target);
        teleportState.aiming = false;
        teleportState.viaTrigger = false;
        teleportArcLine.visible = false;
        teleportRing.visible = false;
      }
    });
  }

  function updateVRControls() {
    const leftSlot = getLeftSlot();
    const rightSlot = getRightSlot();
    leftSlot.rayLine.visible = !bowState.isDrawing;
    rightSlot.rayLine.visible = !bowState.isDrawing;

    const hoveredByLeft = checkControllerUiHover(leftSlot);
    const hoveredByRight = bowState.isDrawing ? null : checkControllerUiHover(rightSlot);
    modes.setHoverStates(hoveredByLeft, hoveredByRight);

    setHandPose(leftSlot.hand, 0.78, 0.74, 0.72);
    if (bowState.isDrawing || rightSlot.triggerDown) {
      const c = lerp(0.58, 0.86, bowState.drawAmount);
      setHandPose(rightSlot.hand, c, c, lerp(0.45, 0.72, bowState.drawAmount));
    } else if (hoveredByRight) {
      setHandPose(rightSlot.hand, 0.56, 0.06, 0.44);
    } else {
      setHandPose(rightSlot.hand, 0.26, 0.20, 0.24);
    }

    const leftGp = leftSlot.inputSource?.gamepad;
    if (leftGp?.axes && !teleportState.viaTrigger) {
      const stickY = leftGp.axes.length >= 4 ? leftGp.axes[3] : leftGp.axes[1] || 0;
      if (stickY < -0.55) {
        teleportState.aiming = true;
        leftSlot.controller.getWorldPosition(_v1);
        _v2.copy(_forward).applyQuaternion(leftSlot.controller.getWorldQuaternion(_q1));
        updateTeleportArcFromRay(_v1, _v2);
      } else if (teleportState.aiming) {
        if (teleportState.valid) executeTeleport(teleportState.target);
        teleportState.aiming = false;
        teleportArcLine.visible = false;
        teleportRing.visible = false;
      }
    } else if (teleportState.aiming && teleportState.viaTrigger) {
      leftSlot.controller.getWorldPosition(_v1);
      _v2.copy(_forward).applyQuaternion(leftSlot.controller.getWorldQuaternion(_q1));
      updateTeleportArcFromRay(_v1, _v2);
    }

    const rightGp = rightSlot.inputSource?.gamepad;
    if (rightGp?.axes) {
      const stickX = rightGp.axes.length >= 3 ? rightGp.axes[2] : rightGp.axes[0] || 0;
      if (snapTurnReady && Math.abs(stickX) > 0.65) {
        snapTurnRig(stickX > 0 ? -Math.PI / 6 : Math.PI / 6);
        snapTurnReady = false;
        triggerHaptic(rightSlot, 0.22, 20);
      } else if (!snapTurnReady && Math.abs(stickX) < 0.25) {
        snapTurnReady = true;
      }
    }

    if (bowState.isDrawing) {
      bowGlb.getWorldPosition(_v1);
      rightSlot.controller.getWorldPosition(_v2);
      bowState.drawAmount = clamp((_v1.distanceTo(_v2) - 0.08) / 0.5, 0, 1);
      bowGlb.lookAt(_v2);
      bowGlb.worldToLocal(_nockLocal.copy(rightSlot.controller.getWorldPosition(_v4)));
      updateBowVisuals(bowState.drawAmount, _nockLocal);
      sound.updateDraw(bowState.drawAmount);
      const step = Math.floor(bowState.drawAmount * 5);
      if (step > bowState.lastHapticStep) {
        bowState.lastHapticStep = step;
        const tensionIntensity = clamp(0.12 + step * 0.055, 0.12, 0.35);
        triggerHaptic(rightSlot, tensionIntensity, 28);
        triggerHaptic(leftSlot, tensionIntensity * 0.8, 22);
      }
    }
  }

  return {
    bowState,
    teleportState,
    attachBowToXR,
    attachBowToDesktop,
    updateBowVisuals,
    updateTeleportArcFromRay,
    executeTeleport,
    hideTeleport() {
      teleportArcLine.visible = false;
      teleportRing.visible = false;
    },
    beginDesktopCharge() {
      if (bowState.desktopCharging) return;
      bowState.desktopCharging = true;
      bowState.desktopChargeTime = 0;
      sound.startDraw();
    },
    releaseDesktopCharge(crosshairRing) {
      if (!bowState.desktopCharging) return;
      bowState.desktopCharging = false;
      if (bowState.drawAmount > 0.08) {
        camera.getWorldPosition(_v1);
        camera.getWorldDirection(_v2);
        _v1.addScaledVector(_v2, 0.42);
        fireArrow(_v1, _v2, 18 + bowState.drawAmount * 38);
        sound.playArrowRelease(bowState.drawAmount);
      } else {
        sound.stopDraw();
      }
      bowState.drawAmount = 0;
      updateBowVisuals(0);
      if (crosshairRing) {
        crosshairRing.setAttribute('r', '18');
        crosshairRing.setAttribute('stroke', 'rgba(245,197,66,0.55)');
      }
    },
    updateArrows,
    updateVRControls,
  };
}
