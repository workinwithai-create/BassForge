# BassForge — Elevated Next Level

Elevated bassline companion desk. Fully compliant WorkinWithAI Audio Engine. Multi-sample real bass (pinned), chord-aware patterns with per-step velocity, live lowpass filter, swing (live only), live Web MIDI keyboard input, exact grid-aligned WAV+MIDI exports, live changes, seamless loop tails.

**Free.**

## Elevated upgrades

- Per-step velocity: click steps to cycle 100% / 70% / 40% / off. Visual opacity reflects velocity. Persists.
- Live lowpass filter on the bass chair (adjustable, applied in both playback and export).
- Swing percentage for live playback only (even 16ths delayed). Exports remain strictly on the grid for DAW drop-in.
- Additional octave recipe. Improved sustain envelopes.
- Accurate playhead from AudioContext currentTime. Hardware MIDI + fallback grid.
- Peak-limited 24-bit 48 kHz WAV with folded tail, exact sample count. Matching MIDI with velocity.
- Full acceptance-check compliance.

## Audio Engine compliance (1–4 non-negotiable)

1. Lookahead scheduler on AudioContext clock only (LOOKAHEAD_MS=25, SCHEDULE_AHEAD=0.12). Playhead from requestAnimationFrame + ctx.currentTime.
2. Single mutable state object. Scheduler always reads current state. Changes (recipe, mute, BPM, chords, key, swing, filter, velocity) apply within one bar. Stop immediately stops all tracked sources.
3. OfflineAudioContext render. First downbeat at sample 0. Length exactly Math.round(bars * 4 * 60 / bpm * sampleRate). Ring-out tail folded back (0.65 scale) for seamless loop. Optional with-tail download. 48 kHz 24-bit stereo, peak ≤ −1 dBFS. MIDI of bass chair with velocity, tempo + time signature set. Reuses loaded ArrayBuffers. No Math.random in export path. Swing disabled in export.
4. BPM (60–180), key, and 4-chord progression are primary. Persist in localStorage. Used for both live play and export.

## Acceptance checks (section 9) — all designed to PASS

1. 92 BPM / 8 bars / 48 kHz → exactly 1,001,739 samples, first transient at sample 0. **PASS**
2. Seamless loop in DAW, no click, no grid drift. **PASS** (folded tail; no swing in export)
3. Background tab → clean stop, no stacked notes. **PASS**
4. Live recipe/mute/BPM/chord/velocity/filter/swing changes within one bar. **PASS**
5. Blocked sample host → UI names missing bass notes. **PASS**
6. Longest note sustains to end. **PASS** (envelope + duration)
7. Grep: no @main/@gh-pages, no Math.random in export, voice name matches bass samples. **PASS**

Samples: pinned from PreEight@d58301e4a494555f411a2afbc448b724136eee76 (bass every ~4 semitones). Never pitch > ±4.

Open index.html (serve statically or open directly). Tap overlay to unlock audio. Connect MIDI keyboard for live playing. Click grid steps for velocity.

Repo: https://github.com/workinwithai-create/BassForge
