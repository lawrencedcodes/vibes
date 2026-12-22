/**
 * @fileoverview Frozen game definitions plus shared mutable runtime state and
 * preallocated Three.js scratch objects used to avoid render-loop allocations.
 */
import * as THREE from 'three';

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

export const TOTAL_LAPS = 3;
export const TRACK_SAMPLES = 360;
export const CUP_POINTS = [15, 12, 9, 6];
export const SAVE_KEY = 'sankofa_drift_vr_save_v1';
export const LOCAL_CHALLENGES_KEY = 'sankofa_local_challenges_v1';
export const CALLSIGN_PRESETS = ['SOLAR-01', 'SANKOFA', 'AKOMA', 'NYAME', 'ASHANTI', 'NUBIA'];

// Shared mutable world & runtime state (prevents circular ES module imports)
export const worldState = {
  currentStage: null,
  trackCurve: null,
  trackLength: 750,
  trackPts: [],
  trackTangents: [],
  trackBinormals: [],
  trackNormals: [],
  trackRolls: [],
  trackZones: [],
  trackZoneLocalT: [],
  trackArchSamples: new Set(),
  activeAerialShortcuts: [],
  stageHazards: [],
  itemBoxes: [],
  racers: [],
  player: null,
  renderer: null,
  scene: null,
  camera: null,
  cockpitRig: null,
  xrSpaceRig: null,
  playerSkiffRoot: null,
  playerSkiffBody: null,
  activeProjectiles: [],
  activeEmps: [],
  pbGhostMesh: null,
  pbGhostUniforms: null,
  rivalGhostMesh: null,
  rivalGhostUniforms: null,
  vrSocialTerminal: null,
  cupHoloBoard: null,
  hangarGroup: null,
  pauseMenuGroup: null,
  comfortQuad: null,
  xrControllers: [],
  desktopGauntletL: null,
  desktopGauntletR: null,
  wristReticleGroup: null,
  reticleOuter: null,
  reticleInner: null,
  reticleOuterMat: null,
  // Callbacks wired by main.js / modules
  onRenderCupTrophyBanner: null,
  onApplyPlayerSkiffStyle: null,
  onBuildStageEnvironment: null,
  onPlaceRacersOnGrid: null,
  onRefreshVariantControlsUI: null,
  onRenderStageButtons: null,
  onSetRaceMode: null,
  onSetCupClass: null,
  onSetTrackDirection: null,
  onSetWeatherMode: null,
  onRenderGlobalLeaderboardUI: null,
  onMarkVRSocialTerminalDirty: null,
  onRenderPilotCallsignUI: null,
  onShowBanner: null,
  onFinishPlayerRace: null,
  onRecordTimeTrialSectorSplit: null,
  onSetupTimeTrialGhost: null,
  onTogglePause: null,
  onRecenterView: null,
  onStartTutorial: null,
  onRestartCurrentRace: null,
  onSkipTutorial: null,
  onReturnToHangar: null,
  onApplyComfortSettings: null,
  onApplyCockpitErgonomics: null,
  onMarkHangarDirty: null,
  onTutorialDriftBoostReleased: null,
  onTutorialDroneDestroyed: null,
  onTutorialCompletedUI: null,
  activeRadioCallout: null,
  onRivalRadioCallout: null,
};

// Scratch math objects (zero GC churn inside render loop)
export const _v1 = new THREE.Vector3();
export const _v2 = new THREE.Vector3();
export const _v3 = new THREE.Vector3();
export const _v4 = new THREE.Vector3();
export const _v5 = new THREE.Vector3();
export const _q1 = new THREE.Quaternion();
export const _q2 = new THREE.Quaternion();
export const _m4 = new THREE.Matrix4();
export const _m4b = new THREE.Matrix4();
export const _up = new THREE.Vector3(0, 1, 0);
export const _color = new THREE.Color();

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function shortestAngleDiff(a, b) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function ordinal(n) {
  return n === 1 ? '1ST' : n === 2 ? '2ND' : n === 3 ? '3RD' : '4TH';
}

export function sanitizeCallsign(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 12);
  return cleaned.length >= 3 ? cleaned : 'SOLAR-01';
}

export const PLAYABLE_SKIFFS = [
  {
    id: 'kaelo',
    name: "Kaelo's Vanguard",
    fullTitle: "Kaelo's Balanced Vanguard Skiff",
    short: 'KAELO',
    role: 'Balanced Vanguard',
    primary: 0xdc2626,
    accent: 0xf5c542,
    rimHex: 0xffb703,
    cellHex: 0xc084fc,
    hex: '#ef4444',
    unlockHint: 'Starter Vanguard Skiff',
    stats: { topSpeed: 52.0, accel: 1.0, turnRate: 1.0, driftChargeMult: 1.0, boostMult: 1.0, mass: 1.0 },
    bars: 'SPD ★★★★☆ · DRF ★★★★☆ · HND ★★★★☆',
  },
  {
    id: 'zuri',
    name: "Zuri's Emerald",
    fullTitle: "Zuri's High-Drift Emerald Skiff",
    short: 'ZURI',
    role: 'High-Drift Agility',
    primary: 0x10b981,
    accent: 0xf5c542,
    rimHex: 0x34d399,
    cellHex: 0x38bdf8,
    hex: '#10b981',
    unlockHint: 'Finish Top 2 on any race',
    stats: { topSpeed: 50.8, accel: 1.12, turnRate: 1.18, driftChargeMult: 1.28, boostMult: 1.08, mass: 0.90 },
    bars: 'SPD ★★★☆☆ · DRF ★★★★★ · HND ★★★★★',
  },
  {
    id: 'kwame',
    name: "Kwame's Obsidian",
    fullTitle: "Kwame's Heavy Top-Speed Obsidian Skiff",
    short: 'KWAME',
    role: 'Heavy Top-Speed',
    primary: 0x1e293b,
    accent: 0x38bdf8,
    rimHex: 0x60a5fa,
    cellHex: 0xf97316,
    hex: '#3b82f6',
    unlockHint: 'Earn Silver/Gold Cup or win 3 stages',
    stats: { topSpeed: 55.2, accel: 0.92, turnRate: 0.92, driftChargeMult: 0.94, boostMult: 1.14, mass: 1.25 },
    bars: 'SPD ★★★★★ · DRF ★★★☆☆ · HND ★★★★☆',
  },
];

export const PILOT_POOL = [
  {
    id: 'kaelo',
    name: 'Vanguard Kaelo',
    short: 'KAELO',
    archetype: 'vanguard',
    roleLabel: 'Balanced Apex Racer',
    primary: 0xdc2626,
    accent: 0xf5c542,
    rimHex: 0xffb703,
    hex: '#ef4444',
    basePace: 51.0,
  },
  {
    id: 'zuri',
    name: 'Zuri',
    short: 'ZURI',
    archetype: 'sky_sweeper',
    roleLabel: 'Outer Sweep & Sky-Line Specialist',
    primary: 0x10b981,
    accent: 0xf5c542,
    rimHex: 0x34d399,
    hex: '#10b981',
    basePace: 51.5,
  },
  {
    id: 'kwame',
    name: 'Kwame',
    short: 'KWAME',
    archetype: 'apex_enforcer',
    roleLabel: 'Inside Apex & Heavy Enforcer',
    primary: 0x2563eb,
    accent: 0xe2e8f0,
    rimHex: 0x60a5fa,
    hex: '#3b82f6',
    basePace: 50.2,
  },
  {
    id: 'nia',
    name: 'Nia',
    short: 'NIA',
    archetype: 'draft_ambusher',
    roleLabel: 'Slipstream Draft Ambusher',
    primary: 0x9333ea,
    accent: 0xf59e0b,
    rimHex: 0xd946ef,
    hex: '#a855f7',
    basePace: 49.4,
  },
];

export const RIVAL_RADIO_LINES = deepFreeze({
  kaelo: {
    overtake: 'HOLDING THE VANGUARD LINE—TRY KEEPING UP!',
    passed: 'CLEAN PASS, PILOT. I AM RIGHT ON YOUR THRUSTERS!',
    clash: 'WATCH THE PAINT—VANGUARD ARMOR HOLDS!',
    lockOn: 'SOLAR LOCK ACQUIRED. BRACE FOR IMPACT!',
    closeWin: 'RAZOR-THIN AT THE GANTRY! LET US RUN IT BACK.',
    hangarIdle: 'VANGUARD BAY READY—SEE YOU ON THE STARTING GRID.',
  },
  zuri: {
    overtake: 'HIGH LINE IS MINE—CATCH MY EMERALD WAKE!',
    passed: 'NICE DRIFT ANGLE! LET US SEE YOU HOLD THE SKY-RAMP!',
    clash: 'EASY ON THE FINS—I NEED THOSE FOR THE GLIDE!',
    lockOn: 'SUN-SPEAR HOT ON YOUR SIX—PULL CHAFF IF YOU CAN!',
    closeWin: 'BLINK AND YOU MISSED IT! REMATCH ON THE UPPER DECK?',
    hangarIdle: 'TUNING MY FOILS FOR THE UPPER SHORTCUTS. READY?',
  },
  kwame: {
    overtake: 'INSIDE APEX BELONGS TO OBSIDIAN HEAVY!',
    passed: 'YOU SQUEEZED PAST—NOW DEFEND THAT INSIDE CURB!',
    clash: 'TRADING HULL SPARKS? OBSIDIAN DOES NOT BUDGE!',
    lockOn: 'TARGET LOCKED. NOWHERE TO HIDE ON THIS STRAIGHT!',
    closeWin: 'PHOTO FINISH AT 250 KM/H—THAT WAS PROPER RACING!',
    hangarIdle: 'REACTOR AT FULL PRESSURE. PULL THAT LAUNCH LEVER!',
  },
  nia: {
    overtake: 'THANKS FOR THE SLIPSTREAM TOW—SLINGSHOT ENGAGED!',
    passed: 'GO AHEAD AND LEAD—I LOVE HUNTING FROM YOUR DRAFT!',
    clash: 'SPARKS ON THE CANOPY! KEEP YOUR ELBOWS IN!',
    lockOn: 'LOCKED FROM YOUR BLIND SPOT—SOLAR PULSE INBOUND!',
    closeWin: 'ONE SLIPSTREAM AWAY FROM STEALING IT AT THE LINE!',
    hangarIdle: 'STUDYING YOUR TELEMETRY IN BAY 2. DO NOT BLINK!',
  },
});

export const CUP_CLASSES = {
  '150cc': {
    id: '150cc',
    label: '150cc Solar',
    short: '150cc SOLAR',
    speedMult: 1.0,
    aiMult: 1.0,
    shardMult: 1.0,
    forceReverse: false,
    forceMirror: false,
    defaultWeather: 'day',
  },
  '200cc': {
    id: '200cc',
    label: '200cc Eclipse',
    short: '200cc ECLIPSE',
    speedMult: 1.16,
    aiMult: 1.15,
    shardMult: 1.35,
    forceReverse: false,
    forceMirror: false,
    defaultWeather: 'nightStorm',
  },
  '200cc_mirror': {
    id: '200cc_mirror',
    label: '200cc Mirror-Reverse',
    short: '200cc MIRROR-R',
    speedMult: 1.18,
    aiMult: 1.17,
    shardMult: 1.5,
    forceReverse: true,
    forceMirror: true,
    defaultWeather: 'nightStorm',
  },
};

export const SKIFF_PARTS = {
  core: [
    {
      id: 'core_std',
      slot: 'core',
      name: 'Standard Solar Core',
      short: 'Std Core',
      cost: 0,
      tier: 0,
      deltas: { topSpeed: 0, accel: 0, drift: 0, lift: 0 },
      desc: 'Balanced baseline plasma reactor',
    },
    {
      id: 'core_pulse',
      slot: 'core',
      name: 'Djembe Pulse Core',
      short: 'Pulse Core',
      cost: 85,
      tier: 1,
      deltas: { topSpeed: 1.2, accel: 0.14, drift: 0.04, lift: 0.02 },
      desc: '+Accel & crisp burst torque',
    },
    {
      id: 'core_helios',
      slot: 'core',
      name: 'Helios Overdrive Core',
      short: 'Helios Core',
      cost: 165,
      tier: 2,
      deltas: { topSpeed: 3.1, accel: 0.08, drift: -0.03, lift: 0.05 },
      desc: '++Top Speed twin overdrive rings',
    },
  ],
  fins: [
    {
      id: 'fins_std',
      slot: 'fins',
      name: 'Standard Dorsal Fins',
      short: 'Std Fins',
      cost: 0,
      tier: 0,
      deltas: { topSpeed: 0, accel: 0, drift: 0, lift: 0 },
      desc: 'Balanced lateral slip control',
    },
    {
      id: 'fins_razor',
      slot: 'fins',
      name: 'Asante Razor Strakes',
      short: 'Razor Fins',
      cost: 90,
      tier: 1,
      deltas: { topSpeed: 0.4, accel: 0.05, drift: 0.18, lift: 0 },
      desc: '+Drift charge & tighter apex bite',
    },
    {
      id: 'fins_gyro',
      slot: 'fins',
      name: 'Sankofa Gyro-Vanes',
      short: 'Gyro-Vanes',
      cost: 160,
      tier: 2,
      deltas: { topSpeed: 1.1, accel: 0.09, drift: 0.26, lift: 0.06 },
      desc: '++Drift turbo & swept twin strakes',
    },
  ],
  wings: [
    {
      id: 'wings_std',
      slot: 'wings',
      name: 'Standard Glider Array',
      short: 'Std Wings',
      cost: 0,
      tier: 0,
      deltas: { topSpeed: 0, accel: 0, drift: 0, lift: 0 },
      desc: 'Standard hard-light glide span',
    },
    {
      id: 'wings_falcon',
      slot: 'wings',
      name: 'Horus Falcon Foils',
      short: 'Falcon Foils',
      cost: 95,
      tier: 1,
      deltas: { topSpeed: 0.8, accel: 0.04, drift: 0.06, lift: 0.22 },
      desc: '+Glider lift & aerial pitch authority',
    },
    {
      id: 'wings_seraph',
      slot: 'wings',
      name: 'Sovereign Aether Span',
      short: 'Aether Span',
      cost: 170,
      tier: 2,
      deltas: { topSpeed: 1.6, accel: 0.06, drift: 0.10, lift: 0.38 },
      desc: '++Max sky-glide hangtime & speed',
    },
  ],
};

export const ALL_PART_IDS = [
  ...SKIFF_PARTS.core.map((p) => p.id),
  ...SKIFF_PARTS.fins.map((p) => p.id),
  ...SKIFF_PARTS.wings.map((p) => p.id),
];

export const LIVERIES = [
  {
    id: 'vanguard',
    name: 'Obsidian & Crimson Vanguard',
    short: 'Obsidian Vanguard',
    cost: 0,
    swatch: 'linear-gradient(135deg,#181224 35%,#dc2626 70%,#f5c542 100%)',
    useSkiffColors: true,
    primary: 0xdc2626,
    accent: 0xf5c542,
    rimHex: 0xffb703,
    cellHex: 0xc084fc,
    trailHex: 0x38bdf8,
    plumeCore: 0xfffbeb,
    plumeMid: 0xf97316,
    plumeTail: 0xa855f7,
  },
  {
    id: 'kente',
    name: 'Royal Kente Gold-Weave',
    short: 'Royal Kente',
    cost: 80,
    swatch: 'linear-gradient(135deg,#f5c542 0%,#16a34a 45%,#dc2626 80%,#0b0816 100%)',
    useSkiffColors: false,
    primary: 0xd97706,
    accent: 0xfacc15,
    rimHex: 0xfde047,
    cellHex: 0x10b981,
    trailHex: 0xfacc15,
    plumeCore: 0xfffef0,
    plumeMid: 0xfacc15,
    plumeTail: 0x10b981,
  },
  {
    id: 'ndebele',
    name: 'Ndebele Geometric Prism',
    short: 'Ndebele Prism',
    cost: 110,
    swatch: 'linear-gradient(135deg,#38bdf8 0%,#f43f5e 48%,#facc15 100%)',
    useSkiffColors: false,
    primary: 0x0284c7,
    accent: 0xf43f5e,
    rimHex: 0x38bdf8,
    cellHex: 0xfacc15,
    trailHex: 0xf43f5e,
    plumeCore: 0xf0f9ff,
    plumeMid: 0x38bdf8,
    plumeTail: 0xf43f5e,
  },
  {
    id: 'sahel',
    name: 'Sahel Copper-Turquoise',
    short: 'Sahel Copper',
    cost: 135,
    swatch: 'linear-gradient(135deg,#b45309 0%,#2dd4bf 60%,#0f766e 100%)',
    useSkiffColors: false,
    primary: 0xb45309,
    accent: 0x2dd4bf,
    rimHex: 0x5eead4,
    cellHex: 0x2dd4bf,
    trailHex: 0x2dd4bf,
    plumeCore: 0xecfeff,
    plumeMid: 0x2dd4bf,
    plumeTail: 0xd97706,
  },
  {
    id: 'eclipse',
    name: 'Adinkra Solar Eclipse',
    short: 'Solar Eclipse',
    cost: 185,
    swatch: 'linear-gradient(135deg,#090612 30%,#a855f7 72%,#f97316 100%)',
    useSkiffColors: false,
    primary: 0x110c1d,
    accent: 0xf97316,
    rimHex: 0xc084fc,
    cellHex: 0xf97316,
    trailHex: 0xc084fc,
    plumeCore: 0xfff7ed,
    plumeMid: 0xc084fc,
    plumeTail: 0xf97316,
  },
];

export const MASTERY_BADGES = [
  { id: 'untouchable', name: 'Untouchable Champion', icon: '🛡️', desc: 'Win a race in 1st place without spinning out' },
  { id: 'ghost_slayer', name: 'Ghost Slayer', icon: '👻', desc: 'Earn a Gold Medal / beat the Sovereign Dev Ghost in Time Trial' },
  { id: 'sky_glider', name: 'Sky-Glider Ace', icon: '🦅', desc: 'Land 3+ aerial glider shortcuts in a single race' },
  { id: 'eclipse_sovereign', name: 'Eclipse Sovereign', icon: '🌑', desc: 'Win a podium trophy in 200cc Eclipse or 200cc Mirror-Reverse Cup' },
  { id: 'artisan', name: 'Sovereign Artisan', icon: '⚒️', desc: 'Unlock a custom performance part and cultural livery' },
];

export const NIGHT_STORM_VARIANTS = {
  meroe: {
    variantTitle: 'Night Festival',
    skyTop: 0x050214,
    skyMid: 0x1a0b3e,
    skyBot: 0x7c2d12,
    sunDir: [0.35, 0.14, -0.92],
    sunColor: 0xf5c542,
    hemiSky: 0x818cf8,
    hemiGround: 0x3b1764,
    dirColor: 0xfde047,
    dirIntensity: 1.05,
    fogColor: 0x0c0622,
    fogDensity: 0.0022,
    roadRoughness: 0.34,
    roadMetalness: 0.26,
    gripMult: 1.0,
    eclipse: 0,
    lightning: false,
  },
  serengeti: {
    variantTitle: 'Midnight Bioluminescence',
    skyTop: 0x030b1c,
    skyMid: 0x0b2545,
    skyBot: 0x0d9488,
    sunDir: [-0.52, 0.38, -0.76],
    sunColor: 0x67e8f9,
    hemiSky: 0x5eead4,
    hemiGround: 0x0f172a,
    dirColor: 0xa5f3fc,
    dirIntensity: 0.98,
    fogColor: 0x062030,
    fogDensity: 0.0019,
    roadRoughness: 0.42,
    roadMetalness: 0.18,
    gripMult: 0.98,
    eclipse: 0,
    lightning: false,
  },
  kilimanjaro: {
    variantTitle: 'Whiteout Blizzard',
    skyTop: 0x1e293b,
    skyMid: 0x475569,
    skyBot: 0xcbd5e1,
    sunDir: [-0.3, 0.32, -0.9],
    sunColor: 0xe2e8f0,
    hemiSky: 0xcbd5e1,
    hemiGround: 0x334155,
    dirColor: 0xe2e8f0,
    dirIntensity: 1.15,
    fogColor: 0x94a3b8,
    fogDensity: 0.0036,
    roadRoughness: 0.14,
    roadMetalness: 0.42,
    gripMult: 0.80,
    eclipse: 0,
    lightning: false,
  },
  victoria: {
    variantTitle: 'Monsoon Tempest',
    skyTop: 0x04131d,
    skyMid: 0x0f293a,
    skyBot: 0x1e4e5f,
    sunDir: [0.25, 0.48, -0.84],
    sunColor: 0x7dd3fc,
    hemiSky: 0x38bdf8,
    hemiGround: 0x042f2e,
    dirColor: 0xbae6fd,
    dirIntensity: 0.95,
    fogColor: 0x0f2d3c,
    fogDensity: 0.0029,
    roadRoughness: 0.18,
    roadMetalness: 0.44,
    gripMult: 0.86,
    eclipse: 0,
    lightning: true,
  },
  caldera: {
    variantTitle: 'Solar Eclipse',
    skyTop: 0x030106,
    skyMid: 0x240510,
    skyBot: 0x9a1b0c,
    sunDir: [0.0, 0.36, -0.93],
    sunColor: 0xff6b00,
    hemiSky: 0xf97316,
    hemiGround: 0x2a0404,
    dirColor: 0xfb923c,
    dirIntensity: 0.92,
    fogColor: 0x160308,
    fogDensity: 0.0024,
    roadRoughness: 0.30,
    roadMetalness: 0.32,
    gripMult: 0.97,
    eclipse: 1.0,
    lightning: false,
  },
};

export const WEAPON_DEFS = {
  orb: { id: 'orb', name: 'SONIC ORB', color: '#10b981', hex: 0x10b981, hint: 'BOUNCING SHOT' },
  spear: { id: 'spear', name: 'SUN-SPEAR', color: '#ef4444', hex: 0xef4444, hint: 'HOMING LOCK' },
  flare: { id: 'flare', name: 'SOLAR FLARE', color: '#f97316', hex: 0xf97316, hint: 'PLASMA BOOST' },
  emp: { id: 'emp', name: 'KINETIC EMP', color: '#a855f7', hex: 0xa855f7, hint: 'GRAVITY TRAP' },
  aegis: { id: 'aegis', name: 'ADINKRA AEGIS', color: '#f5c542', hex: 0xf5c542, hint: '7S STAR SHIELD' },
};
export const WEAPON_KEYS = ['orb', 'spear', 'flare', 'emp', 'aegis'];

export const STAGES = [
  {
    index: 0,
    name: 'Neo-Meroë Solar Circuit',
    short: 'Neo-Meroë',
    skyTop: 0x12082b,
    skyMid: 0x5b2482,
    skyBot: 0xf59e0b,
    sunDir: [0.45, 0.28, -0.85],
    sunColor: 0xffd166,
    hemiSky: 0xb8d4ff,
    hemiGround: 0x3b4659,
    dirColor: 0xfff4e0,
    dirIntensity: 2.6,
    fogColor: 0x4b335c,
    fogDensity: 0.00145,
    roadBase: '#1d1829',
    roadInlay: '#f5c542',
    roadStripe: '#a855f7',
    curbA: '#f5c542',
    curbB: '#181224',
    groundColor: 0xc98a4b,
    trackHalfWidth: 10.5,
    theme: 'meroe',
    waypoints: [
      [0, 2, 0], [0, 2, -95], [38, 5, -175], [115, 7, -195],
      [185, 4, -145], [205, 2, -55], [160, 3, 25], [95, 6, 55],
      [120, 4, 130], [65, 2, 185], [-15, 2, 165], [-55, 4, 105],
      [-20, 2, 55],
    ],
    specialZones: [
      { start: 0.22, end: 0.26, type: 'boost' },
      { start: 0.40, end: 0.43, type: 'gliderRamp' },
      { start: 0.68, end: 0.72, type: 'boost' },
    ],
    aerialShortcuts: [
      { start: 0.44, end: 0.54, height: 8.2, lateralShift: 0, width: 8.8, cubeU: [0.47, 0.51], style: 'solar' },
    ],
  },
  {
    index: 1,
    name: 'Serengeti Baobab Savanna',
    short: 'Serengeti',
    skyTop: 0x1e3a8a,
    skyMid: 0x7dd3fc,
    skyBot: 0xfbbf24,
    sunDir: [0.68, 0.24, -0.69],
    sunColor: 0xffd97d,
    hemiSky: 0xc2dcff,
    hemiGround: 0x4c443c,
    dirColor: 0xfff4e0,
    dirIntensity: 2.65,
    fogColor: 0xdca563,
    fogDensity: 0.00135,
    roadBase: '#6b3e26',
    roadInlay: '#eab308',
    roadStripe: '#a16207',
    curbA: '#16a34a',
    curbB: '#facc15',
    groundColor: 0xc29342,
    trackHalfWidth: 11.5,
    theme: 'serengeti',
    waypoints: [
      [0, 0, 0], [0, 0, -105], [55, 2, -185], [145, 1, -170],
      [210, 0, -95], [185, 3, -5], [115, 2, 35], [160, 0, 115],
      [105, 0, 185], [15, 1, 175], [-65, 2, 115], [-45, 0, 45],
    ],
    specialZones: [
      { start: 0.16, end: 0.23, type: 'shortcut' },
      { start: 0.30, end: 0.33, type: 'gliderRamp' },
      { start: 0.56, end: 0.63, type: 'shortcut' },
    ],
    aerialShortcuts: [
      { start: 0.34, end: 0.43, height: 7.8, lateralShift: -3.2, width: 8.8, cubeU: [0.37, 0.41], style: 'solar' },
    ],
  },
  {
    index: 2,
    name: 'Kilimanjaro Frost Peak',
    short: 'Kilimanjaro',
    skyTop: 0x0f172a,
    skyMid: 0x3b5278,
    skyBot: 0xbae6fd,
    sunDir: [-0.4, 0.45, -0.79],
    sunColor: 0xe0f2fe,
    hemiSky: 0xb8d4ff,
    hemiGround: 0x3b4659,
    dirColor: 0xfff7eb,
    dirIntensity: 2.55,
    fogColor: 0x7c92ad,
    fogDensity: 0.00155,
    roadBase: '#334155',
    roadInlay: '#7dd3fc',
    roadStripe: '#e2e8f0',
    curbA: '#38bdf8',
    curbB: '#f8fafc',
    groundColor: 0xe2e8f0,
    trackHalfWidth: 10.2,
    theme: 'kilimanjaro',
    waypoints: [
      [0, 8, 0], [0, 10, -95], [48, 16, -165], [125, 22, -150],
      [155, 18, -75], [95, 14, -20], [165, 11, 45], [145, 7, 135],
      [65, 4, 175], [-25, 5, 145], [-65, 7, 75], [-20, 8, 38],
    ],
    specialZones: [
      { start: 0.18, end: 0.29, type: 'ice' },
      { start: 0.46, end: 0.57, type: 'ice' },
      { start: 0.64, end: 0.67, type: 'gliderRamp' },
      { start: 0.74, end: 0.83, type: 'ice' },
    ],
    aerialShortcuts: [
      { start: 0.68, end: 0.77, height: 8.2, lateralShift: 2.8, width: 8.6, cubeU: [0.71, 0.75], style: 'solar' },
    ],
  },
  {
    index: 3,
    name: 'Victoria Falls Mist Gorge',
    short: 'Victoria Falls',
    skyTop: 0x083344,
    skyMid: 0x0284c7,
    skyBot: 0xa7f3d0,
    sunDir: [0.35, 0.52, -0.78],
    sunColor: 0xfef08a,
    hemiSky: 0xb4e3f5,
    hemiGround: 0x29444a,
    dirColor: 0xfff6e5,
    dirIntensity: 2.45,
    fogColor: 0x4796a8,
    fogDensity: 0.00165,
    roadBase: '#4a2e1b',
    roadInlay: '#2dd4bf',
    roadStripe: '#f5c542',
    curbA: '#2dd4bf',
    curbB: '#78350f',
    groundColor: 0x0d9488,
    trackHalfWidth: 9.8,
    theme: 'victoria',
    waypoints: [
      [0, 12, 0], [0, 12, -100], [65, 10, -175], [145, 13, -145],
      [125, 9, -65], [195, 11, -10], [175, 14, 85], [95, 10, 125],
      [45, 13, 190], [-35, 11, 155], [-60, 12, 80], [-18, 12, 42],
    ],
    specialZones: [
      { start: 0.30, end: 0.33, type: 'gliderRamp' },
      { start: 0.62, end: 0.66, type: 'boost' },
    ],
    aerialShortcuts: [
      { start: 0.17, end: 0.27, height: 7.2, lateralShift: 0, width: 8.8, cubeU: [0.20, 0.24], style: 'canopy' },
      { start: 0.34, end: 0.44, height: 8.2, lateralShift: 0, width: 8.8, cubeU: [0.37, 0.41], style: 'solar' },
      { start: 0.50, end: 0.60, height: 7.2, lateralShift: 0, width: 8.8, cubeU: [0.53, 0.57], style: 'canopy' },
    ],
  },
  {
    index: 4,
    name: 'Obsidian Caldera Speedway',
    short: 'Obsidian Caldera',
    skyTop: 0x12040a,
    skyMid: 0x6b1422,
    skyBot: 0xf97316,
    sunDir: [0.55, 0.2, -0.81],
    sunColor: 0xfb923c,
    hemiSky: 0xaec6e8,
    hemiGround: 0x47282c,
    dirColor: 0xffead1,
    dirIntensity: 2.25,
    fogColor: 0x3d1a24,
    fogDensity: 0.00175,
    roadBase: '#120d18',
    roadInlay: '#f97316',
    roadStripe: '#f5c542',
    curbA: '#ef4444',
    curbB: '#f5c542',
    groundColor: 0xd97706,
    trackHalfWidth: 10.6,
    theme: 'caldera',
    waypoints: [
      [0, 6, 0], [0, 7, -110], [60, 14, -190], [150, 16, -175],
      [215, 10, -95], [170, 6, -10], [210, 12, 80], [140, 15, 165],
      [45, 9, 185], [-45, 6, 145], [-75, 8, 70], [-22, 6, 40],
    ],
    specialZones: [
      { start: 0.13, end: 0.17, type: 'boost' },
      { start: 0.17, end: 0.20, type: 'gliderRamp' },
      { start: 0.52, end: 0.56, type: 'boost' },
      { start: 0.56, end: 0.59, type: 'gliderRamp' },
      { start: 0.80, end: 0.84, type: 'boost' },
    ],
    aerialShortcuts: [
      { start: 0.21, end: 0.31, height: 8.6, lateralShift: 0, width: 8.8, cubeU: [0.24, 0.28], style: 'solar' },
      { start: 0.60, end: 0.70, height: 8.6, lateralShift: 0, width: 8.8, cubeU: [0.63, 0.67], style: 'solar' },
    ],
  },
];

deepFreeze(CUP_POINTS);
deepFreeze(CALLSIGN_PRESETS);
deepFreeze(PLAYABLE_SKIFFS);
deepFreeze(PILOT_POOL);
deepFreeze(CUP_CLASSES);
deepFreeze(SKIFF_PARTS);
deepFreeze(ALL_PART_IDS);
deepFreeze(LIVERIES);
deepFreeze(MASTERY_BADGES);
deepFreeze(NIGHT_STORM_VARIANTS);
deepFreeze(WEAPON_DEFS);
deepFreeze(WEAPON_KEYS);
deepFreeze(STAGES);

export function getDefaultSaveData() {
  return {
    callsign: 'SOLAR-01',
    unlockedStage: 0,
    unlockedSkiffs: ['kaelo'],
    selectedSkiff: 'kaelo',
    controlMode: 'tactile',
    audioOutputMode: 'headphones',
    musicVolume: 0.72,
    sfxVolume: 0.85,
    vignetteLevel: 'off',
    horizonLock: false,
    dominantHand: 'right',
    snapTurnMode: '45',
    wristPivotSteer: false,
    hangarLocomotion: 'smooth',
    yokeOffsetY: 0,
    yokeOffsetZ: 0,
    throttleOffsetY: 0,
    throttleOffsetZ: 0,
    lastRivalId: 'zuri',
    lastRivalGapSec: null,
    tutorialCompleted: false,
    tutorialDismissed: false,
    bestCupPoints: 0,
    bestCupTrophy: 'None',
    cupsCompleted: 0,
    stagesWon: [],
    solarShards: 120,
    unlockedParts: ['core_std', 'fins_std', 'wings_std'],
    equippedParts: { core: 'core_std', fins: 'fins_std', wings: 'wings_std' },
    unlockedLiveries: ['vanguard'],
    selectedLivery: 'vanguard',
    cupClass: '150cc',
    cupTrophiesByClass: {},
    badges: [],
    ttRecords: {},
  };
}

export function loadSaveData() {
  const def = getDefaultSaveData();
  try {
    const raw = window.localStorage?.getItem(SAVE_KEY);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    const unlockedSkiffs = Array.isArray(parsed.unlockedSkiffs)
      ? parsed.unlockedSkiffs.filter((id) => PLAYABLE_SKIFFS.some((s) => s.id === id))
      : ['kaelo'];
    if (!unlockedSkiffs.includes('kaelo')) unlockedSkiffs.unshift('kaelo');
    const selectedSkiff = PLAYABLE_SKIFFS.some((s) => s.id === parsed.selectedSkiff) ? parsed.selectedSkiff : 'kaelo';

    const unlockedParts = Array.isArray(parsed.unlockedParts)
      ? parsed.unlockedParts.filter((id) => ALL_PART_IDS.includes(id))
      : [...def.unlockedParts];
    for (const baseId of ['core_std', 'fins_std', 'wings_std']) {
      if (!unlockedParts.includes(baseId)) unlockedParts.unshift(baseId);
    }
    const rawEq = parsed.equippedParts && typeof parsed.equippedParts === 'object' ? parsed.equippedParts : {};
    const equippedParts = {
      core: SKIFF_PARTS.core.some((p) => p.id === rawEq.core) ? rawEq.core : 'core_std',
      fins: SKIFF_PARTS.fins.some((p) => p.id === rawEq.fins) ? rawEq.fins : 'fins_std',
      wings: SKIFF_PARTS.wings.some((p) => p.id === rawEq.wings) ? rawEq.wings : 'wings_std',
    };

    const unlockedLiveries = Array.isArray(parsed.unlockedLiveries)
      ? parsed.unlockedLiveries.filter((id) => LIVERIES.some((l) => l.id === id))
      : ['vanguard'];
    if (!unlockedLiveries.includes('vanguard')) unlockedLiveries.unshift('vanguard');
    const selectedLivery = LIVERIES.some((l) => l.id === parsed.selectedLivery) ? parsed.selectedLivery : 'vanguard';
    const cupClass = CUP_CLASSES[parsed.cupClass] ? parsed.cupClass : '150cc';
    const badges = Array.isArray(parsed.badges)
      ? parsed.badges.filter((id) => MASTERY_BADGES.some((b) => b.id === id))
      : [];
    const validVignettes = ['off', 'subtle', 'medium', 'strong'];
    const vignetteLevel = validVignettes.includes(parsed.vignetteLevel) ? parsed.vignetteLevel : 'off';
    const validSnapModes = ['30', '45', 'smooth'];
    const snapTurnMode = validSnapModes.includes(String(parsed.snapTurnMode)) ? String(parsed.snapTurnMode) : '45';
    const hangarLocomotion = parsed.hangarLocomotion === 'blink' ? 'blink' : 'smooth';
    const sanitizeOffset = (v) => (Number.isFinite(Number(v)) ? clamp(Number(v), -0.18, 0.18) : 0);
    const lastRivalId = PILOT_POOL.some((p) => p.id === parsed.lastRivalId) ? parsed.lastRivalId : 'zuri';
    const lastRivalGapSec = Number.isFinite(Number(parsed.lastRivalGapSec)) && parsed.lastRivalGapSec !== null
      ? clamp(Number(parsed.lastRivalGapSec), -120, 120)
      : null;

    return {
      callsign: sanitizeCallsign(parsed.callsign),
      unlockedStage: clamp(Number(parsed.unlockedStage) || 0, 0, 4),
      unlockedSkiffs,
      selectedSkiff,
      controlMode: parsed.controlMode === 'arcade' ? 'arcade' : 'tactile',
      audioOutputMode: parsed.audioOutputMode === 'speakers' ? 'speakers' : 'headphones',
      musicVolume: Number.isFinite(Number(parsed.musicVolume)) ? clamp(Number(parsed.musicVolume), 0, 1) : 0.72,
      sfxVolume: Number.isFinite(Number(parsed.sfxVolume)) ? clamp(Number(parsed.sfxVolume), 0, 1) : 0.85,
      vignetteLevel,
      horizonLock: Boolean(parsed.horizonLock),
      dominantHand: parsed.dominantHand === 'left' ? 'left' : 'right',
      snapTurnMode,
      wristPivotSteer: Boolean(parsed.wristPivotSteer),
      hangarLocomotion,
      yokeOffsetY: sanitizeOffset(parsed.yokeOffsetY),
      yokeOffsetZ: sanitizeOffset(parsed.yokeOffsetZ),
      throttleOffsetY: sanitizeOffset(parsed.throttleOffsetY),
      throttleOffsetZ: sanitizeOffset(parsed.throttleOffsetZ),
      lastRivalId,
      lastRivalGapSec,
      tutorialCompleted: Boolean(parsed.tutorialCompleted),
      tutorialDismissed: Boolean(parsed.tutorialDismissed),
      bestCupPoints: Math.max(0, Number(parsed.bestCupPoints) || 0),
      bestCupTrophy: typeof parsed.bestCupTrophy === 'string' ? parsed.bestCupTrophy : 'None',
      cupsCompleted: Math.max(0, Number(parsed.cupsCompleted) || 0),
      stagesWon: Array.isArray(parsed.stagesWon) ? parsed.stagesWon : [],
      solarShards: Number.isFinite(Number(parsed.solarShards)) ? Math.max(0, Math.floor(Number(parsed.solarShards))) : def.solarShards,
      unlockedParts,
      equippedParts,
      unlockedLiveries,
      selectedLivery,
      cupClass,
      cupTrophiesByClass: parsed.cupTrophiesByClass && typeof parsed.cupTrophiesByClass === 'object' ? parsed.cupTrophiesByClass : {},
      badges,
      ttRecords: parsed.ttRecords && typeof parsed.ttRecords === 'object' ? parsed.ttRecords : {},
    };
  } catch {
    return def;
  }
}

export const saveData = loadSaveData();

export function persistSaveData() {
  try {
    window.localStorage?.setItem(SAVE_KEY, JSON.stringify(saveData));
  } catch {
    // Ignore storage quota / private mode failures gracefully
  }
}

export const gpState = {
  stageIndex: 0,
  unlockedStage: saveData.unlockedStage,
  debugUnlockAll: true,
  mode: 'cup', // 'cup' | 'single' | 'timeTrial'
  cupClass: saveData.cupClass || '150cc',
  isReverse: false,
  weatherMode: 'day', // 'day' | 'nightStorm'
  controlMode: saveData.controlMode,
  cupPoints: {},
  cupLastDelta: {},
  newlyUnlockedSkiffs: [],
  newlyUnlockedBadges: [],
  raceShardsEarned: 0,
  playerSpinCount: 0,
  aerialLandings: 0,
  lightningTimer: 2.8,
  lightningFlash: 0.0,
  phase: 'hangar', // 'hangar' | 'launching' | 'tutorial' | 'countdown' | 'racing' | 'finished' | 'podium'
  paused: false,
  hangarStation: 'overview', // 'overview' | 'launch' | 'workshop' | 'leaderboard' | 'comfort' | 'inspect'
  countdown: 3.4,
  lastBeepWhole: 4,
  raceClock: 0,
  xrCalibrated: false,
  xrRecenterPending: false,
  fireLatch: false,
  radioCooldown: 0,
};

const activeTrackVariantFlags = {
  cls: CUP_CLASSES['150cc'],
  isReverse: false,
  isMirror: false,
  isNightStorm: false,
  speedMult: CUP_CLASSES['150cc'].speedMult,
  aiMult: CUP_CLASSES['150cc'].aiMult,
};

/** Returns the shared active-variant record; read it immediately and do not mutate it. */
export function getActiveTrackVariantFlags() {
  const cls = CUP_CLASSES[gpState.cupClass] || CUP_CLASSES['150cc'];
  const isReverse = cls.forceReverse ? true : Boolean(gpState.isReverse);
  const isMirror = Boolean(cls.forceMirror);
  const isNightStorm = gpState.weatherMode === 'nightStorm';
  activeTrackVariantFlags.cls = cls;
  activeTrackVariantFlags.isReverse = isReverse;
  activeTrackVariantFlags.isMirror = isMirror;
  activeTrackVariantFlags.isNightStorm = isNightStorm;
  activeTrackVariantFlags.speedMult = cls.speedMult;
  activeTrackVariantFlags.aiMult = cls.aiMult;
  return activeTrackVariantFlags;
}

export function getTTVariantKey(stageIdx = gpState.stageIndex, isRev = Boolean(worldState.currentStage?.isReverse)) {
  const wTag = worldState.currentStage?.isNightStorm ? '_ns' : '_day';
  return `s${stageIdx}_${isRev ? 'rev' : 'fwd'}${wTag}`;
}

export function getPartById(slot, id) {
  const list = SKIFF_PARTS[slot] || [];
  return list.find((p) => p.id === id) || list[0];
}

export function getEquippedParts() {
  return {
    core: getPartById('core', saveData.equippedParts?.core),
    fins: getPartById('fins', saveData.equippedParts?.fins),
    wings: getPartById('wings', saveData.equippedParts?.wings),
  };
}

export function getSelectedLivery() {
  return LIVERIES.find((l) => l.id === saveData.selectedLivery) || LIVERIES[0];
}

export function getSkiffById(id) {
  return PLAYABLE_SKIFFS.find((s) => s.id === id) || PLAYABLE_SKIFFS[0];
}

export function getSelectedSkiff() {
  return getSkiffById(saveData.selectedSkiff);
}

export function isSkiffUnlocked(id) {
  return gpState.debugUnlockAll || saveData.unlockedSkiffs.includes(id);
}

export function getActivePlayerVisualPalette() {
  const sk = getSelectedSkiff();
  const liv = getSelectedLivery();
  if (liv.useSkiffColors) {
    return {
      liveryId: liv.id,
      primary: sk.primary,
      accent: sk.accent,
      rimHex: sk.rimHex || sk.accent,
      cellHex: sk.cellHex || 0xc084fc,
      trailHex: sk.rimHex || 0x38bdf8,
      plumeCore: 0xfffbeb,
      plumeMid: 0xf97316,
      plumeTail: 0xa855f7,
    };
  }
  return {
    liveryId: liv.id,
    primary: liv.primary,
    accent: liv.accent,
    rimHex: liv.rimHex,
    cellHex: liv.cellHex,
    trailHex: liv.trailHex,
    plumeCore: liv.plumeCore,
    plumeMid: liv.plumeMid,
    plumeTail: liv.plumeTail,
  };
}

const computedPlayerStatsCache = {
  skiffId: null,
  coreId: null,
  finsId: null,
  wingsId: null,
  value: {
    topSpeed: 0,
    accel: 0,
    turnRate: 0,
    driftChargeMult: 0,
    boostMult: 0,
    gliderLift: 0,
    mass: 0,
    bars: { topSpeed: 0, accel: 0, drift: 0, lift: 0 },
  },
};

/** Returns memoized stats, refreshed when the selected skiff or equipped parts change. */
export function getComputedPlayerStats(skiffId = saveData.selectedSkiff) {
  const equippedParts = saveData.equippedParts || {};
  const { core: coreId, fins: finsId, wings: wingsId } = equippedParts;
  const cache = computedPlayerStatsCache;
  if (
    cache.skiffId === skiffId &&
    cache.coreId === coreId &&
    cache.finsId === finsId &&
    cache.wingsId === wingsId
  ) {
    return cache.value;
  }

  const base = getSkiffById(skiffId).stats;
  const core = getPartById('core', coreId);
  const fins = getPartById('fins', finsId);
  const wings = getPartById('wings', wingsId);
  const dTop = core.deltas.topSpeed + fins.deltas.topSpeed + wings.deltas.topSpeed;
  const dAcc = core.deltas.accel + fins.deltas.accel + wings.deltas.accel;
  const dDrf = core.deltas.drift + fins.deltas.drift + wings.deltas.drift;
  const dLft = core.deltas.lift + fins.deltas.lift + wings.deltas.lift;

  const topSpeed = base.topSpeed + dTop;
  const accel = base.accel + dAcc;
  const turnRate = base.turnRate + dDrf * 0.42;
  const driftChargeMult = base.driftChargeMult + dDrf * 0.65;
  const boostMult = base.boostMult + dAcc * 0.35;
  const gliderLift = 1.0 + dLft;
  const stats = cache.value;
  const bars = stats.bars;

  bars.topSpeed = Math.round(clamp(((topSpeed - 48.0) / 13.5) * 100, 18, 100));
  bars.accel = Math.round(clamp(((accel - 0.82) / 0.62) * 100, 18, 100));
  bars.drift = Math.round(clamp(((driftChargeMult - 0.80) / 0.88) * 100, 18, 100));
  bars.lift = Math.round(clamp(((gliderLift - 0.90) / 0.62) * 100, 20, 100));

  cache.skiffId = skiffId;
  cache.coreId = coreId;
  cache.finsId = finsId;
  cache.wingsId = wingsId;
  stats.topSpeed = topSpeed;
  stats.accel = accel;
  stats.turnRate = turnRate;
  stats.driftChargeMult = driftChargeMult;
  stats.boostMult = boostMult;
  stats.gliderLift = gliderLift;
  stats.mass = base.mass;

  return stats;
}

export function awardSolarShards(amount, silent = false) {
  const n = Math.max(0, Math.floor(amount));
  if (n <= 0) return 0;
  saveData.solarShards = (saveData.solarShards || 0) + n;
  gpState.raceShardsEarned = (gpState.raceShardsEarned || 0) + n;
  persistSaveData();
  if (!silent && worldState.onRenderCupTrophyBanner) {
    worldState.onRenderCupTrophyBanner();
  }
  return n;
}

export function awardMasteryBadge(badgeId) {
  if (!MASTERY_BADGES.some((b) => b.id === badgeId)) return false;
  if (!Array.isArray(saveData.badges)) saveData.badges = [];
  if (saveData.badges.includes(badgeId)) return false;
  saveData.badges.push(badgeId);
  persistSaveData();
  const def = MASTERY_BADGES.find((b) => b.id === badgeId);
  if (def) {
    gpState.newlyUnlockedBadges = gpState.newlyUnlockedBadges || [];
    gpState.newlyUnlockedBadges.push(def.name);
  }
  return true;
}

export function getActivePilotDefs(selectedId) {
  const playerSkiff = getSkiffById(selectedId);
  const pal = getActivePlayerVisualPalette();
  const playerDef = {
    id: playerSkiff.id,
    name: playerSkiff.name,
    short: playerSkiff.short,
    isPlayer: true,
    primary: pal.primary,
    accent: pal.accent,
    rimHex: pal.rimHex,
    hex: playerSkiff.hex,
    stats: getComputedPlayerStats(selectedId),
  };
  const aiDefs = PILOT_POOL.filter((p) => p.id !== playerSkiff.id).map((p) => ({
    ...p,
    isPlayer: false,
  }));
  return [playerDef, ...aiDefs];
}
