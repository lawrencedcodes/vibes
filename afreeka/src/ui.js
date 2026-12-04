// ASTRAL MORTAR: Solar Hearth · Sovereign Edition — UI Controller, Persistence, Dialogue, Workshop, Codex & Hall of Fame
window.UI = (() => {
  const SAVE_KEY = 'astral_mortar_sovereign_v1';
  let save = loadSave();
  let dlgChapter = null;
  let dlgIdx = 0;
  let lastResult = null;
  let workshopTab = 'tools';

  function loadSave() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return Object.assign(defaultSave(), parsed);
      }
    } catch (_) {}
    return defaultSave();
  }

  function defaultSave() {
    return {
      gold: 180,
      unlockedChapter: 15, // All 15 chapters selectable in Continental Tour for immediate exploration & replayability!
      cleared: {}, // { chId: { grade, score, crown, igt } }
      upgrades: [],
      codex: [],
      pacts: [],
      difficulty: 'sovereign',
      zen: false,
      hof: [],
    };
  }

  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (_) {}
  }

  function showScreen(id) {
    document.querySelectorAll('.ui-screen').forEach((el) => {
      el.classList.toggle('active', el.id === id);
    });
  }

  // Scale #ui-frame 1:1 with #stage-wrap via GPU transform
  function syncUiScale() {
    const wrap = document.getElementById('stage-wrap');
    const frame = document.getElementById('ui-frame');
    if (!wrap || !frame) return;
    const s = wrap.clientWidth / 1280;
    frame.style.transform = `scale(${s})`;
  }

  function init() {
    syncUiScale();
    window.addEventListener('resize', syncUiScale);

    ENGINE.init(document.getElementById('game-canvas'), save, {
      onHudUpdate: renderHud,
      onStageEnd: handleStageEnd,
    });

    bindButtons();
    refreshTitlePills();
    showScreen('screen-title');
    ENGINE.setMode('title');
  }

  function bindButtons() {
    const on = (id, fn) => {
      const el = document.getElementById(id);
      if (el) el.addEventListener('click', (e) => { e.stopPropagation(); AUDIO.unlock(); fn(); });
    };

    // Title blades
    on('btn-play-ch1', () => { AUDIO.play('sfx_ui_click', 0.8); openDialogue(1); });
    on('btn-tour', () => { AUDIO.play('sfx_ui_click', 0.8); openTour(); });
    on('btn-workshop', () => { AUDIO.play('sfx_ui_click', 0.8); openWorkshop(); });

    // Bottom title pills
    on('btn-diff', () => {
      const order = ['mild', 'sovereign', 'eclipse'];
      save.difficulty = order[(order.indexOf(save.difficulty) + 1) % order.length];
      persist();
      AUDIO.play('sfx_ui_click', 0.75);
      refreshTitlePills();
    });
    on('btn-zen', () => {
      save.zen = !save.zen;
      persist();
      AUDIO.play('sfx_ui_click', 0.75);
      refreshTitlePills();
    });
    on('btn-sound', () => {
      AUDIO.toggleMute();
      refreshTitlePills();
    });
    on('btn-hof', () => { AUDIO.play('sfx_ui_click', 0.8); openHof(); });

    // Dialogue controls
    on('btn-dlg-next', () => advanceDialogue());
    on('btn-dlg-skip', () => {
      AUDIO.play('sfx_ui_click', 0.75);
      beginChapterNow(dlgChapter.id);
    });

    // HUD buttons & Touch bar
    on('btn-hud-sound', () => { AUDIO.toggleMute(); refreshTitlePills(); });
    on('btn-hud-exit', () => {
      AUDIO.play('sfx_ui_click', 0.75);
      ENGINE.setMode('title');
      showScreen('screen-title');
      refreshTitlePills();
    });
    on('btn-hud-encore', () => ENGINE.triggerEncore());
    on('t-pound', () => ENGINE.poundMortar());
    on('t-serve', () => ENGINE.smartServe());
    on('t-jump', () => ENGINE.jumpParry());
    on('t-dash', () => ENGINE.hoverSlideDash());
    on('t-encore', () => ENGINE.triggerEncore());

    // Modal close buttons
    document.querySelectorAll('[data-close-modal]').forEach((b) => {
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        AUDIO.unlock();
        AUDIO.play('sfx_ui_click', 0.75);
        ENGINE.setMode('title');
        showScreen('screen-title');
        refreshTitlePills();
      });
    });

    // Workshop tabs
    ['tools', 'decor', 'regalia', 'codex'].forEach((tab) => {
      on('tab-' + tab, () => {
        workshopTab = tab;
        AUDIO.play('sfx_ui_click', 0.7);
        renderWorkshop();
      });
    });

    // Results buttons
    on('btn-res-next', () => {
      const nextId = Math.min(15, (lastResult?.chapter?.id || 1) + 1);
      AUDIO.play('sfx_ui_click', 0.8);
      openDialogue(nextId);
    });
    on('btn-res-replay', () => {
      AUDIO.play('sfx_ui_click', 0.8);
      beginChapterNow(lastResult?.chapter?.id || 1);
    });
    on('btn-res-workshop', () => { AUDIO.play('sfx_ui_click', 0.8); openWorkshop(); });
    on('btn-res-card', () => exportRunCard(lastResult));
  }

  function refreshTitlePills() {
    const diffName = GAME_DATA.DIFFICULTIES[save.difficulty]?.name || 'Sovereign';
    const setText = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
    setText('btn-diff', `Difficulty: ${diffName}`);
    const zenBtn = document.getElementById('btn-zen');
    if (zenBtn) { zenBtn.textContent = `Zen: ${save.zen ? 'ON' : 'OFF'}`; zenBtn.classList.toggle('on', save.zen); }
    const soundTxt = !AUDIO.isUnlocked() ? 'Enable Sound' : (AUDIO.isMuted() ? 'Sound: OFF' : 'Sound: ON');
    setText('btn-sound', soundTxt);
    setText('btn-hud-sound', AUDIO.isMuted() ? '🔇' : '🔊');
    const crowns = Object.values(save.cleared).filter((c) => c.crown).length;
    setText('title-wallet', `✦ ${save.gold} Gold Cowries  ·  👑 ${crowns}/15 Crowns  ·  📜 ${save.codex.length}/12 Codex`);
  }

  // ---------------- PRE-STAGE SALON DIALOGUE ----------------

  function openDialogue(chapterId) {
    dlgChapter = GAME_DATA.CHAPTERS.find((c) => c.id === chapterId) || GAME_DATA.CHAPTERS[0];
    dlgIdx = 0;
    ENGINE.setMode('dialogue');
    showScreen('screen-dialogue');
    renderDialogueLine();
  }

  function renderDialogueLine() {
    const line = dlgChapter.dialogue[dlgIdx];
    const hostCast = GAME_DATA.CAST[dlgChapter.host];
    const leftImg = document.getElementById('dlg-left-img');
    const rightImg = document.getElementById('dlg-right-img');
    leftImg.src = window.IMAGE_ASSETS.amara_idle || '';
    rightImg.src = window.IMAGE_ASSETS[hostCast.img] || '';
    const isAmara = line.who === 'amara';
    leftImg.classList.toggle('dim', !isAmara);
    rightImg.classList.toggle('dim', isAmara);
    document.getElementById('dlg-speaker').textContent = isAmara ? 'Chef Amara · Royal Solar Hearth' : `${hostCast.name} · ${hostCast.title}`;
    document.getElementById('dlg-chapter').textContent = `Chapter ${dlgChapter.id} · ${dlgChapter.region}`;
    document.getElementById('dlg-text').textContent = line.text;
    document.getElementById('btn-dlg-next').textContent = dlgIdx >= dlgChapter.dialogue.length - 1 ? 'Start Cooking! ✦' : 'Continue →';
  }

  function advanceDialogue() {
    AUDIO.play('sfx_ui_click', 0.75);
    dlgIdx++;
    if (dlgIdx >= dlgChapter.dialogue.length) {
      beginChapterNow(dlgChapter.id);
    } else {
      renderDialogueLine();
    }
  }

  function beginChapterNow(chId) {
    showScreen('screen-hud');
    const seedEl = document.getElementById('tour-seed-input');
    const seedVal = seedEl && seedEl.value.trim() ? parseInt(seedEl.value.trim(), 10) || undefined : undefined;
    ENGINE.startChapter(chId, seedVal);
  }

  // ---------------- CONTINENTAL TOUR & PACTS ----------------

  function openTour() {
    showScreen('screen-tour');
    renderTour();
  }

  function renderTour() {
    // Render 4 Roguelite Pact Heat Masks
    const pr = document.getElementById('tour-pacts');
    pr.innerHTML = '';
    for (const p of GAME_DATA.PACTS) {
      const active = save.pacts.includes(p.id);
      const btn = document.createElement('button');
      btn.className = 'pact-card' + (active ? ' active' : '');
      btn.innerHTML = `<strong>${p.icon} ${p.name} (+${Math.round(p.mult * 100)}%)</strong><div style="font-size:11px;color:#cbbba4;margin-top:3px">${p.desc}</div>`;
      btn.onclick = () => {
        if (active) save.pacts = save.pacts.filter((x) => x !== p.id);
        else save.pacts.push(p.id);
        persist();
        AUDIO.play('sfx_ui_click', 0.75);
        renderTour();
      };
      pr.appendChild(btn);
    }
    let mult = 1.0;
    for (const p of GAME_DATA.PACTS) if (save.pacts.includes(p.id)) mult += p.mult;
    document.getElementById('tour-pact-mult').textContent = `Pact Heat Multiplier: ${mult.toFixed(2)}x`;

    // Render 15 Handcrafted Chapters
    const grid = document.getElementById('tour-chapters');
    grid.innerHTML = '';
    for (const ch of GAME_DATA.CHAPTERS) {
      const cl = save.cleared[ch.id];
      const host = GAME_DATA.CAST[ch.host];
      const card = document.createElement('button');
      card.className = 'chapter-card' + (ch.boss ? ' boss' : '');
      card.innerHTML = `
        <div class="ch-num">CH ${ch.id} ${ch.boss ? '· ⚔ BOSS' : ''} ${cl?.crown ? '👑' : ''}</div>
        <div class="ch-name">${ch.name}</div>
        <div class="ch-meta">${host.name}</div>
        <div class="ch-meta">${cl ? `Best: ${cl.grade} · ${cl.score}` : ch.region}</div>
      `;
      card.onclick = () => { AUDIO.play('sfx_ui_click', 0.8); openDialogue(ch.id); };
      grid.appendChild(card);
    }
  }

  // ---------------- KIBO'S WORKSHOP & 12-RECIPE CODEX ----------------

  function openWorkshop() {
    showScreen('screen-workshop');
    renderWorkshop();
  }

  function renderWorkshop() {
    document.getElementById('workshop-gold').textContent = `✦ ${save.gold} Gold Cowries`;
    ['tools', 'decor', 'regalia', 'codex'].forEach((t) => {
      document.getElementById('tab-' + t)?.classList.toggle('on', workshopTab === t);
    });
    const grid = document.getElementById('workshop-grid');
    grid.innerHTML = '';

    if (workshopTab === 'codex') {
      for (const c of GAME_DATA.CODEX) {
        const unlocked = save.codex.includes(c.id);
        const div = document.createElement('div');
        div.className = 'shop-item' + (unlocked ? ' owned' : '');
        div.innerHTML = `
          <div>
            <h4>${unlocked ? '✦ ' + c.name : '🔒 Undiscovered Recipe'}</h4>
            <p style="margin-top:6px">${unlocked ? c.desc : 'Serve new spice, 2x honey-glass glaze, crown, or encore combinations to unlock.'}</p>
          </div>
          <div style="font-size:11px;color:#f4c455;font-weight:800">${unlocked ? 'DISCOVERED' : 'LOCKED'}</div>
        `;
        grid.appendChild(div);
      }
      return;
    }

    const items = GAME_DATA.WORKSHOP[workshopTab] || [];
    for (const it of items) {
      const owned = save.upgrades.includes(it.id);
      const canBuy = !owned && save.gold >= it.cost;
      const div = document.createElement('div');
      div.className = 'shop-item' + (owned ? ' owned' : '');
      div.innerHTML = `
        <div>
          <h4>${it.name}</h4>
          <p style="margin-top:6px">${it.desc}</p>
        </div>
        <button class="pill-btn ${owned ? 'on' : ''}" ${owned || !canBuy ? 'disabled' : ''}>
          ${owned ? '✓ EQUIPPED' : `Forge · ${it.cost} G`}
        </button>
      `;
      const btn = div.querySelector('button');
      if (canBuy) {
        btn.onclick = () => {
          save.gold -= it.cost;
          save.upgrades.push(it.id);
          persist();
          AUDIO.play('sfx_upgrade', 0.92);
          renderWorkshop();
          refreshTitlePills();
        };
      }
      grid.appendChild(div);
    }
  }

  // ---------------- HUD & RESULTS ----------------

  function renderHud(h) {
    document.getElementById('hud-ch').textContent = `CH ${h.chapterId} · ${h.chapterName}`;
    document.getElementById('hud-score').textContent = h.score.toLocaleString();
    document.getElementById('hud-served').textContent = `${h.served}/${h.goal}`;
    document.getElementById('hud-time').textContent = `${Math.ceil(h.timeLeft)}s`;
    document.getElementById('hud-igt').textContent = `${h.igt.toFixed(1)}s`;
    document.getElementById('hud-hearts').textContent = h.zen ? '∞ ZEN' : '♥'.repeat(Math.max(0, h.hearts));
    const sr = document.getElementById('hud-style-rank');
    sr.textContent = h.styleRank;
    sr.style.color = h.styleColor;
    document.getElementById('hud-style-mult').textContent = `${h.styleMult.toFixed(2)}x · ${h.combo}x`;
    document.getElementById('hud-solaris-fill').style.width = `${Math.round(h.solaris)}%`;
    document.getElementById('hud-solaris-pct').textContent = `${Math.round(h.solaris)}%`;

    const ready = h.solaris >= 80;
    document.getElementById('btn-hud-encore').classList.toggle('encore-ready', ready);
    document.getElementById('t-encore').classList.toggle('encore-ready', ready);

    const bossWrap = document.getElementById('hud-boss-wrap');
    bossWrap.classList.toggle('show', h.bossMaxHp > 0);
    if (h.bossMaxHp > 0) {
      document.getElementById('hud-boss-name').textContent = `⚔ ${h.bossName} (${h.bossHp}/${h.bossMaxHp})`;
      document.getElementById('hud-boss-fill').style.width = `${(h.bossHp / h.bossMaxHp) * 100}%`;
    }
  }

  function handleStageEnd(res) {
    lastResult = res;
    save.gold += res.gold;
    if (res.won) {
      const prev = save.cleared[res.chapter.id];
      if (!prev || res.score > prev.score) {
        save.cleared[res.chapter.id] = { grade: res.grade, score: res.score, crown: res.crown || prev?.crown, igt: res.igt };
      }
      save.hof.unshift({
        ch: res.chapter.id, name: res.chapter.name, score: res.score,
        grade: res.grade, crown: res.crown, igt: res.igt.toFixed(1),
        seed: res.seed, diff: res.difficulty, pact: res.pactMult.toFixed(2),
      });
      save.hof = save.hof.slice(0, 12);
    }
    persist();

    document.getElementById('res-title').textContent = res.won
      ? (res.crown ? `👑 CHAPTER ${res.chapter.id} SOVEREIGN CROWN!` : `✦ CHAPTER ${res.chapter.id} MASTERED!`)
      : `CHAPTER ${res.chapter.id} · HEARTH COOLED`;
    document.getElementById('res-grade').textContent = res.grade;
    document.getElementById('res-score').textContent = res.score.toLocaleString();
    document.getElementById('res-gold').textContent = `+${res.gold} G`;
    document.getElementById('res-igt').textContent = `${res.igt.toFixed(2)}s`;
    document.getElementById('res-meta').textContent = `Perfects: ${res.perfects}  ·  2x Honey Glazes: ${res.glazes}  ·  Max Combo: ${res.maxCombo}  ·  Pact: ${res.pactMult.toFixed(2)}x  ·  Seed: #${res.seed}`;
    showScreen('screen-results');
    refreshTitlePills();
  }

  // ---------------- HALL OF FAME & RUN-CARD PNG EXPORT ----------------

  function openHof() {
    showScreen('screen-hof');
    const list = document.getElementById('hof-list');
    list.innerHTML = '';
    if (!save.hof.length) {
      list.innerHTML = '<p style="color:#cbbba4">Complete any chapter to etch your Sovereign Run Card into the Royal Hall of Fame.</p>';
      return;
    }
    for (const r of save.hof) {
      const row = document.createElement('div');
      row.className = 'shop-item';
      row.style.flexDirection = 'row';
      row.style.alignItems = 'center';
      row.style.marginBottom = '8px';
      row.innerHTML = `
        <div>
          <h4>${r.crown ? '👑 ' : '✦ '}CH ${r.ch}: ${r.name} — Rank ${r.grade}</h4>
          <p>Score: ${r.score.toLocaleString()} · IGT: ${r.igt}s · ${r.diff} · Pact ${r.pact}x · Seed #${r.seed}</p>
        </div>
        <button class="pill-btn">Export Card</button>
      `;
      row.querySelector('button').onclick = () => exportRunCard({
        chapter: { id: r.ch, name: r.name }, score: r.score, grade: r.grade,
        crown: r.crown, igt: parseFloat(r.igt), seed: r.seed, difficulty: r.diff, pactMult: parseFloat(r.pact),
      });
      list.appendChild(row);
    }
  }

  function exportRunCard(res) {
    if (!res) return;
    const c = document.createElement('canvas');
    c.width = 800; c.height = 420;
    const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 800, 420);
    bg.addColorStop(0, '#160e20'); bg.addColorStop(1, '#2b1610');
    g.fillStyle = bg; g.fillRect(0, 0, 800, 420);
    g.strokeStyle = '#f4c455'; g.lineWidth = 6; g.strokeRect(14, 14, 772, 392);
    g.fillStyle = '#ffe399'; g.font = 'bold 30px Georgia, serif';
    g.fillText('ASTRAL MORTAR · SOVEREIGN RUN CARD', 46, 76);
    g.fillStyle = '#b978ff'; g.font = 'bold 18px system-ui';
    g.fillText(`CHAPTER ${res.chapter.id}: ${res.chapter.name.toUpperCase()}`, 46, 114);
    g.fillStyle = '#fdf6e9'; g.font = 'bold 54px Georgia, serif';
    g.fillText(`RANK ${res.grade}${res.crown ? ' 👑' : ''}`, 46, 198);
    g.font = 'bold 26px system-ui'; g.fillStyle = '#f4c455';
    g.fillText(`SCORE: ${res.score.toLocaleString()}`, 46, 256);
    g.fillStyle = '#e5d4b8'; g.font = '20px system-ui';
    g.fillText(`IGT: ${res.igt.toFixed(2)}s   ·   DIFFICULTY: ${res.difficulty}   ·   PACT: ${res.pactMult.toFixed(2)}x`, 46, 304);
    g.fillText(`SEED: #${res.seed}   ·   SOLAR HEARTH PAN-AFRICAN GUILD`, 46, 344);
    const a = document.createElement('a');
    a.download = `astral-mortar-ch${res.chapter.id}-${res.grade}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
    AUDIO.play('sfx_coin_clink', 0.85);
  }

  return { init };
})();

window.addEventListener('DOMContentLoaded', () => UI.init());
