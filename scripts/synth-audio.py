import json
import math
import struct
import sys
import wave
import random

SAMPLE_RATE = 48000

def add_tone(buf, t_start, duration, freqs, amp, wave_type="sine", attack=0.05, decay=0.6, pan=0.0):
    n_start = max(0, int(t_start * SAMPLE_RATE))
    n_len = int(duration * SAMPLE_RATE)
    n_end = min(len(buf) // 2, n_start + n_len)
    l_gain = math.cos((pan + 1.0) * math.pi * 0.25)
    r_gain = math.sin((pan + 1.0) * math.pi * 0.25)
    for i in range(n_start, n_end):
        t = (i - n_start) / SAMPLE_RATE
        env = min(1.0, t / max(0.002, attack)) * math.exp(-t / max(0.04, decay))
        s = 0.0
        for f in freqs:
            phase = 2.0 * math.pi * f * t
            if wave_type == "sine":
                s += math.sin(phase)
            elif wave_type == "tri":
                s += (2.0 / math.pi) * math.asin(math.sin(phase))
            elif wave_type == "saw":
                s += 2.0 * ((f * t) % 1.0) - 1.0
        s = (s / max(1, len(freqs))) * amp * env
        buf[i * 2] += s * l_gain
        buf[i * 2 + 1] += s * r_gain

def add_noise_burst(buf, t_start, duration, amp, highpass=False, decay=0.18, pan=0.0):
    n_start = max(0, int(t_start * SAMPLE_RATE))
    n_len = int(duration * SAMPLE_RATE)
    n_end = min(len(buf) // 2, n_start + n_len)
    l_gain = math.cos((pan + 1.0) * math.pi * 0.25)
    r_gain = math.sin((pan + 1.0) * math.pi * 0.25)
    prev = 0.0
    rng = random.Random(int(t_start * 1000) + 42)
    for i in range(n_start, n_end):
        t = (i - n_start) / SAMPLE_RATE
        env = math.exp(-t / max(0.02, decay))
        raw = rng.uniform(-1.0, 1.0)
        if highpass:
            val = raw - prev * 0.85
            prev = raw
        else:
            prev = prev * 0.92 + raw * 0.08
            val = prev * 2.2
        s = val * amp * env
        buf[i * 2] += s * l_gain
        buf[i * 2 + 1] += s * r_gain

def add_sweep(buf, t_start, duration, f0, f1, amp, pan=0.0):
    n_start = max(0, int(t_start * SAMPLE_RATE))
    n_len = int(duration * SAMPLE_RATE)
    n_end = min(len(buf) // 2, n_start + n_len)
    l_gain = math.cos((pan + 1.0) * math.pi * 0.25)
    r_gain = math.sin((pan + 1.0) * math.pi * 0.25)
    phase = 0.0
    for i in range(n_start, n_end):
        t = (i - n_start) / SAMPLE_RATE
        p = t / max(0.001, duration)
        freq = f0 * ((f1 / f0) ** p)
        phase += 2.0 * math.pi * freq / SAMPLE_RATE
        env = min(1.0, t / 0.03) * (1.0 - p * 0.85)
        s = (math.sin(phase) * 0.7 + math.sin(phase * 2.0) * 0.3) * amp * env
        buf[i * 2] += s * l_gain
        buf[i * 2 + 1] += s * r_gain

def main():
    cues_path = sys.argv[1]
    out_wav = sys.argv[2]
    duration = float(sys.argv[3])

    with open(cues_path, "r", encoding="utf-8") as f:
        cues = json.load(f)

    total_samples = int(duration * SAMPLE_RATE)
    buf = [0.0] * (total_samples * 2)

    # Continuous gothic-industrial ambient bed: deep furnace drone + resonant choral fifths
    for i in range(total_samples):
        t = i / SAMPLE_RATE
        fade = min(1.0, t / 1.5) * min(1.0, max(0.0, (duration - t) / 1.8))
        # Furnace sub-rumble (55Hz + 82.4Hz with slow breath)
        breath = 0.75 + 0.25 * math.sin(2.0 * math.pi * 0.14 * t)
        furnace = (
            math.sin(2.0 * math.pi * 55.0 * t) * 0.16
            + math.sin(2.0 * math.pi * 82.41 * t) * 0.08
            + math.sin(2.0 * math.pi * 110.0 * t) * 0.04
        ) * breath
        # Resonant cathedral choir (D3, A3, E4, A4)
        choir_swell = 0.65 + 0.35 * math.sin(2.0 * math.pi * 0.09 * t + 1.1)
        choir_l = (
            math.sin(2.0 * math.pi * 146.83 * t) * 0.07
            + math.sin(2.0 * math.pi * 220.0 * t) * 0.055
            + math.sin(2.0 * math.pi * 329.63 * t) * 0.035
        ) * choir_swell
        choir_r = (
            math.sin(2.0 * math.pi * 147.2 * t) * 0.07
            + math.sin(2.0 * math.pi * 220.4 * t) * 0.055
            + math.sin(2.0 * math.pi * 440.0 * t) * 0.03
        ) * choir_swell

        buf[i * 2] += (furnace + choir_l) * fade
        buf[i * 2 + 1] += (furnace + choir_r) * fade

    # Event-synchronized SFX from Playwright cue log
    for cue in cues:
        t = float(cue.get("t", 0.0))
        kind = cue.get("kind", "")
        if kind == "twilight_wire":
            add_sweep(buf, t, 1.3, 146.8, 329.6, 0.24, pan=0.0)
            add_tone(buf, t + 0.15, 1.6, [220.0, 329.63, 440.0, 554.37], 0.22, "tri", 0.08, 0.9, pan=0.1)
        elif kind == "overclock":
            add_sweep(buf, t, 0.9, 85.0, 260.0, 0.26, pan=-0.2)
            add_noise_burst(buf, t + 0.1, 0.5, 0.14, highpass=False, decay=0.3)
        elif kind == "ward_crack":
            add_noise_burst(buf, t, 0.28, 0.34, highpass=True, decay=0.08, pan=0.25)
            add_tone(buf, t, 0.3, [1480.0, 2240.0], 0.14, "sine", 0.005, 0.12, pan=0.25)
        elif kind == "brass_alarm":
            for b in range(3):
                bt = t + b * 0.42
                add_tone(buf, bt, 0.38, [370.0, 554.37, 740.0], 0.22, "tri", 0.01, 0.22, pan=-0.15)
        elif kind == "demon_breach":
            # Shattering ward glass + sub-bass demonic rift thunder
            add_noise_burst(buf, t, 0.45, 0.48, highpass=True, decay=0.14, pan=-0.3)
            add_noise_burst(buf, t + 0.05, 2.2, 0.42, highpass=False, decay=0.95, pan=-0.2)
            add_sweep(buf, t, 1.9, 130.0, 30.0, 0.44, pan=-0.25)
            add_tone(buf, t + 0.1, 2.1, [55.0, 77.78, 110.0], 0.26, "saw", 0.04, 1.1, pan=-0.2)
        elif kind == "angel_breach":
            # Blinding golden cathedral chordal detonation + crystalline salt-glass shimmer
            add_noise_burst(buf, t, 0.4, 0.32, highpass=True, decay=0.15, pan=0.3)
            add_tone(buf, t, 3.2, [293.66, 440.0, 587.33, 739.99, 880.0, 1174.66], 0.36, "sine", 0.03, 1.65, pan=0.2)
            add_tone(buf, t + 0.12, 2.4, [1479.98, 1760.0, 2349.32], 0.16, "tri", 0.06, 1.2, pan=-0.15)
        elif kind == "build_blocked":
            add_tone(buf, t, 0.18, [210.0, 196.0], 0.18, "tri", 0.01, 0.12, pan=0.0)
            add_tone(buf, t + 0.14, 0.24, [155.0, 146.8], 0.18, "tri", 0.01, 0.15, pan=0.0)

    # Soft-clip limiter & 16-bit PCM write
    pcm = bytearray(total_samples * 4)
    for i in range(total_samples * 2):
        v = math.tanh(buf[i] * 0.92)
        sample = max(-32767, min(32767, int(v * 32767.0)))
        struct.pack_into("<h", pcm, i * 2, sample)

    with wave.open(out_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm)

    print(f"Synthesized {duration:.2f}s stereo WAV -> {out_wav} ({len(cues)} cues)")

if __name__ == "__main__":
    main()
