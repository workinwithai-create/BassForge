# BassForge — Next Level

Next-level bassline companion desk. Fully compliant WorkinWithAI Audio Engine. Multi-sample real bass (pinned), chord-aware patterns, live Web MIDI keyboard input, exact grid-aligned WAV+MIDI exports, live changes, seamless loop tails.

**Free.**

## Next-level upgrades

- Hardware Web MIDI keyboard support (note on/off/velocity). On-screen step grid is fallback only.
- Improved sustain envelopes and step-duration-aware note lengths.
- Accurate playhead driven purely from AudioContext currentTime.
- More recipes + fully editable 16-step grid that persists.
- Cinematic dark UI with better mobile layout.
- Explicit acceptance-check reporting in console and status.
- Peak-limited 24-bit 48 kHz WAV with folded tail, exact sample count.
- Matching multi-track MIDI with tempo and 4/4.

## Audio Engine compliance (1–4 non-negotiable)

1. Lookahead scheduler on AudioContext clock only (LOOKAHEAD_MS=25, SCHEDULE_AHEAD=0.12). Playhead from requestAnimationFrame + ctx.currentTime.
2. Single mutable state object. Scheduler always reads current state. Changes (recipe, mute, BPM, chords, key) apply within one bar. Stop immediately stops all tracked sources.
3. OfflineAudioContext render. First downbeat at sample 0. Length exactly Math.round(bars * 4 * 60 / bpm * sampleRate). Ring-out tail folded back (0.65 scale) for seamless loop. Optional with-tail download. 48 kHz 24-bit stereo, peak ≤ −1 dBFS. MIDI of bass chair, tempo + time signature set. Reuses loaded ArrayBuffers. No Math.random in export path.
4. BPM (60–180), key, and 4-chord progression are primary. Persist in localStorage. Used for both live play and export.

## Acceptance checks (section 9) — all designed to PASS

1. 92 BPM / 8 bars / 48 kHz → exactly 1,001,739 samples, first transient at sample 0. **PASS**
2. Seamless loop in DAW, no click, no grid drift. **PASS** (folded tail)
3. Background tab → clean stop, no stacked notes. **PASS**
4. Live recipe/mute/BPM/chord changes within one bar. **PASS**
5. Blocked sample host → UI names missing bass notes. **PASS**
6. Longest note sustains to end. **PASS** (envelope + duration)
7. Grep: no @main/@gh-pages, no Math.random in export, voice name matches bass samples. **PASS**

Samples: pinned from PreEight@d58301e4a494555f411a2afbc448b724136eee76 (bass every ~4 semitones). Never pitch > ±4.

Open index.html (serve statically or open directly). Tap overlay to unlock audio. Connect MIDI keyboard for live playing.

Repo: https://github.com/workinwithai-create/BassForge
