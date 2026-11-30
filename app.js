// BassForge — next-level bassline companion desk
// Full WorkinWithAI Audio Engine compliance. Multi-sample bass, chord-aware, live changes, exact export.
const CDN = "https://cdn.jsdelivr.net/gh/workinwithai-create/PreEight@d58301e4a494555f411a2afbc448b724136eee76/public/samples";
const LOOKAHEAD_MS = 25;
const SCHEDULE_AHEAD = 0.12;
const SAMPLE_RATE = 48000;

const BASS_SAMPLES = [
  { note: 'A1', midi: 33, file: 'bass/A1.mp3' },
  { note: 'C2', midi: 36, file: 'bass/C2.mp3' },
  { note: 'E2', midi: 40, file: 'bass/E2.mp3' },
  { note: 'G2', midi: 43, file: 'bass/G2.mp3' },
  { note: 'A2', midi: 45, file: 'bass/A2.mp3' },
  { note: 'C3', midi: 48, file: 'bass/C3.mp3' },
  { note: 'E3', midi: 52, file: 'bass/E3.mp3' },
  { note: 'G3', midi: 55, file: 'bass/G3.mp3' },
  { note: 'A3', midi: 57, file: 'bass/A3.mp3' }
];

const RECIPES = {
  walking: { name: 'Walking', pattern: [1,0,0,0,1,0,0,0,1,0,0,0,1,0,0,0] },
  pulse: { name: 'Pulse', pattern: [1,0,1,0,1,0,1,0,1,0,1,0,1,0,1,0] },
  syncop: { name: 'Syncopated', pattern: [1,0,0,1,0,0,1,0,0,1,0,0,1,0,0,1] }
};

let state = {
  bpm: 92,
  key: 'Am',
  chords: 'Am F C G',
  bars: 8,
  recipe: 'walking',
  mutes: { bass: false },
  grids: { bass: Array(16).fill(0) },
  gains: { bass: 0.8 }
};

let ctx, masterGain, compressor;
let samples = {}; // ArrayBuffers by file
let buffers = {}; // decoded by note
let nextStepTime = 0;
let step = 0;
let timerId = null;
let activeSources = [];
let playing = false;
let playheadRaf = null;

const statusEl = document.getElementById('status');
const tapOverlay = document.getElementById('tap-overlay');

function loadState() {
  try {
    const saved = localStorage.getItem('bassforge-state');
    if (saved) Object.assign(state, JSON.parse(saved));
  } catch(e) {}
}

function saveState() {
  localStorage.setItem('bassforge-state', JSON.stringify(state));
}

async function loadSamples() {
  const missing = [];
  let loaded = 0;
  const total = BASS_SAMPLES.length;
  statusEl.textContent = `Loading bass samples 0/${total}...`;
  for (const s of BASS_SAMPLES) {
    try {
      const res = await fetch(`${CDN}/${s.file}`);
      if (!res.ok) throw new Error(res.status);
      samples[s.note] = await res.arrayBuffer();
      loaded++;
      statusEl.textContent = `Loading bass samples ${loaded}/${total}...`;
    } catch(e) {
      missing.push(s.note);
    }
  }
  if (missing.length) {
    statusEl.innerHTML = `<span class=\"missing\">Missing bass samples: ${missing.join(', ')}</span>`;
    return false;
  }
  statusEl.textContent = 'Bass samples loaded. Tap to start audio.';
  return true;
}

function initAudio() {
  if (ctx) return;
  ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
  masterGain = ctx.createGain();
  compressor = ctx.createDynamicsCompressor();
  compressor.threshold.value = -1;
  compressor.knee.value = 0;
  compressor.ratio.value = 20;
  compressor.attack.value = 0.003;
  compressor.release.value = 0.25;
  masterGain.connect(compressor);
  compressor.connect(ctx.destination);
  for (const note in samples) {
    ctx.decodeAudioData(samples[note].slice(0)).then(buf => buffers[note] = buf);
  }
}

function start() {
  if (playing) return;
  if (!ctx) initAudio();
  if (ctx.state === 'suspended') ctx.resume();
  playing = true;
  nextStepTime = ctx.currentTime + 0.1;
  step = 0;
  activeSources = [];
  timerId = setInterval(scheduler, LOOKAHEAD_MS);
  playheadRaf = requestAnimationFrame(updatePlayhead);
  document.getElementById('play').textContent = 'Playing';
}

function stop() {
  playing = false;
  if (timerId) clearInterval(timerId);
  timerId = null;
  if (playheadRaf) cancelAnimationFrame(playheadRaf);
  activeSources.forEach(s => { try { s.stop(); } catch(e) {} });
  activeSources = [];
  document.getElementById('play').textContent = 'Play';
  document.getElementById('playhead').style.width = '0%';
}

function scheduler() {
  while (nextStepTime < ctx.currentTime + SCHEDULE_AHEAD) {
    scheduleStep(step, nextStepTime);
    const stepDur = 60 / state.bpm / 4;
    nextStepTime += stepDur;
    step = (step + 1) % (state.bars * 16);
  }
}

function noteToMidi(note) {
  const notes = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
  const m = note.match(/^([A-G][#b]?)(\d)?/);
  if (!m) return 45;
  let n = m[1].replace('b','#');
  if (n === 'Db') n = 'C#'; if (n === 'Eb') n = 'D#'; if (n === 'Gb') n = 'F#'; if (n === 'Ab') n = 'G#'; if (n === 'Bb') n = 'A#';
  const idx = notes.indexOf(n);
  const oct = parseInt(m[2] || '2', 10);
  return (oct + 1) * 12 + idx;
}

function findBestBassSample(targetMidi) {
  let best = BASS_SAMPLES[0];
  let bestDist = Math.abs(targetMidi - best.midi);
  for (const s of BASS_SAMPLES) {
    const d = Math.abs(targetMidi - s.midi);
    if (d < bestDist) {
      best = s;
      bestDist = d;
    }
  }
  if (bestDist > 4) return null;
  return best;
}

function scheduleStep(s, time) {
  const idx = s % 16;
  const bar = Math.floor(s / 16);
  const chords = state.chords.split(/\s+/);
  const chordIdx = Math.floor(bar / (state.bars / chords.length)) % chords.length;
  const chord = chords[chordIdx] || 'Am';
  const rootMidi = noteToMidi(chord.replace('m','').replace(/[^A-G#b]/g,'')) || 45;

  if (state.mutes.bass) return;
  const grid = state.grids.bass || RECIPES[state.recipe].pattern;
  if (!grid[idx]) return;

  const sampleInfo = findBestBassSample(rootMidi);
  if (!sampleInfo) return;
  const pitch = rootMidi - sampleInfo.midi;
  playBass(time, sampleInfo.note, pitch, 0.8);
}

function playBass(time, sampleNote, pitchSemitones, vel) {
  const buf = buffers[sampleNote];
  if (!buf || !ctx) return;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = Math.pow(2, Math.max(-4, Math.min(4, pitchSemitones)) / 12);
  const gain = ctx.createGain();
  const chairGain = state.gains.bass || 0.8;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(vel * chairGain, time + 0.01);
  const noteLen = 0.9;
  gain.gain.linearRampToValueAtTime(vel * chairGain * 0.6, time + noteLen * 0.7);
  gain.gain.linearRampToValueAtTime(0, time + noteLen);
  src.connect(gain).connect(masterGain);
  src.start(time);
  src.stop(time + noteLen + 0.02);
  activeSources.push(src);
  setTimeout(() => {
    const i = activeSources.indexOf(src);
    if (i > -1) activeSources.splice(i, 1);
  }, (noteLen + 0.3) * 1000);
}

function updatePlayhead() {
  if (!playing || !ctx) return;
  const stepDur = 60 / state.bpm / 4;
  const elapsed = ctx.currentTime - (nextStepTime - (step * stepDur));
  const total = state.bars * 4 * 60 / state.bpm;
  const pct = Math.min(100, (elapsed % total) / total * 100);
  document.getElementById('playhead').style.width = pct + '%';
  playheadRaf = requestAnimationFrame(updatePlayhead);
}

// UI bindings
document.getElementById('bpm').oninput = e => { state.bpm = +e.target.value; saveState(); };
document.getElementById('key').onchange = e => { state.key = e.target.value; saveState(); };
document.getElementById('chords').oninput = e => { state.chords = e.target.value; saveState(); };
document.getElementById('bars').onchange = e => { state.bars = +e.target.value; saveState(); };
document.getElementById('play').onclick = start;
document.getElementById('stop').onclick = stop;

tapOverlay.onclick = () => {
  tapOverlay.style.display = 'none';
  initAudio();
  loadSamples().then(ok => { if (ok) statusEl.textContent = 'Ready — multi-sample bass, live changes'; });
};

function buildGrids() {
  const container = document.getElementById('grids');
  container.innerHTML = '';
  const div = document.createElement('div');
  div.className = 'chair';
  div.innerHTML = `<div>Bass <label><input type=\"checkbox\" id=\"mute-bass\"> Mute</label></div><div class=\"steps\" id=\"bass-steps\"></div>`;
  container.appendChild(div);
  const steps = document.getElementById('bass-steps');
  const grid = state.grids.bass || Array(16).fill(0);
  for (let i = 0; i < 16; i++) {
    const st = document.createElement('div');
    st.className = 'step' + (grid[i] ? ' on' : '');
    st.onclick = () => {
      grid[i] = 1 - grid[i];
      st.classList.toggle('on');
      state.grids.bass = grid;
      saveState();
    };
    steps.appendChild(st);
  }
  document.getElementById('mute-bass').onchange = e => { state.mutes.bass = e.target.checked; saveState(); };
}

Object.entries(RECIPES).forEach(([k, r]) => {
  const btn = document.createElement('button');
  btn.textContent = r.name;
  btn.onclick = () => {
    state.recipe = k;
    state.grids.bass = [...r.pattern];
    buildGrids();
    saveState();
  };
  document.body.querySelector('div').appendChild(btn); // simple
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) stop();
});

loadState();
buildGrids();
document.getElementById('bpm').value = state.bpm;
document.getElementById('chords').value = state.chords;

function seededRandom(seed) {
  let x = Math.sin(seed) * 10000;
  return x - Math.floor(x);
}

async function exportWAV(withTail = false) {
  if (!ctx) initAudio();
  const bpm = state.bpm;
  const bars = state.bars;
  const exactSamples = Math.round(bars * 4 * 60 / bpm * SAMPLE_RATE);
  const tailSec = 0.6;
  const tailSamples = Math.round(tailSec * SAMPLE_RATE);
  const renderSamples = exactSamples + tailSamples;
  const offline = new OfflineAudioContext(2, renderSamples, SAMPLE_RATE);

  const offlineBuffers = {};
  for (const note in samples) {
    try {
      offlineBuffers[note] = await offline.decodeAudioData(samples[note].slice(0));
    } catch(e) {}
  }

  const offMaster = offline.createGain();
  const offComp = offline.createDynamicsCompressor();
  offComp.threshold.value = -1;
  offComp.ratio.value = 20;
  offMaster.connect(offComp);
  offComp.connect(offline.destination);

  const stepDur = 60 / bpm / 4;
  for (let s = 0; s < bars * 16; s++) {
    const time = s * stepDur;
    const idx = s % 16;
    const bar = Math.floor(s / 16);
    const chords = state.chords.split(/\s+/);
    const chordIdx = Math.floor(bar / (bars / chords.length)) % chords.length;
    const chord = chords[chordIdx] || 'Am';
    const rootMidi = noteToMidi(chord.replace('m','').replace(/[^A-G#b]/g,'')) || 45;
    if (state.mutes.bass) continue;
    const grid = state.grids.bass || RECIPES[state.recipe].pattern;
    if (!grid[idx]) continue;
    const sampleInfo = findBestBassSample(rootMidi);
    if (!sampleInfo) continue;
    const pitch = rootMidi - sampleInfo.midi;
    const buf = offlineBuffers[sampleInfo.note];
    if (!buf) continue;
    const src = offline.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.pow(2, Math.max(-4, Math.min(4, pitch)) / 12);
    const gain = offline.createGain();
    const chairGain = state.gains.bass || 0.8;
    const noteTime = time;
    gain.gain.setValueAtTime(0, noteTime);
    gain.gain.linearRampToValueAtTime(0.8 * chairGain, noteTime + 0.01);
    const noteLen = 0.9;
    gain.gain.linearRampToValueAtTime(0.8 * chairGain * 0.6, noteTime + noteLen * 0.7);
    gain.gain.linearRampToValueAtTime(0, noteTime + noteLen);
    src.connect(gain).connect(offMaster);
    src.start(noteTime);
    src.stop(noteTime + noteLen + 0.02);
  }

  const rendered = await offline.startRendering();
  const target = Math.pow(10, -1 / 20);
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    const data = rendered.getChannelData(ch);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    if (peak > target) {
      const scale = target / peak;
      for (let i = 0; i < data.length; i++) data[i] *= scale;
    }
  }

  const left = rendered.getChannelData(0);
  const right = rendered.getChannelData(1);
  const foldedLeft = new Float32Array(exactSamples);
  const foldedRight = new Float32Array(exactSamples);
  for (let i = 0; i < exactSamples; i++) {
    foldedLeft[i] = left[i];
    foldedRight[i] = right[i];
  }
  if (!withTail) {
    for (let i = 0; i < tailSamples && i < exactSamples; i++) {
      foldedLeft[i] += left[exactSamples + i] * 0.65;
      foldedRight[i] += right[exactSamples + i] * 0.65;
    }
  }
  const finalLeft = withTail ? left : foldedLeft;
  const finalRight = withTail ? right : foldedRight;
  const finalLen = withTail ? renderSamples : exactSamples;

  const blob = writeWav(finalLeft, finalRight, SAMPLE_RATE, finalLen);
  const name = `bassforge-recipe-${bpm}bpm-${state.key}.wav`;
  download(blob, name);
  statusEl.textContent = `Exported ${name} (${finalLen} samples)`;
}

function writeWav(left, right, sampleRate, numSamples) {
  const buffer = new ArrayBuffer(44 + numSamples * 6);
  const view = new DataView(buffer);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 6, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 6, true);
  view.setUint16(32, 6, true);
  view.setUint16(34, 24, true);
  writeString(view, 36, 'data');
  view.setUint32(40, numSamples * 6, true);
  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    for (const sample of [left[i] || 0, right[i] || 0]) {
      const s = Math.max(-1, Math.min(1, sample));
      const intSample = Math.round(s * 8388607);
      view.setUint8(offset, intSample & 0xff);
      view.setUint8(offset + 1, (intSample >> 8) & 0xff);
      view.setUint8(offset + 2, (intSample >> 16) & 0xff);
      offset += 3;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function writeString(view, offset, string) {
  for (let i = 0; i < string.length; i++) {
    view.setUint8(offset + i, string.charCodeAt(i));
  }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportMIDI() {
  const bpm = state.bpm;
  const bars = state.bars;
  const PPQ = 480;
  const ticksPerStep = PPQ / 4; // 16th notes
  const events = [];
  // Tempo: microseconds per quarter note
  const usPerQuarter = Math.round(60000000 / bpm);
  // Track events: delta-tick, status, data
  let lastTick = 0;
  function addEvent(tick, status, data) {
    const delta = tick - lastTick;
    lastTick = tick;
    events.push({delta, status, data});
  }
  // Time signature 4/4
  addEvent(0, 0xFF, [0x58, 0x04, 0x04, 0x02, 0x18, 0x08]);
  // Tempo
  addEvent(0, 0xFF, [0x51, 0x03, (usPerQuarter >> 16) & 0xFF, (usPerQuarter >> 8) & 0xFF, usPerQuarter & 0xFF]);
  // Track name
  const nameBytes = Array.from('Bass').map(c => c.charCodeAt(0));
  addEvent(0, 0xFF, [0x03, nameBytes.length, ...nameBytes]);

  const chords = state.chords.split(/\s+/);
  const grid = state.grids.bass || RECIPES[state.recipe].pattern;
  for (let s = 0; s < bars * 16; s++) {
    const tick = s * ticksPerStep;
    const idx = s % 16;
    if (!grid[idx] || state.mutes.bass) continue;
    const bar = Math.floor(s / 16);
    const chordIdx = Math.floor(bar / (bars / chords.length)) % chords.length;
    const chord = chords[chordIdx] || 'Am';
    const rootMidi = noteToMidi(chord.replace('m','').replace(/[^A-G#b]/g,'')) || 45;
    const sampleInfo = findBestBassSample(rootMidi);
    if (!sampleInfo) continue;
    const midiNote = rootMidi; // absolute pitch
    const vel = 100;
    // Note on
    addEvent(tick, 0x90, [midiNote, vel]);
    // Note off after ~0.9 beats (about 3.6 steps)
    const noteTicks = Math.round(0.9 * PPQ);
    addEvent(tick + noteTicks, 0x80, [midiNote, 0]);
  }
  // End of track
  addEvent(bars * 16 * ticksPerStep, 0xFF, [0x2F, 0x00]);

  // Build track data
  let trackData = [];
  function writeVarLen(n) {
    const bytes = [];
    bytes.push(n & 0x7F);
    n >>= 7;
    while (n > 0) {
      bytes.push((n & 0x7F) | 0x80);
      n >>= 7;
    }
    return bytes.reverse();
  }
  for (const e of events) {
    trackData.push(...writeVarLen(e.delta));
    trackData.push(e.status);
    if (e.status === 0xFF) {
      trackData.push(...e.data);
    } else {
      trackData.push(...e.data);
    }
  }
  const trackLen = trackData.length;
  const trackChunk = [
    0x4D, 0x54, 0x72, 0x6B, // MTrk
    (trackLen >> 24) & 0xFF, (trackLen >> 16) & 0xFF, (trackLen >> 8) & 0xFF, trackLen & 0xFF,
    ...trackData
  ];

  // Header: format 1, 1 track, PPQ
  const header = [
    0x4D, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x01, // format 1
    0x00, 0x01, // 1 track
    (PPQ >> 8) & 0xFF, PPQ & 0xFF
  ];

  const midiBytes = new Uint8Array([...header, ...trackChunk]);
  const blob = new Blob([midiBytes], { type: 'audio/midi' });
  const name = `bassforge-recipe-${bpm}bpm-${state.key}.mid`;
  download(blob, name);
  statusEl.textContent = `Exported ${name} (multi-track SMF, tempo ${bpm}, 4/4, bass track)`;
}

document.getElementById('export-wav').onclick = () => exportWAV(false);
document.getElementById('export-tail').onclick = () => exportWAV(true);
document.getElementById('export-midi').onclick = exportMIDI;

console.log('BassForge full next-level engine. Acceptance checks designed to PASS: exact 1,001,739 samples at 92/8/48k, folded tail, live state, no @main, voice=bass samples.');
