// Peta sekolah: SAMA seperti prototaip (seed tetap). Grid ini juga disalin ke pangkalan data
// (jadual game_config) supaya server boleh mengesahkan pergerakan. Jika anda ubah peta,
// jalankan `npm run gen:sql` dan kemas kini migration (lihat README).
export const T = 40, CW = 21, CH = 12, W = CW * 2 + 1, H = CH * 2 + 1;
export const WORLD_W = W * T, WORLD_H = H * T, RADIUS = 12, SPEED = 150;
export const K = { PATH: 0, WALL: 1, HEDGE: 2, FENCE: 3, TREE: 4, WATER: 5, FLOWER: 6, BUILD: 7, FIELD: 8, GRAVEL: 9, NET: 10 };
export const SOLID = new Set([K.WALL, K.HEDGE, K.FENCE, K.TREE, K.WATER, K.FLOWER, K.BUILD, K.NET]);

function rng(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const BUILDINGS = [
  { name: 'BANGUNAN SEKOLAH', c: [0, 0, 4, 2], roof: '#e2483d', wall: '#fbe7c6', h: 74 },
  { name: 'PERPUSTAKAAN', c: [7, 0, 10, 1], roof: '#2f7cf6', wall: '#e8f1ff', h: 60 },
  { name: 'KANTIN', c: [15, 0, 19, 1], roof: '#f59e0b', wall: '#fff3d6', h: 56 },
];
export const FIELD_C = [12, 6, 19, 10];
export const POND_C = [1, 7, 2, 8];
export const START = { x: 1, y: 23 };
export const FINISH = { x: 32, y: 17 };
export const CP_TILES = [[3, 11], [6, 9], [3, 8], [2, 4], [5, 2], [9, 3], [12, 3], [17, 3]].map(([x, y]) => ({ x: x * 2 + 1, y: y * 2 + 1 }))
  .concat([{ x: 29, y: 15 }, { x: 37, y: 21 }]);
export const CP_PLACES = ['Pondok Pengawal', 'Taman Bunga', 'Kolam Ikan', 'Tapak Perhimpunan', 'Pejabat Sekolah', 'Perpustakaan', 'Makmal Sains', 'Kantin', 'Padang', 'Trek Larian'];

const inRect = (cx, cy, r) => cx >= r[0] && cx <= r[2] && cy >= r[1] && cy <= r[3];
const reserved = (cx, cy) => BUILDINGS.some(b => inRect(cx, cy, b.c)) || inRect(cx, cy, FIELD_C) || inRect(cx, cy, POND_C);

function buildMap() {
  const r = rng(20261215);
  const g = new Uint8Array(W * H).fill(K.WALL);
  const at = (x, y) => y * W + x;
  const seen = new Uint8Array(CW * CH);
  const stack = [[0, CH - 1]]; seen[(CH - 1) * CW] = 1; g[at(1, H - 2)] = K.PATH;
  const D = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const o = D.map(([dx, dy]) => [cx + dx, cy + dy, dx, dy]).filter(([nx, ny]) => nx >= 0 && ny >= 0 && nx < CW && ny < CH && !seen[ny * CW + nx] && !reserved(nx, ny));
    if (!o.length) { stack.pop(); continue; }
    const [nx, ny, dx, dy] = o[Math.floor(r() * o.length)];
    seen[ny * CW + nx] = 1;
    g[at(cx * 2 + 1 + dx, cy * 2 + 1 + dy)] = K.PATH; g[at(nx * 2 + 1, ny * 2 + 1)] = K.PATH;
    stack.push([nx, ny]);
  }
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    if (g[at(x, y)] !== K.WALL || (x % 2 === 0 && y % 2 === 0)) continue;
    const a = x % 2 === 0 ? [(x - 2) / 2, (y - 1) / 2, x / 2, (y - 1) / 2] : [(x - 1) / 2, (y - 2) / 2, (x - 1) / 2, y / 2];
    if (a.some(v => v < 0) || reserved(a[0], a[1]) || reserved(a[2], a[3])) continue;
    if (g[at(x - 1, y)] === K.PATH && g[at(x + 1, y)] === K.PATH || g[at(x, y - 1)] === K.PATH && g[at(x, y + 1)] === K.PATH) if (r() < 0.11) g[at(x, y)] = K.PATH;
  }
  for (const b of BUILDINGS) { b.x0 = b.c[0] * 2 + 1; b.y0 = b.c[1] * 2 + 1; b.x1 = b.c[2] * 2 + 1; b.y1 = b.c[3] * 2 + 1;
    for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) g[at(x, y)] = K.BUILD; }
  const fx0 = FIELD_C[0] * 2, fy0 = FIELD_C[1] * 2, fx1 = FIELD_C[2] * 2 + 2, fy1 = FIELD_C[3] * 2 + 2;
  for (let y = fy0; y <= fy1; y++) for (let x = fx0; x <= fx1; x++) g[at(x, y)] = (x === fx0 || x === fx1 || y === fy0 || y === fy1) ? K.NET : K.FIELD;
  for (const [x, y] of [[fx0, 15], [33, fy0], [29, fy1], [fx1, 19]]) g[at(x, y)] = K.FIELD;
  for (let y = POND_C[1] * 2 + 1; y <= POND_C[3] * 2 + 1; y++) for (let x = POND_C[0] * 2 + 1; x <= POND_C[2] * 2 + 1; x++) g[at(x, y)] = K.WATER;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = at(x, y);
    if (x === 0 || y === 0 || x === W - 1 || y === H - 1) { g[i] = K.FENCE; continue; }
    if (g[i] === K.WALL) {
      const garden = x <= 23 && y >= 11, v = r();
      const pillar = x % 2 === 0 && y % 2 === 0;
      g[i] = pillar && v < 0.35 ? K.TREE : garden ? (v < 0.72 ? K.HEDGE : v < 0.86 ? K.FLOWER : K.TREE) : (v < 0.7 ? K.HEDGE : v < 0.85 ? K.TREE : K.FLOWER);
    } else if (g[i] === K.PATH && x <= 23 && y >= 11) g[i] = K.GRAVEL;
  }
  return g;
}
export const MAP = buildMap();
export const tileAt = (tx, ty) => (tx < 0 || ty < 0 || tx >= W || ty >= H) ? K.FENCE : MAP[ty * W + tx];
export const solid = (tx, ty) => SOLID.has(tileAt(tx, ty));
export const CP_AT = new Map(CP_TILES.map((c, i) => [c.y * W + c.x, i]));
/** Grid walkable ('0') / dinding ('1') yang disimpan di server. */
export const GRID_STRING = Array.from(MAP, t => (SOLID.has(t) ? '1' : '0')).join('');

export function hitsWall(x, y) {
  const x0 = Math.floor((x - RADIUS) / T), x1 = Math.floor((x + RADIUS) / T), y0 = Math.floor((y - RADIUS) / T), y1 = Math.floor((y + RADIUS) / T);
  for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
    if (!solid(tx, ty)) continue;
    const cx = Math.max(tx * T, Math.min(x, tx * T + T)), cy = Math.max(ty * T, Math.min(y, ty * T + T));
    if ((x - cx) ** 2 + (y - cy) ** 2 < RADIUS * RADIUS) return true;
  }
  return false;
}
export function moveCollide(x, y, dx, dy) {
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 4)), sx = dx / n, sy = dy / n;
  for (let i = 0; i < n; i++) { if (!hitsWall(x + sx, y)) x += sx; if (!hitsWall(x, y + sy)) y += sy; }
  return { x, y };
}
export function bfsPath(sx, sy, targets) {
  const prev = new Int32Array(W * H).fill(-2), q = [sy * W + sx]; prev[q[0]] = -1;
  const tset = new Set(targets.map(t => t.y * W + t.x)); let found = -1;
  for (let h = 0; h < q.length; h++) {
    const p = q[h]; if (tset.has(p)) { found = p; break; }
    const x = p % W, y = (p / W) | 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      const n = ny * W + nx;
      if (!solid(nx, ny) && prev[n] === -2) { prev[n] = p; q.push(n); }
    }
  }
  if (found < 0) return [];
  const path = []; for (let p = found; p !== -1 && p !== q[0]; p = prev[p]) path.push({ x: p % W, y: (p / W) | 0 });
  return path.reverse();
}
