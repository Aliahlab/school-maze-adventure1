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
