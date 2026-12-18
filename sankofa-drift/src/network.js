/**
 * @fileoverview Cloudflare Worker client, compact ghost replay codec, and
 * resilient local leaderboard/challenge persistence for offline play.
 */
import { API_CONFIG } from './config.js';
import {
  LOCAL_CHALLENGES_KEY,
  STAGES,
  saveData,
  persistSaveData,
  gpState,
  worldState,
  clamp,
  sanitizeCallsign,
  getActiveTrackVariantFlags,
} from './constants.js';

export const MAX_GHOST_ENCODE_FRAMES = API_CONFIG.MAX_GHOST_FRAMES;

const LOCAL_SEED_PILOTS = [
  { callsign: 'SANKOFA', skiffId: 'kwame', liveryId: 'kente', mult: 1.000 },
  { callsign: 'NYAME', skiffId: 'zuri', liveryId: 'eclipse', mult: 1.024 },
  { callsign: 'ASHANTI', skiffId: 'kaelo', liveryId: 'ndebele', mult: 1.048 },
  { callsign: 'NUBIA', skiffId: 'zuri', liveryId: 'sahel', mult: 1.075 },
  { callsign: 'AKOMA', skiffId: 'kaelo', liveryId: 'vanguard', mult: 1.104 },
  { callsign: 'SOLAR-01', skiffId: 'kwame', liveryId: 'eclipse', mult: 1.135 },
  { callsign: 'MEROE-IX', skiffId: 'kaelo', liveryId: 'kente', mult: 1.168 },
  { callsign: 'ADINKRA', skiffId: 'zuri', liveryId: 'ndebele', mult: 1.202 },
  { callsign: 'KILIMA', skiffId: 'kwame', liveryId: 'sahel', mult: 1.238 },
  { callsign: 'SAVANNA', skiffId: 'kaelo', liveryId: 'vanguard', mult: 1.275 },
];

const LOCAL_GOLD_BASE_MS = {
  meroe: 68400,
  serengeti: 70200,
  kilimanjaro: 69100,
  victoria: 72600,
  caldera: 74800,
};

export function encodeGhostFramesToBase64(frames) {
  if (!Array.isArray(frames) || frames.length < 4) return null;
  let sampled = frames;
  let hzTenths = 150;
  if (frames.length > MAX_GHOST_ENCODE_FRAMES) {
    const resampled = [];
    const step = (frames.length - 1) / (MAX_GHOST_ENCODE_FRAMES - 1);
    for (let i = 0; i < MAX_GHOST_ENCODE_FRAMES; i++) {
      resampled.push(frames[Math.min(frames.length - 1, Math.round(i * step))]);
    }
    const totalSec = Math.max(1, frames.length / 15);
    hzTenths = clamp(Math.round((resampled.length / totalSec) * 10), 10, 150);
    sampled = resampled;
  }

  const count = sampled.length;
  const i16 = new Int16Array(6 + count * 4);
  const x0 = clamp(Math.round(sampled[0][0] || 0), -32767, 32767);
  const y0 = clamp(Math.round(sampled[0][1] || 0), -32767, 32767);
  const z0 = clamp(Math.round(sampled[0][2] || 0), -32767, 32767);

  i16[0] = 0x5344;
  i16[1] = (1 & 0x0f) | ((hzTenths & 0x0fff) << 4);
  i16[2] = count;
  i16[3] = x0;
  i16[4] = y0;
  i16[5] = z0;

  let accX = x0;
  let accY = y0;
  let accZ = z0;

  for (let i = 0; i < count; i++) {
    const f = sampled[i];
    const curX = Math.round(f[0] || 0);
    const curY = Math.round(f[1] || 0);
    const curZ = Math.round(f[2] || 0);
    const dx = clamp(curX - accX, -127, 127);
    const dy = clamp(curY - accY, -127, 127);
    const dz = clamp(curZ - accZ, -127, 127);
    accX += dx;
    accY += dy;
    accZ += dz;

    const p7 = clamp(Math.round((f[4] || 0) * 0.4), -63, 63);
    const boostBit = f[6] ? 0x80 : 0;
    const hRad = (f[3] || 0) * 0.01;
    const hWrap = Math.atan2(Math.sin(hRad), Math.cos(hRad));
    const hMrad = clamp(Math.round(hWrap * 1000), -3142, 3142);
    const bMrad = clamp(Math.round((f[5] || 0) * 10), -3142, 3142);

    const base = 6 + i * 4;
    i16[base] = (dx & 0xff) | ((dy & 0xff) << 8);
    i16[base + 1] = (dz & 0xff) | (((boostBit | (p7 & 0x7f)) & 0xff) << 8);
    i16[base + 2] = hMrad;
    i16[base + 3] = bMrad;
  }

  const bytes = new Uint8Array(i16.buffer, i16.byteOffset, i16.byteLength);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(bin);
}

export function decodeGhostPayloadFromBase64(b64) {
  if (typeof b64 !== 'string' || b64.length < 16) return null;
  try {
    const bin = atob(b64);
    const byteLen = bin.length - (bin.length % 2);
    if (byteLen < 12) return null;
    const bytes = new Uint8Array(byteLen);
    for (let i = 0; i < byteLen; i++) bytes[i] = bin.charCodeAt(i);
    const i16 = new Int16Array(bytes.buffer);
    if ((i16[0] & 0xffff) !== 0x5344) return null;
    const hzTenths = ((i16[1] & 0xffff) >>> 4) || 150;
    const hz = hzTenths / 10;
    const maxCount = Math.floor((i16.length - 6) / 4);
    const count = clamp(i16[2], 0, maxCount);
    if (count < 4) return null;

    let accX = i16[3];
    let accY = i16[4];
    let accZ = i16[5];
    const frames = new Array(count);

    for (let i = 0; i < count; i++) {
      const base = 6 + i * 4;
      const w0 = i16[base];
      const w1 = i16[base + 1];
      const dx = ((w0 & 0xff) << 24) >> 24;
      const dy = (((w0 >> 8) & 0xff) << 24) >> 24;
      const dz = ((w1 & 0xff) << 24) >> 24;
      const hi = (w1 >> 8) & 0xff;
      const boost = (hi & 0x80) !== 0 ? 1 : 0;
      const rawP = hi & 0x7f;
      const p7 = rawP & 0x40 ? rawP - 128 : rawP;
      accX += dx;
      accY += dy;
      accZ += dz;
      const hCrad = Math.round(i16[base + 2] * 0.1);
      const pCrad = Math.round(p7 / 0.4);
      const bCrad = Math.round(i16[base + 3] * 0.1);
      frames[i] = [accX, accY, accZ, hCrad, pCrad, bCrad, boost];
    }
    return { hz, frames };
  } catch {
    return null;
  }
}

export async function apiFetchJson(url, options = {}, timeoutMs = API_CONFIG.FETCH_TIMEOUT_MS) {
  if (window.location.protocol === 'file:') {
    throw new Error('Offline file protocol');
  }
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(timeoutMs)
    : undefined;
  let fallbackController = null;
  let timerId = null;
  if (!signal && typeof AbortController !== 'undefined') {
    fallbackController = new AbortController();
    timerId = setTimeout(() => fallbackController.abort(), timeoutMs);
  }
  try {
    const res = await fetch(url, {
      ...options,
      signal: signal || fallbackController?.signal,
    });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    if (timerId !== null) clearTimeout(timerId);
  }
}

function readLocalChallengesMap() {
  try {
    const raw = window.localStorage?.getItem(LOCAL_CHALLENGES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalChallengeDoc(doc) {
  if (!doc || !doc.code) return;
  try {
    const map = readLocalChallengesMap();
    map[doc.code] = doc;
    const keys = Object.keys(map);
    if (keys.length > 24) {
      keys.sort((a, b) => (map[a].timestamp || 0) - (map[b].timestamp || 0));
      for (let i = 0; i < keys.length - 24; i++) delete map[keys[i]];
    }
    window.localStorage?.setItem(LOCAL_CHALLENGES_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

function generateOfflineChallengeCode() {
  const roots = ['KENTE', 'MEROE', 'AKOMA', 'NYAME', 'NUBIA', 'SOLAR', 'SAHEL'];
  const digits = '23456789';
  const root = roots[Math.floor(Math.random() * roots.length)];
  const d = digits[Math.floor(Math.random() * digits.length)];
  return `${root}${d}`;
}

export function getCurrentTrackApiParams() {
  const st = STAGES[gpState.stageIndex] || STAGES[0];
  const flags = getActiveTrackVariantFlags();
  return {
    stageIndex: st.index,
    track: st.theme,
    dir: flags.isReverse ? 'rev' : 'fwd',
    weather: flags.isNightStorm ? 'night' : 'day',
  };
}

export function getTrackConfigKey(track, dir, weather) {
  return `${track}:${dir}:${weather}`;
}

export function buildLocalOfflineLeaderboard(track, dir, weather) {
  const base = LOCAL_GOLD_BASE_MS[track] || 70000;
  const variantFactor = (dir === 'rev' ? 1.018 : 1.0) * (weather === 'night' ? 1.025 : 1.0);
  const entries = LOCAL_SEED_PILOTS.map((p, idx) => {
    const lapTimeMs = Math.round(base * variantFactor * p.mult);
    const splitTimesMs = [];
    for (let s = 1; s <= 12; s++) splitTimesMs.push(Math.round((lapTimeMs * s) / 12));
    return {
      callsign: p.callsign,
      skiffId: p.skiffId,
      liveryId: p.liveryId,
      lapTimeMs,
      bestLapMs: Math.round(lapTimeMs * 0.326),
      splitTimesMs,
      hasGhost: true,
      isSeed: true,
      ghostId: `seed_${track}_${dir}_${weather}_${idx}`,
      timestamp: Date.now() - idx * 3600000,
    };
  });

  const stIdx = STAGES.findIndex((s) => s.theme === track);
  if (stIdx >= 0) {
    const vKey = `s${stIdx}_${dir === 'rev' ? 'rev' : 'fwd'}${weather === 'night' ? '_ns' : '_day'}`;
    const localRec = saveData.ttRecords?.[vKey];
    if (localRec && Number.isFinite(localRec.bestTime)) {
      entries.push({
        callsign: sanitizeCallsign(saveData.callsign),
        skiffId: saveData.selectedSkiff || 'kaelo',
        liveryId: saveData.selectedLivery || 'vanguard',
        lapTimeMs: Math.round(localRec.bestTime * 1000),
        bestLapMs: Math.round((localRec.bestLap || localRec.bestTime / 3) * 1000),
        splitTimesMs: Array.isArray(localRec.splits) ? localRec.splits.map((s) => Math.round(s * 1000)) : [],
        hasGhost: Array.isArray(localRec.frames) && localRec.frames.length > 8,
        isSeed: false,
        isLocalPB: true,
        localFrames: localRec.frames || null,
        ghostId: `local_pb_${vKey}`,
        timestamp: Date.now(),
      });
    }
  }

  entries.sort((a, b) => a.lapTimeMs - b.lapTimeMs);
  return entries.slice(0, 10).map((r, i) => ({ ...r, rank: i + 1 }));
}

export const socialState = {
  online: false,
  loading: false,
  statusText: 'SYNCING...',
  cacheByKey: {},
  activeKey: '',
  activeRecords: [],
  selectedRivalByKey: {},
  loadedRivalGhost: null,
  ghostPayloadCache: {},
  lastSubmission: null,
  lastChallengeCode: null,
  keypadTarget: 'callsign',
  keypadOpen: false,
};

export function getSelectedRivalForCurrentTrack() {
  const { track, dir, weather } = getCurrentTrackApiParams();
  const key = getTrackConfigKey(track, dir, weather);
  return socialState.selectedRivalByKey[key] || null;
}

export async function selectRivalGhost(record, autoFetch = true) {
  const { track, dir, weather } = getCurrentTrackApiParams();
  const key = getTrackConfigKey(track, dir, weather);
  if (!record) {
    delete socialState.selectedRivalByKey[key];
    socialState.loadedRivalGhost = null;
    worldState.onRenderGlobalLeaderboardUI?.();
    worldState.onMarkVRSocialTerminalDirty?.();
    return null;
  }

  const prev = socialState.selectedRivalByKey[key];
  const isSame = prev && ((record.ghostId && prev.ghostId === record.ghostId) || (!record.ghostId && prev.callsign === record.callsign && prev.rank === record.rank));
  if (isSame && !record.isChallenge && !autoFetch) {
    delete socialState.selectedRivalByKey[key];
    socialState.loadedRivalGhost = null;
    worldState.onRenderGlobalLeaderboardUI?.();
    worldState.onMarkVRSocialTerminalDirty?.();
    return null;
  }

  socialState.selectedRivalByKey[key] = record;
  let decoded = null;

  if (record.decodedFrames && record.decodedFrames.length > 4) {
    decoded = { hz: record.ghostHz || 15, frames: record.decodedFrames };
  } else if (record.localFrames && record.localFrames.length > 4) {
    decoded = { hz: 15, frames: record.localFrames };
  } else if (record.ghostId && !record.isSeed && !String(record.ghostId).startsWith('local_')) {
    if (socialState.ghostPayloadCache[record.ghostId]) {
      decoded = socialState.ghostPayloadCache[record.ghostId];
    } else if (autoFetch) {
      try {
        const ghostDoc = await apiFetchJson(
          `${API_CONFIG.GHOST_ENDPOINT}/${encodeURIComponent(record.ghostId)}`
        );
        if (ghostDoc && ghostDoc.ghostPayload) {
          decoded = decodeGhostPayloadFromBase64(ghostDoc.ghostPayload);
          if (decoded) socialState.ghostPayloadCache[record.ghostId] = decoded;
        }
      } catch {
        // Fall back smoothly to deterministic rival pace simulation
      }
    }
  }

  socialState.loadedRivalGhost = {
    key,
    rank: record.rank || null,
    callsign: sanitizeCallsign(record.callsign),
    skiffId: record.skiffId || 'kaelo',
    liveryId: record.liveryId || 'vanguard',
    lapTimeMs: record.lapTimeMs,
    splitTimesMs: Array.isArray(record.splitTimesMs) ? record.splitTimesMs : [],
    isSeed: Boolean(record.isSeed),
    isChallenge: Boolean(record.isChallenge),
    challengeCode: record.challengeCode || null,
    frames: decoded?.frames || null,
    hz: decoded?.hz || 15,
  };

  worldState.onRenderGlobalLeaderboardUI?.();
  worldState.onMarkVRSocialTerminalDirty?.();
  return socialState.loadedRivalGhost;
}

export async function fetchTrackLeaderboard(force = false) {
  const { track, dir, weather } = getCurrentTrackApiParams();
  const key = getTrackConfigKey(track, dir, weather);
  socialState.activeKey = key;

  if (!force && socialState.cacheByKey[key] && Date.now() - socialState.cacheByKey[key].fetchedAt < 12000) {
    socialState.activeRecords = socialState.cacheByKey[key].records;
    if (!socialState.selectedRivalByKey[key] && socialState.activeRecords.length > 0) {
      await selectRivalGhost(socialState.activeRecords[0], false);
    }
    worldState.onRenderGlobalLeaderboardUI?.();
    worldState.onMarkVRSocialTerminalDirty?.();
    return socialState.activeRecords;
  }

  socialState.loading = true;
  socialState.statusText = 'SYNCING...';
  worldState.onRenderGlobalLeaderboardUI?.();

  try {
    const qs = new URLSearchParams({ track, dir, weather }).toString();
    const data = await apiFetchJson(`${API_CONFIG.LEADERBOARD_ENDPOINT}?${qs}`);
    const records = Array.isArray(data?.records) ? data.records : buildLocalOfflineLeaderboard(track, dir, weather);
    socialState.online = true;
    socialState.statusText = 'CLOUDFLARE KV LIVE';
    socialState.cacheByKey[key] = { records, fetchedAt: Date.now() };
    socialState.activeRecords = records;
  } catch {
    socialState.online = false;
    socialState.statusText = 'OFFLINE LOCAL';
    socialState.activeRecords = buildLocalOfflineLeaderboard(track, dir, weather);
  } finally {
    socialState.loading = false;
  }

  if (!socialState.selectedRivalByKey[key] && socialState.activeRecords.length > 0) {
    await selectRivalGhost(socialState.activeRecords[0], false);
  } else if (socialState.selectedRivalByKey[key] && socialState.loadedRivalGhost?.key !== key) {
    await selectRivalGhost(socialState.selectedRivalByKey[key], false);
  }

  worldState.onRenderGlobalLeaderboardUI?.();
  worldState.onMarkVRSocialTerminalDirty?.();
  return socialState.activeRecords;
}

export async function loadChallengeByCode(rawCode) {
  const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) {
    return { ok: false, error: 'Enter a 6-character challenge code (e.g. KENTE7).' };
  }

  let doc = null;
  try {
    doc = await apiFetchJson(`${API_CONFIG.CHALLENGE_ENDPOINT}/${encodeURIComponent(code)}`);
    socialState.online = true;
  } catch {
    const localMap = readLocalChallengesMap();
    doc = localMap[code] || null;
  }

  if (!doc) {
    return { ok: false, error: `Challenge code ${code} not found or expired.` };
  }

  const stageIdx = Math.max(0, STAGES.findIndex((s) => s.theme === doc.track));
  const isRev = doc.dir === 'rev';
  const isNight = doc.weather === 'night';

  gpState.stageIndex = stageIdx;
  if (!isRev && gpState.cupClass === '200cc_mirror') {
    gpState.cupClass = '200cc';
    saveData.cupClass = '200cc';
  }
  gpState.isReverse = isRev;
  gpState.weatherMode = isNight ? 'nightStorm' : 'day';
  gpState.mode = 'timeTrial';

  const decoded = doc.ghostPayload ? decodeGhostPayloadFromBase64(doc.ghostPayload) : null;
  const challengeRecord = {
    rank: null,
    callsign: sanitizeCallsign(doc.callsign),
    skiffId: doc.skiffId || 'kaelo',
    liveryId: doc.liveryId || 'vanguard',
    lapTimeMs: Number(doc.lapTimeMs) || 70000,
    bestLapMs: Number(doc.bestLapMs) || 23000,
    splitTimesMs: Array.isArray(doc.splitTimesMs) ? doc.splitTimesMs : [],
    hasGhost: Boolean(decoded),
    isSeed: false,
    isChallenge: true,
    challengeCode: code,
    ghostId: doc.ghostId || null,
    decodedFrames: decoded?.frames || null,
    ghostHz: decoded?.hz || 15,
  };

  const cfgKey = getTrackConfigKey(STAGES[stageIdx].theme, doc.dir || 'fwd', doc.weather || 'day');
  socialState.selectedRivalByKey[cfgKey] = challengeRecord;
  socialState.loadedRivalGhost = {
    key: cfgKey,
    rank: null,
    callsign: challengeRecord.callsign,
    skiffId: challengeRecord.skiffId,
    liveryId: challengeRecord.liveryId,
    lapTimeMs: challengeRecord.lapTimeMs,
    splitTimesMs: challengeRecord.splitTimesMs,
    isSeed: false,
    isChallenge: true,
    challengeCode: code,
    frames: decoded?.frames || null,
    hz: decoded?.hz || 15,
  };

  worldState.onSetRaceMode?.('timeTrial');
  if (gpState.phase === 'menu') {
    worldState.onBuildStageEnvironment?.(stageIdx);
    worldState.onPlaceRacersOnGrid?.();
    worldState.onRefreshVariantControlsUI?.();
    worldState.onRenderStageButtons?.();
  }
  await fetchTrackLeaderboard(true);
  return { ok: true, challenge: challengeRecord };
}

export async function submitTimeTrialScore({ lapTimeMs, bestLapMs, splitTimesMs, frames }) {
  const { track, dir, weather } = getCurrentTrackApiParams();
  const callsign = sanitizeCallsign(saveData.callsign);
  const skiffId = saveData.selectedSkiff || 'kaelo';
  const liveryId = saveData.selectedLivery || 'vanguard';
  const ghostPayload = encodeGhostFramesToBase64(frames);

  try {
    const res = await apiFetchJson(
      API_CONFIG.SCORE_ENDPOINT,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track,
          dir,
          weather,
          callsign,
          skiffId,
          liveryId,
          lapTimeMs: Math.round(lapTimeMs),
          bestLapMs: Math.round(bestLapMs),
          splitTimesMs: splitTimesMs.map((s) => Math.round(s * 1000)),
          ghostPayload,
        }),
      }
    );
    socialState.online = true;
    socialState.statusText = 'CLOUDFLARE KV LIVE';
    const key = getTrackConfigKey(track, dir, weather);
    if (Array.isArray(res.records)) {
      socialState.cacheByKey[key] = { records: res.records, fetchedAt: Date.now() };
      socialState.activeRecords = res.records;
    }
    socialState.lastSubmission = res;
    socialState.lastChallengeCode = res.challengeCode || null;
    if (res.challengeCode && ghostPayload) {
      saveLocalChallengeDoc({
        code: res.challengeCode,
        track,
        dir,
        weather,
        callsign,
        skiffId,
        liveryId,
        lapTimeMs: Math.round(lapTimeMs),
        bestLapMs: Math.round(bestLapMs),
        splitTimesMs: splitTimesMs.map((s) => Math.round(s * 1000)),
        ghostPayload,
        timestamp: Date.now(),
      });
    }
    worldState.onRenderGlobalLeaderboardUI?.();
    worldState.onMarkVRSocialTerminalDirty?.();
    return { ...res, offline: false };
  } catch {
    socialState.online = false;
    socialState.statusText = 'OFFLINE LOCAL';
    const localBoard = buildLocalOfflineLeaderboard(track, dir, weather);
    const myEntry = localBoard.find((r) => r.callsign === callsign && !r.isSeed);
    const offlineCode = generateOfflineChallengeCode();
    if (ghostPayload) {
      saveLocalChallengeDoc({
        code: offlineCode,
        track,
        dir,
        weather,
        callsign,
        skiffId,
        liveryId,
        lapTimeMs: Math.round(lapTimeMs),
        bestLapMs: Math.round(bestLapMs),
        splitTimesMs: splitTimesMs.map((s) => Math.round(s * 1000)),
        ghostPayload,
        timestamp: Date.now(),
      });
    }
    const fallbackRes = {
      ok: true,
      offline: true,
      track,
      dir,
      weather,
      callsign,
      lapTimeMs: Math.round(lapTimeMs),
      rank: myEntry ? myEntry.rank : null,
      previousRank: null,
      improvedRank: Boolean(myEntry),
      challengeCode: offlineCode,
      records: localBoard,
    };
    socialState.lastSubmission = fallbackRes;
    socialState.lastChallengeCode = offlineCode;
    socialState.activeRecords = localBoard;
    worldState.onRenderGlobalLeaderboardUI?.();
    worldState.onMarkVRSocialTerminalDirty?.();
    return fallbackRes;
  }
}

export async function requestChallengeCode({ lapTimeMs, bestLapMs, splitTimesMs, frames }) {
  const { track, dir, weather } = getCurrentTrackApiParams();
  const callsign = sanitizeCallsign(saveData.callsign);
  const skiffId = saveData.selectedSkiff || 'kaelo';
  const liveryId = saveData.selectedLivery || 'vanguard';
  const ghostPayload = encodeGhostFramesToBase64(frames);
  if (!ghostPayload) return { ok: false, error: 'No ghost frames available.' };

  try {
    const res = await apiFetchJson(
      API_CONFIG.CHALLENGE_ENDPOINT,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          track,
          dir,
          weather,
          callsign,
          skiffId,
          liveryId,
          lapTimeMs: Math.round(lapTimeMs),
          bestLapMs: Math.round(bestLapMs),
          splitTimesMs: splitTimesMs.map((s) => Math.round(s * 1000)),
          ghostPayload,
        }),
      }
    );
    socialState.lastChallengeCode = res.code;
    saveLocalChallengeDoc({
      code: res.code,
      track,
      dir,
      weather,
      callsign,
      skiffId,
      liveryId,
      lapTimeMs: Math.round(lapTimeMs),
      bestLapMs: Math.round(bestLapMs),
      splitTimesMs: splitTimesMs.map((s) => Math.round(s * 1000)),
      ghostPayload,
      timestamp: Date.now(),
    });
    return { ok: true, code: res.code, offline: false };
  } catch {
    const code = generateOfflineChallengeCode();
    socialState.lastChallengeCode = code;
    saveLocalChallengeDoc({
      code,
      track,
      dir,
      weather,
      callsign,
      skiffId,
      liveryId,
      lapTimeMs: Math.round(lapTimeMs),
      bestLapMs: Math.round(bestLapMs),
      splitTimesMs: splitTimesMs.map((s) => Math.round(s * 1000)),
      ghostPayload,
      timestamp: Date.now(),
    });
    return { ok: true, code, offline: true };
  }
}

export function setPilotCallsign(raw) {
  saveData.callsign = sanitizeCallsign(raw);
  persistSaveData();
  worldState.onRenderPilotCallsignUI?.();
  worldState.onMarkVRSocialTerminalDirty?.();
  return saveData.callsign;
}
