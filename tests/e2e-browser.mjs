// Ujian hujung-ke-hujung dalam Chromium sebenar terhadap Supabase sebenar:
// guru (UI) + 2 murid (UI) + 31 bot supabase-js = 33 pemain dalam satu bilik.
// Guna: (1) supabase start  (2) cd web && npm run build && npx vite preview --port 4173
//       (3) SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node tests/e2e-browser.mjs [folder-tangkapan]
import { createRequire } from 'module';
import { createClient } from '@supabase/supabase-js';
import { T, SPEED, CP_TILES, FINISH, bfsPath } from '../web/src/game/map.js';
import { DEFAULT_QUESTIONS } from '../web/src/game/questions.js';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const APP = process.env.APP_URL || 'http://127.0.0.1:4173/';
const URL = process.env.SUPABASE_URL, ANON = process.env.SUPABASE_ANON_KEY, SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SHOTS = process.argv[2] || '.';
const TEACHER = { email: 'guru@sekolah.test', password: 'Guru-Ujian-12345' };
const results = []; const check = (n, ok, x = '') => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + n + (x ? ' — ' + x : '')); };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email: TEACHER.email, password: TEACHER.password, email_confirm: true }).catch(() => {});

const browser = await chromium.launch();
const errors = [];
async function newPage(viewport, label) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, hasTouch: label !== 'guru' });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(label + ': ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|fonts.g/.test(m.text())) errors.push(label + ': ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.route('https://fonts.googleapis.com/**', r => r.fulfill({ body: '', contentType: 'text/css' }));
  return { ctx, page };
}

// ---------- guru: log masuk & cipta bilik melalui UI ----------
const { page: tp } = await newPage({ width: 1280, height: 800 }, 'guru');
await tp.goto(APP + '#guru');
await tp.fill('#em', TEACHER.email); await tp.fill('#pw', TEACHER.password);
await tp.click('button[type=submit]');
await tp.waitForSelector('text=Cipta bilik permainan');
check('Guru log masuk melalui UI', true);
await tp.click('button:has-text("Cipta bilik & room code")');
await tp.waitForSelector('.bigcode');
const CODE = (await tp.textContent('.bigcode')).trim();
check('Room code dijana dan dipaparkan', /^[A-Z2-9]{6}$/.test(CODE), CODE);
const roomId = await tp.evaluate(() => window.SMA_TEACHER.room.id);

// ---------- 2 murid melalui UI (telefon landskap) ----------
async function uiStudent(name, av) {
  const s = await newPage({ width: 844, height: 390 }, name);
  await s.page.goto(APP + '?room=' + CODE);
  await s.page.waitForSelector('#nm');
  await s.page.waitForFunction(() => !document.querySelector('button[type=submit]').disabled);
  await s.page.fill('#nm', name); await s.page.click(`.avbtn >> nth=${av}`);
  await s.page.click('button[type=submit]');
  await s.page.waitForSelector('.waitmsg', { timeout: 15000 });
  return s;
}
const A = await uiStudent('Siti', 2);
const B = await uiStudent('Ahmad', 0);
check('2 murid sertai melalui UI dengan room code', true);

// ---------- 31 bot (klien supabase-js sebenar) ----------
const bots = [];
for (let i = 0; i < 31; i++) {
  const c = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
  await c.auth.signInAnonymously();
  const { data, error } = await c.rpc('join_room', { p_code: CODE, p_name: 'Bot ' + String(i + 1).padStart(2, '0'), p_avatar: i % 12 });
  if (error) throw new Error('bot join ' + error.message);
  bots.push({ c, pid: data.player_id, i });
}
await tp.waitForFunction(() => window.SMA_TEACHER.players.length === 33, null, { timeout: 15000 });
check('Guru nampak 33 pemain dalam lobi (realtime)', true);
await A.page.waitForFunction(() => window.SMA_STUDENT.players.length === 33, null, { timeout: 10000 });
check('Murid nampak 33 pemain dalam lobi', true);

// ---------- ROOM FULL untuk pemain ke-34 ----------
{ const s = await newPage({ width: 844, height: 390 }, 'lebihan');
  await s.page.goto(APP + '?room=' + CODE); await s.page.waitForFunction(() => !document.querySelector('button[type=submit]').disabled);
  await s.page.fill('#nm', 'Lebihan'); await s.page.click('button[type=submit]');
  await s.page.waitForSelector('.roomfull', { timeout: 10000 });
  await s.page.screenshot({ path: SHOTS + '/m1-room-full.png' });
  check('Pemain ke-34 nampak mesej ROOM FULL', true); await s.ctx.close(); }
await A.page.screenshot({ path: SHOTS + '/m2-lobi-murid.png' });

// ---------- START ----------
await tp.click('button:has-text("START GAME")');
const tStart = Date.now();
await Promise.all([A, B].map(s => s.page.waitForSelector('.count', { timeout: 6000 })));
check('Kira detik muncul pada murid selepas START', true, `${Date.now() - tStart} ms`);
const startAt = await tp.evaluate(() => window.SMA_TEACHER.room.start_at_ms);
const sa = await A.page.evaluate(() => window.SMA_STUDENT.room.start_at_ms), sb = await B.page.evaluate(() => window.SMA_STUDENT.room.start_at_ms);
check('Semua klien menggunakan masa mula server yang sama', sa === startAt && sb === startAt);
await A.page.waitForSelector('.count', { state: 'detached', timeout: 8000 });

// bot bergerak
let botsOn = true, botCorr = 0;
const botLoop = async b => {
  const { data: pos } = await b.c.from('player_positions').select('x,y').eq('player_id', b.pid).single();
  let x = pos.x, y = pos.y, cps = 0, path = null, samples = [], last = Date.now(), lastSync = 0, status = 'playing';
  const sync = async () => { const { data } = await b.c.rpc('sync_position', { p_room: roomId, p_samples: samples.length ? samples : [[x, y]], p_dir: 0, p_moving: true }); samples = []; lastSync = Date.now();
    if (data) { status = data.status; if (data.corrected) botCorr++; if (data.corrected || status !== 'playing') { x = data.x; y = data.y; path = null; } } };
  while (botsOn) {
    await sleep(100); const now = Date.now(), dt = (now - last) / 1000; last = now;
    if (status !== 'playing') { if (now - lastSync > 500) await sync(); if (status === 'ended') return; last = Date.now(); continue; }
    const left = CP_TILES.map((t, i) => ({ ...t, i })).filter(t => !(cps & (1 << t.i)));
    if (!path || !path.length) path = bfsPath(Math.floor(x / T), Math.floor(y / T), left.length ? left : [FINISH]);
    let step = SPEED * 0.6 * dt;
    while (step > 0 && path.length) { const n = path[0], gx = n.x * T + T / 2, gy = n.y * T + T / 2, d = Math.hypot(gx - x, gy - y);
      if (d <= step) { x = gx; y = gy; step -= d; path.shift(); if (left.some(t => t.x === n.x && t.y === n.y)) { path = []; break; } } else { x += (gx - x) / d * step; y += (gy - y) / d * step; step = 0; } }
    samples.push([x, y]);
    const cp = left.find(t => Math.abs(t.x * T + T / 2 - x) < 1 && Math.abs(t.y * T + T / 2 - y) < 1);
    if (cp) { await sync(); await sleep(1500 + Math.random() * 2500);
      const o = await b.c.rpc('open_checkpoint', { p_room: roomId, p_cp: cp.i }); if (o.error) continue;
      const a = await b.c.rpc('submit_answer', { p_room: roomId, p_cp: cp.i, p_choice: Math.random() < .7 ? DEFAULT_QUESTIONS[cp.i].c : (DEFAULT_QUESTIONS[cp.i].c + 1) % DEFAULT_QUESTIONS[cp.i].o.length });
      if (a.data && !a.data.correct) { await sleep(1500); await b.c.rpc('submit_answer', { p_room: roomId, p_cp: cp.i, p_choice: a.data.correct_index }); }
      cps |= 1 << cp.i; path = null; last = Date.now(); continue; }
    if (!left.length && Math.floor(x / T) === FINISH.x && Math.floor(y / T) === FINISH.y) { await sync(); await b.c.rpc('finish_game', { p_room: roomId }); return; }
    if (now - lastSync >= 500) await sync();
  }
};
const botRuns = bots.map(b => botLoop(b).catch(e => errors.push('bot: ' + e.message)));

// murid B digerakkan dengan joystick (seretan tetikus/sentuh)
{ const jb = await B.page.locator('.joy').boundingBox(); const cx = jb.x + jb.width / 2, cy = jb.y + jb.height / 2;
  const before = await B.page.evaluate(() => ({ ...window.SMA_STUDENT.me }));
  await B.page.mouse.move(cx, cy); await B.page.mouse.down(); await B.page.mouse.move(cx + 60, cy, { steps: 5 }); await sleep(900); await B.page.mouse.up();
  const after = await B.page.evaluate(() => ({ ...window.SMA_STUDENT.me }));
  check('Joystick menggerakkan avatar murid B', after.x > before.x + 30, `x ${before.x.toFixed(0)} -> ${after.x.toFixed(0)}`); }
await sleep(1500);
{ const srv = await tp.evaluate(() => { const T = window.SMA_TEACHER; const p = T.players.find(p => p.name === 'Ahmad'); const ip = T.positions.get(p.slot); return ip.buf[ip.buf.length - 1]; });
  const loc = await B.page.evaluate(() => ({ ...window.SMA_STUDENT.me }));
  check('Posisi murid B di papan guru sepadan (melalui server)', Math.hypot(srv.x - loc.x, srv.y - loc.y) < 8, `beza ${Math.hypot(srv.x - loc.x, srv.y - loc.y).toFixed(1)} px`); }

// ---------- autopilot murid A melalui papan kekunci sebenar ----------
const KEYS = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
let held = null, wrongDone = false, paused = false, reloaded = false, shotLive = false;
const tA = Date.now();
while (Date.now() - tA < 240000) {
  const st = await A.page.evaluate(() => {
    const S = window.SMA_STUDENT, p = S.me, row = S.meRow();
    if (!row) return { gone: true };
    if (S.room.status !== 'playing') return { status: S.room.status };
    if (S.activeQ) return { q: S.activeQ.state, cp: S.activeQ.cp, order: S.activeQ.order };
    if (row.finish_ms != null) return { done: true, cps: row.cp_count, score: row.score };
    return { x: p.x, y: p.y, cps: row.cps, n: row.cp_count };
  });
  if (st.done || st.gone) break;
  if (st.status) { if (held) { await A.page.keyboard.up(KEYS[held]); held = null; } await sleep(200); continue; }
  if (st.q) {
    if (held) { await A.page.keyboard.up(KEYS[held]); held = null; }
    if (st.q === 'ask') {
      const correct = DEFAULT_QUESTIONS[st.cp].c, k = st.order.indexOf(correct);
      if (!wrongDone) { await A.page.locator('.opt').nth((k + 1) % st.order.length).click(); await A.page.waitForSelector('.feedback.no');
        const fb = await A.page.textContent('.feedback.no'); check('Jawapan salah disahkan server & jawapan betul dipaparkan', fb.includes('Jawapan betul: ' + DEFAULT_QUESTIONS[st.cp].o[correct]), fb.trim());
        await A.page.screenshot({ path: SHOTS + '/m3-soalan-salah.png' }); await A.page.click('button:has-text("Cuba lagi")'); wrongDone = true; continue; }
      await A.page.locator('.opt').nth(k).click(); await A.page.waitForSelector('.feedback.ok', { timeout: 5000 }); await A.page.click('button:has-text("Teruskan")');
    } else await sleep(80);
    continue;
  }
  // PAUSE / RESUME dari UI guru selepas 3 checkpoint
  if (st.n === 3 && !paused) {
    paused = true; if (held) { await A.page.keyboard.up(KEYS[held]); held = null; }
    await tp.click('button:has-text("PAUSE")'); await A.page.waitForSelector('text=DIJEDA', { timeout: 5000 });
    const p1 = await A.page.evaluate(() => window.SMA_STUDENT.me.x); await A.page.keyboard.down('ArrowRight'); await sleep(800); await A.page.keyboard.up('ArrowRight');
    const p2 = await A.page.evaluate(() => window.SMA_STUDENT.me.x);
    check('PAUSE guru membekukan murid (UI DIJEDA)', p1 === p2);
    await sleep(1000); await tp.click('button:has-text("RESUME")'); await A.page.waitForSelector('text=DIJEDA', { state: 'detached', timeout: 5000 });
    check('RESUME guru menyambung permainan', true); continue;
  }
  // tangkapan papan pemuka guru di tengah permainan
  if (st.n === 5 && !shotLive) { shotLive = true; await tp.screenshot({ path: SHOTS + '/m4-guru-langsung.png' }); await A.page.screenshot({ path: SHOTS + '/m5-murid-main.png' }); }
  // sambung semula: muat semula halaman murid A selepas 6 checkpoint
  if (st.n === 6 && !reloaded) {
    reloaded = true; if (held) { await A.page.keyboard.up(KEYS[held]); held = null; }
    const before = await A.page.evaluate(() => ({ score: window.SMA_STUDENT.meRow().score, n: window.SMA_STUDENT.meRow().cp_count }));
    await A.page.reload(); await A.page.waitForSelector('.hud', { timeout: 15000 });
    await A.page.waitForFunction(() => window.SMA_STUDENT.meRow() && window.SMA_STUDENT.me.x > 0, null, { timeout: 10000 });
    const after = await A.page.evaluate(() => ({ score: window.SMA_STUDENT.meRow().score, n: window.SMA_STUDENT.meRow().cp_count }));
    check('Muat semula halaman: murid disambung semula dengan progres yang sama', after.score === before.score && after.n === before.n, `skor ${before.score}->${after.score}, cp ${before.n}->${after.n}`); continue;
  }
  const left = CP_TILES.filter((c, i) => !(st.cps & (1 << i)));
  const path = bfsPath(Math.floor(st.x / T), Math.floor(st.y / T), left.length ? left : [FINISH]);
  const nx = path[0] || { x: Math.floor(st.x / T), y: Math.floor(st.y / T) }, ddx = nx.x * T + T / 2 - st.x, ddy = nx.y * T + T / 2 - st.y;
  const dir = Math.abs(ddx) < 2 && Math.abs(ddy) < 2 ? null : Math.abs(ddx) > Math.abs(ddy) ? (ddx > 0 ? 'right' : 'left') : (ddy > 0 ? 'down' : 'up');
  if (dir !== held) { if (held) await A.page.keyboard.up(KEYS[held]); if (dir) await A.page.keyboard.down(KEYS[dir]); held = dir; }
  await sleep(40);
}
if (held) await A.page.keyboard.up(KEYS[held]);
const fin = await A.page.evaluate(() => { const r = window.SMA_STUDENT.meRow(); return { n: r.cp_count, score: r.score, f: r.finish_ms }; });
check('Murid A selesaikan 10 checkpoint & TAMAT (disahkan server)', fin.n === 10 && fin.f != null, `skor ${fin.score}, masa ${(fin.f / 1000).toFixed(1)} s`);
check('Skor murid A dikira oleh server: 60 + 9×100', fin.score === 960, String(fin.score));
await sleep(800);
await A.page.screenshot({ path: SHOTS + '/m6-murid-tamat.png' });

// FPS (headless, tanpa GPU) dengan 33 avatar
async function fps(page, rate) {
  const cdp = await page.context().newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate });
  const v = await page.evaluate(() => new Promise(res => { let n = 0; const s = performance.now(); const f = () => { n++; if (performance.now() - s < 4000) requestAnimationFrame(f); else res(n / ((performance.now() - s) / 1000)); }; requestAnimationFrame(f); }));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 }); return v.toFixed(1);
}
await A.page.click('button:has-text("Lihat peta")').catch(() => {});
console.log(`  FPS murid B (844×390, 33 avatar): CPU 1x ${await fps(B.page, 1)}, CPU 4x ${await fps(B.page, 4)}`);
console.log(`  FPS papan pemuka guru (1280×800, 33 avatar): CPU 1x ${await fps(tp, 1)}`);

// ---------- TAMATKAN SESI ----------
await tp.click('button:has-text("TAMATKAN SESI")');
await B.page.waitForSelector('text=Sesi tamat', { timeout: 6000 });
check('Guru tamatkan sesi → semua murid nampak "Sesi tamat"', true);
await tp.click('button[role=tab]:has-text("Leaderboard")'); await sleep(500);
await tp.screenshot({ path: SHOTS + '/m7-guru-leaderboard.png' });
const teacherTop = await tp.evaluate(() => window.SMA_TEACHER.players.length);
check('Leaderboard guru mengandungi 33 pemain', teacherTop === 33);
botsOn = false; await Promise.race([Promise.all(botRuns), sleep(5000)]);
check('Tiada pembetulan palsu bagi bot jujur', botCorr === 0, String(botCorr));
check('Tiada ralat JavaScript dalam pelayar', errors.length === 0, errors.slice(0, 4).join(' | '));
console.log(`\n${results.filter(Boolean).length}/${results.length} lulus`);
await browser.close(); process.exit(results.every(Boolean) ? 0 : 1);
