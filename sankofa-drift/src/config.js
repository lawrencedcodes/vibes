/**
 * @fileoverview Centralized, frozen configuration constants for SANKOFA DRIFT VR.
 * Consolidates physics tuning, WebXR camera/render budgets, audio bus levels,
 * and Cloudflare Worker API endpoints in one documented source of truth.
 */

export {
  TOTAL_LAPS,
  TRACK_SAMPLES,
  CUP_POINTS,
  SAVE_KEY,
  LOCAL_CHALLENGES_KEY,
  CALLSIGN_PRESETS,
  PLAYABLE_SKIFFS,
  CUP_CLASSES,
  SKIFF_PARTS,
  LIVERIES,
  MASTERY_BADGES,
  NIGHT_STORM_VARIANTS,
  RIVAL_RADIO_LINES,
  WEAPON_DEFS,
  WEAPON_KEYS,
  STAGES,
} from './constants.js';

/** Deterministic physics and fixed-timestep tuning parameters. */
export const PHYSICS_CONFIG = Object.freeze({
  /** Fixed simulation substep (90 Hz native Meta Quest 3S cadence). */
  FIXED_DT: 1 / 90,
  /** Maximum clamped frame delta (seconds) to prevent tunneling after tab-switch. */
  MAX_FRAME_DT: 0.05,
  /** Maximum physics substeps executed per animation frame. */
  MAX_SUBSTEPS: 4,
  /** Maximum lateral drift bank angle in radians (~14 degrees). */
  MAX_BANK_RAD: 0.244,
  /** Stage 1 and Stage 2 drift charge thresholds (seconds). */
  DRIFT_STAGE_1_SEC: 0.7,
  DRIFT_STAGE_2_SEC: 1.6,
  /** Charge threshold at which desktop speed-reactive FOV gets its second bump. */
  DRIFT_FOV_THRESHOLD_SEC: 1.4,
  /** Progress fraction on final lap where AI catch-up rubber-banding tapers off. */
  FINAL_STRETCH_PROGRESS: 0.72,
  /** Guaranteed starting blaster equipped on the player's skiff at the start of every race. */
  DEFAULT_STARTING_WEAPON: 'orb',
  /** Over-the-shoulder Solar Capacitor Overcharge projectile multipliers. */
  OVERCHARGE_RADIUS_MULT: 1.25,
  OVERCHARGE_SPEED_MULT: 1.2,
  /** Overhead Emergency Vent thermal flare chaff cooldown & decoy radius. */
  VENT_FLARE_COOLDOWN_SEC: 9.0,
  VENT_FLARE_RADIUS_M: 52.0,
  /** Shootable Adinkra Crystal Lock shortcut gate rewards. */
  CRYSTAL_LOCK_BONUS_SHARDS: 15,
  CRYSTAL_LOCK_BOOST_SEC: 1.65,
  /** Rival AI slipstream drafting & spatial radio callout tuning. */
  RIVAL_DRAFT_DIST_M: 28.0,
  RIVAL_DRAFT_SPEED_MULT: 1.06,
  RADIO_CALLOUT_COOLDOWN_SEC: 6.5,
  /** Maximum telescoping cockpit rig ergonomic offset in meters. */
  MAX_RIG_OFFSET_M: 0.18,
});

/** Renderer, lighting, shadow, and Quest 3S performance budget configuration. */
export const RENDER_CONFIG = Object.freeze({
  MAX_PIXEL_RATIO: 2,
  TONE_MAPPING_EXPOSURE: 1.12,
  SUN_INTENSITY: 2.6,
  SUN_COLOR_HEX: 0xfff4e0,
  HEMI_SKY_HEX: 0xb8d4ff,
  HEMI_GROUND_HEX: 0x3b4659,
  HEMI_INTENSITY: 1.35,
  SHADOW_MAP_SIZE: 1024,
  SHADOW_EXTENT: 32,
  TARGET_MAX_DRAW_CALLS: 140,
});

/** Desktop and WebXR seated camera alignment parameters. */
export const CAMERA_CONFIG = Object.freeze({
  NEAR_CLIP: 0.08,
  FAR_CLIP: 2200,
  DESKTOP_BASE_FOV: 65,
  DESKTOP_HANGAR_FOV: 70,
  DESKTOP_MAX_FOV: 78,
  DESKTOP_EYE_POS: Object.freeze([0, 1.15, 0.22]),
  XR_SEATED_EYE_Y: 1.12,
  XR_SEATED_EYE_Z: 0.18,
});

/** Default Web Audio mastering & stem mix levels. */
export const AUDIO_CONFIG = Object.freeze({
  DEFAULT_MUSIC_VOLUME: 0.72,
  DEFAULT_SFX_VOLUME: 0.85,
  MASTER_BUS_GAIN: 0.82,
  SFX_REVERB_SEND_GAIN: 0.72,
  REVERB_WET_GAIN: 0.24,
  PAUSE_MUSIC_DUCK: 0.22,
  ENGINE_LPF_IDLE_HZ: 350,
  ENGINE_LPF_FULL_HZ: 14000,
  OCCLUSION_OPEN_HZ: 18000,
  OCCLUSION_BLOCKED_HZ: 650,
});

/** Cloudflare Workers + KV asynchronous social API endpoints & timeouts. */
export const API_CONFIG = Object.freeze({
  LEADERBOARD_ENDPOINT: '/api/leaderboard',
  SCORE_ENDPOINT: '/api/score',
  GHOST_ENDPOINT: '/api/ghost',
  CHALLENGE_ENDPOINT: '/api/challenge',
  FETCH_TIMEOUT_MS: 5000,
  GHOST_RECORD_HZ: 15,
  /** Conservative cap that keeps encoded replays comfortably below the API payload limit. */
  MAX_GHOST_FRAMES: 1480,
  MAX_GHOST_PAYLOAD_BYTES: 12288,
});
