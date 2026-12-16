import React, { useState } from 'react';
import { parseProjectUrl, looksSecret, saveConfig, clearConfig, configured, configUrl } from '../lib/supabase.js';

// Skrin Tetapan Server (#tetapan): guru memasukkan Project URL + kunci awam Supabase sekali.
// Nilai disimpan dalam pelayar ini, dan pautan murid yang disalin dari papan pemuka membawanya.
export function Setup() {
  const [u, setU] = useState(configUrl || ''), [k, setK] = useState('');
  const [msg, setMsg] = useState(''), [warn, setWarn] = useState(''), [busy, setBusy] = useState(false);
  const submit = async e => {
    e.preventDefault(); setMsg(''); setWarn('');
    const url = parseProjectUrl(u), key = k.trim().replace(/\s+/g, '');
    if (!url) { setMsg('Project URL tidak dikenali. Tampal alamat seperti https://xxxx.supabase.co, atau alamat dashboard https://supabase.com/dashboard/project/xxxx.'); return; }
    if (!key) { setMsg('Tampal kunci anon / publishable.'); return; }
    if (looksSecret(key)) { setMsg('Itu kunci RAHSIA (service_role / sb_secret_). Jangan gunakannya di sini. Salin kunci anon public (eyJ…) atau publishable (sb_publishable_…).'); return; }
    const fmt = keyProblem(url, key); if (fmt) { setMsg(fmt); return; }
    setBusy(true);
    try {
      const r = await fetch(url + '/auth/v1/settings', { headers: { apikey: key } });
      if (r.status === 401 || r.status === 403) { setMsg('Server menolak kunci ini. Semak bahawa kunci itu daripada projek yang sama dengan Project URL.'); return; }
      if (!r.ok) { setMsg('Server membalas ralat ' + r.status + '. Semak Project URL.'); return; }
      const st = await r.json().catch(() => ({}));
      const anon = st && st.external ? st.external.anonymous_users : undefined;
      const db = await fetch(url + '/rest/v1/rpc/join_room', { method: 'POST', headers: { apikey: key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_code: 'ZZZZZZ', p_name: 'semak', p_avatar: 0 }) });
      const notes = [];
      if (anon === false) notes.push('Log masuk tanpa nama (anonymous sign-ins) masih MATI. Murid tidak akan dapat masuk sehingga ia dihidupkan di Authentication → Sign In / Providers.');
      if (db.status === 404) notes.push('Pangkalan data belum disediakan. Jalankan fail supabase-setup-semua.sql di SQL Editor dahulu.');
      try { Object.keys(localStorage).filter(x => x.startsWith('smaz-auth')).forEach(x => localStorage.removeItem(x)); } catch (er) {}
      saveConfig(url, key);
      if (notes.length) { setWarn(notes.join(' ')); return; }
      location.hash = '#guru'; location.reload();
    } catch (er) {
      setMsg('Tidak dapat menghubungi ' + url + '. Semak Project URL dan sambungan internet.');
    } finally { setBusy(false); }
  };
  return <div className="teacher" style={{ position: 'fixed' }}>
    <div className="thead"><h2>Tetapan Server</h2><span className="chip live">SUPABASE</span><span className="sp" /><a className="btn yellow sm" href="./">Paparan murid</a></div>
    <div className="tbody"><div style={{ maxWidth: 720, margin: '0 auto', display: 'grid', gap: 14 }}>
      <form className="card" onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
        <h2>Sambungkan permainan ke Supabase</h2>
        <p className="hint" style={{ margin: 0 }}>Langkah ini dibuat <b>sekali</b> oleh guru. Murid tidak perlu mengisinya: pautan murid yang anda salin dari papan pemuka membawa tetapan ini.</p>
        <label className="lbl" htmlFor="su">Project URL Supabase</label>
        <input id="su" className="namein" value={u} onChange={e => setU(e.target.value)} placeholder="https://xxxx.supabase.co" autoComplete="off" spellCheck={false} />
        <p className="hint" style={{ margin: 0 }}>Tidak jumpa Project URL? Tampal sahaja <b>alamat pelayar</b> semasa anda berada dalam dashboard projek Supabase (https://supabase.com/dashboard/project/…).</p>
        <label className="lbl" htmlFor="sk">Kunci anon public / publishable</label>
        <input id="sk" className="namein" value={k} onChange={e => setK(e.target.value)} placeholder="eyJ…  atau  sb_publishable_…" autoComplete="off" spellCheck={false} />
        <p className="hint" style={{ margin: 0 }}>Supabase → Project Settings → API Keys. <b>Jangan</b> gunakan kunci service_role atau sb_secret_.</p>
        {msg && <div className="err" role="alert">{msg}</div>}
        {warn && <div className="err" role="alert" style={{ background: '#fff3c4', color: '#5b4300' }}>Tetapan disimpan, tetapi: {warn} <a href="#guru" onClick={() => setTimeout(() => location.reload(), 0)}>Teruskan ke halaman guru</a></div>}
        <button className="btn go" type="submit" disabled={busy}>{busy ? 'Menyemak…' : 'Simpan & sambung'}</button>
        {configured && <button type="button" className="btn" onClick={() => { clearConfig(); location.reload(); }}>Padam tetapan dalam pelayar ini</button>}
      </form>
    </div></div>
  </div>;
}

// Semak bentuk kunci tanpa menghubungi server: JWT anon (eyJ…) atau sb_publishable_…, dan projek yang sama.
function keyProblem(url, key) {
  if (key.startsWith('sb_publishable_')) return key.length > 20 ? '' : 'Kunci publishable itu tidak lengkap. Salin semula dengan butang salin.';
  const parts = key.split('.');
  if (!key.startsWith('eyJ') || parts.length !== 3) return 'Ini bukan kunci anon / publishable. Kunci anon bermula dengan eyJ…, kunci publishable bermula dengan sb_publishable_…';
  let pl = null; try { pl = JSON.parse(atob(parts[1].replace(/-/g, '+').replace(/_/g, '/'))); } catch (e) { return 'Kunci anon itu tidak lengkap atau rosak. Salin semula dengan butang salin.'; }
  if (pl.role && pl.role !== 'anon') return 'Kunci ini berperanan "' + pl.role + '". Gunakan kunci anon public sahaja.';
  const m = url.match(/^https:\/\/([a-z0-9]{20})\.supabase\.co$/);
  if (m && pl.ref && pl.ref !== m[1]) return 'Kunci ini milik projek lain (' + pl.ref + '), bukan ' + m[1] + '. Salin kunci daripada projek yang sama.';
  return '';
}

export function NeedLink() {
  return <div className="screen"><div className="wait"><div className="card" style={{ display: 'block' }}>
    <h2>Pautan permainan belum lengkap</h2>
    <p>Minta <b>pautan permainan</b> daripada guru anda dan buka pautan itu. Selepas itu, anda boleh terus memasukkan room code di sini.</p>
    <p className="hint">Guru: log masuk di <a href="#guru">halaman guru</a> dan tekan <b>Muat turun fail siap</b>, kemudian deploy fail itu ke Netlify. Selepas itu mesej ini tidak akan muncul lagi.</p>
  </div></div></div>;
}
