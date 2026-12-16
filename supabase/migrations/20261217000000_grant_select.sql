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
