# SANKOFA DRIFT VR: Solar Skiff Grand Prix

Afrofuturist anti-gravity VR & browser racing built with **Three.js (WebXR)**, **Web Audio HRTF DSP**, a **Zero-Login CC0 Asset Pipeline**, and a **Cloudflare Workers + KV** global ghost-replay backend — targeting stable **72–90 FPS on Meta Quest 3S**, Desktop PC/Mac, and Mobile touch screens.

## Architecture Overview

```text
sankofa-drift/
├── index.html              # Semantic entry shell + Open Graph / Twitter Card metadata
├── favicon.svg             # Custom Adinkra Solar Skiff vector icon
├── styles/
│   └── main.css            # Extracted responsive HUD, Hangar Dock, and mobile touch styles
├── src/
│   ├── main.js             # App bootstrap, 90 Hz fixed-timestep loop, VR/Desktop input & HUD
│   ├── config.js           # Frozen physics, camera, render, audio & API configuration constants
│   ├── constants.js        # Stage circuits, skiff stats, progression & localStorage persistence
│   ├── graphics.js         # ACES Filmic WebXR renderer, HDRI IBL, ringed-planet vista, water & GPU disposal
│   ├── tracks.js           # Spline track ribbons, PBR road shaders, instanced city/biome landmarks & hazards
│   ├── skiffs.js           # First-person VR cockpit rig, xrSpaceRig recenter pivot, rivals & dual ghosts
│   ├── physics.js          # Deterministic arcade-drift physics, glider flight & combat projectiles
│   ├── audio.js            # 3-band RPM sample-crossfading engine, HRTF 3D spatialization & reverb
│   ├── hangar.js           # Interactive 3D Sovereign Hangar Hub with 4 diegetic holo-consoles
│   ├── comfort.js          # Dynamic peripheral vignette, horizon lock, 0.4s exposure fade & pause menu
│   ├── tutorial.js         # 60-second Neo-Meroë Proving Ground 4-step Rookie Flight Check
│   ├── network.js          # 5s-timeout Cloudflare Worker client + Int16Array ghost codec + offline fallback
│   └── ui.js               # Device/WebXR CTA router, mobile virtual thumb-pad & clipboard helpers
├── scripts/
│   ├── build-assets.mjs    # Zero-login CC0 HDRI/PBR + 25 Draco-compressed .glb mesh compiler
│   └── build-audio.mjs     # Zero-login CC0 recorded .ogg SFX pipeline (preserves music1.mp3)
├── models/                 # 25 Draco-compressed .glb assets + self-hosted Draco WASM decoders
├── textures/               # CC0 HDRI skies, 1024px PBR texture sets & 1200x630 og-preview.jpg
├── audio/                  # CC0 recorded .ogg engine/SFX samples + music1.mp3 race soundtrack
├── worker.js               # Cloudflare Worker API + static asset edge caching + KV storage
└── wrangler.jsonc          # Unified Cloudflare Workers + Static Assets + KV configuration
```

## Key Engineering Highlights

- **WebXR & Meta Quest 3S Performance Hygiene**
  - Rigid 3-tier cockpit hierarchy (`playerSkiffRoot → cockpitRig → xrSpaceRig → camera & xrControllers`) keeps 6-DOF head-look free while aligning yaw recenter directly over the skiff nose (`-Z`) and keeping cockpit HUDs locked to the prow.
  - Preallocated render-loop scratch objects, `InstancedMesh` batching (designed to keep draw calls under ~140), explicit `disposeSceneResources()` cleanup across scene transitions, and a deterministic 90 Hz fixed-timestep physics accumulator (`MAX_FRAME_DT = 0.05s`).
  - Full VR Comfort suite: 4-level peripheral vignette shader, yaw-safe Horizon Stabilization, Tactile Yoke vs. Arcade Thumbstick modes, Left/Right Dominant Hand swap, Snap/Smooth Hangar turning, and instant Seated Recenter.
- **Zero-Login Open-Source Asset & Audio Pipelines**
  - `scripts/build-assets.mjs` downloads unauthenticated CC0 HDRI/PBR maps from Poly Haven, rasterizes `1024×1024` curtain-wall facade and high-contrast paver PBR atlases via `sharp`, and compiles + vertex-AO-bakes + Draco-compresses 25 `.glb` models using `three` + `@gltf-transform` + `draco3dgltf` — no Blender, accounts, or API keys required.
  - `scripts/build-audio.mjs` builds a full recorded `.ogg` audio library powering a 3-band RPM sample-crossfading engine synthesizer, velocity-scaled crash/wall-grind foley, and HRTF 3D Doppler spatialization.
- **Cloudflare Workers + KV Ghost Replay & Challenge API (`worker.js`)**
  - `GET /api/leaderboard?track=<slug>&dir=<fwd|rev>&weather=<day|night>` — Top 10 global records blended with pre-seeded Afrofuturist benchmarks (`Cache-Control: public, max-age=15`).
  - `POST /api/score` — Streaming bounded-payload (`≤ 24 KB`), rate-limited (`429`), callsign-sanitized and lap/split-validated Time Trial submission with 15 Hz delta-encoded `Int16Array` ghost storage (`< 12 KB`).
  - `GET /api/ghost/:ghostId` — Downloads rival holographic trajectory replays.
  - `POST /api/challenge` & `GET /api/challenge/:code` — 30-day 6-character shareable challenge codes supporting direct viral deep links (`/?challenge=MEROE1`).
  - Static binary/media assets (`.glb`, `.webp`, `.jpg`, `.hdr`, `.ogg`, `.js`, `.css`, `.svg`) are served directly from `env.ASSETS` with `Cache-Control: public, max-age=86400`.

## Local Development

```bash
cd sankofa-drift
npm install

# (Optional) Re-generate all 25 Draco .glb models, PBR atlases & OG preview card:
npm run build:assets

# (Optional) Re-generate all recorded .ogg audio stems:
npm run build:audio

# Run locally with Cloudflare Worker API + local KV + static assets:
npx wrangler dev --port 8787
```

Open `http://localhost:8787` (or test a deep-link ghost challenge at `http://localhost:8787/?challenge=MEROE1`).
For local-only previews, the Worker also runs without a KV binding using process-local memory; that fallback is not persistent and should not be used for production data.

## Deploying to Cloudflare Workers

```bash
npx wrangler kv namespace create LEADERBOARD_KV
# Paste the returned namespace "id" into wrangler.jsonc -> kv_namespaces[0].id
npx wrangler deploy
```

Bind `LEADERBOARD_KV` for persistent scores, ghosts, and challenge codes. If a configured KV request fails, the Worker returns a `500` instead of masking the failure with the local memory fallback.
