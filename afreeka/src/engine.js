// ASTRAL MORTAR: Solar Hearth · Sovereign Edition — Core 120 BPM Rhythm-Physics & Canvas Renderer
window.ENGINE = (() => {
  const W = 1280, H = 720;
  const COUNTER_BACK_Y = 474;
  const FLOOR_Y = 635;
  const GRAVITY = 880;
  const MORTARS = [
    { id: 0, x: 280, y: 538, rimY: 500, r: 44 },
    { id: 1, x: 465, y: 538, rimY: 500, r: 44 },
  ];
  const DJEMBE_POS = { x: 608, y: 535, r: 42 };
  const PARTITION_X = 732;
  const PARTITION_TOP_Y = 305;

  const STYLE_TIERS = [
    { rank: 'D',   min: 0,    mult: 1.00, color: '#9ca3af' },
    { rank: 'C',   min: 220,  mult: 1.15, color: '#60a5fa' },
    { rank: 'B',   min: 520,  mult: 1.35, color: '#34d399' },
    { rank: 'A',   min: 920,  mult: 1.60, color: '#fbbf24' },
    { rank: 'S',   min: 1450, mult: 1.90, color: '#f97316' },
    { rank: 'SS',  min: 2150, mult: 2.20, color: '#ec4899' },
    { rank: 'SSS', min: 3000, mult: 2.50, color: '#ffe399' },
  ];

  let canvas, ctx;
  let imgs = {};
  let mode = 'title'; // 'title' | 'dialogue' | 'playing' | 'paused' | 'results'
  let lastTs = 0;
  let rafId = 0;

  // Persistent save state (injected/synced with UI)
  let save = null;
  let onHudUpdate = () => {};
  let onStageEnd = () => {};

  // Ambient title & pavilion particles
  let petals = [];
  let fireflies = [];

  // Active stage runtime state
  let st = null;

  function init(canvasEl, saveRef, callbacks) {
    canvas = canvasEl;
    ctx = canvas.getContext('2d');
    save = saveRef;
    onHudUpdate = callbacks.onHudUpdate || (() => {});
    onStageEnd = callbacks.onStageEnd || (() => {});
    loadImages();
    initAmbientParticles();
    bindInput();
    resizeCanvas();
    window.addEventListener('resize', resizeCanvas);
    lastTs = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  function loadImages() {
    if (!window.IMAGE_ASSETS) return;
    for (const [k, uri] of Object.entries(window.IMAGE_ASSETS)) {
      const im = new Image();
      im.src = uri;
      imgs[k] = im;
    }
  }

  function resizeCanvas() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function initAmbientParticles() {
    petals = [];
    fireflies = [];
    for (let i = 0; i < 28; i++) {
      petals.push({
        x: Math.random() * W, y: Math.random() * H,
        vx: -18 - Math.random() * 24, vy: 14 + Math.random() * 22,
        rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 2.2,
        sz: 4 + Math.random() * 5, alpha: 0.45 + Math.random() * 0.45,
      });
    }
    for (let i = 0; i < 22; i++) {
      fireflies.push({
        x: Math.random() * W, y: 60 + Math.random() * 520,
        ph: Math.random() * Math.PI * 2, sp: 1.2 + Math.random() * 1.8,
        r: 1.8 + Math.random() * 2.5,
      });
    }
  }

  function setMode(m) {
    mode = m;
    if (m === 'title') AUDIO.playBgm('bgm_title');
  }

  // Deterministic seeded PRNG for speedrun seeds
  function mulberry32(a) {
    return function () {
      let t = (a += 0x6d2b79f5);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hasUpgrade(id) {
    return save && save.upgrades && save.upgrades.includes(id);
  }

  function hasPact(id) {
    return save && save.pacts && save.pacts.includes(id);
  }

  function getPactMult() {
    let m = 1.0;
    for (const p of GAME_DATA.PACTS) if (hasPact(p.id)) m += p.mult;
    return m;
  }

  function getDiff() {
    return GAME_DATA.DIFFICULTIES[save?.difficulty || 'sovereign'] || GAME_DATA.DIFFICULTIES.sovereign;
  }

  function startChapter(chapterId, seedVal) {
    const ch = GAME_DATA.CHAPTERS.find((c) => c.id === chapterId) || GAME_DATA.CHAPTERS[0];
    const diff = getDiff();
    const pactMult = getPactMult();
    const seed = seedVal || (Date.now() & 0xffffff);
    const rng = mulberry32(seed);
    const mech = new Set(ch.mechanics);
    const maxHearts = save.zen ? 99 : (hasPact('glass') ? 1 : diff.hearts);
    const timeLimit = ch.time + (hasUpgrade('r_chrono') ? 12 : 0);

    // Build hanging Spice Sifters
    const sifters = ch.spices.map((spId, idx) => {
      const count = ch.spices.length;
      const baseX = count === 2 ? (460 + idx * 175) : count === 3 ? (385 + idx * 140) : (355 + idx * 108);
      const baseY = 175 + (idx % 2) * 34;
      return {
        spice: spId, baseX, baseY, x: baseX, y: baseY, r: 34,
        swayAmp: mech.has('pulleys') ? 44 : 7,
        swayFreq: mech.has('pulleys') ? (1.5 + idx * 0.25) * (hasPact('turbo') ? 1.35 : 1) : 0.7,
        phase: idx * 1.4,
        pulse: 0,
      };
    });

    // Build Patrons / Boss slots on RIGHT (x = 796..1118)
    const slots = [];
    if (ch.boss) {
      slots.push({
        idx: 0, baseX: 985, x: 985, y: COUNTER_BACK_Y,
        patronId: ch.host, isBoss: true, isVip: true, lane: 0,
        order: null, lean: 0, hop: 0, rimGlow: 0, sparkles: [],
        lastCompleteAt: -10,
      });
    } else {
      const slotXs = [830, 965, 1100];
      for (let i = 0; i < 3; i++) {
        const pid = ch.patrons[i % ch.patrons.length];
        slots.push({
          idx: i, baseX: slotXs[i], x: slotXs[i], y: COUNTER_BACK_Y,
          patronId: pid, isBoss: false,
          isVip: mech.has('vip') && i === 1,
          lane: i % 2,
          order: null, lean: 0, hop: 0, rimGlow: 0, sparkles: [],
          lastCompleteAt: -10,
        });
      }
    }

    st = {
      ch, mech, diff, pactMult, seed, rng,
      igt: 0, timeLeft: timeLimit, timeLimit,
      hearts: maxHearts, maxHearts,
      score: 0, goldEarned: 0,
      served: 0, goal: ch.goal,
      combo: 0, maxCombo: 0, perfects: 0, glazes: 0, counters: 0,
      stylePts: 0, styleRank: STYLE_TIERS[0],
      solaris: hasUpgrade('r_sash') ? 30 : 0,
      encoreTimer: 0,
      hitstop: 0, shake: 0,
      lastBeatIdx: -1,
      amara: {
        x: 205, targetX: 205, y: 540, vy: 0,
        pose: 'idle', poseTimer: 0,
        mortarIdx: 0,
        dashTimer: 0, dashCd: 0,
        jumping: false,
      },
      kibo: { x: 76, y: 560, saveCd: 0, hop: 0 },
      nyota: { active: hasUpgrade('r_nyota'), x: 185, y: 340, t: 0, actionCd: 0 },
      doughs: [
        { mortarIdx: 0, stage: 0, hits: 0, pulse: 0, windPierce: false },
        { mortarIdx: 1, stage: 0, hits: 0, pulse: 0, windPierce: false },
      ],
      dishes: [],
      sifters,
      slots,
      boss: ch.boss ? {
        hp: ch.bossHp, maxHp: ch.bossHp, guard: 2, maxGuard: 2,
        orbTimer: 3.4, djembePulse: 0, partitionPulse: 0,
      } : null,
      orbs: [],
      drones: [],
      crowns: [],
      skewers: [],
      updrafts: mech.has('updraft') ? [{ x: 560, w: 68, phase: 0 }] : [],
      totem: null,
      totemSpawned: false,
      shockwaves: [],
      particles: [],
      floatTexts: [],
      drag: null, // { mortarIdx, x, y, vx, vy }
      droneTimer: 4.5,
      crownTimer: 5.5,
      skewerTimer: 6.0,
      autoPestleBeat: 0,
      ended: false,
    };

    // Spawn initial orders
    for (const s of st.slots) spawnOrder(s);
    // Give mortar 0 a ready stage-0 dough immediately
    mode = 'playing';
    AUDIO.playBgm(ch.boss ? 'bgm_boss' : 'bgm_play');
    AUDIO.play('vo_showtime', 0.9);
    spawnFloat(640, 250, ch.boss ? `HIGH COUNCIL SHOWDOWN · ${GAME_DATA.CAST[ch.host].name.toUpperCase()}` : `CHAPTER ${ch.id} · SHOWTIME!`, '#ffe399', 28);
    pushHud();
  }

  function spawnOrder(slot) {
    const spices = st.ch.spices;
    const sp = spices[Math.floor(st.rng() * spices.length)];
    const wantGlaze = (st.ch.id >= 2 && st.rng() < (slot.isBoss ? 0.42 : 0.24));
    const wantCrown = (st.mech.has('crowns') && st.rng() < 0.22);
    const basePatience = (slot.isBoss ? 24 : 20) / (st.diff.speed * (hasPact('rush') ? 1.22 : 1.0));
    const patience = basePatience * (hasUpgrade('d_lantern') ? 1.18 : 1.0);
    slot.order = {
      spice: sp,
      wantGlaze,
      wantCrown,
      patience,
      maxPatience: patience,
      isVip: slot.isVip || (st.mech.has('vip') && st.rng() < 0.35),
    };
  }

  function addStyle(pts) {
    st.stylePts = Math.min(3600, st.stylePts + pts);
    let tier = STYLE_TIERS[0];
    for (const t of STYLE_TIERS) if (st.stylePts >= t.min) tier = t;
    st.styleRank = tier;
  }

  function addScore(base, x, y, label) {
    const mult = st.styleRank.mult * st.diff.mult * st.pactMult;
    const pts = Math.round(base * mult);
    st.score += pts;
    const gold = Math.max(4, Math.round(pts * 0.045 * (hasUpgrade('r_chrono') ? 1.12 : 1.0)));
    st.goldEarned += gold;
    if (label) spawnFloat(x, y, `${label} +${pts}`, '#ffe399', 19);
  }

  function spawnFloat(x, y, text, color = '#ffe399', size = 20) {
    st.floatTexts.push({ x, y, text, color, size, life: 1.05, maxLife: 1.05 });
  }

  function spawnBurst(x, y, color, count = 14, speed = 220) {
    for (let i = 0; i < count; i++) {
      const a = (Math.PI * 2 * i) / count + Math.random() * 0.35;
      const sp = speed * (0.4 + Math.random() * 0.7);
      st.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40,
        color, r: 2.5 + Math.random() * 3.5, life: 0.55 + Math.random() * 0.35, maxLife: 0.9, star: i % 3 === 0,
      });
    }
  }

  function triggerPatronDelight(specificSlot) {
    const list = specificSlot ? [specificSlot] : st.slots;
    for (const s of list) {
      s.hop = 1.0;
      s.rimGlow = 1.0;
      for (let i = 0; i < 4; i++) {
        s.sparkles.push({
          ox: (Math.random() - 0.5) * 90,
          oy: -50 - Math.random() * 90,
          life: 0.75 + Math.random() * 0.3,
          sz: 6 + Math.random() * 6,
        });
      }
    }
  }

  function unlockCodex(id) {
    if (!save.codex.includes(id)) {
      save.codex.push(id);
      const entry = GAME_DATA.CODEX.find((c) => c.id === id);
      if (entry) spawnFloat(640, 128, `CODEX UNLOCKED: ${entry.name}`, '#b978ff', 20);
    }
  }

  // ---------------- PLAYER ACTIONS ----------------

  function poundMortar(mIdx) {
    if (!st || mode !== 'playing') return;
    AUDIO.unlock();
    // First check if a Boss Kinetic Orb is near for Blink Counter-Deflect!
    if (tryCounterOrb()) return;
    // Check if Amara is jumping & a Sky-Vulture Drone is in parry range
    if (st.amara.jumping && tryParryDrone()) return;

    const m = MORTARS[mIdx];
    st.amara.mortarIdx = mIdx;
    st.amara.targetX = m.x - 68;
    st.amara.pose = 'slam';
    st.amara.poseTimer = 0.24;

    const beat = AUDIO.getBeatInfo();
    let perfWindow = st.diff.perfectMs + (hasUpgrade('t_pestle') ? 14 : 0);
    if (hasPact('strict')) perfWindow *= 0.70;
    const isPerfect = beat.distMs <= perfWindow;
    const isGood = beat.distMs <= perfWindow * 2.2;

    const d = st.doughs[mIdx];
    d.pulse = 1.0;

    if (isPerfect) {
      d.stage = 2;
      d.hits = 2;
      d.windPierce = true;
      st.perfects++;
      st.combo++;
      st.maxCombo = Math.max(st.maxCombo, st.combo);
      st.solaris = Math.min(100, st.solaris + (hasUpgrade('t_paddle') ? 11 : 8.5));
      st.hitstop = 0.042;
      st.shake = 7;
      addStyle(140);
      addScore(150, m.x, m.y - 68, 'SOVEREIGN PERFECT!');
      AUDIO.play('sfx_perfect_strike', 0.92);
      if (st.combo % 4 === 1) AUDIO.play('vo_perfect', 0.85);
      // Twin kinetic shockwaves stun overhead Sky-Vulture Drones!
      const rad = hasUpgrade('t_pestle') ? 280 : 210;
      st.shockwaves.push({ x: m.x, y: m.rimY, r: 16, maxR: rad, life: 0.42, color: '#ffe399' });
      st.shockwaves.push({ x: m.x, y: m.rimY, r: 8, maxR: rad * 0.75, life: 0.35, color: '#b978ff' });
      for (const dr of st.drones) {
        if (Math.hypot(dr.x - m.x, dr.y - m.rimY) < rad + 40 && !dr.stunned) {
          dr.stunned = 2.6;
          AUDIO.play('sfx_drone_parry', 0.8);
          spawnFloat(dr.x, dr.y - 26, 'SHOCKWAVE STUN!', '#b978ff', 17);
          addStyle(110);
        }
      }
      spawnBurst(m.x, m.rimY, '#ffe399', 16, 260);
      triggerPatronDelight(null);
    } else {
      d.stage = Math.min(2, d.stage + 1);
      d.hits++;
      if (isGood) {
        st.combo++;
        st.solaris = Math.min(100, st.solaris + 4.5);
        addStyle(55);
        spawnFloat(m.x, m.y - 58, d.stage === 2 ? 'SILKY FUFU!' : 'GOOD BEAT!', '#ffb703', 17);
      } else {
        spawnFloat(m.x, m.y - 58, d.stage === 2 ? 'READY TO SERVE' : 'POUND!', '#e2d4c0', 15);
      }
      AUDIO.play('sfx_pestle_thud', 0.85);
      AUDIO.play('sfx_dough_squish', 0.55);
      spawnBurst(m.x, m.rimY, '#f4c455', 8, 140);
    }
    pushHud();
  }

  // Compute smart ballistic velocity from (sx, sy) to (tx, ty) in flightTime seconds
  function solveArc(sx, sy, tx, ty, flightTime) {
    const vx = (tx - sx) / flightTime;
    const vy = (ty - sy - 0.5 * GRAVITY * flightTime * flightTime) / flightTime;
    return { vx, vy };
  }

  function smartServe(targetSlotIdx) {
    if (!st || mode !== 'playing') return;
    AUDIO.unlock();
    if (tryCounterOrb()) return;
    if (st.amara.jumping && tryParryDrone()) return;

    // Pick a Stage-2 dough (prefer Amara's active mortar)
    let mIdx = st.doughs[st.amara.mortarIdx].stage >= 2 ? st.amara.mortarIdx : st.doughs.findIndex((d) => d.stage >= 2);
    if (mIdx < 0) {
      // If none ready, pound the active mortar instead so [K] feels responsive!
      poundMortar(st.amara.mortarIdx);
      return;
    }

    // Choose target slot
    let slot = typeof targetSlotIdx === 'number' ? st.slots[targetSlotIdx] : null;
    if (!slot || !slot.order) {
      // Pick most urgent slot
      slot = st.slots.filter((s) => s.order).sort((a, b) => a.order.patience - b.order.patience)[0] || st.slots[0];
    }

    const m = MORTARS[mIdx];
    const d = st.doughs[mIdx];
    st.amara.mortarIdx = mIdx;
    st.amara.targetX = m.x - 58;
    st.amara.pose = 'lunge';
    st.amara.poseTimer = 0.28;

    const sx = m.x + 12, sy = m.rimY - 12;
    let vel;

    if (st.boss) {
      // In Boss battles, smart-shot banks onto the Resonant Royal Djembe Drum to vault over the Ndebele Partition!
      vel = solveArc(sx, sy, DJEMBE_POS.x, DJEMBE_POS.y - 22, 0.42);
    } else if (slot && slot.order) {
      // Aim through the needed hanging spice sifter if available!
      const sifter = st.sifters.find((sf) => sf.spice === slot.order.spice);
      if (sifter) {
        // Compute arc that passes right through sifter on its way to slot
        const tToSifter = 0.46;
        const arc1 = solveArc(sx, sy, sifter.x, sifter.y, tToSifter);
        // Check where it lands at y = COUNTER_BACK_Y - 10; blend gently toward slot
        const arcDirect = solveArc(sx, sy, slot.x, COUNTER_BACK_Y - 18, 0.96);
        vel = { vx: arc1.vx * 0.45 + arcDirect.vx * 0.55, vy: Math.min(arc1.vy, arcDirect.vy) - 38 };
      } else {
        vel = solveArc(sx, sy, slot.x, COUNTER_BACK_Y - 18, 0.92);
      }
    } else {
      vel = { vx: 490, vy: -520 };
    }

    launchDish(mIdx, vel.vx, vel.vy, d.windPierce, slot ? slot.idx : 0);
  }

  function launchDish(mIdx, vx, vy, windPierce, guidedSlotIdx = -1) {
    const m = MORTARS[mIdx];
    st.doughs[mIdx] = { mortarIdx: mIdx, stage: 0, hits: 0, pulse: 0, windPierce: false };
    st.dishes.push({
      x: m.x + 12, y: m.rimY - 14,
      vx, vy,
      r: 17,
      spice: null,
      glazed: false,
      crowned: false,
      djembeVaulted: false,
      rimBounced: false,
      windPierce: !!windPierce,
      guidedSlotIdx,
      trail: [],
      age: 0,
    });
    AUDIO.play('sfx_paddle_drive', 0.88);
    spawnBurst(m.x + 16, m.rimY - 10, '#ffe399', 10, 180);
  }

  function jumpParry() {
    if (!st || mode !== 'playing') return;
    AUDIO.unlock();
    if (!st.amara.jumping) {
      st.amara.jumping = true;
      st.amara.vy = -520;
      st.amara.pose = 'slam';
      st.amara.poseTimer = 0.32;
      AUDIO.play('sfx_hover_dash', 0.72, 1.25);
    }
    tryParryDrone();
    tryCounterOrb();
  }

  function tryParryDrone() {
    let hit = false;
    for (let i = st.drones.length - 1; i >= 0; i--) {
      const dr = st.drones[i];
      if (Math.hypot(dr.x - st.amara.x, dr.y - (st.amara.y - 60)) < 165) {
        st.drones.splice(i, 1);
        st.solaris = Math.min(100, st.solaris + 14);
        st.hitstop = 0.045;
        st.shake = 8;
        addStyle(180);
        addScore(240, dr.x, dr.y, 'DRONE PARRY!');
        AUDIO.play('sfx_drone_parry', 0.92);
        spawnBurst(dr.x, dr.y, '#ff9c42', 18, 280);
        hit = true;
      }
    }
    return hit;
  }

  function tryCounterOrb(clickX, clickY) {
    if (!st || !st.orbs.length) return false;
    for (const orb of st.orbs) {
      if (orb.deflected) continue;
      const nearClick = typeof clickX === 'number' && Math.hypot(orb.x - clickX, orb.y - clickY) < 68;
      const nearAmara = orb.x < 680 && orb.x > 110;
      if (nearClick || (typeof clickX !== 'number' && nearAmara)) {
        orb.deflected = true;
        orb.vx = 780;
        orb.vy = (350 - orb.y) * 1.4;
        st.counters++;
        st.solaris = Math.min(100, st.solaris + 22);
        st.hitstop = 0.055;
        st.shake = 10;
        addStyle(260);
        addScore(320, orb.x, orb.y - 24, 'BLINK COUNTER!');
        AUDIO.play('sfx_counter_deflect', 0.95);
        AUDIO.play('vo_counter', 0.9);
        st.shockwaves.push({ x: orb.x, y: orb.y, r: 12, maxR: 130, life: 0.35, color: '#ffe399' });
        spawnBurst(orb.x, orb.y, '#b978ff', 20, 310);
        st.amara.pose = 'lunge';
        st.amara.poseTimer = 0.25;
        return true;
      }
    }
    return false;
  }

  function hoverSlideDash() {
    if (!st || mode !== 'playing' || st.amara.dashCd > 0) return;
    AUDIO.unlock();
    st.amara.dashTimer = 0.34;
    st.amara.dashCd = 0.9;
    st.amara.pose = 'lunge';
    st.amara.poseTimer = 0.34;
    AUDIO.play('sfx_hover_dash', 0.9);
    // Scoop any low/falling dish in the prep zone back into Mortar 0!
    let saved = 0;
    for (let i = st.dishes.length - 1; i >= 0; i--) {
      const ds = st.dishes[i];
      if (ds.x < 715 && ds.y > 460 && ds.vy > 0) {
        st.dishes.splice(i, 1);
        st.doughs[0].stage = 2;
        st.doughs[0].windPierce = true;
        saved++;
      }
    }
    if (saved > 0) {
      addStyle(180);
      addScore(200, st.amara.x + 60, 560, 'KENTE FLOOR SAVE!');
      spawnBurst(st.amara.x + 60, 590, '#2ec4b6', 16, 230);
    } else {
      spawnFloat(st.amara.x + 40, 560, 'HOVER SLIDE!', '#2ec4b6', 16);
    }
  }

  function triggerEncore() {
    if (!st || mode !== 'playing' || st.solaris < 80) return;
    AUDIO.unlock();
    st.solaris = 0;
    st.encoreTimer = 1.65;
    st.hitstop = 0.06;
    st.shake = 12;
    AUDIO.play('sfx_encore_fanfare', 0.96);
    AUDIO.play('vo_encore', 0.95);
    unlockCodex('c_enc');
    if (hasUpgrade('d_samovar') && st.hearts < st.maxHearts) {
      st.hearts++;
      spawnFloat(260, 130, 'BISSAP SAMOVAR +1 ♥', '#ff4d7d', 20);
    }
    // Upgrade & honey-glaze all doughs and active dishes!
    for (const d of st.doughs) { d.stage = 2; d.windPierce = true; }
    for (const ds of st.dishes) { ds.glazed = true; ds.crowned = true; if (!ds.spice) ds.spice = st.ch.spices[0]; }
    // Shatter Boss Guard & deal 1 direct Boss HP!
    if (st.boss) {
      st.boss.guard = 0;
      st.boss.hp = Math.max(1, st.boss.hp - 1);
      st.served = Math.min(st.goal - 1, st.served + 1);
      spawnFloat(980, 260, 'GUARD SHATTERED! -1 COURSE', '#ffe399', 24);
    }
    // Clear hostile drones & orbs
    st.drones.length = 0;
    st.orbs.length = 0;
    addStyle(450);
    addScore(500, 640, 240, 'SOLARIS GRAND ENCORE!');
    triggerPatronDelight(null);
    pushHud();
  }

  // ---------------- INPUT (MOUSE / TOUCH / KEYBOARD) ----------------

  function canvasCoords(e) {
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (W / rect.width);
    const cy = (e.clientY - rect.top) * (H / rect.height);
    return { x: cx, y: cy };
  }

  function bindInput() {
    canvas.addEventListener('pointerdown', (e) => {
      if (mode !== 'playing' || !st) return;
      AUDIO.unlock();
      const p = canvasCoords(e);

      // 1) Check Kinetic Rhythm Orb click for Blink Counter-Deflect
      if (tryCounterOrb(p.x, p.y)) return;

      // 2) Check Sky-Vulture Drone click for jump-parry
      for (let i = st.drones.length - 1; i >= 0; i--) {
        const dr = st.drones[i];
        if (Math.hypot(p.x - dr.x, p.y - dr.y) < 46) {
          st.amara.jumping = true;
          st.amara.vy = -440;
          st.drones.splice(i, 1);
          st.solaris = Math.min(100, st.solaris + 14);
          addStyle(180);
          addScore(240, dr.x, dr.y, 'DRONE PARRY!');
          AUDIO.play('sfx_drone_parry', 0.92);
          spawnBurst(dr.x, dr.y, '#ff9c42', 16, 260);
          return;
        }
      }

      // 3) Check Mortar click (pound if < stage 2, or begin Manual Slingshot Drag-Aim if stage 2!)
      for (const m of MORTARS) {
        if (Math.hypot(p.x - m.x, p.y - m.rimY) < 62) {
          if (st.doughs[m.id].stage >= 2) {
            st.drag = { mortarIdx: m.id, sx: m.x + 12, sy: m.rimY - 12, px: p.x, py: p.y, vx: 520, vy: -520, moved: false };
            st.amara.mortarIdx = m.id;
            st.amara.targetX = m.x - 62;
          } else {
            poundMortar(m.id);
          }
          return;
        }
      }

      // 4) Check Calabash Tasting Platter click (1-Click Smart Bank-Shot!)
      if (p.x > 740 && p.y > 260 && p.y < 590) {
        let bestIdx = 0, bestDist = 9999;
        st.slots.forEach((s, idx) => {
          const d = Math.abs(p.x - s.x);
          if (d < bestDist) { bestDist = d; bestIdx = idx; }
        });
        smartServe(bestIdx);
        return;
      }

      // 5) Clicking left prep zone pounds active mortar
      if (p.x < 700) {
        poundMortar(p.x > 375 ? 1 : 0);
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (!st || !st.drag || mode !== 'playing') return;
      const p = canvasCoords(e);
      const dx = st.drag.sx - p.x;
      const dy = st.drag.sy - p.y;
      if (Math.hypot(p.x - st.drag.px, p.y - st.drag.py) > 12) st.drag.moved = true;
      st.drag.vx = Math.max(160, Math.min(980, dx * 4.2 + 240));
      st.drag.vy = Math.max(-920, Math.min(-180, dy * 4.5 - 260));
    });

    window.addEventListener('pointerup', () => {
      if (!st || !st.drag || mode !== 'playing') return;
      const dr = st.drag;
      st.drag = null;
      if (dr.moved) {
        st.amara.pose = 'lunge';
        st.amara.poseTimer = 0.28;
        launchDish(dr.mortarIdx, dr.vx, dr.vy, st.doughs[dr.mortarIdx].windPierce, -1);
      } else {
        // Short click on ready dough fires smart bank-shot!
        smartServe();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (mode !== 'playing' || !st) return;
      const k = e.key.toLowerCase();
      if (k === 'j' || k === ' ') { e.preventDefault(); poundMortar(st.amara.mortarIdx); }
      else if (k === 'k') { e.preventDefault(); smartServe(); }
      else if (k === 'a' || k === 'arrowleft') { st.amara.mortarIdx = 0; st.amara.targetX = MORTARS[0].x - 68; }
      else if (k === 'd' || k === 'arrowright') { st.amara.mortarIdx = 1; st.amara.targetX = MORTARS[1].x - 68; }
      else if (k === 'w' || k === 'arrowup') { e.preventDefault(); jumpParry(); }
      else if (k === 's' || k === 'arrowdown') { e.preventDefault(); hoverSlideDash(); }
      else if (k === 'f') { e.preventDefault(); triggerEncore(); }
    });
  }

  // ---------------- UPDATE LOOP ----------------

  function updateAmbient(dt) {
    for (const pt of petals) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.rot += pt.vr * dt;
      if (pt.x < -20) pt.x = W + 20;
      if (pt.y > H + 20) { pt.y = -20; pt.x = Math.random() * W; }
    }
    for (const ff of fireflies) ff.ph += ff.sp * dt;
  }

  function updatePlaying(dt) {
    if (!st || st.ended) return;

    // Continuous 120 BPM clock ticks even during hitstop!
    const beat = AUDIO.getBeatInfo();
    if (beat.beatIndex !== st.lastBeatIdx) {
      st.lastBeatIdx = beat.beatIndex;
      // Subtle rhythmic percussion pulse
      if (beat.barBeat === 0) AUDIO.play('sfx_beat_udu', 0.22);
      else if (beat.barBeat === 2) AUDIO.play('sfx_beat_shekere', 0.16);
      // Solar-Turbine Auto Pestle on Mortar 1 every 2 beats
      if (st.mech.has('autoturbine') && beat.beatIndex % 2 === 0) {
        const d1 = st.doughs[1];
        if (d1.stage < 2) {
          d1.stage++;
          d1.pulse = 1.0;
          if (d1.stage === 2) d1.windPierce = true;
          spawnBurst(MORTARS[1].x, MORTARS[1].rimY, '#2ec4b6', 6, 110);
        }
      }
    }

    if (st.encoreTimer > 0) st.encoreTimer = Math.max(0, st.encoreTimer - dt);
    if (st.shake > 0) st.shake = Math.max(0, st.shake - dt * 28);
    if (st.hitstop > 0) {
      st.hitstop = Math.max(0, st.hitstop - dt);
      return;
    }

    st.igt += dt;
    st.timeLeft = Math.max(0, st.timeLeft - dt);
    if (st.timeLeft <= 0 && !save.zen) {
      finishStage(false);
      return;
    }

    // Gentle style decay
    st.stylePts = Math.max(0, st.stylePts - dt * 26);
    let tier = STYLE_TIERS[0];
    for (const t of STYLE_TIERS) if (st.stylePts >= t.min) tier = t;
    st.styleRank = tier;

    // Update Amara
    const am = st.amara;
    am.x += (am.targetX - am.x) * Math.min(1, dt * 16);
    if (am.poseTimer > 0) {
      am.poseTimer -= dt;
      if (am.poseTimer <= 0) am.pose = 'idle';
    }
    if (am.dashTimer > 0) am.dashTimer = Math.max(0, am.dashTimer - dt);
    if (am.dashCd > 0) am.dashCd = Math.max(0, am.dashCd - dt);
    if (am.jumping) {
      am.y += am.vy * dt;
      am.vy += 1550 * dt;
      if (am.y >= 540) { am.y = 540; am.vy = 0; am.jumping = false; }
    }

    // Kibo & Nyota familiars
    if (st.kibo.saveCd > 0) st.kibo.saveCd -= dt;
    if (st.kibo.hop > 0) st.kibo.hop = Math.max(0, st.kibo.hop - dt * 3);
    if (st.nyota.active) {
      st.nyota.t += dt * 2.4;
      st.nyota.x = am.x + 30 + Math.sin(st.nyota.t) * 55;
      st.nyota.y = 315 + Math.cos(st.nyota.t * 1.4) * 26;
      if (st.nyota.actionCd > 0) st.nyota.actionCd -= dt;
      else {
        // Auto-stun nearby drone or grab crown!
        const dr = st.drones.find((d) => !d.stunned);
        if (dr) {
          dr.stunned = 2.4;
          st.nyota.actionCd = 4.0;
          spawnFloat(dr.x, dr.y - 24, 'NYOTA SUN-FLASH!', '#ffe399', 16);
          spawnBurst(dr.x, dr.y, '#ffe399', 10, 180);
          AUDIO.play('sfx_crown_chime', 0.6);
        }
      }
    }

    // Dough pulses
    for (const d of st.doughs) if (d.pulse > 0) d.pulse = Math.max(0, d.pulse - dt * 4);

    // Sifters sway
    for (const sf of st.sifters) {
      sf.x = sf.baseX + Math.sin(st.igt * sf.swayFreq + sf.phase) * sf.swayAmp;
      if (sf.pulse > 0) sf.pulse = Math.max(0, sf.pulse - dt * 3.5);
    }

    // Updrafts
    for (const u of st.updrafts) u.phase += dt * 4;

    // Non-overlapping 2-lane Mag-Lev Serving Tracks
    const turbo = hasPact('turbo') ? 1.35 : 1.0;
    if (st.mech.has('maglev') && !st.boss) {
      const amp = 42;
      st.slots[0].x = 832 + Math.sin(st.igt * 1.15 * turbo) * amp;
      st.slots[1].x = 975 + Math.sin(st.igt * 1.15 * turbo + Math.PI) * amp;
      st.slots[2].x = 1110 + Math.sin(st.igt * 1.15 * turbo) * amp;
    }

    // Living Patron Posture: attentive forward lean when dish airborne toward counter OR slingshot dragging!
    const dishInbound = st.dishes.some((ds) => ds.vx > 20 && ds.x > 250) || !!st.drag;
    for (const s of st.slots) {
      const targetLean = dishInbound ? 1.0 : 0.0;
      s.lean += (targetLean - s.lean) * Math.min(1, dt * 8.5);
      if (s.hop > 0) s.hop = Math.max(0, s.hop - dt * 3.2);
      if (s.rimGlow > 0) s.rimGlow = Math.max(0, s.rimGlow - dt * 2.0);
      for (let i = s.sparkles.length - 1; i >= 0; i--) {
        s.sparkles[i].life -= dt;
        s.sparkles[i].oy -= dt * 24;
        if (s.sparkles[i].life <= 0) s.sparkles.splice(i, 1);
      }
      if (s.order) {
        s.order.patience -= dt;
        if (s.order.patience <= 0) {
          if (!save.zen) {
            st.hearts--;
            st.combo = 0;
            st.shake = 10;
            spawnFloat(s.x, COUNTER_BACK_Y - 120, 'ORDER MISSED! -1 ♥', '#ff4d7d', 20);
            if (st.hearts <= 0) { finishStage(false); return; }
          }
          spawnOrder(s);
          pushHud();
        }
      }
    }

    // Boss Orb attacks
    if (st.boss) {
      if (st.boss.djembePulse > 0) st.boss.djembePulse = Math.max(0, st.boss.djembePulse - dt * 4);
      if (st.boss.partitionPulse > 0) st.boss.partitionPulse = Math.max(0, st.boss.partitionPulse - dt * 4);
      st.boss.orbTimer -= dt * turbo;
      if (st.boss.orbTimer <= 0) {
        st.boss.orbTimer = Math.max(2.6, 4.6 - st.ch.id * 0.12);
        st.orbs.push({
          x: 920, y: 315 + (st.rng() - 0.5) * 90,
          vx: -260 * st.diff.speed * turbo, vy: 28,
          r: 22, deflected: false, ph: 0,
        });
        AUDIO.play('sfx_orb_telegraph', 0.85);
        spawnFloat(890, 250, 'KINETIC ORB! CLICK OR [J]/[K] TO COUNTER!', '#b978ff', 17);
      }
    }

    // Update Orbs
    for (let i = st.orbs.length - 1; i >= 0; i--) {
      const o = st.orbs[i];
      o.ph += dt * 10;
      o.x += o.vx * dt;
      o.y += o.vy * dt;
      if (o.deflected) {
        if (o.x > 920) {
          st.orbs.splice(i, 1);
          if (st.boss) {
            st.boss.guard = Math.max(0, st.boss.guard - 1);
            st.shake = 10;
            AUDIO.play('sfx_platter_done', 0.85);
            spawnBurst(960, 350, '#ffe399', 22, 280);
            spawnFloat(960, 260, st.boss.guard === 0 ? 'BOSS GUARD BROKEN!' : 'GUARD CRACKED!', '#ffe399', 22);
          }
        }
      } else if (o.x < 165) {
        st.orbs.splice(i, 1);
        if (!save.zen) {
          st.hearts--;
          st.combo = 0;
          st.shake = 11;
          spawnFloat(240, 440, 'ORB HIT! -1 ♥', '#ff4d7d', 20);
          if (st.hearts <= 0) { finishStage(false); return; }
        }
        pushHud();
      }
    }

    // Spawn & update Sky-Vulture Drones
    if (st.mech.has('drones')) {
      st.droneTimer -= dt * turbo;
      if (st.droneTimer <= 0 && st.drones.length < 2) {
        st.droneTimer = 6.2;
        st.drones.push({ x: 760, y: 125 + st.rng() * 80, vx: -105 * turbo, vy: 18, stunned: 0, wing: 0 });
      }
    }
    for (let i = st.drones.length - 1; i >= 0; i--) {
      const dr = st.drones[i];
      dr.wing += dt * 14;
      if (dr.stunned > 0) {
        dr.stunned -= dt;
        dr.y += Math.sin(dr.wing) * 20 * dt;
      } else {
        dr.x += dr.vx * dt;
        dr.y += Math.sin(st.igt * 3 + i) * 35 * dt + dr.vy * dt;
        if (dr.y > 460) dr.vy = -60;
        if (dr.x < 150) st.drones.splice(i, 1);
      }
    }

    // Spawn Golden Mango & Hibiscus Blossom Crowns
    if (st.mech.has('crowns') || hasUpgrade('d_baobab')) {
      st.crownTimer -= dt;
      if (st.crownTimer <= 0 && st.crowns.length < 2) {
        st.crownTimer = hasUpgrade('d_baobab') ? 5.2 : 6.8;
        st.crowns.push({
          x: 420 + st.rng() * 240, y: 270 + st.rng() * 90,
          kind: st.rng() < 0.5 ? 'mango' : 'hibiscus',
          ph: st.rng() * 6, r: 20,
        });
      }
    }
    for (const c of st.crowns) c.ph += dt * 3.5;

    // Spawn 3-color Suya & Plantain Skewer rails
    if (st.mech.has('skewers')) {
      st.skewerTimer -= dt;
      if (st.skewerTimer <= 0 && st.skewers.length < 2) {
        st.skewerTimer = 5.5;
        st.skewers.push({ x: 700, y: 245 + st.rng() * 80, vx: -95 * turbo, r: 24 });
      }
    }
    for (let i = st.skewers.length - 1; i >= 0; i--) {
      const sk = st.skewers[i];
      sk.x += sk.vx * dt;
      if (sk.x < 240) st.skewers.splice(i, 1);
    }

    // Wobbling Golden Sankofa Totem bonus
    if ((st.mech.has('totem') || st.ch.id >= 4) && !st.totemSpawned && st.igt > 16) {
      st.totemSpawned = true;
      st.totem = { x: 645, y: 255, life: 14, wobble: 0, r: 26 };
      spawnFloat(645, 200, 'GOLDEN SANKOFA TOTEM!', '#ffe399', 20);
    }
    if (st.totem) {
      st.totem.wobble += dt * 5;
      st.totem.life -= dt;
      if (st.totem.life <= 0) st.totem = null;
    }

    // Update Airborne Dishes (Physics, Sifters, Honey-Glass Glaze, Djembe Vault, Partition, Counter Platter)
    for (let i = st.dishes.length - 1; i >= 0; i--) {
      const ds = st.dishes[i];
      ds.age += dt;
      ds.trail.push({ x: ds.x, y: ds.y });
      if (ds.trail.length > 14) ds.trail.shift();

      // Geothermal Rift Updraft
      for (const u of st.updrafts) {
        if (Math.abs(ds.x - u.x) < u.w * 0.55 && ds.y > 140 && ds.y < 580) {
          ds.vy -= (ds.windPierce ? 320 : 680) * dt;
        }
      }

      // Holo-Sifter Magnet upgrade gently curves passing dishes toward nearest sifter
      if (hasUpgrade('t_sifter') && !ds.glazed) {
        for (const sf of st.sifters) {
          if (sf.spice === ds.spice) continue;
          const dist = Math.hypot(sf.x - ds.x, sf.y - ds.y);
          if (dist < 105 && dist > 20) {
            ds.vx += ((sf.x - ds.x) / dist) * 210 * dt;
            ds.vy += ((sf.y - ds.y) / dist) * 210 * dt;
          }
        }
      }

      ds.vy += GRAVITY * dt;
      ds.x += ds.vx * dt;
      ds.y += ds.vy * dt;

      // Sifter Spice & 2x Amber Honey-Glass Glaze!
      for (const sf of st.sifters) {
        if (Math.hypot(ds.x - sf.x, ds.y - sf.y) < sf.r + ds.r + 6) {
          if (!ds.spice) {
            ds.spice = sf.spice;
            sf.pulse = 1.0;
            AUDIO.play('sfx_spice_shimmer', 0.85);
            spawnBurst(sf.x, sf.y, GAME_DATA.SPICES[sf.spice].color, 12, 180);
            spawnFloat(sf.x, sf.y - 36, GAME_DATA.SPICES[sf.spice].name.toUpperCase() + '!', GAME_DATA.SPICES[sf.spice].glow, 16);
          } else if (ds.spice !== sf.spice && !ds.glazed) {
            ds.glazed = true;
            sf.pulse = 1.0;
            st.glazes++;
            st.solaris = Math.min(100, st.solaris + 14);
            st.hitstop = 0.038;
            addStyle(220);
            addScore(240, sf.x, sf.y - 42, '2x HONEY-GLASS GLAZE!');
            AUDIO.play('sfx_honey_glaze', 0.94);
            AUDIO.play('vo_glaze', 0.85);
            spawnBurst(sf.x, sf.y, '#ffe399', 22, 260);
            triggerPatronDelight(null);
          }
        }
      }

      // Golden Mango / Hibiscus Crowns
      for (let ci = st.crowns.length - 1; ci >= 0; ci--) {
        const cr = st.crowns[ci];
        if (Math.hypot(ds.x - cr.x, ds.y - cr.y) < cr.r + ds.r + 8) {
          ds.crowned = true;
          st.crowns.splice(ci, 1);
          AUDIO.play('sfx_crown_chime', 0.9);
          addStyle(150);
          addScore(180, cr.x, cr.y - 24, cr.kind === 'mango' ? 'GOLDEN MANGO CROWN!' : 'HIBISCUS CROWN!');
          spawnBurst(cr.x, cr.y, '#ffd166', 14, 200);
          unlockCodex('c_mng');
        }
      }

      // Suya & Plantain Skewers
      for (let si = st.skewers.length - 1; si >= 0; si--) {
        const sk = st.skewers[si];
        if (Math.hypot(ds.x - sk.x, ds.y - sk.y) < sk.r + ds.r + 6) {
          st.skewers.splice(si, 1);
          addStyle(190);
          addScore(220, sk.x, sk.y - 20, 'SUYA SKEWER BONUS!');
          AUDIO.play('sfx_coin_clink', 0.85);
          spawnBurst(sk.x, sk.y, '#ff9c42', 14, 210);
        }
      }

      // Golden Sankofa Totem
      if (st.totem && Math.hypot(ds.x - st.totem.x, ds.y - st.totem.y) < st.totem.r + ds.r + 8) {
        const tx = st.totem.x, ty = st.totem.y;
        st.totem = null;
        st.goldEarned += 500;
        addStyle(320);
        addScore(500, tx, ty - 28, 'SANKOFA TOTEM +500G!');
        AUDIO.play('sfx_platter_done', 0.95);
        AUDIO.play('vo_sublime', 0.9);
        spawnBurst(tx, ty, '#ffe399', 26, 300);
      }

      // Kinetic Mortar Rim Bounce (trick bank off the other mortar's rim!)
      if (!ds.rimBounced && ds.age > 0.16 && ds.vy > 0) {
        for (const m of MORTARS) {
          if (Math.hypot(ds.x - m.x, ds.y - m.rimY) < m.r + 10) {
            ds.rimBounced = true;
            ds.vy = -Math.max(460, Math.abs(ds.vy) * 0.95);
            ds.vx = Math.max(240, ds.vx * (hasUpgrade('t_djembe') ? 1.25 : 1.08));
            addStyle(150 + (hasUpgrade('t_djembe') ? 120 : 0));
            spawnFloat(m.x, m.rimY - 34, 'RIM BANK +150!', '#ffb703', 18);
            AUDIO.play('sfx_pestle_thud', 0.8, 1.2);
          }
        }
      }

      // Resonant Royal Djembe Drum ("DUM!! VAULT!") in Boss fights
      if (st.boss && ds.vy > 0 && Math.hypot(ds.x - DJEMBE_POS.x, ds.y - DJEMBE_POS.y) < DJEMBE_POS.r + ds.r + 12) {
        ds.djembeVaulted = true;
        st.boss.djembePulse = 1.0;
        // High majestic arc over Ndebele Partition directly to the Boss's needed spice/platter!
        const bossSlot = st.slots[0];
        const neededSp = bossSlot.order ? bossSlot.order.spice : st.ch.spices[0];
        if (!ds.spice) ds.spice = neededSp; // Resonant drum dust infuses or carries into high sifter!
        const arc = solveArc(ds.x, ds.y, bossSlot.x, COUNTER_BACK_Y - 22, 0.92);
        ds.vx = arc.vx;
        ds.vy = Math.min(arc.vy, -660);
        st.hitstop = 0.036;
        st.shake = 8;
        addStyle(180 + (hasUpgrade('t_djembe') ? 120 : 0));
        AUDIO.play('sfx_djembe_vault', 0.96);
        spawnFloat(DJEMBE_POS.x, DJEMBE_POS.y - 54, 'DUM!! VAULT!', '#ffe399', 24);
        st.shockwaves.push({ x: DJEMBE_POS.x, y: DJEMBE_POS.y, r: 14, maxR: 120, life: 0.35, color: '#ff9f1c' });
        spawnBurst(DJEMBE_POS.x, DJEMBE_POS.y, '#ffe399', 16, 240);
      }

      // Carved Bronze & Hard-Light Ndebele Partition collision (blocks flat throws!)
      if (st.boss && ds.vx > 0 && Math.abs(ds.x - PARTITION_X) < 18 && ds.y > PARTITION_TOP_Y) {
        ds.vx = -Math.abs(ds.vx) * 0.55;
        ds.vy = -340;
        st.boss.partitionPulse = 1.0;
        AUDIO.play('sfx_drone_parry', 0.75, 0.85);
        spawnFloat(PARTITION_X, ds.y - 24, 'BANK ON DJEMBE!', '#ff9f1c', 17);
        spawnBurst(PARTITION_X, ds.y, '#b978ff', 10, 160);
      }

      // Counter Calabash Platter Landing!
      if (ds.x > 748 && ds.y >= COUNTER_BACK_Y - 22 && ds.y <= COUNTER_BACK_Y + 42 && ds.vy > 0) {
        let hitSlot = null;
        for (const s of st.slots) {
          if (Math.abs(ds.x - s.x) < 68) { hitSlot = s; break; }
        }
        if (hitSlot && hitSlot.order) {
          const ord = hitSlot.order;
          const spiceMatch = ds.glazed || ds.spice === ord.spice;
          const glazeMatch = !ord.wantGlaze || ds.glazed;
          if (spiceMatch && glazeMatch) {
            st.dishes.splice(i, 1);
            completeOrder(hitSlot, ds);
            continue;
          } else if (st.boss) {
            // Safe high return-arc over the partition so dishes NEVER trap against the wall!
            ds.vx = -320;
            ds.vy = -610;
            AUDIO.play('sfx_cup_clink', 0.8);
            spawnFloat(hitSlot.x, COUNTER_BACK_Y - 70, 'SPICE MISMATCH · HIGH RETURN!', '#ff9c42', 17);
            continue;
          } else {
            // Bounce softly back for another try
            ds.vx = -220;
            ds.vy = -440;
            AUDIO.play('sfx_cup_clink', 0.75);
            spawnFloat(hitSlot.x, COUNTER_BACK_Y - 60, `NEED ${GAME_DATA.SPICES[ord.spice].short}!`, '#ff4d7d', 16);
            continue;
          }
        }
      }

      // Floor drop / Kibo Plasma-Lantern+ auto-save
      if (ds.y > FLOOR_Y + 12 || ds.x > W + 40 || ds.x < -40) {
        st.dishes.splice(i, 1);
        if (hasUpgrade('r_lantern') && st.kibo.saveCd <= 0) {
          st.kibo.saveCd = 12;
          st.kibo.hop = 1.0;
          st.doughs[0].stage = 2;
          spawnFloat(st.kibo.x + 80, st.kibo.y - 50, 'KIBO LANTERN SAVE!', '#ffe399', 18);
          AUDIO.play('sfx_crown_chime', 0.8);
        } else {
          st.combo = 0;
        }
      }
    }

    // Shockwaves, particles, floating texts
    for (let i = st.shockwaves.length - 1; i >= 0; i--) {
      const sw = st.shockwaves[i];
      sw.life -= dt;
      sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 12);
      if (sw.life <= 0) st.shockwaves.splice(i, 1);
    }
    for (let i = st.particles.length - 1; i >= 0; i--) {
      const pt = st.particles[i];
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 380 * dt;
      if (pt.life <= 0) st.particles.splice(i, 1);
    }
    for (let i = st.floatTexts.length - 1; i >= 0; i--) {
      const ft = st.floatTexts[i];
      ft.life -= dt;
      ft.y -= dt * 36;
      if (ft.life <= 0) st.floatTexts.splice(i, 1);
    }

    pushHud();
  }

  function completeOrder(slot, dish) {
    const ord = slot.order;
    st.served++;
    st.combo++;
    st.maxCombo = Math.max(st.maxCombo, st.combo);
    st.solaris = Math.min(100, st.solaris + (ord.isVip ? 20 : 14) * (hasUpgrade('t_paddle') ? 1.25 : 1));
    let pts = ord.isVip ? 520 : 320;
    if (dish.glazed) pts += 240;
    if (dish.crowned) pts += 180;
    if (dish.djembeVaulted) { pts += 160; unlockCodex('c_djm'); }

    // Adjacent Calabash Harmony Pairing check!
    const harmWindow = 4.2;
    const neighbor = st.slots.find((s) => s !== slot && Math.abs(s.idx - slot.idx) === 1 && (st.igt - s.lastCompleteAt) < harmWindow);
    if (neighbor) {
      const bonus = Math.round(300 * (hasUpgrade('d_ndebele') ? 1.15 : 1.0));
      pts += bonus;
      spawnFloat(slot.x, COUNTER_BACK_Y - 125, `CALABASH HARMONY! +${bonus}`, '#2ec4b6', 20);
      unlockCodex('c_hrm');
    }
    slot.lastCompleteAt = st.igt;

    // Codex unlocks
    const spMap = { hibiscus: ['c_hib', 'c_ghib'], suya: ['c_suy', 'c_gsuy'], cacao: ['c_cac', 'c_gcac'], moringa: ['c_mor', 'c_gmor'] };
    if (dish.spice && spMap[dish.spice]) {
      unlockCodex(spMap[dish.spice][0]);
      if (dish.glazed) unlockCodex(spMap[dish.spice][1]);
    }

    addStyle(dish.glazed ? 260 : 180);
    addScore(pts, slot.x, COUNTER_BACK_Y - 82, ord.isVip ? 'VIP ROYAL SERVE!' : 'SERVED!');
    AUDIO.play('sfx_platter_done', 0.92);
    AUDIO.play('sfx_patron_delight', 0.8);
    if (dish.glazed || ord.isVip) AUDIO.play('vo_sublime', 0.85);
    triggerPatronDelight(slot);
    spawnBurst(slot.x, COUNTER_BACK_Y - 18, '#ffe399', 20, 240);

    if (st.boss) {
      st.boss.hp--;
      st.boss.guard = st.boss.maxGuard;
      if (st.boss.hp <= 0) {
        finishStage(true);
        return;
      }
      spawnOrder(slot);
    } else if (st.served >= st.goal) {
      finishStage(true);
      return;
    } else {
      spawnOrder(slot);
    }
    pushHud();
  }

  function finishStage(won) {
    if (st.ended) return;
    st.ended = true;
    mode = 'results';
    if (won) {
      AUDIO.play('sfx_encore_fanfare', 0.92);
      AUDIO.play('vo_mastered', 0.95);
    }
    // Calculate grade & S+ Sovereign Crown
    const noDamage = st.hearts >= st.maxHearts;
    let grade = 'B';
    if (won) {
      if (noDamage && st.styleRank.mult >= 1.9 && st.perfects >= 3) grade = 'S+';
      else if (st.styleRank.mult >= 1.6) grade = 'S';
      else if (st.styleRank.mult >= 1.35) grade = 'A';
    } else {
      grade = 'C';
    }
    onStageEnd({
      won,
      chapter: st.ch,
      score: st.score,
      gold: st.goldEarned + (won ? 120 : 35),
      grade,
      crown: grade === 'S+',
      igt: st.igt,
      seed: st.seed,
      perfects: st.perfects,
      glazes: st.glazes,
      maxCombo: st.maxCombo,
      pactMult: st.pactMult,
      difficulty: st.diff.name,
    });
  }

  function pushHud() {
    if (!st) return;
    onHudUpdate({
      chapterId: st.ch.id,
      chapterName: st.ch.name,
      score: st.score,
      served: st.served,
      goal: st.goal,
      timeLeft: st.timeLeft,
      igt: st.igt,
      hearts: st.hearts,
      maxHearts: st.maxHearts,
      zen: !!save.zen,
      combo: st.combo,
      styleRank: st.styleRank.rank,
      styleMult: st.styleRank.mult,
      styleColor: st.styleRank.color,
      solaris: st.solaris,
      bossHp: st.boss ? st.boss.hp : 0,
      bossMaxHp: st.boss ? st.boss.maxHp : 0,
      bossName: st.boss ? GAME_DATA.CAST[st.ch.host].name : '',
    });
  }

  // ---------------- RENDERING ----------------

  function drawStar4(x, y, r, color, alpha = 1) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.translate(x, y);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.quadraticCurveTo(0, 0, 0, r);
    ctx.quadraticCurveTo(0, 0, -r, 0);
    ctx.quadraticCurveTo(0, 0, 0, -r);
    ctx.fill();
    ctx.restore();
  }

  function drawTitleCanvas(t) {
    // Deep obsidian-ebony base
    ctx.fillStyle = '#0c0910';
    ctx.fillRect(0, 0, W, H);
    const bg = imgs.title_bg;
    if (bg && bg.complete && bg.naturalWidth) {
      ctx.drawImage(bg, 0, 0, W, H);
    }
    // Asymmetric obsidian-ebony left 35% veil so sculpted menu blades pop cleanly
    const lg = ctx.createLinearGradient(0, 0, W * 0.46, 0);
    lg.addColorStop(0, 'rgba(11,8,15,0.94)');
    lg.addColorStop(0.68, 'rgba(14,10,20,0.82)');
    lg.addColorStop(1, 'rgba(14,10,20,0.0)');
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, W * 0.48, H);

    // Subtle geometric Kente & 24k gold top/bottom accent border
    drawKenteRibbon(0, 0, W, 6);
    drawKenteRibbon(0, H - 6, W, 6);

    // Swirling luminous fufu starlight aura on the right 65%
    const pulse = 0.5 + 0.5 * Math.sin(t * 2.4);
    const rg = ctx.createRadialGradient(860, 470, 12, 860, 470, 165 + pulse * 24);
    rg.addColorStop(0, 'rgba(255,227,153,0.22)');
    rg.addColorStop(0.55, 'rgba(185,120,255,0.10)');
    rg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(660, 260, 420, 400);

    drawAmbientParticles(t);
  }

  function drawKenteRibbon(x, y, w, h) {
    const seg = 28;
    const cols = ['#f4c455', '#b9382c', '#1c8c72', '#17111c', '#b978ff'];
    for (let sx = x, i = 0; sx < x + w; sx += seg, i++) {
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(sx, y, Math.min(seg - 2, x + w - sx), h);
    }
  }

  function drawAmbientParticles(t) {
    // Drifting golden acacia petals
    for (const pt of petals) {
      ctx.save();
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.globalAlpha = pt.alpha;
      ctx.fillStyle = '#f8cf6b';
      ctx.beginPath();
      ctx.ellipse(0, 0, pt.sz, pt.sz * 0.48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    // Fireflies
    for (const ff of fireflies) {
      const a = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(ff.ph));
      const y = ff.y + Math.sin(ff.ph * 0.7) * 14;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = '#ffe399';
      ctx.beginPath();
      ctx.arc(ff.x, y, ff.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawPlayingCanvas(t) {
    ctx.save();
    if (st.shake > 0.2) {
      ctx.translate((Math.random() - 0.5) * st.shake * 1.4, (Math.random() - 0.5) * st.shake * 1.4);
    }

    // 1) Backdrop (Kitchen Pavilion or Boss Baobab Observatory)
    const bg = st.boss ? imgs.boss_bg : imgs.kitchen_bg;
    if (bg && bg.complete && bg.naturalWidth) {
      ctx.drawImage(bg, 0, 0, W, H);
    } else {
      ctx.fillStyle = '#18101c';
      ctx.fillRect(0, 0, W, H);
    }
    // Warm hearth vignette
    const vig = ctx.createLinearGradient(0, 0, 0, H);
    vig.addColorStop(0, 'rgba(13,9,16,0.34)');
    vig.addColorStop(0.55, 'rgba(13,9,16,0.06)');
    vig.addColorStop(1, 'rgba(13,9,16,0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // 2) Geothermal Rift Updrafts
    for (const u of st.updrafts) {
      const ug = ctx.createLinearGradient(u.x, 580, u.x, 140);
      ug.addColorStop(0, 'rgba(46,196,182,0.34)');
      ug.addColorStop(0.6, 'rgba(185,120,255,0.16)');
      ug.addColorStop(1, 'rgba(46,196,182,0)');
      ctx.fillStyle = ug;
      ctx.fillRect(u.x - u.w / 2, 140, u.w, 440);
      ctx.strokeStyle = 'rgba(142,245,235,0.45)';
      ctx.lineWidth = 2;
      for (let k = 0; k < 3; k++) {
        const yy = 560 - ((u.phase * 48 + k * 130) % 410);
        ctx.beginPath();
        ctx.moveTo(u.x - 16 + k * 14, yy + 28);
        ctx.quadraticCurveTo(u.x - 6 + k * 14, yy + 14, u.x - 16 + k * 14, yy);
        ctx.stroke();
      }
    }

    // 3) Hanging Woven-Brass & Holo-Sifter Spice Baskets
    for (const sf of st.sifters) {
      const sp = GAME_DATA.SPICES[sf.spice];
      // Suspension chain/pulley cord
      ctx.strokeStyle = 'rgba(244,196,85,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sf.baseX, 0);
      ctx.lineTo(sf.x, sf.y - 26);
      ctx.stroke();

      const scale = 1 + sf.pulse * 0.18;
      ctx.save();
      ctx.translate(sf.x, sf.y);
      ctx.scale(scale, scale);
      // Holo aura ring
      ctx.beginPath();
      ctx.arc(0, 0, sf.r + 5, 0, Math.PI * 2);
      ctx.strokeStyle = sp.glow;
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // Woven brass bowl
      const sg = ctx.createRadialGradient(0, -4, 4, 0, 0, sf.r);
      sg.addColorStop(0, sp.glow);
      sg.addColorStop(0.55, sp.color);
      sg.addColorStop(1, '#3b1e0e');
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(0, 0, sf.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#f4c455';
      ctx.stroke();
      // Label
      ctx.fillStyle = '#fff9ec';
      ctx.font = 'bold 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(sp.short, 0, 4);
      ctx.restore();
    }

    // 4) Golden Mango / Hibiscus Crowns, Skewers, Sankofa Totem
    for (const cr of st.crowns) {
      const cy = cr.y + Math.sin(cr.ph) * 8;
      ctx.save();
      ctx.translate(cr.x, cy);
      ctx.fillStyle = cr.kind === 'mango' ? '#ffb703' : '#ff4d7d';
      ctx.beginPath();
      ctx.arc(0, 0, cr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffe399';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(cr.kind === 'mango' ? '🥭' : '🌺', 0, 5);
      ctx.restore();
    }
    for (const sk of st.skewers) {
      ctx.save();
      ctx.translate(sk.x, sk.y);
      ctx.strokeStyle = '#f4c455';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-26, 0); ctx.lineTo(26, 0); ctx.stroke();
      ['#ff4d7d', '#ffb703', '#2ec4b6'].forEach((c, idx) => {
        ctx.fillStyle = c;
        ctx.beginPath(); ctx.arc(-14 + idx * 14, 0, 7, 0, Math.PI * 2); ctx.fill();
      });
      ctx.restore();
    }
    if (st.totem) {
      ctx.save();
      ctx.translate(st.totem.x, st.totem.y);
      ctx.rotate(Math.sin(st.totem.wobble) * 0.22);
      ctx.fillStyle = '#f4c455';
      ctx.strokeStyle = '#fff3c4';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, st.totem.r, 0, Math.PI * 2);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#1b1122';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SANKOFA', 0, 4);
      ctx.restore();
    }

    // 5) LIVING COUNTER STAGING — Patrons behind COUNTER_BACK_Y + 2 (CLEANLY CLIPPED!)
    ctx.save();
    ctx.beginPath();
    ctx.rect(732, 120, 540, (COUNTER_BACK_Y + 2) - 120);
    ctx.clip();
    for (const s of st.slots) {
      const cast = GAME_DATA.CAST[s.patronId];
      const pim = imgs[cast.img];
      // Attentive forward lean (-7.5px X, -0.028 rad gaze tilt, +3.5px anticipation lift)
      const leanX = -7.5 * s.lean;
      const leanRot = -0.028 * s.lean;
      const liftY = -3.5 * s.lean - Math.sin(s.hop * Math.PI) * 20;
      const px = s.x + leanX;
      const py = COUNTER_BACK_Y + 12 + liftY;
      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(leanRot);
      // Warm solar rim-glow pulse on delight
      if (s.rimGlow > 0.05) {
        const rg = ctx.createRadialGradient(0, -85, 16, 0, -85, 95);
        rg.addColorStop(0, `rgba(255,227,153,${0.48 * s.rimGlow})`);
        rg.addColorStop(1, 'rgba(255,227,153,0)');
        ctx.fillStyle = rg;
        ctx.beginPath(); ctx.arc(0, -85, 95, 0, Math.PI * 2); ctx.fill();
      }
      if (pim && pim.complete && pim.naturalWidth) {
        const drawH = s.isBoss ? 196 : 168;
        const drawW = (pim.naturalWidth / pim.naturalHeight) * drawH;
        ctx.drawImage(pim, -drawW / 2, -drawH, drawW, drawH);
      }
      ctx.restore();

      // Soft dark umber ambient-occlusion waist contact gradient along COUNTER_BACK_Y + 2
      const ao = ctx.createLinearGradient(0, COUNTER_BACK_Y - 26, 0, COUNTER_BACK_Y + 3);
      ao.addColorStop(0, 'rgba(26,14,10,0)');
      ao.addColorStop(1, 'rgba(22,11,8,0.72)');
      ctx.fillStyle = ao;
      ctx.fillRect(s.x - 70, COUNTER_BACK_Y - 26, 140, 29);

      // 4-point golden starlight sparkles on delight
      for (const spk of s.sparkles) {
        drawStar4(s.x + spk.ox, COUNTER_BACK_Y + spk.oy, spk.sz, '#ffe399', Math.min(1, spk.life * 1.4));
      }
    }
    ctx.restore();

    // 6) SCULPTED 3D CHAMFERED IROKO-WOOD & OBSIDIAN-ALLOY SERVING BAR LIP (in front of patrons!)
    drawServingCounter(t);

    // 7) Boss Ndebele Partition & Resonant Royal Djembe Drum
    if (st.boss) {
      drawBossContraptions(t);
    }

    // 8) Prep Floor, Dual Carved Iroko Mortars, Kibo, Nyota, and Chef Amara
    drawPrepZone(t);

    // 9) Sky-Vulture Drones & Boss Kinetic Orbs
    drawDronesAndOrbs(t);

    // 10) Manual Slingshot Drag-Aim Dotted Golden Parabola Preview
    if (st.drag && st.drag.moved) {
      ctx.save();
      ctx.fillStyle = '#ffe399';
      let px = st.drag.sx, py = st.drag.sy, vx = st.drag.vx, vy = st.drag.vy;
      for (let step = 0; step < 26; step++) {
        const dtSim = 0.036;
        vy += GRAVITY * dtSim;
        px += vx * dtSim;
        py += vy * dtSim;
        if (py > FLOOR_Y) break;
        ctx.globalAlpha = Math.max(0.15, 1 - step / 28);
        ctx.beginPath();
        ctx.arc(px, py, step % 2 === 0 ? 4.2 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 11) Airborne Dishes
    for (const ds of st.dishes) drawDish(ds);

    // 12) Shockwaves, Particles, Floating Callouts
    for (const sw of st.shockwaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, sw.life * 2.2);
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
    for (const pt of st.particles) {
      if (pt.star) drawStar4(pt.x, pt.y, pt.r * 1.8, pt.color, Math.min(1, pt.life * 1.4));
      else {
        ctx.save();
        ctx.globalAlpha = Math.min(1, pt.life * 1.4);
        ctx.fillStyle = pt.color;
        ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
    }
    for (const ft of st.floatTexts) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life * 1.5);
      ctx.font = `900 ${ft.size}px system-ui, -apple-system, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(13,9,16,0.92)';
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    // 13) 120 BPM Continuous Rhythm Beat Bar (bottom center)
    drawBeatBar();

    // 14) Solaris Sovereign Encore Full-Screen Baobab Observatory Splash
    if (st.encoreTimer > 0) {
      const a = Math.min(0.88, st.encoreTimer * 0.9);
      ctx.save();
      ctx.globalAlpha = a;
      if (imgs.boss_bg && imgs.boss_bg.complete) ctx.drawImage(imgs.boss_bg, 0, 0, W, H);
      const eg = ctx.createRadialGradient(W / 2, H / 2, 40, W / 2, H / 2, 540);
      eg.addColorStop(0, 'rgba(255,227,153,0.45)');
      eg.addColorStop(1, 'rgba(15,8,24,0.75)');
      ctx.fillStyle = eg;
      ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(1, st.encoreTimer * 1.4);
      ctx.font = '900 54px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffe399';
      ctx.strokeStyle = '#1d0d24';
      ctx.lineWidth = 7;
      ctx.strokeText('✦ SOLARIS GRAND ENCORE ✦', W / 2, H / 2);
      ctx.fillText('✦ SOLARIS GRAND ENCORE ✦', W / 2, H / 2);
      ctx.restore();
    }

    ctx.restore();
  }

  function drawServingCounter(t) {
    const x0 = 742, w = W - x0;
    // Tabletop drop shadow on front apron
    ctx.fillStyle = 'rgba(8,5,10,0.65)';
    ctx.fillRect(x0 - 6, COUNTER_BACK_Y + 52, w + 6, 16);

    // Sculpted 3D chamfered Iroko-Wood Tabletop surface
    const topG = ctx.createLinearGradient(0, COUNTER_BACK_Y, 0, COUNTER_BACK_Y + 46);
    topG.addColorStop(0, '#7c4020');
    topG.addColorStop(0.55, '#592c16');
    topG.addColorStop(1, '#3d1c0d');
    ctx.fillStyle = topG;
    ctx.beginPath();
    ctx.moveTo(x0 + 10, COUNTER_BACK_Y);
    ctx.lineTo(W, COUNTER_BACK_Y);
    ctx.lineTo(W, COUNTER_BACK_Y + 44);
    ctx.lineTo(x0 - 8, COUNTER_BACK_Y + 44);
    ctx.closePath();
    ctx.fill();

    // Obsidian-Alloy chamfered front lip + glowing 24k gold kinetic-circuit inlay pinstripe
    ctx.fillStyle = '#18121f';
    ctx.fillRect(x0 - 8, COUNTER_BACK_Y + 44, w + 8, 14);
    ctx.strokeStyle = '#f4c455';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(x0 - 6, COUNTER_BACK_Y + 51);
    ctx.lineTo(W, COUNTER_BACK_Y + 51);
    ctx.stroke();

    // Carved mahogany front bar apron with subtle Adinkra & Kente trim
    const apG = ctx.createLinearGradient(0, COUNTER_BACK_Y + 58, 0, H);
    apG.addColorStop(0, '#2c1610');
    apG.addColorStop(1, '#120a0d');
    ctx.fillStyle = apG;
    ctx.fillRect(x0 - 4, COUNTER_BACK_Y + 58, w + 4, H - (COUNTER_BACK_Y + 58));
    drawKenteRibbon(x0 - 4, COUNTER_BACK_Y + 62, w + 4, 5);

    // Mag-Lev track inlays if active
    if (st.mech.has('maglev') && !st.boss) {
      ctx.strokeStyle = 'rgba(185,120,255,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x0 + 24, COUNTER_BACK_Y + 20); ctx.lineTo(W - 20, COUNTER_BACK_Y + 20); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x0 + 24, COUNTER_BACK_Y + 32); ctx.lineTo(W - 20, COUNTER_BACK_Y + 32); ctx.stroke();
    }

    // Brass-inlaid Calabash Tasting Platters + Glazed Terracotta Bissap Teacups + Order Bubbles
    for (const s of st.slots) {
      const py = COUNTER_BACK_Y + 22;
      // VIP golden aura
      if (s.order && s.order.isVip) {
        ctx.save();
        ctx.strokeStyle = '#ffe399';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(s.x, py, 44, 15, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      // Brass-inlaid Calabash Tasting Platter
      ctx.fillStyle = '#3b1e0e';
      ctx.strokeStyle = '#f4c455';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(s.x, py, 36, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#6c391c';
      ctx.beginPath(); ctx.ellipse(s.x, py - 1, 27, 7, 0, 0, Math.PI * 2); ctx.fill();

      // Glazed hand-thrown terracotta & gold-rim teacup on woven raffia-and-gold coaster with steaming ruby hibiscus bissap tea!
      const cx = s.x + 48, cy = py + 2;
      // Woven raffia-and-gold coaster
      ctx.fillStyle = '#c9974c';
      ctx.strokeStyle = '#f4c455';
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.ellipse(cx, cy + 5, 13, 4.5, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Terracotta cup body
      ctx.fillStyle = '#b54d2b';
      ctx.beginPath();
      ctx.moveTo(cx - 9, cy - 6);
      ctx.lineTo(cx + 9, cy - 6);
      ctx.lineTo(cx + 7, cy + 4);
      ctx.lineTo(cx - 7, cy + 4);
      ctx.closePath();
      ctx.fill();
      // Gold rim & ruby hibiscus bissap tea
      ctx.fillStyle = '#a8133a';
      ctx.strokeStyle = '#f4c455';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(cx, cy - 6, 9, 3.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      // Two gently rising translucent steam wisps
      ctx.save();
      ctx.strokeStyle = 'rgba(255,235,230,0.48)';
      ctx.lineWidth = 1.5;
      for (let wIdx = 0; wIdx < 2; wIdx++) {
        const sx = cx - 3 + wIdx * 6;
        const drift = Math.sin(t * 2.4 + s.idx + wIdx * 1.9) * 3.5;
        ctx.beginPath();
        ctx.moveTo(sx, cy - 10);
        ctx.quadraticCurveTo(sx + drift, cy - 20, sx - drift * 0.6, cy - 30);
        ctx.stroke();
      }
      ctx.restore();

      // Order Bubble above patron
      if (s.order) {
        const ord = s.order;
        const sp = GAME_DATA.SPICES[ord.spice];
        const bx = s.x, by = 248;
        ctx.save();
        ctx.fillStyle = 'rgba(18,12,24,0.92)';
        ctx.strokeStyle = ord.isVip ? '#ffe399' : sp.color;
        ctx.lineWidth = ord.isVip ? 3 : 2;
        roundRect(ctx, bx - 48, by - 26, 96, 52, 12);
        ctx.fill(); ctx.stroke();
        // Patience bar
        const frac = Math.max(0, ord.patience / ord.maxPatience);
        ctx.fillStyle = frac > 0.35 ? '#2ec4b6' : '#ff4d7d';
        ctx.fillRect(bx - 40, by + 18, 80 * frac, 4);
        // Spice & Glaze badge
        ctx.fillStyle = sp.glow;
        ctx.font = 'bold 13px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`${sp.icon} ${sp.short}${ord.wantGlaze ? ' +GLZ' : ''}`, bx, by - 3);
        ctx.fillStyle = '#e5d9c5';
        ctx.font = '10px system-ui, sans-serif';
        ctx.fillText(ord.isVip ? '★ VIP 2x TRAY' : (ord.wantCrown ? '👑 CROWN+' : 'CLICK TO SERVE'), bx, by + 12);
        ctx.restore();
      }
    }
  }

  function drawBossContraptions(t) {
    // Carved Bronze & Hard-Light Ndebele Partition at PARTITION_X
    const px = PARTITION_X;
    ctx.save();
    const pg = ctx.createLinearGradient(px - 10, PARTITION_TOP_Y, px + 10, COUNTER_BACK_Y + 40);
    pg.addColorStop(0, 'rgba(185,120,255,0.82)');
    pg.addColorStop(0.5, 'rgba(244,196,85,0.88)');
    pg.addColorStop(1, '#5a3218');
    ctx.fillStyle = pg;
    ctx.fillRect(px - 8, PARTITION_TOP_Y, 16, COUNTER_BACK_Y + 42 - PARTITION_TOP_Y);
    ctx.strokeStyle = '#ffe399';
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 8, PARTITION_TOP_Y, 16, COUNTER_BACK_Y + 42 - PARTITION_TOP_Y);
    ctx.restore();

    // Resonant Royal Djembe Drum ("DUM!! VAULT!")
    const dp = DJEMBE_POS;
    const sc = 1 + st.boss.djembePulse * 0.2;
    ctx.save();
    ctx.translate(dp.x, dp.y);
    ctx.scale(sc, sc);
    // Goblet carved wood body
    ctx.fillStyle = '#6d3618';
    ctx.strokeStyle = '#f4c455';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-34, -8); ctx.lineTo(34, -8); ctx.lineTo(18, 52); ctx.lineTo(-18, 52);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    // Goat-skin resonant drumhead
    ctx.fillStyle = '#f5deb3';
    ctx.beginPath(); ctx.ellipse(0, -8, 35, 11, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ffe399';
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DJEMBE VAULT', 0, 70);
    ctx.restore();
  }

  function drawPrepZone(t) {
    // Warm timber prep deck floor line
    const fl = ctx.createLinearGradient(0, FLOOR_Y - 35, 0, H);
    fl.addColorStop(0, 'rgba(42,21,13,0.45)');
    fl.addColorStop(1, 'rgba(14,8,12,0.92)');
    ctx.fillStyle = fl;
    ctx.fillRect(0, FLOOR_Y - 35, 742, H - (FLOOR_Y - 35));

    // Kibo serval-kitten helper on far left
    const kiboIm = imgs.kibo;
    const kBob = Math.sin(t * 6.28) * 3 - Math.sin(st.kibo.hop * Math.PI) * 18;
    if (kiboIm && kiboIm.complete && kiboIm.naturalWidth) {
      const kh = 104, kw = (kiboIm.naturalWidth / kiboIm.naturalHeight) * kh;
      ctx.drawImage(kiboIm, st.kibo.x - kw / 2, st.kibo.y - kh + 50 + kBob, kw, kh);
    }

    // Nyota Astral Sunbird familiar (when unlocked)
    if (st.nyota.active && imgs.nyota && imgs.nyota.complete) {
      const nh = 74, nw = (imgs.nyota.naturalWidth / imgs.nyota.naturalHeight) * nh;
      ctx.save();
      ctx.shadowColor = '#ffe399';
      ctx.shadowBlur = 16;
      ctx.drawImage(imgs.nyota, st.nyota.x - nw / 2, st.nyota.y - nh / 2, nw, nh);
      ctx.restore();
    }

    // Dual Carved Iroko & Kinetic-Ore Mortars
    for (const m of MORTARS) {
      const d = st.doughs[m.id];
      const sc = 1 + d.pulse * 0.14;
      ctx.save();
      ctx.translate(m.x, m.y);
      ctx.scale(sc, sc);
      // Active mortar selection halo
      if (st.amara.mortarIdx === m.id) {
        ctx.strokeStyle = 'rgba(255,227,153,0.55)';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(0, 48, 52, 13, 0, 0, Math.PI * 2); ctx.stroke();
      }
      // Carved Iroko Mortar pedestal
      const mg = ctx.createLinearGradient(-42, -38, 42, 48);
      mg.addColorStop(0, '#8c4a26');
      mg.addColorStop(0.5, '#592b14');
      mg.addColorStop(1, '#311509');
      ctx.fillStyle = mg;
      ctx.strokeStyle = '#f4c455';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-42, -38);
      ctx.quadraticCurveTo(-36, 12, -22, 24);
      ctx.lineTo(-34, 48);
      ctx.lineTo(34, 48);
      ctx.lineTo(22, 24);
      ctx.quadraticCurveTo(36, 12, 42, -38);
      ctx.closePath();
      ctx.fill(); ctx.stroke();
      // Kinetic-ore violet-amber circuit inlay band
      ctx.strokeStyle = d.stage >= 2 ? '#ffe399' : '#b978ff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-34, -14); ctx.lineTo(34, -14); ctx.stroke();

      // Dough inside mortar (Stage 0 raw -> Stage 1 -> Stage 2 Silky Solar Fufu!)
      ctx.fillStyle = d.stage >= 2 ? '#fff4cc' : d.stage === 1 ? '#f5dba0' : '#d8be8a';
      ctx.beginPath();
      ctx.ellipse(0, -40, 28 + d.stage * 3, 14 + d.stage * 2, 0, 0, Math.PI * 2);
      ctx.fill();
      if (d.stage >= 2) {
        ctx.strokeStyle = '#ffb703';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#ffe399';
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('DRAG OR [K] SERVE', 0, -64);
      } else {
        ctx.fillStyle = '#e5d4b8';
        ctx.font = 'bold 11px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(st.mech.has('autoturbine') && m.id === 1 ? 'TURBINE AUTO' : 'CLICK / [J] POUND', 0, -62);
      }
      ctx.restore();
    }

    // Chef Amara (3 painted keyframes facing RIGHT!)
    const am = st.amara;
    const poseKey = am.pose === 'slam' ? 'amara_slam' : am.pose === 'lunge' ? 'amara_lunge' : 'amara_idle';
    const aim = imgs[poseKey] || imgs.amara_idle;
    ctx.save();
    ctx.translate(am.x, am.y + (am.dashTimer > 0 ? 18 : 0));
    if (am.dashTimer > 0) ctx.rotate(0.18);
    if (aim && aim.complete && aim.naturalWidth) {
      const ah = 192;
      const aw = (aim.naturalWidth / aim.naturalHeight) * ah;
      ctx.drawImage(aim, -aw / 2, -ah + 62, aw, ah);
    }
    ctx.restore();
  }

  function drawDish(ds) {
    // Luminous trail
    for (let i = 0; i < ds.trail.length; i++) {
      const tr = ds.trail[i];
      ctx.save();
      ctx.globalAlpha = (i / ds.trail.length) * 0.45;
      ctx.fillStyle = ds.glazed ? '#ffe399' : (ds.spice ? GAME_DATA.SPICES[ds.spice].glow : '#fff3cc');
      ctx.beginPath();
      ctx.arc(tr.x, tr.y, 4 + (i / ds.trail.length) * 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.save();
    ctx.translate(ds.x, ds.y);
    // 2x Amber Honey-Glass Glaze shell
    if (ds.glazed) {
      ctx.strokeStyle = '#ffe399';
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(0, 0, ds.r + 5, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.fillStyle = ds.spice ? GAME_DATA.SPICES[ds.spice].color : '#fff2c2';
    ctx.beginPath(); ctx.arc(0, 0, ds.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    if (ds.crowned) {
      ctx.font = '14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('👑', 0, -ds.r - 4);
    }
    ctx.restore();
  }

  function drawDronesAndOrbs(t) {
    for (const dr of st.drones) {
      ctx.save();
      ctx.translate(dr.x, dr.y);
      const flap = Math.sin(dr.wing) * 14;
      ctx.fillStyle = dr.stunned > 0 ? '#7c6f96' : '#2a1c36';
      ctx.strokeStyle = dr.stunned > 0 ? '#b978ff' : '#ff4d7d';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-26, -flap); ctx.lineTo(0, 6); ctx.lineTo(26, -flap); ctx.lineTo(0, -10);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#ffe399';
      ctx.font = 'bold 10px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(dr.stunned > 0 ? 'STUNNED' : 'PARRY [W]', 0, -18);
      ctx.restore();
    }
    for (const o of st.orbs) {
      ctx.save();
      ctx.translate(o.x, o.y);
      const rg = ctx.createRadialGradient(0, 0, 4, 0, 0, o.r + 12);
      rg.addColorStop(0, '#ffffff');
      rg.addColorStop(0.45, o.deflected ? '#ffe399' : '#b978ff');
      rg.addColorStop(1, 'rgba(185,120,255,0)');
      ctx.fillStyle = rg;
      ctx.beginPath(); ctx.arc(0, 0, o.r + 12, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffe399';
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(0, 0, o.r + Math.sin(o.ph) * 3, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
  }

  function drawBeatBar() {
    const beat = AUDIO.getBeatInfo();
    const cx = 372, cy = 678, bw = 290;
    ctx.save();
    ctx.fillStyle = 'rgba(13,9,18,0.82)';
    ctx.strokeStyle = 'rgba(244,196,85,0.65)';
    ctx.lineWidth = 2;
    roundRect(ctx, cx - bw / 2, cy - 16, bw, 32, 16);
    ctx.fill(); ctx.stroke();

    // Sweet-spot center diamond
    const pulse = 1 - Math.min(1, beat.distMs / 150);
    ctx.fillStyle = pulse > 0.6 ? '#ffe399' : '#f4c455';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 11 - pulse * 3);
    ctx.lineTo(cx + 10 + pulse * 3, cy);
    ctx.lineTo(cx, cy + 11 + pulse * 3);
    ctx.lineTo(cx - 10 - pulse * 3, cy);
    ctx.closePath();
    ctx.fill();

    // Approaching left & right beat pips
    const offset = (1 - beat.beatPhase) * (bw * 0.44);
    ctx.fillStyle = '#b978ff';
    ctx.beginPath(); ctx.arc(cx - offset, cy, 5.5, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(cx + offset, cy, 5.5, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#e5d4b8';
    ctx.font = 'bold 10px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('120 BPM', cx - bw / 2 + 12, cy + 4);
    ctx.textAlign = 'right';
    ctx.fillText('PERFECT', cx + bw / 2 - 12, cy + 4);
    ctx.restore();
  }

  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  function loop(ts) {
    const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    const t = ts / 1000;
    updateAmbient(dt);
    if (mode === 'playing') {
      updatePlaying(dt);
      drawPlayingCanvas(t);
    } else if (mode === 'paused' || mode === 'results') {
      if (st) drawPlayingCanvas(t);
      else drawTitleCanvas(t);
    } else {
      drawTitleCanvas(t);
    }
    rafId = requestAnimationFrame(loop);
  }

  return {
    init,
    setMode,
    startChapter,
    poundMortar: () => poundMortar(st ? st.amara.mortarIdx : 0),
    smartServe,
    jumpParry,
    hoverSlideDash,
    triggerEncore,
    getState: () => st,
  };
})();
