#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT, 'audio');

// 100% CC0 (Public Domain) direct recorded OGG sources (OpenGameArt & Wikimedia Commons)
const CC0_AUDIO_SOURCES = [
  {
    file: 'bow_draw_creak.ogg',
    url: 'https://opengameart.org/sites/default/files/tree_creak.ogg',
    license: 'CC0 (OpenGameArt / tree-creaking)',
  },
  {
    file: 'bow_release_twang.ogg',
    url: 'https://opengameart.org/sites/default/files/audio_preview/whoosh2_0.wav.ogg',
    license: 'CC0 (OpenGameArt / air-whoosh)',
  },
  {
    file: 'arrow_whoosh.ogg',
    url: 'https://opengameart.org/sites/default/files/wind%20woosh%20loop_0.ogg',
    license: 'CC0 (OpenGameArt / wind-whoosh-loop)',
  },
  {
    file: 'arrow_impact_stone.ogg',
    url: 'https://opengameart.org/sites/default/files/audio_preview/stone_rock_or_wood_moved.mp3.ogg',
    license: 'CC0 (OpenGameArt / stone-rock-or-wood-moved-sound)',
  },
  {
    file: 'target_shatter_crystal.ogg',
    url: 'https://opengameart.org/sites/default/files/LedasLuzta.ogg',
    license: 'CC0 (OpenGameArt / ice-breakingshattering)',
  },
  {
    file: 'construct_hum.ogg',
    url: 'https://opengameart.org/sites/default/files/ghostly_humming.ogg',
    license: 'CC0 (OpenGameArt / ghostly-humming)',
  },
  {
    file: 'construct_attack_charge.ogg',
    url: 'https://opengameart.org/sites/default/files/audio_preview/overloading.wav.ogg',
    license: 'CC0 (OpenGameArt / overloading-sound)',
  },
  {
    file: 'teleport_warp.ogg',
    url: 'https://opengameart.org/sites/default/files/172206_2437358-lq.ogg',
    license: 'CC0 (OpenGameArt / teleport)',
  },
  {
    file: 'ui_click.ogg',
    url: 'https://opengameart.org/sites/default/files/audio_preview/click.wav.ogg',
    license: 'CC0 (OpenGameArt / click)',
  },
  {
    file: 'trial_gong.ogg',
    url: 'https://upload.wikimedia.org/wikipedia/commons/4/42/Gong_or_bell_vibrant_%28short%29.ogg',
    license: 'CC0 (Wikimedia Commons / Gong or bell vibrant short)',
  },
  {
    file: 'citadel_wind_ambience.ogg',
    url: 'https://opengameart.org/sites/default/files/Wind.ogg',
    license: 'CC0 (OpenGameArt / wind)',
  },
  {
    file: 'music_zen.ogg',
    url: 'https://opengameart.org/sites/default/files/audio_preview/006_lifeWave2k.mp3.ogg',
    license: 'CC0 (OpenGameArt / calm-ambient-3-lifewave-2k)',
  },
  {
    file: 'music_combat.ogg',
    url: 'https://opengameart.org/sites/default/files/audio_preview/tribal_hangout_mastered_2.mp3.ogg',
    license: 'CC0 (OpenGameArt / tribal-hangout)',
  },
];

async function downloadAll(force = false) {
  await fs.mkdir(AUDIO_DIR, { recursive: true });
  for (const item of CC0_AUDIO_SOURCES) {
    const outPath = path.join(AUDIO_DIR, item.file);
    if (!force) {
      try {
        const st = await fs.stat(outPath);
        if (st.size > 1024) {
          console.log(`  cached ${item.file} (${(st.size / 1024).toFixed(1)} KB)`);
          continue;
        }
      } catch {
        // Needs download
      }
    }

    const res = await fetch(item.url, {
      headers: { 'User-Agent': 'SankofasEdgeAudioBuilder/1.0 (CC0 Asset Fetcher)' },
    });
    if (!res.ok) {
      throw new Error(`Failed to fetch ${item.file} from ${item.url}: ${res.status} ${res.statusText}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const magic = buf.subarray(0, 4).toString('ascii');
    if (magic !== 'OggS') {
      throw new Error(`Invalid OGG header ("${magic}") for ${item.file} from ${item.url}`);
    }
    await fs.writeFile(outPath, buf);
    console.log(`  downloaded ${item.file} (${(buf.length / 1024).toFixed(1)} KB) — ${item.license}`);
  }
  console.log(`All ${CC0_AUDIO_SOURCES.length} CC0 OGG audio assets ready in audio/.`);
}

downloadAll(process.argv.includes('--force')).catch((err) => {
  console.error(err);
  process.exit(1);
});
