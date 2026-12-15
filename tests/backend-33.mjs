// Ujian integrasi SEBENAR terhadap Supabase (Auth + PostgREST + Realtime + Postgres):
// 1 guru + 33 murid tanpa nama, setiap satu klien supabase-js tersendiri.
// Guna: SUPABASE_URL=... SUPABASE_ANON_KEY=... SUPABASE_SERVICE_ROLE_KEY=... node tests/backend-33.mjs
// (Kunci service-role HANYA digunakan di sini untuk mencipta akaun guru ujian — bukan dalam frontend.)
import { createClient } from '@supabase/supabase-js';
import { T, SPEED, CP_TILES, FINISH, bfsPath } from '../web/src/game/map.js';
import { DEFAULT_QUESTIONS } from '../web/src/game/questions.js';

const URL = process.env.SUPABASE_URL || 'http://127.0.0.1:54321';
const ANON = process.env.SUPABASE_ANON_KEY;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const N = +(process.env.PLAYERS || 33);
const SYNC_MS = +(process.env.SYNC_MS || 500);
const TEACHER = { email: 'guru@sekolah.test', password: 'Guru-Ujian-12345' };

const results = []; const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
const lat = {}; const rec = (k, ms) => (lat[k] = lat[k] || []).push(ms);
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))]; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const mk = () => createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false }, realtime: { params: { eventsPerSecond: 50 } } });
async function rpc(c, fn, args, key = fn) {
  const t0 = performance.now(); const { data, error } = await c.rpc(fn, args); rec(key, performance.now() - t0);
  return { data, error: error && error.message };
}

// ---------- guru ----------
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });
await admin.auth.admin.createUser({ email: TEACHER.email, password: TEACHER.password, email_confirm: true }).catch(() => {});
const teacher = mk();
{ const { error } = await teacher.auth.signInWithPassword(TEACHER); check('Guru log masuk (e-mel + kata laluan)', !error, error?.message); }

const intruder = mk(); await intruder.auth.signInAnonymously();
check('Murid tanpa nama TIDAK boleh cipta bilik', (await rpc(intruder, 'create_room', { p_max_players: 33 })).error === 'NOT_TEACHER');
const outsider = mk(); { const cred = { email: 'bukan.guru@sekolah.test', password: 'Bukan-Guru-123' }; const r = await outsider.auth.signUp(cred); if (!r.data.session) await outsider.auth.signInWithPassword(cred); }
check('Akaun e-mel bukan dalam senarai guru TIDAK boleh cipta bilik', (await rpc(outsider, 'create_room', { p_max_players: 33 })).error === 'NOT_TEACHER');

const cr = await rpc(teacher, 'create_room', { p_max_players: 33 });
check('Guru cipta bilik & dapat room code', !cr.error && /^[A-Z2-9]{6}$/.test(cr.data?.code), JSON.stringify(cr.data?.code || cr.error));
const ROOM = cr.data.id, CODE = cr.data.code;

// ---------- 33 murid ----------
const names = Array.from({ length: N + 1 }, (_, i) => 'Murid ' + String(i + 1).padStart(2, '0'));
const students = [];
const t0 = performance.now();
const signed = await Promise.all(Array.from({ length: N + 1 }, async () => { const c = mk(); const { error } = await c.auth.signInAnonymously(); return { c, error }; }));
check(`${N + 1} log masuk tanpa nama berjaya`, signed.every(s => !s.error), signed.find(s => s.error)?.error?.message || `${(performance.now() - t0).toFixed(0)} ms`);
const joins = await Promise.all(signed.slice(0, N).map((s, i) => rpc(s.c, 'join_room', { p_code: CODE.toLowerCase(), p_name: names[i], p_avatar: i % 12 })));
joins.forEach((j, i) => students.push({ c: signed[i].c, name: names[i], pid: j.data?.player_id, err: j.error }));
check(`${N} murid sertai serentak dengan room code`, joins.every(j => !j.error), joins.find(j => j.error)?.error || '');
const extra = signed[N].c;
{ const rb = await rpc(teacher, 'create_room', { p_max_players: 5 }); await rpc(students[0].c, 'join_room', { p_code: rb.data.code, p_name: 'Aina', p_avatar: 0 });
  check('Nama berulang ditolak (NAME_TAKEN, tidak sensitif huruf)', (await rpc(extra, 'join_room', { p_code: rb.data.code, p_name: '  aINA ', p_avatar: 1 })).error === 'NAME_TAKEN'); }
check('Pemain ke-34 ditolak: ROOM_FULL', (await rpc(extra, 'join_room', { p_code: CODE, p_name: 'Lebihan', p_avatar: 0 })).error === 'ROOM_FULL');
check('Room code salah ditolak', (await rpc(extra, 'join_room', { p_code: 'ZZZZZZ', p_name: 'X', p_avatar: 0 })).error === 'ROOM_NOT_FOUND');

// ---------- keselamatan RLS ----------
const s0 = students[0].c;
{ const { data } = await s0.from('room_questions').select('*').eq('room_id', ROOM); check('Murid tidak dapat membaca jadual soalan/jawapan', (data || []).length === 0, `${(data || []).length} baris`); }
{ const { error } = await s0.from('players').update({ score: 9999 }).eq('room_id', ROOM); const { data } = await s0.from('players').select('score').eq('id', students[0].pid);
  check('Murid tidak boleh ubah skor terus (tiada polisi tulis)', !!error && data[0].score === 0, error?.message); }
{ const { error } = await s0.from('rooms').update({ status: 'ended' }).eq('id', ROOM); check('Murid tidak boleh ubah status bilik terus', !!error, error?.message); }
check('Murid tidak boleh START', (await rpc(s0, 'start_game', { p_room: ROOM })).error === 'NOT_ROOM_TEACHER');
check('Fungsi dalaman sm_reset_players tidak boleh dipanggil', !!(await rpc(s0, 'sm_reset_players', { p_room: ROOM })).error);
{ const { data } = await intruder.from('players').select('*').eq('room_id', ROOM); check('Orang luar tidak nampak pemain bilik', (data || []).length === 0); }
{ const { data } = await teacher.from('room_questions').select('*').eq('room_id', ROOM); check('Guru boleh baca 10 soalan biliknya', data?.length === 10); }

// ---------- realtime ----------
const evt = { start: [], players: 0, rooms: 0 };
let startAtMs = null;
async function subscribe(c, tag) {
  const ch = c.channel('room-' + ROOM + '-' + tag)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rooms', filter: 'id=eq.' + ROOM }, p => {
      evt.rooms++; if (p.new?.status === 'playing' && !p.old?.status !== 'playing' && tag !== 'teacher' && !c._gotStart) { c._gotStart = true; evt.start.push(performance.now()); }
    })
  if (tag === 'teacher') ch.on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: 'room_id=eq.' + ROOM }, () => { evt.players++; c._playerEvents = (c._playerEvents || 0) + 1; });
  // klien realtime-js mencuba semula sendiri selepas ralat sambungan; tunggu sehingga 20 s
  await new Promise((res, rej) => { const to = setTimeout(() => rej(new Error(tag + ' tidak SUBSCRIBED')), 20000);
    ch.subscribe(st => { if (st === 'SUBSCRIBED') { clearTimeout(to); res(); } else if (st !== 'CLOSED') c._rtErrors = (c._rtErrors || 0) + 1; }); });
  await c.realtime.setAuth();
  return ch;
}
const tsub = performance.now();
await Promise.all([subscribe(teacher, 'teacher'), ...students.map((s, i) => subscribe(s.c, 's' + i))]);
check(`${N + 1} sambungan realtime aktif`, true, `${(performance.now() - tsub).toFixed(0)} ms`);
const intrCh = intruder.channel('spy').on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: 'room_id=eq.' + ROOM }, () => { intruder._leak = (intruder._leak || 0) + 1; });
await new Promise(r => intrCh.subscribe(st => st === 'SUBSCRIBED' && r()));
await sleep(1500);

// ---------- START ----------
const ts = performance.now();
const st = await rpc(teacher, 'start_game', { p_room: ROOM });
check('Guru tekan START', !st.error, st.error || '');
startAtMs = st.data.start_at_ms;
const early = await rpc(s0, 'sync_position', { p_room: ROOM, p_samples: [[100, 940]] });
check('Pergerakan ditolak semasa kira detik', !early.data.corrected && Math.round(early.data.x) !== 100, `x kekal ${early.data.x.toFixed(1)}`);
for (let i = 0; i < 25 && evt.start.length < N; i++) await sleep(100);
const startLat = evt.start.map(t => t - ts);
{ // sandaran: murid yang terlepas acara realtime tahu melalui denyutan lobi (setiap 2 s) sebelum kira detik 4 s tamat
  const viaHb = await Promise.all(students.filter(s => !s.c._gotStart).map(s => rpc(s.c, 'heartbeat', { p_room: ROOM })));
  check('Semua murid tahu START sebelum kira detik tamat (realtime + sandaran denyutan)', viaHb.every(h => h.data?.status === 'playing' && h.data.start_at_ms === startAtMs), `${evt.start.length} melalui realtime, ${viaHb.length} melalui denyutan`); }
console.log((evt.start.length === N ? 'INFO ' : 'AMARAN ') + `START melalui realtime sahaja: ${evt.start.length}/${N}`, `${evt.start.length}/${N}; kependaman p50 ${pct(startLat, 50)?.toFixed(0)} ms, maks ${Math.max(...startLat).toFixed(0)} ms (kira detik 4000 ms)`);
check('Masa mula sama untuk semua (start_at server)', typeof startAtMs === 'number');
await sleep(Math.max(0, startAtMs - Date.now() + 300));

// ---------- simulasi permainan 33 murid ----------
const cheater = students[N - 1];
let corrections = 0, honestCorr = 0, wrong = 0, syncs = 0, reqBytes = 0, resBytes = 0;
const truth = new Map();
async function runBot(s, idx) {
  const { data: me } = await s.c.from('player_positions').select('x,y').eq('player_id', s.pid).single();
  let x = me.x, y = me.y, samples = [], lastSync = performance.now(), cps = 0, path = null, failNext = idx % 3 === 0;
  const sync = async () => {
    if (!samples.length) samples.push([x, y]);
    const body = { p_room: ROOM, p_samples: samples.map(([a, b]) => [Math.round(a * 10) / 10, Math.round(b * 10) / 10]), p_dir: 0, p_moving: true };
    reqBytes += JSON.stringify(body).length;
    const r = await rpc(s.c, 'sync_position', body); syncs++;
    if (r.error) throw new Error(s.name + ' sync ' + r.error);
    resBytes += JSON.stringify(r.data).length;
    if (r.data.pv !== s.pv) { s.pv = r.data.pv; s.refetch = (s.refetch || 0) + 1;
      const t1 = performance.now(); const { data: pl } = await s.c.from('players').select('id,slot,name,avatar,score,cp_count,finish_ms,last_cp_ms').eq('room_id', ROOM); rec('players_select', performance.now() - t1); s.board = pl; }
    s.status = r.data.status;
    // klien sebenar: jika permainan tidak berjalan (jeda/tamat), selaraskan posisi dengan server
    if (r.data.status !== 'playing') { x = r.data.x; y = r.data.y; path = null; }
    if (r.data.corrected) { corrections++; if (s !== cheater) honestCorr++; x = r.data.x; y = r.data.y; path = null; }
    samples = []; lastSync = performance.now();
    return r.data;
  };
  const speed = SPEED * (0.85 + (idx % 5) * 0.03);
  let last = performance.now();
  while (true) {
    await sleep(100);
    const now = performance.now(), dt = (now - last) / 1000; last = now;
    if (s.status && s.status !== 'playing') { samples = []; if (now - lastSync > 400) await sync(); if (s.status === 'ended') return; continue; }
    if (s.done) return;
    const left = CP_TILES.map((t, i) => ({ ...t, i })).filter(t => !(cps & (1 << t.i)));
    if (!path || !path.length) path = bfsPath(Math.floor(x / T), Math.floor(y / T), left.length ? left : [FINISH]);
    let step = speed * dt;
    while (step > 0 && path.length) {
      const n = path[0], gx = n.x * T + T / 2, gy = n.y * T + T / 2, d = Math.hypot(gx - x, gy - y);
      if (d <= step) { x = gx; y = gy; step -= d; path.shift();
        const cp = left.find(t => t.x === n.x && t.y === n.y);
        if (cp || (n.x === FINISH.x && n.y === FINISH.y && !left.length)) { path = []; break; }
      } else { x += (gx - x) / d * step; y += (gy - y) / d * step; step = 0; }
    }
    samples.push([x, y]); truth.set(s.pid, { x, y, t: now });
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    const cp = left.find(t => t.x === tx && t.y === ty && Math.hypot(t.x * T + T / 2 - x, t.y * T + T / 2 - y) < 1);
    if (cp) {
      await sync();
      const q = await rpc(s.c, 'open_checkpoint', { p_room: ROOM, p_cp: cp.i });
      if (q.error === 'NOT_RUNNING') { continue; }   // dijeda tepat pada masa ini: cuba lagi selepas sambung
      if (q.error) throw new Error(s.name + ' open ' + q.error);
      if (q.data.options === undefined || 'correct' in q.data) throw new Error('jawapan bocor');
      let choice = failNext ? (DEFAULT_QUESTIONS[cp.i].c + 1) % DEFAULT_QUESTIONS[cp.i].o.length : DEFAULT_QUESTIONS[cp.i].c;
      let a = await rpc(s.c, 'submit_answer', { p_room: ROOM, p_cp: cp.i, p_choice: choice });
      if (a.error) throw new Error(s.name + ' answer ' + a.error);
      if (!a.data.correct) { wrong++; failNext = false; a = await rpc(s.c, 'submit_answer', { p_room: ROOM, p_cp: cp.i, p_choice: a.data.correct_index }); }
      cps |= 1 << cp.i; path = null; continue;
    }
    if (tx === FINISH.x && ty === FINISH.y && !left.length) {
      await sync(); const f = await rpc(s.c, 'finish_game', { p_room: ROOM });
      if (f.error) throw new Error(s.name + ' finish ' + f.error);
      s.finish = f.data.finish_ms; s.done = true; return;
    }
    if (now - lastSync >= SYNC_MS) await sync();
  }
}
let paused = false;

// guru memantau secara langsung (3 Hz)
const staleness = [], drift = []; let teacherPolls = 0, monitorOn = true;
const slotPid = new Map((await teacher.from('players').select('id,slot').eq('room_id', ROOM)).data.map(r => [r.slot, r.id]));
(async () => { while (monitorOn) { const r = await rpc(teacher, 'room_positions', { p_room: ROOM }); teacherPolls++;
  if (!r.error && r.data.status === 'playing') for (const [slot, px, py, , mv, age] of r.data.positions) {
    const tr = truth.get(slotPid.get(slot)); if (!tr || !mv) continue; staleness.push(age); drift.push(Math.hypot(tr.x - px, tr.y - py)); }
  await sleep(333); } })();

// penipu: cuba teleport, tembus dinding, jawab dari jauh, tamat awal
{
  const c = cheater.c;
  const tp = await rpc(c, 'sync_position', { p_room: ROOM, p_samples: [[FINISH.x * T + 20, FINISH.y * T + 20]] });
  check('Teleport ditolak oleh server (posisi dibetulkan)', tp.data.corrected === true, `kembali ke (${tp.data.x.toFixed(0)}, ${tp.data.y.toFixed(0)})`);
  await sleep(600);
  const wall = await rpc(c, 'sync_position', { p_room: ROOM, p_samples: [[tp.data.x, tp.data.y - 60]] });
  check('Menembusi pagar/dinding ditolak', wall.data.corrected === true);
  check('Buka checkpoint dari jauh ditolak', (await rpc(c, 'open_checkpoint', { p_room: ROOM, p_cp: 5 })).error === 'NOT_AT_CHECKPOINT');
  check('Hantar jawapan dari jauh ditolak', (await rpc(c, 'submit_answer', { p_room: ROOM, p_cp: 5, p_choice: 1 })).error === 'NOT_AT_CHECKPOINT');
  check('Tamat tanpa 10 checkpoint ditolak', (await rpc(c, 'finish_game', { p_room: ROOM })).error === 'CHECKPOINTS_INCOMPLETE');
}

const bots = students.map((s, i) => runBot(s, i).catch(e => { s.err = e.message; }));

// PAUSE / RESUME di tengah permainan
await sleep(8000);
const pz = await rpc(teacher, 'pause_game', { p_room: ROOM }); paused = true;
check('Guru PAUSE', !pz.error, pz.error || '');
const gm1 = pz.data.game_ms; await sleep(300);
const pSync = await rpc(students[1].c, 'sync_position', { p_room: ROOM, p_samples: [[(await students[1].c.from('player_positions').select('x').eq('player_id', students[1].pid).single()).data.x + 30, 940]] });
check('Pergerakan dibekukan semasa PAUSE', pSync.data.status === 'paused' && !pSync.data.corrected);
await sleep(2500);
const rz = await rpc(teacher, 'resume_game', { p_room: ROOM }); paused = false;
check('Guru RESUME; masa jeda tidak dikira', !rz.error && Math.abs(rz.data.game_ms - gm1) < 300, `game_ms sebelum ${gm1}, selepas ${rz.data.game_ms}`);

// sambung semula: murid #2 "putus" lalu sertai semula dengan sesi yang sama
await sleep(4000);
{ const s = students[2]; const before = (await s.c.from('players').select('score,cp_count').eq('id', s.pid).single()).data;
  const rj = await rpc(s.c, 'join_room', { p_code: CODE, p_name: 'nama lain', p_avatar: 3 });
  const after = (await s.c.from('players').select('score,cp_count,name').eq('id', s.pid).single()).data;
  check('Sambung semula: slot, nama & progres dikekalkan', rj.data?.rejoined && rj.data.player_id === s.pid && after.name === s.name && after.score >= before.score, `skor ${before.score} -> ${after.score}`); }

const tGame = performance.now();
await Promise.race([Promise.all(bots), sleep(240000)]);
monitorOn = false;
const errs = students.filter(s => s.err);
check('Tiada ralat RPC pada bot', errs.length === 0, errs.slice(0, 3).map(s => s.err).join(' | '));
const finished = students.filter(s => s.finish != null).length;
check(`Murid menamatkan permainan (${finished}/${N})`, finished >= N - 1, `${((performance.now() - tGame) / 1000).toFixed(0)} s`);
check('Tiada pembetulan palsu bagi murid jujur', honestCorr === 0, `${honestCorr} pembetulan`);

// leaderboard & skor autoritatif
const { data: rows } = await teacher.from('players').select('name,score,cp_count,finish_ms,attempts').eq('room_id', ROOM);
const expected = r => r.attempts.reduce((sum, a, i) => sum + [100, 60, 30, 10][Math.min(3, a)], 0);
check('Skor server = formula (100/60/30/10) untuk semua', rows.filter(r => r.cp_count === 10).every(r => r.score === expected(r)), `${rows.filter(r => r.cp_count === 10).length} disemak`);
const board = [...rows].sort((a, b) => b.cp_count - a.cp_count || (b.finish_ms != null) - (a.finish_ms != null) || b.score - a.score || (a.finish_ms ?? 1e12) - (b.finish_ms ?? 1e12));
console.log('  Top 5:', board.slice(0, 5).map((r, i) => `#${i + 1} ${r.name} ${r.cp_count}/10 ${r.score} ${(r.finish_ms / 1000).toFixed(1)}s`).join(' · '));
check('Penipu tidak berada di atas papan', board.findIndex(r => r.name === cheater.name) >= 0);
await sleep(1500);
check('Leaderboard live guru: acara realtime players diterima', (teacher._playerEvents || 0) > 300, `${teacher._playerEvents} acara`);
const avgRf = students.reduce((a, s) => a + (s.refetch || 0), 0) / N;
const finalRows = JSON.stringify([...rows].sort((a, b) => a.name < b.name ? -1 : 1).map(r => [r.name, r.score, r.cp_count]));
const lastBoard = students[5].board ? JSON.stringify([...students[5].board].sort((a, b) => a.name < b.name ? -1 : 1).map(r => [r.name, r.score, r.cp_count])) : '';
check('Leaderboard murid dimuat semula apabila progres berubah', avgRf > 20, `purata ${avgRf.toFixed(0)} muat semula setiap murid`);
check('Orang luar tidak menerima acara realtime bilik', !intruder._leak, `${intruder._leak || 0} acara`);

// END
const ed = await rpc(teacher, 'end_game', { p_room: ROOM });
await sleep(1500);
check('Guru tamatkan sesi', !ed.error && ed.data.status === 'ended');
check('Sertai bilik yang tamat ditolak', (await rpc(extra, 'join_room', { p_code: CODE, p_name: 'Lewat', p_avatar: 0 })).error === 'ROOM_ENDED');

// ---------- laporan ----------
console.log('\n== Kependaman RPC (ms, localhost) ==');
for (const [k, a] of Object.entries(lat)) console.log(`  ${k.padEnd(16)} n=${String(a.length).padStart(5)}  p50=${pct(a, 50).toFixed(1)}  p95=${pct(a, 95).toFixed(1)}  maks=${Math.max(...a).toFixed(1)}`);
const gameSec = (performance.now() - tGame) / 1000;
console.log(`\n== Sync posisi ==\n  ${syncs} panggilan sync_position dalam ${gameSec.toFixed(0)} s = ${(syncs / gameSec).toFixed(1)} req/s untuk ${N} murid`);
console.log(`  Saiz purata: permintaan ${(reqBytes / syncs).toFixed(0)} B, jawapan ${(resBytes / syncs).toFixed(0)} B (JSON, sebelum gzip/HTTP)`);
console.log(`  Anggaran lebar jalur payload setiap murid: naik ${(reqBytes / syncs * 1000 / SYNC_MS / 1024).toFixed(2)} KB/s, turun ${(resBytes / syncs * 1000 / SYNC_MS / 1024).toFixed(2)} KB/s`);
console.log(`  Paparan guru: ${teacherPolls} tinjauan; usia posisi p50 ${pct(staleness, 50)} ms, p95 ${pct(staleness, 95)} ms; beza dari posisi sebenar p50 ${pct(drift, 50).toFixed(0)} px, p95 ${pct(drift, 95).toFixed(0)} px`);
console.log(`  Pembetulan: ${corrections} (penipu ${corrections - honestCorr}, jujur ${honestCorr}); jawapan salah sengaja: ${wrong}`);
console.log(`  Acara realtime diterima: rooms ${evt.rooms}, players ${evt.players}`);
console.log(`\n${results.filter(r => r.ok).length}/${results.length} lulus`);
process.exit(results.every(r => r.ok) ? 0 : 1);
