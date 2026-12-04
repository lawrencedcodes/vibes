#!/usr/bin/env python3
"""
Synthesize & master 32 original 44.1 kHz royalty-free audio clips for
SANKOFA'S EDGE: Sovereign of the Solar Canopy.
Uses Python 3 stdlib DSP + macOS `say` + `afconvert` (AAC-LC in .m4a).
"""

import array
import math
import os
import random
import subprocess
import tempfile
import wave

SR = 44100
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WAV_DIR = os.path.join(ROOT, "assets", "audio_wav")
M4A_DIR = os.path.join(ROOT, "assets", "audio_m4a")


def midi_to_hz(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def make_buf(dur_sec: float) -> list[float]:
    return [0.0] * max(1, int(round(dur_sec * SR)))


def mix_at(dst: list[float], src: list[float], start_sec: float, gain: float = 1.0):
    i0 = int(round(start_sec * SR))
    n_dst = len(dst)
    for i, s in enumerate(src):
        idx = i0 + i
        if 0 <= idx < n_dst:
            dst[idx] += s * gain


def mix_loop(dst: list[float], src: list[float], start_sec: float, gain: float = 1.0):
    """Wrap-around mix for seamless musical loops."""
    i0 = int(round(start_sec * SR))
    n_dst = len(dst)
    for i, s in enumerate(src):
        idx = (i0 + i) % n_dst
        dst[idx] += s * gain


# ---------------------------------------------------------------------------
# Acoustic African Instruments & Afrofuturist Synth Primitives
# ---------------------------------------------------------------------------

def synth_kora(freq: float, dur: float = 1.4, bright: float = 0.72, seed: int = 1) -> list[float]:
    """Karplus-Strong plucked harp-lute string with warm wooden calabash body."""
    rng = random.Random(seed + int(freq * 10))
    n = int(dur * SR)
    period = max(4, int(round(SR / freq)))
    # Plucked excitation burst (shaped noise + warm sine transient)
    ring = [
        (rng.uniform(-1.0, 1.0) * 0.7 + 0.3 * math.sin(2 * math.pi * i / period))
        for i in range(period)
    ]
    out = [0.0] * n
    damp = 0.9965 - (1.0 - bright) * 0.004
    prev = 0.0
    pos = 0
    for i in range(n):
        nxt = ring[pos]
        # Lowpass averaging on bridge reflection
        avg = damp * (bright * nxt + (1.0 - bright) * prev)
        # Subtle bridge buzz harmonic
        ring[pos] = avg
        prev = nxt
        pos = (pos + 1) % period
        env = min(1.0, i / (0.004 * SR)) * (1.0 - max(0.0, (i - n * 0.82) / (n * 0.18)))
        out[i] = nxt * env * 0.85
    return out


def synth_balafon(freq: float, dur: float = 0.7, seed: int = 2) -> list[float]:
    """Modal hardwood marimba bar with gourd resonance."""
    n = int(dur * SR)
    out = [0.0] * n
    w1 = 2 * math.pi * freq / SR
    w2 = 2 * math.pi * (freq * 2.756) / SR
    w3 = 2 * math.pi * (freq * 5.404) / SR
    rng = random.Random(seed)
    for i in range(n):
        t = i / SR
        atk = min(1.0, t / 0.003)
        e1 = math.exp(-t * 5.2)
        e2 = math.exp(-t * 14.0) * 0.35
        e3 = math.exp(-t * 28.0) * 0.12
        knock = rng.uniform(-1, 1) * math.exp(-t * 180.0) * 0.25
        out[i] = atk * (math.sin(w1 * i) * e1 + math.sin(w2 * i) * e2 + math.sin(w3 * i) * e3 + knock) * 0.75
    return out


def synth_mbira(freq: float, dur: float = 1.1, seed: int = 3) -> list[float]:
    """Metallic kalimba/mbira tine with delicate bottle-cap rattle buzz."""
    n = int(dur * SR)
    out = [0.0] * n
    rng = random.Random(seed)
    w1 = 2 * math.pi * freq / SR
    w2 = 2 * math.pi * (freq * 2.0) / SR
    w3 = 2 * math.pi * (freq * 6.2) / SR
    for i in range(n):
        t = i / SR
        atk = min(1.0, t / 0.002)
        tone = (
            math.sin(w1 * i) * math.exp(-t * 3.4)
            + 0.28 * math.sin(w2 * i) * math.exp(-t * 6.0)
            + 0.15 * math.sin(w3 * i) * math.exp(-t * 19.0)
        )
        # Signature mbira sizzle buzz
        buzz = rng.uniform(-1, 1) * math.exp(-t * 18.0) * 0.12 * (0.5 + 0.5 * math.sin(2 * math.pi * 45 * t))
        out[i] = atk * (tone + buzz) * 0.7
    return out


def synth_djembe(hit_type: str = "bass", seed: int = 4) -> list[float]:
    """Djembe goblet drum: 'bass', 'tone', or 'slap'."""
    rng = random.Random(seed)
    dur = 0.42 if hit_type == "bass" else (0.30 if hit_type == "tone" else 0.20)
    n = int(dur * SR)
    out = [0.0] * n
    phase = 0.0
    lp = 0.0
    for i in range(n):
        t = i / SR
        if hit_type == "bass":
            f = 68.0 + 95.0 * math.exp(-t * 38.0)
            env = min(1.0, t / 0.002) * math.exp(-t * 9.5)
            ns = rng.uniform(-1, 1) * math.exp(-t * 65.0) * 0.22
        elif hit_type == "tone":
            f = 158.0 + 135.0 * math.exp(-t * 45.0)
            env = min(1.0, t / 0.002) * math.exp(-t * 12.0)
            ns = rng.uniform(-1, 1) * math.exp(-t * 50.0) * 0.30
        else:  # slap
            f = 240.0 + 210.0 * math.exp(-t * 60.0)
            env = min(1.0, t / 0.001) * math.exp(-t * 18.0)
            raw_ns = rng.uniform(-1, 1)
            lp = lp * 0.4 + raw_ns * 0.6
            ns = (raw_ns - lp * 0.5) * math.exp(-t * 28.0) * 0.85
        phase += 2 * math.pi * f / SR
        out[i] = (math.sin(phase) * env * 0.85 + ns) * 0.9
    return out


def synth_talking_drum(f_start: float, f_end: float, dur: float = 0.36, seed: int = 5) -> list[float]:
    """Pitch-gliding West African hourglass talking drum."""
    rng = random.Random(seed)
    n = int(dur * SR)
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SR
        u = t / dur
        f = f_start + (f_end - f_start) * (u ** 0.7)
        phase += 2 * math.pi * f / SR
        env = min(1.0, t / 0.003) * math.exp(-t * 6.5) * (1.0 - max(0.0, (u - 0.85) / 0.15))
        body = math.sin(phase) + 0.25 * math.sin(phase * 1.98)
        stick = rng.uniform(-1, 1) * math.exp(-t * 95.0) * 0.25
        out[i] = (body * env * 0.78 + stick)
    return out


def synth_udu(dur: float = 0.45) -> list[float]:
    """Nigerian clay-pot Udu Helmholtz water-drop resonance."""
    n = int(dur * SR)
    out = [0.0] * n
    phase = 0.0
    for i in range(n):
        t = i / SR
        f = 74.0 + 48.0 * math.sin(min(1.0, t / 0.16) * math.pi * 0.5) * math.exp(-t * 4.0)
        phase += 2 * math.pi * f / SR
        env = min(1.0, t / 0.008) * math.exp(-t * 7.2)
        out[i] = math.sin(phase) * env * 0.85
    return out


def synth_shekere(dur: float = 0.12, accent: float = 1.0, seed: int = 6) -> list[float]:
    """Beaded gourd shaker burst."""
    rng = random.Random(seed)
    n = int(dur * SR)
    out = [0.0] * n
    lp = 0.0
    for i in range(n):
        t = i / SR
        u = t / dur
        env = math.sin(math.pi * u) ** 1.3 * accent
        raw = rng.uniform(-1, 1)
        lp = lp * 0.65 + raw * 0.35
        hp = raw - lp
        out[i] = hp * env * 0.48
    return out


def synth_pad_chord(freqs: list[float], dur: float, shimmer: float = 0.3) -> list[float]:
    """Warm Afrofuturist analog pad with slow LFO harmonic shimmer."""
    n = int(dur * SR)
    out = [0.0] * n
    for idx, f in enumerate(freqs):
        w1 = 2 * math.pi * f / SR
        w2 = 2 * math.pi * (f * 1.0035) / SR
        w3 = 2 * math.pi * (f * 2.0) / SR
        for i in range(n):
            t = i / SR
            env = math.sin(math.pi * (i / n)) ** 0.7
            lfo = 0.65 + 0.35 * math.sin(2 * math.pi * (0.25 + 0.07 * idx) * t)
            s = (math.sin(w1 * i) + 0.8 * math.sin(w2 * i) + shimmer * lfo * math.sin(w3 * i)) / 2.2
            out[i] += s * env * (0.38 / len(freqs))
    return out


# ---------------------------------------------------------------------------
# Mastering Chain (DC block, subtle comb reverb, normalize, soft limit)
# ---------------------------------------------------------------------------

def add_reverb(samples: list[float], wet: float = 0.16, rt: float = 0.35) -> list[float]:
    if wet <= 0.0:
        return samples
    taps = [int(0.0297 * SR), int(0.0371 * SR), int(0.0437 * SR), int(0.0531 * SR)]
    gains = [rt * 0.45, rt * 0.38, rt * 0.32, rt * 0.25]
    n = len(samples)
    rev = [0.0] * n
    for delay, g in zip(taps, gains):
        for i in range(delay, n):
            rev[i] += samples[i - delay] * g + rev[i - delay] * (g * 0.55)
    return [samples[i] * (1.0 - wet * 0.3) + rev[i] * wet for i in range(n)]


def master_clip(samples: list[float], peak_target: float = 0.86, is_loop: bool = False, reverb_wet: float = 0.14) -> list[float]:
    # 1. DC block high-pass (~22 Hz)
    n = len(samples)
    hp = [0.0] * n
    prev_x = 0.0
    prev_y = 0.0
    r = 0.9968
    for i, x in enumerate(samples):
        y = x - prev_x + r * prev_y
        prev_x = x
        prev_y = y
        hp[i] = y

    # 2. Optional room glue
    if reverb_wet > 0:
        hp = add_reverb(hp, wet=reverb_wet, rt=0.38)

    # 3. Seamless fade for loops / clean click-free tails for SFX
    fade = int((0.015 if is_loop else 0.004) * SR)
    tail = int((0.015 if is_loop else 0.020) * SR)
    for i in range(min(fade, n)):
        hp[i] *= i / fade
    for i in range(min(tail, n)):
        hp[n - 1 - i] *= i / tail

    # 4. Normalize + smooth tanh limiter
    pk = max((abs(x) for x in hp), default=1.0)
    if pk < 1e-6:
        return hp
    scale = (peak_target * 1.12) / pk
    out = [math.tanh(x * scale) * peak_target for x in hp]
    return out


def save_wav_and_m4a(name: str, samples: list[float], bitrate: int = 64000):
    wav_path = os.path.join(WAV_DIR, f"{name}.wav")
    m4a_path = os.path.join(M4A_DIR, f"{name}.m4a")
    pcm = array.array("h", [max(-32767, min(32767, int(s * 32767))) for s in samples])
    with wave.open(wav_path, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(pcm.tobytes())

    subprocess.run(
        [
            "/usr/bin/afconvert",
            "-f", "m4af",
            "-d", "aac",
            "-b", str(bitrate),
            wav_path,
            m4a_path,
        ],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return os.path.getsize(m4a_path)


# ---------------------------------------------------------------------------
# 4 Seamless Music Loops
# ---------------------------------------------------------------------------

def build_mus_hub() -> list[float]:
    # 96 BPM, 4 bars = 16 beats = 10.0s exact
    bpm = 96.0
    beat = 60.0 / bpm
    dur = 16 * beat
    buf = make_buf(dur)

    # Warm F-minor / Dorian pad progression
    chords = [
        [midi_to_hz(53), midi_to_hz(60), midi_to_hz(63), midi_to_hz(67)],  # Fm9
        [midi_to_hz(51), midi_to_hz(58), midi_to_hz(62), midi_to_hz(67)],  # Eb6
        [midi_to_hz(49), midi_to_hz(56), midi_to_hz(60), midi_to_hz(65)],  # DbMaj7
        [midi_to_hz(48), midi_to_hz(55), midi_to_hz(60), midi_to_hz(63)],  # Cm7
    ]
    for bar, ch in enumerate(chords):
        mix_loop(buf, synth_pad_chord(ch, 4.0 * beat, shimmer=0.22), bar * 4 * beat, 0.55)

    # Peaceful Kora ostinato
    kora_notes = [65, 72, 75, 79, 75, 72, 68, 72,  63, 70, 74, 79, 74, 70, 67, 70,
                  61, 68, 72, 77, 72, 68, 65, 68,  60, 67, 72, 75, 72, 67, 63, 67]
    for step, m in enumerate(kora_notes):
        t = step * (beat * 0.5)
        mix_loop(buf, synth_kora(midi_to_hz(m), 1.35, 0.74, seed=step), t, 0.42)

    # Delicate Mbira counter-twinkle + Udu pulse
    mbira_steps = [(0, 84), (3, 79), (6, 80), (8, 82), (11, 79), (14, 75), (16, 84), (19, 80), (22, 77), (26, 79), (30, 75)]
    for st, m in mbira_steps:
        mix_loop(buf, synth_mbira(midi_to_hz(m), 0.9, seed=st), st * beat * 0.5, 0.24)

    for b in range(0, 16, 2):
        mix_loop(buf, synth_udu(0.42), b * beat, 0.40)
        mix_loop(buf, synth_shekere(0.11, 0.5, seed=b), (b + 1) * beat, 0.16)

    return master_clip(buf, peak_target=0.80, is_loop=True, reverb_wet=0.22)


def build_mus_overworld() -> list[float]:
    # 108 BPM, 4 bars = 16 beats
    bpm = 108.0
    beat = 60.0 / bpm
    dur = 16 * beat
    buf = make_buf(dur)

    # Heroic Dorian savannah groove
    bass_line = [41, 41, 48, 41, 46, 46, 48, 44,  41, 41, 48, 51, 44, 46, 48, 43]
    for b, m in enumerate(bass_line):
        mix_loop(buf, synth_kora(midi_to_hz(m), 0.85, 0.55, seed=b + 10), b * beat, 0.52)

    balafon_mel = [
        (0, 65), (1, 68), (2, 72), (3, 75), (4.5, 74), (6, 72), (7, 70),
        (8, 65), (9, 72), (10, 77), (11.5, 75), (12.5, 72), (14, 70), (15, 68)
    ]
    for b, m in balafon_mel:
        mix_loop(buf, synth_balafon(midi_to_hz(m), 0.65, seed=int(b * 2)), b * beat, 0.46)

    # Kora rhythmic harp weave
    arp = [72, 75, 77, 72, 75, 79, 77, 75] * 4
    for s, m in enumerate(arp):
        mix_loop(buf, synth_kora(midi_to_hz(m), 0.7, 0.78, seed=s + 40), s * beat * 0.5, 0.25)

    # Talking drum + Shekere + Djembe pocket
    for s in range(32):
        mix_loop(buf, synth_shekere(0.09, 0.85 if s % 2 == 0 else 0.45, seed=s), s * beat * 0.5, 0.22)
    for b in range(16):
        if b % 4 == 0:
            mix_loop(buf, synth_djembe("bass", b), b * beat, 0.46)
        elif b % 4 == 2:
            mix_loop(buf, synth_djembe("tone", b), b * beat, 0.36)
        if b % 4 == 3:
            mix_loop(buf, synth_talking_drum(130, 195, 0.32, b), (b + 0.5) * beat, 0.32)

    return master_clip(buf, peak_target=0.82, is_loop=True, reverb_wet=0.16)


def build_mus_dungeon() -> list[float]:
    # 96 BPM, 4 bars = 16 beats = 10.0s
    bpm = 96.0
    beat = 60.0 / bpm
    dur = 16 * beat
    buf = make_buf(dur)

    # Mysterious Phrygian-Dorian synth pads
    pads = [
        [midi_to_hz(45), midi_to_hz(52), midi_to_hz(57), midi_to_hz(61)],
        [midi_to_hz(46), midi_to_hz(53), midi_to_hz(58), midi_to_hz(64)],
    ]
    mix_loop(buf, synth_pad_chord(pads[0], 8 * beat, shimmer=0.45), 0.0, 0.62)
    mix_loop(buf, synth_pad_chord(pads[1], 8 * beat, shimmer=0.48), 8 * beat, 0.62)

    # Echoing Mbira motif
    motif = [(0, 69), (1.5, 76), (3, 74), (4, 70), (5.5, 74), (7, 69),
             (8, 70), (9.5, 77), (11, 76), (12, 72), (13.5, 69), (15, 64)]
    for b, m in motif:
        mix_loop(buf, synth_mbira(midi_to_hz(m), 1.3, seed=int(b * 4)), b * beat, 0.36)

    for b in range(16):
        if b % 4 == 0:
            mix_loop(buf, synth_udu(0.48), b * beat, 0.50)
        if b % 4 in (1, 3):
            mix_loop(buf, synth_djembe("tone", b), (b + 0.5) * beat, 0.24)
        mix_loop(buf, synth_shekere(0.08, 0.35, seed=b), b * beat, 0.14)

    return master_clip(buf, peak_target=0.80, is_loop=True, reverb_wet=0.25)


def build_mus_boss() -> list[float]:
    # 132 BPM, 4 bars = 16 beats = 7.2727s exact seamless loop
    bpm = 132.0
    beat = 60.0 / bpm
    dur = 16 * beat
    buf = make_buf(dur)

    # Driving Afrofuturist bass pulse
    bass_seq = [38, 38, 45, 38, 41, 41, 45, 43, 38, 38, 45, 48, 43, 41, 40, 38]
    for step, m in enumerate(bass_seq):
        t = step * beat
        mix_loop(buf, synth_talking_drum(midi_to_hz(m + 12), midi_to_hz(m + 12) * 0.85, 0.28, step), t, 0.52)
        mix_loop(buf, synth_kora(midi_to_hz(m), 0.5, 0.60, seed=step + 80), t, 0.48)

    # Urgent high Kora + Balafon stabs
    lead = [(0, 74), (0.5, 77), (1, 81), (2, 79), (2.5, 77), (3, 74),
            (4, 77), (4.5, 81), (5, 84), (6, 81), (7, 79),
            (8, 74), (8.5, 77), (9, 81), (10, 86), (11, 84),
            (12, 81), (12.5, 79), (13, 77), (14, 76), (15, 74)]
    for b, m in lead:
        mix_loop(buf, synth_balafon(midi_to_hz(m), 0.4, seed=int(b * 6)), b * beat, 0.38)
        mix_loop(buf, synth_kora(midi_to_hz(m), 0.55, 0.85, seed=int(b * 6) + 9), b * beat, 0.30)

    # Polyrhythmic Djembe barrage (16th-note groove)
    for s in range(32):
        t = s * beat * 0.5
        if s % 4 == 0:
            mix_loop(buf, synth_djembe("bass", s), t, 0.65)
        elif s % 4 == 2 or s % 8 == 3:
            mix_loop(buf, synth_djembe("slap", s), t, 0.48)
        else:
            mix_loop(buf, synth_djembe("tone", s), t, 0.28)
        mix_loop(buf, synth_shekere(0.07, 0.9 if s % 2 == 0 else 0.5, seed=s + 50), t, 0.24)

    return master_clip(buf, peak_target=0.86, is_loop=True, reverb_wet=0.14)


# ---------------------------------------------------------------------------
# 24 Procedural Physical Combat, World, Companion & Boss Foley Clips
# ---------------------------------------------------------------------------

def foley_spear_thrust() -> list[float]:
    dur = 0.24
    buf = make_buf(dur)
    rng = random.Random(101)
    lp = 0.0
    for i in range(len(buf)):
        t = i / SR
        u = t / dur
        # Aerodynamic wind-cut + kinetic plasma core zip
        raw = rng.uniform(-1, 1)
        lp = lp * (0.3 + 0.55 * u) + raw * (0.7 - 0.55 * u)
        whoosh = (raw - lp * 0.6) * math.sin(math.pi * u) ** 1.1
        f = 780 - 520 * (u ** 0.7)
        tone = math.sin(2 * math.pi * f * t) * math.exp(-t * 14.0) * 0.35
        buf[i] = whoosh * 0.85 + tone
    return master_clip(buf, 0.84, reverb_wet=0.08)


def foley_spear_hit() -> list[float]:
    dur = 0.26
    buf = make_buf(dur)
    rng = random.Random(102)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        f = 220 * math.exp(-t * 25.0) + 75
        phase += 2 * math.pi * f / SR
        impact = math.sin(phase) * math.exp(-t * 18.0) * 0.85
        metal = math.sin(2 * math.pi * 1340 * t) * math.exp(-t * 32.0) * 0.45
        crunch = rng.uniform(-1, 1) * math.exp(-t * 45.0) * 0.55
        buf[i] = impact + metal + crunch
    return master_clip(buf, 0.88, reverb_wet=0.10)


def foley_shotel_arc() -> list[float]:
    dur = 0.34
    buf = make_buf(dur)
    rng = random.Random(103)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        u = t / dur
        f = 340 + 540 * math.sin(math.pi * u)
        phase += 2 * math.pi * f / SR
        hum = (math.sin(phase) + 0.4 * math.sin(phase * 2.02)) * math.sin(math.pi * u) * 0.55
        air = rng.uniform(-1, 1) * (math.sin(math.pi * u) ** 1.4) * 0.5
        buf[i] = hum + air
    return master_clip(buf, 0.84, reverb_wet=0.12)


def foley_shotel_deflect() -> list[float]:
    dur = 0.48
    buf = make_buf(dur)
    for i in range(len(buf)):
        t = i / SR
        # Bright metallic blade ring + upward crystalline resonance
        s = (
            math.sin(2 * math.pi * 1180 * t) * math.exp(-t * 11.0)
            + 0.7 * math.sin(2 * math.pi * 1770 * t) * math.exp(-t * 14.0)
            + 0.45 * math.sin(2 * math.pi * 2680 * t) * math.exp(-t * 19.0)
            + 0.5 * math.sin(2 * math.pi * (620 + 820 * min(1.0, t / 0.12)) * t) * math.exp(-t * 12.0)
        )
        buf[i] = s * 0.55
    return master_clip(buf, 0.88, reverb_wet=0.18)


def foley_dash() -> list[float]:
    dur = 0.22
    buf = make_buf(dur)
    rng = random.Random(105)
    for i in range(len(buf)):
        t = i / SR
        u = t / dur
        f = 240 + 480 * (1.0 - u)
        kinetic = math.sin(2 * math.pi * f * t) * math.exp(-t * 15.0) * 0.45
        wind = rng.uniform(-1, 1) * math.exp(-t * 14.0) * 0.65
        buf[i] = kinetic + wind
    return master_clip(buf, 0.82, reverb_wet=0.08)


def foley_grapple_fire() -> list[float]:
    dur = 0.30
    buf = make_buf(dur)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        u = t / dur
        f = 420 + 980 * (u ** 0.8)
        phase += 2 * math.pi * f / SR
        zip_sig = (math.sin(phase) + 0.35 * math.sin(phase * 3.0)) * (1.0 - u * 0.4)
        buf[i] = zip_sig * math.exp(-t * 5.0) * 0.65
    return master_clip(buf, 0.82, reverb_wet=0.12)


def foley_grapple_latch() -> list[float]:
    dur = 0.28
    buf = make_buf(dur)
    for i in range(len(buf)):
        t = i / SR
        clank = (
            math.sin(2 * math.pi * 880 * t) * math.exp(-t * 24.0)
            + math.sin(2 * math.pi * 1320 * t) * math.exp(-t * 28.0)
            + math.sin(2 * math.pi * 165 * t) * math.exp(-t * 18.0)
        )
        buf[i] = clank * 0.55
    return master_clip(buf, 0.86, reverb_wet=0.10)


def foley_djembe_slam() -> list[float]:
    dur = 0.82
    buf = make_buf(dur)
    mix_at(buf, synth_djembe("bass", 77), 0.0, 1.0)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        f = 95.0 * math.exp(-t * 5.5) + 42.0
        phase += 2 * math.pi * f / SR
        sub = math.sin(phase) * math.exp(-t * 4.2) * 0.85
        ring = math.sin(2 * math.pi * 290 * t) * math.exp(-t * 8.0) * 0.25
        buf[i] += sub + ring
    return master_clip(buf, 0.90, reverb_wet=0.22)


def foley_player_hurt() -> list[float]:
    dur = 0.32
    buf = make_buf(dur)
    rng = random.Random(109)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        f = 190 - 110 * min(1.0, t / 0.25)
        phase += 2 * math.pi * f / SR
        buf[i] = (math.sin(phase) * 0.7 + rng.uniform(-1, 1) * 0.35) * math.exp(-t * 10.0)
    return master_clip(buf, 0.84, reverb_wet=0.08)


def foley_enemy_defeat() -> list[float]:
    dur = 0.45
    buf = make_buf(dur)
    rng = random.Random(110)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        f = 320 * math.exp(-t * 6.5) + 55
        phase += 2 * math.pi * f / SR
        sparks = math.sin(2 * math.pi * (900 + 300 * math.sin(t * 55)) * t) * math.exp(-t * 12.0) * 0.3
        buf[i] = (math.sin(phase) * 0.65 + rng.uniform(-1, 1) * 0.45 * math.exp(-t * 9.0) + sparks) * math.exp(-t * 4.0)
    return master_clip(buf, 0.85, reverb_wet=0.16)


def foley_sankofa_scan() -> list[float]:
    dur = 0.65
    buf = make_buf(dur)
    notes = [72, 76, 79, 84]
    for idx, m in enumerate(notes):
        mix_at(buf, synth_mbira(midi_to_hz(m), 0.45, seed=idx + 30), idx * 0.07, 0.42)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        f = 520 + 680 * (0.5 - 0.5 * math.cos(2 * math.pi * 3.0 * t))
        phase += 2 * math.pi * f / SR
        buf[i] += math.sin(phase) * math.sin(math.pi * t / dur) * 0.22
    return master_clip(buf, 0.82, reverb_wet=0.20)


def foley_wall_shatter() -> list[float]:
    dur = 0.72
    buf = make_buf(dur)
    rng = random.Random(112)
    for i in range(len(buf)):
        t = i / SR
        boom = math.sin(2 * math.pi * (110 * math.exp(-t * 8) + 45) * t) * math.exp(-t * 6.0) * 0.75
        debris = rng.uniform(-1, 1) * math.exp(-t * 5.2) * (0.5 + 0.5 * math.sin(t * 140)) * 0.65
        glass = math.sin(2 * math.pi * 2400 * t) * math.exp(-t * 16.0) * 0.25
        buf[i] = boom + debris + glass
    return master_clip(buf, 0.88, reverb_wet=0.18)


def foley_shard_pickup() -> list[float]:
    dur = 0.36
    buf = make_buf(dur)
    mix_at(buf, synth_mbira(midi_to_hz(79), 0.3, seed=1), 0.0, 0.6)
    mix_at(buf, synth_mbira(midi_to_hz(86), 0.3, seed=2), 0.065, 0.65)
    return master_clip(buf, 0.80, reverb_wet=0.16)


def foley_heart_heal() -> list[float]:
    dur = 0.75
    buf = make_buf(dur)
    for idx, m in enumerate([65, 69, 72, 77]):
        mix_at(buf, synth_kora(midi_to_hz(m), 0.55, 0.8, seed=idx + 5), idx * 0.09, 0.55)
    return master_clip(buf, 0.82, reverb_wet=0.22)


def foley_switch_chime() -> list[float]:
    dur = 0.68
    buf = make_buf(dur)
    mix_at(buf, synth_balafon(midi_to_hz(74), 0.55, seed=11), 0.0, 0.65)
    mix_at(buf, synth_balafon(midi_to_hz(81), 0.55, seed=12), 0.11, 0.70)
    return master_clip(buf, 0.82, reverb_wet=0.24)


def foley_monolith_shift() -> list[float]:
    dur = 0.55
    buf = make_buf(dur)
    rng = random.Random(116)
    lp = 0.0
    for i in range(len(buf)):
        t = i / SR
        u = t / dur
        lp = lp * 0.92 + rng.uniform(-1, 1) * 0.08
        rumble = math.sin(2 * math.pi * 62 * t) * 0.45 + lp * 1.4
        buf[i] = rumble * math.sin(math.pi * u) ** 0.8
    return master_clip(buf, 0.82, reverb_wet=0.12)


def foley_forge_upgrade() -> list[float]:
    dur = 0.85
    buf = make_buf(dur)
    # Double anvil ring + triumphant Kora fifth
    for strike_t in (0.0, 0.22):
        for i in range(int(0.45 * SR)):
            t = i / SR
            idx = int(strike_t * SR) + i
            if idx < len(buf):
                buf[idx] += (
                    math.sin(2 * math.pi * 1046 * t) * math.exp(-t * 9.0) * 0.45
                    + math.sin(2 * math.pi * 1568 * t) * math.exp(-t * 11.0) * 0.35
                )
    mix_at(buf, synth_kora(midi_to_hz(72), 0.6, 0.85, seed=21), 0.26, 0.55)
    mix_at(buf, synth_kora(midi_to_hz(79), 0.6, 0.85, seed=22), 0.34, 0.60)
    return master_clip(buf, 0.84, reverb_wet=0.20)


def foley_portal_warp() -> list[float]:
    dur = 0.72
    buf = make_buf(dur)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        u = t / dur
        f = 220 + 660 * (u ** 1.3)
        phase += 2 * math.pi * f / SR
        buf[i] = (math.sin(phase) + 0.4 * math.sin(phase * 1.5)) * math.sin(math.pi * u) * 0.65
    return master_clip(buf, 0.82, reverb_wet=0.25)


def foley_ui_click() -> list[float]:
    dur = 0.11
    buf = make_buf(dur)
    mix_at(buf, synth_balafon(midi_to_hz(79), 0.10, seed=99), 0.0, 0.7)
    return master_clip(buf, 0.74, reverb_wet=0.05)


def foley_ui_confirm() -> list[float]:
    dur = 0.28
    buf = make_buf(dur)
    mix_at(buf, synth_mbira(midi_to_hz(72), 0.22, seed=31), 0.0, 0.6)
    mix_at(buf, synth_mbira(midi_to_hz(79), 0.24, seed=32), 0.06, 0.65)
    return master_clip(buf, 0.78, reverb_wet=0.14)


def foley_boss_roar() -> list[float]:
    dur = 1.25
    buf = make_buf(dur)
    rng = random.Random(125)
    phase = 0.0
    for i in range(len(buf)):
        t = i / SR
        u = t / dur
        f = 115 - 52 * u + 12 * math.sin(2 * math.pi * 16 * t)
        phase += 2 * math.pi * f / SR
        growl = math.tanh(2.2 * math.sin(phase)) + 0.35 * rng.uniform(-1, 1) * math.sin(math.pi * u)
        buf[i] = growl * math.sin(math.pi * u) ** 0.6 * 0.7
    mix_at(buf, synth_djembe("bass", 88), 0.05, 0.7)
    return master_clip(buf, 0.88, reverb_wet=0.24)


def foley_boss_phase() -> list[float]:
    dur = 1.05
    buf = make_buf(dur)
    mix_at(buf, synth_talking_drum(120, 260, 0.45, 71), 0.0, 0.65)
    mix_at(buf, synth_talking_drum(150, 320, 0.50, 72), 0.22, 0.70)
    mix_at(buf, synth_djembe("slap", 73), 0.45, 0.75)
    return master_clip(buf, 0.86, reverb_wet=0.20)


def foley_seal_restored() -> list[float]:
    dur = 1.85
    buf = make_buf(dur)
    fanfare = [(0.0, 65), (0.14, 72), (0.28, 77), (0.45, 81), (0.68, 84)]
    for t, m in fanfare:
        mix_at(buf, synth_kora(midi_to_hz(m), 1.1, 0.85, seed=int(t * 20)), t, 0.55)
        mix_at(buf, synth_balafon(midi_to_hz(m), 0.9, seed=int(t * 20) + 3), t, 0.42)
    mix_at(buf, synth_pad_chord([midi_to_hz(53), midi_to_hz(65), midi_to_hz(72), midi_to_hz(81)], 1.6, 0.4), 0.15, 0.6)
    return master_clip(buf, 0.86, reverb_wet=0.28)


def foley_gameover() -> list[float]:
    dur = 1.45
    buf = make_buf(dur)
    for idx, m in enumerate([65, 63, 60, 56]):
        mix_at(buf, synth_kora(midi_to_hz(m), 0.8, 0.55, seed=idx + 40), idx * 0.28, 0.55)
    mix_at(buf, synth_udu(0.65), 0.0, 0.65)
    return master_clip(buf, 0.82, reverb_wet=0.25)


# ---------------------------------------------------------------------------
# 4 Original Voice Callouts (macOS `say` + mastering)
# ---------------------------------------------------------------------------

def build_voice_callout(text: str, voice: str, echo_ms: float = 70.0) -> list[float]:
    with tempfile.TemporaryDirectory() as tmp:
        aiff = os.path.join(tmp, "raw.aiff")
        wav = os.path.join(tmp, "raw.wav")
        subprocess.run(["/usr/bin/say", "-v", voice, "-r", "185", "-o", aiff, text], check=True)
        subprocess.run(
            ["/usr/bin/afconvert", "-f", "WAVE", "-d", "LEI16@44100", "-c", "1", aiff, wav],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        with wave.open(wav, "rb") as wf:
            raw_bytes = wf.readframes(wf.getnframes())
        arr = array.array("h")
        arr.frombytes(raw_bytes)
        samples = [s / 32768.0 for s in arr]

    # Trim leading & trailing near-silence
    thresh = 0.015
    start = 0
    while start < len(samples) and abs(samples[start]) < thresh:
        start += 1
    end = len(samples) - 1
    while end > start and abs(samples[end]) < thresh:
        end -= 1
    start = max(0, start - int(0.03 * SR))
    end = min(len(samples), end + int(0.18 * SR))
    trimmed = samples[start:end]

    # Add subtle sci-fi holographic / heroic slapback delay
    delay_samples = int((echo_ms / 1000.0) * SR)
    padded = trimmed + [0.0] * (delay_samples + int(0.15 * SR))
    for i in range(delay_samples, len(padded)):
        padded[i] += padded[i - delay_samples] * 0.20

    return master_clip(padded, peak_target=0.86, is_loop=False, reverb_wet=0.14)


def main():
    os.makedirs(WAV_DIR, exist_ok=True)
    os.makedirs(M4A_DIR, exist_ok=True)

    clips = [
        # 4 Music Loops (52 kbps)
        ("mus_hub", build_mus_hub(), 52000),
        ("mus_overworld", build_mus_overworld(), 52000),
        ("mus_dungeon", build_mus_dungeon(), 52000),
        ("mus_boss", build_mus_boss(), 52000),
        # 10 Combat Foley (64 kbps)
        ("sfx_spear_thrust", foley_spear_thrust(), 64000),
        ("sfx_spear_hit", foley_spear_hit(), 64000),
        ("sfx_shotel_arc", foley_shotel_arc(), 64000),
        ("sfx_shotel_deflect", foley_shotel_deflect(), 64000),
        ("sfx_dash", foley_dash(), 64000),
        ("sfx_grapple_fire", foley_grapple_fire(), 64000),
        ("sfx_grapple_latch", foley_grapple_latch(), 64000),
        ("sfx_djembe_slam", foley_djembe_slam(), 64000),
        ("sfx_player_hurt", foley_player_hurt(), 64000),
        ("sfx_enemy_defeat", foley_enemy_defeat(), 64000),
        # 10 World / Companion / UI Foley (64 kbps)
        ("sfx_sankofa_scan", foley_sankofa_scan(), 64000),
        ("sfx_wall_shatter", foley_wall_shatter(), 64000),
        ("sfx_shard_pickup", foley_shard_pickup(), 64000),
        ("sfx_heart_heal", foley_heart_heal(), 64000),
        ("sfx_switch_chime", foley_switch_chime(), 64000),
        ("sfx_monolith_shift", foley_monolith_shift(), 64000),
        ("sfx_forge_upgrade", foley_forge_upgrade(), 64000),
        ("sfx_portal_warp", foley_portal_warp(), 64000),
        ("sfx_ui_click", foley_ui_click(), 64000),
        ("sfx_ui_confirm", foley_ui_confirm(), 64000),
        # 4 Boss & Event Stingers (64 kbps)
        ("sfx_boss_roar", foley_boss_roar(), 64000),
        ("sfx_boss_phase", foley_boss_phase(), 64000),
        ("sfx_seal_restored", foley_seal_restored(), 64000),
        ("sfx_gameover", foley_gameover(), 64000),
        # 4 Original Voice Callouts (48 kbps)
        ("vox_scan_complete", build_voice_callout("Scan complete!", "Tessa", 55.0), 48000),
        ("vox_deflected", build_voice_callout("Deflected!", "Daniel", 45.0), 48000),
        ("vox_seal_restored", build_voice_callout("Seal restored!", "Tessa", 85.0), 48000),
        ("vox_vanguard_triumph", build_voice_callout("Vanguard triumph!", "Daniel", 95.0), 48000),
    ]

    assert len(clips) == 32, f"Expected 32 clips, got {len(clips)}"
    total_bytes = 0
    for name, samples, br in clips:
        sz = save_wav_and_m4a(name, samples, br)
        total_bytes += sz
        print(f"  {name}.m4a: {sz / 1024:.1f} KB ({len(samples)/SR:.2f}s @ {br//1000}k)")

    print(f"Total audio: {len(clips)} clips, {total_bytes / 1024:.1f} KB raw (~{total_bytes * 4 / 3 / 1024:.1f} KB b64)")


if __name__ == "__main__":
    main()
