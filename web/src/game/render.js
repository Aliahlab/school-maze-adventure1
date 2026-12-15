// Lukisan dunia (canvas). HANYA visual: peta, collision dan logik permainan kekal dalam map.js / net/*.
// Prestasi: semua elemen statik (tanah, blok dinding, pokok, bangunan, avatar, label, lencana checkpoint)
// dilukis SEKALI ke kanvas kecil (cache) dan kemudian disalin dengan drawImage setiap bingkai.
import { T, W, H, WORLD_W, WORLD_H, K, BUILDINGS, FIELD_C, POND_C, START, FINISH, CP_TILES, tileAt } from './map.js';
import { drawAvatar, shade, AVATARS } from './avatars.js';

// Semua cache dilukis pada skala PERANTI semasa (KD = skala kamera × DPR) supaya setiap bingkai
// hanya menyalin piksel 1:1 (tiada penskalaan bilinear — itulah kos terbesar pada telefon).
let KD = 1.5;
const mk = (w, h, ss = KD) => { const cv = document.createElement('canvas'); cv.width = Math.ceil(w * ss); cv.height = Math.ceil(h * ss); const c = cv.getContext('2d'); c.scale(ss, ss); cv.w = w; cv.h = h; return [cv, c]; };
function hash(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function rr(c, x, y, w, h, r) { r = Math.min(r, w / 2, h / 2); c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
/** Segi empat dengan jejari berbeza bagi setiap bucu [kiri-atas, kanan-atas, kanan-bawah, kiri-bawah]. */
function rr4(c, x, y, w, h, [a, b, d, e]) { c.beginPath(); c.moveTo(x + a, y); c.lineTo(x + w - b, y); b ? c.arcTo(x + w, y, x + w, y + b, b) : c.lineTo(x + w, y); c.lineTo(x + w, y + h - d); d ? c.arcTo(x + w, y + h, x + w - d, y + h, d) : c.lineTo(x + w, y + h); c.lineTo(x + e, y + h); e ? c.arcTo(x, y + h, x, y + h - e, e) : c.lineTo(x, y + h); c.lineTo(x, y + a); a ? c.arcTo(x, y, x + a, y, a) : c.lineTo(x, y); c.closePath(); }

// ---------------------------------------------------------------- avatar & label
const SPR_W = 44, SPR_H = 76, OX = 22, OY = 66, FRAMES = 8, sprites = new Map(), labels = new Map();
function sprite(av, dir, frame) {
  const k = av * 100 + (dir === 'up' ? 10 : dir === 'left' ? 20 : dir === 'right' ? 30 : 0) + frame + 1; let cv = sprites.get(k);
  if (!cv) { let c; [cv, c] = mk(SPR_W, SPR_H); drawAvatar(c, av, OX, OY, 1, dir, frame < 0 ? 0 : (frame + .5) * Math.PI * 2 / FRAMES, frame >= 0); sprites.set(k, cv); }
  return cv;
}
function drawAvatarFast(c, p, t) {
  const f = p.moving ? Math.floor((((p.anim || 0) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2) * FRAMES) % FRAMES : -1;
  const idle = f < 0 ? Math.sin(t * 2.2 + (p.av || 0)) * .7 : 0;     // "bernafas" ringan ketika diam
  blit(sprite(p.av, p.dir || 'down', f), p.x - OX, p.y + 10 - OY + idle);
}
function label(text, style, fs) {
  const k = style + fs + text; let cv = labels.get(k);
  if (!cv) {
    const m = document.createElement('canvas').getContext('2d'); m.font = `800 ${fs}px Nunito,sans-serif`;
    const w = Math.ceil(m.measureText(text).width + 14), h = fs + 8; let c; [cv, c] = mk(w, h + 2);
    c.fillStyle = 'rgba(0,0,0,.25)'; rr(c, 0, 2, w, h, h / 2); c.fill();
    c.fillStyle = style === 'me' ? '#ffd23f' : style === 'off' ? 'rgba(110,116,128,.9)' : 'rgba(22,33,58,.86)'; rr(c, 0, 0, w, h, h / 2); c.fill();
    if (style === 'me') { c.strokeStyle = '#fff'; c.lineWidth = 1.5; rr(c, .75, .75, w - 1.5, h - 1.5, h / 2); c.stroke(); }
    c.fillStyle = style === 'me' ? '#16213a' : '#fff'; c.font = `800 ${fs}px Nunito,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(text, w / 2, h / 2 + .5);
    if (labels.size > 400) labels.clear();
    labels.set(k, cv);
  }
  return cv;
}

// ---------------------------------------------------------------- blok dinding (pagar hidup), pokok, pagar, jaring
const HH = 14, PADY = HH + 4;   // ketinggian blok pseudo-3D
const WL = new Set([K.HEDGE, K.TREE, K.FLOWER, K.WALL]);
const FENCES = new Set([K.FENCE]), NETS = new Set([K.NET]);
const maskOf = (x, y, set) => (set.has(tileAt(x, y - 1)) ? 1 : 0) | (set.has(tileAt(x + 1, y)) ? 2 : 0) | (set.has(tileAt(x, y + 1)) ? 4 : 0) | (set.has(tileAt(x - 1, y)) ? 8 : 0);
const tileSpr = new Map();
const FLOWER_COLS = ['#ff5fa2', '#ffd23f', '#ffffff', '#ff8c1a', '#b57edc', '#ff4d5e'];

function blockSprite(type, mask, v) {
  const key = type * 1000 + mask * 10 + v; let cv = tileSpr.get(key); if (cv) return cv;
  let c; [cv, c] = mk(T, T + PADY);
  const U = mask & 1, R = mask & 2, D = mask & 4, L = mask & 8, Y = PADY;
  const x0 = L ? 0 : 1.5, x1 = R ? T : T - 1.5, r = 10;
  const top = type === K.TREE ? '#3f9e45' : '#4fb548', lite = type === K.TREE ? '#5bb85a' : '#6fd162', dark = '#3c9a3a';
  // muka hadapan (hanya jika tiada blok di bawah)
  if (!D) {
    c.fillStyle = '#2e7a31'; rr4(c, x0, Y + T - HH - 4, x1 - x0, HH + 4, [0, 0, R ? 0 : 7, L ? 0 : 7]); c.fill();
    c.fillStyle = '#24622a'; c.fillRect(x0 + (L ? 0 : 3), Y + T - 4, x1 - x0 - (L ? 0 : 3) - (R ? 0 : 3), 4);
    c.fillStyle = '#3a8c3b'; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(x0 + 5 + i * 10 + hash(i, v) * 3, Y + T - HH + 2, 4, 0, Math.PI); c.fill(); }
  }
  // muka atas
  const ty = Y - HH + (U ? 0 : 1.5), th = Y + T - HH - ty;
  const rad = [!U && !L ? r : 0, !U && !R ? r : 0, !D && !R ? r : 0, !D && !L ? r : 0];
  c.fillStyle = top; rr4(c, x0, ty, x1 - x0, th, rad); c.fill();
  c.save(); rr4(c, x0, ty, x1 - x0, th, rad); c.clip();
  c.fillStyle = dark; for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(hash(i + v * 7, 3) * T, ty + hash(5, i + v * 7) * th, 5 + hash(i, v) * 3, 0, 6.29); c.fill(); }
  c.fillStyle = lite; for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(4 + hash(i + v * 5, 11) * (T - 8), ty + 4 + hash(13, i + v * 5) * (th - 8), 4 + hash(v, i) * 2.5, 0, 6.29); c.fill(); }
  if (type === K.FLOWER) for (let i = 0; i < 7; i++) {
    const fx = 6 + hash(i + v * 9, 21) * (T - 12), fy = ty + 6 + hash(23, i + v * 9) * (th - 12);
    c.fillStyle = FLOWER_COLS[Math.floor(hash(i, v + 31) * FLOWER_COLS.length)];
    for (let p = 0; p < 5; p++) { const a = p * 1.2566; c.beginPath(); c.arc(fx + Math.cos(a) * 2.6, fy + Math.sin(a) * 2.6, 2.3, 0, 6.29); c.fill(); }
    c.fillStyle = '#ffe066'; c.beginPath(); c.arc(fx, fy, 1.6, 0, 6.29); c.fill();
  }
  c.restore();
  if (!U) { c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 2; c.beginPath(); c.moveTo(x0 + (L ? 0 : r), ty + 1.5); c.lineTo(x1 - (R ? 0 : r), ty + 1.5); c.stroke(); }
  tileSpr.set(key, cv); return cv;
}
function treeSprite(v) {
  const key = 'tree' + v; let cv = tileSpr.get(key); if (cv) return cv;
  let c; [cv, c] = mk(64, 70);
  c.fillStyle = 'rgba(0,0,0,.18)'; c.beginPath(); c.ellipse(34, 52, 22, 9, 0, 0, 6.29); c.fill();
  c.fillStyle = '#7b4a26'; c.fillRect(29, 38, 7, 16);
  const g = ['#237a2c', '#1f6f35', '#2c7f26'][v], m = ['#34a03a', '#2f9447', '#3da834'][v], l = ['#5ccf55', '#58c46c', '#7fd84c'][v];
  c.fillStyle = g; c.beginPath(); c.arc(32, 34, 21, 0, 6.29); c.fill();
  c.fillStyle = m; c.beginPath(); c.arc(28, 29, 17, 0, 6.29); c.arc(39, 33, 12, 0, 6.29); c.fill();
  c.fillStyle = l; c.beginPath(); c.arc(23, 22, 7, 0, 6.29); c.arc(35, 19, 4.5, 0, 6.29); c.fill();
  c.strokeStyle = 'rgba(10,50,20,.35)'; c.lineWidth = 1.2; c.beginPath(); c.arc(32, 34, 21, 0, 6.29); c.stroke();
  if (v === 1) { c.fillStyle = '#ff4d5e'; for (const [x, y] of [[38, 36], [24, 38], [31, 27], [42, 26]]) { c.beginPath(); c.arc(x, y, 2.8, 0, 6.29); c.fill(); } }
  if (v === 2) { c.fillStyle = '#ffb3d1'; for (const [x, y] of [[36, 37], [22, 33], [30, 24], [43, 30], [27, 41]]) { c.beginPath(); c.arc(x, y, 2.4, 0, 6.29); c.fill(); } }
  tileSpr.set(key, cv); return cv;
}
function fenceSprite(mask) {
  const key = 'fence' + mask; let cv = tileSpr.get(key); if (cv) return cv;
  let c; [cv, c] = mk(T, T + PADY); const Y = PADY, wood = '#a8723f', dk = '#7a4f2a', lt = '#c99360';
  const horiz = (mask & 10) !== 0, vert = (mask & 5) !== 0;
  if (horiz) {
    c.fillStyle = 'rgba(0,0,0,.15)'; c.fillRect(0, Y + T / 2 + 6, T, 4);
    for (const ry of [Y + T / 2 - 14, Y + T / 2 - 5]) { c.fillStyle = wood; c.fillRect(0, ry, T, 5); c.fillStyle = lt; c.fillRect(0, ry, T, 1.5); }
    for (const px of [5, 25]) { c.fillStyle = dk; rr(c, px, Y + T / 2 - 20, 8, 28, 2); c.fill(); c.fillStyle = lt; c.fillRect(px, Y + T / 2 - 20, 8, 3); }
  }
  if (vert || !horiz) {
    c.fillStyle = 'rgba(0,0,0,.15)'; c.fillRect(T / 2 + 4, 0 + Y - 6, 4, T + 6);
    c.fillStyle = wood; c.fillRect(T / 2 - 5, Y - 10, 4, T + 10); c.fillRect(T / 2 + 1, Y - 10, 4, T + 10);
    c.fillStyle = lt; c.fillRect(T / 2 - 5, Y - 10, 1.5, T + 10); c.fillRect(T / 2 + 1, Y - 10, 1.5, T + 10);
    for (const py of [Y - 6, Y + T / 2 - 6]) { c.fillStyle = dk; rr(c, T / 2 - 6, py, 12, 12, 2); c.fill(); c.fillStyle = lt; c.fillRect(T / 2 - 6, py, 12, 3); }
  }
  tileSpr.set(key, cv); return cv;
}
function netSprite(mask) {
  const key = 'net' + mask; let cv = tileSpr.get(key); if (cv) return cv;
  let c; [cv, c] = mk(T, T + PADY); const Y = PADY;
  const horiz = (mask & 10) !== 0 || !(mask & 5);
  c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1;
  if (horiz) {
    c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(0, Y + T / 2 - 16, T, 16);
    for (let i = 0; i <= T; i += 5) { c.beginPath(); c.moveTo(i, Y + T / 2 - 16); c.lineTo(i, Y + T / 2); c.stroke(); }
    for (let j = 0; j <= 16; j += 5) { c.beginPath(); c.moveTo(0, Y + T / 2 - 16 + j); c.lineTo(T, Y + T / 2 - 16 + j); c.stroke(); }
    c.fillStyle = '#f8fafc'; c.fillRect(0, Y + T / 2 - 18, T, 3); c.fillStyle = '#94a3b8'; c.fillRect(1, Y + T / 2 - 20, 4, 22);
  } else {
    c.fillStyle = 'rgba(255,255,255,.22)'; c.fillRect(T / 2 - 3, Y - 16, 6, T + 16);
    for (let j = -16; j <= T; j += 5) { c.beginPath(); c.moveTo(T / 2 - 3, Y + j); c.lineTo(T / 2 + 3, Y + j); c.stroke(); }
    c.fillStyle = '#f8fafc'; c.fillRect(T / 2 - 1, Y - 18, 2, T + 18); c.fillStyle = '#94a3b8'; c.fillRect(T / 2 - 2, Y - 20, 4, 24);
  }
  tileSpr.set(key, cv); return cv;
}
// Pra-kira sprite bagi setiap tile (peta statik).
const TILE_DRAW = new Array(W * H).fill(null);
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const t = tileAt(x, y), v = Math.floor(hash(x, y) * 3);
  if (WL.has(t)) TILE_DRAW[y * W + x] = { k: 'b', t, m: maskOf(x, y, WL), v, tree: t === K.TREE };
  else if (t === K.FENCE) TILE_DRAW[y * W + x] = { k: 'f', m: maskOf(x, y, FENCES) };
  else if (t === K.NET) TILE_DRAW[y * W + x] = { k: 'n', m: maskOf(x, y, NETS) };
}
function tileImage(d) { return d.k === 'b' ? blockSprite(d.t, d.m, d.v) : d.k === 'f' ? fenceSprite(d.m) : netSprite(d.m); }

// ---------------------------------------------------------------- bangunan
const bspr = new Map();
function buildingSprite(b) {
  let cv = bspr.get(b.name); if (cv) return cv;
  const w = (b.x1 - b.x0 + 1) * T, d = (b.y1 - b.y0 + 1) * T, h = b.h, PX = 12, PT = h + 34;
  let c; [cv, c] = mk(w + PX * 2, d + PT + 14); cv.ox = PX; cv.oy = PT;
  c.translate(PX, PT); // (0,0) = bucu kiri-atas tapak bangunan
  c.fillStyle = 'rgba(0,0,0,.22)'; rr(c, 6, d - 2, w + 2, 12, 6); c.fill();
  // dinding hadapan
  const fy = d - h, wall = b.wall;
  const gw = c.createLinearGradient(0, fy, 0, d); gw.addColorStop(0, wall); gw.addColorStop(1, shade(wall, -.1));
  c.fillStyle = gw; c.fillRect(0, fy, w, h);
  c.fillStyle = 'rgba(0,0,0,.05)'; for (let yy = fy + 10; yy < d - 10; yy += 9) c.fillRect(0, yy, w, 1.2);
  c.fillStyle = shade(wall, -.22); c.fillRect(0, d - 9, w, 9); c.fillStyle = shade(wall, -.32); c.fillRect(0, d - 2, w, 2);
  // tingkap
  const nwin = Math.floor(w / 48);
  for (let i = 0; i < nwin; i++) {
    const wx = 14 + i * (w - 28) / nwin + ((w - 28) / nwin - 26) / 2; if (Math.abs(wx + 13 - w / 2) < 28) continue;
    const wy = fy + 20;
    c.fillStyle = '#ffffff'; rr(c, wx - 3, wy - 3, 32, 28, 4); c.fill();
    const gg = c.createLinearGradient(wx, wy, wx + 26, wy + 22); gg.addColorStop(0, '#9fdcff'); gg.addColorStop(1, '#4aa8f0');
    c.fillStyle = gg; c.fillRect(wx, wy, 26, 22);
    c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.moveTo(wx + 3, wy + 19); c.lineTo(wx + 13, wy + 3); c.lineTo(wx + 18, wy + 3); c.lineTo(wx + 8, wy + 19); c.fill();
    c.fillStyle = '#ffffff'; c.fillRect(wx + 12, wy, 2, 22); c.fillRect(wx, wy + 10, 26, 2);
    c.fillStyle = shade(wall, -.3); c.fillRect(wx - 4, wy + 25, 34, 3);
  }
  if (b.name === 'KANTIN') { // kanopi berjalur
    for (let x = 0; x < w; x += 16) { c.fillStyle = (x / 16) % 2 ? '#ffffff' : '#e8414f'; c.beginPath(); c.moveTo(x, fy + 2); c.lineTo(x + 16, fy + 2); c.lineTo(x + 16, fy + 12); c.arc(x + 8, fy + 12, 8, 0, Math.PI); c.closePath(); c.fill(); }
  }
  // pintu
  const dx = w / 2 - 17, dy = d - 40;
  c.fillStyle = '#ffffff'; rr(c, dx - 4, dy - 4, 42, 44, 5); c.fill();
  c.fillStyle = shade(b.roof, -.35); c.fillRect(dx, dy, 34, 36); c.fillStyle = shade(b.roof, -.2); c.fillRect(dx + 2, dy + 2, 14, 32); c.fillRect(dx + 18, dy + 2, 14, 32);
  c.fillStyle = '#ffd23f'; c.fillRect(dx + 13, dy + 18, 2.5, 4); c.fillRect(dx + 19, dy + 18, 2.5, 4);
  c.fillStyle = '#cbd5e1'; c.fillRect(dx - 8, d - 3, 50, 5);
  // bumbung
  const ry = -h, rh = d;
  c.fillStyle = shade(b.roof, -.25); rr(c, -6, ry + 4, w + 12, rh, 6); c.fill();
  const gr = c.createLinearGradient(0, ry, 0, ry + rh); gr.addColorStop(0, shade(b.roof, .12)); gr.addColorStop(1, shade(b.roof, -.08));
  c.fillStyle = gr; rr(c, -6, ry, w + 12, rh - 2, 6); c.fill();
  c.fillStyle = shade(b.roof, -.12); for (let yy = ry + 12; yy < ry + rh - 8; yy += 12) c.fillRect(-4, yy, w + 8, 2.5);
  c.fillStyle = shade(b.roof, .3); c.fillRect(-4, ry + 3, w + 8, 3);
  c.fillStyle = 'rgba(255,255,255,.2)'; for (let xx = 14; xx < w; xx += 40) c.fillRect(xx, ry + 6, 2, rh - 14);
  // tiang bendera (bangunan utama)
  if (b.name === 'BANGUNAN SEKOLAH') {
    const px = w - 28; c.fillStyle = '#e5e7eb'; c.fillRect(px, ry - 30, 3, 40);
    c.fillStyle = '#ffd23f'; c.beginPath(); c.moveTo(px + 3, ry - 30); c.lineTo(px + 24, ry - 24); c.lineTo(px + 3, ry - 18); c.fill();
    c.fillStyle = '#e8414f'; c.beginPath(); c.arc(px + 1.5, ry - 31, 2.5, 0, 6.29); c.fill();
  }
  // papan tanda
  c.font = '700 15px Fredoka,sans-serif'; const tw = c.measureText(b.name).width + 24;
  c.fillStyle = 'rgba(0,0,0,.25)'; rr(c, w / 2 - tw / 2, ry + rh - 26, tw, 24, 8); c.fill();
  c.fillStyle = '#16213a'; rr(c, w / 2 - tw / 2, ry + rh - 29, tw, 24, 8); c.fill();
  c.strokeStyle = '#ffd23f'; c.lineWidth = 2; rr(c, w / 2 - tw / 2 + 1, ry + rh - 28, tw - 2, 22, 7); c.stroke();
  c.fillStyle = '#fff'; c.textAlign = 'center'; c.fillText(b.name, w / 2, ry + rh - 12);
  bspr.set(b.name, cv); return cv;
}

// ---------------------------------------------------------------- checkpoint (cahaya)
const fx = new Map();
function fxSprite(key, w, h, draw) { let cv = fx.get(key); if (!cv) { let c; [cv, c] = mk(w, h); draw(c, w, h); fx.set(key, cv); } return cv; }
const glowSpr = (col) => fxSprite('glow' + col, 96, 60, (c) => { c.translate(48, 30); c.scale(1, .62); const g = c.createRadialGradient(0, 0, 4, 0, 0, 48); g.addColorStop(0, col + 'e6'); g.addColorStop(.45, col + '66'); g.addColorStop(1, col + '00'); c.fillStyle = g; c.fillRect(-48, -48, 96, 96); });
const beamSpr = (col) => fxSprite('beam' + col, 30, 100, (c) => {
  const g = c.createLinearGradient(0, 0, 0, 100); g.addColorStop(0, col + '00'); g.addColorStop(.7, col + '55'); g.addColorStop(1, col + 'aa');
  c.fillStyle = g; rr(c, 3, 0, 24, 100, 10); c.fill();
  const g2 = c.createLinearGradient(0, 0, 0, 100); g2.addColorStop(0, 'rgba(255,255,255,0)'); g2.addColorStop(1, 'rgba(255,255,255,.7)'); c.fillStyle = g2; c.fillRect(13, 0, 4, 100);
});
const padSpr = (done) => fxSprite('pad' + done, 48, 30, (c) => {
  c.fillStyle = 'rgba(0,0,0,.22)'; c.beginPath(); c.ellipse(24, 17, 21, 10, 0, 0, 6.29); c.fill();
  c.fillStyle = done ? '#16a34a' : '#f59e0b'; c.beginPath(); c.ellipse(24, 15, 21, 10.5, 0, 0, 6.29); c.fill();
  c.fillStyle = done ? '#22c55e' : '#ffd23f'; c.beginPath(); c.ellipse(24, 13.5, 19, 9, 0, 0, 6.29); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 2.2; c.stroke();
  c.save(); c.translate(24, 13.5); c.scale(1, .5); c.fillStyle = '#fff';
  if (done) { c.strokeStyle = '#fff'; c.lineWidth = 4; c.lineCap = 'round'; c.beginPath(); c.moveTo(-7, 0); c.lineTo(-2, 6); c.lineTo(8, -7); c.stroke(); }
  else { c.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 4 : 9, a = -Math.PI / 2 + i * Math.PI / 5; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); } c.closePath(); c.fill(); }
  c.restore();
});
const badgeSpr = (i) => fxSprite('badge' + i, 36, 42, (c) => {
  c.fillStyle = 'rgba(0,0,0,.25)'; rr(c, 4, 6, 28, 28, 9); c.fill();
  const g = c.createLinearGradient(0, 2, 0, 32); g.addColorStop(0, '#ff6b78'); g.addColorStop(1, '#d62839'); c.fillStyle = g; rr(c, 4, 2, 28, 28, 9); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = 3; c.stroke();
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(12, 30); c.lineTo(18, 39); c.lineTo(24, 30); c.fill();
  c.fillStyle = '#d62839'; c.beginPath(); c.moveTo(14, 29.5); c.lineTo(18, 35); c.lineTo(22, 29.5); c.fill();
  c.fillStyle = '#fff'; c.font = '700 17px Fredoka,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(String(i + 1), 18, 16.5);
});
const finishSpr = (on) => fxSprite('fin' + on, 92, 36, (c) => {
  c.fillStyle = 'rgba(0,0,0,.25)'; rr(c, 6, 6, 80, 26, 9); c.fill();
  c.fillStyle = on ? '#16a34a' : '#16213a'; rr(c, 6, 2, 80, 26, 9); c.fill(); c.strokeStyle = on ? '#bbf7d0' : '#ffd23f'; c.lineWidth = 2; rr(c, 7, 3, 78, 24, 8); c.stroke();
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { c.fillStyle = (i + j) % 2 ? '#16213a' : '#fff'; c.fillRect(12 + i * 4, 9 + j * 4, 4, 4); c.fillRect(70 + i * 4, 9 + j * 4, 4, 4); }
  c.fillStyle = on ? '#fff' : '#ffd23f'; c.font = '700 15px Fredoka,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('TAMAT', 46, 15.5);
});

export function clearSpriteCache() { sprites.clear(); labels.clear(); fx.clear(); bspr.clear(); tileSpr.clear(); groundK = 0; }

// ---------------------------------------------------------------- zarah (partikel) ringan
const parts = []; const MAXP = 90;
/** Letupan konfeti/bintang di kedudukan dunia (x,y). Visual sahaja. */
export function burst(x, y, kind = 'ok') {
  const cols = kind === 'ok' ? ['#ffd23f', '#22c55e', '#2f7cf6', '#ff5fa2', '#ffffff'] : ['#ff4d5e', '#9f1239', '#ffffff'];
  const n = kind === 'ok' ? 34 : 14;
  for (let i = 0; i < n && parts.length < MAXP; i++) {
    const a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * (kind === 'ok' ? 170 : 90);
    parts.push({ x, y: y - 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * .6 - (kind === 'ok' ? 120 : 40), life: 0, max: .8 + Math.random() * .6, col: cols[i % cols.length], s: 3 + Math.random() * 3, rot: Math.random() * 6 });
  }
  rings.push({ x, y, life: 0, col: kind === 'ok' ? '#ffd23f' : '#ff4d5e' });
}
const rings = [];
function stepParts(c, dt) {
  for (let i = rings.length - 1; i >= 0; i--) {
    const r = rings[i]; r.life += dt; if (r.life > .6) { rings.splice(i, 1); continue; }
    const k = r.life / .6; c.globalAlpha = 1 - k; c.strokeStyle = r.col; c.lineWidth = 4 * (1 - k) + 1;
    c.beginPath(); c.ellipse(r.x, r.y, 10 + k * 46, 5 + k * 23, 0, 0, 6.29); c.stroke();
  }
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i]; p.life += dt; if (p.life > p.max) { parts.splice(i, 1); continue; }
    p.vy += 380 * dt; p.vx *= .985; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += dt * 8;
    c.globalAlpha = Math.min(1, (p.max - p.life) * 3); c.fillStyle = p.col;
    const w = p.s, h = p.s * (.4 + Math.abs(Math.sin(p.rot)) * .6); c.fillRect(p.x - w / 2, p.y - h / 2, w, h);
  }
  c.globalAlpha = 1;
}

// ---------------------------------------------------------------- tanah (dilukis sekali)
export const GROUND = document.createElement('canvas'), MINI = document.createElement('canvas');
const GRASS = '#57b452';
let groundK = 0;
/** Tandakan tanah untuk dilukis semula (dilukis malas pada skala peranti di renderWorld). Peta mini dilukis segera. */
export function paintGround() { groundK = 0; paintMini(); }
function paintGroundNow() {
  groundK = KD; GROUND.width = Math.ceil(WORLD_W * KD); GROUND.height = Math.ceil(WORLD_H * KD);
  const c = GROUND.getContext('2d'); c.setTransform(KD, 0, 0, KD, 0, 0);
  c.fillStyle = GRASS; c.fillRect(0, 0, WORLD_W, WORLD_H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = tileAt(x, y), X = x * T, Y = y * T;
    if (t === K.PATH) {
      c.fillStyle = '#f3e6c6'; c.fillRect(X, Y, T, T);
      c.fillStyle = '#e4d3aa'; c.fillRect(X, Y + T / 2 - .5, T, 1); c.fillRect(X + ((y % 2) ? T / 2 : 0), Y, 1, T / 2); c.fillRect(X + ((y % 2) ? 0 : T / 2), Y + T / 2, 1, T / 2);
      c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(X + 3, Y + 3, 6, 1.5);
    } else if (t === K.GRAVEL) {
      c.fillStyle = '#e8d6ad'; c.fillRect(X, Y, T, T);
      for (let i = 0; i < 9; i++) { c.fillStyle = i % 3 ? '#d4bf90' : '#f7ecd2'; c.beginPath(); c.arc(X + 3 + hash(x * 3 + i, y) * (T - 6), Y + 3 + hash(x, y * 3 + i) * (T - 6), 1.6, 0, 6.29); c.fill(); }
    } else if (t === K.FIELD) { c.fillStyle = x % 2 ? '#66c853' : '#5bbb49'; c.fillRect(X, Y, T, T); }
    else if (t === K.WATER) { c.fillStyle = '#3aa8e6'; c.fillRect(X, Y, T, T); }
    else { c.fillStyle = (x + y) % 2 ? GRASS : '#52ad4d'; c.fillRect(X, Y, T, T); }
  }
  // bayang statik di bawah/kanan blok dinding (cahaya dari kiri-atas)
  const walk = t => t === K.PATH || t === K.GRAVEL || t === K.FIELD;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!walk(tileAt(x, y))) continue; const X = x * T, Y = y * T, up = tileAt(x, y - 1), lf = tileAt(x - 1, y);
    if (WL.has(up) || up === K.FENCE) { const g = c.createLinearGradient(0, Y, 0, Y + 9); g.addColorStop(0, 'rgba(20,40,20,.28)'); g.addColorStop(1, 'rgba(20,40,20,0)'); c.fillStyle = g; c.fillRect(X, Y, T, 9); }
    if (WL.has(lf)) { const g = c.createLinearGradient(X, 0, X + 6, 0); g.addColorStop(0, 'rgba(20,40,20,.16)'); g.addColorStop(1, 'rgba(20,40,20,0)'); c.fillStyle = g; c.fillRect(X, Y, 6, T); }
  }
  // kolam
  const p = { x: (POND_C[0] * 2 + 1) * T, y: (POND_C[1] * 2 + 1) * T, w: (POND_C[2] - POND_C[0]) * 2 * T + T, h: (POND_C[3] - POND_C[1]) * 2 * T + T };
  c.fillStyle = '#9aa3ad'; rr(c, p.x - 5, p.y - 5, p.w + 10, p.h + 10, 14); c.fill();
  c.fillStyle = '#c3cad2'; rr(c, p.x - 5, p.y - 5, p.w + 10, 5, 3); c.fill();
  const gw = c.createLinearGradient(0, p.y, 0, p.y + p.h); gw.addColorStop(0, '#2a8fd0'); gw.addColorStop(1, '#4cc0f2');
  c.fillStyle = gw; rr(c, p.x + 3, p.y + 3, p.w - 6, p.h - 6, 10); c.fill();
  c.strokeStyle = 'rgba(255,255,255,.5)'; c.lineWidth = 2; [[.3, .35], [.62, .55], [.4, .78]].forEach(([u, v]) => { c.beginPath(); c.arc(p.x + p.w * u, p.y + p.h * v, 7, 3.6, 5.8); c.stroke(); });
  c.fillStyle = '#2bb673'; [[.22, .28], [.74, .66], [.47, .84]].forEach(([u, v]) => { c.beginPath(); c.arc(p.x + p.w * u, p.y + p.h * v, 9, .5, 5.8); c.fill(); });
  c.fillStyle = '#ff7a1a'; [[.6, .3], [.3, .62]].forEach(([u, v]) => { c.beginPath(); c.ellipse(p.x + p.w * u, p.y + p.h * v, 7, 3.5, .4, 0, 6.29); c.fill(); });
  // padang + trek larian
  const fx0 = (FIELD_C[0] * 2 + 1) * T, fy0 = (FIELD_C[1] * 2 + 1) * T, fw = ((FIELD_C[2] - FIELD_C[0]) * 2 + 1) * T, fh = ((FIELD_C[3] - FIELD_C[1]) * 2 + 1) * T;
  c.strokeStyle = '#d8693f'; c.lineWidth = 28; rr(c, fx0 + 14, fy0 + 14, fw - 28, fh - 28, 60); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.5; rr(c, fx0 + 8, fy0 + 8, fw - 16, fh - 16, 66); c.stroke(); rr(c, fx0 + 18, fy0 + 18, fw - 36, fh - 36, 56); c.stroke(); rr(c, fx0 + 28, fy0 + 28, fw - 56, fh - 56, 46); c.stroke();
  c.strokeStyle = '#fff'; c.lineWidth = 2.5; c.strokeRect(fx0 + 50, fy0 + 50, fw - 100, fh - 100);
  c.beginPath(); c.moveTo(fx0 + fw / 2, fy0 + 50); c.lineTo(fx0 + fw / 2, fy0 + fh - 50); c.stroke(); c.beginPath(); c.arc(fx0 + fw / 2, fy0 + fh / 2, 34, 0, 6.29); c.stroke();
  c.strokeRect(fx0 + 50, fy0 + fh / 2 - 45, 40, 90); c.strokeRect(fx0 + fw - 90, fy0 + fh / 2 - 45, 40, 90);
  c.fillStyle = '#fff'; c.fillRect(fx0 + 44, fy0 + fh / 2 - 22, 6, 44); c.fillRect(fx0 + fw - 50, fy0 + fh / 2 - 22, 6, 44);
  // garisan TAMAT
  const X = FINISH.x * T, Y = FINISH.y * T;
  for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) { c.fillStyle = (i + j) % 2 ? '#16213a' : '#fff'; c.fillRect(X + i * 8, Y + j * 8, 8, 8); }
  // MULA
  c.fillStyle = 'rgba(0,0,0,.15)'; rr(c, START.x * T + 3, START.y * T + 5, T - 6, T - 6, 8); c.fill();
  c.fillStyle = '#2f7cf6'; rr(c, START.x * T + 3, START.y * T + 3, T - 6, T - 6, 8); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
  c.fillStyle = '#fff'; c.font = '700 11px Fredoka,sans-serif'; c.textAlign = 'center'; c.fillText('MULA', START.x * T + T / 2, START.y * T + T / 2 + 4);
}
function paintMini() {
  MINI.width = W * 4; MINI.height = H * 4; const m = MINI.getContext('2d');
  const col = { [K.PATH]: '#f3e6c6', [K.GRAVEL]: '#e8d6ad', [K.FIELD]: '#66c853', [K.HEDGE]: '#2f8a33', [K.TREE]: '#1f6b28', [K.FLOWER]: '#3c9a3a', [K.WATER]: '#3aa8e6', [K.FENCE]: '#8b5a2b', [K.NET]: '#e5e7eb', [K.WALL]: '#2f8a33' };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const t = tileAt(x, y); m.fillStyle = t === K.BUILD ? BUILDINGS.find(b => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1).roof : col[t]; m.fillRect(x * 4, y * 4, 4, 4); }
}

// ---------------------------------------------------------------- kualiti adaptif
// Kanvas dunia dihadkan kepada DPR 1.5 dan turun ke 1 jika FPS rendah (telefon lama).
let maxDpr = 1.5, slow = 0, lowFx = false;
export function adaptQuality(dtMs) {
  if (dtMs > 28) slow++; else slow = Math.max(0, slow - 1);
  if (slow > 45 && maxDpr > 1) { maxDpr = 1; slow = 0; }
  else if (slow > 45 && !lowFx) { lowFx = true; slow = 0; }   // langkah kedua: kurangkan kesan cahaya
}

// Kawalan kualiti untuk ujian prestasi automatik (tiada kesan pada permainan).
window.SMA_QUALITY = { set(dpr, low) { maxDpr = dpr; lowFx = low; }, get() { return { maxDpr, lowFx, KD }; } };
// Penyalinan sprite 1:1 dalam koordinat peranti.
let CTX = null, DX = 0, DY = 0;
const blit = (cv, wx, wy) => CTX.drawImage(cv, Math.round(wx * KD) - DX, Math.round(wy * KD) - DY);
const worldT = () => CTX.setTransform(KD, 0, 0, KD, -DX, -DY), devT = () => CTX.setTransform(1, 0, 0, 1, 0, 0);
const now = () => performance.now();
let rowBuckets = [], lastT = 0;
/**
 * Lukis dunia.
 * opts.players: [{ key, name, av, x, y, dir, moving, anim, isMe, offline }]
 * opts.follow:  {x,y} untuk kamera murid; jika tiada, seluruh peta dipaparkan (paparan guru).
 * opts.myCps:   boolean[10] checkpoint murid ini (null untuk guru).
 */
export function renderWorld(cv, opts) {
  if (!cv) return;
  const dpr = Math.min(maxDpr, window.devicePixelRatio || 1), cw = cv.clientWidth, ch = cv.clientHeight;
  if (!cw || !ch) return;
  if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
  const c = cv.getContext('2d'); CTX = c;
  const fit = !opts.follow;
  const s = fit ? Math.min(cw / WORLD_W, ch / (WORLD_H + 40)) : Math.max(.55, Math.min(1.45, ch / (10 * T)));
  // skala peranti; jika berubah (saiz skrin / kualiti adaptif), semua cache dilukis semula sekali
  const k = Math.round(s * dpr * 100) / 100;
  if (k !== KD) { KD = k; sprites.clear(); labels.clear(); fx.clear(); bspr.clear(); tileSpr.clear(); groundK = 0; }
  if (groundK !== KD) paintGroundNow();
  const vw = cw / s, vh = ch / s;
  const fx0 = opts.follow ? opts.follow.x : WORLD_W / 2, fy0 = opts.follow ? opts.follow.y : WORLD_H / 2 - 20;
  // Kamera murid boleh melepasi tepi peta ~22% supaya avatar tidak tersorok di bawah joystick/peta mini.
  const mx = fit ? 20 : vw * .22, my = fit ? 20 : vh * .22;
  const camX = vw >= WORLD_W ? (WORLD_W - vw) / 2 : Math.max(-mx, Math.min(WORLD_W - vw + mx, fx0 - vw / 2));
  const camY = vh >= WORLD_H ? (WORLD_H - vh) / 2 - (fit ? 20 : 0) : Math.max(-Math.max(60, my), Math.min(WORLD_H - vh + my, fy0 - vh / 2));
  DX = Math.round(camX * KD); DY = Math.round(camY * KD);
  devT(); c.imageSmoothingEnabled = true; c.globalAlpha = 1;
  c.fillStyle = '#3f9a3f'; c.fillRect(0, 0, cv.width, cv.height);
  { const x0 = Math.max(0, DX), y0 = Math.max(0, DY), x1 = Math.min(GROUND.width, DX + cv.width), y1 = Math.min(GROUND.height, DY + cv.height);
    if (x1 > x0 && y1 > y0) c.drawImage(GROUND, x0, y0, x1 - x0, y1 - y0, x0 - DX, y0 - DY, x1 - x0, y1 - y0); }
  const tms = now(), tnow = tms / 1000, dt = Math.min(.05, lastT ? (tms - lastT) / 1000 : 0); lastT = tms;
  const cps = opts.myCps, inView = (x, y, m) => x > camX - m && x < camX + vw + m && y > camY - m && y < camY + vh + m * 2;
  const allDone = !!(cps && cps.length === 10 && cps.every(Boolean));

  // 1) lantai checkpoint: cahaya berdenyut + pad + cincin berputar
  CP_TILES.forEach((t, i) => {
    const X = t.x * T + T / 2, Y = t.y * T + T / 2, done = cps && cps[i]; if (!inView(X, Y, 80)) return;
    if (!done) {
      const pu = .5 + .5 * Math.sin(tnow * 3 + i);
      c.globalAlpha = .5 + pu * .45; blit(glowSpr('#ffd23f'), X - 48, Y - 30); c.globalAlpha = 1;
    }
    blit(padSpr(!!done), X - 24, Y - 14);
    if (!done && !lowFx) {
      worldT(); c.translate(X, Y); c.scale(1, .5); c.rotate(tnow * 1.4 + i);
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 2.5; c.setLineDash([7, 7]); c.beginPath(); c.arc(0, 0, 26, 0, 6.29); c.stroke(); c.setLineDash([]); devT();
    }
  });
  if (allDone) { // garisan tamat bercahaya apabila semua checkpoint selesai
    const X = FINISH.x * T + T / 2, Y = FINISH.y * T + T / 2, pu = .5 + .5 * Math.sin(tnow * 3);
    c.globalAlpha = .6 + pu * .35; blit(glowSpr('#22c55e'), X - 48, Y - 30); c.globalAlpha = 1;
  }

  // 2) baris demi baris: blok dinding, pokok, bangunan, avatar (susunan kedalaman)
  const players = opts.players;
  const r0 = Math.max(0, Math.floor(camY / T) - 1), r1 = Math.min(H - 1, Math.floor((camY + vh) / T) + 3), c0 = Math.max(0, Math.floor(camX / T) - 2), c1 = Math.min(W - 1, Math.floor((camX + vw) / T) + 2);
  rowBuckets.length = H; for (let i = 0; i < H; i++) rowBuckets[i] = null;
  for (const p of players) { const r = Math.max(0, Math.min(H - 1, Math.floor(p.y / T))); (rowBuckets[r] = rowBuckets[r] || []).push(p); }
  for (let y = r0; y <= r1; y++) {
    const Y = y * T;
    for (let x = c0; x <= c1; x++) { const d = TILE_DRAW[y * W + x]; if (d) blit(tileImage(d), x * T, Y - PADY); }
    for (let x = c0; x <= c1; x++) { const d = TILE_DRAW[y * W + x]; if (d && d.tree) blit(treeSprite(d.v), x * T + T / 2 - 32, Y - HH + T / 2 - 50); }
    for (const b of BUILDINGS) if (b.y1 === y && b.x1 >= c0 && b.x0 <= c1) { const S = buildingSprite(b); blit(S, b.x0 * T - S.ox, b.y0 * T - S.oy); }
    const list = rowBuckets[y];
    if (list) {
      list.sort((a, b) => (a.isMe ? 1 : 0) - (b.isMe ? 1 : 0) || a.y - b.y);
      for (const p of list) {
        if (p.isMe) { // cincin penanda pemain sendiri
          const pu = .5 + .5 * Math.sin(tnow * 4); worldT(); c.strokeStyle = '#ffd23f'; c.lineWidth = 2.5; c.globalAlpha = .6 + pu * .4;
          c.beginPath(); c.ellipse(p.x, p.y + 10, 15 + pu * 2, 6 + pu, 0, 0, 6.29); c.stroke(); c.globalAlpha = 1; devT();
        }
        c.globalAlpha = p.offline ? .4 : 1; drawAvatarFast(c, p, tnow);
      }
      c.globalAlpha = 1;
    }
  }

  // 3) lapisan atas: alur cahaya, lencana bernombor, kilauan, TAMAT
  CP_TILES.forEach((t, i) => {
    const X = t.x * T + T / 2, Y = t.y * T + T / 2, done = cps && cps[i]; if (done || !inView(X, Y, 80)) return;
    const pu = .5 + .5 * Math.sin(tnow * 3 + i);
    if (!lowFx) {
      c.globalAlpha = .35 + pu * .25; blit(beamSpr('#ffe27a'), X - 15, Y - 92);
      c.fillStyle = '#fff'; const z = Math.max(2, Math.round(3 * KD));
      for (let k2 = 0; k2 < 3; k2++) { const ph = (tnow * 22 + k2 * 20 + i * 7) % 60, a = tnow * 2 + k2 * 2.09 + i;
        c.globalAlpha = .9 - ph / 70; c.fillRect(Math.round((X + Math.cos(a) * 18) * KD) - DX - z / 2, Math.round((Y - 22 - ph) * KD) - DY - z / 2, z, z); }
      c.globalAlpha = 1;
    }
    blit(badgeSpr(i), X - 18, Y - 60 + Math.sin(tnow * 3 + i) * 3);
  });
  blit(finishSpr(allDone), FINISH.x * T + T / 2 - 46, FINISH.y * T - 46 + Math.sin(tnow * 2) * 2);
  if (parts.length || rings.length) { worldT(); stepParts(c, dt); devT(); }

  // 4) label nama
  const fs = fit ? Math.round(Math.max(11, 11 / s * 0.9)) : 11;
  for (const p of players) {
    if (!inView(p.x, p.y, 60)) continue;
    const L = label(p.offline ? p.name + ' (luar talian)' : p.name, p.isMe ? 'me' : p.offline ? 'off' : 'n', fs);
    blit(L, p.x - L.w / 2, p.y - 60 - fs);
  }
}

/** Posisi dunia bagi checkpoint i (untuk kesan visual). */
export const cpWorld = i => ({ x: CP_TILES[i].x * T + T / 2, y: CP_TILES[i].y * T + T / 2 });

export function renderMini(cv, players, myCps) {
  if (!cv) return; const cw = cv.clientWidth, ch = cv.clientHeight; if (!cw) return;
  const d = Math.min(2, window.devicePixelRatio || 1); if (cv.width !== Math.round(cw * d)) { cv.width = Math.round(cw * d); cv.height = Math.round(ch * d); }
  const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.imageSmoothingEnabled = false;
  c.drawImage(MINI, 0, 0, cw, ch); const kx = cw / WORLD_W, ky = ch / WORLD_H;
  const pu = .5 + .5 * Math.sin(now() / 300);
  CP_TILES.forEach((t, i) => {
    const x = (t.x + .5) * T * kx, y = (t.y + .5) * T * ky, done = myCps && myCps[i];
    if (!done) { c.fillStyle = 'rgba(255,210,63,' + (.25 + pu * .35) + ')'; c.beginPath(); c.arc(x, y, 5.5, 0, 6.29); c.fill(); }
    c.fillStyle = done ? '#16a34a' : '#e8414f'; c.strokeStyle = '#fff'; c.lineWidth = 1; c.beginPath(); c.arc(x, y, 3.2, 0, 6.29); c.fill(); c.stroke();
  });
  c.fillStyle = '#16213a'; c.fillRect(FINISH.x * T * kx - 1, FINISH.y * T * ky - 1, T * kx + 2, T * ky + 2); c.fillStyle = '#fff'; c.fillRect(FINISH.x * T * kx, FINISH.y * T * ky, T * kx / 2, T * ky / 2);
  let me = null;
  for (const p of players) {
    if (p.isMe) { me = p; continue; }
    c.fillStyle = AVATARS[p.av] ? AVATARS[p.av].shirt : '#fff'; c.strokeStyle = '#fff'; c.lineWidth = 1.2; c.globalAlpha = p.offline ? .45 : 1;
    c.beginPath(); c.arc(p.x * kx, p.y * ky, 2.8, 0, 6.29); c.fill(); c.stroke(); c.globalAlpha = 1;
  }
  if (me) { c.fillStyle = '#ffd23f'; c.strokeStyle = '#16213a'; c.lineWidth = 1.5; c.beginPath(); c.arc(me.x * kx, me.y * ky, 4.5 + pu, 0, 6.29); c.fill(); c.stroke(); }
}
