import React, { useEffect, useRef, useState } from 'react';
import { S } from '../net/student.js';
import { useStore, fmt, rankPlayers } from '../net/store.js';
import { AVATARS } from '../game/avatars.js';
import { Sound } from '../game/sound.js';
import { renderWorld, renderMini, adaptQuality, burst, cpWorld } from '../game/render.js';
import { AvatarIcon, AvatarWalk, MuteBtn, Clouds, Leaderboard, Podium, CpTrack, Confetti, Joystick, KeyPad, Ico } from './common.jsx';

const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };

export default function StudentApp() {
  useStore(S);
  useEffect(() => {
    const dn = e => { const k = KEYMAP[e.code]; if (!k || e.target.tagName === 'INPUT') return; e.preventDefault(); Sound.init(); if (!S.keys[k]) { S.keys[k] = true; S.emit(); } };
    const up = e => { const k = KEYMAP[e.code]; if (k && S.keys[k]) { S.keys[k] = false; S.emit(); } };
    const bl = () => { S.keys = {}; S.joy.on = false; };
    window.addEventListener('keydown', dn); window.addEventListener('keyup', up); window.addEventListener('blur', bl);
    return () => { window.removeEventListener('keydown', dn); window.removeEventListener('keyup', up); window.removeEventListener('blur', bl); };
  }, []);
  if (S.stage === 'join' || !S.room) return <Join />;
  if (S.room.status === 'lobby') return <Waiting />;
  return <Game />;
}

// Arahan pusing telefon: murid TIDAK pernah tersekat. Jika auto-putar dikunci, mereka boleh
// paksa landskap (Android: skrin penuh + kunci orientasi) atau terus bermain dalam mod potret.
function RotateHint() {
  const [ok, setOk] = useState(() => { try { return sessionStorage.getItem('smaz-portrait') === '1'; } catch (e) { return false; } });
  const [err, setErr] = useState('');
  if (ok) return null;
  const canLock = !!(document.documentElement.requestFullscreen && screen.orientation && screen.orientation.lock);
  const lock = async () => {
    setErr('');
    try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); }
    catch (e) { setErr('Telefon ini tidak membenarkan pusingan automatik. Hidupkan "Auto-rotate" / "Putar automatik", atau main dalam mod potret.'); }
  };
  const portrait = () => { try { sessionStorage.setItem('smaz-portrait', '1'); } catch (e) {} setOk(true); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); };
  return <div className="rotate"><div>
    <div className="phone" /><b>Pusingkan telefon ke mod landskap</b>
    <p>Permainan ini paling selesa dalam paparan melintang. Jika skrin tidak berpusing, matikan kunci putaran (Auto-rotate) telefon.</p>
    <div className="rotbtns">
      {canLock && <button className="btn yellow" onClick={lock}>Skrin penuh & landskap</button>}
      <button className="btn ghost" onClick={portrait}>Main dalam mod potret</button>
    </div>
    {err && <p className="roterr" role="alert">{err}</p>}
  </div></div>;
}

function Logo() {
  return <h1 className="logo"><span className="l1">School Maze</span><span className="l2">Adventure</span></h1>;
}

function Join() {
  const params = new URLSearchParams(location.search);
  const [code, setCode] = useState(params.get('room') || '');
  const [name, setName] = useState(() => { try { return localStorage.getItem('smaz-name') || ''; } catch (e) { return ''; } });
  const [av, setAv] = useState(0);
  const [resuming, setResuming] = useState(true);
  useEffect(() => { S.resume().finally(() => setResuming(false)); }, []);
  const full = /ROOM FULL/.test(S.joinError);
  const submit = e => { e.preventDefault(); if (code.trim().length !== 6) { S.joinError = 'Room code mesti 6 aksara.'; S.emit(); return; } S.join(code.trim().toUpperCase(), name, av); };
  return <div className="screen">
    <Clouds />
    <div className="topbar"><span className="chip live"><i className="ldot" />MULTIPLAYER</span><div className="row"><MuteBtn onChange={S.emit} /><a className="btn ghost sm" href="#guru">Guru</a></div></div>
    <div className="lobby-grid">
      <section className="hero">
        <Logo />
        <div className="stage"><div className="stagebg" /><AvatarWalk av={av} size={132} /><div className="avname">{AVATARS[av].name}</div></div>
        <div className="status"><span className="dot" />{resuming ? 'Menyemak sesi terdahulu…' : 'Sedia untuk menyertai bilik'}</div>
      </section>
      <form className="card join" onSubmit={submit}>
        {full && <div className="roomfull" role="alert">ROOM FULL</div>}
        <div className="fields">
          <div><label htmlFor="rc">Room code</label>
            <input id="rc" className="namein codein" value={code} maxLength={6} autoComplete="off" placeholder="ABC234" onInput={e => { setCode(e.target.value.toUpperCase()); S.joinError = ''; S.emit(); }} /></div>
          <div><label htmlFor="nm">Nama murid</label>
            <input id="nm" className="namein" value={name} maxLength={16} autoComplete="off" placeholder="Contoh: Siti" onInput={e => { setName(e.target.value); S.joinError = ''; S.emit(); }} /></div>
        </div>
        <div className="lbl" style={{ marginTop: 10 }}>Pilih avatar: <span className="avsel">{AVATARS[av].name}</span></div>
        <div className="avgrid" role="radiogroup" aria-label="Pilih avatar">
          {AVATARS.map((a, i) => <button type="button" key={i} role="radio" aria-checked={i === av} aria-label={a.name} className={'avbtn' + (i === av ? ' on' : '')} onClick={() => setAv(i)}><AvatarIcon av={i} size={52} /></button>)}
        </div>
        {S.joinError && !full && <div className="err" role="alert">{S.joinError}</div>}
        {full && <div className="err" role="alert">Bilik ini sudah mencapai had pemain. Minta guru membuka bilik lain.</div>}
        <button className="btn big go" type="submit" disabled={S.busy || resuming}>{S.busy ? 'Menyambung…' : 'Join Game'}</button>
      </form>
    </div>
  </div>;
}

function Waiting() {
  const me = S.meRow();
  if (!me) return null;
  return <div className="screen">
    <Clouds />
    <div className="topbar"><span className="chip live"><i className="ldot" />BILIK {S.room.code}</span><div className="row"><MuteBtn onChange={S.emit} /></div></div>
    <div className="wait"><div className="card">
      <div className="stage sm"><div className="stagebg" /><AvatarWalk av={me.avatar} size={120} /></div>
      <div>
        <h2>Hai, {me.name}!</h2>
        <div className="waitmsg"><span className="dot" />Menunggu guru menekan START…</div>
        <div className="lbl">Murid dalam bilik ({S.players.length}/{S.room.max_players})</div>
        <div className="plist">{S.players.map(p => <span key={p.id} className={'pchip' + (p.id === S.meId ? ' me' : '')}><AvatarIcon av={p.avatar} size={30} />{p.name}</span>)}</div>
        <div className="row"><button className="btn" onClick={() => S.leave()}>Keluar dari bilik</button></div>
        {!S.net.ok && <p className="err" style={{ marginTop: 10 }}>Sambungan terputus — mencuba semula…</p>}
      </div>
    </div></div>
  </div>;
}

function QuestionPanel() {
  const q = S.activeQ;
  useEffect(() => {
    const k = e => { const n = parseInt(e.key, 10); if (n >= 1 && n <= 4 && q.state === 'ask') S.answer(n - 1);
      if ((e.key === 'Enter' || e.key === ' ') && q.state === 'wrong') S.retry(); if ((e.key === 'Enter' || e.key === ' ') && q.state === 'right') S.closeQ(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [q.state]);
  useEffect(() => {
    if (q.state === 'right') { const p = cpWorld(q.cp); burst(p.x, p.y, 'ok'); const t = setTimeout(() => S.closeQ(), 2200); return () => clearTimeout(t); }
  }, [q.state]);
  if (q.state === 'loading') return <div className="overlay qov"><div className="modal q"><div className="qhead"><div className="qnum">{q.cp + 1}</div><div><small>Checkpoint {q.cp + 1} daripada 10</small><b className="f">Menyemak checkpoint dengan server…</b></div><span className="spin" /></div></div></div>;
  const right = q.state === 'right', wrong = q.state === 'wrong';
  return <div className={'overlay qov' + (wrong ? ' flash-no' : right ? ' flash-ok' : '')}>
    {right && <Confetti />}
    <div key={wrong ? 'w' + q.attempts : 'q'} className={'modal q' + (wrong ? ' q-wrong' : right ? ' q-right' : '')} role="dialog" aria-modal="true" aria-labelledby="qt">
      <div className="qhead"><div className="qnum">{q.cp + 1}</div><div><small>Checkpoint {q.cp + 1} daripada 10 · {q.place}</small><b className="f">{q.attempts ? 'Cubaan ke-' + (q.attempts + (wrong ? 0 : 1)) : 'Jawab untuk meneruskan laluan'}</b></div>
        <div className="qdots" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} className={i === q.cp ? 'on' : S.myCps()[i] ? 'done' : ''} />)}</div></div>
      {(right || wrong) && <div className={'stamp ' + (right ? 'ok' : 'no')} aria-hidden="true">{right ? Ico.check : Ico.cross}{right && <span className="plus">+{q.pts}</span>}</div>}
      <QText text={q.question} />
      <div className={'opts n' + q.order.length}>{q.order.map((oi, k) => {
        let cls = 'opt';
        if (wrong) cls += oi === q.correctIndex ? ' right' : k === q.chosen ? ' wrong' : ' dim';
        if (right) cls += k === q.chosen ? ' right' : ' dim';
        if (q.state === 'sending' && k === q.chosen) cls += ' pick';
        return <button key={k} className={cls} style={{ animationDelay: k * 0.05 + 's' }} disabled={q.state !== 'ask' || !S.running()} onClick={() => S.answer(k)}><span className="k">{'ABCD'[k]}</span><span className="ot">{q.options[oi]}</span></button>;
      })}</div>
      {q.state === 'sending' && <div className="feedback" role="status"><span className="spin" />Menghantar jawapan ke server…</div>}
      {right && <div className="feedback ok" role="status"><span>Betul! +{q.pts} markah · Checkpoint {q.cp + 1} selesai</span><button className="btn go sm" onClick={() => S.closeQ()}>Teruskan</button></div>}
      {wrong && <div className="feedback no" role="status"><span>Salah. Jawapan betul: {q.options[q.correctIndex]}</span><button className="btn red sm" onClick={() => S.retry()}>Cuba lagi</button></div>}
    </div></div>;
}

/** Teks soalan: baris pertama = soalan; baris seterusnya (I., II., …) = senarai pernyataan. */
function QText({ text }) {
  const [head, ...items] = String(text).split('\n').map(s => s.trim()).filter(Boolean);
  return <div id="qt" className="qtext">{head}
    {items.length > 0 && <ul className="qlist">{items.map((it, i) => <li key={i}>{it}</li>)}</ul>}</div>;
}

function RankModal({ me, rank, st, onClose }) {
  const ended = st === 'ended', fin = S.finishModal;
  return <div className="overlay"><div className={'modal rankm' + (fin || ended ? ' celebrate' : '')}>
    {fin && !ended && <Confetti n={30} />}
    <div className="mhead"><h2>{ended ? 'Sesi tamat' : fin ? 'Tahniah, ' + me.name + '!' : 'Ranking langsung'}</h2>
      {ended ? <button className="btn sm" onClick={() => S.leave()}>Keluar</button>
        : <button className="btn sm" onClick={onClose}>{fin ? 'Lihat peta' : 'Tutup'}</button>}</div>
    {(fin || ended) && <div className="win"><AvatarIcon av={me.avatar} size={56} /><div className="stat">Kedudukan<b>#{rank}</b></div><div className="stat">Masa<b>{me.finish_ms != null ? fmt(me.finish_ms) : '—'}</b></div><div className="stat">Markah<b>{me.score}</b></div><div className="stat">Checkpoint<b>{me.cp_count}/10</b></div></div>}
    <div className="rankwrap">
      <Podium rows={S.players} meId={S.meId} status={st} />
      <div className="lbwrap">
        <p className="hint" style={{ margin: '0 0 6px' }}>Bilik <b>{S.room.code}</b> · {S.players.length} pemain. Ranking: checkpoint → tamat → markah → masa. Data daripada server, dikemas kini secara langsung.</p>
        <Leaderboard rows={S.players} meId={S.meId} status={st} />
      </div>
    </div>
  </div></div>;
}

function Game() {
  const cv = useRef(null), mm = useRef(null);
  const [lb, setLb] = useState(false);
  useEffect(() => {
    let raf, last = performance.now(), n = 0;
    const frame = () => {
      const t = performance.now(); adaptQuality(t - last); const dt = Math.min(.05, (t - last) / 1000); last = t;
      const cd = S.countdownMs();
      if (S.room && S.room.status === 'playing') {
        if (cd > 0) { const sec = Math.ceil(cd / 1000); if (sec !== S.lastBeep && sec <= 4) { S.lastBeep = sec; Sound.play('beep'); S.emit(); } }
        else if (S.lastBeep !== 0 && S.lastBeep != null) { S.lastBeep = 0; Sound.play('go'); S.emit(); }
      }
      S.update(dt);
      const list = S.drawList(dt);
      renderWorld(cv.current, { players: list, follow: S.me, myCps: S.myCps() });
      if (++n % 3 === 0) renderMini(mm.current, list, S.myCps());
      if (n % 15 === 0) S.emit();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);
  const me = S.meRow(); if (!me) return null;
  const st = S.room.status, cd = S.countdownMs();
  const ranked = rankPlayers(S.players), rank = ranked.findIndex(p => p.id === me.id) + 1;
  return <div className="game">
    <canvas ref={cv} className="world" aria-label="Peta maze kawasan sekolah" />
    <div className="hud">
      <div className="pcard">
        <div className="pav"><AvatarIcon av={me.avatar} size={40} /><span className={'rkb r' + rank}>#{rank}</span></div>
        <div className="pinfo"><span className="pnm">{me.name}</span>
          <span className="pst"><span className="sc" title="Markah">{Ico.star}<b key={me.score} className="bump">{me.score}</b></span><span className="tm" title="Masa">{Ico.clock}<b>{fmt(me.finish_ms ?? S.gameMs())}</b></span></span></div>
      </div>
      <CpTrack cps={S.myCps()} finished={me.finish_ms != null} />
      <div className="hudr">
        <span className="chip live roomchip"><i className="ldot" />{S.room.code}</span>
        <button className="hbtn" onClick={() => setLb(true)} aria-label="Ranking">{Ico.trophy}<span className="hl">Ranking</span><span className="rkmini">#{rank}/{S.players.length}</span></button>
        <MuteBtn onChange={S.emit} />
      </div>
    </div>
    <div className="minibox"><span>PETA</span><canvas ref={mm} className="mini" aria-hidden="true" /></div>
    {me.finish_ms == null && st === 'playing' && <><Joystick joy={S.joy} /><KeyPad keys={S.keys} onChange={S.emit} /></>}
    {S.toast && <div className="toast" role="status">{S.toast.text}</div>}
    {!S.net.ok && <div className="netbar" role="alert">Sambungan terputus — mencuba semula… Progres anda selamat di server.</div>}
    {st === 'playing' && cd > 0 && <div className="overlay"><div className="countwrap"><small>Bersedia!</small><div key={Math.ceil(cd / 1000)} className="count" aria-live="assertive">{Math.ceil(cd / 1000)}</div></div></div>}
    {st === 'playing' && cd <= 0 && cd > -900 && <div className="gogo" aria-hidden="true">MULA!</div>}
    {st === 'paused' && <div className="overlay"><div className="paused"><div className="pico">{Ico.pause}</div><h2 className="f">DIJEDA</h2><p>Guru telah menjeda permainan. Tunggu sebentar…</p></div></div>}
    {S.activeQ && st === 'playing' && <QuestionPanel />}
    {(S.finishModal || lb || st === 'ended') && <RankModal me={me} rank={rank} st={st} onClose={() => { S.finishModal = false; setLb(false); S.emit(); }} />}
    <RotateHint />
  </div>;
}
