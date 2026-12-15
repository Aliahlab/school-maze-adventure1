// Avatar blok pseudo-3D (gaya "Roblox-inspired", reka bentuk asli).
// Hanya lukisan — tiada logik permainan di sini. Disimpan dalam cache sprite oleh render.js,
// jadi lukisan terperinci ini hanya berlaku sekali bagi setiap (avatar, arah, bingkai).
export const AVATARS = [
  { name: 'Kapten Biru', skin: '#ffcc4d', shirt: '#2f7cf6', pants: '#1e3a8a', shoe: '#16213a', hat: 'cap', hc: '#e8414f', badge: '#ffd23f' },
  { name: 'Ninja Merah', skin: '#f1c27d', shirt: '#d62839', pants: '#222831', shoe: '#111827', hat: 'ninja', hc: '#1f2937', badge: '#ffd23f' },
  { name: 'Bintang Ungu', skin: '#e0ac69', shirt: '#8e44ad', pants: '#3d2a5c', shoe: '#1f1235', hat: 'tudung', hc: '#c39bd3', badge: '#ffd23f' },
  { name: 'Robo Kelabu', skin: '#b8c2cc', shirt: '#6c7a89', pants: '#3c4650', shoe: '#20262d', hat: 'robot', hc: '#ff4d5e', badge: '#5ef2ff' },
  { name: 'Angkasawan', skin: '#ffdbac', shirt: '#f4f6f8', pants: '#b0bec5', shoe: '#64748b', hat: 'helmet', hc: '#ffffff', badge: '#2f7cf6' },
  { name: 'Petani Hijau', skin: '#c68642', shirt: '#22a04b', pants: '#6b4f2a', shoe: '#3b2a17', hat: 'straw', hc: '#e9c46a', badge: '#fff3c4' },
  { name: 'Wira Oren', skin: '#ffcc4d', shirt: '#ff8c1a', pants: '#264653', shoe: '#16213a', hat: 'hair', hc: '#3b2416', badge: '#ffffff' },
  { name: 'Pelukis Pink', skin: '#ffdbac', shirt: '#ff5fa2', pants: '#5c2a4a', shoe: '#2b2d42', hat: 'beret', hc: '#2b2d42', badge: '#ffd23f' },
  { name: 'DJ Teal', skin: '#8d5524', shirt: '#14b8a6', pants: '#0f4c5c', shoe: '#0b1f2a', hat: 'phones', hc: '#16213a', badge: '#ff4d5e' },
  { name: 'Juara Kuning', skin: '#f1c27d', shirt: '#ffd60a', pants: '#7a5c00', shoe: '#3b2a00', hat: 'crown', hc: '#ffb703', badge: '#e8414f' },
  { name: 'Pengakap', skin: '#e0ac69', shirt: '#8b5a2b', pants: '#4a3620', shoe: '#2a1d10', hat: 'beanie', hc: '#2e7d32', badge: '#ffd23f' },
  { name: 'Ais Krim', skin: '#ffe0bd', shirt: '#7dd3fc', pants: '#ff8fc1', shoe: '#be185d', hat: 'longhair', hc: '#6b3e26', badge: '#ffffff' },
];

const memo = new Map();
export function shade(hex, a) {
  const k = hex + a; let v = memo.get(k); if (v) return v;
  const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = x => Math.max(0, Math.min(255, Math.round(a < 0 ? x * (1 + a) : x + (255 - x) * a)));
  v = 'rgb(' + f(r) + ',' + f(g) + ',' + f(b) + ')'; memo.set(k, v); return v;
}
const INK = '#16213a', OUT = 'rgba(16,24,44,.55)';

function rrect(c, x, y, w, h, r, cont) {
  r = Math.min(r, w / 2, h / 2);
  if (!cont) c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
/** Kotak 3D kecil: muka atas (cerah), sisi kanan (gelap), muka depan bucu bulat + garis luar. */
function cube(c, x, y, w, h, col, d = 3, r = 2.5) {
  c.fillStyle = shade(col, -.32);
  c.beginPath(); c.moveTo(x + w - r, y); c.lineTo(x + w + d - r, y - d); c.lineTo(x + w + d, y - d + r); c.lineTo(x + w + d, y + h - d - r); c.lineTo(x + w, y + h - r); c.closePath(); c.fill();
  c.fillStyle = shade(col, .3);
  c.beginPath(); c.moveTo(x + r, y); c.lineTo(x + r + d, y - d); c.lineTo(x + w + d - r, y - d); c.lineTo(x + w, y); c.closePath(); c.fill();
  c.fillStyle = col; rrect(c, x, y, w, h, r); c.fill();
  c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
  c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(x + 1.5, y + 1.2, w - 3, Math.min(2.5, h / 4));
}
/** Anggota (tangan/kaki) yang berayun di sekitar sendi atas. */
function limb(c, px, py, w, h, col, ang, topCol, topH, endCol, endH) {
  c.save(); c.translate(px, py); if (ang) c.rotate(ang);
  cube(c, -w / 2, 0, w, h, col, 2, 2);
  if (topCol) { c.fillStyle = topCol; rrect(c, -w / 2, 0, w, topH, 2); c.fill(); c.strokeStyle = OUT; c.lineWidth = 1; c.stroke(); }
  if (endCol) { c.fillStyle = endCol; rrect(c, -w / 2 - .3, h - endH, w + .6, endH, 1.8); c.fill(); }
  c.restore();
}

/**
 * Lukis avatar. (x,y) = tapak kaki. dir: down/up/left/right. anim: fasa langkah (radian). moving: sedang berjalan.
 */
export function drawAvatar(c, ai, x, y, s, dir, anim, moving) {
  const a = AVATARS[ai] || AVATARS[0];
  c.save(); c.translate(x, y); c.scale(s, s);
  const ph = moving ? Math.sin(anim) : 0, bob = moving ? Math.abs(Math.cos(anim)) * 1.8 : 0;
  c.fillStyle = 'rgba(0,0,0,.24)'; c.beginPath(); c.ellipse(0.5, 0, moving ? 11 + Math.abs(ph) : 12, 4, 0, 0, 6.29); c.fill();
  c.translate(0, -bob);
  if (dir === 'left' || dir === 'right') { if (dir === 'left') c.scale(-1, 1); side(c, a, ph); }
  else front(c, a, ph, dir === 'up');
  c.restore();
}

function front(c, a, ph, back) {
  const sh = shade(a.shirt, -.12);
  // kaki: satu terangkat, satu menapak
  const lL = Math.max(0, ph) * 3, lR = Math.max(0, -ph) * 3;
  limb(c, -4.5, -13 - lL * .3, 7, 13 - lL * .7, a.pants, 0, null, 0, a.shoe, 3.5);
  limb(c, 4.5, -13 - lR * .3, 7, 13 - lR * .7, a.pants, 0, null, 0, a.shoe, 3.5);
  // badan
  cube(c, -10, -29, 20, 17, a.shirt, 3, 3);
  c.fillStyle = shade(a.pants, -.15); c.fillRect(-9.5, -15, 19, 3);           // tali pinggang
  c.fillStyle = '#e5e7eb'; c.fillRect(-1.5, -15, 3, 3);
  if (!back) {
    c.fillStyle = shade(a.shirt, .35); c.beginPath(); c.moveTo(-4, -29); c.lineTo(0, -25); c.lineTo(4, -29); c.closePath(); c.fill(); // kolar
    c.fillStyle = a.badge; rrect(c, 3, -25, 5, 5, 1.5); c.fill(); c.strokeStyle = OUT; c.lineWidth = .8; c.stroke();
  } else { c.fillStyle = sh; c.fillRect(-1, -28, 2, 12); }
  // tangan berayun (ke depan = lebih pendek dari pandangan atas)
  const aL = -ph, aR = ph;
  limb(c, -12.5, -28 + Math.max(0, aL) * 1.5, 5, 14 - Math.max(0, aL) * 2.5, a.skin, 0, a.shirt, 6, shade(a.skin, -.08), 3);
  limb(c, 12.5, -28 + Math.max(0, aR) * 1.5, 5, 14 - Math.max(0, aR) * 2.5, a.skin, 0, a.shirt, 6, shade(a.skin, -.08), 3);
  // kepala bucu bulat
  cube(c, -9.5, -47, 19, 18, a.skin, 3.5, 4.5);
  if (!back) face(c, a, 0);
  hat(c, a, back ? 'up' : 'down');
}

function side(c, a, ph) {
  const back = shade(a.pants, -.2), backSkin = shade(a.skin, -.15);
  limb(c, -1, -13, 7, 13, back, -ph * .55, null, 0, shade(a.shoe, -.2), 3.5);               // kaki belakang
  limb(c, 0, -27.5, 5, 14, backSkin, ph * .7, shade(a.shirt, -.25), 6, null, 0);            // tangan belakang
  cube(c, -6, -29, 12, 17, a.shirt, 3, 3);
  c.fillStyle = shade(a.pants, -.15); c.fillRect(-5.5, -15, 11, 3);
  limb(c, 0, -13, 7, 13, a.pants, ph * .55, null, 0, a.shoe, 3.5);                           // kaki depan
  cube(c, -8, -47, 16, 18, a.skin, 3, 4.5);
  face(c, a, 1, 0);
  hat(c, a, 'right');
  limb(c, 0, -27.5, 5, 14, a.skin, -ph * .7, a.shirt, 6, shade(a.skin, -.08), 3);           // tangan depan
}

/** Muka. sideView=1: menghadap kanan (mata tunggal di sisi). */
function face(c, a, sideView) {
  const ex = sideView ? [4.5] : [-4.5, 4.5], ey = -41;
  if (a.hat === 'robot') {
    c.fillStyle = '#1f2937'; rrect(c, sideView ? -1 : -7.5, -44, sideView ? 9 : 15, 8, 2.5); c.fill();
    c.fillStyle = '#5ef2ff'; for (const x of ex) { c.fillRect(x - 1.8, -41.5, 3.6, 3); }
    c.fillStyle = '#9aa5b1'; c.fillRect(sideView ? 2 : -4, -33.5, sideView ? 5 : 8, 1.6);
    return;
  }
  for (const x of ex) {
    c.fillStyle = INK; rrect(c, x - 1.7, ey - 2.4, 3.4, 4.8, 1.6); c.fill();
    c.fillStyle = '#fff'; c.fillRect(x - 1, ey - 1.8, 1.3, 1.4);
  }
  if (a.hat === 'ninja') return;
  c.fillStyle = 'rgba(255,110,110,.35)';
  if (sideView) { c.beginPath(); c.arc(2.5, -35.5, 1.9, 0, 6.29); c.fill(); }
  else { c.beginPath(); c.arc(-6.5, -35.8, 1.9, 0, 6.29); c.arc(6.5, -35.8, 1.9, 0, 6.29); c.fill(); }
  c.strokeStyle = INK; c.lineWidth = 1.5; c.lineCap = 'round';
  c.beginPath(); if (sideView) c.arc(5.2, -36.5, 2.4, .3, 1.9); else c.arc(0, -37, 3.4, .35, 2.8); c.stroke();
  c.lineCap = 'butt';
}

function hat(c, a, dir) {
  const k = a.hc, dk = shade(k, -.3), side = dir === 'right', back = dir === 'up';
  switch (a.hat) {
    case 'cap':
      cube(c, side ? -8.5 : -10.5, -52, side ? 17 : 21, 6.5, k, 3.5, 3);
      c.fillStyle = dk;
      if (side) { rrect(c, 5, -47.2, 10, 3, 1.5); c.fill(); }
      else if (!back) { rrect(c, -10, -46.5, 20, 3.2, 1.5); c.fill(); }
      else { c.fillStyle = '#fff'; c.fillRect(-3, -47.5, 6, 2); }
      c.fillStyle = '#fff'; c.beginPath(); c.arc(side ? -1 : 0, -52.5, 1.6, 0, 6.29); c.fill();
      break;
    case 'ninja':
      c.fillStyle = k; rrect(c, side ? -8.5 : -10, -51, side ? 17 : 20, 7, 3); c.fill();
      if (back) { rrect(c, -10, -46, 20, 17, 3); c.fill(); }
      else if (side) { rrect(c, -8.5, -37.5, 17, 9, 2.5); c.fill(); c.fillRect(-8.5, -46, 6, 10); }
      else { rrect(c, -10, -37.5, 20, 9, 2.5); c.fill(); }
      c.fillStyle = a.shirt; rrect(c, side ? -8.5 : -10, -47, side ? 17 : 20, 2.8, 1); c.fill();   // ikat kepala
      c.fillRect(side ? -13 : 9, -47, 5, 2.4); c.fillRect(side ? -14 : 11, -45, 4, 2.4);
      break;
    case 'tudung': {
      c.fillStyle = k;
      if (back) { rrect(c, -12, -51, 24, 26, 9); c.fill(); }
      else {
        c.beginPath();
        if (side) { rrect(c, -10, -51, 20, 25, 8, 1); c.rect(1, -45, 8.5, 13); }
        else { rrect(c, -12, -51, 24, 25, 9, 1); rrect(c, -7.8, -45, 15.6, 13.5, 5, 1); }
        c.fill('evenodd');   // bukaan muka: mata & senyuman (sudah dilukis) kekal kelihatan
      }
      c.fillStyle = dk; rrect(c, side ? -9.5 : -12.5, -30.5, side ? 19 : 25, 6, 3); c.fill();
      c.strokeStyle = OUT; c.lineWidth = 1; rrect(c, side ? -10 : -12, -51, side ? 20 : 24, 25, 9); c.stroke();
      break; }
    case 'robot':
      c.fillStyle = '#9aa5b1'; c.fillRect(-1, -58, 2, 8);
      c.fillStyle = k; c.beginPath(); c.arc(0, -59, 3.2, 0, 6.29); c.fill();
      c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(-1.2, -60.5, 1.3, 1.3);
      if (!side) { c.fillStyle = '#7b8794'; c.fillRect(-12, -41, 3, 6); c.fillRect(9, -41, 3, 6); }
      break;
    case 'helmet':
      c.fillStyle = 'rgba(180,225,255,.32)'; c.strokeStyle = '#ffffff'; c.lineWidth = 2.8;
      c.beginPath(); c.arc(side ? 0 : .5, -38.5, 14.5, 0, 6.29); c.fill(); c.stroke();
      c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
      c.fillStyle = 'rgba(255,255,255,.75)'; c.beginPath(); c.ellipse(-6, -46, 4, 2, -.6, 0, 6.29); c.fill();
      break;
    case 'straw':
      c.fillStyle = shade(k, -.1); c.beginPath(); c.ellipse(0, -47, side ? 15 : 18, 5, 0, 0, 6.29); c.fill();
      c.strokeStyle = OUT; c.lineWidth = 1; c.stroke();
      cube(c, -8, -55, 16, 8, k, 3, 3); c.fillStyle = '#c0392b'; c.fillRect(-8, -49.5, 16, 2.5);
      break;
    case 'hair':
      c.fillStyle = k; rrect(c, side ? -8.5 : -10, -52, side ? 17 : 20, 7, 3); c.fill();
      for (let i = 0; i < 4; i++) { const x = (side ? -8 : -10) + i * (side ? 4.3 : 5); c.beginPath(); c.moveTo(x, -51); c.lineTo(x + 2.5, -56 + (i % 2) * 1.5); c.lineTo(x + 5, -51); c.fill(); }
      if (back) { rrect(c, -9.5, -47, 19, 13, 3); c.fill(); }
      if (side) { rrect(c, -8.5, -47, 6, 11, 2); c.fill(); }
      break;
    case 'beret':
      c.fillStyle = k; c.beginPath(); c.ellipse(-2, -48, 12.5, 5.2, -.15, 0, 6.29); c.fill();
      c.fillStyle = shade(k, .25); c.beginPath(); c.ellipse(-4, -49.5, 6, 2, -.15, 0, 6.29); c.fill();
      c.fillStyle = k; c.fillRect(-1, -55, 2, 4);
      break;
    case 'phones':
      c.strokeStyle = k; c.lineWidth = 3; c.beginPath(); c.arc(0, -42, side ? 10 : 12, 3.4, 6.0); c.stroke();
      c.fillStyle = '#ff4d5e';
      if (side) { rrect(c, -3, -42, 7, 9, 2.5); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.arc(.5, -37.5, 1.5, 0, 6.29); c.fill(); }
      else { rrect(c, -14, -41, 5.5, 9, 2); c.fill(); rrect(c, 8.5, -41, 5.5, 9, 2); c.fill(); }
      c.fillStyle = INK; rrect(c, side ? -8 : -10, -51, side ? 16 : 20, 4.5, 2); c.fill();
      break;
    case 'crown':
      c.fillStyle = k; c.beginPath(); c.moveTo(-9, -47); c.lineTo(-9, -57); c.lineTo(-4.5, -52); c.lineTo(0, -59); c.lineTo(4.5, -52); c.lineTo(9, -57); c.lineTo(9, -47); c.closePath(); c.fill();
      c.strokeStyle = shade(k, -.35); c.lineWidth = 1; c.stroke();
      c.fillStyle = shade(k, .45); c.fillRect(-9, -49.5, 18, 2);
      c.fillStyle = '#e8414f'; c.beginPath(); c.arc(0, -52, 1.8, 0, 6.29); c.fill(); c.fillStyle = '#2f7cf6'; c.beginPath(); c.arc(-5.5, -51, 1.3, 0, 6.29); c.arc(5.5, -51, 1.3, 0, 6.29); c.fill();
      break;
    case 'beanie':
      cube(c, side ? -8.5 : -10.5, -54, side ? 17 : 21, 9, k, 3.5, 4);
      c.fillStyle = shade(k, .3); c.fillRect(side ? -8 : -10, -47.5, side ? 16 : 20, 2.5);
      c.fillStyle = '#fff'; c.beginPath(); c.arc(0, -58, 3.4, 0, 6.29); c.fill(); c.strokeStyle = OUT; c.lineWidth = .8; c.stroke();
      break;
    case 'longhair':
      c.fillStyle = k; rrect(c, side ? -8.5 : -10, -51.5, side ? 17 : 20, 7, 3); c.fill();
      if (back) { rrect(c, -10.5, -47, 21, 24, 4); c.fill(); }
      else if (side) { rrect(c, -9.5, -47, 7, 22, 3); c.fill(); }
      else { rrect(c, -11.5, -47, 4.5, 22, 2); c.fill(); rrect(c, 7, -47, 4.5, 22, 2); c.fill(); }
      c.fillStyle = '#ff8fc1'; rrect(c, side ? -6 : 4.5, -54, 6.5, 5, 2); c.fill();
      break;
  }
}
