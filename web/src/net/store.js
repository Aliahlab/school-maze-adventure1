import { useEffect, useReducer } from 'react';
// Pemberitahu kecil supaya React melukis semula apabila keadaan sesi rangkaian berubah.
export function makeStore(obj) {
  obj.listeners = new Set();
  obj.emit = () => obj.listeners.forEach(f => f());
  return obj;
}
export function useStore(store) {
  const [, f] = useReducer(x => x + 1, 0);
  useEffect(() => { store.listeners.add(f); return () => store.listeners.delete(f); }, [store]);
}
export const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
export const fmt = ms => { ms = Math.max(0, ms || 0); const s = Math.floor(ms / 1000); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
export function rankPlayers(rows) {
  return [...rows].sort((a, b) => b.cp_count - a.cp_count || (b.finish_ms != null) - (a.finish_ms != null) || b.score - a.score ||
    ((a.finish_ms ?? a.last_cp_ms ?? 1e12) - (b.finish_ms ?? b.last_cp_ms ?? 1e12)) || a.slot - b.slot);
}
