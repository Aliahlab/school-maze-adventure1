import React, { useEffect, useMemo, useRef } from 'react';
import { drawAvatar, AVATARS } from '../game/avatars.js';
import { Sound, lsSet } from '../game/sound.js';
import { fmt, rankPlayers } from '../net/store.js';

export function AvatarIcon({ av, size = 48 }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current, d = Math.min(2, window.devicePixelRatio || 1);
    cv.width = size * d; cv.height = size * d;
    const c = cv.getContext('2d'); c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, size, size);
    drawAvatar(c, av, size / 2 - 1, size * .95, size / 64, 'down', 0, false);
  }, [av, size]);
  return <canvas ref={ref} style={{ width: size + 'px', height: size + 'px' }} aria-hidden="true" />;
}

/** Avatar yang berjalan di tempat (lobi sahaja; satu kanvas kecil, ~30 FPS). */
export function AvatarWalk({ av, size = 120 }) {
  const ref = useRef(null);
  useEffect(() => {
    const cv = ref.current, d = Math.min(2, window.devicePixelRatio || 1); cv.width = size * d; cv.height = size * d;
    const c = cv.getContext('2d'); let raf, last = 0;
    const dirs = ['down', 'right', 'down', 'left'];
    const f = t => {
      raf = requestAnimationFrame(f); if (t - last < 33) return; last = t;
      const dir = dirs[Math.floor(t / 2200) % 4];
      c.setTransform(d, 0, 0, d, 0, 0); c.clearRect(0, 0, size, size);
      drawAvatar(c, av, size / 2, size * .92, size / 72, dir, t / 75, true);
    };
    raf = requestAnimationFrame(f); return () => cancelAnimationFrame(raf);
  }, [av, size]);
  return <canvas ref={ref} style={{ width: size + 'px', height: size + 'px' }} aria-hidden="true" />;
}

export const Ico = {
  on: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>,
  off: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 9v6h4l5 5V4L7 9H3z" /><path d="M16 9l6 6M22 9l-6 6" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>,
  trophy: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 3h10v3h4v2a5 5 0 0 1-5 5 5 5 0 0 1-3 2.6V19h4v2H7v-2h4v-3.4A5 5 0 0 1 8 13a5 5 0 0 1-5-5V6h4V3zm-2 5a3 3 0 0 0 2 2.8V8H5zm14 0h-2v2.8A3 3 0 0 0 19 8z" /></svg>,
  star: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.5 1.3 6.5L12 17l-5.9 3.3 1.3-6.5L2.5 9.3l6.6-.8z" /></svg>,
  clock: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>,
  flag: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 2h2v20H5z" /><path d="M7 3h12l-3 4.5L19 12H7z" /></svg>,
  check: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7" /></svg>,
  cross: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round"><path d="M6 6l12 12M18 6L6 18" /></svg>,
  crown: <svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z" /></svg>,
  pause: <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1.5" /><rect x="14" y="5" width="4" height="14" rx="1.5" /></svg>,
};

export function MuteBtn({ onChange }) {
  return <button className="hbtn" aria-label={Sound.muted ? 'Hidupkan bunyi' : 'Matikan bunyi'} aria-pressed={Sound.muted}
    onClick={() => { Sound.init(); Sound.muted = !Sound.muted; lsSet('smaz-muted', Sound.muted ? '1' : '0'); onChange && onChange(); }}>{Sound.muted ? Ico.off : Ico.on}</button>;
}

export function Clouds() {
  return <div className="clouds">{[[8, 12, 70], [58, 6, 90], [80, 20, 60], [30, 30, 50]].map(([l, t, w], i) =>
    <div key={i} className="cloud" style={{ left: l + '%', top: t + '%', width: w + 'px', height: w * .35 + 'px', animationDelay: -i * 7 + 's' }} />)}</div>;
}

/** Progres 10 checkpoint (nod bersambung + bendera TAMAT). */
export function CpTrack({ cps, finished }) {
  const n = cps.filter(Boolean).length;
  return <div className="cptrack" role="progressbar" aria-label="Progres checkpoint" aria-valuemin={0} aria-valuemax={10} aria-valuenow={n}>
    <b className="cpn">{n}<small>/10</small></b>
    {cps.map((d, i) => <React.Fragment key={i}>{i > 0 && <i className={'lnk' + (d && cps[i - 1] ? ' done' : '')} />}
      <span className={'node' + (d ? ' done' : '')} title={'Checkpoint ' + (i + 1)}>{d ? Ico.check : i + 1}</span></React.Fragment>)}
    <i className={'lnk' + (n === 10 ? ' done' : '')} /><span className={'node fin' + (finished ? ' done' : n === 10 ? ' ready' : '')} title="Garisan TAMAT">{Ico.flag}</span>
  </div>;
}

/** Podium 3 teratas (data daripada server, disusun dengan peraturan ranking yang sama). */
export function Podium({ rows, meId, status }) {
  const top = rankPlayers(rows).slice(0, 3);
  if (!top.length) return null;
  return <div className="podium" aria-label="Podium 3 teratas">
    {[1, 0, 2].filter(i => top[i]).map(i => { const p = top[i];
      return <div key={p.id} className={'pod p' + (i + 1) + (p.id === meId ? ' me' : '')}>
        <div className="pav">{i === 0 && <span className="crown">{Ico.crown}</span>}<AvatarIcon av={p.avatar} size={i === 0 ? 62 : 50} /></div>
        <div className="pname">{p.name}{p.id === meId && <span className="tag you">Anda</span>}</div>
        <div className="pmeta"><span>{Ico.star}{p.score}</span><span>{p.cp_count}/10</span>{p.finish_ms != null && <span>{Ico.clock}{fmt(p.finish_ms)}</span>}</div>
        <div className="pblock"><span>{i + 1}</span></div>
      </div>; })}
  </div>;
}

export function Leaderboard({ rows, meId, online, status, kick }) {
  const list = rankPlayers(rows);
  return <table className="lb"><thead><tr><th>#</th><th>Pemain</th>{online && <th>Status</th>}<th>Checkpoint</th><th>Markah</th><th>Masa</th>{kick && <th></th>}</tr></thead><tbody>
    {list.map((p, i) => <tr key={p.id} className={p.id === meId ? 'me' : ''}>
      <td><span className={'rk r' + (i + 1)}>{i + 1}</span></td>
      <td><div className="who"><AvatarIcon av={p.avatar} size={34} /><span>{p.name}</span>{p.id === meId && <span className="tag you">Anda</span>}</div></td>
      {online && <td><span className={'dotst' + (online.get(p.slot) ? ' on' : '')} />{online.get(p.slot) ? 'Dalam talian' : 'Luar talian'}</td>}
      <td>{p.cp_count}/10<span className="mini-bar" aria-hidden="true"><i style={{ width: p.cp_count * 10 + '%' }} /></span></td>
      <td>{p.score}</td>
      <td>{p.finish_ms != null ? fmt(p.finish_ms) : status === 'lobby' ? '—' : 'Belum tamat'}</td>
      {kick && <td><button className="kick" onClick={() => kick(p)}>Keluarkan</button></td>}
    </tr>)}
  </tbody></table>;
}

/** Konfeti CSS (transform/opacity sahaja → dipecut GPU, tiada kerja JS setiap bingkai). */
export function Confetti({ n = 26 }) {
  const bits = useMemo(() => Array.from({ length: n }, (_, i) => ({
    x: (Math.random() * 2 - 1) * 260, y: -60 - Math.random() * 160, r: Math.random() * 720 - 360, d: Math.random() * .15,
    c: ['#ffd23f', '#22c55e', '#2f7cf6', '#ff5fa2', '#ff8c1a', '#ffffff'][i % 6], w: 6 + Math.random() * 6,
  })), [n]);
  return <div className="confetti" aria-hidden="true">{bits.map((b, i) =>
    <i key={i} style={{ '--x': b.x + 'px', '--y': b.y + 'px', '--r': b.r + 'deg', animationDelay: b.d + 's', background: b.c, width: b.w, height: b.w * .45 }} />)}</div>;
}

export function Joystick({ joy }) {
  const base = useRef(null), knob = useRef(null), pid = useRef(null);
  const set = (x, y) => { knob.current.style.transform = 'translate(' + x + 'px,' + y + 'px)'; };
  const move = e => {
    const r = base.current.getBoundingClientRect(), R = r.width / 2;
    let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R); const d = Math.hypot(dx, dy), m = R * .62;
    if (d > m) { dx = dx / d * m; dy = dy / d * m; }
    set(dx, dy); joy.x = dx / m; joy.y = dy / m; joy.on = true;
  };
  const down = e => { e.preventDefault(); Sound.init(); pid.current = e.pointerId; base.current.setPointerCapture(e.pointerId); base.current.classList.add('on'); move(e); };
  const up = e => { if (e.pointerId !== pid.current) return; pid.current = null; joy.on = false; joy.x = joy.y = 0; set(0, 0); base.current.classList.remove('on'); };
  return <div ref={base} className="joy" role="application" aria-label="Joystick: seret untuk bergerak"
    onPointerDown={down} onPointerMove={e => e.pointerId === pid.current && move(e)} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
    <i className="ring" /><i className="ar u" /><i className="ar d" /><i className="ar l" /><i className="ar r" /><div ref={knob} className="knob" /></div>;
}

export function KeyPad({ keys, onChange }) {
  const hold = (k, v) => e => { e.preventDefault(); keys[k] = v; onChange(); };
  const b = (k, l, lab) => <button aria-label={lab} className={keys[k] ? 'on' : ''} onPointerDown={hold(k, true)} onPointerUp={hold(k, false)} onPointerLeave={hold(k, false)}>{l}</button>;
  return <>
    <div className="keyhint">Papan kekunci: anak panah / WASD · Jawapan: 1–4</div>
    <div className="keys"><span />{b('up', '↑', 'Atas')}<span />{b('left', '←', 'Kiri')}{b('down', '↓', 'Bawah')}{b('right', '→', 'Kanan')}</div>
  </>;
}

export { AVATARS };
