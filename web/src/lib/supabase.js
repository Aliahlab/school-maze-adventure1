import { createClient } from '@supabase/supabase-js';

// HANYA URL projek dan kunci awam (anon / publishable) dibenarkan di frontend.
// Kunci ini selamat didedahkan kerana semua akses dikawal oleh RLS + fungsi RPC di server.
// JANGAN letak SUPABASE_SERVICE_ROLE_KEY / secret key di sini atau dalam fail .env frontend.
// Sumber konfigurasi (mengikut keutamaan):
//  1. Nilai binaan (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY), contohnya GitHub Actions.
//  2. Parameter pautan murid (?s=<project-ref>&k=<kunci-awam>), yang disimpan dalam pelayar.
//  3. Nilai yang dimasukkan guru di skrin Tetapan (#tetapan), yang disimpan dalam pelayar.
// Ini membolehkan SATU fail index.html dideploy tanpa membina semula.
const CFG_KEY = 'smaz-config';
export function looksSecret(k) {
  if (k.startsWith('sb_secret_')) return true;
  try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch (e) { return false; }
}
// Terima Project URL, alamat dashboard (supabase.com/dashboard/project/<ref>) atau Project ID sahaja.
export function parseProjectUrl(v) {
  v = String(v || '').trim();
  let m = v.match(/^https:\/\/([a-z0-9-]+)\.supabase\.(co|in)\/?/i);
  if (m) return 'https://' + m[1].toLowerCase() + '.supabase.' + m[2].toLowerCase();
  m = v.match(/\/project\/([a-z0-9]{20})(?:[/?#]|$)/i) || v.match(/^([a-z0-9]{20})$/i);
  if (m) return 'https://' + m[1].toLowerCase() + '.supabase.co';
  m = v.match(/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i) || v.match(/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/i); // hos sendiri / tempatan
  return m ? v.replace(/\/$/, '') : null;
}
function readStored() { try { const c = JSON.parse(localStorage.getItem(CFG_KEY)); if (c && c.url && c.key) return c; } catch (e) {} return null; }
export function saveConfig(url, key) { localStorage.setItem(CFG_KEY, JSON.stringify({ url, key })); }
export function clearConfig() { try { localStorage.removeItem(CFG_KEY); } catch (e) {} }
const BUILT = Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY);
// Tetapan yang DIBENAMKAN dalam fail index.html (butang "Muat turun fail siap" di papan pemuka guru).
const EMB = (() => { try { const c = window.SMA_CONFIG; const u = c && parseProjectUrl(c.url); return u && c.key && !looksSecret(c.key) ? { url: u, key: c.key } : null; } catch (e) { return null; } })();
function resolve() {
  if (BUILT) return { url: import.meta.env.VITE_SUPABASE_URL, key: import.meta.env.VITE_SUPABASE_ANON_KEY };
  if (EMB) return EMB;
  const q = new URLSearchParams(location.search), s = q.get('s'), k = q.get('k');
  if (s && k) {
    const u = parseProjectUrl(s);
    if (u && !looksSecret(k)) {
      try { saveConfig(u, k); } catch (e) {}
      // Buang s & k daripada bar alamat supaya pautan yang disalin semula kekal pendek.
      q.delete('s'); q.delete('k');
      try { history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); } catch (e) {}
      return { url: u, key: k };
    }
  }
  return readStored() || { url: '', key: '' };
}
const cfg = resolve();
const url = cfg.url, key = cfg.key;
export const configured = Boolean(url && key);
export const builtConfig = BUILT || !!EMB; // tetapan sudah tetap dalam fail: tiada skrin Tetapan, pautan murid pendek
export const configKey = key;
export const configUrl = url;
// Pautan murid membawa konfigurasi apabila ia tidak dibina ke dalam fail.
export function shareParams() {
  if (BUILT || EMB || !configured) return '';
  const m = url.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co$/);
  return '&s=' + encodeURIComponent(m ? m[1] : url) + '&k=' + encodeURIComponent(key);
}
if (configured && looksSecret(key)) { clearConfig(); throw new Error('Kunci yang diberi ialah kunci service-role/secret. Gunakan kunci anon/publishable sahaja.'); }
export const supabase = configured ? createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'smaz-auth' },
  realtime: { params: { eventsPerSecond: 20 } },
}) : null;

export const SYNC_MS = Math.max(250, +(import.meta.env.VITE_SYNC_INTERVAL_MS || 500));
export const TEACHER_POLL_MS = Math.max(250, +(import.meta.env.VITE_TEACHER_POLL_MS || 333));

const MSG = {
  ROOM_NOT_FOUND: 'Room code tidak dijumpai. Semak semula kod daripada guru.',
  ROOM_FULL: 'ROOM FULL — bilik ini sudah penuh.',
  ROOM_ENDED: 'Sesi ini sudah ditamatkan oleh guru.',
  NAME_TAKEN: 'Nama itu sudah digunakan dalam bilik ini. Pilih nama lain.',
  BAD_NAME: 'Nama mengandungi aksara yang tidak dibenarkan.',
  BAD_NAME_LENGTH: 'Nama mesti 2 hingga 16 huruf.',
  BAD_AVATAR: 'Pilih avatar yang sah.',
  NOT_TEACHER: 'Akaun ini belum didaftarkan sebagai guru. Minta pentadbir menambah e-mel anda ke jadual teachers.',
  NOT_ROOM_TEACHER: 'Anda bukan guru bagi bilik ini.',
  NOT_IN_ROOM: 'Anda tiada lagi dalam bilik ini (mungkin dikeluarkan oleh guru).',
  NOT_RUNNING: 'Permainan tidak sedang berjalan.',
  NOT_AT_CHECKPOINT: 'Server belum mengesahkan anda berada di checkpoint ini. Cuba bergerak sedikit.',
  CHECKPOINTS_INCOMPLETE: 'Selesaikan semua 10 checkpoint dahulu.',
  NOT_AT_FINISH: 'Server belum mengesahkan anda di garisan TAMAT.',
  ONLY_IN_LOBBY: 'Hanya boleh dilakukan ketika di lobi.',
  NO_PLAYERS: 'Belum ada murid dalam bilik.',
  NOT_PLAYING: 'Permainan tidak sedang berjalan.',
  NOT_PAUSED: 'Permainan tidak dijeda.',
  NEED_10_QUESTIONS: 'Perlu tepat 10 soalan.',
};
export function errText(e) {
  const m = typeof e === 'string' ? e : e?.message || String(e);
  if (MSG[m]) return MSG[m];
  if (/^BAD_QUESTION_(\d+)/.test(m)) return 'Soalan ' + m.split('_').pop() + ': isi soalan dan keempat-empat pilihan (maks 200/80 aksara).';
  if (/Failed to fetch|NetworkError|network/i.test(m)) return 'Tiada sambungan internet. Mencuba semula…';
  return m;
}
export class RpcError extends Error { constructor(code) { super(code); this.code = code; } }
export async function rpc(fn, args) {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new RpcError(error.message);
  return data;
}
