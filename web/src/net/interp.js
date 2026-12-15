// Interpolasi posisi pemain lain. Server menghantar posisi + "umur" (ms); kita lukis
// pada masa (sekarang - DELAY) supaya pergerakan licin walaupun data tiba setiap 0.3–0.5 s.
export class Interp {
  constructor() { this.buf = []; this.anim = 0; }
  push(t, x, y, dir, moving, gapMs) {
    const last = this.buf[this.buf.length - 1];
    if (last && t <= last.t + 1) { last.dir = dir; last.moving = moving && last.moving; return; }
    if (last && (last.x !== x || last.y !== y) && t - last.t > gapMs * 1.5) {
      // pemain baru mula bergerak selepas lama diam: elak "meluncur" perlahan selama beberapa saat
      this.buf.push({ t: t - gapMs, x: last.x, y: last.y, dir: last.dir, moving: true });
    }
    this.buf.push({ t, x, y, dir, moving });
    if (this.buf.length > 12) this.buf.splice(0, this.buf.length - 12);
  }
  snap(t, x, y) { this.buf = [{ t, x, y, dir: 'down', moving: false }]; }
  sample(t, dt) {
    const b = this.buf; if (!b.length) return null;
    let out;
    if (t <= b[0].t) out = { ...b[0], moving: false };
    else if (t >= b[b.length - 1].t) out = { ...b[b.length - 1], moving: false };
    else {
      let i = 1; while (b[i].t < t) i++;
      const a = b[i - 1], c = b[i], f = (t - a.t) / (c.t - a.t);
      const moved = a.x !== c.x || a.y !== c.y;
      out = { x: a.x + (c.x - a.x) * f, y: a.y + (c.y - a.y) * f, moving: moved,
        dir: moved ? (Math.abs(c.x - a.x) > Math.abs(c.y - a.y) ? (c.x > a.x ? 'right' : 'left') : (c.y > a.y ? 'down' : 'up')) : c.dir };
    }
    if (out.moving) this.anim += dt * 12;
    out.anim = this.anim; return out;
  }
}
export const DIRS = ['down', 'up', 'left', 'right'];
