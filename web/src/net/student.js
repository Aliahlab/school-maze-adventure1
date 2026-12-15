// Sesi MURID: semua keadaan permainan yang penting (skor, checkpoint, status, posisi sah)
// datang daripada server Supabase. Pelayar hanya meramal pergerakan avatar sendiri supaya
// terasa responsif, kemudian server mengesahkan atau membetulkannya.
import { supabase, rpc, errText, SYNC_MS } from '../lib/supabase.js';
import { T, W, START, FINISH, CP_AT, SPEED, hitsWall, moveCollide } from '../game/map.js';
import { Sound, lsSet } from '../game/sound.js';
import { Interp, DIRS } from './interp.js';
import { makeStore, shuffle } from './store.js';

const perf = () => performance.now();
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsDel = k => { try { localStorage.removeItem(k); } catch (e) {} };
const ROOM_KEY = 'smaz-room';
const INTERP_DELAY = SYNC_MS + 400;

export const S = makeStore({
  stage: 'join', busy: false, joinError: '', notice: '',
  room: null, meId: null, mySlot: -1, players: [], pv: null,
  me: { x: 0, y: 0, dir: 'down', moving: false, anim: 0, lastTile: -1 },
  others: new Map(),
  offset: 0, bestRtt: 1e9, gameBase: 0, gameBaseAt: 0,
  samples: [], lastSync: 0, lastHb: 0, inflight: false,
  activeQ: null, finishModal: false, toast: null,
  net: { ok: true, fails: 0 }, channel: null, timer: null,
  joy: { x: 0, y: 0, on: false }, keys: {}, lastBeep: null,

  meRow() { return this.players.find(p => p.id === this.meId) || null; },
  myCps() { const r = this.meRow(); return r ? Array.from({ length: 10 }, (_, i) => (r.cps & (1 << i)) !== 0) : []; },
  serverNow() { return Date.now() + this.offset; },
  countdownMs() { const r = this.room; return r && r.status === 'playing' && r.start_at_ms ? r.start_at_ms - this.serverNow() : 0; },
  running() { return this.room && this.room.status === 'playing' && this.countdownMs() <= 0; },
  gameMs() {
    const r = this.room; if (!r || r.status === 'lobby') return 0;
    if (r.status === 'playing' && this.countdownMs() > 0) return 0;
    if (this.gameBase === 0 && r.status === 'playing') return Math.max(0, this.serverNow() - r.start_at_ms);
    return this.gameBase + (r.status === 'playing' ? perf() - this.gameBaseAt : 0);
  },
  say(text, ms = 2600) { this.toast = { text, until: perf() + ms }; this.emit(); },

  async ensureAuth() {
    const { data } = await supabase.auth.getSession();
    if (data.session) return;
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw new Error(/rate limit/i.test(error.message) ? 'Terlalu banyak log masuk dari rangkaian ini. Minta guru/pentadbir naikkan had "anonymous sign-ins" dalam Supabase.' : error.message);
  },

  async join(code, name, avatar) {
    if (this.busy) return; this.busy = true; this.joinError = ''; this.emit();
    try {
      Sound.init();
      await this.ensureAuth();
      const t0 = perf();
      const res = await rpc('join_room', { p_code: code, p_name: name, p_avatar: avatar });
      this.applyRoom(res.room, t0, perf());
      this.meId = res.player_id;
      lsSet(ROOM_KEY, JSON.stringify({ code: res.room.code, name, avatar }));
      lsSet('smaz-name', name);
      await this.refreshPlayers();
      const row = this.meRow(); this.mySlot = row.slot;
      const { data: pos } = await supabase.from('player_positions').select('x,y').eq('player_id', this.meId).single();
      Object.assign(this.me, { x: pos.x, y: pos.y, lastTile: -1, moving: false });
      if (res.rejoined) this.say('Disambungkan semula. Progres anda dikekalkan.');
      this.subscribe(); this.startTimer();
      this.stage = 'room';
    } catch (e) {
      this.joinError = errText(e);
      if (e.code === 'ROOM_ENDED' || e.code === 'ROOM_NOT_FOUND' || e.code === 'NOT_IN_ROOM') lsDel(ROOM_KEY);
    } finally { this.busy = false; this.emit(); }
  },
  /** Sambung semula automatik selepas muat semula halaman / telefon tidur. */
  async resume() {
    const saved = (() => { try { return JSON.parse(lsGet(ROOM_KEY)); } catch (e) { return null; } })();
    const { data } = await supabase.auth.getSession();
    if (saved && data.session) await this.join(saved.code, saved.name, saved.avatar);
    return saved;
  },

  subscribe() {
    if (this.channel) supabase.removeChannel(this.channel);
    this.channel = supabase.channel('room-' + this.room.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'id=eq.' + this.room.id }, p => {
        const n = p.new; const prev = this.room.status;
        this.room = { ...this.room, status: n.status, start_at_ms: n.start_at ? Date.parse(n.start_at) : null };
        if (n.status !== prev) this.onStatus(prev);
        this.emit();
      })
      .subscribe(st => { if (st === 'SUBSCRIBED') this.heartbeat(); });
  },
  onStatus(prev) {
    const st = this.room.status;
    if (st === 'playing' && prev === 'lobby') { this.gameBase = 0; this.lastBeep = null; this.finishModal = false; this.activeQ = null; this.refreshPlayers(); this.heartbeat(); }
    if (st === 'lobby') { this.activeQ = null; this.finishModal = false; this.refreshPlayers(); this.heartbeat(); }
    if (st === 'paused') { this.joy.on = false; this.keys = {}; }
    if (st === 'ended') { this.activeQ = null; this.refreshPlayers(); }
  },
  applyRoom(r, t0, t1) {
    const rtt = t1 - t0;
    if (rtt < this.bestRtt * 1.5 || rtt < 150) { this.offset = r.now_ms - (Date.now() - rtt / 2); this.bestRtt = Math.min(this.bestRtt, rtt); }
    const prev = this.room && this.room.status;
    this.room = { id: r.id, code: r.code, status: r.status, start_at_ms: r.start_at_ms, max_players: r.max_players };
    this.gameBase = r.game_ms; this.gameBaseAt = t1 - rtt / 2;
    if (prev && prev !== r.status) this.onStatus(prev);
  },
  applyState(d, t0, t1) {
    this.applyRoom(d, t0, t1);
    this.net = { ok: true, fails: 0 };
    if (d.pv !== this.pv) { this.pv = d.pv; this.refreshPlayers(); }
    if (d.positions) this.feed(d.positions, t1);
  },
  feed(list, tRecv) {
    const seen = new Set();
    for (const [slot, x, y, dir, moving, age] of list) {
      seen.add(slot); if (slot === this.mySlot) continue;
      let ip = this.others.get(slot); if (!ip) { ip = new Interp(); this.others.set(slot, ip); }
      ip.push(tRecv - age, x, y, DIRS[dir] || 'down', !!moving, SYNC_MS);
    }
    for (const k of this.others.keys()) if (!seen.has(k)) this.others.delete(k);
  },
  async refreshPlayers() {
    if (!this.room) return;
    const { data, error } = await supabase.from('players').select('id,slot,name,avatar,score,cps,cp_count,attempts,finish_ms,last_cp_ms').eq('room_id', this.room.id);
    if (error) return;
    this.players = data;
    if (this.meId && !data.some(p => p.id === this.meId)) return this.kicked();
    this.emit();
  },
  kicked() { this.cleanup(); lsDel(ROOM_KEY); this.stage = 'join'; this.joinError = 'Anda telah dikeluarkan daripada bilik oleh guru.'; this.emit(); },

  startTimer() {
    clearInterval(this.timer);
    this.timer = setInterval(() => this.netTick(), 100);
  },
  netTick() {
    const t = perf();
    if (this.running() && !this.meRow()?.finish_ms) {
      this.samples.push([Math.round(this.me.x * 10) / 10, Math.round(this.me.y * 10) / 10]);
      if (this.samples.length > 16) this.samples.splice(0, this.samples.length - 16);
      if (t - this.lastSync >= SYNC_MS && !this.inflight) this.sync();
    } else if (t - this.lastHb >= (this.room?.status === 'playing' ? SYNC_MS : 2000) && !this.inflight) this.heartbeat();
    if (this.toast && t > this.toast.until) { this.toast = null; this.emit(); }
  },
  async heartbeat() {
    if (!this.room || this.inflight) return;
    this.inflight = true; this.lastHb = perf();
    const t0 = perf();
    try {
      const d = await rpc(this.room.status === 'playing' || this.room.status === 'paused' ? 'sync_position' : 'heartbeat',
        this.room.status === 'playing' || this.room.status === 'paused' ? { p_room: this.room.id, p_samples: [], p_dir: 0, p_moving: false } : { p_room: this.room.id });
      this.applyState(d, t0, perf());
      if (d.x != null && (!this.running() || d.corrected)) this.snapTo(d.x, d.y);
    } catch (e) { this.netFail(e); } finally { this.inflight = false; this.emit(); }
  },
  async sync() {
    this.inflight = true; this.lastSync = perf();
    const samples = this.samples; this.samples = [];
    if (!samples.length) samples.push([this.me.x, this.me.y]);
    const t0 = perf();
    try {
      const d = await rpc('sync_position', { p_room: this.room.id, p_samples: samples, p_dir: DIRS.indexOf(this.me.dir), p_moving: this.me.moving });
      this.applyState(d, t0, perf());
      if (d.corrected) { this.snapTo(d.x, d.y); this.say('Posisi dibetulkan oleh server.', 1500); }
      else if (!this.running()) this.snapTo(d.x, d.y);
    } catch (e) { this.samples = samples.concat(this.samples).slice(-16); this.netFail(e); }
    finally { this.inflight = false; }
  },
  async flush() { while (this.inflight) await new Promise(r => setTimeout(r, 20)); this.samples.push([this.me.x, this.me.y]); await this.sync(); },
  snapTo(x, y) { if (Math.hypot(this.me.x - x, this.me.y - y) > 0.5) { this.me.x = x; this.me.y = y; this.me.lastTile = -1; } },
  netFail(e) {
    if (e.code === 'NOT_IN_ROOM') return this.kicked();
    this.net = { ok: false, fails: this.net.fails + 1, msg: errText(e) }; this.emit();
  },

  // ---------- pergerakan setempat (ramalan klien) ----------
  update(dt) {
    const m = this.me, row = this.meRow();
    if (!this.running() || !row || row.finish_ms != null || this.activeQ) { m.moving = false; return; }
    const k = this.keys; let ix = (k.right ? 1 : 0) - (k.left ? 1 : 0), iy = (k.down ? 1 : 0) - (k.up ? 1 : 0), mag = ix || iy ? 1 : 0;
    if (!mag && this.joy.on) { ix = this.joy.x; iy = this.joy.y; mag = Math.hypot(ix, iy); }
    if (mag < .25) { m.moving = false; return; }
    let dx = 0, dy = 0;
    if (Math.abs(ix) >= Math.abs(iy)) dx = Math.sign(ix); else dy = Math.sign(iy);
    const sp = SPEED * Math.min(1, .5 + mag * .6) * dt;
    if (dx) { const c = Math.floor(m.y / T) * T + T / 2, d = Math.max(-sp, Math.min(sp, c - m.y)); if (!hitsWall(m.x, m.y + d)) m.y += d; }
    else { const c = Math.floor(m.x / T) * T + T / 2, d = Math.max(-sp, Math.min(sp, c - m.x)); if (!hitsWall(m.x + d, m.y)) m.x += d; }
    const r = moveCollide(m.x, m.y, dx * sp, dy * sp), moved = Math.hypot(r.x - m.x, r.y - m.y);
    m.x = r.x; m.y = r.y; m.dir = dx > 0 ? 'right' : dx < 0 ? 'left' : dy > 0 ? 'down' : 'up';
    m.moving = moved > .05; if (m.moving) m.anim += dt * 13;
    this.tileEvents();
  },
  tileEvents() {
    const m = this.me, tx = Math.floor(m.x / T), ty = Math.floor(m.y / T), key = ty * W + tx;
    if (key === m.lastTile) return; m.lastTile = key;
    const cp = CP_AT.get(key), cps = this.myCps();
    if (cp != null && !cps[cp]) { m.x = tx * T + T / 2; m.y = ty * T + T / 2; m.moving = false; this.openCheckpoint(cp); return; }
    if (tx === FINISH.x && ty === FINISH.y) {
      const n = cps.filter(Boolean).length;
      if (n === 10) this.finish(); else { Sound.play('blocked'); this.say('Selesaikan semua 10 checkpoint dahulu (' + n + '/10).'); }
    }
  },
  retrigger(ms) { setTimeout(() => { this.me.lastTile = -1; }, ms); },

  // ---------- checkpoint (disahkan server) ----------
  async openCheckpoint(cp) {
    this.activeQ = { cp, state: 'loading' }; this.joy.on = false; this.keys = {}; this.emit();
    try {
      await this.flush();
      const q = await rpc('open_checkpoint', { p_room: this.room.id, p_cp: cp });
      this.activeQ = { cp, place: q.place, question: q.question, options: q.options, attempts: q.attempts, order: q.options.map((_, i) => i), state: 'ask', chosen: null };
    } catch (e) {
      this.activeQ = null;
      if (e.code === 'CHECKPOINT_DONE') this.refreshPlayers();
      else { if (e.code !== 'NOT_RUNNING') this.say(errText(e)); this.retrigger(e.code === 'NOT_RUNNING' ? 300 : 1200); }
    }
    this.emit();
  },
  async answer(k) {
    const q = this.activeQ; if (!q || q.state !== 'ask' || !this.running()) return;
    q.chosen = k; q.state = 'sending'; this.emit();
    try {
      const r = await rpc('submit_answer', { p_room: this.room.id, p_cp: q.cp, p_choice: q.order[k] });
      if (r.correct) {
        q.state = 'right'; q.pts = r.points; Sound.play('correct'); Sound.play('checkpoint');
        const row = this.meRow(); if (row) { row.score = r.score; row.cps = r.cps; row.cp_count = (row.cp_count || 0) + 1; }
        this.refreshPlayers();
      } else { q.state = 'wrong'; q.correctIndex = r.correct_index; q.attempts = r.attempts; Sound.play('wrong'); }
    } catch (e) { q.state = 'ask'; q.chosen = null; this.say(errText(e)); }
    this.emit();
  },
  retry() { const q = this.activeQ; if (!q || q.state !== 'wrong') return; q.order = shuffle(q.options.map((_, i) => i)); q.state = 'ask'; q.chosen = null; this.emit(); },
  closeQ() { if (this.activeQ && this.activeQ.state === 'right') { this.activeQ = null; this.emit(); } },
  async finish() {
    try {
      await this.flush();
      await rpc('finish_game', { p_room: this.room.id });
      Sound.play('finish'); this.finishModal = true; await this.refreshPlayers();
    } catch (e) { this.say(errText(e)); this.retrigger(1200); }
    this.emit();
  },

  async leave() {
    const id = this.room?.id; this.cleanup(); lsDel(ROOM_KEY); this.stage = 'join'; this.emit();
    if (id) try { await rpc('leave_room', { p_room: id }); } catch (e) {}
  },
  cleanup() {
    clearInterval(this.timer); this.timer = null;
    if (this.channel) supabase.removeChannel(this.channel); this.channel = null;
    Object.assign(this, { room: null, meId: null, mySlot: -1, players: [], pv: null, activeQ: null, finishModal: false, samples: [], inflight: false });
    this.others = new Map();
  },

  /** Senarai avatar untuk dilukis (posisi sendiri = ramalan; lain = interpolasi). */
  drawList(dt) {
    const out = [], tr = perf() - INTERP_DELAY, bySlot = new Map(this.players.map(p => [p.slot, p]));
    for (const [slot, ip] of this.others) {
      const p = bySlot.get(slot); if (!p) continue; const s = ip.sample(tr, dt); if (!s) continue;
      out.push({ key: slot, name: p.name, av: p.avatar, x: s.x, y: s.y, dir: s.dir, moving: s.moving, anim: s.anim });
    }
    const me = this.meRow();
    if (me) out.push({ key: 'me', name: me.name, av: me.avatar, x: this.me.x, y: this.me.y, dir: this.me.dir, moving: this.me.moving, anim: this.me.anim, isMe: true });
    return out;
  },
});
window.SMA_STUDENT = S; // untuk ujian automatik
