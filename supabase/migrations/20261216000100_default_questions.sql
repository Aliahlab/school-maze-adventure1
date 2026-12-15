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
