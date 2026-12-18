/**
 * SANKOFA DRIFT VR: Solar Skiff Grand Prix
 * Cloudflare Worker API + Static Assets + KV Backend
 *
 * Endpoints:
 *   GET  /api/leaderboard?track=<trackId>&dir=<fwd|rev>&weather=<day|night>
 *   POST /api/score
 *   GET  /api/ghost/:ghostId
 *   POST /api/challenge
 *   GET  /api/challenge/:code
 *   *    Fallback -> env.ASSETS.fetch(request)
 */

const TRACK_SLUGS = ['meroe', 'serengeti', 'kilimanjaro', 'victoria', 'caldera'];

// Sanity-checked 3-lap minimum bounds (ms) per circuit so impossible times are rejected
const TRACK_MIN_MS = {
  meroe: 28000,
  serengeti: 29000,
  kilimanjaro: 28000,
  victoria: 30000,
  caldera: 31000,
};
const MAX_RUN_MS = 600000;

// Baseline Sovereign Benchmark times (3-lap total ms) so every variant has an active Top 10 board immediately
const TRACK_GOLD_BASE_MS = {
  meroe: 68400,
  serengeti: 70200,
  kilimanjaro: 69100,
  victoria: 72600,
  caldera: 74800,
};

const VALID_SKIFFS = new Set(['kaelo', 'zuri', 'kwame']);
const VALID_LIVERIES = new Set(['vanguard', 'kente', 'ndebele', 'sahel', 'eclipse']);

const SEED_PILOTS = [
  { callsign: 'SANKOFA', skiffId: 'kwame', liveryId: 'kente', mult: 1.000 },
  { callsign: 'ZURI-PRIME', skiffId: 'zuri', liveryId: 'eclipse', mult: 1.022 },
  { callsign: 'KWAME-X', skiffId: 'kwame', liveryId: 'ndebele', mult: 1.045 },
  { callsign: 'NIA-SOL', skiffId: 'kaelo', liveryId: 'sahel', mult: 1.070 },
  { callsign: 'MEROE-ACE', skiffId: 'kaelo', liveryId: 'kente', mult: 1.098 },
  { callsign: 'AKOMA-01', skiffId: 'zuri', liveryId: 'vanguard', mult: 1.128 },
  { callsign: 'NYAME', skiffId: 'zuri', liveryId: 'eclipse', mult: 1.160 },
  { callsign: 'ASHANTI', skiffId: 'kaelo', liveryId: 'ndebele', mult: 1.194 },
  { callsign: 'NUBIA', skiffId: 'kwame', liveryId: 'sahel', mult: 1.230 },
  { callsign: 'SOLAR-01', skiffId: 'kaelo', liveryId: 'vanguard', mult: 1.268 },
];

const STATIC_CACHE_EXT_RE = /\.(glb|webp|jpg|jpeg|png|hdr|ogg|mp3|wav|wasm|js|mjs|css|svg)$/i;
const MAX_JSON_BODY_BYTES = 24576;
const RATE_LIMIT_WINDOW_MS = 60000;
const RATE_LIMIT_MAX_POSTS = 24;
const MAX_RATE_LIMIT_BUCKETS = 4096;
const postRateBuckets = new Map();
let nextRateBucketSweepAt = 0;

/**
 * Lightweight per-isolate sliding-window POST rate limiter.
 * @param {Request} request
 * @returns {boolean} True if allowed, false if rate-limited (429).
 */
function checkPostRateLimit(request) {
  const ip =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'local';
  const now = Date.now();
  if (now >= nextRateBucketSweepAt) {
    nextRateBucketSweepAt = now + RATE_LIMIT_WINDOW_MS;
    for (const [bucketIp, bucket] of postRateBuckets) {
      if (now - bucket.start > RATE_LIMIT_WINDOW_MS) postRateBuckets.delete(bucketIp);
    }
    while (postRateBuckets.size >= MAX_RATE_LIMIT_BUCKETS && !postRateBuckets.has(ip)) {
      postRateBuckets.delete(postRateBuckets.keys().next().value);
    }
  }
  const bucket = postRateBuckets.get(ip);
  if (!bucket || now - bucket.start > RATE_LIMIT_WINDOW_MS) {
    postRateBuckets.set(ip, { start: now, count: 1 });
    return true;
  }
  if (bucket.count >= RATE_LIMIT_MAX_POSTS) return false;
  bucket.count += 1;
  return true;
}

/**
 * Safely parse a JSON POST body with a strict byte-length cap to prevent DoS payloads.
 * @param {Request} request
 * @returns {Promise<{ ok: true, data: any } | { ok: false, status: number, error: string }>}
 */
async function readBoundedJson(request) {
  const contentType = request.headers.get('Content-Type')?.split(';', 1)[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return { ok: false, status: 400, error: 'Content-Type must be application/json' };
  }
  const contentLength = request.headers.get('Content-Length');
  if (contentLength !== null && !/^\d+$/.test(contentLength)) {
    return { ok: false, status: 400, error: 'Invalid Content-Length header' };
  }
  if (contentLength !== null && Number(contentLength) > MAX_JSON_BODY_BYTES) {
    return { ok: false, status: 413, error: `Payload exceeds ${MAX_JSON_BODY_BYTES} byte limit` };
  }

  if (!request.body) return { ok: false, status: 400, error: 'JSON request body is required' };
  const reader = request.body.getReader();
  const chunks = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_JSON_BODY_BYTES) {
        try {
          await reader.cancel();
        } catch {}
        return { ok: false, status: 413, error: `Payload exceeds ${MAX_JSON_BODY_BYTES} byte limit` };
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, status: 400, error: 'Unable to read JSON request body' };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return { ok: false, status: 400, error: 'Invalid JSON payload' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, status: 400, error: 'JSON payload must be an object' };
  }
  return { ok: true, data };
}

const FEATURED_SEED_CHALLENGES = {
  MEROE1: { track: 'meroe', dir: 'fwd', weather: 'day', seedIdx: 0 },
  SEREN1: { track: 'serengeti', dir: 'fwd', weather: 'day', seedIdx: 1 },
  KILIM1: { track: 'kilimanjaro', dir: 'fwd', weather: 'day', seedIdx: 2 },
  VICTO1: { track: 'victoria', dir: 'fwd', weather: 'day', seedIdx: 3 },
  CALDR1: { track: 'caldera', dir: 'fwd', weather: 'night', seedIdx: 4 },
};

const CHALLENGE_ROOTS_5 = [
  'KENTE', 'MEROE', 'AKOMA', 'NYAME', 'NUBIA',
  'SOLAR', 'SAHEL', 'ZURI0', 'KWAME', 'AEGIS',
];
const CHALLENGE_ROOTS_4 = ['DRFT', 'SKIF', 'GOLD', 'APEX', 'NOVA', 'ASNT'];
const ALPHANUM = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

// In-memory fallback store used only if LEADERBOARD_KV is not yet bound in local preview
const memoryFallbackKV = new Map();

function hasLiveKV(env) {
  return Boolean(
    env &&
      env.LEADERBOARD_KV &&
      typeof env.LEADERBOARD_KV.get === 'function' &&
      typeof env.LEADERBOARD_KV.put === 'function'
  );
}

async function kvGetJSON(env, key) {
  if (hasLiveKV(env)) {
    return env.LEADERBOARD_KV.get(key, 'json');
  }
  const raw = memoryFallbackKV.get(key);
  return raw ? JSON.parse(raw) : null;
}

async function kvPutJSON(env, key, value, ttlSeconds = null) {
  const serialized = JSON.stringify(value);
  if (hasLiveKV(env)) {
    const opts = ttlSeconds ? { expirationTtl: ttlSeconds } : undefined;
    await env.LEADERBOARD_KV.put(key, serialized, opts);
    return;
  }
  memoryFallbackKV.set(key, serialized);
}

function corsHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    ...extra,
  };
}

function jsonResponse(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: corsHeaders(extraHeaders),
  });
}

function normalizeTrack(raw) {
  if (raw === null || raw === undefined) return 'meroe';
  const s = String(raw).trim().toLowerCase();
  if (TRACK_SLUGS.includes(s)) return s;
  const idx = Number(s);
  if (Number.isInteger(idx) && idx >= 0 && idx < TRACK_SLUGS.length) {
    return TRACK_SLUGS[idx];
  }
  return null;
}

function normalizeDir(raw) {
  if (raw === null || raw === undefined || raw === '') return 'fwd';
  const s = String(raw).trim().toLowerCase();
  if (s === 'rev' || s === 'reverse' || s === 'r') return 'rev';
  if (s === 'fwd' || s === 'forward' || s === 'f') return 'fwd';
  return null;
}

function normalizeWeather(raw) {
  if (raw === null || raw === undefined || raw === '') return 'day';
  const s = String(raw).trim().toLowerCase();
  if (s === 'night' || s === 'nightstorm' || s === 'storm') return 'night';
  if (s === 'day' || s === 'clear') return 'day';
  return null;
}

export function sanitizeCallsign(raw) {
  const cleaned = String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/^-+|-+$/g, '')
    .slice(0, 12);
  if (cleaned.length < 3) return 'SOLAR-01';
  return cleaned;
}

function validateGhostPayload(b64) {
  if (typeof b64 !== 'string' || b64.length < 12) return false;
  // Max 16,384 base64 chars => < 12 KB decoded Int16Array binary
  if (b64.length > 16384) return false;
  if (!/^[A-Za-z0-9+/=]+$/.test(b64)) return false;
  try {
    const bin = atob(b64.slice(0, 16));
    if (bin.length < 10) return false;
    // Little-endian Int16 magic 0x5344 ('D' = 0x44, 'S' = 0x53)
    const magic = bin.charCodeAt(0) | (bin.charCodeAt(1) << 8);
    return magic === 0x5344;
  } catch {
    return false;
  }
}

function parseRaceSubmission(body) {
  const track = normalizeTrack(body.track);
  if (!track) return { ok: false, error: 'Invalid track' };

  const dir = normalizeDir(body.dir);
  if (!dir) return { ok: false, error: 'Invalid direction' };
  const weather = normalizeWeather(body.weather);
  if (!weather) return { ok: false, error: 'Invalid weather' };

  if (body.callsign !== undefined && (typeof body.callsign !== 'string' || body.callsign.length > 64)) {
    return { ok: false, error: 'Invalid callsign' };
  }
  const callsign = sanitizeCallsign(body.callsign);
  const skiffId = body.skiffId ?? 'kaelo';
  if (typeof skiffId !== 'string' || !VALID_SKIFFS.has(skiffId)) {
    return { ok: false, error: 'Invalid skiffId' };
  }
  const liveryId = body.liveryId ?? 'vanguard';
  if (typeof liveryId !== 'string' || !VALID_LIVERIES.has(liveryId)) {
    return { ok: false, error: 'Invalid liveryId' };
  }

  const lapTimeMs = body.lapTimeMs;
  const minLapTimeMs = TRACK_MIN_MS[track];
  if (!Number.isSafeInteger(lapTimeMs) || lapTimeMs < minLapTimeMs || lapTimeMs > MAX_RUN_MS) {
    return {
      ok: false,
      error: `lapTimeMs out of bounds (${minLapTimeMs}..${MAX_RUN_MS})`,
    };
  }

  const bestLapMs =
    body.bestLapMs === undefined || body.bestLapMs === null
      ? Math.round(lapTimeMs / 3)
      : body.bestLapMs;
  if (
    !Number.isSafeInteger(bestLapMs) ||
    bestLapMs < Math.round(minLapTimeMs * 0.25) ||
    bestLapMs > lapTimeMs
  ) {
    return { ok: false, error: 'Invalid bestLapMs' };
  }

  let splitTimesMs = [];
  if (body.splitTimesMs !== undefined) {
    if (
      !Array.isArray(body.splitTimesMs) ||
      body.splitTimesMs.length > 12 ||
      body.splitTimesMs.some((time, index, splits) =>
        !Number.isSafeInteger(time) ||
        time < 0 ||
        time > lapTimeMs ||
        (index > 0 && time < splits[index - 1])
      )
    ) {
      return { ok: false, error: 'Invalid splitTimesMs' };
    }
    splitTimesMs = body.splitTimesMs;
  }

  return {
    ok: true,
    value: { track, dir, weather, callsign, skiffId, liveryId, lapTimeMs, bestLapMs, splitTimesMs },
  };
}

function buildSeedRecords(track, dir, weather) {
  const base = TRACK_GOLD_BASE_MS[track] || 70000;
  const variantFactor = (dir === 'rev' ? 1.018 : 1.0) * (weather === 'night' ? 1.025 : 1.0);
  return SEED_PILOTS.map((p, idx) => {
    const lapTimeMs = Math.round(base * variantFactor * p.mult);
    const splitTimesMs = [];
    for (let s = 1; s <= 12; s++) {
      splitTimesMs.push(Math.round((lapTimeMs * s) / 12));
    }
    const ghostId = `seed_${track}_${dir}_${weather}_${idx}`;
    return {
      callsign: p.callsign,
      skiffId: p.skiffId,
      liveryId: p.liveryId,
      lapTimeMs,
      bestLapMs: Math.round(lapTimeMs * 0.326),
      splitTimesMs,
      hasGhost: true,
      isSeed: true,
      ghostId,
      timestamp: 1765497600000 - idx * 3600000,
    };
  });
}

function mergeAndRankTop10(humanRecords, track, dir, weather) {
  const byEntryKey = new Map();
  for (const r of humanRecords) {
    const key = `human:${r.callsign}`;
    const prev = byEntryKey.get(key);
    if (!prev || r.lapTimeMs < prev.lapTimeMs) {
      byEntryKey.set(key, r);
    }
  }
  // Blend pre-seeded Afrofuturist rival benchmarks when fewer than 6 human entries exist (or to fill Top 10)
  if (byEntryKey.size < 10) {
    const seeds = buildSeedRecords(track, dir, weather);
    const minNeeded = byEntryKey.size < 6 ? 10 : Math.max(0, 10 - byEntryKey.size);
    let added = 0;
    for (const seed of seeds) {
      if (added >= minNeeded) break;
      const key = `seed:${seed.callsign}`;
      if (!byEntryKey.has(key)) {
        byEntryKey.set(key, seed);
        added++;
      }
    }
  }
  const sorted = Array.from(byEntryKey.values())
    .sort((a, b) => a.lapTimeMs - b.lapTimeMs)
    .slice(0, 10);
  return sorted.map((entry, i) => ({
    rank: i + 1,
    callsign: entry.callsign,
    skiffId: entry.skiffId,
    liveryId: entry.liveryId,
    lapTimeMs: entry.lapTimeMs,
    bestLapMs: entry.bestLapMs || Math.round(entry.lapTimeMs / 3),
    splitTimesMs: Array.isArray(entry.splitTimesMs) ? entry.splitTimesMs.slice(0, 12) : [],
    hasGhost: Boolean(entry.hasGhost && entry.ghostId),
    isSeed: Boolean(entry.isSeed),
    ghostId: entry.ghostId || null,
    challengeCode: entry.challengeCode || null,
    timestamp: entry.timestamp || Date.now(),
  }));
}

async function generateUniqueChallengeCode(env) {
  for (let attempt = 0; attempt < 8; attempt++) {
    let code;
    if (attempt < 5) {
      const root = CHALLENGE_ROOTS_5[Math.floor(Math.random() * CHALLENGE_ROOTS_5.length)];
      const digit = ALPHANUM[Math.floor(Math.random() * 8)]; // '2'..'9'
      code = `${root}${digit}`;
    } else {
      const root = CHALLENGE_ROOTS_4[Math.floor(Math.random() * CHALLENGE_ROOTS_4.length)];
      const c1 = ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
      const c2 = ALPHANUM[Math.floor(Math.random() * ALPHANUM.length)];
      code = `${root}${c1}${c2}`;
    }
    const existing = await kvGetJSON(env, `challenge:${code}`);
    if (!existing) return code;
  }
  const fallbackSuffix = Math.random().toString(36).toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 2);
  return `SKIF${fallbackSuffix.padEnd(2, '7')}`;
}

async function handleGetLeaderboard(url, env) {
  const track = normalizeTrack(url.searchParams.get('track'));
  if (!track) {
    return jsonResponse({ error: 'Invalid track parameter' }, 400);
  }
  const dir = normalizeDir(url.searchParams.get('dir'));
  if (!dir) return jsonResponse({ error: 'Invalid direction parameter' }, 400);
  const weather = normalizeWeather(url.searchParams.get('weather'));
  if (!weather) return jsonResponse({ error: 'Invalid weather parameter' }, 400);
  const lbKey = `lb:v1:${track}:${dir}:${weather}`;

  const stored = (await kvGetJSON(env, lbKey)) || [];
  const records = mergeAndRankTop10(Array.isArray(stored) ? stored : [], track, dir, weather);

  return jsonResponse(
    {
      track,
      dir,
      weather,
      records,
      updatedAt: Date.now(),
    },
    200,
    { 'Cache-Control': 'public, max-age=15' }
  );
}

async function handlePostScore(request, env) {
  if (!checkPostRateLimit(request)) {
    return jsonResponse({ error: 'Too many submissions. Please retry shortly.' }, 429, { 'Retry-After': '60' });
  }
  const parsed = await readBoundedJson(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const submission = parseRaceSubmission(parsed.data);
  if (!submission.ok) return jsonResponse({ error: submission.error }, 400);
  const { track, dir, weather, callsign, skiffId, liveryId, lapTimeMs, bestLapMs, splitTimesMs } =
    submission.value;
  const body = parsed.data;

  const hasValidGhost = validateGhostPayload(body.ghostPayload);
  if (body.ghostPayload !== undefined && body.ghostPayload !== null && !hasValidGhost) {
    return jsonResponse({ error: 'Invalid ghostPayload' }, 400);
  }
  const now = Date.now();
  const lbKey = `lb:v1:${track}:${dir}:${weather}`;
  const rawStored = await kvGetJSON(env, lbKey);
  const storedHumans = Array.isArray(rawStored) ? rawStored : [];

  const beforeBoard = mergeAndRankTop10(storedHumans, track, dir, weather);
  const prevEntry = beforeBoard.find((r) => r.callsign === callsign && !r.isSeed);
  const previousRank = prevEntry ? prevEntry.rank : null;

  // Always mint a 30-day 6-character challenge code if a valid ghost payload was supplied
  let challengeCode = null;
  let ghostId = null;

  if (hasValidGhost) {
    ghostId = `gh_${track}_${dir}_${weather}_${now.toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    challengeCode = await generateUniqueChallengeCode(env);
    const challengeDoc = {
      code: challengeCode,
      ghostId,
      track,
      dir,
      weather,
      callsign,
      skiffId,
      liveryId,
      lapTimeMs,
      bestLapMs,
      splitTimesMs,
      ghostPayload: body.ghostPayload,
      timestamp: now,
    };
    await kvPutJSON(env, `challenge:${challengeCode}`, challengeDoc, 2592000); // 30 days TTL
  }

  // Determine whether this run qualifies for Top 10 on this track configuration
  const candidate = {
    callsign,
    skiffId,
    liveryId,
    lapTimeMs,
    bestLapMs,
    splitTimesMs,
    hasGhost: hasValidGhost,
    isSeed: false,
    ghostId,
    challengeCode,
    timestamp: now,
  };

  const nextHumans = storedHumans.filter((r) => r.callsign !== callsign);
  const existingHuman = storedHumans.find((r) => r.callsign === callsign);
  if (!existingHuman || lapTimeMs < existingHuman.lapTimeMs) {
    nextHumans.push(candidate);
  } else {
    nextHumans.push(existingHuman);
  }

  // Keep top 10 human submissions sorted ascending
  nextHumans.sort((a, b) => a.lapTimeMs - b.lapTimeMs);
  const trimmedHumans = nextHumans.slice(0, 10);
  const afterBoard = mergeAndRankTop10(trimmedHumans, track, dir, weather);
  const myRanked = afterBoard.find((r) => r.callsign === callsign && !r.isSeed);
  const newRank = myRanked ? myRanked.rank : null;

  // Persist ghost payload in KV if ranked in Top 10
  if (newRank !== null && hasValidGhost && ghostId && (!existingHuman || lapTimeMs < existingHuman.lapTimeMs)) {
    await kvPutJSON(env, `ghost:${ghostId}`, {
      ghostId,
      track,
      dir,
      weather,
      callsign,
      skiffId,
      liveryId,
      lapTimeMs,
      bestLapMs,
      splitTimesMs,
      ghostPayload: body.ghostPayload,
      timestamp: now,
    });
  }
  await kvPutJSON(env, lbKey, trimmedHumans);

  return jsonResponse({
    ok: true,
    track,
    dir,
    weather,
    callsign,
    lapTimeMs,
    previousRank,
    rank: newRank,
    improvedRank: newRank !== null && (previousRank === null || newRank < previousRank),
    challengeCode,
    ghostId: myRanked?.ghostId || ghostId,
    records: afterBoard,
  });
}

async function handleGetGhost(ghostId, env) {
  const cleanId = String(ghostId || '').trim();
  if (!cleanId || cleanId.length > 96) {
    return jsonResponse({ error: 'Invalid ghostId' }, 400);
  }

  // Check if this is one of the pre-seeded Sovereign World Record ghosts
  if (cleanId.startsWith('seed_')) {
    const parts = cleanId.split('_');
    const track = normalizeTrack(parts[1]) || 'meroe';
    const dir = normalizeDir(parts[2]);
    const weather = normalizeWeather(parts[3]);
    const idx = clampInt(Number(parts[4]) || 0, 0, SEED_PILOTS.length - 1);
    const seed = buildSeedRecords(track, dir, weather)[idx];
    return jsonResponse(
      {
        ghostId: cleanId,
        track,
        dir,
        weather,
        callsign: seed.callsign,
        skiffId: seed.skiffId,
        liveryId: seed.liveryId,
        lapTimeMs: seed.lapTimeMs,
        splitTimesMs: seed.splitTimesMs,
        isSeed: true,
        ghostPayload: null,
      },
      200,
      { 'Cache-Control': 'public, max-age=3600' }
    );
  }

  const doc = await kvGetJSON(env, `ghost:${cleanId}`);
  if (!doc) {
    return jsonResponse({ error: 'Ghost replay not found' }, 404);
  }
  return jsonResponse(doc, 200, { 'Cache-Control': 'public, max-age=3600' });
}

async function handlePostChallenge(request, env) {
  if (!checkPostRateLimit(request)) {
    return jsonResponse({ error: 'Too many challenge requests. Please retry shortly.' }, 429, { 'Retry-After': '60' });
  }
  const parsed = await readBoundedJson(request);
  if (!parsed.ok) return jsonResponse({ error: parsed.error }, parsed.status);
  const submission = parseRaceSubmission(parsed.data);
  if (!submission.ok) return jsonResponse({ error: submission.error }, 400);
  const { track, dir, weather, callsign, skiffId, liveryId, lapTimeMs, bestLapMs, splitTimesMs } =
    submission.value;
  const body = parsed.data;
  if (!validateGhostPayload(body.ghostPayload)) {
    return jsonResponse({ error: 'Valid Int16Array base64 ghostPayload (< 12 KB) required' }, 400);
  }

  const code = await generateUniqueChallengeCode(env);
  const now = Date.now();

  const doc = {
    code,
    track,
    dir,
    weather,
    callsign,
    skiffId,
    liveryId,
    lapTimeMs,
    bestLapMs,
    splitTimesMs,
    ghostPayload: body.ghostPayload,
    timestamp: now,
  };
  await kvPutJSON(env, `challenge:${code}`, doc, 2592000); // 30 days TTL

  return jsonResponse({
    ok: true,
    code,
    expiresInDays: 30,
    track,
    dir,
    weather,
    callsign,
    lapTimeMs,
  });
}

async function handleGetChallenge(rawCode, env) {
  const code = String(rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (code.length !== 6) {
    return jsonResponse({ error: 'Challenge code must be 6 alphanumeric characters' }, 400);
  }
  const doc = await kvGetJSON(env, `challenge:${code}`);
  if (!doc) {
    const featured = FEATURED_SEED_CHALLENGES[code];
    if (featured) {
      const seeds = buildSeedRecords(featured.track, featured.dir, featured.weather);
      const seed = seeds[featured.seedIdx] || seeds[0];
      return jsonResponse(
        {
          code,
          ghostId: seed.ghostId,
          track: featured.track,
          dir: featured.dir,
          weather: featured.weather,
          callsign: seed.callsign,
          skiffId: seed.skiffId,
          liveryId: seed.liveryId,
          lapTimeMs: seed.lapTimeMs,
          bestLapMs: seed.bestLapMs,
          splitTimesMs: seed.splitTimesMs,
          ghostPayload: null,
          isSeed: true,
          timestamp: seed.timestamp,
        },
        200,
        { 'Cache-Control': 'public, max-age=60' }
      );
    }
    return jsonResponse({ error: `Challenge code ${code} not found or expired` }, 404);
  }
  return jsonResponse(doc, 200, { 'Cache-Control': 'public, max-age=60' });
}

function clampInt(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Non-/api/* requests pass straight through to Static Assets binding with edge Cache-Control
    if (!url.pathname.startsWith('/api/')) {
      if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        const assetRes = await env.ASSETS.fetch(request);
        if (assetRes.ok) {
          const headers = new Headers(assetRes.headers);
          headers.set('X-Content-Type-Options', 'nosniff');
          headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
          if (STATIC_CACHE_EXT_RE.test(url.pathname)) {
            headers.set('Cache-Control', 'public, max-age=86400');
          }
          return new Response(assetRes.body, {
            status: assetRes.status,
            statusText: assetRes.statusText,
            headers,
          });
        }
        return assetRes;
      }
      return new Response('Static ASSETS binding unavailable', { status: 404 });
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    try {
      if (request.method === 'GET' && url.pathname === '/api/leaderboard') {
        return await handleGetLeaderboard(url, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/score') {
        return await handlePostScore(request, env);
      }
      if (request.method === 'GET' && url.pathname.startsWith('/api/ghost/')) {
        let ghostId;
        try {
          ghostId = decodeURIComponent(url.pathname.slice('/api/ghost/'.length));
        } catch {
          return jsonResponse({ error: 'Invalid ghostId encoding' }, 400);
        }
        return await handleGetGhost(ghostId, env);
      }
      if (request.method === 'POST' && url.pathname === '/api/challenge') {
        return await handlePostChallenge(request, env);
      }
      if (request.method === 'GET' && url.pathname.startsWith('/api/challenge/')) {
        let code;
        try {
          code = decodeURIComponent(url.pathname.slice('/api/challenge/'.length));
        } catch {
          return jsonResponse({ error: 'Invalid challenge code encoding' }, 400);
        }
        return await handleGetChallenge(code, env);
      }
      return jsonResponse({ error: 'Unknown API route' }, 404);
    } catch {
      return jsonResponse({ error: 'Internal Worker error' }, 500);
    }
  },
};
