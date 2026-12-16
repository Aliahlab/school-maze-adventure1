import React, { useEffect, useRef, useState } from 'react';
import { G } from '../net/teacher.js';
import { shareParams, builtConfig, configUrl, configKey } from '../lib/supabase.js';
import { useStore, fmt } from '../net/store.js';
import { renderWorld, burst } from '../game/render.js';
import { Leaderboard, Podium, AvatarIcon } from './common.jsx';

export default function TeacherApp() {
  useStore(G);
  const [ready, setReady] = useState(false);
  useEffect(() => { G.init().finally(() => setReady(true)); const t = setInterval(() => G.room && G.emit(), 500); return () => clearInterval(t); }, []);
  if (!ready) return <Shell><p className="hint">Memuatkan…</p></Shell>;
  if (!G.user) return <Login />;
  if (!G.isTeacher) return <Shell><div className="card"><h2>Akses guru belum diberi</h2><p>Akaun <b>{G.user.email}</b> berjaya log masuk tetapi belum didaftarkan sebagai guru.</p>
    <p className="hint">Pentadbir perlu menambah e-mel ini ke jadual <code>teachers</code> (lihat README, bahagian "Tambah guru").</p>
    <div className="row"><button className="btn" onClick={() => G.setUser(G.user)}>Semak semula</button><button className="btn red" onClick={() => G.logout()}>Log keluar</button></div></div></Shell>;
  if (!G.room) return <Home />;
  return <Dashboard />;
}

function Shell({ children }) {
  return <div className="teacher" style={{ position: 'fixed' }}>
    <div className="thead"><h2>Papan Pemuka Guru</h2><span className="chip live">MULTIPLAYER</span><span className="sp" />
      {G.user && <span style={{ fontWeight: 800 }}>{G.user.email}</span>}
      {G.user && <button className="btn sm" onClick={() => G.logout()}>Log keluar</button>}
      {!builtConfig && <a className="btn sm" href="#tetapan">Tetapan server</a>}
      <a className="btn yellow sm" href="./">Paparan murid</a></div>
    <div className="tbody"><div style={{ maxWidth: 720, margin: '0 auto', display: 'grid', gap: 14 }}>{children}</div></div>
  </div>;
}

function Login() {
  const [email, setEmail] = useState(''), [pw, setPw] = useState(''), [mode, setMode] = useState('login');
  const submit = e => { e.preventDefault(); mode === 'login' ? G.login(email, pw) : G.signUp(email, pw); };
  return <Shell><form className="card" onSubmit={submit} style={{ display: 'grid', gap: 10 }}>
    <h2>{mode === 'login' ? 'Log masuk guru' : 'Daftar akaun guru'}</h2>
    <p className="hint" style={{ margin: 0 }}>Hanya e-mel yang didaftarkan oleh pentadbir sebagai guru boleh mencipta bilik.</p>
    <label className="lbl" htmlFor="em">E-mel</label><input id="em" className="namein" type="email" required value={email} onChange={e => setEmail(e.target.value)} autoComplete="username" />
    <label className="lbl" htmlFor="pw">Kata laluan</label><input id="pw" className="namein" type="password" required minLength={8} value={pw} onChange={e => setPw(e.target.value)} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} />
    {G.authMsg && <div className="err" role="alert">{G.authMsg}</div>}
    <button className="btn go" type="submit" disabled={G.busy}>{mode === 'login' ? 'Log masuk' : 'Daftar'}</button>
    <button type="button" className="btn" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); G.authMsg = ''; G.emit(); }}>{mode === 'login' ? 'Belum ada akaun? Daftar' : 'Sudah ada akaun? Log masuk'}</button>
  </form></Shell>;
}

// Muat turun index.html ini dengan tetapan server dibenamkan, supaya murid tidak memerlukan pautan khas.
async function downloadBaked() {
  const r = await fetch(location.pathname, { cache: 'no-store' });
  let html = await r.text();
  if (!/<head[^>]*>/i.test(html) || !/School Maze/.test(html)) throw new Error('Fail laman tidak dapat dibaca.');
  html = html.replace(/<script>window\.SMA_CONFIG=[^<]*<\/script>/, '');
  const tag = '<script>window.SMA_CONFIG=' + JSON.stringify({ url: configUrl, key: configKey }).replace(/</g, '\\u003c') + '</script>';
  html = html.replace(/<head[^>]*>/i, m => m + tag);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = 'index.html';
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function BakeCard() {
  const [msg, setMsg] = useState('');
  if (builtConfig) return null;
  return <div className="card" style={{ border: '3px solid #ffd23f' }}><h3 style={{ marginTop: 0 }}>Langkah penting: fail siap untuk Netlify</h3>
    <p className="hint" style={{ margin: '0 0 10px' }}>Sekarang murid hanya boleh masuk melalui pautan penuh daripada butang <b>Salin pautan</b>. Selain itu, mereka melihat mesej "Pautan permainan belum lengkap".
      Muat turun fail siap di bawah (ia mengandungi tetapan server anda), kemudian seret fail itu ke Netlify <b>(Deploys → seret fail)</b>. Selepas itu murid boleh buka alamat biasa dan taip room code sahaja.</p>
    <button className="btn go" onClick={() => { setMsg(''); downloadBaked().then(() => setMsg('Fail index.html dimuat turun. Seret ke Netlify: Deploys → kotak "Drag and drop".')).catch(e => setMsg('Gagal: ' + e.message)); }}>Muat turun fail siap (index.html)</button>
    {msg && <p role="status" style={{ fontWeight: 800, marginBottom: 0 }}>{msg}</p>}
  </div>;
}

function Home() {
  const [max, setMax] = useState(33);
  return <Shell>
    <BakeCard />
    <div className="card"><h2>Cipta bilik permainan</h2>
      <div className="row" style={{ alignItems: 'end', marginTop: 10 }}>
        <label className="lbl" htmlFor="mx">Had pemain (1–50)<input id="mx" className="namein" type="number" min={1} max={50} value={max} onChange={e => setMax(+e.target.value)} style={{ width: 140, display: 'block', marginTop: 4 }} /></label>
        <button className="btn go" disabled={G.busy} onClick={() => G.createRoom(max)}>Cipta bilik & room code</button>
      </div>
      {G.msg && <div className="err" style={{ marginTop: 10 }}>{G.msg}</div>}
    </div>
    {G.rooms.length > 0 && <div className="card"><h3>Bilik terkini</h3><div className="rooms">{G.rooms.map(r =>
      <div key={r.id} className="roomrow"><span className="f" style={{ fontSize: 22, letterSpacing: '.1em' }}>{r.code}</span><span>{({ lobby: 'Lobi', playing: 'Bermain', paused: 'Dijeda', ended: 'Tamat' })[r.status]}</span>
        <span className="hint" style={{ margin: 0 }}>{new Date(r.created_at).toLocaleString('ms-MY')}</span><button className="btn sm" onClick={() => G.openRoom(r.id)}>Buka</button></div>)}</div></div>}
  </Shell>;
}

function LiveMap() {
  const cv = useRef(null);
  useEffect(() => {
    let raf, last = performance.now(), n = 0; const seen = new Map();
    const f = () => {
      const t = performance.now(), dt = Math.min(.05, (t - last) / 1000); last = t;
      const list = G.drawList(dt);
      // kesan visual apabila murid menyelesaikan checkpoint (data cp_count daripada server)
      if (++n % 10 === 0) for (const p of G.players) { const prev = seen.get(p.id); if (prev != null && p.cp_count > prev) { const d = list.find(x => x.key === p.slot); if (d) burst(d.x, d.y, 'ok'); } seen.set(p.id, p.cp_count); }
      renderWorld(cv.current, { players: list, follow: null, myCps: null }); raf = requestAnimationFrame(f);
    };
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
  }, []);
  return <canvas ref={cv} className="tlive" aria-label="Peta langsung semua pemain" />;
}

function Dashboard() {
  const [tab, setTab] = useState('live');
  const r = G.room, st = r.status, n = G.players.length;
  const online = [...G.online.values()].filter(Boolean).length;
  const url = location.origin + location.pathname + '?room=' + r.code + shareParams();
  const cd = st === 'playing' && r.start_at_ms ? r.start_at_ms - G.serverNow() : 0;
  const label = { lobby: 'Lobi — menunggu murid', playing: cd > 0 ? 'Kira detik ' + Math.ceil(cd / 1000) : 'Sedang bermain', paused: 'Dijeda', ended: 'Sesi tamat' }[st];
  const kick = p => { if (window.confirm('Keluarkan ' + p.name + ' dari bilik?')) G.act('kick_player', { p_player: p.id }); };
  return <div className="teacher" style={{ position: 'fixed' }}>
    <div className="thead">
      <h2>Bilik</h2><span className="bigcode" style={{ color: '#fff', fontSize: 34 }}>{r.code}</span>
      <div className="tabs" role="tablist">{[['live', 'Pantau langsung'], ['rank', 'Leaderboard'], ['q', 'Soalan']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      <span className="sp" /><button className="btn sm" onClick={() => { G.closeRoom(); G.loadRooms().then(() => G.emit()); }}>Senarai bilik</button>
    </div>
    <div className="tbody">
      {tab === 'live' && <div className="tgrid">
        <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
          <div className="tcard">
            <div className="phase"><span className="big">{label}</span><span className="chip" style={{ background: '#eef3fb' }}>Masa {fmt(G.gameMs())}</span>
              <span className="chip" style={{ background: '#eef3fb' }}>Pemain {n}/{r.max_players}</span><span className="chip" style={{ background: '#dcfce7' }}>Dalam talian {online}</span></div>
            <div className="ctrl" style={{ gridTemplateColumns: 'repeat(4,minmax(0,1fr))' }}>
              <button className="btn go" disabled={G.busy || st !== 'lobby' || !n} onClick={() => G.act('start_game')}>START GAME</button>
              <button className="btn yellow" disabled={G.busy || (st !== 'playing' && st !== 'paused')} onClick={() => G.act(st === 'paused' ? 'resume_game' : 'pause_game')}>{st === 'paused' ? 'RESUME' : 'PAUSE'}</button>
              <button className="btn red" disabled={G.busy || st === 'ended'} onClick={() => G.act('end_game')}>TAMATKAN SESI</button>
              <button className="btn" disabled={G.busy || st === 'lobby'} onClick={() => G.act('reset_room')}>RESET</button>
            </div>
            {G.msg && <div className="err">{G.msg}</div>}
            <p className="hint">Murid buka <span className="joinurl">{shareParams() ? location.host + location.pathname + '?room=' + r.code + '&…' : url}</span> atau masukkan room code <b>{r.code}</b>.{shareParams() && <> Hantar pautan penuh (butang Salin pautan) kepada murid: ia membawa tetapan server.</>}
              <button className="kick" style={{ marginLeft: 8, background: '#eef3fb', color: '#16213a' }} onClick={() => navigator.clipboard && navigator.clipboard.writeText(url).catch(() => {})}>Salin pautan</button></p>
          </div>
          <div className="tcard"><h3>Peta langsung ({n} avatar)</h3><LiveMap /><p className="hint">Posisi dikemas kini daripada server ~{Math.round(1000 / 333)}×/saat dengan interpolasi. Avatar kelabu = luar talian.</p></div>
        </div>
        <div className="tcard"><h3>Murid ({n})</h3>{n ? <Leaderboard rows={G.players} online={G.online} status={st} kick={kick} /> : <p className="hint">Belum ada murid. Kongsi room code <b>{r.code}</b>.</p>}</div>
      </div>}
      {tab === 'rank' && <div className="tcard" style={{ maxWidth: 900, margin: '0 auto' }}><h3>Leaderboard langsung · {n} pemain</h3><Podium rows={G.players} status={st} /><Leaderboard rows={G.players} online={G.online} status={st} /></div>}
      {tab === 'q' && <QEditor locked={st !== 'lobby'} />}
    </div>
  </div>;
}

function QEditor({ locked }) {
  const [d, setD] = useState(() => G.questions.map(q => ({ ...q, options: [...q.options] })));
  const [msg, setMsg] = useState('');
  const upd = (i, f) => { const n = d.map(x => ({ ...x, options: [...x.options] })); f(n[i]); setD(n); setMsg(''); };
  return <div className="qedit">
    <p className="hint" style={{ margin: 0 }}>Soalan disimpan di server untuk bilik ini. Jawapan betul tidak pernah dihantar kepada murid. {locked && 'Soalan hanya boleh disunting di lobi (tekan RESET dahulu).'}</p>
    {d.map((x, i) => <div key={i} className="qcard"><div className="qhead"><div className="qnum">{i + 1}</div><b className="f">{x.place}</b></div>
      <div className="qtype"><label className="lbl" htmlFor={'qt' + i}>Jenis</label>
        <select id={'qt' + i} value={x.options.length} disabled={locked} onChange={e => upd(i, n => {
          if (+e.target.value === 2) { n.options = ['Betul', 'Salah']; n.correct = Math.min(n.correct, 1); }
          else { n.options = [...n.options, '', '', '', ''].slice(0, 4); if (n.options[0] === 'Betul' && n.options[1] === 'Salah') n.options = ['', '', '', '']; }
        })}><option value={4}>4 pilihan (A–D)</option><option value={2}>Betul / Salah</option></select></div>
      <textarea aria-label={'Soalan ' + (i + 1)} value={x.question} maxLength={200} rows={x.question.includes('\n') ? 5 : 2} disabled={locked} onChange={e => upd(i, n => { n.question = e.target.value; })} />
      <p className="hint" style={{ margin: '2px 0 0', fontSize: 12 }}>Tekan Enter untuk baris baharu — setiap baris selepas baris pertama dipaparkan sebagai pernyataan (I, II, III, IV).</p>
      <div className="qopts">{x.options.map((o, k) => <label key={k} className="qopt"><input type="radio" name={'c' + i} checked={x.correct === k} disabled={locked} onChange={() => upd(i, n => { n.correct = k; })} aria-label={'Jawapan betul ' + 'ABCD'[k]} /><b>{'ABCD'[k]}</b>
        <input type="text" value={o} maxLength={80} disabled={locked} onChange={e => upd(i, n => { n.options[k] = e.target.value; })} /></label>)}</div></div>)}
    <div className="savebar"><button className="btn go" disabled={locked} onClick={async () => { const m = await G.saveQuestions(d); setMsg(m || 'Disimpan di server.'); }}>Simpan soalan</button>{msg && <b role="status">{msg}</b>}</div>
  </div>;
}

export { AvatarIcon };
