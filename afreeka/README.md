# ASTRAL MORTAR: Solar Hearth · Sovereign Edition

A 120 BPM Pan-African culinary **rhythm-physics** arcade game built with vanilla HTML5 Canvas, Web Audio, and zero runtime dependencies. Play as **Chef Amara** alongside her companions **Kibo** and **Nyota**, pounding starlight fufu on the beat, banking dishes off Royal Djembes, glazing through hanging spice sifters, and facing the five High Council bosses across 15 Afrofuturist chapters.

The entire playable game ships as a single, self-contained [`index.html`](index.html) (~1.6 MB) with all 22 sprites/backdrops and 31 mastered AAC audio clips inlined.

---

## Quick Start (Play Now)

No install, server, or build step is required to play:

- **Direct open:** Double-click [`index.html`](index.html) (or run `open index.html` on macOS) in any modern Chromium, Firefox, or Safari browser.
- **Local dev server (optional):**
  ```bash
  cd afreeka
  python3 -m http.server 8000
  # Open http://localhost:8000
  ```

---

## Player Guide

### Core 120 BPM Gameplay Loop

1. **Pound on the Beat:** Watch the bottom beat bar (120 BPM / `500ms` per beat). Strike the mortar as the twin pips converge on the golden center diamond for a **Sovereign Perfect** strike, charging dough to Stage 2 (*Silky Solar Fufu*) and building your **Style Rank** (`D` → `C` → `B` → `A` → `S` → `SS` → `SSS`, up to `2.50x`).
2. **Launch & Spice:** Fire ready dough through hanging spice sifters (**Ruby Hibiscus**, **Golden Suya-Turmeric**, **Velvet Cacao-Kola**, **Emerald Moringa-Baobab**).
   - **2× Honey-Glass Glaze:** Arc a dish through **two distinct sifters** mid-flight to spin a crackling baobab-honey shell worth double and capable of fulfilling royal glaze orders.
   - **Royal Djembe Vault:** Bank dishes off the center Djembe drum to clear Ndebele Hard-Light Partitions during High Council boss stages.
   - **Golden Mango Crowns & Calabash Harmony:** Snag floating crowns mid-arc and plate neighboring calabashes rapidly to trigger Harmony chains.
3. **Defend & Encore:**
   - **Jump-Parry** diving Sky-Vulture Drones (`W` or click the drone).
   - **Blink Counter-Deflect** incoming Boss Kinetic Rhythm Orbs (click the orb).
   - **Kente-Hover Slide Dash** (`S`) to scoop dropped dishes off the deck before they shatter.
   - **Solaris Grand Encore** (`F` at 80%+ Solaris Gauge) for a high-scoring climax burst.

### Controls

| Action | Keyboard | Mouse / Pointer | Touch HUD |
| :--- | :--- | :--- | :--- |
| **Pound Mortar** | `J` or `Space` | Click mortar (Stage < 2) or left prep zone | `POUND [J]` |
| **Switch Mortar (Left / Right)** | `A` / `D` or `←` / `→` | Click directly on left or right mortar | — |
| **1-Click Smart Bank-Shot** | `K` | Short-click ready mortar or click target platter | `SERVE [K]` |
| **Manual Slingshot Drag-Aim** | — | Click & drag from a ready (Stage 2) mortar, then release | — |
| **Jump-Parry (Drones)** | `W` or `↑` | Click directly on a Sky-Vulture Drone | `JUMP [W]` |
| **Kente-Hover Slide Dash** | `S` or `↓` | — | `DASH [S]` |
| **Counter Boss Rhythm Orbs** | — | Click incoming glowing orb | — |
| **Trigger Solaris Encore** | `F` | Click `ENCORE [F]` on top HUD | `ENCORE [F]` |

### Modes, Progression & Replayability

- **Continental Tour (15 Chapters):** Progress from *Accra Sky-Terrace* to the *Grand Baobab Observatory*, featuring 5 High Council Bosses (**Matriarch Makena**, **Spear-Maiden Yaa**, **Empress Kandake**, **Oracle Oya**, and **Grandmaster Mansa**). All 15 chapters are selectable right away for practice or score-chasing, with an optional **Seed** input for deterministic runs.
- **Difficulty Presets & Zen Mode:**
  - **Mild:** `±56ms` Perfect window · 5 Hearts · `0.85x` speed/score
  - **Sovereign (Default):** `±38ms` Perfect window · 4 Hearts · `1.00x` speed/score
  - **Eclipse:** `±28ms` Perfect window · 3 Hearts · `1.18x` speed · `1.35x` score
  - **Zen Mode:** Toggleable on the title screen for relaxed practice.
- **4 Stackable Pact Masks:** Increase run heat in the Continental Tour for bonus score & Gold Cowries:
  - *Turbo Mag-Rails* (`+25%`), *1-HP Glass Hearth* (`+30%`), *Strict Beat Mask* (`+25%`), *Double Rush Mask* (`+20%`).
- **Kibo's Workshop & 12-Recipe Codex:** Spend earned **Gold Cowries** on 4 Sovereign Tools, 4 Pavilion Decor items, and 4 Regalia/Familiars (including **Nyota · Astral Sunbird** who auto-stuns drones and catches crowns, and **Kibo Plasma-Lantern+** for auto-recovery), while unlocking all 12 recipes in the Pan-African Codex and logging top runs in the **Hall of Fame**.

---

## Developer Guide

### Repository Layout

```text
afreeka/
├── index.html          # Standalone production bundle (all code + base64 art & audio)
├── src/
│   ├── template.html   # Shell DOM & placeholder tokens (/*__STYLE__*/, /*__ENGINE__*/, etc.)
│   ├── style.css       # Basalt & gold asymmetric UI, HUD, salon dialogue, modals
│   ├── data.js         # window.GAME_DATA: spices, 14-character cast, 15 chapters, codex, workshop, pacts
│   ├── audio.js        # window.AUDIO: triple-redundant Web Audio engine & 120 BPM beat clock
│   ├── engine.js       # window.ENGINE: 1280×720 Canvas renderer, physics, AI, boss patterns, input
│   └── ui.js           # window.UI: screen state machine, dialogue, workshop, Hall of Fame, localStorage
└── assets/
    ├── processed/      # 22 optimized sprites & backdrops (PNG/JPG) inlined into index.html
    ├── audio/          # 31 mastered AAC (.m4a) BGM/SFX/VO clips inlined into index.html
    └── audio_wav/      # Uncompressed 44.1 kHz WAV/AIFF source renders for audio mastering
```

### Architecture Notes

- **Zero-dependency IIFE modules:** Each file in `src/` exposes a single global (`window.GAME_DATA`, `window.AUDIO`, `window.ENGINE`, `window.UI`) inlined into `index.html` in dependency order.
- **Fixed Virtual Resolution + GPU UI Scaling:** The Canvas renders at a fixed `1280×720` logical coordinate space (`ENGINE`), while `#ui-frame` overlays it and scales `1:1` via CSS `transform: scale(clientWidth / 1280)` (`UI.syncUiScale`).
- **Triple-Redundant Web Audio (`src/audio.js`):**
  1. Routes `masterGain` directly to `ctx.destination` without fragile filter chains.
  2. Unlocks on any user gesture (`pointerdown`, `click`, `touchend`, `keydown`), sets `navigator.audioSession.type = 'playback'` where supported, and guards mute toggles for `480ms` after first unlock so clicking **Enable Sound** never double-toggles into mute.
  3. Synthesizes an instant (`0ms`) pure-PCM fallback bank (Djembe, Balafon, Kora, Click) so audio works immediately while the 31 base64-encoded AAC clips decode asynchronously.
- **Persistence (`localStorage`):** Progress, Gold Cowries, Workshop upgrades, Codex unlocks, active Pacts, and Hall of Fame entries are stored under `astral_mortar_sovereign_v1`. To inspect or wipe your local save in DevTools:
  ```js
  // Inspect save
  JSON.parse(localStorage.getItem('astral_mortar_sovereign_v1'));

  // Reset save to defaults
  localStorage.removeItem('astral_mortar_sovereign_v1');
  location.reload();
  ```

### Editing & Rebuilding `index.html`

`index.html` is generated from `src/template.html` by substituting:
- `/*__STYLE__*/` ← `src/style.css`
- `/*__ASSETS__*/` ← `window.IMAGE_ASSETS` (base64 `assets/processed/*`) + `window.AUDIO_ASSETS` (base64 `assets/audio/*.m4a`)
- `/*__DATA__*/`, `/*__AUDIO__*/`, `/*__ENGINE__*/`, `/*__UI__*/` ← corresponding files in `src/`

> **Note:** The repository root `.gitignore` ignores `build/` directories, so local asset/bundling scripts (such as `build/bundle.py`, `build/synth_audio.py`, and `build/process_art.swift`) are not tracked in Git. If you have `build/bundle.py` locally, run `python3 build/bundle.py` from inside `afreeka/` to rebuild `index.html` (enforces a `< 1.98 MB` standalone budget). Otherwise, any small Python/Node script performing the same token replacement above will regenerate `index.html` cleanly from `src/` and `assets/`.
