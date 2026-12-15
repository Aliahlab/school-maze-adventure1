import { createClient } from '@supabase/supabase-js';

// HANYA URL projek dan kunci awam (anon / publishable) dibenarkan di frontend.
// Kunci ini selamat didedahkan kerana semua akses dikawal oleh RLS + fungsi RPC di server.
// JANGAN letak SUPABASE_SERVICE_ROLE_KEY / secret key di sini atau dalam fail .env frontend.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;
export const configured = Boolean(url && key);
function looksSecret(k) {
  if (k.startsWith('sb_secret_')) return true;
  try { return JSON.parse(atob(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'service_role'; } catch (e) { return false; }
}
if (configured && looksSecret(key)) throw new Error('VITE_SUPABASE_ANON_KEY ialah kunci service-role/secret. Gunakan kunci anon/publishable sahaja.');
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
