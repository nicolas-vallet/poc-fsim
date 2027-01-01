// Sound, synthesised: a flat-four engine is a pulse train, two per turn, heard through a cabin.
import { clamp, smooth } from './geo.js';
const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..' };
/** Times in seconds at which the tone of an identifier goes on and off, and its length */
export function keying(id, dot = 0.12) { const on = []; let t = 0; for (const c of id) { for (const s of MORSE[c] ?? '') { const l = s === '-' ? 3 * dot : dot; on.push([t, t + l]); t += l + dot; } t += 2 * dot; } return { on, length: t }; }

export class Sound {
  start() {
    if (this.c) { this.c.resume(); return; } const C = window.AudioContext ?? window.webkitAudioContext; if (!C) return; const c = this.c = new C(); this.out = c.createGain(); this.out.gain.value = 0; const cmp = c.createDynamicsCompressor(); this.out.connect(cmp).connect(c.destination);
    const nb = c.createBuffer(1, c.sampleRate * 3, c.sampleRate), d = nb.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.35 + b * 3; }
    const noise = (type, f, q) => { const s = c.createBufferSource(); s.buffer = nb; s.loop = true; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = c.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(this.out); s.start(0, Math.random() * 2); return { g: g.gain, f: fl.frequency, s }; };
    // one turn of the crankshaft, slightly uneven between cylinders
    const re = new Float32Array(40), im = new Float32Array(40); for (let n = 1; n < 40; n++) { const fire = n % 4 === 0 ? 1 : n % 2 === 0 ? 0.34 : 0.13; im[n] = fire / Math.pow(n, 0.62); re[n] = fire * 0.4 / n; } const o = this.eng = c.createOscillator(); o.setPeriodicWave(c.createPeriodicWave(re, im)); this.eg = c.createGain(); this.eg.gain.value = 0; this.ef = c.createBiquadFilter(); this.ef.type = 'lowpass'; this.ef.Q.value = 0.8; o.connect(this.ef).connect(this.eg).connect(this.out); o.start();
    this.exh = noise('bandpass', 180, 0.8); this.wind = noise('bandpass', 700, 0.5); this.roll = noise('lowpass', 120, 1); this.rain = noise('highpass', 2500, 0.3); this.buf = noise('lowpass', 45, 2);
    const h = c.createOscillator(); h.type = 'sawtooth'; h.frequency.value = 610; const hf = c.createBiquadFilter(); hf.type = 'bandpass'; hf.frequency.value = 1500; hf.Q.value = 2; this.horn = c.createGain(); this.horn.gain.value = 0; h.connect(hf).connect(this.horn).connect(this.out); h.start(); const m = c.createOscillator(); m.type = 'sawtooth'; m.frequency.value = 190; this.motor = c.createGain(); this.motor.gain.value = 0; const mf = c.createBiquadFilter(); mf.type = 'bandpass'; mf.frequency.value = 800; m.connect(mf).connect(this.motor).connect(this.out); m.start(); this.noise = nb;
  }
  hit(level, f = 900) { const c = this.c; if (!c) return; const s = c.createBufferSource(); s.buffer = this.noise; const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = f; b.Q.value = 1.2; const g = c.createGain(); g.gain.setValueAtTime(level, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.28); s.connect(b).connect(g).connect(this.out); s.start(0, Math.random() * 2, 0.35); }
  /** Tones of the autopilot: 'off' when it lets go, 'alt' near or away from the selected altitude */
  tone(kind) { const c = this.c; if (!c) return; const o = c.createOscillator(), g = c.createGain(), t = c.currentTime; o.type = 'triangle'; o.frequency.value = kind === 'off' ? 880 : 1400; g.gain.value = 0; for (let i = 0, n = kind === 'off' ? 8 : 5, d = kind === 'off' ? 0.25 : 0.18; i < n; i++) { g.gain.setTargetAtTime(0.09, t + i * d, 0.005); g.gain.setTargetAtTime(0, t + (i + 0.6) * d, 0.005); } o.connect(g).connect(this.out); o.start(); o.stop(t + 2.3); }
  click() { this.hit(0.12, 2600); }
  /** Identifiers of the stations listened to, and the marker tones. ids: { nav1, nav2, adf, dme } */
  radio(ids, listen, marker, power) {
    const c = this.c, t = c.currentTime, set = (k, hz) => { const v = (this.tones ??= {})[k]; if (v) return v; const o = c.createOscillator(), g = c.createGain(); o.frequency.value = hz; g.gain.value = 0; o.connect(g).connect(this.out); o.start(); return (this.tones[k] = { g: g.gain, next: 0, id: null }); };
    const key = (v, list, level) => { for (const [a, b] of list) { v.g.setTargetAtTime(level, a, 0.004); v.g.setTargetAtTime(0, b, 0.004); } };
    for (const [k, hz, every] of [['nav1', 1020, 7.5], ['nav2', 1020, 7.5], ['adf', 1020, 8], ['dme', 1350, 15]]) {
      const id = power && listen[k] && ids[k] || null, v = set(k, hz); if (v.id !== id) { v.g.cancelScheduledValues(t); v.g.setTargetAtTime(0, t, 0.005); v.id = id; v.next = t + 0.4; }
      if (id && t >= v.next) { const m = keying(id), a = t + 0.05; key(v, m.on.map(([x, y]) => [a + x, a + y]), 0.05); v.next = a + Math.max(every, m.length + 2); }
    }
    for (const [k, hz, beat] of [['O', 400, [[0, 0.38]]], ['M', 1300, [[0, 0.1], [0.2, 0.5]]], ['I', 3000, [[0, 0.08]]]]) {
      const on = marker === k, v = set('mk' + k, hz), len = { O: 0.5, M: 0.6, I: 0.16 }[k]; if (v.id !== on) { v.id = on; v.next = t; v.g.cancelScheduledValues(t); v.g.setTargetAtTime(0, t, 0.005); }
      if (on && t >= v.next - 0.1) { const a = Math.max(t, v.next); key(v, beat.map(([x, y]) => [a + x, a + y]), 0.07); v.next = a + len; }
    }
  }
  update(s, x) {
    const c = this.c; if (!c) return; const t = c.currentTime, set = (p, v, k = 0.06) => p.setTargetAtTime(v, t, k); set(this.out.gain, x.paused ? 0 : x.volume, 0.12); const n = s.rpm / 2700, ext = x.external ? 1 : 0;
    set(this.eng.frequency, Math.max(1, s.rpm / 120), 0.04); set(this.ef.frequency, 170 + 900 * n * (0.35 + 0.65 * x.throttle) + ext * 1400); set(this.eg.gain, s.rpm > 60 ? 0.16 + 0.34 * n * (0.4 + 0.6 * x.throttle) : 0); set(this.exh.g, 0.05 * n + 0.22 * n * x.throttle); set(this.exh.f, 90 + 190 * n);
    const q = (s.kias / 120) ** 2; set(this.wind.g, Math.min(0.5, 0.17 * q * (1 + Math.abs(s.beta) * 0.05) + s.flaps / 30 * 0.10 * q)); set(this.wind.f, 380 + 7 * s.kias); set(this.roll.g, s.ground ? Math.min(0.9, s.gs / 45) * 0.8 : 0); set(this.roll.f, 60 + s.gs * 2.5); set(this.rain.g, x.rain * 0.09);
    if (x.radio) this.radio(...x.radio);
    const a = s.kias > 25 && !s.ground ? smooth(11.2, 13.5, s.alpha + s.flaps * 0.03) : 0; set(this.horn.gain, a * 0.10, 0.03); set(this.buf.g, smooth(14.5, 17, s.alpha) * (s.kias > 30 ? 1.1 : 0)); set(this.motor.gain, Math.abs(s.flaps - x.flaps) > 0.3 ? 0.05 : 0, 0.02); this.stall = a;
  }
}
