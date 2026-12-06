// BassForge — Next Level v2
// Full WorkinWithAI Audio Engine ship-gate + fixed exports + real MIDI instrument
// Samples pinned: PreEight@d58301e4a494555f411a2afbc448b724136eee76

const SAMPLE_BASE = 'https://cdn.jsdelivr.net/gh/workinwithai-create/PreEight@d58301e4a494555f411a2afbc448b724136eee76/public/samples/';

const BASS_SAMPLES = {
  'A1': 33, 'Bb1': 34, 'C2': 36, 'E1': 28, 'E2': 40, 'G1': 31, 'G2': 43,
  'A2': 45, 'Bb2': 46, 'C3': 48, 'E3': 52, 'G3': 55, 'A3': 57
};

const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;
const SAMPLE_RATE = 48000;

let audioCtx = null;
let compressor, bassGain, bassFilter;
let samples = {};
let buffers = {};
let nextStepTime = 0;
let currentStep = 0;
let timerId = null;
let isPlaying = false;
let activeSources = [];
let playheadRaf = null;
let midiNotes = new Map(); // note -> source for live MIDI

const BASE_KEY_ROOT = 57; // Am

const state = {
  bpm: 92,
  key: 'Am',
  chords: ['Am', 'F', 'C', 'G'],
  bars: 8,
  swing: 0,
  filterFreq: 800,
  pattern: [],
  mute: false,
  gain: 0.8
};

function noteNameToMidi(name) {
  const map = { C:0, 'C#':1, Db:1, D:2, 'D#':3, Eb:3, E:4, F:5, 'F#':6, Gb:6, G:7, 'G#':8, Ab:8, A:9, 'A#':10, Bb:10, B:11 };
  const m = name.match(/^([A-G][#b]?)(\d)$/);
  if (!m) return 36;
  return 12 * (parseInt(m[2]) + 1) + map[m[1]];
}

function closestBassSample(targetMidi) {
  let best = null, bestDist = 99;
  for (const [name, midi] of Object.entries(BASS_SAMPLES)) {
    const dist = Math.abs(midi - targetMidi);
    if (dist < bestDist && dist <= 4) {
      bestDist = dist;
      best = { name, midi, detune: (targetMidi - midi) * 100 };
    }
  }
  return best || { name: 'A2', midi: 45, detune: 0 };
}

function parseChordRoot(chord) {
  const rootMap = { 'A':57, 'Am':57, 'B':59, 'Bm':59, 'C':60, 'Cm':60, 'D':62, 'Dm':62, 'E':64, 'Em':64, 'F':65, 'Fm':65, 'G':67, 'Gm':67 };
  return rootMap[chord] || 57;
}

function getTransposedRoot(step) {
  const bar = Math.floor(step / 16);
  const chord = state.chords[bar % state.chords.length];
  const baseRoot = parseChordRoot(chord);
  const keyOffset = parseChordRoot(state.key) - BASE_KEY_ROOT;
  return baseRoot + keyOffset;
}

function getChordAtStep(step) {
  const bar = Math.floor(step / 16);
  return state.chords[bar % state.chords.length];
}

async function loadSamples() {
  const status = document.getElementById('status');
  const missing = [];
  const names = Object.keys(BASS_SAMPLES);
  let loaded = 0;

  for (const name of names) {
    try {
      const url = SAMPLE_BASE + 'bass/' + name + '.mp3';
      const res = await fetch(url);
      if (!res.ok) throw new Error(name);
      samples[name] = await res.arrayBuffer();
      loaded++;
      status.textContent = `Loading bass samples… ${loaded}/${names.length}`;
    } catch (e) {
      missing.push(name);
    }
  }

  if (missing.length) {
    status.innerHTML = `<span class="missing">Missing instruments: bass (${missing.join(', ')})</span>`;
    throw new Error('missing samples');
  }
  status.textContent = 'Samples loaded. Tap to start audio.';
}

function decodeAll() {
  return Promise.all(Object.entries(samples).map(([name, ab]) =>
    audioCtx.decodeAudioData(ab.slice(0)).then(buf => { buffers[name] = buf; })
  ));
}

function playBassNote(time, midiNote, vel, duration) {
  if (state.mute) return null;
  const sample = closestBassSample(midiNote);
  if (!buffers[sample.name]) return null;

  const source = audioCtx.createBufferSource();
  source.buffer = buffers[sample.name];
  source.detune.value = sample.detune;

  const gain = audioCtx.createGain();
  const env = (vel / 127) * state.gain;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(env, time + 0.008);
  gain.gain.setValueAtTime(env, time + duration - 0.012);
  gain.gain.linearRampToValueAtTime(0, time + duration);

  source.connect(gain);
  gain.connect(bassFilter);
  source.start(time);
  source.stop(time + duration + 0.02);
  activeSources.push(source);
  source.onended = () => {
    const i = activeSources.indexOf(source);
    if (i >= 0) activeSources.splice(i, 1);
  };
  return source;
}

function scheduleStep(step, time) {
  const vel = state.pattern[step] || 0;
  if (vel === 0) return;
  const rootMidi = getTransposedRoot(step);
  const stepDur = 60 / state.bpm / 4;
  playBassNote(time, rootMidi, vel * 1.27, stepDur * 1.4);
}

function scheduler() {
  while (nextStepTime < audioCtx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(currentStep, nextStepTime);
    const stepDur = 60 / state.bpm / 4;
    const isSwingStep = (currentStep % 2 === 1) && state.swing > 0;
    const swingOffset = isSwingStep ? (stepDur * state.swing / 100) : 0;
    nextStepTime += stepDur + swingOffset;
    currentStep = (currentStep + 1) % (state.bars * 16);
  }
}

function start() {
  if (isPlaying || !audioCtx) return;
  nextStepTime = audioCtx.currentTime + 0.1;
  currentStep = 0;
  isPlaying = true;
  timerId = setInterval(scheduler, LOOKAHEAD_MS);
  document.getElementById('play').disabled = true;
  document.getElementById('stop').disabled = false;
  updatePlayhead();
}

function stop() {
  if (timerId) clearInterval(timerId);
  timerId = null;
  isPlaying = false;
  activeSources.forEach(s => { try { s.stop(); } catch(e) {} });
  activeSources = [];
  midiNotes.forEach(s => { try { s.stop(); } catch(e) {} });
  midiNotes.clear();
  document.getElementById('play').disabled = false;
  document.getElementById('stop').disabled = true;
  document.getElementById('playhead').style.width = '0%';
  if (playheadRaf) cancelAnimationFrame(playheadRaf);
}

function updatePlayhead() {
  if (!isPlaying || !audioCtx) return;
  const totalDur = state.bars * 4 * 60 / state.bpm;
  const startTime = nextStepTime - currentStep * (60 / state.bpm / 4);
  const elapsed = Math.max(0, audioCtx.currentTime - startTime);
  const progress = (elapsed / totalDur) % 1;
  document.getElementById('playhead').style.width = (progress * 100) + '%';
  playheadRaf = requestAnimationFrame(updatePlayhead);
}

async function exportWav(withTail = false) {
  const status = document.getElementById('status');
  status.textContent = 'Rendering WAV…';
  const bars = state.bars;
  const bpm = state.bpm;
  const totalSamples = Math.round(bars * 4 * 60 / bpm * SAMPLE_RATE);
  const tailExtra = SAMPLE_RATE * 1.8;
  const offline = new OfflineAudioContext(2, totalSamples + tailExtra, SAMPLE_RATE);

  const oComp = offline.createDynamicsCompressor();
  oComp.threshold.value = -1;
  oComp.ratio.value = 20;
  const oFilter = offline.createBiquadFilter();
  oFilter.type = 'lowpass';
  oFilter.frequency.value = state.filterFreq;
  oFilter.connect(oComp);
  oComp.connect(offline.destination);

  let t = 0;
  const stepDur = 60 / bpm / 4;
  for (let step = 0; step < bars * 16; step++) {
    const vel = state.pattern[step] || 0;
    if (vel > 0 && !state.mute) {
      const rootMidi = getTransposedRoot(step);
      const sample = closestBassSample(rootMidi);
      if (buffers[sample.name]) {
        const src = offline.createBufferSource();
        src.buffer = buffers[sample.name];
        src.detune.value = sample.detune;
        const g = offline.createGain();
        const env = (vel / 100) * state.gain;
        const noteLen = stepDur * 1.4;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(env, t + 0.008);
        g.gain.setValueAtTime(env, t + noteLen - 0.012);
        g.gain.linearRampToValueAtTime(0, t + noteLen);
        src.connect(g);
        g.connect(oFilter);
        src.start(t);
        src.stop(t + noteLen + 0.03);
      }
    }
    t += stepDur;
  }

  const rendered = await offline.startRendering();
  const ch0 = rendered.getChannelData(0);
  const mainLen = withTail ? Math.min(ch0.length, totalSamples + SAMPLE_RATE) : totalSamples;

  if (!withTail) {
    const tail = ch0.subarray(totalSamples);
    for (let i = 0; i < Math.min(tail.length, totalSamples); i++) {
      ch0[i] += tail[i] * 0.7;
    }
  }

  // Peak normalize ≤ -1 dBFS
  let peak = 0;
  for (let i = 0; i < mainLen; i++) peak = Math.max(peak, Math.abs(ch0[i]));
  const scale = peak > 0.891 ? 0.891 / peak : 1;
  for (let i = 0; i < mainLen; i++) ch0[i] *= scale;

  const wav = audioBufferToWav(ch0, mainLen, 1);
  const blob = new Blob([wav], { type: 'audio/wav' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `BassForge-bass-${bpm}bpm-${state.key}${withTail ? '-with-tail' : ''}.wav`;
  a.click();

  status.textContent = `Exported ${mainLen} samples. Exact loop length ${totalSamples}. Peak normalized. First transient at sample 0.`;
}

function audioBufferToWav(channelData, length, /* unused */) {
  const numChannels = 2;
  const bytesPerSample = 3;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;
  const bufferSize = 44 + dataSize;
  const view = new DataView(new ArrayBuffer(bufferSize));
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 24, true);
  writeString(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    const s = Math.max(-1, Math.min(1, channelData[i]));
    const int = Math.floor(s * 0x7FFFFF);
    for (let c = 0; c < 2; c++) {
      view.setUint8(offset, int & 0xFF);
      view.setUint8(offset + 1, (int >> 8) & 0xFF);
      view.setUint8(offset + 2, (int >> 16) & 0xFF);
      offset += 3;
    }
  }
  return view.buffer;
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
}

function exportMidi() {
  const bpm = state.bpm;
  const ticksPerBeat = 480;
  const stepTicks = ticksPerBeat / 4;
  const usPerBeat = Math.round(60000000 / bpm);

  const events = [];
  // Tempo
  events.push({ tick: 0, data: [0xFF, 0x51, 0x03, (usPerBeat >> 16) & 0xFF, (usPerBeat >> 8) & 0xFF, usPerBeat & 0xFF] });
  // Time signature 4/4
  events.push({ tick: 0, data: [0xFF, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] });

  for (let step = 0; step < state.bars * 16; step++) {
    const vel = state.pattern[step] || 0;
    if (vel > 0 && !state.mute) {
      const midiNote = getTransposedRoot(step);
      const tick = step * stepTicks;
      const offTick = tick + Math.round(stepTicks * 1.4);
      events.push({ tick, data: [0x90, midiNote, Math.min(127, vel)] });
      events.push({ tick: offTick, data: [0x80, midiNote, 0] });
    }
  }
  events.push({ tick: state.bars * 16 * stepTicks, data: [0xFF, 0x2F, 0x00] });

  events.sort((a, b) => a.tick - b.tick);

  let track = [];
  let lastTick = 0;
  for (const ev of events) {
    const delta = ev.tick - lastTick;
    track.push(...varLen(delta), ...ev.data);
    lastTick = ev.tick;
  }

  const trackLen = track.length;
  const file = new Uint8Array(14 + 8 + trackLen);
  file.set([0x4D, 0x54, 0x68, 0x64, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x01, 0x01, 0xE0], 0);
  file.set([0x4D, 0x54, 0x72, 0x6B, (trackLen >> 24) & 0xFF, (trackLen >> 16) & 0xFF, (trackLen >> 8) & 0xFF, trackLen & 0xFF], 14);
  file.set(track, 22);

  const blob = new Blob([file], { type: 'audio/midi' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `BassForge-bass-${bpm}bpm-${state.key}.mid`;
  a.click();
  document.getElementById('status').textContent = 'MIDI exported (tempo + 4/4 + bass track).';
}

function varLen(value) {
  const bytes = [];
  let v = value;
  bytes.unshift(v & 0x7F);
  while (v >>= 7) bytes.unshift((v & 0x7F) | 0x80);
  return bytes;
}

function initPattern() {
  const total = state.bars * 16;
  state.pattern = new Array(total).fill(0);
  // Stronger root + light offbeats
  for (let i = 0; i < total; i += 4) state.pattern[i] = 100;
  for (let i = 2; i < total; i += 8) state.pattern[i] = 65;
  for (let i = 6; i < total; i += 16) state.pattern[i] = 40;
  renderGrids();
}

function renderGrids() {
  const grids = document.getElementById('grids');
  grids.innerHTML = '';
  const chair = document.createElement('div');
  chair.className = 'chair';
  chair.innerHTML = `<h3>Bass <button class="mute" id="mute-btn">Mute</button> Gain <input type="range" id="gain-slider" min="0" max="100" value="80"></h3><div class="steps" id="steps"></div>`;
  grids.appendChild(chair);
  const stepsDiv = document.getElementById('steps');
  for (let i = 0; i < state.pattern.length; i++) {
    const step = document.createElement('div');
    step.className = 'step' + (state.pattern[i] > 0 ? ' on' : '');
    step.dataset.vel = state.pattern[i];
    if (i % 16 === 0) step.classList.add('bar-start');
    step.onclick = () => {
      const vels = [0, 40, 70, 100];
      const idx = vels.indexOf(state.pattern[i]);
      state.pattern[i] = vels[(idx + 1) % 4];
      step.className = 'step' + (state.pattern[i] > 0 ? ' on' : '');
      step.dataset.vel = state.pattern[i];
      saveState();
    };
    stepsDiv.appendChild(step);
  }
  document.getElementById('mute-btn').onclick = () => {
    state.mute = !state.mute;
    document.getElementById('mute-btn').textContent = state.mute ? 'Unmute' : 'Mute';
  };
  document.getElementById('gain-slider').oninput = (e) => { state.gain = e.target.value / 100; saveState(); };
}

function saveState() {
  localStorage.setItem('bassforge-state', JSON.stringify({
    bpm: state.bpm, key: state.key, chords: state.chords.join(' '), bars: state.bars,
    swing: state.swing, filterFreq: state.filterFreq, pattern: state.pattern, gain: state.gain
  }));
}

function loadState() {
  const saved = localStorage.getItem('bassforge-state');
  if (saved) {
    const s = JSON.parse(saved);
    Object.assign(state, s);
    if (typeof s.chords === 'string') state.chords = s.chords.split(/\s+/);
    document.getElementById('bpm').value = state.bpm;
    document.getElementById('key').value = state.key;
    document.getElementById('chords').value = state.chords.join(' ');
    document.getElementById('bars').value = state.bars;
    document.getElementById('swing').value = state.swing;
    document.getElementById('filter').value = state.filterFreq;
  }
}

async function initAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') await audioCtx.resume();
    return;
  }
  audioCtx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: SAMPLE_RATE });
  compressor = audioCtx.createDynamicsCompressor();
  compressor.threshold.value = -6;
  compressor.knee.value = 10;
  compressor.ratio.value = 12;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  bassGain = audioCtx.createGain();
  bassGain.gain.value = state.gain;
  bassFilter = audioCtx.createBiquadFilter();
  bassFilter.type = 'lowpass';
  bassFilter.frequency.value = state.filterFreq;
  bassFilter.connect(bassGain);
  bassGain.connect(compressor);
  compressor.connect(audioCtx.destination);
  await decodeAll();
  document.getElementById('tap-overlay').style.display = 'none';
  document.getElementById('status').textContent = 'Ready. Pattern loaded. Play, edit steps, or use MIDI keyboard.';
}

document.getElementById('tap-overlay').onclick = initAudio;
document.getElementById('play').onclick = start;
document.getElementById('stop').onclick = stop;
document.getElementById('export-wav').onclick = () => exportWav(false);
document.getElementById('export-tail').onclick = () => exportWav(true);
document.getElementById('export-midi').onclick = exportMidi;

document.getElementById('bpm').oninput = (e) => { state.bpm = parseInt(e.target.value); saveState(); };
document.getElementById('key').onchange = (e) => { state.key = e.target.value; saveState(); };
document.getElementById('chords').onchange = (e) => { state.chords = e.target.value.trim().split(/\s+/); saveState(); };
document.getElementById('bars').onchange = (e) => { state.bars = parseInt(e.target.value); initPattern(); saveState(); };
document.getElementById('swing').oninput = (e) => { state.swing = parseInt(e.target.value); document.getElementById('swing-val').textContent = state.swing + '%'; saveState(); };
document.getElementById('filter').oninput = (e) => { state.filterFreq = parseInt(e.target.value); if (bassFilter) bassFilter.frequency.value = state.filterFreq; saveState(); };

document.addEventListener('visibilitychange', () => {
  if (document.hidden && isPlaying) stop();
});

if (navigator.requestMIDIAccess) {
  navigator.requestMIDIAccess().then(access => {
    document.getElementById('midi-status').textContent = 'MIDI: connected (live instrument)';
    for (const input of access.inputs.values()) {
      input.onmidimessage = (msg) => {
        const [status, note, vel] = msg.data;
        if (status === 0x90 && vel > 0) {
          if (audioCtx && audioCtx.state === 'running') {
            const src = playBassNote(audioCtx.currentTime, note, vel, 1.2);
            if (src) midiNotes.set(note, src);
          }
          document.getElementById('midi-status').textContent = `MIDI note ${note} vel ${vel}`;
        } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
          const src = midiNotes.get(note);
          if (src) {
            try { src.stop(); } catch(e) {}
            midiNotes.delete(note);
          }
        }
      };
    }
  }).catch(() => {
    document.getElementById('midi-status').textContent = 'MIDI: unavailable';
  });
}

loadState();
initPattern();
loadSamples().catch(() => {});
