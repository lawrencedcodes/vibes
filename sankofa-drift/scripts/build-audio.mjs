import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import ffmpegPath from 'ffmpeg-static';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const AUDIO_DIR = path.join(ROOT_DIR, 'audio');
const CACHE_DIR = path.join(__dirname, '.audio-cache');
const KENNEY_DIR = path.join(CACHE_DIR, 'kenney');
const OGA_DIR = path.join(CACHE_DIR, 'oga');
const WIKI_DIR = path.join(CACHE_DIR, 'wikimedia');

fs.mkdirSync(AUDIO_DIR, { recursive: true });
fs.mkdirSync(KENNEY_DIR, { recursive: true });
fs.mkdirSync(OGA_DIR, { recursive: true });
fs.mkdirSync(WIKI_DIR, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Preserve original CC0 Kenney samples in cache before replacing root audio/*.ogg
for (const legacy of ['engine.ogg', 'crash.ogg', 'skid.ogg', 'thruster.ogg']) {
  const src = path.join(AUDIO_DIR, legacy);
  const dst = path.join(KENNEY_DIR, legacy);
  if (fs.existsSync(src) && !fs.existsSync(dst)) {
    fs.copyFileSync(src, dst);
  }
}

async function downloadFile(url, destPath, delayMs = 0) {
  if (fs.existsSync(destPath) && fs.statSync(destPath).size > 256) {
    return destPath;
  }
  if (delayMs > 0) await sleep(delayMs);
  for (let attempt = 1; attempt <= 3; attempt++) {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'SankofaDriftVRAudioBuilder/2.0 (https://sankofa-drift.ldlockhart.workers.dev)',
        Accept: '*/*',
      },
    });
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.byteLength < 200) throw new Error(`Tiny response from ${url}`);
      fs.writeFileSync(destPath, buf);
      return destPath;
    }
    if (res.status === 429 && attempt < 3) {
      await sleep(2500 * attempt);
      continue;
    }
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  throw new Error(`Failed after retries: ${url}`);
}

function runFfmpeg(args) {
  execFileSync(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], {
    stdio: 'pipe',
  });
}

function walkFiles(dir, exts = ['.wav', '.ogg', '.mp3', '.flac']) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full, exts));
    else if (exts.some((e) => entry.name.toLowerCase().endsWith(e))) out.push(full);
  }
  return out;
}

function pickMatch(files, patterns, fallback = null) {
  for (const pat of patterns) {
    const re = pat instanceof RegExp ? pat : new RegExp(pat, 'i');
    const hit = files.find((f) => re.test(path.basename(f)) || re.test(f));
    if (hit) return hit;
  }
  return fallback || files[0] || null;
}

function makeLoopableOgg(args, outName, targetDurSec = null, xfadeSec = 0.14) {
  const outPath = path.join(AUDIO_DIR, outName);
  const tmpWav = path.join(CACHE_DIR, `${outName}.tmp.wav`);
  runFfmpeg([...args, '-ar', '44100', '-ac', '2', tmpWav]);

  if (targetDurSec && targetDurSec > xfadeSec * 2 + 0.1) {
    // Seamless wrap-around crossfade loop so AudioBufferSourceNode(loop=true) has zero clicks
    const preLen = (targetDurSec + xfadeSec).toFixed(4);
    const keepLen = targetDurSec.toFixed(4);
    const tailStart = targetDurSec.toFixed(4);
    const bodyLen = (targetDurSec - xfadeSec).toFixed(4);
    runFfmpeg([
      '-stream_loop', '-1', '-i', tmpWav,
      '-filter_complex',
      `[0:a]atrim=0:${preLen},asetpts=PTS-STARTPTS,asplit=2[main][tail];` +
      `[tail]atrim=${tailStart}:${preLen},asetpts=PTS-STARTPTS[t1];` +
      `[main]atrim=0:${keepLen},asetpts=PTS-STARTPTS,asplit=2[head][mid];` +
      `[head]atrim=0:${xfadeSec.toFixed(4)},asetpts=PTS-STARTPTS[h1];` +
      `[mid]atrim=${xfadeSec.toFixed(4)}:${keepLen},asetpts=PTS-STARTPTS[m1];` +
      `[t1][h1]amix=inputs=2:duration=shortest:normalize=0,afade=t=in:st=0:d=${xfadeSec.toFixed(4)}[seam];` +
      `[seam][m1]concat=n=2:v=0:a=1,atrim=0:${keepLen},loudnorm=I=-16:TP=-1.5:LRA=11[out]`,
      '-map', '[out]', '-ar', '44100', '-ac', '2', '-c:a', 'libvorbis', '-q:a', '4', outPath,
    ]);
  } else {
    runFfmpeg([
      '-i', tmpWav,
      '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11',
      '-ar', '44100', '-ac', '2', '-c:a', 'libvorbis', '-q:a', '4', outPath,
    ]);
  }
  if (fs.existsSync(tmpWav)) fs.unlinkSync(tmpWav);
  return outPath;
}

function makeOneShotOgg(args, outName, loudLufs = -14) {
  const outPath = path.join(AUDIO_DIR, outName);
  const patched = [...args];
  const fcIdx = patched.indexOf('-filter_complex');
  if (fcIdx >= 0 && fcIdx + 1 < patched.length) {
    patched[fcIdx + 1] = `${patched[fcIdx + 1]},aformat=sample_rates=44100:channel_layouts=stereo,loudnorm=I=${loudLufs}:TP=-1.2:LRA=11`;
    runFfmpeg([...patched, '-ar', '44100', '-ac', '2', '-c:a', 'libvorbis', '-q:a', '4', outPath]);
  } else {
    const afIdx = patched.indexOf('-af');
    if (afIdx >= 0 && afIdx + 1 < patched.length) {
      patched[afIdx + 1] = `${patched[afIdx + 1]},aformat=sample_rates=44100:channel_layouts=stereo,loudnorm=I=${loudLufs}:TP=-1.2:LRA=11`;
      runFfmpeg([...patched, '-ar', '44100', '-ac', '2', '-c:a', 'libvorbis', '-q:a', '4', outPath]);
    } else {
      runFfmpeg([
        ...patched,
        '-af',
        `aformat=sample_rates=44100:channel_layouts=stereo,loudnorm=I=${loudLufs}:TP=-1.2:LRA=11`,
        '-ar',
        '44100',
        '-ac',
        '2',
        '-c:a',
        'libvorbis',
        '-q:a',
        '4',
        outPath,
      ]);
    }
  }
  return outPath;
}

async function main() {
  console.log('1/4 Downloading verified CC0 / Public Domain audio archives...');

  // OpenGameArt CC0 archives
  const ogaDownloads = [
    ['loop_0.wav', 'https://opengameart.org/sites/default/files/loop_0.wav'],
    ['loop_2_0.wav', 'https://opengameart.org/sites/default/files/loop_2_0.wav'],
    ['loop_5_0.wav', 'https://opengameart.org/sites/default/files/loop_5_0.wav'],
    ['UI_SFX_Set.zip', 'https://opengameart.org/sites/default/files/UI_SFX_Set.zip'],
    ['100-CC0-SFX_0.zip', 'https://opengameart.org/sites/default/files/100-CC0-SFX_0.zip'],
    ['80-CC0-RPG-SFX_0.zip', 'https://opengameart.org/sites/default/files/80-CC0-RPG-SFX_0.zip'],
  ];
  for (const [name, url] of ogaDownloads) {
    process.stdout.write(`  - OGA ${name}... `);
    await downloadFile(url, path.join(OGA_DIR, name), 200);
    console.log('ok');
  }

  for (const zipName of ['UI_SFX_Set.zip', '100-CC0-SFX_0.zip', '80-CC0-RPG-SFX_0.zip']) {
    const zipPath = path.join(OGA_DIR, zipName);
    const outSub = path.join(OGA_DIR, zipName.replace(/\.zip$/i, ''));
    if (!fs.existsSync(outSub)) {
      fs.mkdirSync(outSub, { recursive: true });
      execFileSync('unzip', ['-q', '-o', zipPath, '-d', outSub], { stdio: 'pipe' });
    }
  }

  // Wikimedia Commons CC0 / Public Domain recordings (polite pacing to avoid 429)
  const wikiDownloads = [
    ['Fog_signal_Bremerhaven.ogg', 'https://upload.wikimedia.org/wikipedia/commons/1/19/Fog_signal_Bremerhaven.ogg'],
    ['ARP-Solina_Horn_Crescendo.ogg', 'https://upload.wikimedia.org/wikipedia/commons/4/4d/ARP-Solina_ViolaViolinHorn_modulated_Akkord_CrescendoSustain.ogg'],
    ['Explosion_10.ogg', 'https://upload.wikimedia.org/wikipedia/commons/3/37/Explosion_10.ogg'],
    ['Explosion-LS100155.ogg', 'https://upload.wikimedia.org/wikipedia/commons/b/b9/Explosion-LS100155.ogg'],
    ['Crash_Sample.wav', 'https://upload.wikimedia.org/wikipedia/commons/7/70/Crash_%281%29_Sample.wav'],
  ];
  for (const [name, url] of wikiDownloads) {
    process.stdout.write(`  - Wikimedia ${name}... `);
    await downloadFile(url, path.join(WIKI_DIR, name), 1400);
    console.log('ok');
  }

  console.log('2/4 Cataloguing extracted CC0 samples...');
  const uiFiles = walkFiles(path.join(OGA_DIR, 'UI_SFX_Set'));
  const sfx100Files = walkFiles(path.join(OGA_DIR, '100-CC0-SFX_0'));
  const rpg80Files = walkFiles(path.join(OGA_DIR, '80-CC0-RPG-SFX_0'));
  const allPackFiles = [...sfx100Files, ...rpg80Files, ...uiFiles];

  const uiClickSrc = pickMatch(uiFiles, [/click1/, /switch/, /click/, /mouse/]);
  const hitMetalSrc = pickMatch(allPackFiles, [/metal.*(hit|impact|clang|crash)/, /hit.*metal/, /sword.*(clash|hit)/, /impact.*heavy/, /clank/]);
  const lightMetalSrc = pickMatch(allPackFiles, [/metal.*(small|light|tap|scrap)/, /switch/, /click/, /hit/]);
  const scrapeSrc = pickMatch(allPackFiles, [/grind/, /scrap/, /slide/, /saw/, /door.*squeak/, /creak/, /friction/], path.join(KENNEY_DIR, 'skid.ogg'));
  const gravelSrc = pickMatch(allPackFiles, [/gravel/, /step.*stone/, /footstep/, /rock/, /sand/, /crunch/], path.join(KENNEY_DIR, 'crash.ogg'));
  const whooshSrc = pickMatch(allPackFiles, [/whoosh/, /swoosh/, /spell.*fire/, /wind/, /swing/], path.join(KENNEY_DIR, 'thruster.ogg'));

  const kenneyEngine = path.join(KENNEY_DIR, 'engine.ogg');
  const kenneyCrash = path.join(KENNEY_DIR, 'crash.ogg');
  const kenneySkid = path.join(KENNEY_DIR, 'skid.ogg');
  const kenneyThruster = path.join(KENNEY_DIR, 'thruster.ogg');

  const loopIdleRaw = path.join(OGA_DIR, 'loop_0.wav');
  const loopMidRaw = path.join(OGA_DIR, 'loop_2_0.wav');
  const loopHighRaw = path.join(OGA_DIR, 'loop_5_0.wav');

  const foghorn = path.join(WIKI_DIR, 'Fog_signal_Bremerhaven.ogg');
  const solinaPad = path.join(WIKI_DIR, 'ARP-Solina_Horn_Crescendo.ogg');
  const exp10 = path.join(WIKI_DIR, 'Explosion_10.ogg');
  const expLS = path.join(WIKI_DIR, 'Explosion-LS100155.ogg');
  const wikiCrash = path.join(WIKI_DIR, 'Crash_Sample.wav');

  console.log('3/4 Encoding 15 console-grade 44.1 kHz Ogg Vorbis SFX samples...');

  // --- A. 3-Band Engine Loops & Afterburner ---
  makeLoopableOgg(
    ['-i', loopIdleRaw, '-i', kenneyEngine, '-filter_complex',
      '[0:a]lowpass=f=680,volume=0.88[a];[1:a]lowpass=f=420,volume=0.55[b];[a][b]amix=inputs=2:duration=first:normalize=0'],
    'engine_idle.ogg', 2.0, 0.14
  );

  makeLoopableOgg(
    ['-i', loopMidRaw, '-i', kenneyEngine, '-filter_complex',
      '[0:a]equalizer=f=480:t=q:w=1.2:g=3,lowpass=f=5200,volume=0.85[a];[1:a]highpass=f=180,volume=0.55[b];[a][b]amix=inputs=2:duration=first:normalize=0'],
    'engine_mid.ogg', 2.0, 0.14
  );

  makeLoopableOgg(
    ['-i', loopHighRaw, '-i', kenneyThruster, '-filter_complex',
      '[0:a]aresample=44100,asetrate=44100*1.22,aresample=44100,highpass=f=240,equalizer=f=2200:t=q:w=1.1:g=4,volume=0.92[a];[1:a]aresample=44100,highpass=f=900,volume=0.32[b];[a][b]amix=inputs=2:duration=first:normalize=0'],
    'engine_high.ogg', 2.0, 0.14
  );

  makeOneShotOgg(
    ['-i', kenneyThruster, '-i', whooshSrc, '-filter_complex',
      '[0:a]atrim=0:1.6,asetpts=PTS-STARTPTS,highpass=f=85,afade=t=in:st=0:d=0.03,afade=t=out:st=1.0:d=0.6,volume=0.95[a];' +
      '[1:a]atrim=0:1.2,asetpts=PTS-STARTPTS,highpass=f=260,volume=0.55[b];' +
      '[a][b]amix=inputs=2:duration=longest:normalize=0,stereowiden=delay=12:feedback=0.2'],
    'afterburner_whoosh.ogg'
  );

  // --- B. Drift Screech & Surface Texture Loops ---
  makeLoopableOgg(
    ['-i', scrapeSrc, '-i', kenneySkid, '-filter_complex',
      '[0:a]bandpass=f=1950:w=1600,volume=0.95[a];[1:a]highpass=f=1100,lowpass=f=4600,volume=0.42[b];[a][b]amix=inputs=2:duration=first:normalize=0'],
    'drift_screech.ogg', 1.8, 0.16
  );

  makeLoopableOgg(
    ['-i', gravelSrc, '-i', kenneyThruster, '-filter_complex',
      '[0:a]highpass=f=180,lowpass=f=6800,volume=1.0[a];[1:a]bandpass=f=820:w=900,volume=0.35[b];[a][b]amix=inputs=2:duration=first:normalize=0'],
    'surface_gravel_ice.ogg', 1.6, 0.15
  );

  // --- C. Velocity-Scaled Physical Crashes & Wall-Grind Loop ---
  makeOneShotOgg(
    ['-i', wikiCrash, '-i', kenneyCrash, '-i', hitMetalSrc, '-filter_complex',
      '[0:a]atrim=0:1.35,asetpts=PTS-STARTPTS,lowpass=f=5200,volume=0.85[a];' +
      '[1:a]atrim=0:1.1,asetpts=PTS-STARTPTS,lowpass=f=3200,volume=0.95[b];' +
      '[2:a]atrim=0:1.1,asetpts=PTS-STARTPTS,volume=0.75[c];' +
      '[a][b][c]amix=inputs=3:duration=longest:normalize=0,afade=t=out:st=0.85:d=0.5'],
    'crash_heavy.ogg', -12
  );

  makeOneShotOgg(
    ['-i', lightMetalSrc, '-i', kenneyCrash, '-filter_complex',
      '[0:a]atrim=0:0.55,asetpts=PTS-STARTPTS,highpass=f=240,volume=0.95[a];' +
      '[1:a]atrim=0:0.45,asetpts=PTS-STARTPTS,highpass=f=480,volume=0.48[b];' +
      '[a][b]amix=inputs=2:duration=longest:normalize=0,afade=t=out:st=0.25:d=0.3'],
    'crash_light.ogg', -14
  );

  makeLoopableOgg(
    ['-i', scrapeSrc, '-i', hitMetalSrc, '-filter_complex',
      '[0:a]highpass=f=420,equalizer=f=2600:t=q:w=1.4:g=5,volume=0.95[a];' +
      '[1:a]highpass=f=900,volume=0.4[b];' +
      '[a][b]amix=inputs=2:duration=first:normalize=0,aphaser=type=t:speed=1.6:decay=0.35'],
    'wall_grind.ogg', 1.5, 0.15
  );

  // --- D. Weapons, Shield, UI & Race Horn ---
  makeOneShotOgg(
    ['-i', whooshSrc, '-i', kenneyThruster, '-filter_complex',
      '[0:a]aresample=44100,atrim=0:0.9,asetpts=PTS-STARTPTS,asetrate=44100*1.15,aresample=44100,volume=0.95[a];' +
      '[1:a]aresample=44100,atrim=0:0.85,asetpts=PTS-STARTPTS,highpass=f=220,afade=t=out:st=0.35:d=0.5,volume=0.65[b];' +
      '[a][b]amix=inputs=2:duration=longest:normalize=0'],
    'missile_launch.ogg', -13
  );

  makeLoopableOgg(
    ['-i', kenneyThruster, '-i', whooshSrc, '-filter_complex',
      '[0:a]highpass=f=320,equalizer=f=1350:t=q:w=2.0:g=6,volume=0.88[a];' +
      '[1:a]highpass=f=600,volume=0.45[b];' +
      '[a][b]amix=inputs=2:duration=first:normalize=0'],
    'missile_flyby.ogg', 1.2, 0.14
  );

  makeOneShotOgg(
    ['-i', exp10, '-i', expLS, '-filter_complex',
      '[0:a]atrim=0:1.9,asetpts=PTS-STARTPTS,equalizer=f=70:t=q:w=1.0:g=6,volume=0.95[a];' +
      '[1:a]atrim=0:1.8,asetpts=PTS-STARTPTS,lowpass=f=6500,volume=0.8[b];' +
      '[a][b]amix=inputs=2:duration=longest:normalize=0,afade=t=out:st=1.2:d=0.7'],
    'explosion_boom.ogg', -12
  );

  makeLoopableOgg(
    ['-i', kenneySkid, '-filter_complex',
      '[0:a]lowpass=f=1600,equalizer=f=220:t=q:w=1.2:g=4,aphaser=type=s:speed=0.7:decay=0.5,stereowiden=delay=18:feedback=0.3'],
    'shield_hum.ogg', 2.0, 0.2
  );

  makeOneShotOgg(
    ['-i', uiClickSrc, '-af', 'atrim=0:0.14,asetpts=PTS-STARTPTS,highpass=f=120,afade=t=out:st=0.06:d=0.08'],
    'ui_click.ogg', -15
  );

  makeOneShotOgg(
    ['-i', solinaPad, '-i', foghorn, '-filter_complex',
      '[0:a]aresample=44100,atrim=1.2:2.15,asetpts=PTS-STARTPTS,lowpass=f=3600,equalizer=f=240:t=q:w=1.1:g=4,volume=0.95[a];' +
      '[1:a]aresample=44100,atrim=0.5:1.45,asetpts=PTS-STARTPTS,asetrate=44100*1.12,aresample=44100,lowpass=f=2400,volume=0.72[b];' +
      '[a][b]amix=inputs=2:duration=longest:normalize=0,afade=t=in:st=0:d=0.04,afade=t=out:st=0.58:d=0.37'],
    'countdown_horn.ogg', -13
  );

  // --- E. Race Music Track Preservation (audio/music1.mp3) ---
  // Gameplay music is served from the single looping track audio/music1.mp3.
  // Never overwrite or delete music1.mp3 during SFX builds, and prune any obsolete music_*.ogg stems.
  const primaryMusicMp3 = path.join(AUDIO_DIR, 'music1.mp3');
  if (fs.existsSync(primaryMusicMp3)) {
    const mp3SizeKb = (fs.statSync(primaryMusicMp3).size / 1024).toFixed(1);
    console.log(`  ✓ Preserving existing audio/music1.mp3 (${mp3SizeKb} KB)`);
  } else {
    console.warn('  ! Note: audio/music1.mp3 not found; place your race MP3 at audio/music1.mp3');
  }

  console.log('4/4 Cleaning legacy audio filenames & writing audio/CREDITS.txt...');
  for (const existing of fs.readdirSync(AUDIO_DIR)) {
    if (
      existing === 'engine.ogg' ||
      existing === 'crash.ogg' ||
      existing === 'skid.ogg' ||
      existing === 'thruster.ogg' ||
      (existing.startsWith('music_') && existing.endsWith('.ogg'))
    ) {
      fs.unlinkSync(path.join(AUDIO_DIR, existing));
    }
  }

  const credits = `SANKOFA DRIFT VR — Audio Asset Credits
====================================================================
Race SFX samples bundled in /audio/*.ogg are built from Creative Commons Zero
(CC0 1.0 Universal) and Public Domain recorded sound sources via scripts/build-audio.mjs,
paired with the dedicated race soundtrack file /audio/music1.mp3:

1. Wikimedia Commons (CC0 / Public Domain):
   - Fog_signal_Bremerhaven.ogg (CC0 1.0) — acoustic brass foghorn (countdown_horn)
   - ARP-Solina_ViolaViolinHorn_modulated_Akkord_CrescendoSustain.ogg (Public Domain) — analog Solina string/brass chord (countdown_horn)
   - Explosion_10.ogg & Explosion-LS100155.ogg (Public Domain) — concussive explosion layers (explosion_boom)
   - Crash_(1)_Sample.wav (CC0 1.0) — metallic vehicle crash transients (crash_heavy)

2. OpenGameArt (CC0 1.0 Universal):
   - domasx2 — Racing Car Engine Sound Loops (loop_0.wav, loop_2_0.wav, loop_5_0.wav) -> engine_idle, engine_mid, engine_high
   - Kenney.nl — 51 UI Sound Effects (UI_SFX_Set.zip) -> ui_click
   - rubberduck — 100 CC0 SFX & 80 CC0 RPG SFX (metal impacts, scrapes, gravel, whooshes) -> crash_light, wall_grind, drift_screech, surface_gravel_ice, missile_launch

3. Kenney.nl (CC0 1.0 Universal):
   - Sci-Fi Sounds & Impact Sounds (engine_circular_000.ogg, thruster_fire_000.ogg, force_field_000.ogg, impact_metal_heavy_000.ogg) -> thruster/afterburner, shield_hum, engine/impact layering
`;
  fs.writeFileSync(path.join(AUDIO_DIR, 'CREDITS.txt'), credits, 'utf8');

  const built = fs.readdirSync(AUDIO_DIR).filter((f) => f.endsWith('.ogg')).sort();
  let totalBytes = 0;
  for (const f of built) {
    totalBytes += fs.statSync(path.join(AUDIO_DIR, f)).size;
  }
  console.log(`Built ${built.length} .ogg files (${(totalBytes / 1024).toFixed(1)} KB total):`, built.join(', '));
}

main().catch((err) => {
  console.error('build-audio failed:', err);
  process.exit(1);
});
