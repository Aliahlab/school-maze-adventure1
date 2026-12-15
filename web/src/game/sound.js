// Bunyi Web Audio API (tanpa fail luaran) — disalin daripada prototaip.
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
export const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
export const Sound = {
  ctx: null, muted: lsGet('smaz-muted') === '1',
  init() { try { if (!this.ctx) { const A = window.AudioContext || window.webkitAudioContext; if (A) this.ctx = new A(); } this.ctx && this.ctx.state === 'suspended' && this.ctx.resume(); } catch (e) {} },
  tone(f, at, dur, type = 'sine', vol = .18, f2) {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at;
    o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + .015); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + .05);
  },
  play(n) {
    if (this.muted || !this.ctx) return;
    try {
      if (n === 'correct') [523, 659, 784].forEach((f, i) => this.tone(f, i * .09, .16, 'triangle', .22));
      else if (n === 'wrong') { this.tone(240, 0, .28, 'sawtooth', .14, 130); this.tone(180, .22, .35, 'square', .1, 90); }
      else if (n === 'checkpoint') { this.tone(1047, .32, .7, 'sine', .16); this.tone(1568, .4, .6, 'sine', .1); this.tone(2093, .48, .5, 'sine', .06); }
      else if (n === 'finish') [[392, 0], [523, .14], [659, .28], [784, .42], [659, .6], [784, .72], [1047, .86]].forEach(([f, t], i) => { this.tone(f, t, i === 6 ? .7 : .16, 'triangle', .22); this.tone(f / 2, t, .16, 'square', .05); });
      else if (n === 'beep') this.tone(660, 0, .15, 'square', .1);
      else if (n === 'go') this.tone(990, 0, .4, 'square', .12);
      else if (n === 'blocked') this.tone(300, 0, .12, 'triangle', .1);
    } catch (e) {}
  },
};
