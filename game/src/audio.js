// audio.js — WebAudio-synthesised sound: blades, bows, fire, bells.
let ctx = null, master = null, muted = false;
export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}
export const isMuted = () => muted;
export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = muted ? 0 : 0.5; master.connect(ctx.destination);
  } catch (e) { ctx = null; }
}
function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur, vol = 0.2, freq = 1200, delay = 0) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 0.8;
  const g = ctx.createGain(); g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master); src.start(t);
}
export const sfx = {
  select() { tone(660, 0.07, 'triangle', 0.12); },
  move() { noise(0.12, 0.08, 500); },
  swing() { noise(0.16, 0.22, 2400); },
  hit() { noise(0.14, 0.3, 700); tone(140, 0.16, 'square', 0.12, 70); },
  crit() { noise(0.22, 0.35, 3000); tone(880, 0.25, 'sawtooth', 0.12, 220); },
  miss() { noise(0.18, 0.12, 3200); },
  bow() { tone(300, 0.14, 'triangle', 0.15, 900); noise(0.1, 0.08, 4000); },
  fire() { noise(0.45, 0.3, 600); tone(90, 0.4, 'sawtooth', 0.1, 45); },
  heal() { [523, 659, 784].forEach((f, i) => tone(f, 0.3, 'sine', 0.14, null, i * 0.09)); },
  death() { tone(220, 0.5, 'triangle', 0.2, 55); noise(0.4, 0.15, 400); },
  turn() { tone(392, 0.18, 'triangle', 0.16); tone(523, 0.24, 'triangle', 0.16, null, 0.12); },
  enemyTurn() { tone(196, 0.25, 'triangle', 0.18); tone(147, 0.35, 'triangle', 0.18, null, 0.14); },
  levelup() { [440, 554, 659, 880].forEach((f, i) => tone(f, 0.28, 'triangle', 0.15, null, i * 0.08)); },
  victory() { [392, 523, 659, 784, 1046].forEach((f, i) => tone(f, 0.45, 'triangle', 0.17, null, i * 0.13)); },
  defeat() { [330, 262, 196, 131].forEach((f, i) => tone(f, 0.55, 'triangle', 0.17, null, i * 0.18)); },
  slam() { noise(0.6, 0.45, 220); tone(60, 0.6, 'sine', 0.4, 30); },
  warn() { tone(98, 0.5, 'sawtooth', 0.14, 92); },
};
