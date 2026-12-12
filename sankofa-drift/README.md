# SANKOFA DRIFT VR: Solar Skiff Grand Prix

Afrofuturist WebXR solar-skiff racing and combat built with Three.js + WebXR, backed by a unified **Cloudflare Workers + Static Assets + KV** social architecture (`worker.js` + `wrangler.jsonc`) for global Time Trial leaderboards, downloadable `15 Hz` holographic ghost replays, and shareable 6-character rival challenge codes—while maintaining locked **72–90 FPS** on Meta Quest 3S and graceful 100% offline fallback.

---

## Live Global Leaderboard Deployment (Cloudflare Workers + KV)

1. **Create the Cloudflare KV namespace:**
   ```bash
   npx wrangler kv namespace create LEADERBOARD_KV
   ```
2. **Paste the returned `id`** into `wrangler.jsonc` under `kv_namespaces[0].id` (replacing `REPLACE_WITH_LEADERBOARD_KV_ID`).
3. **Deploy the unified Worker + static game client:**
   ```bash
   npx wrangler deploy
   ```

### Local Development & Asset Pipeline
Rebuild the zero-login CC0 HDRI (`textures/hdr/`), PBR (`textures/pbr/`), Draco `.glb` (`models/`), and 18 recorded CC0 Ogg Vorbis (`audio/`) assets locally at any time (no Blender or API keys required):
```bash
npm install
npm run build:assets
npm run build:audio
```

Run the Worker + static assets locally with Wrangler (uses local KV emulation automatically):
```bash
npx wrangler dev
```

Modular client source lives under `src/` (`constants.js`, `network.js`, `audio.js`, `graphics.js`, `skiffs.js`, `tracks.js`, `physics.js`, `main.js`). `.assetsignore` excludes build scripts and `node_modules` from Worker static asset uploads.

If the game is opened offline or before configuring `LEADERBOARD_KV`, all `/api/*` requests use a 5-second timeout and automatically fall back to local `localStorage` Personal Best & Sovereign Developer Ghosts.

---

## Worker API Endpoints (`worker.js`)

| Method & Route | Purpose |
| :--- | :--- |
| `GET /api/leaderboard?track=<trackId>&dir=<fwd\|rev>&weather=<day\|night>` | Returns the Top 10 Time Trial records for that circuit configuration (`Cache-Control: public, max-age=15`). |
| `POST /api/score` | Validates callsign (`3–12` chars), checks `lapTimeMs` against circuit minimum bounds, stores Top 10 ghosts (`< 12 KB` delta-encoded `Int16Array` base64), and mints a 30-day challenge code. |
| `GET /api/ghost/:ghostId` | Fetches the quantized `15 Hz` holographic ghost trajectory for a leaderboard rival. |
| `POST /api/challenge` | Generates a 6-character Afrofuturist challenge code (e.g., `KENTE7`, `MEROE9`) with a 30-day KV TTL. |
| `GET /api/challenge/:code` | Resolves a 6-character challenge code to load a friend's ghost run head-to-head. |
| `*` (all non-`/api/*` paths) | Passes straight through to `env.ASSETS.fetch(request)` to serve `index.html` and `/audio/*`. |

---

## Social & Ghost Racing Features

- **Pilot Callsign & VR Virtual Keypad:** Choose Afrofuturist presets (`SOLAR-01`, `SANKOFA`, `AKOMA`, `NYAME`, `ASHANTI`, `NUBIA`) or customize a 3–12 character callsign using the desktop/VR laser-pointer keypad.
- **In-World Holo-Leaderboard Terminal:** Press the glowing **HOLO LB** tactile cockpit console button in VR (or `L` / **Holo LB** on desktop) to view Top 10 records, toggle **RACE GHOST** beside any rival, or enter a 6-character challenge code.
- **Dual-Ghost Time Trials:** Race simultaneously against your **Personal Best Ghost (Cyan Hologram)** and your selected **World Rival / Challenge Code Ghost (24k Gold Hologram)** with floating `[WR #1] CALLSIGN -0.34s` nameplates and real-time cockpit HUD sector split comparisons.
