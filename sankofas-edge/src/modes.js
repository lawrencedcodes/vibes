import * as THREE from 'three';

export const MODE_CONFIG = {
  zen: {
    id: 'zen',
    label: 'Zen Practice',
    short: 'ZEN PRACTICE',
    subtitle: 'Endless · Calm Drift',
    duration: null,
    maxTargets: 5,
    speedMul: 0.45,
    bonusInterval: 18,
    eclipseTarget: 0.0,
    accent: '#f5c542',
  },
  vanguard: {
    id: 'vanguard',
    label: 'Vanguard Trial',
    short: 'VANGUARD TRIAL',
    subtitle: '60s · Moving Waves',
    duration: 60.0,
    maxTargets: 6,
    speedMul: 1.0,
    bonusInterval: 10,
    eclipseTarget: 0.18,
    accent: '#f97316',
  },
  eclipse: {
    id: 'eclipse',
    label: 'Eclipse Gauntlet',
    short: 'ECLIPSE GAUNTLET',
    subtitle: 'Fast Perimeter · Teleport',
    duration: 75.0,
    maxTargets: 7,
    speedMul: 1.65,
    bonusInterval: 9,
    eclipseTarget: 1.0,
    accent: '#c084fc',
  },
};

export function createModeManager(scene, arena, sound, domRefs) {
  const modeKeys = ['zen', 'vanguard', 'eclipse'];
  const game = {
    mode: 'zen',
    score: 0,
    bestScores: { zen: 0, vanguard: 0, eclipse: 0 },
    streak: 0,
    multiplier: 1,
    hits: 0,
    shots: 0,
    timeLeft: null,
    trialOver: false,
    lastCountdownBeep: 11,
    scoreboardDirty: true,
    elapsed: 0,
    eclipseBlend: 0,
  };

  // 3D Diegetic Mode Tablets on Front-Left Sanctuary Arc
  const menuButtons = [];
  const panelConfigs = [
    { key: 'zen', pos: new THREE.Vector3(-4.05, 1.48, 3.85), rotY: 0.64 },
    { key: 'vanguard', pos: new THREE.Vector3(-3.05, 1.48, 3.05), rotY: 0.48 },
    { key: 'eclipse', pos: new THREE.Vector3(-1.95, 1.48, 2.48), rotY: 0.30 },
  ];

  const plinthMat = new THREE.MeshStandardMaterial({ color: 0x1b1429, roughness: 0.42, metalness: 0.45 });

  function renderPanelCanvas(ctx, modeCfg, isSelected, isHovered) {
    const w = 512;
    const h = 320;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = isSelected ? 'rgba(26, 17, 48, 0.94)' : 'rgba(12, 8, 24, 0.88)';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = modeCfg.accent;
    ctx.fillRect(0, 0, w, 14);
    ctx.strokeStyle = isSelected ? '#f5c542' : isHovered ? '#e9d5ff' : 'rgba(245, 197, 66, 0.38)';
    ctx.lineWidth = isSelected ? 10 : 5;
    ctx.strokeRect(5, 5, w - 10, h - 10);

    ctx.fillStyle = modeCfg.accent;
    ctx.font = 'bold 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(isSelected ? '◆ ACTIVE TRIAL ◆' : 'SELECT TRIAL', w / 2, 58);

    ctx.fillStyle = '#fff8e1';
    ctx.font = '800 40px system-ui, sans-serif';
    ctx.fillText(modeCfg.short, w / 2, 128);

    ctx.fillStyle = '#cfc4e6';
    ctx.font = '600 24px system-ui, sans-serif';
    ctx.fillText(modeCfg.subtitle, w / 2, 186);

    ctx.fillStyle = isSelected ? '#f5c542' : '#9c8db8';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText('AIM + TRIGGER · CLICK · OR SHOOT', w / 2, 268);
  }

  for (const cfg of panelConfigs) {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 320;
    const ctx = canvas.getContext('2d');
    renderPanelCanvas(ctx, MODE_CONFIG[cfg.key], cfg.key === 'zen', false);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;

    const panelMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.06, 0.66),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
    );
    panelMesh.position.copy(cfg.pos);
    panelMesh.rotation.y = cfg.rotY;
    panelMesh.rotation.x = -0.14;

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.95, 12), plinthMat);
    plinth.position.set(cfg.pos.x, 0.48, cfg.pos.z);
    plinth.castShadow = true;
    scene.add(plinth, panelMesh);

    menuButtons.push({ key: cfg.key, mesh: panelMesh, ctx, tex, hovered: false, baseY: cfg.pos.y });
  }

  function refreshMenuPanels() {
    for (const btn of menuButtons) {
      renderPanelCanvas(btn.ctx, MODE_CONFIG[btn.key], btn.key === game.mode, btn.hovered);
      btn.tex.needsUpdate = true;
    }
  }

  function updateHudDom() {
    const cfg = MODE_CONFIG[game.mode];
    domRefs.hudModeEl.textContent = cfg.label;
    domRefs.hudScoreEl.textContent = String(game.score);
    domRefs.hudStreakEl.textContent = `${game.streak} (×${game.multiplier})`;
    domRefs.hudTimeEl.textContent =
      cfg.duration === null ? 'ENDLESS' : game.trialOver ? 'COMPLETE' : `${Math.max(0, game.timeLeft).toFixed(1)}s`;
    for (const k of modeKeys) {
      domRefs.modeBtnEls[k].classList.toggle('active', k === game.mode);
    }
  }

  function renderScoreboard() {
    const { sbCanvas, sbCtx, sbTex } = arena;
    const cfg = MODE_CONFIG[game.mode];
    const w = sbCanvas.width;
    const h = sbCanvas.height;
    sbCtx.clearRect(0, 0, w, h);

    sbCtx.fillStyle = 'rgba(11, 8, 24, 0.88)';
    sbCtx.fillRect(0, 0, w, h);
    sbCtx.fillStyle = cfg.accent;
    sbCtx.fillRect(0, 0, w, 10);
    sbCtx.fillRect(0, h - 10, w, 10);

    sbCtx.fillStyle = cfg.accent;
    sbCtx.font = '800 34px system-ui, sans-serif';
    sbCtx.textAlign = 'center';
    sbCtx.fillText(game.trialOver ? `${cfg.short} — COMPLETE` : `SOLAR CITADEL · ${cfg.short}`, w / 2, 64);

    sbCtx.fillStyle = '#fff9e6';
    sbCtx.font = '900 112px system-ui, sans-serif';
    sbCtx.fillText(String(game.score), w / 2, 198);

    sbCtx.textAlign = 'left';
    sbCtx.fillStyle = '#b9accf';
    sbCtx.font = '700 22px system-ui, sans-serif';
    sbCtx.fillText('STREAK / MULTI', 48, 122);
    sbCtx.fillStyle = '#f5c542';
    sbCtx.font = '800 44px system-ui, sans-serif';
    sbCtx.fillText(`${game.streak}  ×${game.multiplier}`, 48, 174);

    sbCtx.textAlign = 'right';
    sbCtx.fillStyle = '#b9accf';
    sbCtx.font = '700 22px system-ui, sans-serif';
    sbCtx.fillText(cfg.duration === null ? 'SESSION' : 'TIME REMAINING', w - 48, 122);
    sbCtx.fillStyle = game.timeLeft !== null && game.timeLeft <= 10 ? '#ff6b6b' : '#e9d5ff';
    sbCtx.font = '800 44px system-ui, sans-serif';
    sbCtx.fillText(
      cfg.duration === null ? 'ENDLESS' : game.trialOver ? '0.0s' : `${Math.max(0, game.timeLeft).toFixed(1)}s`,
      w - 48,
      174
    );

    const acc = game.shots > 0 ? Math.round((game.hits / game.shots) * 100) : 100;
    sbCtx.textAlign = 'center';
    sbCtx.fillStyle = '#d5c9eb';
    sbCtx.font = '600 28px system-ui, sans-serif';
    sbCtx.fillText(`HITS: ${game.hits}   ·   ACCURACY: ${acc}%   ·   BEST: ${game.bestScores[game.mode]}`, w / 2, 282);

    sbCtx.fillStyle = 'rgba(245, 197, 66, 0.8)';
    sbCtx.font = '600 22px system-ui, sans-serif';
    sbCtx.fillText(
      game.trialOver
        ? 'SELECT OR SHOOT ANY TRIAL TABLET TO PLAY AGAIN'
        : game.mode === 'eclipse'
          ? 'TELEPORT TO PERIMETER PLATFORMS FOR CLEAR SHOTS'
          : 'DRAW SOLAR BOW & SHATTER CONSTRUCT TARGETS',
      w / 2,
      336
    );
    sbTex.needsUpdate = true;
    game.scoreboardDirty = false;
  }

  let onModeResetEnemies = null;

  return {
    game,
    menuButtons,
    bindEnemyReset(fn) {
      onModeResetEnemies = fn;
    },
    getModeConfig() {
      return MODE_CONFIG[game.mode];
    },
    setMode(modeKey, playAudio = true) {
      const cfg = MODE_CONFIG[modeKey];
      if (!cfg) return;
      game.mode = modeKey;
      game.score = 0;
      game.streak = 0;
      game.multiplier = 1;
      game.hits = 0;
      game.shots = 0;
      game.timeLeft = cfg.duration;
      game.trialOver = false;
      game.lastCountdownBeep = 11;
      game.scoreboardDirty = true;
      onModeResetEnemies?.();
      refreshMenuPanels();
      updateHudDom();
      if (playAudio) sound.playModeFanfare(false);
    },
    registerShot() {
      game.shots++;
      game.scoreboardDirty = true;
    },
    registerHit(basePoints, isBonus, isBullseye) {
      game.hits++;
      game.streak += isBonus ? 2 : 1;
      game.multiplier = Math.min(5, 1 + Math.floor(game.streak / 3));
      const base = basePoints + (isBullseye && !isBonus ? 50 : 0);
      const pts = base * game.multiplier;
      game.score += pts;
      if (game.score > game.bestScores[game.mode]) game.bestScores[game.mode] = game.score;
      game.scoreboardDirty = true;
      updateHudDom();
      return { pts, streak: game.streak, multiplier: game.multiplier };
    },
    setHoverStates(btnA, btnB) {
      let changed = false;
      for (const btn of menuButtons) {
        const nowHover = btn === btnA || btn === btnB;
        if (btn.hovered !== nowHover) {
          btn.hovered = nowHover;
          changed = true;
        }
      }
      if (changed) refreshMenuPanels();
    },
    update(dt) {
      for (let i = 0; i < menuButtons.length; i++) {
        menuButtons[i].mesh.position.y = menuButtons[i].baseY + Math.sin(game.elapsed * 1.6 + i * 0.9) * 0.025;
      }
      if (game.scoreboardDirty) {
        renderScoreboard();
        updateHudDom();
      }
    },
  };
}
