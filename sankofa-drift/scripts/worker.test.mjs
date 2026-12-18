import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker.js';

let requestNumber = 0;

function jsonRequest(path, payload) {
  requestNumber += 1;
  return new Request(`https://sankofa.test${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'CF-Connecting-IP': `192.0.2.${requestNumber}`,
    },
    body: JSON.stringify(payload),
  });
}

function validSubmission(overrides = {}) {
  return {
    track: 'meroe',
    dir: 'fwd',
    weather: 'day',
    callsign: 'SOLAR-01',
    skiffId: 'kaelo',
    liveryId: 'vanguard',
    lapTimeMs: 68400,
    bestLapMs: 22800,
    splitTimesMs: Array.from({ length: 12 }, (_, index) => (index + 1) * 5700),
    ...overrides,
  };
}

test('score submissions sanitize callsigns and emit security headers', async () => {
  const response = await worker.fetch(
    jsonRequest('/api/score', validSubmission({ callsign: '<pilot>' })),
    {}
  );
  const result = await response.json();

  assert.equal(response.status, 200);
  assert.equal(result.callsign, 'PILOT');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), '*');
});

test('score submissions reject invalid shapes, variants, and impossible times', async () => {
  const invalidCases = [
    ['not-an-object', 'JSON payload must be an object'],
    [validSubmission({ dir: 'sideways' }), 'Invalid direction'],
    [validSubmission({ lapTimeMs: 1 }), 'lapTimeMs out of bounds'],
    [validSubmission({ bestLapMs: 900000 }), 'Invalid bestLapMs'],
    [validSubmission({ splitTimesMs: [5000, 4000] }), 'Invalid splitTimesMs'],
  ];

  for (const [payload, expectedError] of invalidCases) {
    const request = jsonRequest(
      '/api/score',
      payload === 'not-an-object' ? null : payload
    );
    const response = await worker.fetch(request, {});
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, new RegExp(expectedError));
  }
});

test('oversized request bodies are rejected before JSON parsing', async () => {
  const request = jsonRequest('/api/challenge', { data: 'x'.repeat(25 * 1024) });
  const response = await worker.fetch(request, {});

  assert.equal(response.status, 413);
});

test('challenge submissions require a well-formed encoded ghost', async () => {
  const response = await worker.fetch(
    jsonRequest('/api/challenge', validSubmission({ ghostPayload: 'not-a-ghost' })),
    {}
  );

  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /ghostPayload/);
});

test('KV failures are surfaced as server errors instead of silently switching stores', async () => {
  const response = await worker.fetch(
    new Request('https://sankofa.test/api/leaderboard?track=meroe', {
      headers: { 'CF-Connecting-IP': '192.0.2.250' },
    }),
    {
      LEADERBOARD_KV: {
        get: async () => {
          throw new Error('KV unavailable');
        },
        put: async () => {},
      },
    }
  );

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: 'Internal Worker error' });
});
