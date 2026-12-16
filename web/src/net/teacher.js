// Sesi GURU: log masuk Supabase Auth (e-mel + kata laluan), cipta/urus bilik, pantau langsung.
import { supabase, rpc, errText, TEACHER_POLL_MS } from '../lib/supabase.js';
import { Interp, DIRS } from './interp.js';
import { makeStore } from './store.js';

const perf = () => performance.now();
const ONLINE_MS = 7000;

export const G = makeStore({
  user: null, isTeacher: false, authMsg: '', busy: false,
  rooms: [], room: null, players: [], questions: [], positions: new Map(), online: new Map(),
  offset: 0, gameBase: 0, gameBaseAt: 0, msg: '', channel: null, polling: false, pollStats: { n: 0, fails: 0 },

  async init() {
    const { data } = await supabase.auth.getSession();
    await this.setUser(data.session?.user || null);
    supabase.auth.onAuthStateChange((_e, s) => { if ((s?.user?.id || null) !== (this.user?.id || null)) this.setUser(s?.user || null); });
  },
  async setUser(u) {
    this.user = u && !u.is_anonymous ? u : null; this.isTeacher = false;
    if (this.user) { try { this.isTeacher = await rpc('sm_is_teacher', {}); } catch (e) { this.isTeacher = false; } if (this.isTeacher) await this.loadRooms(); }
    this.emit();
  },
  async login(email, password) {
    this.busy = true; this.authMsg = ''; this.emit();
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password });
    if (error) this.authMsg = /invalid/i.test(error.message) ? 'E-mel atau kata laluan salah.' : /confirm/i.test(error.message) ? 'Sahkan e-mel anda dahulu (semak peti masuk).' : error.message;
    else { const { data } = await supabase.auth.getSession(); await this.setUser(data.session.user); if (!this.isTeacher) this.authMsg = errText('NOT_TEACHER'); }
    this.busy = false; this.emit();
  },
  async signUp(email, password) {
    this.busy = true; this.authMsg = ''; this.emit();
    const { data, error } = await supabase.auth.signUp({ email: email.trim().toLowerCase(), password, options: { emailRedirectTo: location.origin + location.pathname + '#guru' } });
    if (error) this.authMsg = error.message;
    else if (!data.session) this.authMsg = 'Akaun dicipta. Sahkan e-mel anda, kemudian minta pentadbir menambah e-mel ini sebagai guru.';
    else { await this.setUser(data.session.user); if (!this.isTeacher) this.authMsg = 'Akaun dicipta. ' + errText('NOT_TEACHER'); }
    this.busy = false; this.emit();
  },
  async logout() { this.closeRoom(); await supabase.auth.signOut(); this.user = null; this.isTeacher = false; this.emit(); },

  async loadRooms() {
    const { data } = await supabase.from('rooms').select('id,code,status,max_players,created_at').eq('teacher_id', this.user.id).order('created_at', { ascending: false }).limit(10);
    this.rooms = data || [];
  },
  async createRoom(max) {
    this.busy = true; this.msg = ''; this.emit();
    try { const r = await rpc('create_room', { p_max_players: max }); await this.loadRooms(); await this.openRoom(r.id); }
    catch (e) { this.msg = errText(e); }
    this.busy = false; this.emit();
  },
  async openRoom(id) {
    this.closeRoom();
    const { data, error } = await supabase.from('rooms').select('*').eq('id', id).single();
    if (!data) {
      this.msg = /permission denied/i.test(error?.message || '')
        ? 'Pangkalan data belum memberi kebenaran membaca bilik. Jalankan fail SQL kebenaran (20261217000000_grant_select.sql) di Supabase SQL Editor, kemudian cuba lagi.'
        : 'Bilik tidak dapat dibuka: ' + (error?.message || 'tidak dijumpai');
      this.emit(); return;
    }
    this.room = { ...data, start_at_ms: data.start_at ? Date.parse(data.start_at) : null };
    this.positions = new Map(); this.online = new Map();
    await Promise.all([this.loadPlayers(), this.loadQuestions()]);
    this.channel = supabase.channel('teacher-' + id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'players', filter: 'room_id=eq.' + id }, p => {
        if (p.eventType === 'DELETE') this.players = this.players.filter(x => x.id !== p.old.id);
        else { const i = this.players.findIndex(x => x.id === p.new.id); if (i >= 0) this.players[i] = p.new; else this.players.push(p.new); }
        this.players = [...this.players]; this.emit();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'id=eq.' + id }, p => {
        this.room = { ...this.room, ...p.new, start_at_ms: p.new.start_at ? Date.parse(p.new.start_at) : null }; this.emit();
      })
      .subscribe(st => { if (st === 'SUBSCRIBED') this.loadPlayers(); });
    this.polling = true; this.poll();
    this.emit();
  },
  closeRoom() { this.polling = false; if (this.channel) supabase.removeChannel(this.channel); this.channel = null; this.room = null; this.players = []; },
  async loadPlayers() {
    if (!this.room) return;
    const { data } = await supabase.from('players').select('*').eq('room_id', this.room.id);
    if (data) { this.players = data; this.emit(); }
  },
  async loadQuestions() {
    const { data } = await supabase.from('room_questions').select('*').eq('room_id', this.room.id).order('idx');
    this.questions = data || [];
  },
  // Tinjauan posisi langsung (HTTP) — tidak menggunakan kuota mesej Realtime.
  async poll() {
    while (this.polling && this.room) {
      const t0 = perf(), id = this.room.id;
      try {
        const d = await rpc('room_positions', { p_room: id });
        if (!this.room || this.room.id !== id) break;
        const t1 = perf();
        this.offset = d.now_ms - (Date.now() - (t1 - t0) / 2);
        this.gameBase = d.game_ms; this.gameBaseAt = t1 - (t1 - t0) / 2;
        if (this.room.status !== d.status) { this.room.status = d.status; this.loadPlayers(); }
        this.room.start_at_ms = d.start_at_ms;
        for (const [slot, x, y, dir, moving, age, seenAge] of d.positions) {
          let ip = this.positions.get(slot); if (!ip) { ip = new Interp(); this.positions.set(slot, ip); }
          ip.push(t1 - age, x, y, DIRS[dir] || 'down', !!moving, 500);
          this.online.set(slot, seenAge < ONLINE_MS);
        }
        if (++this.pollStats.n % 15 === 0) this.loadPlayers();  // tangkap pemain yang dikeluarkan/keluar
      } catch (e) { this.pollStats.fails++; }
      this.emit();
      await new Promise(r => setTimeout(r, Math.max(50, TEACHER_POLL_MS - (perf() - t0))));
    }
  },
  serverNow() { return Date.now() + this.offset; },
  gameMs() {
    const r = this.room; if (!r || r.status === 'lobby') return 0;
    if (r.status === 'playing' && r.start_at_ms && this.serverNow() < r.start_at_ms) return 0;
    if (this.gameBase === 0 && r.status === 'playing') return Math.max(0, this.serverNow() - r.start_at_ms);
    return this.gameBase + (r.status === 'playing' ? perf() - this.gameBaseAt : 0);
  },
  drawList(dt) {
    const tr = perf() - 900, out = [];
    for (const p of this.players) {
      const ip = this.positions.get(p.slot); if (!ip) continue; const s = ip.sample(tr, dt); if (!s) continue;
      out.push({ key: p.slot, name: p.name, av: p.avatar, x: s.x, y: s.y, dir: s.dir, moving: s.moving, anim: s.anim, offline: !this.online.get(p.slot) });
    }
    return out;
  },
  async act(fn, extra = {}) {
    this.msg = ''; this.busy = true; this.emit();
    try { const r = await rpc(fn, { p_room: this.room.id, ...extra }); if (r && r.status) this.room = { ...this.room, status: r.status, start_at_ms: r.start_at_ms }; await this.loadPlayers(); }
    catch (e) { this.msg = errText(e); }
    this.busy = false; this.emit();
  },
  async saveQuestions(list) {
    try { await rpc('save_questions', { p_room: this.room.id, p_questions: list.map(q => ({ question: q.question, options: q.options, correct: q.correct })) }); await this.loadQuestions(); return ''; }
    catch (e) { return errText(e); }
  },
});
window.SMA_TEACHER = G;
