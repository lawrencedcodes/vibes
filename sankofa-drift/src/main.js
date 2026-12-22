/**
 * @fileoverview Main WebXR / Desktop application entry point for SANKOFA DRIFT VR.
 * Orchestrates asset boot, Hangar Hub, Proving Ground tutorial, deterministic fixed-timestep
 * racing physics, tactile VR cockpit interactions, and Cloudflare social features.
 */
import * as THREE from 'three';
import { AUDIO_CONFIG, CAMERA_CONFIG, PHYSICS_CONFIG } from './config.js';
import {
  isTouchDevice,
  touchInput,
  showLaunchToast,
  reportCopyFeedback,
  legacyCopyText,
  initClipboardHandlers,
  detectDeviceAndConfigureCta,
  initMobileTouchControls,
} from './ui.js';
import {
  TOTAL_LAPS,
  CALLSIGN_PRESETS,
  PLAYABLE_SKIFFS,
  CUP_CLASSES,
  CUP_POINTS,
  SKIFF_PARTS,
  LIVERIES,
  MASTERY_BADGES,
  NIGHT_STORM_VARIANTS,
  WEAPON_DEFS,
  WEAPON_KEYS,
  STAGES,
  saveData,
  persistSaveData,
  gpState,
  worldState,
  getActiveTrackVariantFlags,
  getTTVariantKey,
  getSelectedLivery,
  getSkiffById,
  getSelectedSkiff,
  isSkiffUnlocked,
  getComputedPlayerStats,
  awardSolarShards,
  awardMasteryBadge,
  getActivePilotDefs,
  sanitizeCallsign,
  clamp,
  lerp,
  shortestAngleDiff,
  ordinal,
  _v4,
  _up,
} from './constants.js';
import {
  socialState,
  getCurrentTrackApiParams,
  getSelectedRivalForCurrentTrack,
  fetchTrackLeaderboard,
  selectRivalGhost,
  loadChallengeByCode,
  submitTimeTrialScore,
  setPilotCallsign,
} from './network.js';
import {
  sound,
  haptics,
  pulseAllHaptics,
} from './audio.js';
import {
  pauseMenuGroup,
  pauseMenuPlane,
  pauseMenuState,
  togglePauseMenu,
  renderPauseMenu,
  handlePauseMenuClick,
  updatePauseMenuHover,
  updateComfortVignette,
  triggerFadeTransition,
  updateFadeTransition,
  isTransitioning,
  markPauseMenuDirty,
} from './comfort.js';
import {
  hangarState,
  initHangarBay,
  enterHangarBay,
  leaveHangarBay,
  refreshHangarSkiff,
  refreshHangarRivalBay,
  markAllHangarConsolesDirty,
  setHangarStation,
  triggerHangarLaunch,
  updateHangar,
  handleHangarPointerClick,
  handleHangarPointerMove,
} from './hangar.js';
import {
  tutorialState,
  startTutorialFlightCheck,
  updateTutorial,
  cleanupTutorial,
  skipTutorial,
  getTutorialHudStatus,
} from './tutorial.js';
import {
  graphicsState,
  renderer,
  vrButton,
  scene,
  dirLight,
  skyUniforms,
  updateSunShadowTarget,
  camera,
  loadPBRTextureSets,
  loadSculptedModels,
  upgradeSharedMaterialsWithPBR,
  globalShaderTime,
  aegisUniforms,
  spawnVoxelBurst,
  spawnSpark,
  spawnShockwave,
  updateVFXPools,
} from './graphics.js';
import {
  playerSkiffRoot,
  cockpitRig,
  xrSpaceRig,
  buildOpenCockpitMesh,
  applyCockpitHandedness,
  applyCockpitErgonomicOffsets,
  applyPlayerSkiffStyle,
  initCockpitRadarBlips,
  updateCockpitRadar,
  updateCockpitMotes,
  updateWindLines,
  cupHoloBoard,
  renderCupHoloBoard,
  vrSocialTerminal,
  vrSocialPlane,
  vrMenuLaser,
  vrMenuDot,
  vrTerminalState,
  bindTerminalHooks,
  markVRSocialTerminalDirty,
  toggleVRSocialTerminal,
  renderVRSocialTerminal,
  handleVRTerminalCanvasClick,
  buildControllerGauntlet,
  updateGauntletPose,
  wristReticleGroup,
  reticleOuter,
  reticleInner,
  reticleOuterMat,
  xrControllers,
  ghostState,
  initDualGhosts,
  recordTimeTrialGhostSample,
  updateGhostRacer,
} from './skiffs.js';
import {
  stageGroup,
  getCurrentStage,
  trackPts,
  stageHazards,
  activeAerialShortcuts,
  buildStageEnvironment,
  updateStageHazards,
  updateStageAnimations,
  disposePodiumGroup,
  enterSovereignPodium,
  updatePodiumCelebration,
} from './tracks.js';
import {
  racers,
  activeProjectiles,
  activeEmps,
  initRacers,
  rebuildRacersForSkiff,
  placeRacersOnGrid,
  useEquippedWeapon,
  triggerEmergencyVent,
  emitRivalRadio,
  updateCombatEntities,
  updateRacerPhysics,
} from './physics.js';

// =========================================================================
// 9. GRAND PRIX PROGRESSION, INPUTS, DIEGETIC HUD & RACE STATE MACHINE
// =========================================================================
let playerSkiffBody = null;
let player = null;
let desktopGauntletL = null;
let desktopGauntletR = null;
const rankingScratch = [];

const keys = new Set();
const HANDS = ['left', 'right'];
const WRIST_TAP_PAIRS = [
  ['right', 'left'],
  ['left', 'right'],
];
const mouseLook = { dragging: false, yaw: 0, pitch: 0 };
const _rawTactileInput = { steer: 0, throttle: 0, gliderPitch: 0 };
const _playerInput = {
  steer: 0,
  throttle: 0,
  drift: 0,
  brake: 0,
  brakeOrDrift: 0,
  gliderPitch: 0,
  rearAim: false,
};
const _vrRaycaster = new THREE.Raycaster();
const _vrMouseNDC = new THREE.Vector2();
const _vrHitResults = [];

function intersectVrObject(object) {
  _vrHitResults.length = 0;
  return _vrRaycaster.intersectObject(object, false, _vrHitResults);
}

// DOM Elements
const titleOverlay = document.getElementById('title-overlay');
const assetStatusBadge = document.getElementById('asset-status-badge');
const hangarUi = document.getElementById('hangar-ui');
const firstRunWelcome = document.getElementById('first-run-welcome');
const hangarProfileSummary = document.getElementById('hangar-profile-summary');
const hangarRaceSummary = document.getElementById('hangar-race-summary');
const btnHangarAudio = document.getElementById('btn-hangar-audio');
const btnWelcomeTutorial = document.getElementById('btn-welcome-tutorial');
const btnWelcomeSkip = document.getElementById('btn-welcome-skip');
const hangarDock = document.getElementById('hangar-dock');
const btnDockTutorial = document.getElementById('btn-dock-tutorial');
const btnDockLaunch = document.getElementById('btn-dock-launch');
const btnPause = document.getElementById('btn-pause');
const tutorialHud = document.getElementById('tutorial-hud');
const tutStepTitle = document.getElementById('tut-step-title');
const tutStepDetail = document.getElementById('tut-step-detail');
const btnSkipTutorial = document.getElementById('btn-skip-tutorial');
const ctrlTactileBtn = document.getElementById('ctrl-tactile-btn');
const ctrlArcadeBtn = document.getElementById('ctrl-arcade-btn');
const outHeadphonesBtn = document.getElementById('out-headphones-btn');
const outSpeakersBtn = document.getElementById('out-speakers-btn');
const btnCtrlMode = document.getElementById('btn-ctrl-mode');
const btnAudioOutput = document.getElementById('btn-audio-output');
const modeCupBtn = document.getElementById('mode-cup-btn');
const modeSingleBtn = document.getElementById('mode-single-btn');
const modeTTBtn = document.getElementById('mode-tt-btn');
const class150Btn = document.getElementById('class-150-btn');
const class200Btn = document.getElementById('class-200-btn');
const classMirrorBtn = document.getElementById('class-mirror-btn');
const dirFwdBtn = document.getElementById('dir-fwd-btn');
const dirRevBtn = document.getElementById('dir-rev-btn');
const weatherDayBtn = document.getElementById('weather-day-btn');
const weatherStormBtn = document.getElementById('weather-storm-btn');
const weatherVariantLabel = document.getElementById('weather-variant-label');
const cupTrophyBanner = document.getElementById('cup-trophy-banner');
const shardBadgeBanner = document.getElementById('shard-badge-banner');
const workshopShardReadout = document.getElementById('workshop-shard-readout');
const workshopTelemetryBars = document.getElementById('workshop-telemetry-bars');
const workshopPartsGrid = document.getElementById('workshop-parts-grid');
const workshopLiveryRow = document.getElementById('workshop-livery-row');
const skiffSelectorContainer = document.getElementById('skiff-selector-container');
const stageBtnContainer = document.getElementById('stage-btn-container');
const debugUnlockToggle = document.getElementById('debug-unlock-toggle');
const playDesktopBtn = document.getElementById('play-desktop-btn');
const desktopHud = document.getElementById('desktop-hud');
const domStageName = document.getElementById('dom-stage-name');
const domTelemetry = document.getElementById('dom-telemetry');
const centerAnnounce = document.getElementById('center-announce');
const resultModal = document.getElementById('result-modal');
const resultTitle = document.getElementById('result-title');
const resultSub = document.getElementById('result-sub');
const standingsList = document.getElementById('standings-list');
const btnRetryStage = document.getElementById('btn-retry-stage');
const btnNextStage = document.getElementById('btn-next-stage');
const btnReturnMenu = document.getElementById('btn-return-menu');
const btnOpenMenu = document.getElementById('btn-open-menu');
const btnToggleVrLb = document.getElementById('btn-toggle-vr-lb');
const btnRecenter = document.getElementById('btn-recenter');
const btnAudio = document.getElementById('btn-audio');
const musicVolInput = document.getElementById('music-vol');
const sfxVolInput = document.getElementById('sfx-vol');
const pilotCallsignBadge = document.getElementById('pilot-callsign-badge');
const pilotPresetRow = document.getElementById('pilot-preset-row');
const btnToggleKeypad = document.getElementById('btn-toggle-keypad');
const virtualKeypadPanel = document.getElementById('virtual-keypad-panel');
const keypadModeLabel = document.getElementById('keypad-mode-label');
const btnCloseKeypad = document.getElementById('btn-close-keypad');
const keypadTextInput = document.getElementById('keypad-text-input');
const virtualKeypadGrid = document.getElementById('virtual-keypad-grid');
const lbConfigLabel = document.getElementById('lb-config-label');
const lbStatusPill = document.getElementById('lb-status-pill');
const btnLbRefresh = document.getElementById('btn-lb-refresh');
const lbActiveRivalPill = document.getElementById('lb-active-rival-pill');
const lbRecordsList = document.getElementById('lb-records-list');
const challengeCodeInput = document.getElementById('challenge-code-input');
const btnChallengeKeypad = document.getElementById('btn-challenge-keypad');
const btnLoadChallenge = document.getElementById('btn-load-challenge');
const challengeCodeStatus = document.getElementById('challenge-code-status');
const resultRankCelebration = document.getElementById('result-rank-celebration');
const resultChallengeCard = document.getElementById('result-challenge-card');
const resultChallengeCode = document.getElementById('result-challenge-code');
const resultChallengeMeta = document.getElementById('result-challenge-meta');
const btnShowLargeCode = document.getElementById('btn-show-large-code');
const btnCopyChallengeLink = document.getElementById('btn-copy-challenge-link');
const challengeAcceptedBanner = document.getElementById('challenge-accepted-banner');
const btnSmartPrimaryCta = document.getElementById('btn-smart-primary-cta');
const ctaKeybindHint = document.getElementById('cta-keybind-hint');
const mobileTouchControls = document.getElementById('mobile-touch-controls');
const touchSteerPad = document.getElementById('touch-steer-pad');
const touchSteerKnob = document.getElementById('touch-steer-knob');
const touchBtnDrift = document.getElementById('touch-btn-drift');
const touchBtnBoost = document.getElementById('touch-btn-boost');
const touchBtnFire = document.getElementById('touch-btn-fire');
const launchToast = document.getElementById('launch-toast');
let isVrSupported = false;

btnSmartPrimaryCta?.addEventListener('click', () => {
  sound.unlock();
  if (isVrSupported && vrButton && !renderer.xr.isPresenting) {
    vrButton.click();
  } else {
    triggerHangarLaunch();
  }
});

challengeAcceptedBanner?.addEventListener('click', () => {
  sound.unlock();
  if (gpState.phase === 'hangar') triggerHangarLaunch();
});

initMobileTouchControls({
  steerPad: touchSteerPad,
  steerKnob: touchSteerKnob,
  btnDrift: touchBtnDrift,
  btnBoost: touchBtnBoost,
  btnFire: touchBtnFire,
  onUnlockAudio: () => sound.unlock(),
  onBoostTap: () => {
    if ((gpState.phase === 'racing' || gpState.phase === 'tutorial') && player) {
      if (player.item === 'flare') {
        useEquippedWeapon(player, false);
      } else if (player.boostTimer <= 0.1 && player.speed > 18) {
        player.boostTimer = 0.75;
        player.boostBonus = 14;
        sound.playBoostWhoosh();
      }
    }
  },
});

let bannerTimer = 0;
function showBanner(text, dur = 1.5) {
  if (centerAnnounce) centerAnnounce.textContent = text;
  bannerTimer = dur;
}

const _xrHeadFwd = new THREE.Vector3();
const _xrHeadPos = new THREE.Vector3();
const _diagCamFwd = new THREE.Vector3();
const _diagSkiffFwd = new THREE.Vector3();

function recenterSeatedView() {
  mouseLook.yaw = 0;
  mouseLook.pitch = 0;
  if (!renderer.xr.isPresenting) {
    xrSpaceRig.position.set(0, 0, 0);
    xrSpaceRig.rotation.set(0, 0, 0);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(0, 0, 0);
  }
  gpState.xrCalibrated = false;
  gpState.xrRecenterPending = true;
  sound.playButtonChime(740);
  showBanner('VR VIEW RECENTERED!', 1.0);
}

function syncOverlayVisibility() {
  const inHangar = gpState.phase === 'hangar' || gpState.phase === 'launching';
  const inXR = Boolean(renderer.xr.isPresenting);

  if (hangarUi) {
    hangarUi.classList.toggle('hidden', !inHangar || inXR);
  }
  if (desktopHud) {
    desktopHud.classList.toggle('hidden', inHangar);
    desktopHud.classList.toggle('xr-hidden', inXR);
  }
  if (mobileTouchControls) {
    const showTouch =
      isTouchDevice &&
      !inXR &&
      !gpState.paused &&
      (gpState.phase === 'racing' || gpState.phase === 'countdown' || gpState.phase === 'tutorial');
    mobileTouchControls.classList.toggle('active', showTouch);
  }
  if (firstRunWelcome) {
    const showWelcome = inHangar && !saveData.tutorialCompleted && !saveData.tutorialDismissed;
    firstRunWelcome.classList.toggle('hidden', !showWelcome);
  }
  if (hangarDock) {
    const dockBtns = hangarDock.querySelectorAll('[data-station]');
    dockBtns.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.getAttribute('data-station') === hangarState.station));
    });
  }
  if (hangarProfileSummary) {
    hangarProfileSummary.textContent = `Pilot: ${sanitizeCallsign(saveData.callsign)} · ☀ ${saveData.solarShards || 0} Shards · ${getSelectedSkiff().name}`;
  }
  if (hangarRaceSummary) {
    const cls = CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc'];
    const modeName = gpState.mode === 'cup' ? 'Grand Prix Cup' : gpState.mode === 'timeTrial' ? 'Time Trial' : 'Single Stage';
    hangarRaceSummary.textContent = `${cls.label} · ${modeName} · ${STAGES[gpState.stageIndex].short} (${getStageVariantSubtitle(gpState.stageIndex)})`;
  }
  if (btnHangarAudio) {
    btnHangarAudio.textContent = sound.muted ? 'Audio: Off' : 'Audio: On';
  }
  if (btnDockTutorial) {
    btnDockTutorial.textContent = saveData.tutorialCompleted ? '60s Tutorial' : '60s Tutorial (+500☀)';
  }

  const tutStatus = getTutorialHudStatus();
  if (tutorialHud) {
    const showTut = Boolean(tutStatus && tutorialState.step < 4 && !inXR);
    tutorialHud.classList.toggle('hidden', !showTut);
    if (showTut && tutStatus) {
      if (tutStepTitle) tutStepTitle.textContent = tutStatus.title;
      if (tutStepDetail) tutStepDetail.textContent = tutStatus.detail;
    }
  }
}

function renderPilotCallsignUI() {
  const tag = sanitizeCallsign(saveData.callsign);
  if (pilotCallsignBadge) pilotCallsignBadge.textContent = tag;
  if (pilotPresetRow) {
    const chips = CALLSIGN_PRESETS.map((preset) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'preset-chip';
      chip.textContent = preset;
      chip.setAttribute('aria-pressed', String(tag === preset));
      chip.addEventListener('click', () => {
        sound.unlock();
        setPilotCallsign(preset);
        if (keypadTextInput && socialState.keypadTarget === 'callsign') {
          keypadTextInput.value = preset;
        }
        sound.playButtonChime(660);
      });
      return chip;
    });
    pilotPresetRow.replaceChildren(...chips);
  }
}

function closeVirtualKeypad() {
  socialState.keypadOpen = false;
  virtualKeypadPanel?.classList.add('hidden');
  btnToggleKeypad?.setAttribute('aria-expanded', 'false');
}

function applyVirtualKeypadConfirm() {
  if (!keypadTextInput) return;
  if (socialState.keypadTarget === 'challenge') {
    const code = keypadTextInput.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (challengeCodeInput) challengeCodeInput.value = code;
    closeVirtualKeypad();
    if (code.length === 6) triggerLoadChallengeCode(code);
  } else {
    const next = setPilotCallsign(keypadTextInput.value);
    keypadTextInput.value = next;
    closeVirtualKeypad();
  }
}

function renderVirtualKeypad() {
  if (!virtualKeypadGrid || !keypadTextInput || !keypadModeLabel) return;
  const isChallenge = socialState.keypadTarget === 'challenge';
  keypadModeLabel.textContent = isChallenge
    ? 'ENTER 6-CHAR RIVAL CHALLENGE CODE'
    : 'EDIT PILOT CALLSIGN (3–12 CHARS)';
  keypadTextInput.maxLength = isChallenge ? 6 : 12;

  const keyChars = [
    '1', '2', '3', '4', '5', '6', '7', '8', '9', '0',
    'Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P',
    'A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L', '-',
    'Z', 'X', 'C', 'V', 'B', 'N', 'M',
  ];
  const nodes = keyChars.map((ch) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'keypad-key';
    btn.textContent = ch;
    btn.addEventListener('click', () => {
      sound.unlock();
      const maxLen = isChallenge ? 6 : 12;
      if (isChallenge && ch === '-') return;
      if (keypadTextInput.value.length < maxLen) {
        keypadTextInput.value = (keypadTextInput.value + ch).toUpperCase();
        sound.playButtonChime(520);
      }
    });
    return btn;
  });

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'keypad-key action';
  delBtn.textContent = 'DEL';
  delBtn.addEventListener('click', () => {
    sound.unlock();
    keypadTextInput.value = keypadTextInput.value.slice(0, -1);
  });

  const clrBtn = document.createElement('button');
  clrBtn.type = 'button';
  clrBtn.className = 'keypad-key action';
  clrBtn.textContent = 'CLR';
  clrBtn.addEventListener('click', () => {
    sound.unlock();
    keypadTextInput.value = '';
  });

  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'keypad-key confirm';
  saveBtn.textContent = isChallenge ? 'LOAD CODE' : 'SAVE TAG';
  saveBtn.addEventListener('click', () => {
    sound.unlock();
    sound.playButtonChime(740);
    applyVirtualKeypadConfirm();
  });

  nodes.push(delBtn, clrBtn, saveBtn);
  virtualKeypadGrid.replaceChildren(...nodes);
}

function openVirtualKeypad(target = 'callsign') {
  socialState.keypadTarget = target === 'challenge' ? 'challenge' : 'callsign';
  socialState.keypadOpen = true;
  if (keypadTextInput) {
    keypadTextInput.value =
      socialState.keypadTarget === 'challenge'
        ? (challengeCodeInput?.value || '').toUpperCase()
        : sanitizeCallsign(saveData.callsign);
  }
  renderVirtualKeypad();
  virtualKeypadPanel?.classList.remove('hidden');
  btnToggleKeypad?.setAttribute('aria-expanded', 'true');
}

function renderGlobalLeaderboardUI() {
  if (!lbRecordsList) return;
  const { stageIndex, dir, weather } = getCurrentTrackApiParams();
  if (lbConfigLabel) {
    lbConfigLabel.textContent = `${STAGES[stageIndex].short} · ${dir === 'rev' ? 'Reverse' : 'Forward'} · ${weather === 'night' ? 'Night/Storm' : 'Day'}`;
  }
  if (lbStatusPill) {
    lbStatusPill.textContent = socialState.statusText;
    lbStatusPill.classList.toggle('offline', !socialState.online);
  }

  const activeRival = getSelectedRivalForCurrentTrack();
  if (lbActiveRivalPill) {
    if (activeRival) {
      const rankPrefix = activeRival.isChallenge
        ? `CODE ${activeRival.challengeCode}`
        : `WR #${activeRival.rank || 1}`;
      lbActiveRivalPill.textContent = `[${rankPrefix}] ${activeRival.callsign} · ${(activeRival.lapTimeMs / 1000).toFixed(2)}s`;
    } else {
      lbActiveRivalPill.textContent = 'PB / Dev Ghost Only';
    }
  }

  const rows = (socialState.activeRecords || []).map((rec) => {
    const row = document.createElement('div');
    const isSelected = Boolean(
      activeRival &&
        ((rec.ghostId && activeRival.ghostId === rec.ghostId) ||
          (!rec.ghostId && activeRival.callsign === rec.callsign && activeRival.rank === rec.rank))
    );
    row.className = `lb-row${isSelected ? ' active-rival' : ''}`;

    const rankSpan = document.createElement('span');
    rankSpan.className = `lb-rank${rec.rank <= 3 ? ` r${rec.rank}` : ''}`;
    rankSpan.textContent = `#${rec.rank}`;

    const pilotSpan = document.createElement('span');
    pilotSpan.className = 'lb-pilot';
    pilotSpan.textContent = `${rec.callsign}${rec.isSeed ? ' ★' : ''}`;

    const skiffDef = getSkiffById(rec.skiffId);
    const livDef = LIVERIES.find((l) => l.id === rec.liveryId) || LIVERIES[0];
    const rigBadge = document.createElement('span');
    rigBadge.className = 'lb-rig-badge';
    const dot = document.createElement('span');
    dot.className = 'lb-rig-dot';
    dot.style.background = livDef.swatch;
    const rigTxt = document.createElement('span');
    rigTxt.textContent = `${skiffDef.short} · ${livDef.short.split(' ')[0]}`;
    rigBadge.append(dot, rigTxt);

    const timeSpan = document.createElement('span');
    timeSpan.className = 'lb-time';
    timeSpan.textContent = `${(rec.lapTimeMs / 1000).toFixed(2)}s`;

    const ghostBtn = document.createElement('button');
    ghostBtn.type = 'button';
    ghostBtn.className = 'lb-ghost-btn';
    ghostBtn.setAttribute('aria-pressed', String(isSelected));
    ghostBtn.textContent = isSelected ? 'RACING ★' : 'RACE GHOST';
    ghostBtn.addEventListener('click', async () => {
      sound.unlock();
      sound.playButtonChime(isSelected ? 480 : 720);
      if (isSelected) await selectRivalGhost(null, false);
      else await selectRivalGhost(rec, true);
    });

    row.append(rankSpan, pilotSpan, rigBadge, timeSpan, ghostBtn);
    return row;
  });

  lbRecordsList.replaceChildren(...rows);
}

async function triggerLoadChallengeCode(rawCode) {
  if (challengeCodeStatus) challengeCodeStatus.textContent = 'Loading challenge ghost...';
  const res = await loadChallengeByCode(rawCode);
  if (!res.ok) {
    if (challengeCodeStatus) {
      challengeCodeStatus.style.color = '#fca5a5';
      challengeCodeStatus.textContent = res.error || 'Code not found';
    }
    sound.playButtonChime(240);
    return;
  }
  const ch = res.challenge;
  if (challengeCodeStatus) {
    challengeCodeStatus.style.color = '#a7f3d0';
    challengeCodeStatus.textContent = `Loaded [${ch.challengeCode}] ${ch.callsign} (${(ch.lapTimeMs / 1000).toFixed(2)}s)!`;
  }
  sound.playButtonChime(780);
}

// Copy-Button Pattern delegated to src/ui.js
initClipboardHandlers();

btnToggleKeypad?.addEventListener('click', () => {
  sound.unlock();
  if (socialState.keypadOpen && socialState.keypadTarget === 'callsign') closeVirtualKeypad();
  else openVirtualKeypad('callsign');
});
btnCloseKeypad?.addEventListener('click', () => {
  sound.unlock();
  applyVirtualKeypadConfirm();
});
keypadTextInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    applyVirtualKeypadConfirm();
  }
});
btnLbRefresh?.addEventListener('click', () => {
  sound.unlock();
  fetchTrackLeaderboard(true);
});
btnChallengeKeypad?.addEventListener('click', () => {
  sound.unlock();
  if (socialState.keypadOpen && socialState.keypadTarget === 'challenge') closeVirtualKeypad();
  else openVirtualKeypad('challenge');
});
btnLoadChallenge?.addEventListener('click', () => {
  sound.unlock();
  triggerLoadChallengeCode(challengeCodeInput?.value || '');
});
challengeCodeInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    triggerLoadChallengeCode(challengeCodeInput.value);
  }
});
btnShowLargeCode?.addEventListener('click', () => {
  sound.unlock();
  const enlarged = resultChallengeCode?.classList.toggle('large');
  if (btnShowLargeCode) btnShowLargeCode.textContent = enlarged ? 'Standard Size' : 'Show Large';
});
btnCopyChallengeLink?.addEventListener('click', async () => {
  sound.unlock();
  const code = (resultChallengeCode?.textContent || socialState.lastChallengeCode || '').trim();
  if (!code || code === '------') return;
  const shareUrl = `${window.location.origin}/?challenge=${encodeURIComponent(code)}`;
  let ok = false;
  try {
    await navigator.clipboard.writeText(shareUrl);
    ok = true;
  } catch {
    ok = legacyCopyText(shareUrl);
  }
  reportCopyFeedback(btnCopyChallengeLink, ok);
  if (ok) showLaunchToast('Copied to clipboard!');
});

function getStageVariantSubtitle(stageIdx = gpState.stageIndex) {
  const base = STAGES[stageIdx];
  const { isReverse, isMirror, isNightStorm } = getActiveTrackVariantFlags();
  const dirLabel = isMirror && isReverse ? 'Mirror R-Circuit' : isReverse ? 'R-Circuit' : 'Forward';
  const wLabel = isNightStorm ? NIGHT_STORM_VARIANTS[base.theme].variantTitle : 'Day/Twilight';
  return `${dirLabel} · ${wLabel}`;
}

function renderShardAndBadgesPanel() {
  if (!shardBadgeBanner) return;
  const vKey = getTTVariantKey(gpState.stageIndex, getActiveTrackVariantFlags().isReverse);
  const ttRec = saveData.ttRecords?.[vKey];
  const ttInfo = ttRec
    ? `TT Best (${STAGES[gpState.stageIndex].short}${getActiveTrackVariantFlags().isReverse ? ' R' : ''}): <strong>${ttRec.bestTime.toFixed(2)}s</strong> (${ttRec.medal})`
    : `TT Target (${STAGES[gpState.stageIndex].short}${getActiveTrackVariantFlags().isReverse ? ' R' : ''}): Beat Sovereign Dev Ghost`;
  const badgeHtml = MASTERY_BADGES.map((b) => {
    const earned = (saveData.badges || []).includes(b.id);
    return `<span class="badge-pill${earned ? ' earned' : ''}" title="${b.name}: ${b.desc}">${b.icon} ${b.name}</span>`;
  }).join('');
  shardBadgeBanner.innerHTML = `
    <div>
      <span class="shard-count">☀ ${saveData.solarShards || 0} Solar Shards</span>
      <span style="margin-left:10px;color:#cbd5e1;">${ttInfo}</span>
    </div>
    <div class="badge-pills">${badgeHtml}</div>
  `;
  if (workshopShardReadout) {
    workshopShardReadout.textContent = `☀ ${saveData.solarShards || 0} Shards`;
  }
}

function checkArtisanBadge() {
  const hasCustomPart = (saveData.unlockedParts || []).some((id) => !id.endsWith('_std'));
  const hasCustomLivery = (saveData.unlockedLiveries || []).some((id) => id !== 'vanguard');
  if (hasCustomPart && hasCustomLivery) {
    awardMasteryBadge('artisan');
  }
}

function renderWorkshopUI() {
  if (!workshopTelemetryBars || !workshopPartsGrid || !workshopLiveryRow) return;
  const stats = getComputedPlayerStats(saveData.selectedSkiff);
  const barSpecs = [
    { label: 'TOP SPEED', pct: stats.bars.topSpeed },
    { label: 'ACCELERATION', pct: stats.bars.accel },
    { label: 'DRIFT HANDLING', pct: stats.bars.drift },
    { label: 'GLIDER LIFT', pct: stats.bars.lift },
  ];
  workshopTelemetryBars.innerHTML = barSpecs
    .map(
      (b) => `
      <div class="stat-meter">
        <div class="stat-meter-top"><span>${b.label}</span><span>${b.pct}%</span></div>
        <div class="stat-meter-track"><div class="stat-meter-fill" style="width:${b.pct}%;"></div></div>
      </div>`
    )
    .join('');

  workshopPartsGrid.innerHTML = '';
  const slotTitles = { core: 'Thruster Core', fins: 'Stabilizer Fins', wings: 'Glider Wing Array' };
  for (const slot of ['core', 'fins', 'wings']) {
    const col = document.createElement('div');
    col.className = 'part-slot-col';
    const heading = document.createElement('div');
    heading.className = 'part-slot-title';
    heading.textContent = slotTitles[slot];
    col.appendChild(heading);

    for (const part of SKIFF_PARTS[slot]) {
      const owned = gpState.debugUnlockAll || (saveData.unlockedParts || []).includes(part.id);
      const equipped = saveData.equippedParts?.[slot] === part.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `part-item-btn${equipped ? ' equipped' : ''}`;
      btn.setAttribute('aria-pressed', String(equipped));
      btn.title = part.desc;
      const tag = equipped ? 'EQUIPPED' : owned ? 'EQUIP' : `☀ ${part.cost}`;
      btn.innerHTML = `<span>${part.short}</span><span class="part-cost-tag">${tag}</span>`;
      btn.addEventListener('click', () => {
        sound.unlock();
        if (!owned) {
          if ((saveData.solarShards || 0) < part.cost) {
            sound.playButtonChime(240);
            return;
          }
          saveData.solarShards -= part.cost;
          if (!saveData.unlockedParts.includes(part.id)) saveData.unlockedParts.push(part.id);
          checkArtisanBadge();
        }
        saveData.equippedParts[slot] = part.id;
        persistSaveData();
        if (racers[0]) racers[0].def = getActivePilotDefs(saveData.selectedSkiff)[0];
        applyPlayerSkiffStyle(getSelectedSkiff());
        sound.playButtonChime(660);
        renderWorkshopUI();
        renderShardAndBadgesPanel();
        renderCupTrophyBanner();
      });
      col.appendChild(btn);
    }
    workshopPartsGrid.appendChild(col);
  }

  workshopLiveryRow.innerHTML = '';
  for (const liv of LIVERIES) {
    const owned = gpState.debugUnlockAll || (saveData.unlockedLiveries || []).includes(liv.id);
    const equipped = saveData.selectedLivery === liv.id;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `livery-btn${equipped ? ' equipped' : ''}`;
    btn.setAttribute('aria-pressed', String(equipped));
    const tag = equipped ? 'ACTIVE' : owned ? 'APPLY' : `☀ ${liv.cost}`;
    btn.innerHTML = `
      <span class="livery-swatch-bar" style="background:${liv.swatch};"></span>
      <div>${liv.short}</div>
      <div class="part-cost-tag" style="margin-top:2px;">${tag}</div>
    `;
    btn.addEventListener('click', () => {
      sound.unlock();
      if (!owned) {
        if ((saveData.solarShards || 0) < liv.cost) {
          sound.playButtonChime(240);
          return;
        }
        saveData.solarShards -= liv.cost;
        if (!saveData.unlockedLiveries.includes(liv.id)) saveData.unlockedLiveries.push(liv.id);
        checkArtisanBadge();
      }
      saveData.selectedLivery = liv.id;
      persistSaveData();
      if (racers[0]) racers[0].def = getActivePilotDefs(saveData.selectedSkiff)[0];
      applyPlayerSkiffStyle(getSelectedSkiff());
      sound.playButtonChime(740);
      renderWorkshopUI();
      renderShardAndBadgesPanel();
      renderCupTrophyBanner();
    });
    workshopLiveryRow.appendChild(btn);
  }
}

function renderCupTrophyBanner() {
  const skiffName = getSelectedSkiff().fullTitle;
  const livName = getSelectedLivery().short;
  const clsObj = CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc'];
  const classTrophy = saveData.cupTrophiesByClass?.[clsObj.id] || saveData.bestCupTrophy || 'None';
  if (cupTrophyBanner) {
    cupTrophyBanner.innerHTML = `
      <span>🏆 ${clsObj.label} Trophy: <strong>${classTrophy}</strong> (Best: ${saveData.bestCupPoints} pts · ${saveData.cupsCompleted} Cups)</span>
      <span>Skiff: <strong>${skiffName}</strong> · Livery: <strong>${livName}</strong></span>
    `;
  }
  renderShardAndBadgesPanel();
}

function renderSkiffSelector() {
  if (!skiffSelectorContainer) return;
  skiffSelectorContainer.innerHTML = '';
  PLAYABLE_SKIFFS.forEach((sk) => {
    const unlocked = isSkiffUnlocked(sk.id);
    const selected = saveData.selectedSkiff === sk.id;
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `skiff-card${selected ? ' selected' : ''}`;
    card.disabled = !unlocked;
    card.setAttribute('aria-pressed', String(selected));
    card.innerHTML = `
      <div class="skiff-title">
        <span class="skiff-swatch" style="background:${sk.hex};"></span>
        <span>${sk.name}</span>
      </div>
      <div class="skiff-role">${unlocked ? sk.role : `🔒 ${sk.unlockHint}`}</div>
      <div class="skiff-bars">${sk.bars}</div>
    `;
    card.addEventListener('click', () => {
      if (!unlocked) return;
      sound.unlock();
      rebuildRacersForSkiff(sk.id);
      renderSkiffSelector();
      renderWorkshopUI();
      renderCupTrophyBanner();
    });
    skiffSelectorContainer.appendChild(card);
  });
}

function refreshVariantControlsUI() {
  const cls = CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc'];
  class150Btn?.setAttribute('aria-pressed', String(gpState.cupClass === '150cc'));
  class200Btn?.setAttribute('aria-pressed', String(gpState.cupClass === '200cc'));
  classMirrorBtn?.setAttribute('aria-pressed', String(gpState.cupClass === '200cc_mirror'));

  const { isReverse, isNightStorm } = getActiveTrackVariantFlags();
  const lockRev = Boolean(cls.forceReverse) || gpState.mode === 'cup';
  if (dirFwdBtn && dirRevBtn) {
    dirFwdBtn.disabled = lockRev;
    dirRevBtn.disabled = lockRev;
    dirFwdBtn.setAttribute('aria-pressed', String(!isReverse));
    dirRevBtn.setAttribute('aria-pressed', String(isReverse));
  }
  if (weatherDayBtn && weatherStormBtn) {
    weatherDayBtn.setAttribute('aria-pressed', String(!isNightStorm));
    weatherStormBtn.setAttribute('aria-pressed', String(isNightStorm));
    const stTheme = STAGES[gpState.stageIndex].theme;
    const stormTitle = NIGHT_STORM_VARIANTS[stTheme]?.variantTitle || 'Night / Storm';
    weatherStormBtn.textContent = stormTitle;
    if (weatherVariantLabel) {
      weatherVariantLabel.textContent = `Atmosphere (${STAGES[gpState.stageIndex].short}: ${isNightStorm ? stormTitle : 'Day/Twilight'})`;
    }
  }

  const sub = getStageVariantSubtitle(gpState.stageIndex);
  if (playDesktopBtn) {
    if (gpState.mode === 'cup') {
      playDesktopBtn.textContent = `Start ${cls.label} 5-Stage Cup`;
    } else if (gpState.mode === 'timeTrial') {
      playDesktopBtn.textContent = `Start Time Trial: ${STAGES[gpState.stageIndex].short} (${sub})`;
    } else {
      playDesktopBtn.textContent = `Race Stage ${gpState.stageIndex + 1}: ${STAGES[gpState.stageIndex].short} (${sub})`;
    }
  }
  renderShardAndBadgesPanel();
}

function setCupClass(classId) {
  if (!CUP_CLASSES[classId]) return;
  gpState.cupClass = classId;
  saveData.cupClass = classId;
  const cls = CUP_CLASSES[classId];
  if (cls.forceReverse) gpState.isReverse = true;
  gpState.weatherMode = cls.defaultWeather;
  persistSaveData();
  refreshVariantControlsUI();
  renderCupTrophyBanner();
  fetchTrackLeaderboard();
  markAllHangarConsolesDirty();
  syncOverlayVisibility();
}

function setTrackDirection(isRev) {
  gpState.isReverse = Boolean(isRev);
  refreshVariantControlsUI();
  fetchTrackLeaderboard();
  markAllHangarConsolesDirty();
  syncOverlayVisibility();
}

function setWeatherMode(wMode) {
  gpState.weatherMode = wMode === 'nightStorm' ? 'nightStorm' : 'day';
  refreshVariantControlsUI();
  fetchTrackLeaderboard();
  markAllHangarConsolesDirty();
  syncOverlayVisibility();
}

function setRaceMode(mode) {
  gpState.mode = mode === 'single' ? 'single' : mode === 'timeTrial' ? 'timeTrial' : 'cup';
  modeCupBtn?.setAttribute('aria-pressed', String(gpState.mode === 'cup'));
  modeSingleBtn?.setAttribute('aria-pressed', String(gpState.mode === 'single'));
  modeTTBtn?.setAttribute('aria-pressed', String(gpState.mode === 'timeTrial'));
  refreshVariantControlsUI();
  renderStageButtons();
  fetchTrackLeaderboard();
  markAllHangarConsolesDirty();
  syncOverlayVisibility();
}

function renderStageButtons() {
  if (!stageBtnContainer) return;
  stageBtnContainer.innerHTML = '';
  const activeRev = getActiveTrackVariantFlags().isReverse;
  STAGES.forEach((st, idx) => {
    const unlocked = gpState.debugUnlockAll || idx <= gpState.unlockedStage;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `stage-btn${idx === gpState.stageIndex ? ' selected' : ''}`;
    btn.disabled = gpState.mode === 'cup' ? idx !== 0 && !unlocked : !unlocked;
    const wonStar = saveData.stagesWon.includes(idx) ? '★ ' : '';
    const ttRec = saveData.ttRecords?.[getTTVariantKey(idx, activeRev)];
    const medalTag =
      ttRec?.medal === 'Gold'
        ? ' 🥇'
        : ttRec?.medal === 'Silver'
        ? ' 🥈'
        : ttRec?.medal === 'Bronze'
        ? ' 🥉'
        : '';
    btn.innerHTML = `${wonStar}Stage ${idx + 1}${medalTag}<span>${st.short}</span>`;
    btn.addEventListener('click', () => {
      sound.unlock();
      if (gpState.mode === 'cup') {
        gpState.mode = 'single';
      }
      gpState.stageIndex = idx;
      disposePodiumGroup();
      buildStageEnvironment(idx);
      placeRacersOnGrid();
      domStageName.textContent = `Stage ${idx + 1}: ${st.name} (${getStageVariantSubtitle(idx)})`;
      setRaceMode(gpState.mode === 'timeTrial' ? 'timeTrial' : 'single');
    });
    stageBtnContainer.appendChild(btn);
  });
}

function setControlMode(mode) {
  gpState.controlMode = mode === 'arcade' ? 'arcade' : 'tactile';
  saveData.controlMode = gpState.controlMode;
  persistSaveData();
  const isTactile = gpState.controlMode === 'tactile';
  ctrlTactileBtn?.setAttribute('aria-pressed', String(isTactile));
  ctrlArcadeBtn?.setAttribute('aria-pressed', String(!isTactile));
  if (btnCtrlMode) btnCtrlMode.textContent = isTactile ? 'Mode: Tactile VR' : 'Mode: Arcade Stick';
  if (gpState.phase === 'racing') {
    showBanner(isTactile ? 'TACTILE VR COCKPIT MODE' : 'ARCADE THUMBSTICK MODE', 1.15);
  }
}

function triggerAdinkraHorn() {
  if (!player) return;
  sound.playAdinkraHorn();
  haptics.pulse('both', 0.42, 110, true);
  spawnShockwave(player.pos, 0xf5c542, 7.0);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    _v4.set(Math.cos(a) * 14, 2.2, Math.sin(a) * 14);
    spawnSpark(player.pos, _v4, i % 2 === 0 ? 0xf5c542 : 0x38bdf8, 0.35, 1.1, 4);
  }
  if (gpState.phase === 'racing') {
    showBanner('ADINKRA PULSE HORN!', 0.85);
  }
}

function setAudioOutputMode(mode) {
  const m = mode === 'speakers' ? 'speakers' : 'headphones';
  saveData.audioOutputMode = m;
  persistSaveData();
  sound.setOutputMode(m);
  const isHp = m === 'headphones';
  outHeadphonesBtn?.setAttribute('aria-pressed', String(isHp));
  outSpeakersBtn?.setAttribute('aria-pressed', String(!isHp));
  if (btnAudioOutput) btnAudioOutput.textContent = isHp ? 'Out: Headphones' : 'Out: Speakers';
}

function startGrandPrixCup() {
  gpState.mode = 'cup';
  gpState.cupPoints = {};
  gpState.cupLastDelta = {};
  gpState.newlyUnlockedSkiffs = [];
  gpState.newlyUnlockedBadges = [];
  for (const r of racers) {
    gpState.cupPoints[r.def.id] = 0;
    gpState.cupLastDelta[r.def.id] = 0;
  }
  startStageRace(0);
}

function startStageRace(stageIndex) {
  sound.unlock();
  cleanupTutorial();
  disposePodiumGroup();
  stageGroup.visible = true;
  leaveHangarBay();
  togglePauseMenu(false);
  sound.setPaused(false);
  sound.stopRaceMusic(0.06);
  cupHoloBoard.visible = false;
  toggleVRSocialTerminal(false);
  gpState.stageIndex = stageIndex;
  mouseLook.yaw = 0;
  mouseLook.pitch = 0;
  gpState.xrCalibrated = false;
  gpState.raceShardsEarned = 0;
  gpState.playerSpinCount = 0;
  gpState.aerialLandings = 0;
  gpState.newlyUnlockedBadges = [];
  if (racers[0]?.def?.id !== saveData.selectedSkiff) {
    rebuildRacersForSkiff(saveData.selectedSkiff);
  } else if (racers[0]) {
    racers[0].def = getActivePilotDefs(saveData.selectedSkiff)[0];
  }
  applyPlayerSkiffStyle(getSelectedSkiff());

  buildStageEnvironment(stageIndex);
  placeRacersOnGrid();
  renderStageButtons();

  titleOverlay?.classList.add('hidden');
  resultModal?.classList.add('hidden');
  const cls = CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc'];
  const modeTag =
    gpState.mode === 'cup'
      ? ` · ${cls.short} CUP`
      : gpState.mode === 'timeTrial'
      ? ' · TIME TRIAL'
      : ` · ${cls.short}`;
  if (domStageName) {
    domStageName.textContent = `Stage ${stageIndex + 1}/5: ${STAGES[stageIndex].name} (${getStageVariantSubtitle(stageIndex)})${modeTag}`;
  }

  gpState.phase = 'countdown';
  gpState.countdown = 3.2;
  gpState.lastBeepWhole = 4;
  gpState.raceClock = 0;
  syncOverlayVisibility();
}

function launchSelectedFromHangar() {
  if (gpState.mode === 'cup') startGrandPrixCup();
  else startStageRace(gpState.stageIndex);
}

function launchTutorialWithFade() {
  if (isTransitioning()) return;
  sound.unlock();
  togglePauseMenu(false);
  triggerFadeTransition(() => {
    leaveHangarBay();
    sound.stopRaceMusic(0.12);
    disposePodiumGroup();
    stageGroup.visible = true;
    cupHoloBoard.visible = false;
    resultModal?.classList.add('hidden');
    if (racers[0]) racers[0].def = getActivePilotDefs(saveData.selectedSkiff)[0];
    applyPlayerSkiffStyle(getSelectedSkiff());
    mouseLook.yaw = 0;
    mouseLook.pitch = 0;
    gpState.xrCalibrated = false;
    startTutorialFlightCheck(placeRacersOnGrid, player);
    if (domStageName) domStageName.textContent = 'Neo-Meroë Proving Ground · 60s Flight Check';
    syncOverlayVisibility();
  }, 0.4);
}

function returnToHangar() {
  if (isTransitioning()) return;
  sound.unlock();
  togglePauseMenu(false);
  if (gpState.phase === 'hangar') return;
  triggerFadeTransition(() => {
    cleanupTutorial();
    disposePodiumGroup();
    stageGroup.visible = false;
    cupHoloBoard.visible = false;
    resultModal?.classList.add('hidden');
    if (centerAnnounce) centerAnnounce.textContent = '';
    if (btnRetryStage) btnRetryStage.textContent = 'Retry Stage';
    sound.setPaused(false);
    sound.stopRaceMusic(0.16);
    enterHangarBay();
    syncOverlayVisibility();
  }, 0.4);
}

function returnToMenu() {
  returnToHangar();
}

// ---------------------------------------------------------------------------
// Tactile Open Cockpit & Wrist-Cannon Controller Loop
// ---------------------------------------------------------------------------
const tactileState = {
  yokeAngle: 0,
  yokePitch: 0,
  yokeGrabL: false,
  yokeGrabR: false,
  grabRef: {
    left: { startRoll: 0, startYokeAngle: 0 },
    right: { startRoll: 0, startYokeAngle: 0 },
  },
  throttleValue: 0,
  throttleGrabbed: false,
  lastThrottleDetent: 0,
  aimHand: null,
  aimDir: new THREE.Vector3(0, 0, -1),
  aimOrigin: new THREE.Vector3(),
  isRearAim: false,
  lockedRival: null,
  lockedHazard: null,
  lockStrength: 0,
  prevLockId: null,
  aimTriggerLatch: false,
  prevGrip: { left: false, right: false },
  prevB: false,
  prevY: false,
  yHoldTimer: 0,
  yHoldTriggered: false,
  capacitorGrabHand: null,
  ventGrabHand: null,
  ventStartY: 0,
  ventPullDist: 0,
  ventTriggeredThisPull: false,
  rigAdjustMode: null,
  rigAdjustHand: null,
  rigAdjustStartPos: new THREE.Vector3(),
  rigAdjustStartY: 0,
  rigAdjustStartZ: 0,
  pivotHand: null,
  pivotStartRoll: 0,
  pivotStartAngle: 0,
};
const _tV1 = new THREE.Vector3();
const _tV2 = new THREE.Vector3();
const _tV3 = new THREE.Vector3();
const _tV4 = new THREE.Vector3();
const _tM4 = new THREE.Matrix4();
const _tInvBody = new THREE.Matrix4();
const _tQ1 = new THREE.Quaternion();
const _tQ2 = new THREE.Quaternion();
const _slotsByHand = { left: null, right: null };
const _handInfo = {
  left: { slot: null, grip: false, trigger: 0, pos: new THREE.Vector3(), roll: 0, pointing: false },
  right: { slot: null, grip: false, trigger: 0, pos: new THREE.Vector3(), roll: 0, pointing: false },
};

function releaseTactileGrabs(dt) {
  tactileState.yokeGrabL = false;
  tactileState.yokeGrabR = false;
  tactileState.throttleGrabbed = false;
  tactileState.capacitorGrabHand = null;
  tactileState.ventGrabHand = null;
  tactileState.ventPullDist = 0;
  tactileState.rigAdjustMode = null;
  tactileState.rigAdjustHand = null;
  tactileState.pivotHand = null;
  tactileState.aimHand = null;
  tactileState.lockedRival = null;
  tactileState.lockedHazard = null;
  tactileState.lockStrength = 0;
  tactileState.prevLockId = null;
  wristReticleGroup.visible = false;
  for (const slot of xrControllers) {
    if (slot.gauntlet.userData.cannonGroup) slot.gauntlet.userData.cannonGroup.visible = false;
    if (slot.gauntlet.userData.heldCapacitorMesh) slot.gauntlet.userData.heldCapacitorMesh.visible = false;
    slot.gauntlet.position.lerp(_tV4.set(0, 0, 0), clamp(dt * 16, 0, 1));
    slot.gauntlet.quaternion.slerp(_tQ2.identity(), clamp(dt * 16, 0, 1));
  }
}

const WEAPON_PIP_HEX = {
  orb: 0x10b981,
  spear: 0xef4444,
  flare: 0xf97316,
  aegis: 0xf5c542,
  emp: 0xc084fc,
};

function updateSingleGauntletDiegeticHUD(gauntlet, handName, nowMs, threatActive, threatRelYaw, threatUrgent) {
  const gUd = gauntlet?.userData;
  if (!gUd?.ammoPips) return;

  if (gUd.heldCapacitorMesh) {
    gUd.heldCapacitorMesh.visible = tactileState.capacitorGrabHand === handName;
    if (gUd.heldCapacitorMesh.visible) {
      gUd.heldCapacitorMesh.rotation.y = nowMs * 0.006;
    }
  }

  const pulseGold = Math.sin(nowMs * 0.016) > 0 ? 0xfef08a : 0xf5c542;
  let litCount = 0;
  let pipColor = 0x1e293b;

  if (player) {
    if (player.weaponOvercharged && player.item) {
      litCount = 3;
      pipColor = pulseGold;
    } else if (gpState.mode === 'timeTrial') {
      litCount = clamp(player.ttFlaresLeft || 0, 0, 3);
      pipColor = 0xf97316;
    } else if (player.rouletteTimer > 0) {
      litCount = 1;
      pipColor = 0x38bdf8;
    } else if (player.item) {
      litCount = 3;
      pipColor = WEAPON_PIP_HEX[player.item] || 0x38bdf8;
    }
  }

  const scanSlot = player?.rouletteTimer > 0 ? Math.floor(nowMs * 0.015) % 3 : -1;
  for (let i = 0; i < gUd.ammoPips.length; i++) {
    const isLit = scanSlot >= 0 ? i === scanSlot : i < litCount;
    gUd.ammoPips[i].mat.color.setHex(isLit ? pipColor : 0x1e293b);
  }
  if (gUd.emitterCoreMat) {
    gUd.emitterCoreMat.color.setHex(
      player?.weaponOvercharged ? pulseGold : WEAPON_PIP_HEX[player?.item] || 0x38bdf8
    );
  }

  if (gUd.threatArcPivot && gUd.threatArcMat) {
    gUd.threatArcPivot.visible = threatActive;
    if (threatActive) {
      gUd.threatArcPivot.rotation.y = threatRelYaw;
      gUd.threatArcMat.color.setHex(threatUrgent ? 0xef4444 : 0xf59e0b);
      gUd.threatArcMat.opacity = threatUrgent
        ? 0.65 + Math.abs(Math.sin(nowMs * 0.018)) * 0.35
        : 0.68;
    }
  }
}

function updateCockpitDiegeticGearAndGauntlets(dt, nowMs) {
  if (!playerSkiffBody || !player) return;
  const ud = playerSkiffBody.userData;

  // Detect nearest incoming Homing Sun-Spear (< 52m) or close tailing rival (< 13m)
  let threatActive = false;
  let threatUrgent = false;
  let threatRelYaw = 0;
  let bestThreatDist = 52;

  if (gpState.phase === 'racing' || gpState.phase === 'tutorial') {
    for (const pr of activeProjectiles) {
      if (pr.kind === 'spear' && pr.target === player) {
        const d = pr.mesh.position.distanceTo(player.pos);
        if (d < bestThreatDist) {
          bestThreatDist = d;
          threatActive = true;
          threatUrgent = true;
          const worldBearing = Math.atan2(
            pr.mesh.position.x - player.pos.x,
            pr.mesh.position.z - player.pos.z
          );
          threatRelYaw = shortestAngleDiff(player.heading, worldBearing);
        }
      }
    }
    if (!threatActive && gpState.mode !== 'timeTrial') {
      let bestRivalDist = 13.0;
      for (const r of racers) {
        if (r.def.isPlayer || r.finished) continue;
        const d = r.pos.distanceTo(player.pos);
        if (d < bestRivalDist) {
          bestRivalDist = d;
          threatActive = true;
          threatUrgent = false;
          const worldBearing = Math.atan2(r.pos.x - player.pos.x, r.pos.z - player.pos.z);
          threatRelYaw = shortestAngleDiff(player.heading, worldBearing);
        }
      }
    }
  }

  // Update shoulder Solar Capacitor Docks & Overhead Emergency Vent Pull-Cord
  const canOvercharge = Boolean(
    player.item &&
      player.rouletteTimer <= 0 &&
      !player.weaponOvercharged &&
      !tactileState.capacitorGrabHand
  );
  if (ud.capacitorDocks) {
    for (const dock of ud.capacitorDocks) {
      dock.coreMesh.visible = canOvercharge;
      if (canOvercharge) {
        dock.coreMesh.rotation.y = nowMs * 0.004;
      }
    }
  }
  if (ud.ventPullHandle && ud.ventCableMesh && ud.ventHandleMat) {
    if (!tactileState.ventGrabHand) {
      tactileState.ventPullDist = lerp(tactileState.ventPullDist, 0, clamp(dt * 14, 0, 1));
    }
    const ext = 0.085 + tactileState.ventPullDist;
    ud.ventCableMesh.scale.y = ext;
    ud.ventPullHandle.position.y = -ext;
    const ventReady = (player.ventCooldown || 0) <= 0;
    if (!ventReady) {
      ud.ventHandleMat.color.setHex(0x475569);
      ud.ventHandleMat.emissive.setHex(0x1e293b);
      ud.ventHandleMat.emissiveIntensity = 0.25;
    } else if (threatUrgent) {
      const flash = Math.sin(nowMs * 0.022) > 0;
      ud.ventHandleMat.color.setHex(flash ? 0xfef08a : 0xef4444);
      ud.ventHandleMat.emissive.setHex(0xdc2626);
      ud.ventHandleMat.emissiveIntensity = flash ? 1.35 : 0.7;
    } else {
      ud.ventHandleMat.color.setHex(0xf97316);
      ud.ventHandleMat.emissive.setHex(0xea580c);
      ud.ventHandleMat.emissiveIntensity = 0.72;
    }
  }

  for (const slot of xrControllers) {
    const hName = slot.inputSource?.handedness || slot.handedness;
    updateSingleGauntletDiegeticHUD(
      slot.gauntlet,
      hName,
      nowMs,
      threatActive,
      threatRelYaw,
      threatUrgent
    );
  }
  if (desktopGauntletL) {
    updateSingleGauntletDiegeticHUD(
      desktopGauntletL,
      'left',
      nowMs,
      threatActive,
      threatRelYaw,
      threatUrgent
    );
  }
  if (desktopGauntletR) {
    updateSingleGauntletDiegeticHUD(
      desktopGauntletR,
      'right',
      nowMs,
      threatActive,
      threatRelYaw,
      threatUrgent
    );
  }
}

function snapGauntletToAnchor(slot, anchorObj) {
  anchorObj.getWorldPosition(_tV1);
  anchorObj.getWorldQuaternion(_tQ1);
  _tM4.copy(slot.ctrl.matrixWorld).invert();
  _tV1.applyMatrix4(_tM4);
  _tQ2.setFromRotationMatrix(_tM4).multiply(_tQ1);
  slot.gauntlet.position.copy(_tV1);
  slot.gauntlet.quaternion.copy(_tQ2);
}

function updateCockpitPanelLaser(planeObj, panelGroup, buttons, stateObj, onHoverDirty, onClickFn, ptrHand, ptrInfo) {
  if (!ptrInfo?.slot) return;
  ptrInfo.slot.ctrl.getWorldPosition(_tV1);
  ptrInfo.slot.ctrl.getWorldQuaternion(_tQ1);
  _tV2.set(0, 0, -1).applyQuaternion(_tQ1).normalize();
  _vrRaycaster.set(_tV1, _tV2);
  const hits = intersectVrObject(planeObj);
  if (hits.length > 0 && hits[0].uv) {
    const hit = hits[0];
    vrMenuLaser.visible = true;
    vrMenuLaser.position.copy(_tV1);
    vrMenuLaser.quaternion.copy(_tQ1);
    vrMenuLaser.scale.z = Math.max(0.1, hit.distance);
    vrMenuDot.visible = true;
    vrMenuDot.position.copy(hit.point).addScaledVector(_tV2, -0.008);
    vrMenuDot.quaternion.copy(panelGroup.getWorldQuaternion(_tQ2));

    const cx = hit.uv.x * 1024;
    const cy = (1 - hit.uv.y) * 680;
    let nextHover = null;
    for (const b of buttons) {
      if (cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h) {
        nextHover = b.id;
        break;
      }
    }
    if (nextHover !== stateObj.hoveredId) {
      stateObj.hoveredId = nextHover;
      onHoverDirty();
    }
    const trigDown = ptrInfo.trigger > 0.65;
    if (trigDown && !stateObj.triggerLatch) {
      stateObj.triggerLatch = true;
      if (onClickFn(cx, cy)) {
        haptics.pulse(ptrHand, 0.35, 35, true);
      }
    } else if (!trigDown) {
      stateObj.triggerLatch = false;
    }
  } else {
    vrMenuLaser.visible = true;
    vrMenuLaser.position.copy(_tV1);
    vrMenuLaser.quaternion.copy(_tQ1);
    vrMenuLaser.scale.z = 2.2;
    vrMenuDot.visible = false;
    if (stateObj.hoveredId !== null) {
      stateObj.hoveredId = null;
      onHoverDirty();
    }
    if (ptrInfo.trigger <= 0.65) stateObj.triggerLatch = false;
  }
}

function updateTactileCockpit(dt, nowMs, rawInputs) {
  if (!playerSkiffBody) return;
  const ud = playerSkiffBody.userData;
  const session = renderer.xr.getSession?.();
  const inXR = Boolean(renderer.xr.isPresenting && session);

  cockpitRig.updateMatrixWorld(true);
  playerSkiffBody.updateMatrixWorld(true);
  _tInvBody.copy(playerSkiffBody.matrixWorld).invert();

  for (const btn of ud.consoleButtons) {
    btn.cooldown = Math.max(0, btn.cooldown - dt);
    btn.pressDepth = Math.max(0, btn.pressDepth - dt * 5.5);
    btn.capMesh.position.y = btn.baseY - btn.pressDepth * 0.01;
    if (btn.toggleTab) {
      btn.toggleTab.rotation.z = lerp(
        btn.toggleTab.rotation.z,
        gpState.controlMode === 'tactile' ? -0.45 : 0.45,
        clamp(dt * 12, 0, 1)
      );
    }
  }

  if (!inXR) {
    vrMenuLaser.visible = false;
    vrMenuDot.visible = false;
    if (vrSocialTerminal.visible) renderVRSocialTerminal();
    if (pauseMenuGroup.visible) renderPauseMenu();
    releaseTactileGrabs(dt);
    tactileState.yokeAngle = lerp(tactileState.yokeAngle, rawInputs.steer * 0.785, clamp(dt * 12, 0, 1));
    tactileState.yokePitch = lerp(tactileState.yokePitch, rawInputs.gliderPitch, clamp(dt * 10, 0, 1));
    tactileState.throttleValue = lerp(tactileState.throttleValue, rawInputs.throttle, clamp(dt * 10, 0, 1));
    ud.yokePivot.rotation.z = tactileState.yokeAngle;
    ud.yokePivot.rotation.x = -tactileState.yokePitch * 0.25;
    ud.throttleLeverPivot.rotation.x = lerp(-0.55, 0.55, tactileState.throttleValue);

    if (desktopGauntletL && desktopGauntletR) {
      ud.yokeGripAnchorL.getWorldPosition(_tV1);
      desktopGauntletL.position.copy(_tV1.applyMatrix4(_tInvBody));
      desktopGauntletL.rotation.set(0.18, -0.08, tactileState.yokeAngle + 0.14);
      ud.yokeGripAnchorR.getWorldPosition(_tV2);
      desktopGauntletR.position.copy(_tV2.applyMatrix4(_tInvBody));
      desktopGauntletR.rotation.set(0.18, 0.08, tactileState.yokeAngle - 0.14);
      updateGauntletPose(desktopGauntletL, dt, 0.85, 0);
      updateGauntletPose(desktopGauntletR, dt, 0.85, 0);
    }
    updateCockpitDiegeticGearAndGauntlets(dt, nowMs);
    return;
  }

  _slotsByHand.left = null;
  _slotsByHand.right = null;
  for (const slot of xrControllers) {
    const hand = slot.inputSource?.handedness || slot.handedness;
    if (hand === 'left' || hand === 'right') _slotsByHand[hand] = slot;
  }

  const handInfo = _handInfo;
  for (const hand of HANDS) {
    const info = handInfo[hand];
    info.slot = _slotsByHand[hand];
    info.grip = false;
    info.trigger = 0;
    info.pos.set(0, 0, 0);
    info.roll = 0;
    info.pointing = false;
  }

  for (const hand of HANDS) {
    const info = handInfo[hand];
    const slot = info.slot;
    const gp = slot?.inputSource?.gamepad;
    if (!slot || !gp) continue;
    info.grip = Boolean(gp.buttons[1]?.pressed || (gp.buttons[1]?.value ?? 0) > 0.6);
    info.trigger = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);

    slot.ctrl.getWorldPosition(info.pos).applyMatrix4(_tInvBody);
    slot.ctrl.getWorldQuaternion(_tQ1);
    _tQ2.setFromRotationMatrix(_tInvBody).multiply(_tQ1);
    _tV3.set(1, 0, 0).applyQuaternion(_tQ2);
    info.roll = Math.atan2(_tV3.y, _tV3.x);
  }

  const domHand = saveData.dominantHand === 'left' ? 'left' : 'right';
  const thHand = domHand === 'left' ? 'right' : 'left';
  const thInfo = handInfo[thHand];
  const domInfo = handInfo[domHand];

  if (gpState.controlMode === 'tactile' && !gpState.paused) {
    // A. Ergonomic Grab-to-Adjust Cockpit Rig (Grip + Trigger on glowing cyan Yoke / Throttle adjustment collars)
    if (tactileState.rigAdjustMode) {
      const adjInfo = handInfo[tactileState.rigAdjustHand];
      if (!adjInfo?.grip || adjInfo.trigger < 0.35) {
        tactileState.rigAdjustMode = null;
        tactileState.rigAdjustHand = null;
        persistSaveData();
        sound.playYokeLock(true);
      } else {
        const dy = adjInfo.pos.y - tactileState.rigAdjustStartPos.y;
        const dz = adjInfo.pos.z - tactileState.rigAdjustStartPos.z;
        const lim = PHYSICS_CONFIG.MAX_RIG_OFFSET_M;
        if (tactileState.rigAdjustMode === 'yoke') {
          saveData.yokeOffsetY = clamp(tactileState.rigAdjustStartY + dy, -lim, lim);
          saveData.yokeOffsetZ = clamp(tactileState.rigAdjustStartZ + dz, -lim, lim);
        } else {
          saveData.throttleOffsetY = clamp(tactileState.rigAdjustStartY + dy, -lim, lim);
          saveData.throttleOffsetZ = clamp(tactileState.rigAdjustStartZ + dz, -lim, lim);
        }
        applyCockpitErgonomicOffsets(playerSkiffBody);
      }
    } else {
      ud.yokeAdjustCollar.getWorldPosition(_tV1).applyMatrix4(_tInvBody);
      ud.throttleAdjustCollar.getWorldPosition(_tV2).applyMatrix4(_tInvBody);
      for (const hand of HANDS) {
        const info = handInfo[hand];
        const justGripped = info.grip && !tactileState.prevGrip[hand];
        if (justGripped && info.trigger > 0.5) {
          if (info.pos.distanceTo(_tV1) < 0.17) {
            tactileState.rigAdjustMode = 'yoke';
            tactileState.rigAdjustHand = hand;
            tactileState.rigAdjustStartPos.copy(info.pos);
            tactileState.rigAdjustStartY = saveData.yokeOffsetY || 0;
            tactileState.rigAdjustStartZ = saveData.yokeOffsetZ || 0;
            haptics.pulse(hand, 0.5, 45, true);
            showBanner('ADJUSTING YOKE POSITION — RELEASE TO LOCK', 1.1);
            break;
          }
          if (info.pos.distanceTo(_tV2) < 0.17) {
            tactileState.rigAdjustMode = 'throttle';
            tactileState.rigAdjustHand = hand;
            tactileState.rigAdjustStartPos.copy(info.pos);
            tactileState.rigAdjustStartY = saveData.throttleOffsetY || 0;
            tactileState.rigAdjustStartZ = saveData.throttleOffsetZ || 0;
            haptics.pulse(hand, 0.5, 45, true);
            showBanner('ADJUSTING THROTTLE POSITION — RELEASE TO LOCK', 1.1);
            break;
          }
        }
      }
    }

    // B. Overhead Emergency Vent Pull-Cord (Canopy Chaff Decoy)
    if (tactileState.ventGrabHand) {
      const vInfo = handInfo[tactileState.ventGrabHand];
      if (!vInfo?.grip) {
        tactileState.ventGrabHand = null;
        tactileState.ventTriggeredThisPull = false;
      } else {
        tactileState.ventPullDist = clamp(tactileState.ventStartY - vInfo.pos.y, 0, 0.18);
        if (tactileState.ventPullDist >= 0.085 && !tactileState.ventTriggeredThisPull) {
          tactileState.ventTriggeredThisPull = true;
          triggerEmergencyVent(player);
        }
      }
    } else if (ud.ventPullHandle) {
      ud.ventPullHandle.getWorldPosition(_tV1).applyMatrix4(_tInvBody);
      for (const hand of HANDS) {
        const info = handInfo[hand];
        if (info.grip && !tactileState.prevGrip[hand] && info.pos.distanceTo(_tV1) < 0.22) {
          tactileState.ventGrabHand = hand;
          tactileState.ventStartY = info.pos.y;
          tactileState.ventPullDist = 0;
          tactileState.ventTriggeredThisPull = false;
          haptics.pulse(hand, 0.42, 35, true);
          break;
        }
      }
    }

    // C. Over-the-Shoulder Solar Capacitor Grab -> Slot into Wrist-Cannon / Yoke Hub to Overcharge
    if (tactileState.capacitorGrabHand) {
      const cHand = tactileState.capacitorGrabHand;
      const cInfo = handInfo[cHand];
      const otherHand = cHand === 'left' ? 'right' : 'left';
      const otherInfo = handInfo[otherHand];
      if (!cInfo?.grip || !player?.item) {
        tactileState.capacitorGrabHand = null;
      } else {
        let slotted = false;
        if (otherInfo?.slot && cInfo.pos.distanceTo(otherInfo.pos) < 0.24) {
          slotted = true;
        } else {
          ud.yokePivot.getWorldPosition(_tV1).applyMatrix4(_tInvBody);
          if (cInfo.pos.distanceTo(_tV1) < 0.22) slotted = true;
        }
        if (slotted && player && !player.weaponOvercharged) {
          player.weaponOvercharged = true;
          tactileState.capacitorGrabHand = null;
          sound.playOverchargeSlotted();
          haptics.pulseDoublePop('both', 0.78, 60, 85);
          showBanner('SOLAR CAPACITOR SLOTTED — WEAPON OVERCHARGED (+25%)!', 1.35);
        }
      }
    } else if (
      player?.item &&
      player.rouletteTimer <= 0 &&
      !player.weaponOvercharged &&
      ud.capacitorDocks
    ) {
      for (const hand of HANDS) {
        const info = handInfo[hand];
        if (!info.grip || tactileState.prevGrip[hand]) continue;
        for (const dock of ud.capacitorDocks) {
          dock.group.getWorldPosition(_tV1).applyMatrix4(_tInvBody);
          if (info.pos.distanceTo(_tV1) < 0.25) {
            tactileState.capacitorGrabHand = hand;
            sound.playOverchargeGrab();
            haptics.pulse(hand, 0.52, 45, true);
            showBanner('CAPACITOR GRABBED — SLOT INTO WRIST CANNON!', 1.15);
            break;
          }
        }
        if (tactileState.capacitorGrabHand) break;
      }
    }

    ud.throttleGripAnchor.getWorldPosition(_tV1).applyMatrix4(_tInvBody);
    ud.yokeGripAnchorL.getWorldPosition(_tV2).applyMatrix4(_tInvBody);
    ud.yokeGripAnchorR.getWorldPosition(_tV3).applyMatrix4(_tInvBody);

    const isHandBusySpecial = (h) =>
      tactileState.rigAdjustHand === h ||
      tactileState.ventGrabHand === h ||
      tactileState.capacitorGrabHand === h;

    const thGripJustPressed = thInfo.grip && !tactileState.prevGrip[thHand] && !isHandBusySpecial(thHand);
    const thYokeGrabKey = thHand === 'left' ? 'yokeGrabL' : 'yokeGrabR';
    if (thGripJustPressed) {
      if (thInfo.pos.distanceTo(_tV1) < 0.25) {
        tactileState.throttleGrabbed = true;
        sound.playYokeLock(true);
        haptics.pulse(thHand, 0.45, 35, true);
      } else if (thInfo.pos.distanceTo(_tV2) < 0.28 || thInfo.pos.distanceTo(_tV3) < 0.28) {
        tactileState[thYokeGrabKey] = true;
        tactileState.grabRef[thHand].startRoll = thInfo.roll;
        tactileState.grabRef[thHand].startYokeAngle = tactileState.yokeAngle;
        sound.playYokeLock(true);
        haptics.pulse(thHand, 0.45, 35, true);
      } else if (saveData.wristPivotSteer && !tactileState.pivotHand && thInfo.pos.y < 0.72) {
        tactileState.pivotHand = thHand;
        tactileState.pivotStartRoll = thInfo.roll;
        tactileState.pivotStartAngle = tactileState.yokeAngle;
        haptics.pulse(thHand, 0.28, 25, true);
      }
    } else if (!thInfo.grip) {
      if (tactileState.throttleGrabbed || tactileState[thYokeGrabKey]) sound.playYokeLock(false);
      tactileState.throttleGrabbed = false;
      tactileState[thYokeGrabKey] = false;
      if (tactileState.pivotHand === thHand) tactileState.pivotHand = null;
    }

    const domGripJustPressed = domInfo.grip && !tactileState.prevGrip[domHand] && !isHandBusySpecial(domHand);
    const domYokeGrabKey = domHand === 'left' ? 'yokeGrabL' : 'yokeGrabR';
    if (domGripJustPressed) {
      if (domInfo.pos.distanceTo(_tV3) < 0.28 || domInfo.pos.distanceTo(_tV2) < 0.28) {
        tactileState[domYokeGrabKey] = true;
        tactileState.grabRef[domHand].startRoll = domInfo.roll;
        tactileState.grabRef[domHand].startYokeAngle = tactileState.yokeAngle;
        sound.playYokeLock(true);
        haptics.pulse(domHand, 0.45, 35, true);
      } else if (saveData.wristPivotSteer && !tactileState.pivotHand && domInfo.pos.y < 0.72) {
        tactileState.pivotHand = domHand;
        tactileState.pivotStartRoll = domInfo.roll;
        tactileState.pivotStartAngle = tactileState.yokeAngle;
        haptics.pulse(domHand, 0.28, 25, true);
      }
    } else if (!domInfo.grip) {
      if (tactileState[domYokeGrabKey]) sound.playYokeLock(false);
      tactileState[domYokeGrabKey] = false;
      if (tactileState.pivotHand === domHand) tactileState.pivotHand = null;
    }

    if (tactileState.throttleGrabbed && thInfo.slot) {
      const thBaseZ = -0.34 + (saveData.throttleOffsetZ || 0);
      const tVal = clamp((thBaseZ - thInfo.pos.z) / 0.24, 0, 1);
      tactileState.throttleValue = tVal;
      const detent = tVal >= 0.96 ? 2 : tVal >= 0.5 ? 1 : 0;
      if (detent !== tactileState.lastThrottleDetent) {
        tactileState.lastThrottleDetent = detent;
        sound.playThrottleDetent(detent);
        haptics.pulse(thHand, 0.25, 20, true);
      }
    }

    const yokeRestZ = -0.52 + (saveData.yokeOffsetZ || 0);
    if (tactileState.yokeGrabL && tactileState.yokeGrabR) {
      const dx = Math.max(0.08, handInfo.right.pos.x - handInfo.left.pos.x);
      const dy = handInfo.right.pos.y - handInfo.left.pos.y;
      tactileState.yokeAngle = clamp(Math.atan2(dy, dx), -0.785, 0.785);
      const avgZ = (handInfo.left.pos.z + handInfo.right.pos.z) * 0.5;
      tactileState.yokePitch = clamp((avgZ - yokeRestZ) / 0.14, -1, 1);
    } else if (tactileState.yokeGrabL) {
      const dRoll = shortestAngleDiff(tactileState.grabRef.left.startRoll, handInfo.left.roll);
      tactileState.yokeAngle = clamp(tactileState.grabRef.left.startYokeAngle + dRoll, -0.785, 0.785);
      tactileState.yokePitch = clamp((handInfo.left.pos.z - yokeRestZ) / 0.14, -1, 1);
    } else if (tactileState.yokeGrabR) {
      const dRoll = shortestAngleDiff(tactileState.grabRef.right.startRoll, handInfo.right.roll);
      tactileState.yokeAngle = clamp(tactileState.grabRef.right.startYokeAngle + dRoll, -0.785, 0.785);
      tactileState.yokePitch = clamp((handInfo.right.pos.z - yokeRestZ) / 0.14, -1, 1);
    } else if (saveData.wristPivotSteer && tactileState.pivotHand && handInfo[tactileState.pivotHand]) {
      const pInfo = handInfo[tactileState.pivotHand];
      const dRoll = shortestAngleDiff(tactileState.pivotStartRoll, pInfo.roll);
      tactileState.yokeAngle = clamp(tactileState.pivotStartAngle + dRoll * 1.35, -0.785, 0.785);
      tactileState.yokePitch = lerp(tactileState.yokePitch, 0, clamp(dt * 8, 0, 1));
    } else {
      tactileState.yokeAngle = lerp(tactileState.yokeAngle, 0, clamp(dt * 11, 0, 1));
      tactileState.yokePitch = lerp(tactileState.yokePitch, 0, clamp(dt * 10, 0, 1));
    }

    if (tactileState.throttleGrabbed && thInfo.slot) {
      snapGauntletToAnchor(thInfo.slot, ud.throttleGripAnchor);
    }
    if (tactileState.yokeGrabL && handInfo.left.slot && !(thHand === 'left' && tactileState.throttleGrabbed)) {
      snapGauntletToAnchor(handInfo.left.slot, ud.yokeGripAnchorL);
    } else if (handInfo.left.slot && !(thHand === 'left' && tactileState.throttleGrabbed)) {
      handInfo.left.slot.gauntlet.position.lerp(_tV4.set(0, 0, 0), clamp(dt * 16, 0, 1));
      handInfo.left.slot.gauntlet.quaternion.slerp(_tQ2.identity(), clamp(dt * 16, 0, 1));
    }

    if (tactileState.yokeGrabR && handInfo.right.slot && !(thHand === 'right' && tactileState.throttleGrabbed)) {
      snapGauntletToAnchor(handInfo.right.slot, ud.yokeGripAnchorR);
    } else if (handInfo.right.slot && !(thHand === 'right' && tactileState.throttleGrabbed)) {
      handInfo.right.slot.gauntlet.position.lerp(_tV4.set(0, 0, 0), clamp(dt * 16, 0, 1));
      handInfo.right.slot.gauntlet.quaternion.slerp(_tQ2.identity(), clamp(dt * 16, 0, 1));
    }
  } else {
    releaseTactileGrabs(dt);
    tactileState.yokeAngle = lerp(tactileState.yokeAngle, rawInputs.steer * 0.785, clamp(dt * 12, 0, 1));
    tactileState.yokePitch = lerp(tactileState.yokePitch, rawInputs.gliderPitch, clamp(dt * 10, 0, 1));
    tactileState.throttleValue = lerp(tactileState.throttleValue, rawInputs.throttle, clamp(dt * 10, 0, 1));
  }

  tactileState.prevGrip.left = handInfo.left.grip;
  tactileState.prevGrip.right = handInfo.right.grip;

  ud.yokePivot.rotation.z = tactileState.yokeAngle;
  ud.yokePivot.rotation.x = -tactileState.yokePitch * 0.26;
  const dispThrottle = Math.max(tactileState.throttleValue, rawInputs.throttle);
  ud.throttleLeverPivot.rotation.x = lerp(-0.55, 0.55, dispThrottle);
  ud.yokeGlowL.material.opacity = tactileState.yokeGrabL ? 1.0 : 0.45;
  ud.yokeGlowR.material.opacity = tactileState.yokeGrabR ? 1.0 : 0.45;
  ud.throttleHandleMat.emissiveIntensity = tactileState.throttleGrabbed ? 1.15 : 0.45;

  // Wrist-Tap Watch Plate Gesture for In-Race Pause Menu
  pauseMenuState.wristTapCooldown = Math.max(0, pauseMenuState.wristTapCooldown - dt);
  if (pauseMenuState.wristTapCooldown <= 0 && handInfo.left.slot && handInfo.right.slot) {
    for (const [pokeH, watchH] of WRIST_TAP_PAIRS) {
      const pSlot = handInfo[pokeH].slot;
      const wSlot = handInfo[watchH].slot;
      const wBadge = wSlot.gauntlet?.userData?.wristMenuBadge;
      const pTip = pSlot.gauntlet?.userData?.fingerTipMarker;
      if (wBadge && pTip) {
        pTip.getWorldPosition(_tV1);
        wBadge.getWorldPosition(_tV2);
        if (_tV1.distanceTo(_tV2) < 0.08) {
          pauseMenuState.wristTapCooldown = 0.85;
          haptics.pulse('both', 0.45, 50, true);
          togglePauseMenu();
          break;
        }
      }
    }
  }

  for (const hand of HANDS) {
    const info = handInfo[hand];
    const isGrabbing =
      (hand === 'left' && (tactileState.yokeGrabL || (thHand === 'left' && tactileState.throttleGrabbed))) ||
      (hand === 'right' && (tactileState.yokeGrabR || (thHand === 'right' && tactileState.throttleGrabbed)));
    if (!info.slot || isGrabbing || gpState.paused) continue;

    info.slot.gauntlet.userData.fingerTipMarker.getWorldPosition(_tV1);
    for (const btn of ud.consoleButtons) {
      btn.capMesh.getWorldPosition(_tV2);
      const d = _tV1.distanceTo(_tV2);
      if (d < 0.16) info.pointing = true;
      if (d < 0.055 && btn.cooldown <= 0) {
        btn.cooldown = 0.52;
        btn.pressDepth = 1.0;
        haptics.pulse(hand, 0.38, 40, true);
        if (btn.id === 'horn') {
          triggerAdinkraHorn();
        } else if (btn.id === 'recenter') {
          recenterSeatedView();
        } else if (btn.id === 'modeToggle') {
          sound.playButtonChime(587);
          setControlMode(gpState.controlMode === 'tactile' ? 'arcade' : 'tactile');
        } else if (btn.id === 'social') {
          sound.playButtonChime(780);
          toggleVRSocialTerminal();
        }
      }
    }
  }

  const ptrHand = handInfo[domHand].slot ? domHand : handInfo[thHand].slot ? thHand : null;
  const ptrInfo = ptrHand ? handInfo[ptrHand] : null;
  if (pauseMenuGroup.visible) {
    renderPauseMenu();
    updateCockpitPanelLaser(
      pauseMenuPlane,
      pauseMenuGroup,
      pauseMenuState.buttons,
      pauseMenuState,
      markPauseMenuDirty,
      handlePauseMenuClick,
      ptrHand,
      ptrInfo
    );
  } else if (vrSocialTerminal.visible) {
    renderVRSocialTerminal();
    updateCockpitPanelLaser(
      vrSocialPlane,
      vrSocialTerminal,
      vrTerminalState.buttons,
      vrTerminalState,
      markVRSocialTerminalDirty,
      handleVRTerminalCanvasClick,
      ptrHand,
      ptrInfo
    );
  } else {
    vrMenuLaser.visible = false;
    vrMenuDot.visible = false;
  }

  for (const hand of HANDS) {
    const info = handInfo[hand];
    if (!info.slot) continue;
    const holding =
      hand === 'left'
        ? tactileState.yokeGrabL || (thHand === 'left' && tactileState.throttleGrabbed) || info.grip
        : tactileState.yokeGrabR || (thHand === 'right' && tactileState.throttleGrabbed) || info.grip;
    updateGauntletPose(info.slot.gauntlet, dt, holding ? 1 : 0, info.pointing ? 1 : 0);
  }

  const aimableWeapon =
    gpState.controlMode === 'tactile' &&
    !gpState.paused &&
    (gpState.phase === 'racing' || gpState.phase === 'tutorial') &&
    player &&
    player.rouletteTimer <= 0 &&
    player.item &&
    (player.item === 'spear' || player.item === 'orb' || player.item === 'emp');

  let aimHand = null;
  if (aimableWeapon) {
    const isBusy = (h) =>
      (h === 'left' ? tactileState.yokeGrabL : tactileState.yokeGrabR) ||
      (h === thHand && tactileState.throttleGrabbed) ||
      tactileState.pivotHand === h ||
      tactileState.rigAdjustHand === h ||
      tactileState.ventGrabHand === h ||
      tactileState.capacitorGrabHand === h;
    if (!isBusy(domHand) && handInfo[domHand].slot) aimHand = domHand;
    else if (!isBusy(thHand) && handInfo[thHand].slot) aimHand = thHand;
  }
  tactileState.aimHand = aimHand;

  for (const hand of HANDS) {
    const slot = handInfo[hand].slot;
    if (slot?.gauntlet.userData.cannonGroup) {
      slot.gauntlet.userData.cannonGroup.visible = hand === aimHand;
    }
  }

  updateCockpitDiegeticGearAndGauntlets(dt, nowMs);

  if (!aimHand) {
    tactileState.lockedRival = null;
    tactileState.lockedHazard = null;
    tactileState.lockStrength = 0;
    tactileState.prevLockId = null;
    tactileState.aimTriggerLatch = false;
    wristReticleGroup.visible = false;
    return;
  }

  const aimSlot = handInfo[aimHand].slot;
  const gUd = aimSlot.gauntlet.userData;
  gUd.cannonGroup.getWorldPosition(tactileState.aimOrigin);
  aimSlot.ctrl.getWorldQuaternion(_tQ1);
  tactileState.aimDir.set(0, 0, -1).applyQuaternion(_tQ1).normalize();

  _tQ2.setFromRotationMatrix(_tInvBody).multiply(_tQ1);
  _tV1.set(0, 0, -1).applyQuaternion(_tQ2);
  tactileState.isRearAim = _tV1.z > 0.35;

  let bestTarget = null;
  let bestHazard = null;
  let bestId = null;
  let bestDot = 0.92;
  let bestDist = 16;

  for (const r of racers) {
    if (r.def.isPlayer || r.finished) continue;
    _tV2.copy(r.pos);
    _tV2.y += 0.65;
    _tV3.subVectors(_tV2, tactileState.aimOrigin);
    const dist = _tV3.length();
    if (dist < 2 || dist > 92) continue;
    _tV3.divideScalar(dist);
    const d = _tV3.dot(tactileState.aimDir);
    if (d > bestDot) {
      bestDot = d;
      bestTarget = r;
      bestHazard = null;
      bestId = `racer:${r.def.id}`;
      bestDist = dist;
      _tV4.copy(_tV2);
    }
  }

  stageHazards.forEach((h, hIdx) => {
    if (h.disruptedTimer > 0) return;
    const hPos = h.pos || h.groundPos || (h.segIdx !== undefined ? trackPts[h.segIdx] : null);
    if (!hPos) return;
    _tV2.copy(hPos);
    _tV2.y += 1.0;
    _tV3.subVectors(_tV2, tactileState.aimOrigin);
    const dist = _tV3.length();
    if (dist < 3 || dist > 86) return;
    _tV3.divideScalar(dist);
    const d = _tV3.dot(tactileState.aimDir);
    if (d > bestDot) {
      bestDot = d;
      bestTarget = null;
      bestHazard = h;
      bestId = `hazard:${hIdx}`;
      bestDist = dist;
      _tV4.copy(_tV2);
    }
  });

  tactileState.lockedRival = bestTarget;
  tactileState.lockedHazard = bestHazard;
  const hasLock = Boolean(bestTarget || bestHazard);
  if (hasLock) {
    if (bestId !== tactileState.prevLockId) {
      tactileState.prevLockId = bestId;
      tactileState.lockStrength = 0.25;
      sound.playTargetLockChime();
      haptics.pulse(aimHand, 0.36, 45, true);
    } else {
      tactileState.lockStrength = clamp(tactileState.lockStrength + dt * 3.2, 0, 1);
    }
    wristReticleGroup.position.copy(_tV4);
    reticleOuterMat.color.setHex(0xf5c542);
  } else {
    tactileState.prevLockId = null;
    tactileState.lockStrength = 0;
    wristReticleGroup.position.copy(tactileState.aimOrigin).addScaledVector(tactileState.aimDir, 16);
    reticleOuterMat.color.setHex(tactileState.isRearAim ? 0xc084fc : 0x38bdf8);
  }

  wristReticleGroup.visible = true;
  camera.getWorldPosition(_tV2);
  wristReticleGroup.lookAt(_tV2);
  const scaleDist = clamp(bestDist * 0.05, 0.55, 2.4);
  wristReticleGroup.scale.setScalar(scaleDist);
  reticleOuter.rotation.z = nowMs * 0.0025;
  reticleInner.scale.setScalar(lerp(1.15, 0.55, tactileState.lockStrength));

  gUd.laserBeam.scale.z = bestDist;
  gUd.laserMat.color.setHex(hasLock ? 0xf5c542 : tactileState.isRearAim ? 0xc084fc : 0x38bdf8);

  const aimTrigPressed = handInfo[aimHand].trigger > 0.65;
  if (aimTrigPressed && !tactileState.aimTriggerLatch) {
    tactileState.aimTriggerLatch = true;
    useEquippedWeapon(player, tactileState.isRearAim, {
      aimDir: tactileState.aimDir.clone(),
      aimOrigin: tactileState.aimOrigin.clone(),
      lockedRival: tactileState.lockedRival,
      lockedHazard: tactileState.lockedHazard,
      fireHand: aimHand,
    });
  } else if (!aimTrigPressed) {
    tactileState.aimTriggerLatch = false;
  }
}

function readPlayerInputs(dt = 0.016, nowMs = performance.now()) {
  let steer = 0;
  let throttle = 0;
  let drift = 0;
  let brake = 0;
  let gliderPitch = 0;
  let firePressed = false;
  let rearAim = false;
  let stickSteer = 0;
  let stickPitch = 0;
  let rTrig = 0;
  let lTrig = 0;

  if (keys.has('KeyA') || keys.has('ArrowLeft')) steer += 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) steer -= 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) throttle = 1;
  if (keys.has('Space') || keys.has('ShiftLeft') || keys.has('ShiftRight')) drift = 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) brake = 1;
  if (keys.has('KeyF') || keys.has('KeyQ')) gliderPitch += 1;
  if (keys.has('KeyX')) rearAim = true;

  if (isTouchDevice && !renderer.xr.isPresenting) {
    if (Math.abs(touchInput.steer) > 0.04) steer = touchInput.steer;
    if (touchInput.throttle > 0) throttle = Math.max(throttle, touchInput.throttle);
    else if (gpState.phase === 'racing' || gpState.phase === 'tutorial') throttle = Math.max(throttle, 0.85);
    if (touchInput.brake > 0) brake = Math.max(brake, touchInput.brake);
    if (touchInput.drift > 0) drift = Math.max(drift, touchInput.drift);
    if (touchInput.fire) firePressed = true;
  }

  const session = renderer.xr.getSession?.();
  let bPressed = false;
  let yPressed = false;
  const isLeftDom = saveData.dominantHand === 'left';
  if (session) {
    for (const src of session.inputSources) {
      const gp = src?.gamepad;
      if (!gp) continue;
      if (src.handedness === 'left') {
        const sx = gp.axes.length >= 3 ? gp.axes[2] : gp.axes[0] || 0;
        const sy = gp.axes.length >= 4 ? gp.axes[3] : gp.axes[1] || 0;
        if (Math.abs(sx) > 0.08) stickSteer = -sx;
        if (Math.abs(sy) > 0.08) stickPitch = clamp(sy, -1, 1);
        if (sy > 0.55) rearAim = true;
        lTrig = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
        if (gp.buttons[5]?.pressed) yPressed = true;
        if (isLeftDom) {
          if (gpState.controlMode === 'arcade') {
            if (gp.buttons[1]?.pressed || gp.buttons[4]?.pressed) firePressed = true;
          } else if (gp.buttons[4]?.pressed) {
            firePressed = true;
          }
        }
      } else if (src.handedness === 'right') {
        rTrig = gp.buttons[0]?.value ?? (gp.buttons[0]?.pressed ? 1 : 0);
        if (gp.buttons[5]?.pressed) bPressed = true;
        if (!isLeftDom) {
          if (gpState.controlMode === 'arcade') {
            if (gp.buttons[1]?.pressed || gp.buttons[4]?.pressed) firePressed = true;
          } else if (gp.buttons[4]?.pressed) {
            firePressed = true;
          }
        }
      }
    }
  }

  if (bPressed && !tactileState.prevB) {
    togglePauseMenu();
  }
  tactileState.prevB = bPressed;

  if (yPressed) {
    tactileState.yHoldTimer += dt;
    if (tactileState.yHoldTimer >= 0.6 && !tactileState.yHoldTriggered) {
      tactileState.yHoldTriggered = true;
      recenterSeatedView();
    }
  } else {
    if (tactileState.prevY && !tactileState.yHoldTriggered) {
      togglePauseMenu();
    }
    tactileState.yHoldTimer = 0;
    tactileState.yHoldTriggered = false;
  }
  tactileState.prevY = yPressed;

  const gasTrig = isLeftDom ? lTrig : rTrig;
  const driftTrig = isLeftDom ? rTrig : lTrig;

  _rawTactileInput.steer = clamp(steer + stickSteer, -1, 1);
  _rawTactileInput.throttle = Math.max(throttle, gasTrig);
  _rawTactileInput.gliderPitch = clamp(gliderPitch + stickPitch, -1, 1);
  updateTactileCockpit(dt, nowMs, _rawTactileInput);

  if (session && renderer.xr.isPresenting && gpState.controlMode === 'tactile') {
    const yokeHolding =
      tactileState.yokeGrabL ||
      tactileState.yokeGrabR ||
      Boolean(saveData.wristPivotSteer && tactileState.pivotHand);
    steer = yokeHolding ? clamp(tactileState.yokeAngle / 0.785, -1, 1) : stickSteer;
    gliderPitch = yokeHolding ? tactileState.yokePitch : stickPitch;
    const domHand = isLeftDom ? 'left' : 'right';
    const domGas = tactileState.aimHand === domHand ? 0 : gasTrig;
    throttle = Math.max(tactileState.throttleValue, domGas);
    if (driftTrig > 0.1) {
      drift = Math.max(drift, driftTrig);
      brake = Math.max(brake, driftTrig);
    }
  } else {
    if (Math.abs(stickSteer) > 0.08) steer = stickSteer;
    if (Math.abs(stickPitch) > 0.08) gliderPitch = stickPitch;
    if (driftTrig > 0.1) {
      drift = Math.max(drift, driftTrig);
      brake = Math.max(brake, driftTrig);
    }
    if (gasTrig > 0.05) throttle = Math.max(throttle, gasTrig);
  }

  if (firePressed && !gpState.fireLatch && !gpState.paused) {
    gpState.fireLatch = true;
    if (gpState.phase === 'racing' || gpState.phase === 'tutorial') {
      if (gpState.phase === 'tutorial' && tutorialState.step === 4) returnToHangar();
      else useEquippedWeapon(player, rearAim);
    } else if (gpState.phase === 'finished' || gpState.phase === 'podium') {
      handlePostRaceTrigger();
    }
  } else if (!firePressed) {
    gpState.fireLatch = false;
  }

  _playerInput.steer = clamp(steer, -1, 1);
  _playerInput.throttle = throttle;
  _playerInput.drift = drift;
  _playerInput.brake = brake;
  _playerInput.brakeOrDrift = Math.max(drift, brake);
  _playerInput.gliderPitch = clamp(gliderPitch, -1, 1);
  _playerInput.rearAim = rearAim;
  return _playerInput;
}

function unlockSkiffIfNeeded(id) {
  if (!saveData.unlockedSkiffs.includes(id)) {
    saveData.unlockedSkiffs.push(id);
    gpState.newlyUnlockedSkiffs.push(getSkiffById(id).fullTitle);
  }
}

function checkProgressionUnlocks(playerRank, playerCupTotal = 0, cupRank = 4) {
  if (playerRank <= 2) {
    if (gpState.stageIndex + 1 > gpState.unlockedStage) {
      gpState.unlockedStage = Math.min(STAGES.length - 1, gpState.stageIndex + 1);
      saveData.unlockedStage = Math.max(saveData.unlockedStage, gpState.unlockedStage);
    }
    unlockSkiffIfNeeded('zuri');
  }
  if (playerRank === 1 && !saveData.stagesWon.includes(gpState.stageIndex)) {
    saveData.stagesWon.push(gpState.stageIndex);
  }
  if (saveData.stagesWon.length >= 3 || (cupRank <= 2 && playerCupTotal >= 50)) {
    unlockSkiffIfNeeded('kwame');
  }
  persistSaveData();
}

function handlePodiumModalUpdate({ trophyName, playerCupRank, playerPts, unlockText, cupSorted }) {
  resultModal?.classList.add('hidden');
  if (centerAnnounce) centerAnnounce.textContent = '';
  if (resultTitle) resultTitle.textContent = `SOVEREIGN PODIUM — ${trophyName.toUpperCase()}`;
  if (resultSub) {
    resultSub.textContent = `Finished ${ordinal(playerCupRank)} Overall (${playerPts} pts)! ${unlockText}`;
  }
  if (standingsList) {
    standingsList.innerHTML = cupSorted
      .map(
        (r, i) => `
        <div class="standing-row${r.def.isPlayer ? ' player' : ''}">
          <span>${ordinal(i + 1)} · ${r.def.name}</span>
          <span class="cup-points-badge">${gpState.cupPoints[r.def.id] || 0} CUP PTS</span>
        </div>`
      )
      .join('');
  }
  if (btnRetryStage) btnRetryStage.textContent = 'RACE AGAIN';
  if (btnNextStage) {
    btnNextStage.textContent = 'Back to Hangar Menu';
    btnNextStage.style.display = '';
  }
  if (!renderer.xr.isPresenting) {
    resultModal?.classList.remove('hidden');
  }
  if (domStageName) domStageName.textContent = 'Grand Prix Sovereign Podium';
}

function handlePostRaceTrigger() {
  if (gpState.phase === 'podium') {
    returnToMenu();
    return;
  }
  if (gpState.mode === 'timeTrial') {
    triggerFadeTransition(() => startStageRace(gpState.stageIndex), 0.35);
    return;
  }
  if (gpState.mode === 'cup') {
    const isFinalStage = gpState.stageIndex === STAGES.length - 1;
    if (isFinalStage) {
      triggerFadeTransition(() => enterSovereignPodium(), 0.35);
    } else {
      triggerFadeTransition(() => startStageRace(gpState.stageIndex + 1), 0.35);
    }
    return;
  }
  const qualified = player.rank <= 2;
  if (qualified || gpState.debugUnlockAll) {
    triggerFadeTransition(() => startStageRace((gpState.stageIndex + 1) % STAGES.length), 0.35);
  } else {
    triggerFadeTransition(() => startStageRace(gpState.stageIndex), 0.35);
  }
}

function finishPlayerRace() {
  gpState.phase = 'finished';
  sound.stopRaceMusic(0.22);
  gpState.newlyUnlockedSkiffs = [];
  const clsObj = CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc'];
  const currentStage = getCurrentStage();

  if (gpState.mode === 'timeTrial') {
    const finishSec = Number(player.finishTime.toFixed(2));
    const finalLapSec = Number((player.finishTime - ghostState.lapStartClock).toFixed(2));
    const bestLapSec = Number(Math.min(ghostState.bestLapThisRun, finalLapSec).toFixed(2));
    const { gold, silver, bronze } = ghostState.targetMedals;
    const medal =
      finishSec <= gold ? 'Gold' : finishSec <= silver ? 'Silver' : finishSec <= bronze ? 'Bronze' : 'Finisher';
    sound.playLapFanfare(medal === 'Gold' || medal === 'Silver');

    if (medal === 'Gold') awardMasteryBadge('ghost_slayer');
    if (gpState.aerialLandings >= 3) awardMasteryBadge('sky_glider');

    const medalShards = Math.round(
      (medal === 'Gold' ? 160 : medal === 'Silver' ? 105 : medal === 'Bronze' ? 65 : 35) * clsObj.shardMult
    );
    awardSolarShards(medalShards, true);

    const vKey = getTTVariantKey();
    if (!saveData.ttRecords) saveData.ttRecords = {};
    const prevRec = saveData.ttRecords[vKey];
    let isNewPB = false;
    if (!prevRec || finishSec < prevRec.bestTime) {
      isNewPB = true;
      saveData.ttRecords[vKey] = {
        bestTime: finishSec,
        bestLap: bestLapSec,
        medal,
        splits: ghostState.runSplits.slice(0, TOTAL_LAPS * 4),
        frames: ghostState.recordBuffer,
      };
      persistSaveData();
    }

    const pbBest = saveData.ttRecords[vKey]?.bestTime ?? finishSec;
    const badgeNote =
      gpState.newlyUnlockedBadges.length > 0 ? ` · BADGE: ${gpState.newlyUnlockedBadges.join(', ')}!` : '';
    resultTitle.textContent = `TIME TRIAL ${medal.toUpperCase()} · ${finishSec.toFixed(2)}s${isNewPB ? ' (NEW PB!)' : ''}`;
    resultSub.textContent = `Best Lap: ${bestLapSec.toFixed(2)}s · Earned +${gpState.raceShardsEarned} ☀ Solar Shards (Total: ${saveData.solarShards} ☀)${badgeNote}`;
    btnRetryStage.textContent = 'RACE AGAIN';
    btnNextStage.textContent = `Next Circuit (${STAGES[(gpState.stageIndex + 1) % STAGES.length].short})`;
    btnNextStage.onclick = () => {
      btnNextStage.onclick = null;
      startStageRace((gpState.stageIndex + 1) % STAGES.length);
    };
    btnNextStage.style.display = '';

    resultRankCelebration?.classList.add('hidden');
    resultChallengeCard?.classList.add('hidden');
    resultChallengeCode?.classList.remove('large');
    if (btnShowLargeCode) btnShowLargeCode.textContent = 'Show Large';

    const rivalLabel = ghostState.rival.active
      ? `${ghostState.rival.label} (${ghostState.rival.totalTimeSec.toFixed(2)}s)`
      : 'SOVEREIGN GOLD';
    const ttRows = [
      { left: `YOUR RUN (${sanitizeCallsign(saveData.callsign)})`, right: `${finishSec.toFixed(2)}s · ${medal.toUpperCase()}`, isPlayer: true },
      { left: 'PERSONAL BEST GHOST (CYAN)', right: `${pbBest.toFixed(2)}s`, isPlayer: false },
      { left: 'WORLD RIVAL GHOST (GOLD)', right: rivalLabel, isPlayer: false },
      { left: 'SOLAR SHARDS EARNED', right: `+${gpState.raceShardsEarned} ☀`, isPlayer: false },
    ];
    standingsList.innerHTML = ttRows
      .map(
        (row) => `
        <div class="standing-row${row.isPlayer ? ' player' : ''}">
          <span>${row.left}</span>
          <span class="cup-points-badge">${row.right}</span>
        </div>`
      )
      .join('');

    renderCupHoloBoard(
      `TIME TRIAL — ${finishSec.toFixed(2)}s (${medal.toUpperCase()})`,
      'SYNCING GLOBAL RANK & CHALLENGE CODE...',
      ttRows,
      'PRESS GRIP / A / SPACE TO RACE YOUR HOLOGRAPHIC GHOST AGAIN'
    );

    if (!renderer.xr.isPresenting) resultModal.classList.remove('hidden');

    const capturedSplits = ghostState.runSplits.slice(0, TOTAL_LAPS * 4);
    const capturedFrames = ghostState.recordBuffer.slice();
    submitTimeTrialScore({
      lapTimeMs: Math.round(finishSec * 1000),
      bestLapMs: Math.round(bestLapSec * 1000),
      splitTimesMs: capturedSplits,
      frames: capturedFrames,
    }).then((subRes) => {
      if (gpState.phase !== 'finished' || gpState.mode !== 'timeTrial') return;
      const rankTxt = subRes.rank ? `WORLD RANK #${subRes.rank}` : 'OUTSIDE TOP 10';
      if (subRes.improvedRank && subRes.rank && resultRankCelebration) {
        resultRankCelebration.textContent = `🏆 NEW WORLD RANK #${subRes.rank}! (${subRes.offline ? 'LOCAL BOARD' : 'GLOBAL KV'})`;
        resultRankCelebration.classList.remove('hidden');
        sound.playLapFanfare(true);
        spawnVoxelBurst(player.pos, 0xf5c542, 24);
      } else if (subRes.rank && resultRankCelebration) {
        resultRankCelebration.textContent = `🌐 ${rankTxt} · ${sanitizeCallsign(saveData.callsign)}`;
        resultRankCelebration.classList.remove('hidden');
      }

      if (subRes.challengeCode && resultChallengeCard && resultChallengeCode) {
        resultChallengeCode.textContent = subRes.challengeCode;
        if (resultChallengeMeta) {
          resultChallengeMeta.textContent = `${STAGES[gpState.stageIndex].short} · ${finishSec.toFixed(2)}s · ${subRes.offline ? 'Saved Locally (Offline)' : 'Live 30-Day KV Share Link'}`;
        }
        resultChallengeCard.classList.remove('hidden');
      }

      const codeTag = subRes.challengeCode ? `CODE: ${subRes.challengeCode}` : 'GHOST SAVED';
      renderCupHoloBoard(
        `TIME TRIAL — ${finishSec.toFixed(2)}s (${medal.toUpperCase()})`,
        `${subRes.improvedRank && subRes.rank ? `NEW WORLD RANK #${subRes.rank}!` : rankTxt} · ${codeTag}`,
        [
          { left: `YOUR RUN (${sanitizeCallsign(saveData.callsign)})`, right: `${finishSec.toFixed(2)}s · ${rankTxt}`, isPlayer: true },
          { left: 'PERSONAL BEST GHOST (CYAN)', right: `${pbBest.toFixed(2)}s`, isPlayer: false },
          { left: 'RIVAL CHALLENGE CODE (30D)', right: subRes.challengeCode || '------', isPlayer: false },
          { left: 'SOLAR SHARDS EARNED', right: `+${gpState.raceShardsEarned} ☀`, isPlayer: false },
        ],
        'SHARE YOUR 6-CHAR CODE · PRESS GRIP / A / SPACE TO RETRY'
      );
    });
    return;
  }

  resultRankCelebration?.classList.add('hidden');
  resultChallengeCard?.classList.add('hidden');

  btnNextStage.onclick = null;
  const qualified = player.rank <= 2;
  sound.playLapFanfare(qualified);

  if (player.rank === 1 && gpState.playerSpinCount === 0) awardMasteryBadge('untouchable');
  if (gpState.aerialLandings >= 3) awardMasteryBadge('sky_glider');
  const rankShards = [95, 68, 48, 32][clamp(player.rank - 1, 0, 3)];
  awardSolarShards(Math.round(rankShards * clsObj.shardMult), true);

  const sorted = [...racers].sort((a, b) => a.rank - b.rank);
  const topRival = sorted.find((r) => !r.def.isPlayer);
  if (topRival) {
    saveData.lastRivalId = topRival.def.id;
    const approxGapSec = topRival.finished
      ? Number((topRival.finishTime - player.finishTime).toFixed(2))
      : Number(((player.totalProgress - topRival.totalProgress) * 28.5).toFixed(2));
    saveData.lastRivalGapSec = clamp(approxGapSec, -99, 99);
    persistSaveData();
    refreshHangarRivalBay();
  }
  if (gpState.mode === 'cup') {
    sorted.forEach((r, idx) => {
      const pts = CUP_POINTS[idx] || 6;
      gpState.cupLastDelta[r.def.id] = pts;
      gpState.cupPoints[r.def.id] = (gpState.cupPoints[r.def.id] || 0) + pts;
    });
  }
  checkProgressionUnlocks(player.rank, gpState.cupPoints[player.def.id] || 0, player.rank);
  const shardNote = ` · +${gpState.raceShardsEarned} ☀ Shards${gpState.newlyUnlockedBadges.length ? ` · Badge: ${gpState.newlyUnlockedBadges.join(', ')}` : ''}`;

  const isFinalStage = gpState.stageIndex === STAGES.length - 1;
  if (gpState.mode === 'cup') {
    const cupSorted = [...racers].sort(
      (a, b) => (gpState.cupPoints[b.def.id] || 0) - (gpState.cupPoints[a.def.id] || 0)
    );
    const cupRank = cupSorted.findIndex((r) => r.def.isPlayer) + 1;
    resultTitle.textContent = `STAGE ${gpState.stageIndex + 1}/5 COMPLETE · ${ordinal(player.rank)} (+${gpState.cupLastDelta[player.def.id]} PTS)`;
    resultSub.textContent =
      (isFinalStage
        ? `Final Circuit Finished! Currently ${ordinal(cupRank)} Overall (${gpState.cupPoints[player.def.id]} pts). Advance to Sovereign Podium!`
        : `Cup Standing: ${ordinal(cupRank)} Overall (${gpState.cupPoints[player.def.id]} pts). Next: Stage ${gpState.stageIndex + 2} (${STAGES[gpState.stageIndex + 1].short}).`) + shardNote;
    btnNextStage.textContent = isFinalStage
      ? 'Enter Sovereign Podium'
      : `Next: ${STAGES[gpState.stageIndex + 1].short}`;
    btnNextStage.style.display = '';
    btnRetryStage.textContent = 'RACE AGAIN';

    standingsList.innerHTML = cupSorted
      .map((r, idx) => {
        const delta = gpState.cupLastDelta[r.def.id] || 0;
        const tot = gpState.cupPoints[r.def.id] || 0;
        return `
          <div class="standing-row${r.def.isPlayer ? ' player' : ''}">
            <span>${ordinal(idx + 1)} · ${r.def.name}</span>
            <span>+${delta} pts <span class="cup-points-badge">${tot} PTS</span></span>
          </div>`;
      })
      .join('');

    renderCupHoloBoard(
      `STAGE ${gpState.stageIndex + 1}/5 — ${ordinal(player.rank)} (+${gpState.cupLastDelta[player.def.id]} PTS)`,
      `OVERALL CUP STANDINGS · NEXT: ${isFinalStage ? 'SOVEREIGN PODIUM' : STAGES[gpState.stageIndex + 1].name.toUpperCase()}`,
      cupSorted.map((r, i) => ({
        isPlayer: r.def.isPlayer,
        left: `${ordinal(i + 1)} · ${r.def.name}`,
        right: `+${gpState.cupLastDelta[r.def.id]} | ${gpState.cupPoints[r.def.id]} PTS`,
      })),
      isFinalStage ? 'PRESS GRIP / A / SPACE FOR SOVEREIGN PODIUM' : 'PRESS GRIP / A / SPACE FOR NEXT STAGE'
    );
  } else {
    if (qualified && isFinalStage) {
      resultTitle.textContent = `${ordinal(player.rank)} PLACE — STAGE MASTERED!`;
      resultSub.textContent = `You conquered ${currentStage.name}!${shardNote}`;
      btnNextStage.textContent = 'Race Stage 1';
      btnNextStage.style.display = '';
    } else if (qualified) {
      resultTitle.textContent = `${ordinal(player.rank)} PLACE — STAGE UNLOCKED!`;
      resultSub.textContent = `Top 2 finish achieved! Ready for Stage ${gpState.stageIndex + 2}: ${STAGES[gpState.stageIndex + 1].name}.${shardNote}`;
      btnNextStage.textContent = `Next: ${STAGES[gpState.stageIndex + 1].short}`;
      btnNextStage.style.display = '';
    } else {
      resultTitle.textContent = `${ordinal(player.rank)} PLACE — FINISH TOP 2`;
      resultSub.textContent = `Place 1st or 2nd to advance to the next Grand Prix circuit!${shardNote}`;
      btnNextStage.style.display = gpState.debugUnlockAll ? '' : 'none';
      btnNextStage.textContent = 'Skip Stage (Debug)';
    }

    standingsList.innerHTML = sorted
      .map(
        (r) => `
        <div class="standing-row${r.def.isPlayer ? ' player' : ''}">
          <span>${ordinal(r.rank)} · ${r.def.name}</span>
          <span>${r.finished ? `${r.finishTime.toFixed(1)}s` : `Lap ${Math.min(TOTAL_LAPS, r.lap)}/${TOTAL_LAPS}`}</span>
        </div>`
      )
      .join('');

    renderCupHoloBoard(
      `STAGE ${gpState.stageIndex + 1} FINISH — ${ordinal(player.rank)} PLACE`,
      currentStage.name.toUpperCase(),
      sorted.map((r) => ({
        isPlayer: r.def.isPlayer,
        left: `${ordinal(r.rank)} · ${r.def.name}`,
        right: r.finished ? `${r.finishTime.toFixed(1)}s` : `LAP ${Math.min(TOTAL_LAPS, r.lap)}/${TOTAL_LAPS}`,
      })),
      qualified ? 'PRESS GRIP / A / SPACE FOR NEXT STAGE' : 'PRESS GRIP / A / SPACE TO RETRY STAGE'
    );
  }

  if (!renderer.xr.isPresenting) resultModal.classList.remove('hidden');
}

// =========================================================================
// 11. DIEGETIC COCKPIT HOLOGRAPHIC DASHBOARD & OVERHEAD TAGS
// =========================================================================
function updateRankingsAndTags() {
  if (!player) return;
  if (gpState.mode === 'timeTrial') {
    player.rank = 1;
    return;
  }
  rankingScratch.length = 0;
  for (const racer of racers) rankingScratch.push(racer);
  rankingScratch.sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalProgress - a.totalProgress;
  });
  const prevPlayerRank = player.rank;
  for (let idx = 0; idx < rankingScratch.length; idx += 1) {
    rankingScratch[idx].rank = idx + 1;
  }
  if (
    gpState.phase === 'racing' &&
    prevPlayerRank &&
    player.rank !== prevPlayerRank &&
    gpState.raceClock > 3.0
  ) {
    const passedUp = player.rank < prevPlayerRank;
    const targetRankToFind = passedUp ? player.rank + 1 : player.rank - 1;
    const swappedRival = racers.find(
      (r) => !r.def.isPlayer && r.rank === targetRankToFind && r.pos.distanceTo(player.pos) < 28
    );
    if (swappedRival) {
      emitRivalRadio(swappedRival, passedUp ? 'passed' : 'overtake', false);
    }
  }
  player.prevRank = player.rank;

  for (const r of racers) {
    if (r.def.isPlayer || !r.mesh?.userData?.tagCtx) continue;
    const dist = Math.round(r.pos.distanceTo(player.pos));
    const label = `${ordinal(r.rank)} · ${r.def.short} · ${dist}m`;
    const ud = r.mesh.userData;
    if (ud.lastTagText !== label) {
      ud.lastTagText = label;
      const ctx = ud.tagCtx;
      ctx.clearRect(0, 0, 256, 64);
      ctx.fillStyle = 'rgba(10, 8, 22, 0.82)';
      ctx.fillRect(6, 8, 244, 48);
      ctx.strokeStyle = r.def.hex;
      ctx.lineWidth = 4;
      ctx.strokeRect(6, 8, 244, 48);
      ctx.fillStyle = '#fff8e1';
      ctx.font = '800 22px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, 128, 40);
      ud.tagTex.needsUpdate = true;
    }
  }
}

let hudTick = 0;
function renderCockpitDashboard(fps) {
  if (!playerSkiffBody || !player) return;
  const { hudCtx: ctx, hudTex } = playerSkiffBody.userData;
  const currentStage = getCurrentStage();
  const w = 1024;
  const h = 256;
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(10, 7, 24, 0.86)';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#f5c542';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, w - 6, h - 6);

  ctx.fillStyle = '#ef4444';
  ctx.fillRect(6, 6, 338, 8);
  ctx.fillStyle = '#f5c542';
  ctx.fillRect(344, 6, 336, 8);
  ctx.fillStyle = '#10b981';
  ctx.fillRect(680, 6, 338, 8);

  const kmh = Math.max(0, Math.round(player.speed * 3.6));
  const dispLap = Math.min(TOTAL_LAPS, player.lap);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#c4b5fd';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText(`STAGE ${gpState.stageIndex + 1}/5 · LAP`, 32, 62);
  ctx.fillStyle = '#fff8df';
  ctx.font = '900 72px system-ui, sans-serif';
  ctx.fillText(`${dispLap}/${TOTAL_LAPS}`, 32, 146);

  ctx.textAlign = 'center';
  if (gpState.mode === 'timeTrial') {
    ctx.fillStyle = '#f5c542';
    ctx.font = '800 18px system-ui, sans-serif';
    const rivalTitle = ghostState.rival.active ? `VS ${ghostState.rival.label}` : 'TIME TRIAL · SPLIT';
    ctx.fillText(rivalTitle.slice(0, 24), 355, 52);
    ctx.fillStyle = '#fff8df';
    ctx.font = '900 52px system-ui, sans-serif';
    ctx.fillText(`${gpState.raceClock.toFixed(2)}s`, 355, 114);
    const liveD =
      ghostState.rival.active && gpState.phase === 'racing'
        ? ghostState.rival.liveDeltaSec
        : ghostState.lastSplitDelta;
    if (liveD !== null && Number.isFinite(liveD)) {
      ctx.fillStyle = liveD <= 0 ? '#10b981' : '#ef4444';
      ctx.font = '900 30px system-ui, sans-serif';
      ctx.fillText(`RIVAL ${liveD <= 0 ? '' : '+'}${liveD.toFixed(2)}s`, 355, 156);
    } else {
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText(`GOLD ${ghostState.targetMedals.gold.toFixed(1)}s`, 355, 154);
    }
    if (ghostState.lastPbSplitDelta !== null) {
      const pbd = ghostState.lastPbSplitDelta;
      ctx.fillStyle = '#38bdf8';
      ctx.font = '700 16px system-ui, sans-serif';
      ctx.fillText(`PB SPLIT ${pbd <= 0 ? '' : '+'}${pbd.toFixed(2)}s`, 355, 184);
    }
  } else {
    ctx.fillStyle = '#c4b5fd';
    ctx.font = '700 24px system-ui, sans-serif';
    ctx.fillText('POSITION', 355, 62);
    ctx.fillStyle = player.rank <= 2 ? '#f5c542' : '#fb7185';
    ctx.font = '900 78px system-ui, sans-serif';
    ctx.fillText(ordinal(player.rank), 355, 148);
  }

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(600, 118, 66, Math.PI * 0.85, Math.PI * 2.15);
  ctx.stroke();

  const speedFrac = clamp(kmh / 280, 0, 1);
  ctx.strokeStyle = player.boostTimer > 0 ? '#f97316' : '#38bdf8';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(600, 118, 66, Math.PI * 0.85, Math.PI * (0.85 + speedFrac * 1.3));
  ctx.stroke();

  ctx.fillStyle = '#c4b5fd';
  ctx.font = '700 22px system-ui, sans-serif';
  ctx.fillText('SOLAR SPEED', 600, 46);
  ctx.fillStyle = '#38bdf8';
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.fillText(`${kmh}`, 600, 130);
  ctx.font = '700 18px system-ui, sans-serif';
  ctx.fillText('KM/H', 600, 156);

  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(495, 190, 210, 16);
  const driftFill = clamp(player.driftCharge / PHYSICS_CONFIG.DRIFT_STAGE_2_SEC, 0, 1);
  ctx.fillStyle =
    player.driftCharge >= PHYSICS_CONFIG.DRIFT_STAGE_2_SEC
      ? '#c084fc'
      : player.driftCharge >= PHYSICS_CONFIG.DRIFT_STAGE_1_SEC
        ? '#f5c542'
        : '#38bdf8';
  ctx.fillRect(495, 190, 210 * driftFill, 16);

  ctx.fillStyle = 'rgba(245, 197, 66, 0.12)';
  ctx.fillRect(748, 28, 248, 198);
  ctx.strokeStyle = 'rgba(245, 197, 66, 0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(748, 28, 248, 198);

  ctx.textAlign = 'center';
  if (gpState.phase === 'finished') {
    const ok = player.rank <= 2;
    ctx.fillStyle = ok ? '#10b981' : '#ef4444';
    ctx.font = '900 28px system-ui, sans-serif';
    ctx.fillText(ok ? 'QUALIFIED!' : 'TRY AGAIN', 872, 92);
    ctx.fillStyle = '#fff8df';
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillText('PRESS GRIP/SPACE', 872, 142);
    ctx.fillText(ok ? 'FOR NEXT STAGE' : 'TO RETRY STAGE', 872, 174);
  } else if (gpState.mode === 'timeTrial') {
    const flares = player.ttFlaresLeft || 0;
    ctx.fillStyle = flares > 0 ? '#f97316' : '#64748b';
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.fillText('SOLAR FLARES', 872, 68);
    ctx.fillStyle = '#fff8df';
    ctx.font = '900 42px system-ui, sans-serif';
    ctx.fillText(`${flares} / 3`, 872, 118);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.fillText(ghostState.pb.active ? 'CYAN: PB GHOST ON' : 'CYAN: NO PB YET', 872, 152);
    ctx.fillStyle = '#f5c542';
    ctx.fillText(ghostState.rival.active ? `GOLD: ${ghostState.rival.callsign}` : 'GOLD: DEV GHOST', 872, 180);
    ctx.fillStyle = socialState.online ? '#10b981' : '#cbd5e1';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(`PILOT: ${sanitizeCallsign(saveData.callsign)}`, 872, 206);
  } else if (player.rouletteTimer > 0) {
    const wDef = WEAPON_DEFS[WEAPON_KEYS[player.rouletteDisplayIdx]];
    ctx.fillStyle = wDef.color;
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText('SCANNING...', 872, 82);
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.fillText(wDef.name, 872, 140);
  } else if (player.item) {
    const wDef = WEAPON_DEFS[player.item];
    ctx.fillStyle = player.weaponOvercharged ? '#fef08a' : wDef.color;
    ctx.font = '900 26px system-ui, sans-serif';
    ctx.fillText(player.weaponOvercharged ? `⚡ ${wDef.name}` : wDef.name, 872, 98);
    ctx.fillStyle = tactileState.lockedRival || tactileState.lockedHazard ? '#f5c542' : '#fff8df';
    ctx.font = '700 19px system-ui, sans-serif';
    const aimStatus = tactileState.lockedRival
      ? `LOCK: ${tactileState.lockedRival.def.short}`
      : tactileState.lockedHazard
      ? tactileState.lockedHazard.isCrystalLock
        ? 'LOCK: CRYSTAL GATE'
        : 'LOCK: HAZARD'
      : player.weaponOvercharged
      ? 'OVERCHARGED +25%'
      : tactileState.isRearAim
      ? 'REAR AIM ACTIVE'
      : wDef.hint;
    ctx.fillText(aimStatus, 872, 140);
    ctx.fillStyle = '#f5c542';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(
      gpState.controlMode === 'tactile' && tactileState.aimHand
        ? '[WRIST TRIGGER]'
        : player.weaponOvercharged
        ? '[E / GRIP FIRE ⚡]'
        : '[E: FIRE · G: OVERCHARGE]',
      872,
      188
    );
  } else if (player.aegisTimer > 0) {
    ctx.fillStyle = '#f5c542';
    ctx.font = '900 28px system-ui, sans-serif';
    ctx.fillText('AEGIS ACTIVE', 872, 115);
    ctx.font = '800 32px system-ui, sans-serif';
    ctx.fillText(`${player.aegisTimer.toFixed(1)}s`, 872, 165);
  } else {
    ctx.fillStyle = '#9ca3af';
    ctx.font = '700 21px system-ui, sans-serif';
    ctx.fillText(`☀ ${saveData.solarShards || 0} SHARDS`, 872, 62);
    const pBars = getComputedPlayerStats(saveData.selectedSkiff).bars;
    const miniStats = [
      ['SPD', pBars.topSpeed, '#38bdf8'],
      ['ACC', pBars.accel, '#f59e0b'],
      ['DRF', pBars.drift, '#c084fc'],
      ['LFT', pBars.lift, '#10b981'],
    ];
    ctx.textAlign = 'left';
    miniStats.forEach(([lbl, pct, col], idx) => {
      const by = 84 + idx * 31;
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '800 16px system-ui, sans-serif';
      ctx.fillText(lbl, 764, by + 13);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(810, by, 168, 13);
      ctx.fillStyle = col;
      ctx.fillRect(810, by, (168 * pct) / 100, 13);
    });
    ctx.textAlign = 'center';
  }

  const activeRadio = worldState.activeRadioCallout;
  if (activeRadio && activeRadio.timer > 0 && gpState.phase === 'racing') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(24, 194, 704, 42);
    ctx.strokeStyle = activeRadio.hex || '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 194, 704, 42);
    ctx.textAlign = 'left';
    ctx.fillStyle = activeRadio.hex || '#38bdf8';
    ctx.font = '900 17px system-ui, sans-serif';
    ctx.fillText(`[COMMS · ${activeRadio.name}]`, 36, 221);
    ctx.fillStyle = '#fff8df';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(activeRadio.text, 198, 221, 518);
  } else if (gpState.phase === 'countdown') {
    const cNum = Math.ceil(gpState.countdown);
    ctx.fillStyle = '#f5c542';
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LAUNCH IN ${cNum}...`, 32, 214);
  } else if (player.gliding) {
    ctx.fillStyle = '#38bdf8';
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('GLIDER ACTIVE — LEFT STICK Y: PITCH', 32, 214);
  } else {
    ctx.fillStyle = '#d1c4e9';
    ctx.font = '600 19px system-ui, sans-serif';
    ctx.textAlign = 'left';
    const revHud = currentStage.isReverse ? ' [R]' : '';
    const cupHud = gpState.mode === 'cup' ? ` · ${gpState.cupPoints[player.def.id] || 0}P` : '';
    const clsHud = (CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc']).short;
    ctx.fillText(
      `${currentStage.short.toUpperCase()}${revHud} · ${clsHud}${cupHud} · ${sanitizeCallsign(saveData.callsign)}`,
      32,
      214
    );
  }

  hudTex.needsUpdate = true;

  if (domTelemetry) {
    if (gpState.phase === 'tutorial') {
      domTelemetry.textContent = `Proving Ground Flight Check · Speed: ${kmh} km/h · ☀ ${saveData.solarShards || 0} · FPS: ${fps}`;
    } else if (gpState.mode === 'timeTrial') {
      const rivalDelta =
        ghostState.rival.active && gpState.phase === 'racing'
          ? ghostState.rival.liveDeltaSec
          : ghostState.lastSplitDelta;
      const splitStr =
        rivalDelta !== null && Number.isFinite(rivalDelta)
          ? ` · Rival: ${rivalDelta <= 0 ? '' : '+'}${rivalDelta.toFixed(2)}s`
          : '';
      domTelemetry.textContent = `Pilot: ${sanitizeCallsign(saveData.callsign)} · Time: ${gpState.raceClock.toFixed(2)}s${splitStr} · Lap: ${dispLap}/${TOTAL_LAPS} · Speed: ${kmh} km/h · Flares: ${player.ttFlaresLeft || 0}/3 · FPS: ${fps}`;
    } else {
      const cupDom = gpState.mode === 'cup' ? ` · Cup: ${gpState.cupPoints[player.def.id] || 0} pts` : '';
      domTelemetry.textContent = `Rank: ${ordinal(player.rank)}/4 · Lap: ${dispLap}/${TOTAL_LAPS} · Speed: ${kmh} km/h · Weapon: ${
        player.item ? WEAPON_DEFS[player.item].name : 'None'
      }${cupDom} · ☀ ${saveData.solarShards || 0} · FPS: ${fps}`;
    }
  }
}

// ---------------------------------------------------------------------------
// Wire Event Listeners & World Callbacks
// ---------------------------------------------------------------------------
outHeadphonesBtn?.addEventListener('click', () => {
  sound.unlock();
  setAudioOutputMode('headphones');
});
outSpeakersBtn?.addEventListener('click', () => {
  sound.unlock();
  setAudioOutputMode('speakers');
});
btnAudioOutput?.addEventListener('click', () => {
  sound.unlock();
  setAudioOutputMode(saveData.audioOutputMode === 'headphones' ? 'speakers' : 'headphones');
});

ctrlTactileBtn?.addEventListener('click', () => {
  sound.unlock();
  setControlMode('tactile');
});
ctrlArcadeBtn?.addEventListener('click', () => {
  sound.unlock();
  setControlMode('arcade');
});
btnCtrlMode?.addEventListener('click', () => {
  sound.unlock();
  setControlMode(gpState.controlMode === 'tactile' ? 'arcade' : 'tactile');
});

modeCupBtn?.addEventListener('click', () => {
  sound.unlock();
  setRaceMode('cup');
});
modeSingleBtn?.addEventListener('click', () => {
  sound.unlock();
  setRaceMode('single');
});
modeTTBtn?.addEventListener('click', () => {
  sound.unlock();
  setRaceMode('timeTrial');
});
class150Btn?.addEventListener('click', () => {
  sound.unlock();
  setCupClass('150cc');
});
class200Btn?.addEventListener('click', () => {
  sound.unlock();
  setCupClass('200cc');
});
classMirrorBtn?.addEventListener('click', () => {
  sound.unlock();
  setCupClass('200cc_mirror');
});
dirFwdBtn?.addEventListener('click', () => {
  sound.unlock();
  setTrackDirection(false);
});
dirRevBtn?.addEventListener('click', () => {
  sound.unlock();
  setTrackDirection(true);
});
weatherDayBtn?.addEventListener('click', () => {
  sound.unlock();
  setWeatherMode('day');
});
weatherStormBtn?.addEventListener('click', () => {
  sound.unlock();
  setWeatherMode('nightStorm');
});

debugUnlockToggle?.addEventListener('change', () => {
  gpState.debugUnlockAll = debugUnlockToggle.checked;
  renderSkiffSelector();
  renderStageButtons();
  renderWorkshopUI();
});

playDesktopBtn?.addEventListener('click', () => {
  document.activeElement?.blur?.();
  if (gpState.mode === 'cup') startGrandPrixCup();
  else startStageRace(gpState.stageIndex);
});
document.getElementById('top-bar')?.addEventListener('click', (e) => {
  if (e.target?.closest?.('button')) e.target.closest('button').blur();
});
btnPause?.addEventListener('click', () => {
  sound.unlock();
  togglePauseMenu();
});
btnOpenMenu?.addEventListener('click', returnToHangar);
btnReturnMenu?.addEventListener('click', returnToHangar);
btnHangarAudio?.addEventListener('click', () => {
  sound.unlock();
  sound.setMuted(!sound.muted);
  if (btnAudio) btnAudio.textContent = sound.muted ? 'Audio: Off' : 'Audio: On';
  syncOverlayVisibility();
});
btnWelcomeTutorial?.addEventListener('click', launchTutorialWithFade);
btnWelcomeSkip?.addEventListener('click', () => {
  sound.unlock();
  skipTutorial();
  syncOverlayVisibility();
});
btnDockTutorial?.addEventListener('click', launchTutorialWithFade);
btnDockLaunch?.addEventListener('click', () => triggerHangarLaunch());
btnSkipTutorial?.addEventListener('click', () => {
  skipTutorial();
  returnToHangar();
});
hangarDock?.addEventListener('click', (e) => {
  const btn = e.target?.closest?.('[data-station]');
  if (!btn) return;
  sound.unlock();
  sound.playButtonChime(660);
  setHangarStation(btn.getAttribute('data-station'));
  btn.blur();
});
btnToggleVrLb?.addEventListener('click', () => {
  sound.unlock();
  toggleVRSocialTerminal();
});
btnRecenter?.addEventListener('click', () => {
  recenterSeatedView();
});
btnAudio?.addEventListener('click', () => {
  sound.unlock();
  sound.setMuted(!sound.muted);
  if (btnAudio) btnAudio.textContent = sound.muted ? 'Audio: Off' : 'Audio: On';
  syncOverlayVisibility();
});
musicVolInput?.addEventListener('input', () => {
  sound.unlock();
  const v = clamp(Number(musicVolInput.value) / 100, 0, 1);
  saveData.musicVolume = v;
  persistSaveData();
  sound.setMusicVolume(v);
});
sfxVolInput?.addEventListener('input', () => {
  sound.unlock();
  const v = clamp(Number(sfxVolInput.value) / 100, 0, 1);
  saveData.sfxVolume = v;
  persistSaveData();
  sound.setSfxVolume(v);
});
for (const slider of [musicVolInput, sfxVolInput]) {
  slider?.addEventListener('change', () => slider.blur());
  slider?.addEventListener('pointerup', () => slider.blur());
}
// Persistent user-gesture Web Audio unlock/resume for Meta Quest 3S, desktop, and iOS Safari
['pointerdown', 'touchstart', 'keydown'].forEach((evt) => {
  window.addEventListener(evt, () => sound.unlock(), { passive: true });
});
btnRetryStage?.addEventListener('click', () => {
  document.activeElement?.blur?.();
  if (gpState.phase === 'tutorial') launchTutorialWithFade();
  else if (gpState.phase === 'podium') startGrandPrixCup();
  else startStageRace(gpState.stageIndex);
});
btnNextStage?.addEventListener('click', () => {
  document.activeElement?.blur?.();
  if (gpState.phase === 'tutorial') {
    startStageRace(gpState.stageIndex);
  } else {
    handlePostRaceTrigger();
  }
});

window.addEventListener('keydown', (e) => {
  if (
    e.target &&
    (e.target.tagName === 'TEXTAREA' ||
      e.target.isContentEditable ||
      (e.target.tagName === 'INPUT' && e.target.type !== 'range'))
  ) {
    return;
  }
  if (e.code === 'MetaLeft' || e.code === 'MetaRight') {
    keys.clear();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (
    gpState.phase !== 'hangar' &&
    (e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space')
  ) {
    e.preventDefault();
  }
  sound.unlock();
  keys.add(e.code);
  if ((e.code === 'Escape' || e.code === 'KeyP') && !e.repeat) {
    togglePauseMenu();
  } else if (e.code === 'KeyM') {
    sound.setMuted(!sound.muted);
    if (btnAudio) btnAudio.textContent = sound.muted ? 'Audio: Off' : 'Audio: On';
    syncOverlayVisibility();
  } else if (e.code === 'KeyH' && !e.repeat) {
    if (gpState.phase !== 'hangar') triggerAdinkraHorn();
  } else if (e.code === 'KeyC' && !e.repeat) {
    setControlMode(gpState.controlMode === 'tactile' ? 'arcade' : 'tactile');
  } else if (e.code === 'KeyL' && !e.repeat) {
    if (gpState.phase !== 'hangar') toggleVRSocialTerminal();
  } else if (e.code === 'KeyR' && !e.repeat) {
    if (gpState.phase === 'racing' || gpState.phase === 'tutorial') {
      recenterSeatedView();
    }
  } else if (e.code === 'KeyG' && !e.repeat) {
    if (!gpState.paused && (gpState.phase === 'racing' || gpState.phase === 'tutorial') && player) {
      if (player.item && player.rouletteTimer <= 0 && !player.weaponOvercharged) {
        player.weaponOvercharged = true;
        sound.playOverchargeSlotted();
        showBanner('SOLAR CAPACITOR SLOTTED — WEAPON OVERCHARGED (+25%)!', 1.25);
      }
    }
  } else if (e.code === 'KeyV' && !e.repeat) {
    if (!gpState.paused && (gpState.phase === 'racing' || gpState.phase === 'tutorial') && player) {
      triggerEmergencyVent(player);
    }
  } else if ((e.code === 'KeyE' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
    if (gpState.paused) return;
    if ((gpState.phase === 'racing' || gpState.phase === 'tutorial') && player) {
      if (gpState.phase === 'tutorial' && tutorialState.step === 4) returnToHangar();
      else useEquippedWeapon(player, keys.has('KeyX'));
    } else if (gpState.phase === 'finished' || gpState.phase === 'podium') {
      handlePostRaceTrigger();
    }
  } else if (e.code === 'Space' && !e.repeat) {
    if (gpState.paused) return;
    if (gpState.phase === 'finished' || gpState.phase === 'podium') {
      handlePostRaceTrigger();
    } else if (gpState.phase === 'tutorial' && tutorialState.step === 4) {
      returnToHangar();
    }
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  keys.clear();
  mouseLook.dragging = false;
});
window.addEventListener('pointercancel', () => {
  mouseLook.dragging = false;
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    keys.clear();
    mouseLook.dragging = false;
  }
});

renderer.domElement.addEventListener('pointerdown', (e) => {
  if (renderer.xr.isPresenting) return;
  sound.unlock();
  const rect = renderer.domElement.getBoundingClientRect();
  _vrMouseNDC.set(
    ((e.clientX - rect.left) / rect.width) * 2 - 1,
    -((e.clientY - rect.top) / rect.height) * 2 + 1
  );
  _vrRaycaster.setFromCamera(_vrMouseNDC, camera);

  if (pauseMenuGroup.visible) {
    const hits = intersectVrObject(pauseMenuPlane);
    if (hits.length > 0 && hits[0].uv) {
      const cx = hits[0].uv.x * 1024;
      const cy = (1 - hits[0].uv.y) * 680;
      if (handlePauseMenuClick(cx, cy)) return;
    }
  }
  if (gpState.phase === 'hangar' && handleHangarPointerClick(_vrRaycaster)) {
    return;
  }
  if (vrSocialTerminal.visible) {
    const hits = intersectVrObject(vrSocialPlane);
    if (hits.length > 0 && hits[0].uv) {
      const cx = hits[0].uv.x * 1024;
      const cy = (1 - hits[0].uv.y) * 680;
      if (handleVRTerminalCanvasClick(cx, cy)) return;
    }
  }
  mouseLook.dragging = true;
});
window.addEventListener('pointerup', () => {
  mouseLook.dragging = false;
});
window.addEventListener('mousemove', (e) => {
  if (renderer.xr.isPresenting) return;
  if (!mouseLook.dragging) {
    const rect = renderer.domElement.getBoundingClientRect();
    _vrMouseNDC.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1
    );
    _vrRaycaster.setFromCamera(_vrMouseNDC, camera);
    if (pauseMenuGroup.visible) {
      const hits = intersectVrObject(pauseMenuPlane);
      if (hits.length > 0 && hits[0].uv) {
        updatePauseMenuHover(hits[0].uv.x * 1024, (1 - hits[0].uv.y) * 680);
      }
    } else if (gpState.phase === 'hangar') {
      handleHangarPointerMove(_vrRaycaster);
    }
    return;
  }
  if (gpState.phase === 'hangar') {
    hangarState.targetYaw -= e.movementX * 0.0028;
    mouseLook.pitch = clamp(mouseLook.pitch - e.movementY * 0.002, -0.55, 0.55);
  } else {
    mouseLook.yaw = clamp(mouseLook.yaw - e.movementX * 0.0024, -1.35, 1.35);
    mouseLook.pitch = clamp(mouseLook.pitch - e.movementY * 0.002, -0.65, 0.75);
  }
});

renderer.xr.addEventListener('sessionstart', () => {
  sound.unlock();
  renderer.xr.setFoveation?.(1);
  gpState.xrCalibrated = false;
  gpState.xrRecenterPending = true;
  if (playerSkiffBody) playerSkiffBody.position.set(0, 0, 0);
  syncOverlayVisibility();
  if (desktopGauntletL) desktopGauntletL.visible = false;
  if (desktopGauntletR) desktopGauntletR.visible = false;
});

renderer.xr.addEventListener('sessionend', () => {
  if (desktopGauntletL) desktopGauntletL.visible = true;
  if (desktopGauntletR) desktopGauntletR.visible = true;
  xrSpaceRig.position.set(0, 0, 0);
  xrSpaceRig.rotation.set(0, 0, 0);
  cockpitRig.position.set(0, 0, 0);
  cockpitRig.rotation.set(0, 0, 0);
  camera.position.fromArray(CAMERA_CONFIG.DESKTOP_EYE_POS);
  camera.rotation.order = 'YXZ';
  camera.rotation.set(0, 0, 0);
  mouseLook.yaw = 0;
  mouseLook.pitch = 0;
  syncOverlayVisibility();
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Wire shared worldState callbacks
worldState.onRenderCupTrophyBanner = renderCupTrophyBanner;
worldState.onApplyPlayerSkiffStyle = applyPlayerSkiffStyle;
worldState.onBuildStageEnvironment = buildStageEnvironment;
worldState.onPlaceRacersOnGrid = placeRacersOnGrid;
worldState.onRefreshVariantControlsUI = refreshVariantControlsUI;
worldState.onRenderStageButtons = renderStageButtons;
worldState.onSetRaceMode = setRaceMode;
worldState.onSetCupClass = setCupClass;
worldState.onSetTrackDirection = setTrackDirection;
worldState.onSetWeatherMode = setWeatherMode;
worldState.onRenderGlobalLeaderboardUI = renderGlobalLeaderboardUI;
worldState.onMarkVRSocialTerminalDirty = markVRSocialTerminalDirty;
worldState.onRenderPilotCallsignUI = renderPilotCallsignUI;
worldState.onShowBanner = showBanner;
worldState.onFinishPlayerRace = finishPlayerRace;
worldState.onCheckProgressionUnlocks = checkProgressionUnlocks;
worldState.onPodiumEntered = handlePodiumModalUpdate;
worldState.onTogglePause = togglePauseMenu;
worldState.onRecenterView = recenterSeatedView;
worldState.onStartTutorial = launchTutorialWithFade;
worldState.onRestartCurrentRace = () => startStageRace(gpState.stageIndex);
worldState.onSkipTutorial = () => {
  skipTutorial();
  returnToHangar();
};
worldState.onReturnToHangar = returnToHangar;
worldState.onApplyComfortSettings = () => {
  setControlMode(saveData.controlMode);
  setAudioOutputMode(saveData.audioOutputMode);
  syncOverlayVisibility();
};
worldState.onMarkHangarDirty = markAllHangarConsolesDirty;
worldState.onTutorialCompletedUI = (bonus) => {
  syncOverlayVisibility();
  if (!renderer.xr.isPresenting && resultModal && resultTitle && resultSub && standingsList) {
    resultRankCelebration?.classList.add('hidden');
    resultChallengeCard?.classList.add('hidden');
    resultTitle.textContent = 'ROOKIE FLIGHT CHECK COMPLETE!';
    resultSub.textContent =
      bonus > 0
        ? `All 4 Proving Ground drills passed! Awarded +${bonus} ☀ Solar Shards (Total: ${saveData.solarShards} ☀).`
        : 'All 4 Proving Ground flight drills verified!';
    standingsList.innerHTML = [
      ['1. Steering & Adinkra Gates', '3 / 3 PASSED'],
      ['2. Stage 2 Power-Drift Boost', 'RELEASED'],
      ['3. Solar Glider Sky Ring', 'CLEARED'],
      ['4. Wrist-Cannon Target Drones', '3 / 3 BLASTED'],
    ]
      .map(
        ([l, r]) =>
          `<div class="standing-row player"><span>${l}</span><span class="cup-points-badge">${r}</span></div>`
      )
      .join('');
    if (btnRetryStage) btnRetryStage.textContent = 'Replay Flight Check';
    if (btnNextStage) {
      btnNextStage.textContent = 'Launch Stage 1 Race';
      btnNextStage.style.display = '';
    }
    resultModal.classList.remove('hidden');
  }
};
bindTerminalHooks({ onStartStageRace: startStageRace, btnToggleVrLb });

// =========================================================================
// 12. ASYNC ASSET BOOT & MAIN WEBXR ANIMATION LOOP
// =========================================================================
let lastTime = performance.now();
let physicsAccumulator = 0;
let fpsFrames = 0;
let fpsTimer = 0;
let currentFps = 90;
const _hangarMoveVec = new THREE.Vector3();
const _hangarUpdateOptions = { desktopMoveVec: _hangarMoveVec, freeMoveActive: false };
const _skiffAudioParams = {
  speedNorm: 0,
  accelNorm: 0,
  throttle: 0,
  isRacing: false,
  isBoosting: false,
  isDrifting: false,
  driftCharge: 0,
  driftSlip: 0,
  surfaceZone: 'normal',
  isWet: false,
};
const _hapticUpdateParams = {
  dt: 0,
  now: 0,
  isRacing: false,
  speedNorm: 0,
  isDrifting: false,
  driftDir: 0,
  driftSlip: 0,
  isScraping: false,
  scrapeSide: 'right',
};

function animate(now) {
  const dt = Math.min(Math.max(0, (now - lastTime) / 1000), PHYSICS_CONFIG.MAX_FRAME_DT);
  lastTime = now;
  if (!graphicsState.bootComplete) return;

  updateFadeTransition(dt);

  const currentStage = getCurrentStage();
  const inHangar = gpState.phase === 'hangar' || gpState.phase === 'launching';

  if (renderer.xr.isPresenting) {
    const xrCam = renderer.xr.getCamera();
    const hasHeadPose =
      camera.position.lengthSq() > 0.0001 ||
      Math.abs(camera.quaternion.w) < 0.999999 ||
      xrCam.position.lengthSq() > 0.0001;
    if ((!gpState.xrCalibrated || gpState.xrRecenterPending) && hasHeadPose) {
      if (gpState.xrRecenterPending) {
        _xrHeadFwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
        const headYaw = Math.atan2(-_xrHeadFwd.x, -_xrHeadFwd.z);
        xrSpaceRig.rotation.set(0, -headYaw, 0);
        _xrHeadPos.set(camera.position.x, 0, camera.position.z).applyAxisAngle(_up, -headYaw);
        gpState.xrRecenterPending = false;
      } else {
        const keepYaw = xrSpaceRig.rotation.y;
        _xrHeadPos.set(camera.position.x, 0, camera.position.z).applyAxisAngle(_up, keepYaw);
      }
      xrSpaceRig.position.set(
        -_xrHeadPos.x,
        inHangar ? 0 : clamp(CAMERA_CONFIG.XR_SEATED_EYE_Y - camera.position.y, -0.75, 0.55),
        (inHangar ? 0 : CAMERA_CONFIG.XR_SEATED_EYE_Z) - _xrHeadPos.z
      );
      cockpitRig.position.set(0, 0, 0);
      gpState.xrCalibrated = true;
    }
  } else {
    if (
      !mouseLook.dragging &&
      (gpState.phase === 'racing' || gpState.phase === 'tutorial') &&
      !gpState.paused &&
      !vrSocialTerminal.visible
    ) {
      mouseLook.yaw = lerp(mouseLook.yaw, 0, clamp(dt * 3.5, 0, 1));
      mouseLook.pitch = lerp(mouseLook.pitch, 0, clamp(dt * 3.5, 0, 1));
      if (Math.abs(mouseLook.yaw) < 0.001) mouseLook.yaw = 0;
      if (Math.abs(mouseLook.pitch) < 0.001) mouseLook.pitch = 0;
    }
    camera.rotation.order = 'YXZ';
    camera.rotation.y = mouseLook.yaw;
    camera.rotation.x = mouseLook.pitch;

    // Desktop-only speed-reactive FOV (65 -> 78 deg) & subtle boost/drift dashboard vibration (strictly locked in VR)
    const isDriving = (gpState.phase === 'racing' || gpState.phase === 'tutorial') && !gpState.paused;
    let targetFov = inHangar ? CAMERA_CONFIG.DESKTOP_HANGAR_FOV : CAMERA_CONFIG.DESKTOP_BASE_FOV;
    if (isDriving && player) {
      const spdFrac = clamp(Math.abs(player.speed) / 56, 0, 1);
      const boostBump = player.boostTimer > 0 ? 7.5 : 0;
      const driftBump =
        player.drifting && player.driftCharge >= PHYSICS_CONFIG.DRIFT_FOV_THRESHOLD_SEC
          ? 3.5
          : 0;
      targetFov = clamp(
        CAMERA_CONFIG.DESKTOP_BASE_FOV + spdFrac * 5.5 + boostBump + driftBump,
        CAMERA_CONFIG.DESKTOP_BASE_FOV,
        CAMERA_CONFIG.DESKTOP_MAX_FOV
      );
    }
    const nextFov = lerp(camera.fov, targetFov, clamp(dt * 6.5, 0, 1));
    if (Math.abs(nextFov - camera.fov) > 0.02) {
      camera.fov = nextFov;
      camera.updateProjectionMatrix();
    }
    if (playerSkiffBody) {
      if (
        isDriving &&
        player &&
        (player.boostTimer > 0 ||
          (player.drifting && player.driftCharge >= PHYSICS_CONFIG.DRIFT_STAGE_1_SEC))
      ) {
        const vibAmp = player.boostTimer > 0 ? 0.0042 : 0.0022;
        playerSkiffBody.position.x = Math.sin(now * 0.065) * vibAmp;
        playerSkiffBody.position.y = Math.cos(now * 0.082) * vibAmp * 0.75;
      } else {
        playerSkiffBody.position.x = lerp(playerSkiffBody.position.x, 0, clamp(dt * 12, 0, 1));
        playerSkiffBody.position.y = lerp(playerSkiffBody.position.y, 0, clamp(dt * 12, 0, 1));
      }
    }
  }

  const secNow = now * 0.001;
  globalShaderTime.value = secNow;
  aegisUniforms.uTime.value = secNow;

  if (sound.ctx && sound.ctx.state === 'running') {
    const activeCam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
    sound.syncListenerToCamera(activeCam);
  }

  if (inHangar) {
    _hangarMoveVec.set(
      (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0),
      0,
      (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) - (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0)
    );
    _hangarUpdateOptions.freeMoveActive = _hangarMoveVec.lengthSq() > 0.001;
    updateHangar(dt, now, _hangarUpdateOptions);
    updateComfortVignette(dt, player, false);
    sound.updateSoundtrack(dt, false);
    renderer.render(scene, camera);
    return;
  }

  if (gpState.paused) {
    renderPauseMenu();
    readPlayerInputs(dt, now);
    updateComfortVignette(dt, player, false);
    sound.updateSoundtrack(dt, gpState.phase === 'racing');
    renderer.render(scene, camera);
    return;
  }

  const activeRadio = worldState.activeRadioCallout;
  if (activeRadio && activeRadio.timer > 0 && gpState.phase === 'racing') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
    ctx.fillRect(24, 194, 704, 42);
    ctx.strokeStyle = activeRadio.hex || '#38bdf8';
    ctx.lineWidth = 3;
    ctx.strokeRect(24, 194, 704, 42);
    ctx.textAlign = 'left';
    ctx.fillStyle = activeRadio.hex || '#38bdf8';
    ctx.font = '900 17px system-ui, sans-serif';
    ctx.fillText(`[COMMS · ${activeRadio.name}]`, 36, 221);
    ctx.fillStyle = '#fff8df';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.fillText(activeRadio.text, 198, 221, 518);
  } else if (gpState.phase === 'countdown') {
    gpState.countdown -= dt;
    const whole = Math.ceil(gpState.countdown);
    if (whole < gpState.lastBeepWhole && whole >= 1) {
      gpState.lastBeepWhole = whole;
      sound.playCountdownBeep(false);
      showBanner(String(whole), 0.9);
    }
    if (gpState.countdown <= 0) {
      gpState.phase = 'racing';
      sound.playCountdownBeep(true);
      sound.startRaceMusic({ restart: true });
      showBanner('DRIFT GO!', 1.1);
      pulseAllHaptics(0.6, 80);
    }
  } else if (gpState.phase === 'racing') {
    gpState.raceClock += dt;
  }
  if (gpState.radioCooldown > 0) {
    gpState.radioCooldown = Math.max(0, gpState.radioCooldown - dt);
  }
  if (worldState.activeRadioCallout) {
    worldState.activeRadioCallout.timer -= dt;
    if (worldState.activeRadioCallout.timer <= 0) {
      worldState.activeRadioCallout = null;
    }
  }

  if (bannerTimer > 0) {
    bannerTimer -= dt;
    if (bannerTimer <= 0 && centerAnnounce) centerAnnounce.textContent = '';
  }

  const playerInput = readPlayerInputs(dt, now);

  if (gpState.phase === 'podium') {
    physicsAccumulator = 0;
    updatePodiumCelebration(dt, now);
    updateCombatEntities(dt);
  } else {
    // Deterministic fixed-timestep physics integration (90 Hz Quest 3S cadence, max 4 substeps)
    physicsAccumulator = Math.min(physicsAccumulator + dt, PHYSICS_CONFIG.FIXED_DT * PHYSICS_CONFIG.MAX_SUBSTEPS);
    let steps = 0;
    while (physicsAccumulator >= PHYSICS_CONFIG.FIXED_DT && steps < PHYSICS_CONFIG.MAX_SUBSTEPS) {
      for (const r of racers) {
        if ((gpState.mode === 'timeTrial' || gpState.phase === 'tutorial') && !r.def.isPlayer) continue;
        updateRacerPhysics(r, PHYSICS_CONFIG.FIXED_DT, r.def.isPlayer ? playerInput : null);
      }
      physicsAccumulator -= PHYSICS_CONFIG.FIXED_DT;
      steps++;
    }
    if (gpState.mode === 'timeTrial' && gpState.phase !== 'tutorial') {
      recordTimeTrialGhostSample(dt);
      updateGhostRacer(gpState.raceClock, dt);
    }

    if (gpState.phase === 'racing' || gpState.phase === 'finished' || gpState.phase === 'tutorial') {
      updateCombatEntities(dt);
    }

    if (gpState.phase === 'tutorial') {
      updateTutorial(dt, now, player);
      const tutStat = getTutorialHudStatus();
      if (tutStat && tutorialState.step < 4) {
        if (tutStepTitle) tutStepTitle.textContent = tutStat.title;
        if (tutStepDetail) tutStepDetail.textContent = tutStat.detail;
      } else if (tutorialHud && tutorialState.step >= 4) {
        tutorialHud.classList.add('hidden');
      }
    }

    updateStageHazards(dt, now);
    updateRankingsAndTags();
  }

  if (player) {
    updateSunShadowTarget(player.pos);
    updateComfortVignette(
      dt,
      player,
      gpState.phase === 'racing' || gpState.phase === 'tutorial'
    );
  }

  if (currentStage.hasLightning && gpState.phase !== 'podium') {
    gpState.lightningTimer -= dt;
    if (gpState.lightningTimer <= 0) {
      gpState.lightningTimer = 3.2 + Math.random() * 4.5;
      gpState.lightningFlash = 1.0;
    }
    gpState.lightningFlash = Math.max(0, gpState.lightningFlash - dt * 3.8);
    skyUniforms.uLightning.value = gpState.lightningFlash;
    dirLight.intensity = currentStage.dirIntensity + gpState.lightningFlash * 2.4;
  } else {
    skyUniforms.uLightning.value = 0;
  }

  updateStageAnimations(dt, now);
  updateVFXPools(dt);
  updateCockpitRadar();
  updateCockpitMotes(dt, now);
  updateWindLines(dt);

  if (sound.ctx && sound.ctx.state === 'running') {
    sound.attachRivalAudio(racers);
  }
  const activeRun = gpState.phase === 'racing' || gpState.phase === 'tutorial';
  if (player) {
    const accelNorm = clamp((player.speed - player.prevSpeed) / Math.max(dt, 0.001) / 35, -0.5, 1.2);
    player.prevSpeed = player.speed;
    const surfaceZone = worldState.trackZones?.[player.segIdx] || 'normal';
    _skiffAudioParams.speedNorm = Math.abs(player.speed) / 52;
    _skiffAudioParams.accelNorm = accelNorm;
    _skiffAudioParams.throttle = clamp(
      Math.max(playerInput.throttle, tactileState.throttleValue),
      0,
      1
    );
    _skiffAudioParams.isRacing = activeRun;
    _skiffAudioParams.isBoosting = player.boostTimer > 0;
    _skiffAudioParams.isDrifting = player.drifting;
    _skiffAudioParams.driftCharge = player.driftCharge;
    _skiffAudioParams.driftSlip = player.drifting
      ? Math.abs(player.bank) / PHYSICS_CONFIG.MAX_BANK_RAD
      : 0;
    _skiffAudioParams.surfaceZone = surfaceZone;
    _skiffAudioParams.isWet = Boolean(currentStage?.isNightStorm || currentStage?.theme === 'victoria');
    sound.updateSkiffAudio(_skiffAudioParams);
    sound.updateWallScrape(player.isWallScraping && activeRun, Math.abs(player.speed) / 52);
    sound.updateAegisHum(player.aegisTimer > 0 && activeRun);
    sound.updateRivalAudio(racers, player, gpState.phase === 'racing' && gpState.mode !== 'timeTrial');
    sound.syncSpatialCombatAudio(
      activeProjectiles,
      activeEmps,
      stageHazards,
      player,
      activeRun,
      now
    );
    sound.updateSoundtrack(dt, gpState.phase === 'racing');
    _hapticUpdateParams.dt = dt;
    _hapticUpdateParams.now = now;
    _hapticUpdateParams.isRacing = activeRun;
    _hapticUpdateParams.speedNorm = Math.abs(player.speed) / 52;
    _hapticUpdateParams.isDrifting = player.drifting;
    _hapticUpdateParams.driftDir = player.driftDir;
    _hapticUpdateParams.driftSlip = player.drifting
      ? clamp(Math.abs(player.bank) / PHYSICS_CONFIG.MAX_BANK_RAD + player.driftCharge * 0.25, 0, 1)
      : 0;
    _hapticUpdateParams.isScraping = player.isWallScraping;
    _hapticUpdateParams.scrapeSide = player.wallSide;
    haptics.updateContinuous(_hapticUpdateParams);
  }

  fpsFrames++;
  fpsTimer += dt;
  if (fpsTimer >= 0.5) {
    currentFps = Math.round(fpsFrames / fpsTimer);
    fpsFrames = 0;
    fpsTimer = 0;
  }
  hudTick += dt;
  if (hudTick >= 0.065) {
    hudTick = 0;
    renderCockpitDashboard(currentFps);
  }

  renderer.render(scene, camera);
}

window.__getRenderStats = () => {
  const currentStage = getCurrentStage();
  const activeCam = renderer.xr.isPresenting ? renderer.xr.getCamera() : camera;
  activeCam.getWorldDirection(_diagCamFwd);
  _diagSkiffFwd.set(0, 0, -1).applyQuaternion(playerSkiffRoot.quaternion).normalize();
  const forwardDot = _diagCamFwd.dot(_diagSkiffFwd);
  return {
    bootComplete: graphicsState.bootComplete,
    hdriLoaded: graphicsState.hdriLoaded,
    modelsLoaded: graphicsState.modelsLoaded,
    pbrSetsLoaded: graphicsState.pbrSetsLoaded,
    playerSkiffAttached: Boolean(worldState.playerSkiffBody && worldState.playerSkiffBody.parent === playerSkiffRoot),
    playerSkiffVisible: Boolean(worldState.playerSkiffBody?.visible),
    playerSkiffRootVisible: Boolean(playerSkiffRoot.visible),
    playerHeading: player?.heading ?? null,
    skiffRootYaw: playerSkiffRoot.rotation.y,
    cockpitRigYaw: cockpitRig.rotation.y,
    xrSpaceRigYaw: xrSpaceRig.rotation.y,
    cameraWorldForward: [_diagCamFwd.x, _diagCamFwd.y, _diagCamFwd.z],
    skiffForward: [_diagSkiffFwd.x, _diagSkiffFwd.y, _diagSkiffFwd.z],
    forwardDot,
    calls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    stage: currentStage?.short || '',
    variantTitle: currentStage?.variantTitle || '',
    isReverse: Boolean(currentStage?.isReverse),
    isMirror: Boolean(currentStage?.isMirror),
    isNightStorm: Boolean(currentStage?.isNightStorm),
    phase: gpState.phase,
    paused: gpState.paused,
    hangarStation: hangarState.station,
    tutorialStep: tutorialState.step,
    tutorialCompleted: Boolean(saveData.tutorialCompleted),
    vignetteLevel: saveData.vignetteLevel,
    horizonLock: Boolean(saveData.horizonLock),
    dominantHand: saveData.dominantHand,
    snapTurnMode: saveData.snapTurnMode,
    mode: gpState.mode,
    cupClass: gpState.cupClass,
    solarShards: saveData.solarShards,
    selectedSkiff: saveData.selectedSkiff,
    selectedLivery: saveData.selectedLivery,
    equippedParts: saveData.equippedParts,
    badges: saveData.badges,
    ghostActive: ghostState.active,
    ghostIsPB: ghostState.isPersonalBest,
    pbGhostActive: ghostState.pb.active,
    rivalGhostActive: ghostState.rival.active,
    rivalGhostLabel: ghostState.rival.label,
    pilotCallsign: sanitizeCallsign(saveData.callsign),
    onlineStatus: socialState.online,
    lastChallengeCode: socialState.lastChallengeCode,
    lastGlobalRank: socialState.lastSubmission?.rank ?? null,
    vrSocialTerminalOpen: vrSocialTerminal.visible,
    controlMode: gpState.controlMode,
    hazards: stageHazards.length,
    aerialShortcuts: activeAerialShortcuts.length,
    gliding: Boolean(player?.gliding),
    yokeGrabbed: tactileState.yokeGrabL || tactileState.yokeGrabR,
    throttleValue: tactileState.throttleValue,
    wristAimHand: tactileState.aimHand,
    lockedTarget: Boolean(tactileState.lockedRival || tactileState.lockedHazard),
    radarActive: Boolean(playerSkiffBody?.userData?.cockpitRadarGroup?.visible),
    audioOutputMode: sound.outputMode,
    stageReverb: sound.stageTheme,
    occludedEmitters: sound.lastOccMetrics.occludedCount,
    audioSamplesLoaded: sound.loadedSampleCount,
    audioAssetsLoaded: sound.audioAssetsLoaded,
    audioEngineMode: 'sample-dsp',
  };
};

async function boot() {
  if (assetStatusBadge) {
    assetStatusBadge.textContent = 'LOADING HDRI & CC0 PBR GLB ASSETS...';
  }
  await Promise.all([loadPBRTextureSets(), loadSculptedModels()]);
  upgradeSharedMaterialsWithPBR();

  playerSkiffBody = buildOpenCockpitMesh();
  applyCockpitHandedness(saveData.dominantHand, playerSkiffBody);
  desktopGauntletL = buildControllerGauntlet(true);
  desktopGauntletL.position.set(-0.28, 0.58, -0.52);
  desktopGauntletL.rotation.set(0.15, -0.1, 0.15);
  desktopGauntletR = buildControllerGauntlet(false);
  desktopGauntletR.position.set(0.28, 0.58, -0.52);
  desktopGauntletR.rotation.set(0.15, 0.1, -0.15);
  playerSkiffBody.add(desktopGauntletL, desktopGauntletR);
  worldState.desktopGauntletL = desktopGauntletL;
  worldState.desktopGauntletR = desktopGauntletR;

  initCockpitRadarBlips();
  initRacers();
  player = worldState.player;
  initDualGhosts();

  initHangarBay({
    onLaunchRace: launchSelectedFromHangar,
    onStartTutorial: launchTutorialWithFade,
    onSyncUI: syncOverlayVisibility,
  });

  setCupClass(saveData.cupClass || '150cc');
  setRaceMode('cup');
  setControlMode(saveData.controlMode);
  setAudioOutputMode(saveData.audioOutputMode);
  if (musicVolInput) {
    musicVolInput.value = String(Math.round((saveData.musicVolume ?? AUDIO_CONFIG.DEFAULT_MUSIC_VOLUME) * 100));
  }
  if (sfxVolInput) {
    sfxVolInput.value = String(Math.round((saveData.sfxVolume ?? AUDIO_CONFIG.DEFAULT_SFX_VOLUME) * 100));
  }
  sound.setMusicVolume(saveData.musicVolume ?? AUDIO_CONFIG.DEFAULT_MUSIC_VOLUME);
  sound.setSfxVolume(saveData.sfxVolume ?? AUDIO_CONFIG.DEFAULT_SFX_VOLUME);

  stageGroup.visible = false;
  enterHangarBay();
  isVrSupported = await detectDeviceAndConfigureCta({
    btnPrimary: btnSmartPrimaryCta,
    hintEl: ctaKeybindHint,
  });
  syncOverlayVisibility();
  fetchTrackLeaderboard();

  // Viral ?challenge=CODE deep-link support
  const urlChallengeCode = new URLSearchParams(window.location.search).get('challenge');
  if (urlChallengeCode && urlChallengeCode.trim().length >= 4) {
    loadChallengeByCode(urlChallengeCode).then((res) => {
      if (res?.ok && res.challenge) {
        const ch = res.challenge;
        syncOverlayVisibility();
        markAllHangarConsolesDirty();
        fetchTrackLeaderboard(true);
        const msg = `CHALLENGE ACCEPTED: Race ${ch.callsign}'s Holographic Ghost!`;
        if (challengeAcceptedBanner) {
          challengeAcceptedBanner.textContent = `${msg} (Click to Launch)`;
          challengeAcceptedBanner.classList.remove('hidden');
        }
        showBanner(msg, 3.2);
      }
    });
  }

  graphicsState.bootComplete = true;
  if (assetStatusBadge) {
    assetStatusBadge.textContent =
      graphicsState.modelsLoaded && graphicsState.pbrSetsLoaded
        ? 'CC0 GLB + PBR + HDRI IBL READY'
        : 'PROCEDURAL + PBR FALLBACK READY';
  }

  lastTime = performance.now();
  renderer.setAnimationLoop(animate);
}

boot();
