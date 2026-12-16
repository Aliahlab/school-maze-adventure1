-- SCHOOL MAZE ADVENTURE: persediaan penuh Supabase (semua migration digabungkan mengikut urutan).
-- Tampal SEMUA kandungan fail ini ke Supabase > SQL Editor > New query, kemudian tekan Run. Untuk projek BAHARU (kosong).

-- ===== 20261215000000_school_maze.sql =====
-- =====================================================================
-- SCHOOL MAZE ADVENTURE — skema multiplayer (Supabase / PostgreSQL)
--
-- Prinsip keselamatan:
--  * Klien (pelayar) TIDAK boleh INSERT/UPDATE/DELETE terus pada mana-mana jadual.
--    Tiada polisi tulis RLS diberikan. Semua perubahan melalui fungsi RPC
--    SECURITY DEFINER di bawah, yang mengesahkan setiap tindakan di server.
--  * Skor, checkpoint, masa tamat dan status permainan hanya ditulis oleh server.
--  * Jawapan betul (room_questions.correct) tidak boleh dibaca oleh murid.
--  * Akses guru: akaun Supabase Auth (e-mel + kata laluan, bukan tanpa nama)
--    yang e-melnya disenaraikan dalam jadual `teachers` oleh pentadbir.
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 1. JADUAL
-- ---------------------------------------------------------------------

-- Konfigurasi peta (satu baris). Diisi oleh migration seterusnya (dijana daripada frontend).
create table public.game_config (
  id          int primary key default 1 check (id = 1),
  w           int  not null,
  h           int  not null,
  tile        int  not null,
  grid        text not null,           -- w*h aksara: '0' laluan, '1' dinding
  start_x     int  not null,
  start_y     int  not null,
  finish_x    int  not null,
  finish_y    int  not null,
  checkpoints jsonb not null,          -- [{x,y}, ...] 10 tile
  speed       real not null            -- piksel dunia / saat
);

-- Senarai e-mel guru yang dibenarkan mencipta bilik (diurus oleh pentadbir sahaja).
create table public.teachers (
  email    text primary key check (email = lower(email)),
  added_at timestamptz not null default now()
);

-- Soalan lalai (contoh sementara) yang disalin ke setiap bilik baharu.
create table public.default_questions (
  idx      smallint primary key check (idx between 0 and 9),
  place    text not null,
  question text not null,
  options  text[] not null check (cardinality(options) = 4),
  correct  smallint not null check (correct between 0 and 3)
);

create table public.rooms (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z2-9]{6}$'),
  teacher_id  uuid not null references auth.users(id) on delete cascade,
  status      text not null default 'lobby' check (status in ('lobby','playing','paused','ended')),
  max_players int  not null default 33 check (max_players between 1 and 50),
  start_at    timestamptz,
  paused_at   timestamptz,
  paused_ms   bigint not null default 0,
  ended_at    timestamptz,
  created_at  timestamptz not null default now()
);
create index rooms_teacher_idx on public.rooms(teacher_id);

create table public.room_questions (
  room_id  uuid not null references public.rooms(id) on delete cascade,
  idx      smallint not null check (idx between 0 and 9),
  place    text not null,
  question text not null check (char_length(question) between 1 and 200),
  options  text[] not null check (cardinality(options) = 4),
  correct  smallint not null check (correct between 0 and 3),
  primary key (room_id, idx)
);

create table public.players (
  id          uuid primary key default gen_random_uuid(),
  room_id     uuid not null references public.rooms(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 2 and 16),
  avatar      smallint not null check (avatar between 0 and 11),
  slot        smallint not null,                       -- kedudukan permulaan
  score       int not null default 0,
  cps         int not null default 0,                  -- bitmask 10 checkpoint
  cp_count    smallint not null default 0,
  attempts    smallint[] not null default '{0,0,0,0,0,0,0,0,0,0}',
  last_cp_ms  bigint,
  finish_ms   bigint,
  joined_at   timestamptz not null default now(),
  updated_at  timestamptz not null default now(),       -- versi progres (untuk muat semula leaderboard)
  unique (room_id, user_id)
);
create unique index players_room_name_uq on public.players(room_id, lower(name));

-- Posisi autoritatif (dikemas kini kerap; SENGAJA tidak dimasukkan ke publication realtime).
create table public.player_positions (
  player_id   uuid primary key references public.players(id) on delete cascade,
  room_id     uuid not null references public.rooms(id) on delete cascade,
  x           real not null,
  y           real not null,
  dir         smallint not null default 0,             -- 0 bawah, 1 atas, 2 kiri, 3 kanan
  moving      boolean not null default false,
  moved_at    timestamptz not null default now(),      -- masa posisi terakhir diterima
  seen_at     timestamptz not null default now(),      -- denyutan (status online)
  violations  int not null default 0
);
create index player_positions_room_idx on public.player_positions(room_id);

create table public.answer_log (
  id        bigserial primary key,
  room_id   uuid not null references public.rooms(id) on delete cascade,
  player_id uuid not null references public.players(id) on delete cascade,
  cp        smallint not null,
  choice    smallint not null,
  correct   boolean not null,
  at        timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. FUNGSI PEMBANTU
-- ---------------------------------------------------------------------
create or replace function public.sm_is_anon() returns boolean
language sql stable set search_path = '' as $$
  select coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

create or replace function public.sm_is_teacher() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null
     and not public.sm_is_anon()
     and exists (select 1 from public.teachers t where t.email = lower(auth.jwt() ->> 'email'))
$$;

create or replace function public.sm_is_room_member(p_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players p where p.room_id = p_room and p.user_id = auth.uid())
$$;

create or replace function public.sm_is_room_teacher(p_room uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rooms r where r.id = p_room and r.teacher_id = auth.uid())
$$;

-- Masa permainan (ms) mengikut jam server; mengambil kira jeda.
create or replace function public.sm_game_ms(r public.rooms) returns bigint
language sql stable set search_path = '' as $$
  select case
    when r.status = 'lobby' or r.start_at is null then 0
    else greatest(0, (extract(epoch from (
           case r.status when 'paused' then r.paused_at when 'ended' then coalesce(r.ended_at, now()) else now() end
           - r.start_at)) * 1000)::bigint - r.paused_ms)
  end
$$;

create or replace function public.sm_now_ms() returns bigint
language sql stable set search_path = '' as $$ select (extract(epoch from clock_timestamp()) * 1000)::bigint $$;

-- Semak laluan lurus antara dua titik tidak melalui tile dinding (sampel setiap 6 px).
create or replace function public.sm_segment_clear(c public.game_config, x0 real, y0 real, x1 real, y1 real)
returns boolean language plpgsql immutable set search_path = '' as $$
declare n int; i int; px real; py real; tx int; ty int;
begin
  n := greatest(1, ceil(sqrt((x1 - x0) ^ 2 + (y1 - y0) ^ 2) / 6));
  for i in 0..n loop
    px := x0 + (x1 - x0) * i / n; py := y0 + (y1 - y0) * i / n;
    tx := floor(px / c.tile); ty := floor(py / c.tile);
    if tx < 0 or ty < 0 or tx >= c.w or ty >= c.h then return false; end if;
    if substr(c.grid, ty * c.w + tx + 1, 1) <> '0' then return false; end if;
  end loop;
  return true;
end $$;

create or replace function public.sm_start_pos(c public.game_config, p_slot int, out x real, out y real)
language sql immutable set search_path = '' as $$
  select (c.start_x * c.tile + c.tile / 2.0 + ((p_slot % 3) - 1) * 6)::real,
         (c.start_y * c.tile + c.tile / 2.0 + ((p_slot % 2) - 0.5) * 6)::real
$$;

-- Pemain bagi pengguna semasa dalam bilik (dengan kunci baris).
create or replace function public.sm_me(p_room uuid) returns public.players
language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where room_id = p_room and user_id = auth.uid() for update;
  if not found then raise exception 'NOT_IN_ROOM' using errcode = 'P0001'; end if;
  return p;
end $$;

create or replace function public.sm_room_state(r public.rooms) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', r.id, 'code', r.code, 'status', r.status, 'max_players', r.max_players,
    'start_at_ms', (extract(epoch from r.start_at) * 1000)::bigint,
    'game_ms', public.sm_game_ms(r), 'now_ms', public.sm_now_ms())
$$;

-- Format padat: [slot, x, y, dir, bergerak(0/1), umur_posisi_ms, umur_denyutan_ms] (umur dikira di server).
create or replace function public.sm_positions(p_room uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(p.slot, round(pp.x)::int, round(pp.y)::int, pp.dir, pp.moving::int,
                   (extract(epoch from (clock_timestamp() - pp.moved_at)) * 1000)::int,
                   (extract(epoch from (clock_timestamp() - pp.seen_at)) * 1000)::int)), '[]'::jsonb)
  from public.player_positions pp join public.players p on p.id = pp.player_id where pp.room_id = p_room
$$;

-- Versi progres bilik: berubah apabila skor/checkpoint/pemain berubah. Klien muat semula senarai pemain bila berubah.
create or replace function public.sm_progress_version(p_room uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pv', coalesce((extract(epoch from max(updated_at)) * 1000)::bigint, 0) + count(*), 'n', count(*))
  from public.players where room_id = p_room
$$;

-- Set semula progres semua pemain bilik (START / RESET).
create or replace function public.sm_reset_players(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.game_config; p record; s record;
begin
  select * into c from public.game_config where id = 1;
  update public.players set score = 0, cps = 0, cp_count = 0, attempts = '{0,0,0,0,0,0,0,0,0,0}', last_cp_ms = null, finish_ms = null, updated_at = now()
   where room_id = p_room and (score <> 0 or cps <> 0 or finish_ms is not null or attempts <> '{0,0,0,0,0,0,0,0,0,0}');  -- elak siaran realtime yang tidak perlu
  for p in select id, slot from public.players where room_id = p_room loop
    s := public.sm_start_pos(c, p.slot);
    update public.player_positions set x = s.x, y = s.y, dir = 0, moving = false, moved_at = now(), violations = 0 where player_id = p.id;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3. RPC GURU
-- ---------------------------------------------------------------------
create or replace function public.create_room(p_max_players int default 33) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_code text; v_room public.rooms; alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; i int;
begin
  if not public.sm_is_teacher() then raise exception 'NOT_TEACHER' using errcode = 'P0001'; end if;
  if p_max_players is null or p_max_players < 1 or p_max_players > 50 then raise exception 'BAD_MAX_PLAYERS' using errcode = 'P0001'; end if;
  loop
    v_code := '';
    for i in 1..6 loop v_code := v_code || substr(alphabet, 1 + (get_byte(extensions.gen_random_bytes(1), 0) % 32), 1); end loop;
    exit when not exists (select 1 from public.rooms where code = v_code);
  end loop;
  insert into public.rooms(code, teacher_id, max_players) values (v_code, auth.uid(), p_max_players) returning * into v_room;
  insert into public.room_questions(room_id, idx, place, question, options, correct)
    select v_room.id, idx, place, question, options, correct from public.default_questions;
  return public.sm_room_state(v_room);
end $$;

create or replace function public.sm_teacher_room(p_room uuid) returns public.rooms
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room for update;
  if not found or r.teacher_id <> auth.uid() or not public.sm_is_teacher() then raise exception 'NOT_ROOM_TEACHER' using errcode = 'P0001'; end if;
  return r;
end $$;

create or replace function public.save_questions(p_room uuid, p_questions jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; q jsonb; i int; opts text[];
begin
  r := public.sm_teacher_room(p_room);
  if r.status <> 'lobby' then raise exception 'ONLY_IN_LOBBY' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) <> 10 then raise exception 'NEED_10_QUESTIONS' using errcode = 'P0001'; end if;
  for i in 0..9 loop
    q := p_questions -> i;
    select array_agg(trim(v)) into opts from jsonb_array_elements_text(q -> 'options') v;
    if coalesce(trim(q ->> 'question'), '') = '' or char_length(q ->> 'question') > 200
       or cardinality(opts) <> 4 or exists (select 1 from unnest(opts) o where o = '' or char_length(o) > 80)
       or (q ->> 'correct')::int not between 0 and 3 then
      raise exception 'BAD_QUESTION_%', i + 1 using errcode = 'P0001';
    end if;
    update public.room_questions set question = trim(q ->> 'question'), options = opts, correct = (q ->> 'correct')::smallint
     where room_id = p_room and idx = i;
  end loop;
end $$;

create or replace function public.start_game(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  r := public.sm_teacher_room(p_room);
  if r.status <> 'lobby' then raise exception 'ONLY_IN_LOBBY' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.players where room_id = p_room) then raise exception 'NO_PLAYERS' using errcode = 'P0001'; end if;
  perform public.sm_reset_players(p_room);
  -- kira detik 4 saat: semua klien mula pada start_at yang SAMA mengikut jam server
  update public.rooms set status = 'playing', start_at = now() + interval '4 seconds', paused_at = null, paused_ms = 0, ended_at = null
   where id = p_room returning * into r;
  return public.sm_room_state(r);
end $$;

create or replace function public.pause_game(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  r := public.sm_teacher_room(p_room);
  if r.status <> 'playing' then raise exception 'NOT_PLAYING' using errcode = 'P0001'; end if;
  update public.rooms set status = 'paused', paused_at = greatest(now(), start_at) where id = p_room returning * into r;
  return public.sm_room_state(r);
end $$;

create or replace function public.resume_game(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  r := public.sm_teacher_room(p_room);
  if r.status <> 'paused' then raise exception 'NOT_PAUSED' using errcode = 'P0001'; end if;
  update public.rooms set status = 'playing',
         paused_ms = paused_ms + greatest(0, (extract(epoch from (now() - paused_at)) * 1000)::bigint),
         paused_at = null
   where id = p_room returning * into r;
  -- elak pemain dianggap "melompat" kerana masa jeda
  update public.player_positions set moved_at = now() where room_id = p_room;
  return public.sm_room_state(r);
end $$;

create or replace function public.end_game(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  r := public.sm_teacher_room(p_room);
  if r.status = 'ended' then return public.sm_room_state(r); end if;
  update public.rooms set
     paused_ms = case when status = 'paused' then paused_ms + greatest(0, (extract(epoch from (now() - paused_at)) * 1000)::bigint) else paused_ms end,
     paused_at = null, status = 'ended', ended_at = now()
   where id = p_room returning * into r;
  return public.sm_room_state(r);
end $$;

create or replace function public.reset_room(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  r := public.sm_teacher_room(p_room);
  perform public.sm_reset_players(p_room);
  update public.rooms set status = 'lobby', start_at = null, paused_at = null, paused_ms = 0, ended_at = null
   where id = p_room returning * into r;
  return public.sm_room_state(r);
end $$;

create or replace function public.kick_player(p_room uuid, p_player uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.sm_teacher_room(p_room);
  delete from public.players where id = p_player and room_id = p_room;
end $$;

create or replace function public.room_positions(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room;
  if not found or not (r.teacher_id = auth.uid() or public.sm_is_room_member(p_room)) then raise exception 'NO_ACCESS' using errcode = 'P0001'; end if;
  return public.sm_room_state(r) || public.sm_progress_version(p_room) || jsonb_build_object('positions', public.sm_positions(p_room));
end $$;

-- ---------------------------------------------------------------------
-- 4. RPC MURID
-- ---------------------------------------------------------------------
create or replace function public.join_room(p_code text, p_name text, p_avatar int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; p public.players; c public.game_config; v_name text; v_slot int; s record;
begin
  if auth.uid() is null then raise exception 'NOT_SIGNED_IN' using errcode = 'P0001'; end if;
  select * into r from public.rooms where code = upper(trim(p_code)) for update;  -- kunci: elak perlumbaan had pemain
  if not found then raise exception 'ROOM_NOT_FOUND' using errcode = 'P0001'; end if;
  -- sambung semula: pengguna yang sama kembali ke slot dan progres asal
  select * into p from public.players where room_id = r.id and user_id = auth.uid();
  if found then
    update public.player_positions set seen_at = now() where player_id = p.id;
    return jsonb_build_object('player_id', p.id, 'rejoined', true, 'room', public.sm_room_state(r));
  end if;
  if r.status = 'ended' then raise exception 'ROOM_ENDED' using errcode = 'P0001'; end if;
  if (select count(*) from public.players where room_id = r.id) >= r.max_players then raise exception 'ROOM_FULL' using errcode = 'P0001'; end if;
  v_name := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  if v_name ~ '[[:cntrl:]<>]' then raise exception 'BAD_NAME' using errcode = 'P0001'; end if;
  if char_length(v_name) < 2 or char_length(v_name) > 16 then raise exception 'BAD_NAME_LENGTH' using errcode = 'P0001'; end if;
  if p_avatar is null or p_avatar < 0 or p_avatar > 11 then raise exception 'BAD_AVATAR' using errcode = 'P0001'; end if;
  if exists (select 1 from public.players where room_id = r.id and lower(name) = lower(v_name)) then raise exception 'NAME_TAKEN' using errcode = 'P0001'; end if;
  select coalesce(min(g), 0) into v_slot from generate_series(0, 49) g where g not in (select slot from public.players where room_id = r.id);
  insert into public.players(room_id, user_id, name, avatar, slot) values (r.id, auth.uid(), v_name, p_avatar, v_slot) returning * into p;
  select * into c from public.game_config where id = 1;
  s := public.sm_start_pos(c, v_slot);
  insert into public.player_positions(player_id, room_id, x, y) values (p.id, r.id, s.x, s.y);
  return jsonb_build_object('player_id', p.id, 'rejoined', false, 'room', public.sm_room_state(r));
end $$;

create or replace function public.leave_room(p_room uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.players where room_id = p_room and user_id = auth.uid();
end $$;

-- Denyutan murid di lobi / selepas tamat (status online + keadaan bilik + posisi semua).
create or replace function public.heartbeat(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rooms;
begin
  select * into p from public.players where room_id = p_room and user_id = auth.uid();
  if not found then raise exception 'NOT_IN_ROOM' using errcode = 'P0001'; end if;
  update public.player_positions set seen_at = now() where player_id = p.id;
  select * into r from public.rooms where id = p_room;
  return public.sm_room_state(r) || public.sm_progress_version(p_room) || jsonb_build_object('positions', public.sm_positions(p_room));
end $$;

-- Hantar sampel posisi (dikumpul ~setiap 0.5 s). Server menyemak had laju dan dinding.
-- p_samples: [[x,y], ...] mengikut urutan, maksimum 16. Jawapan: keadaan bilik + posisi semua pemain.
create or replace function public.sync_position(p_room uuid, p_samples jsonb, p_dir int default 0, p_moving boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rooms; c public.game_config; pos public.player_positions;
        s jsonb; px real; py real; nx real; ny real; total real := 0; budget real; dt real; ok boolean := true; v_corrected boolean := false;
begin
  p := public.sm_me(p_room);
  select * into r from public.rooms where id = p_room;
  select * into pos from public.player_positions where player_id = p.id for update;
  update public.player_positions set seen_at = now() where player_id = p.id;
  if r.status = 'playing' and now() >= r.start_at and p.finish_ms is null
     and jsonb_typeof(p_samples) = 'array' and jsonb_array_length(p_samples) between 1 and 16 then
    select * into c from public.game_config where id = 1;
    dt := least(3.0, extract(epoch from (now() - greatest(pos.moved_at, r.start_at))));
    budget := c.speed * 1.3 * dt + 40;     -- toleransi kependaman rangkaian
    px := pos.x; py := pos.y;
    for s in select value from jsonb_array_elements(p_samples) loop
      if jsonb_typeof(s) <> 'array' or jsonb_typeof(s -> 0) <> 'number' or jsonb_typeof(s -> 1) <> 'number' then ok := false; exit; end if;
      nx := (s ->> 0)::real; ny := (s ->> 1)::real;
      total := total + sqrt((nx - px) ^ 2 + (ny - py) ^ 2);
      if total > budget or not public.sm_segment_clear(c, px, py, nx, ny) then ok := false; exit; end if;
      px := nx; py := ny;
    end loop;
    if ok then
      update public.player_positions set x = px, y = py, dir = least(3, greatest(0, coalesce(p_dir, 0))), moving = coalesce(p_moving, false), moved_at = now()
       where player_id = p.id returning * into pos;
    else
      v_corrected := true;
      update public.player_positions set violations = violations + 1, moved_at = now(), moving = false where player_id = p.id returning * into pos;
    end if;
  end if;
  return public.sm_room_state(r) || public.sm_progress_version(p_room) || jsonb_build_object(
    'corrected', v_corrected, 'x', pos.x, 'y', pos.y, 'positions', public.sm_positions(p_room));
end $$;

-- Pemain mesti berada (mengikut posisi SERVER) dalam jarak 30 px dari pusat tile.
create or replace function public.sm_near_tile(p_player uuid, tx int, ty int) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.player_positions pp, public.game_config c
    where pp.player_id = p_player and c.id = 1
      and sqrt((pp.x - (tx * c.tile + c.tile / 2.0)) ^ 2 + (pp.y - (ty * c.tile + c.tile / 2.0)) ^ 2) <= 30)
$$;

create or replace function public.sm_check_cp(p public.players, r public.rooms, p_cp int) returns void
language plpgsql stable security definer set search_path = '' as $$
declare c public.game_config;
begin
  if r.status <> 'playing' or now() < r.start_at then raise exception 'NOT_RUNNING' using errcode = 'P0001'; end if;
  if p.finish_ms is not null then raise exception 'ALREADY_FINISHED' using errcode = 'P0001'; end if;
  if p_cp is null or p_cp < 0 or p_cp > 9 then raise exception 'BAD_CHECKPOINT' using errcode = 'P0001'; end if;
  if (p.cps & (1 << p_cp)) <> 0 then raise exception 'CHECKPOINT_DONE' using errcode = 'P0001'; end if;
  select * into c from public.game_config where id = 1;
  if not public.sm_near_tile(p.id, (c.checkpoints -> p_cp ->> 'x')::int, (c.checkpoints -> p_cp ->> 'y')::int) then
    raise exception 'NOT_AT_CHECKPOINT' using errcode = 'P0001';
  end if;
end $$;

-- Soalan dihantar TANPA jawapan.
create or replace function public.open_checkpoint(p_room uuid, p_cp int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rooms; q public.room_questions;
begin
  p := public.sm_me(p_room);
  select * into r from public.rooms where id = p_room;
  perform public.sm_check_cp(p, r, p_cp);
  select * into q from public.room_questions where room_id = p_room and idx = p_cp;
  return jsonb_build_object('cp', p_cp, 'place', q.place, 'question', q.question, 'options', to_jsonb(q.options), 'attempts', p.attempts[p_cp + 1]);
end $$;

create or replace function public.submit_answer(p_room uuid, p_cp int, p_choice int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rooms; q public.room_questions; v_pts int; v_ok boolean;
begin
  p := public.sm_me(p_room);
  select * into r from public.rooms where id = p_room;
  perform public.sm_check_cp(p, r, p_cp);
  if p_choice is null or p_choice < 0 or p_choice > 3 then raise exception 'BAD_CHOICE' using errcode = 'P0001'; end if;
  select * into q from public.room_questions where room_id = p_room and idx = p_cp;
  v_ok := (p_choice = q.correct);
  insert into public.answer_log(room_id, player_id, cp, choice, correct) values (p_room, p.id, p_cp, p_choice, v_ok);
  if v_ok then
    v_pts := (array[100, 60, 30, 10])[least(4, p.attempts[p_cp + 1] + 1)];
    update public.players set score = score + v_pts, cps = cps | (1 << p_cp), cp_count = cp_count + 1, last_cp_ms = public.sm_game_ms(r), updated_at = now()
     where id = p.id returning * into p;
    return jsonb_build_object('correct', true, 'points', v_pts, 'score', p.score, 'cps', p.cps);
  else
    update public.players set attempts[p_cp + 1] = attempts[p_cp + 1] + 1, updated_at = now() where id = p.id returning * into p;
    -- seperti prototaip: jawapan betul dipaparkan selepas salah; markah dikurangkan pada cubaan seterusnya
    return jsonb_build_object('correct', false, 'correct_index', q.correct, 'attempts', p.attempts[p_cp + 1]);
  end if;
end $$;

create or replace function public.finish_game(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rooms; c public.game_config;
begin
  p := public.sm_me(p_room);
  select * into r from public.rooms where id = p_room for update;
  if r.status <> 'playing' or now() < r.start_at then raise exception 'NOT_RUNNING' using errcode = 'P0001'; end if;
  if p.finish_ms is not null then return jsonb_build_object('finish_ms', p.finish_ms); end if;
  if p.cps <> 1023 then raise exception 'CHECKPOINTS_INCOMPLETE' using errcode = 'P0001'; end if;
  select * into c from public.game_config where id = 1;
  if not public.sm_near_tile(p.id, c.finish_x, c.finish_y) then raise exception 'NOT_AT_FINISH' using errcode = 'P0001'; end if;
  update public.players set finish_ms = public.sm_game_ms(r), updated_at = now() where id = p.id returning * into p;
  update public.player_positions set moving = false where player_id = p.id;
  if not exists (select 1 from public.players where room_id = p_room and finish_ms is null) then
    update public.rooms set status = 'ended', ended_at = now() where id = p_room;
  end if;
  return jsonb_build_object('finish_ms', p.finish_ms);
end $$;

create or replace function public.room_state(p_room uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.rooms;
begin
  select * into r from public.rooms where id = p_room;
  if not found or not (r.teacher_id = auth.uid() or public.sm_is_room_member(p_room)) then raise exception 'NO_ACCESS' using errcode = 'P0001'; end if;
  return public.sm_room_state(r);
end $$;

-- ---------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (baca sahaja; tiada polisi tulis)
-- ---------------------------------------------------------------------
alter table public.game_config       enable row level security;
alter table public.teachers          enable row level security;
alter table public.default_questions enable row level security;
alter table public.rooms             enable row level security;
alter table public.room_questions    enable row level security;
alter table public.players           enable row level security;
alter table public.player_positions  enable row level security;
alter table public.answer_log        enable row level security;

create policy "config dibaca pengguna log masuk" on public.game_config for select to authenticated using (true);
create policy "bilik: guru pemilik atau ahli" on public.rooms for select to authenticated
  using (teacher_id = (select auth.uid()) or public.sm_is_room_member(id));
create policy "soalan: guru pemilik sahaja" on public.room_questions for select to authenticated
  using (public.sm_is_room_teacher(room_id));
create policy "pemain: guru atau ahli bilik" on public.players for select to authenticated
  using (public.sm_is_room_teacher(room_id) or public.sm_is_room_member(room_id));
create policy "posisi: guru atau ahli bilik" on public.player_positions for select to authenticated
  using (public.sm_is_room_teacher(room_id) or public.sm_is_room_member(room_id));
create policy "log jawapan: guru pemilik" on public.answer_log for select to authenticated
  using (public.sm_is_room_teacher(room_id));
-- teachers & default_questions: tiada polisi => tidak boleh dibaca/ditulis oleh klien.

revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
revoke all on all tables in schema public from anon;

-- Fungsi: hanya pengguna log masuk boleh panggil RPC awam; fungsi dalaman sm_* tidak boleh dipanggil terus.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function
  public.create_room(int), public.save_questions(uuid, jsonb), public.start_game(uuid), public.pause_game(uuid),
  public.resume_game(uuid), public.end_game(uuid), public.reset_room(uuid), public.kick_player(uuid, uuid),
  public.room_positions(uuid), public.join_room(text, text, int), public.leave_room(uuid), public.heartbeat(uuid),
  public.sync_position(uuid, jsonb, int, boolean), public.open_checkpoint(uuid, int), public.submit_answer(uuid, int, int),
  public.finish_game(uuid), public.room_state(uuid),
  -- digunakan dalam polisi RLS (mesti boleh dilaksana oleh peranan authenticated)
  public.sm_is_room_member(uuid), public.sm_is_room_teacher(uuid), public.sm_is_anon(), public.sm_is_teacher()
to authenticated;
alter default privileges in schema public revoke execute on functions from public, anon;

-- ---------------------------------------------------------------------
-- 6. REALTIME (Postgres Changes)
--    * rooms   : semua klien melanggan (START / PAUSE / TAMAT sampai serta-merta)
--    * players : hanya papan pemuka guru melanggan (leaderboard live). Murid memuat semula
--                senarai pemain apabila 'pv' dalam jawapan sync berubah.
--    * posisi  : TIDAK disiarkan melalui realtime (jimat kuota mesej; lihat README)
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table public.rooms, public.players;

-- ===== 20261215000100_game_config.sql =====
-- DIJANA oleh scripts/gen-config-sql.mjs (map) — jangan sunting dengan tangan.
insert into public.game_config(id, w, h, tile, grid, start_x, start_y, finish_x, finish_y, checkpoints, speed)
values (1, 43, 25, 40,
  '1111111111111111111111111111111111111111111111111111110001111111110000010111111111110111111111111110111111111110101011111111111011111111111100011111111100010001111111111101111111111110101111111110111110111111111110111111111111000000000000000100000001000100011111111111101111111011101011111111101010101100000000010000000100010100000001000100010110111111101110111111101010111110101111111011010100010001000000010000010000010101000001101010101011101011101110101011111010101111110001010001000100010001000100000000000000011110101111101111101010101111111110111111101100000000000000010000010100000000000000010110111110101010111110101110000000000000001011011111010001010000010000000000000000000101101111111110101011111110100000000000000010110111110001000001000001010000000000000001011011111010101110111110101000000000000000101100000101000101000001000100000000000000000110111110101010111110111010000000000000001011010000010100010001000101000000000000000101111011111011101010111010111110111111111110110000000000000000000000000000000000000000011111111111111111111111111111111111111111111',
  1, 23, 32, 17, '[{"x":7,"y":23},{"x":13,"y":19},{"x":7,"y":17},{"x":5,"y":9},{"x":11,"y":5},{"x":19,"y":7},{"x":25,"y":7},{"x":35,"y":7},{"x":29,"y":15},{"x":37,"y":21}]'::jsonb, 150)
on conflict (id) do update set w = excluded.w, h = excluded.h, tile = excluded.tile, grid = excluded.grid, start_x = excluded.start_x, start_y = excluded.start_y, finish_x = excluded.finish_x, finish_y = excluded.finish_y, checkpoints = excluded.checkpoints, speed = excluded.speed;


-- ===== 20261216000000_soalan_dua_pilihan.sql =====
-- Sokongan soalan 2 pilihan (Betul / Salah) selain soalan 4 pilihan (A–D).
-- Selamat dijalankan pada pangkalan data baharu atau yang sudah di-deploy.

alter table public.default_questions drop constraint if exists default_questions_options_check;
alter table public.default_questions drop constraint if exists default_questions_correct_check;
alter table public.default_questions drop constraint if exists default_questions_options_valid;
alter table public.default_questions add constraint default_questions_options_valid
  check (cardinality(options) in (2, 4) and correct >= 0 and correct < cardinality(options));

alter table public.room_questions drop constraint if exists room_questions_options_check;
alter table public.room_questions drop constraint if exists room_questions_correct_check;
alter table public.room_questions drop constraint if exists room_questions_options_valid;
alter table public.room_questions add constraint room_questions_options_valid
  check (cardinality(options) in (2, 4) and correct >= 0 and correct < cardinality(options));

create or replace function public.save_questions(p_room uuid, p_questions jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.rooms; q jsonb; i int; opts text[];
begin
  r := public.sm_teacher_room(p_room);
  if r.status <> 'lobby' then raise exception 'ONLY_IN_LOBBY' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_array_length(p_questions) <> 10 then raise exception 'NEED_10_QUESTIONS' using errcode = 'P0001'; end if;
  for i in 0..9 loop
    q := p_questions -> i;
    select array_agg(trim(v)) into opts from jsonb_array_elements_text(q -> 'options') v;
    if coalesce(trim(q ->> 'question'), '') = '' or char_length(q ->> 'question') > 200
       or coalesce(cardinality(opts), 0) not in (2, 4) or exists (select 1 from unnest(opts) o where o = '' or char_length(o) > 80)
       or (q ->> 'correct')::int < 0 or (q ->> 'correct')::int >= cardinality(opts) then
      raise exception 'BAD_QUESTION_%', i + 1 using errcode = 'P0001';
    end if;
    update public.room_questions set question = trim(q ->> 'question'), options = opts, correct = (q ->> 'correct')::smallint
     where room_id = p_room and idx = i;
  end loop;
end $$;

create or replace function public.submit_answer(p_room uuid, p_cp int, p_choice int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p public.players; r public.rooms; q public.room_questions; v_pts int; v_ok boolean;
begin
  p := public.sm_me(p_room);
  select * into r from public.rooms where id = p_room;
  perform public.sm_check_cp(p, r, p_cp);
  select * into q from public.room_questions where room_id = p_room and idx = p_cp;
  if p_choice is null or p_choice < 0 or p_choice >= cardinality(q.options) then raise exception 'BAD_CHOICE' using errcode = 'P0001'; end if;
  v_ok := (p_choice = q.correct);
  insert into public.answer_log(room_id, player_id, cp, choice, correct) values (p_room, p.id, p_cp, p_choice, v_ok);
  if v_ok then
    v_pts := (array[100, 60, 30, 10])[least(4, p.attempts[p_cp + 1] + 1)];
    update public.players set score = score + v_pts, cps = cps | (1 << p_cp), cp_count = cp_count + 1, last_cp_ms = public.sm_game_ms(r), updated_at = now()
     where id = p.id returning * into p;
    return jsonb_build_object('correct', true, 'points', v_pts, 'score', p.score, 'cps', p.cps);
  else
    update public.players set attempts[p_cp + 1] = attempts[p_cp + 1] + 1, updated_at = now() where id = p.id returning * into p;
    -- seperti prototaip: jawapan betul dipaparkan selepas salah; markah dikurangkan pada cubaan seterusnya
    return jsonb_build_object('correct', false, 'correct_index', q.correct, 'attempts', p.attempts[p_cp + 1]);
  end if;
end $$;

-- kekalkan hak akses yang sama seperti migration asal
revoke all on function public.save_questions(uuid, jsonb) from public, anon;
revoke all on function public.submit_answer(uuid, int, int) from public, anon;
grant execute on function public.save_questions(uuid, jsonb) to authenticated;
grant execute on function public.submit_answer(uuid, int, int) to authenticated;

-- ===== 20261216000100_default_questions.sql =====
-- DIJANA oleh scripts/gen-config-sql.mjs (questions) — jangan sunting dengan tangan.
insert into public.default_questions(idx, place, question, options, correct) values
  (0, 'Pondok Pengawal', 'Menurut teori Fullan, perubahan sebenar berlaku apabila...', array['Dokumen dan fail dikemas kini', 'Pemahaman, kemahiran dan cara kerja guru berubah', 'Pekeliling baharu dikeluarkan', 'Semua program sekolah ditambah'], 1),
  (1, 'Taman Bunga', 'Antara berikut, yang manakah merupakan faktor perubahan sukar dilaksanakan?', array['Kepentingan semua pihak sentiasa sama', 'Semua sekolah mempunyai sumber seragam', 'Ketidakpastian, budaya dan kapasiti terhad', 'Semua warga sekolah menerima perubahan'], 2),
  (2, 'Kolam Ikan', 'Masalah teknikal biasanya boleh diselesaikan melalui...', array['Perubahan kepercayaan dan hubungan', 'Dialog tanpa kepakaran khusus', 'Kepakaran dan prosedur yang diketahui', 'Perubahan minda seluruh organisasi'], 2),
  (3, 'Tapak Perhimpunan', 'Guru kurang yakin melaksanakan pembelajaran terbeza. Situasi ini lebih tepat dikategorikan sebagai...', array['Masalah teknikal', 'Masalah adaptif', 'Masalah jadual', 'Masalah sumber fizikal sahaja'], 1),
  (4, 'Pejabat Sekolah', 'Apakah komponen kapasiti perubahan yang dihuraikan dalam pembentangan?
I. Pengetahuan
II. Kemahiran
III. Hubungan
IV. Persaingan antara guru', array['I dan II sahaja', 'I, II dan III sahaja', 'II, III dan IV sahaja', 'I, II, III dan IV'], 1),
  (5, 'Perpustakaan', 'Perubahan yang sama pasti memberikan kesan yang seragam kepada semua sekolah.', array['Betul', 'Salah'], 1),
  (6, 'Makmal Sains', 'Apakah tindakan pemimpin yang sesuai ketika menghadapi ketidakpastian?', array['Menyembunyikan maklumat yang belum lengkap', 'Membuat keputusan sekali tanpa semakan', 'Menggunakan bukti, memantau dan menyemak keputusan', 'Mengelakkan maklum balas warga sekolah'], 2),
  (7, 'Kantin', 'Apakah ciri komunikasi perubahan yang berkesan ketika ketidakpastian?
I. Kerap
II. Konsisten
III. Telus
IV. Sehala sahaja', array['I dan II sahaja', 'I, II dan III sahaja', 'II, III dan IV sahaja', 'I, II, III dan IV'], 1),
  (8, 'Padang', 'Adaptasi bermaksud mengabaikan matlamat asal perubahan apabila berlaku rintangan.', array['Betul', 'Salah'], 1),
  (9, 'Trek Larian', 'Apakah model ringkas memimpin perubahan kompleks yang ditunjukkan dalam pembentangan?', array['Tindakan → Arahan → Penilaian → Penamatan', 'Konteks → Kapasiti → Koheren → Tindakan → Pembelajaran', 'Perancangan → Pelancaran → Pemantauan → Penutupan', 'Kepimpinan → Kawalan → Arahan → Pematuhan'], 1)
on conflict (idx) do update set place = excluded.place, question = excluded.question, options = excluded.options, correct = excluded.correct;

-- ===== 20261217000000_grant_select.sql =====
-- Beri hak SELECT secara JELAS kepada peranan `authenticated`.
-- Projek Supabase baharu mungkin tidak lagi memberi hak jadual secara automatik kepada anon/authenticated.
-- Tanpa hak ini, guru dan murid tidak dapat membaca bilik/pemain (RLS masih menapis baris mana yang boleh dibaca),
-- dan Realtime tidak menghantar perubahan. Selamat dijalankan berulang kali.
grant usage on schema public to authenticated;
grant select on table
  public.game_config, public.rooms, public.room_questions,
  public.players, public.player_positions, public.answer_log
to authenticated;
-- teachers & default_questions sengaja TIDAK diberi: klien tidak perlu membacanya (fungsi SECURITY DEFINER yang membaca).
revoke all on table public.teachers, public.default_questions from anon, authenticated;
