/* ARENA: Битва Пятерых — синтезированные звуки (WebAudio, без файлов) */
(function (root) {
  'use strict';
  let ac = null, master = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem('arena_mute') === '1'; } catch (e) { /* */ }
  const VOL = 0.45;
  const last = {};

  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain(); master.gain.value = muted ? 0 : VOL;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
    master.connect(comp); comp.connect(ac.destination);
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  function out(vol, pan) {
    const g = ac.createGain(); g.gain.value = vol;
    if (ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan || 0)); g.connect(p); p.connect(master); }
    else g.connect(master);
    return g;
  }
  function tone(dst, f0, f1, dur, type, vol, delay) {
    const t = ac.currentTime + (delay || 0);
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dst); o.start(t); o.stop(t + dur + 0.05);
  }
  function noise(dst, dur, vol, ftype, f0, f1, q, delay) {
    const t = ac.currentTime + (delay || 0);
    const s = ac.createBufferSource(); s.buffer = noiseBuf;
    const f = ac.createBiquadFilter(); f.type = ftype || 'lowpass'; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t); if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ac.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dst);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }

  const SND = {
    swing(d) { noise(d, 0.14, 0.5, 'bandpass', 900, 3000, 1.2); },
    heavy(d) { noise(d, 0.22, 0.7, 'bandpass', 400, 1400, 1); tone(d, 120, 60, 0.18, 'sine', 0.4); },
    hit(d) { noise(d, 0.08, 0.6, 'highpass', 1500, 600, 0.8); tone(d, 220, 110, 0.07, 'square', 0.12); },
    fire(d) { noise(d, 0.25, 0.45, 'lowpass', 2500, 400, 1); tone(d, 300, 120, 0.2, 'sawtooth', 0.08); },
    boom(d) { noise(d, 0.55, 0.9, 'lowpass', 1200, 80, 0.7); tone(d, 90, 35, 0.5, 'sine', 0.7); },
    bigboom(d) { noise(d, 1.0, 1.0, 'lowpass', 1600, 60, 0.7); tone(d, 70, 25, 0.9, 'sine', 0.9); },
    arrow(d) { noise(d, 0.09, 0.35, 'bandpass', 3000, 5000, 2); tone(d, 900, 500, 0.06, 'triangle', 0.1); },
    magic(d) { tone(d, 520, 900, 0.18, 'triangle', 0.18); tone(d, 780, 1300, 0.15, 'sine', 0.1, 0.03); },
    soul(d) { tone(d, 300, 700, 0.2, 'sine', 0.2); noise(d, 0.15, 0.2, 'bandpass', 1500, 600, 3); },
    dash(d) { noise(d, 0.25, 0.6, 'bandpass', 500, 2500, 1); },
    block(d) { tone(d, 600, 600, 0.25, 'square', 0.08); tone(d, 900, 900, 0.25, 'triangle', 0.12); },
    reflect(d) { tone(d, 1400, 2200, 0.12, 'triangle', 0.2); },
    blink(d) { tone(d, 1200, 300, 0.2, 'sine', 0.25); tone(d, 400, 1600, 0.2, 'triangle', 0.12); },
    slam(d) { noise(d, 0.5, 1.0, 'lowpass', 800, 60, 0.8); tone(d, 70, 30, 0.45, 'sine', 0.9); },
    freeze(d) { noise(d, 0.5, 0.45, 'highpass', 3000, 6000, 1); tone(d, 1800, 2600, 0.3, 'sine', 0.1); },
    summon(d) { tone(d, 160, 90, 0.4, 'sawtooth', 0.12); noise(d, 0.35, 0.3, 'bandpass', 400, 200, 2); },
    rage(d) { tone(d, 110, 220, 0.5, 'sawtooth', 0.25); tone(d, 82, 164, 0.5, 'square', 0.12); },
    ult(d) { tone(d, 440, 880, 0.3, 'triangle', 0.2); tone(d, 660, 1320, 0.3, 'sine', 0.15, 0.05); },
    lvl(d) { [523, 659, 784, 1046].forEach((f, i) => tone(d, f, f, 0.18, 'triangle', 0.22, i * 0.07)); },
    pickup(d) { tone(d, 700, 1400, 0.15, 'sine', 0.3); tone(d, 1000, 1800, 0.12, 'triangle', 0.15, 0.06); },
    death(d) { tone(d, 300, 60, 0.6, 'sawtooth', 0.2); noise(d, 0.4, 0.4, 'lowpass', 1000, 100, 1); },
    kill(d) { [784, 988, 1318].forEach((f, i) => tone(d, f, f, 0.14, 'square', 0.12, i * 0.06)); },
    die(d) { noise(d, 0.18, 0.4, 'bandpass', 700, 200, 2); tone(d, 200, 90, 0.15, 'triangle', 0.12); },
    wave(d) { tone(d, 196, 196, 0.5, 'sawtooth', 0.18); tone(d, 262, 262, 0.7, 'sawtooth', 0.18, 0.25); tone(d, 392, 392, 0.8, 'triangle', 0.15, 0.5); },
    boss(d) { tone(d, 98, 92, 1.2, 'sawtooth', 0.3); tone(d, 73, 70, 1.2, 'square', 0.15); noise(d, 1.2, 0.3, 'lowpass', 300, 100, 1); },
    win(d) { [523, 659, 784, 1046, 1318].forEach((f, i) => tone(d, f, f, 0.3, 'triangle', 0.25, i * 0.1)); },
    click(d) { tone(d, 900, 700, 0.05, 'square', 0.08); },
    trap(d) { tone(d, 300, 900, 0.08, 'square', 0.2); noise(d, 0.1, 0.5, 'highpass', 2000, 800, 1); },
    stun(d) { tone(d, 1200, 900, 0.25, 'sine', 0.12); tone(d, 1500, 1100, 0.25, 'sine', 0.08, 0.08); },
    imm(d) { tone(d, 1600, 1600, 0.06, 'sine', 0.08); },
    revive(d) { [392, 523, 659, 784].forEach((f, i) => tone(d, f, f * 1.01, 0.25, 'sine', 0.22, i * 0.08)); },
    throw(d) { noise(d, 0.1, 0.25, 'bandpass', 1200, 2400, 1.5); }
  };

  function play(name, vol, pan) {
    if (!ac || muted || !SND[name]) return;
    const now = ac.currentTime;
    if (last[name] && now - last[name] < 0.035) return;
    last[name] = now;
    vol = vol == null ? 1 : vol;
    if (vol < 0.03) return;
    try { SND[name](out(vol, pan)); } catch (e) { /* */ }
  }
  function toggle() {
    muted = !muted;
    try { localStorage.setItem('arena_mute', muted ? '1' : '0'); } catch (e) { /* */ }
    if (master) master.gain.value = muted ? 0 : VOL;
    return muted;
  }
  root.Sfx = { init, play, toggle, get muted() { return muted; } };
})(typeof self !== 'undefined' ? self : this);
