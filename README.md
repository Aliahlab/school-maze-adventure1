# School Maze Adventure — Multiplayer (Supabase)

Versi multiplayer sebenar bagi prototaip *School Maze Adventure*. Guru mencipta bilik dan murid
menyertainya dengan room code. Semua pemain berada dalam maze sekolah yang sama, dan **server
(PostgreSQL dalam Supabase) ialah sumber autoritatif** untuk status permainan, posisi sah, checkpoint,
skor dan masa tamat.

> **Prototaip asal tidak diubah.** Artifact prototaip (simulasi bot, satu peranti) masih berfungsi seperti
> sebelumnya. Salinannya ada di `prototype/index.html`. Versi multiplayer ini ialah aplikasi web berasingan
> kerana halaman Artifact di claude.ai tidak dibenarkan membuat sambungan rangkaian ke hos luar
> (CSP menyekat `fetch`/WebSocket ke Supabase). Oleh itu multiplayer **tidak boleh** berjalan di dalam Artifact.

---

## 1. Seni bina

```
Pelayar murid (React + canvas)        Pelayar guru (React)
  │  ramal gerakan sendiri              │
  │  RPC sync_position (2×/s)           │  RPC room_positions (3×/s)
  │  RPC open_checkpoint / submit_answer│  RPC start/pause/resume/end/reset/kick
  ▼                                     ▼
Supabase ─ Auth (murid: tanpa nama · guru: e-mel+kata laluan)
         ─ PostgREST → fungsi RPC SECURITY DEFINER (semua logik permainan)
         ─ Realtime (Postgres Changes): rooms → semua; players → guru
         ─ PostgreSQL + Row Level Security
```

| Data | Laluan | Sebab |
|---|---|---|
| START / PAUSE / TAMAT | Realtime `rooms` + sandaran denyutan | Murid serta-merta tahu. Jika acara realtime terlepas, denyutan 2 s menangkapnya sebelum kira detik 4 s tamat |
| Posisi avatar | RPC HTTP berkelompok (`sync_position`) | Server mengesahkan laju & dinding. **Tidak** menggunakan kuota mesej Realtime |
| Skor / checkpoint | RPC → jadual `players` → Realtime kepada guru | Leaderboard guru live. Murid muat semula apabila versi progres (`pv`) berubah |

**Kenapa posisi tidak melalui Realtime Broadcast?** Pelan Free Supabase dihadkan kepada
**100 mesej Realtime/saat**, dan setiap siaran dikira sekali bagi setiap penerima
([had Realtime](https://supabase.com/docs/guides/realtime/limits),
[kiraan mesej](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-messages)).
Jika 33 murid menyiarkan posisi 5×/saat kepada 34 penerima, hasilnya ≈ 5,600 mesej/s, dan sambungan
akan diputuskan. Reka bentuk ini menggunakan ±400 mesej Realtime bagi satu permainan penuh.

## 2. Struktur projek

```
school-maze-multiplayer/
├── supabase/
│   ├── config.jsonc                         # konfigurasi Supabase tempatan (CLI)
│   ├── migrations/
│   │   ├── 20261215000000_school_maze.sql   # jadual, fungsi RPC, RLS, realtime
│   │   ├── 20261215000100_game_config.sql   # DIJANA: grid peta
│   │   ├── 20261216000000_soalan_dua_pilihan.sql # soalan Betul/Salah (2 pilihan)
│   │   ├── 20261216000100_default_questions.sql # DIJANA: 10 soalan lalai
│   │   └── 20261217000000_grant_select.sql      # hak SELECT jelas (projek Supabase baharu)
│   └── seed.sql                             # tempatan sahaja: e-mel guru ujian
├── web/                                     # frontend React + Vite
│   ├── .env.example
│   ├── index.html
│   └── src/
│       ├── main.jsx, App.jsx, styles.css
│       ├── lib/supabase.js                  # klien Supabase + mesej ralat BM
│       ├── game/   map.js avatars.js render.js sound.js questions.js
│       ├── net/    student.js teacher.js interp.js store.js
│       └── ui/     Student.jsx Teacher.jsx common.jsx
├── scripts/gen-config-sql.mjs               # jana migration peta daripada web/src/game/map.js
├── tests/backend-33.mjs                     # ujian integrasi 1 guru + 33 murid
├── tests/e2e-browser.mjs                    # ujian pelayar: UI guru + 2 UI murid + 31 bot
└── prototype/index.html                     # prototaip asal (simulasi, tanpa backend)
```

## 3. Struktur pangkalan data

| Jadual | Kandungan | Siapa boleh baca (RLS) | Tulis |
|---|---|---|---|
| `game_config` | grid peta (`'0'` laluan / `'1'` dinding), mula, tamat, 10 checkpoint, laju | pengguna log masuk | migration |
| `teachers` | e-mel guru yang dibenarkan | **tiada** (pentadbir sahaja) | SQL Editor |
| `default_questions` | 10 soalan lalai (Kuiz Pengurusan Perubahan dalam Konteks Kompleks); 4 pilihan A–D atau 2 pilihan Betul/Salah | tiada | migration |
| `rooms` | `code`, `teacher_id`, `status` (lobby/playing/paused/ended), `max_players`, `start_at`, `paused_at`, `paused_ms`, `ended_at` | guru pemilik, ahli bilik | RPC sahaja |
| `room_questions` | soalan bilik + `correct` | **guru pemilik sahaja** | RPC `save_questions` |
| `players` | `name`, `avatar`, `slot`, `score`, `cps` (bitmask), `cp_count`, `attempts[]`, `last_cp_ms`, `finish_ms`, `updated_at` | guru bilik, ahli bilik | RPC sahaja |
| `player_positions` | `x`, `y`, `dir`, `moving`, `moved_at`, `seen_at`, `violations` | guru bilik, ahli bilik | RPC sahaja |
| `answer_log` | setiap jawapan (audit) | guru pemilik | RPC sahaja |

Indeks unik `players(room_id, lower(name))` menghalang nama berulang. `rooms.code` adalah unik
(6 aksara, tanpa O/0/I/1).

### Fungsi RPC (semua `SECURITY DEFINER`, `search_path=''`)

| Guru | Murid | Kongsi |
|---|---|---|
| `create_room(p_max_players)` | `join_room(p_code, p_name, p_avatar)` | `room_state(p_room)` |
| `save_questions(p_room, p_questions)` | `sync_position(p_room, p_samples, p_dir, p_moving)` | `room_positions(p_room)` |
| `start_game` · `pause_game` · `resume_game` | `open_checkpoint(p_room, p_cp)` | |
| `end_game` · `reset_room` · `kick_player` | `submit_answer(p_room, p_cp, p_choice)` | |
| | `finish_game` · `heartbeat` · `leave_room` | |

### Apa yang disahkan oleh server

- **Bilik:** room code sah; had pemain dikunci dengan `SELECT … FOR UPDATE` supaya tiada perlumbaan (pemain ke-34 → `ROOM_FULL`); nama 2–16 aksara dan unik; bilik tamat → `ROOM_ENDED`.
- **Status:** hanya guru pemilik boleh START/PAUSE/RESUME/TAMAT/RESET. START menetapkan `start_at = now() + 4 s`, jadi semua klien mula pada masa server yang sama. Masa jeda ditolak daripada masa permainan.
- **Posisi:** ditolak sebelum `start_at`, ketika jeda dan selepas tamat. Jumlah jarak sampel ≤ `laju × 1.3 × Δt + 40 px`, dan setiap segmen disemak setiap 6 px supaya tidak melalui tile dinding. Posisi yang gagal dibetulkan (`corrected=true`) dan dicatat dalam `violations`.
- **Checkpoint:** posisi **server** mesti ≤ 30 px dari pusat checkpoint. Soalan dihantar **tanpa** jawapan. Skor 100/60/30/10 mengikut cubaan dikira di server. Garisan TAMAT memerlukan kesemua 10 checkpoint dan posisi server di garisan tamat.

## 4. Keselamatan & akses guru

- Frontend hanya mengandungi **URL projek** dan **kunci anon/publishable**. Kunci ini memang direka untuk didedahkan; semua akses dikawal oleh RLS dan RPC. `web/src/lib/supabase.js` enggan berjalan jika diberi kunci `service_role` atau `sb_secret_`.
- **Tiada polisi INSERT/UPDATE/DELETE** untuk klien, dan semua hak tulis jadual ditarik balik daripada `anon` dan `authenticated`. Ujian mengesahkan bahawa `update players set score=9999` gagal dengan *permission denied*.
- **Guru:** log masuk Supabase Auth (e-mel + kata laluan, e-mel disahkan) **dan** e-mel tersebut mesti wujud dalam `teachers`. Mendaftar sendiri tidak memberi akses guru. Akaun tanpa nama tidak boleh menjadi guru.
- **Murid:** log masuk tanpa nama (`signInAnonymously`). Token sesi disimpan oleh supabase-js dan digunakan untuk **sambung semula** ke slot yang sama. Ini hanya identiti; semua keadaan permainan berada di server.

## 5. Konfigurasi backend (Supabase Cloud)

1. Cipta projek di <https://supabase.com/dashboard> (rantau dekat Malaysia, contohnya *Southeast Asia (Singapore)*).
2. **Jalankan migration**, pilih salah satu:
   - CLI: `npx supabase login`, kemudian `npx supabase link --project-ref <ref>`, kemudian `npx supabase db push`
   - atau tampal kandungan semua fail dalam `supabase/migrations/` (mengikut urutan nama) ke **SQL Editor** dan *Run*.
3. **Authentication → Sign In / Providers**:
   - Hidupkan **Allow anonymous sign-ins**.
   - Biarkan **Email** hidup, dengan **Confirm email** dihidupkan.
4. **Authentication → Rate Limits**: naikkan **Anonymous sign-ins per hour** daripada lalai **30 sejam bagi setiap IP**. Ini **wajib**: satu kelas di sekolah biasanya berkongsi satu IP awam, jadi 33 murid melebihi had 30. Cadangan: 300 atau lebih.
5. **Authentication → URL Configuration**: tetapkan *Site URL* kepada URL frontend anda (untuk pautan pengesahan e-mel guru).
6. **Tambah guru** (SQL Editor):
   ```sql
   insert into public.teachers(email) values ('nama.guru@sekolah.edu.my');
   ```
   Guru kemudian mendaftar atau log masuk di `https://<laman-anda>/#guru`.
7. (Disyorkan) **Authentication → Attack Protection**: hidupkan CAPTCHA untuk mengurangkan penyalahgunaan log masuk tanpa nama.
8. Realtime: migration sudah menambah `rooms` dan `players` ke publication `supabase_realtime`. Tiada tetapan tambahan.

## 6. Pemboleh ubah persekitaran (`web/.env`)

| Nama | Wajib | Nilai |
|---|---|---|
| `VITE_SUPABASE_URL` | ya | `https://<ref>.supabase.co` (Project Settings → API) |
| `VITE_SUPABASE_ANON_KEY` | ya | kunci **anon** atau **publishable**. **Jangan** gunakan service_role/secret |
| `VITE_SYNC_INTERVAL_MS` | tidak | lalai `500` (sync 2×/s). `1000` mengurangkan beban server separuh, tetapi paparan guru lebih lambat |
| `VITE_TEACHER_POLL_MS` | tidak | lalai `333` |

`SUPABASE_SERVICE_ROLE_KEY` hanya digunakan oleh skrip ujian di mesin pembangun, **tidak** dalam `web/`.

## 7. Pembangunan tempatan & deployment

```bash
npm install && (cd web && npm install)
npx supabase start            # perlukan Docker; menjalankan Postgres, Auth, Realtime, REST
npx supabase status -o env    # salin API_URL & ANON_KEY ke web/.env (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
cd web && npm run dev         # http://localhost:5173  (guru: http://localhost:5173/#guru)
```

Akaun guru tempatan: `seed.sql` menambah `guru@sekolah.test` ke `teachers`. Daftarkan akaun itu di `/#guru`;
pengesahan e-mel dimatikan secara tempatan.

**Deployment frontend** (laman statik, mana-mana hos):

```bash
cd web && npm run build        # hasil dalam web/dist
```

- **Netlify / Vercel / Cloudflare Pages:** direktori binaan `web`, arahan `npm run build`, direktori output `dist`. Tetapkan `VITE_SUPABASE_URL` dan `VITE_SUPABASE_ANON_KEY` dalam tetapan *Environment variables* hos.
- **GitHub Pages / pelayan sekolah:** muat naik isi `web/dist/`. Laluan relatif (`base: './'`) sudah ditetapkan.
- Gunakan **HTTPS** (diperlukan untuk audio dan clipboard pada telefon).

Pautan murid: `https://<laman-anda>/?room=ABC234`. Papan pemuka guru: `https://<laman-anda>/#guru`.

**Ralat `Cannot read properties of null (reading 'start_at')` semasa mencipta bilik:** projek Supabase baharu
mungkin tidak memberi hak SELECT secara automatik. Jalankan `supabase/migrations/20261217000000_grant_select.sql`
di SQL Editor (selamat diulang). Fail `supabase/setup-semua.sql` sudah mengandunginya.

### Satu fail HTML untuk Netlify (tanpa membina semula)

`cd web && npm run build:single` menghasilkan **`web/dist-single/index.html`**: satu fail yang mengandungi semua kod.
Fail ini **tidak** mengandungi tetapan Supabase. Guru memasukkannya sekali di skrin **Tetapan Server**.

1. Buka <https://app.netlify.com/drop> dan seret fail `index.html` itu ke situ. Netlify memberi pautan `https://<nama>.netlify.app`.
2. Buka `https://<nama>.netlify.app/#guru`. Skrin **Tetapan Server** muncul.
   - Tampal **Project URL** Supabase, atau alamat dashboard `https://supabase.com/dashboard/project/<id>`, atau Project ID.
   - Tampal kunci **anon public / publishable**. Kunci `service_role` / `sb_secret_` ditolak.
   - Aplikasi menyemak bentuk kunci, projek kunci, sambungan server, log masuk tanpa nama, dan sama ada SQL sudah dijalankan.
3. Dalam Supabase → Authentication → URL Configuration, tetapkan *Site URL* dan *Redirect URLs* kepada pautan Netlify itu.
4. Log masuk guru dan cipta bilik. Tekan **Salin pautan** dan hantar pautan **penuh** itu kepada murid.
   Pautan itu membawa tetapan server (`&s=…&k=…`, nilai awam sahaja). Pelayar murid menyimpannya, kemudian membuangnya dari bar alamat.

Had: murid yang membuka laman **tanpa** pautan guru (kali pertama pada peranti itu) diminta mendapatkan pautan daripada guru.
Untuk mengelakkan langkah ini, gunakan binaan biasa dengan `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` (GitHub Pages di bawah).
Tetapan boleh ditukar di `#tetapan` (butang **Tetapan server** di papan pemuka guru).

### Deploy melalui GitHub (GitHub Pages, automatik)

Fail `.github/workflows/deploy-pages.yml` membina `web/` dan menerbitkannya setiap kali kod ditolak ke `main`.

1. Siapkan backend Supabase Cloud dahulu (bahagian 5).
2. Tolak projek ini ke repositori GitHub anda (cawangan `main`).
3. Dalam repositori GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
4. **Settings → Secrets and variables → Actions → tab Variables → New repository variable**, tambah dua pemboleh ubah:
   - `VITE_SUPABASE_URL`: Project URL Supabase anda.
   - `VITE_SUPABASE_ANON_KEY`: kunci **anon / publishable** sahaja. Workflow menolak `sb_secret_`, dan aplikasi menolak kunci service_role.
5. **Actions → Deploy ke GitHub Pages → Run workflow** (atau tolak sebarang commit). Bila siap, pautan muncul di Settings → Pages:
   `https://<nama-pengguna>.github.io/<nama-repo>/`
6. Dalam Supabase: **Authentication → URL Configuration**, tetapkan *Site URL* kepada pautan Pages itu dan tambah
   `https://<nama-pengguna>.github.io/<nama-repo>/**` dalam *Redirect URLs*, supaya e-mel pengesahan guru kembali ke laman yang betul.

Pautan murid: `https://<nama-pengguna>.github.io/<nama-repo>/?room=ABC234`. Guru: `.../<nama-repo>/#guru`.

Nota: GitHub Pages percuma hanya untuk repositori **public** (melainkan akaun GitHub berbayar). Ini selamat kerana
tiada rahsia dalam kod: `.env` diabaikan oleh git, dan URL serta kunci anon Supabase memang awam. Keselamatan
bergantung pada RLS dan fungsi RPC di server.

**Jika anda ubah peta** (`web/src/game/map.js`) **atau soalan lalai** (`web/src/game/questions.js`), jana semula
migration dengan `npm run gen:sql`, kemudian jalankan semula fail yang berubah (`20261215000100_game_config.sql` dan/atau
`20261216000100_default_questions.sql`) di SQL Editor. Soalan lalai hanya disalin ke bilik **baharu**. Bilik lama
mengekalkan soalannya, dan guru boleh menyuntingnya di tab **Soalan** semasa di lobi.

**Format soalan:**
- Setiap soalan mempunyai 4 pilihan (A–D) **atau** 2 pilihan (Betul/Salah).
- Pilih jenis soalan dalam editor guru.
- Untuk soalan berpernyataan, tulis setiap pernyataan pada baris baharu selepas soalan, contohnya `I. Pengetahuan`. Murid melihatnya sebagai senarai.
- Server menolak bilangan pilihan selain 2 atau 4, dan indeks jawapan yang tidak sah.

## 8. Ujian yang telah dijalankan (keputusan sebenar)

Semua ujian dijalankan pada **tumpukan Supabase tempatan sebenar** (`supabase start`: Postgres 17, GoTrue,
Realtime, PostgREST) dalam satu bekas Linux. Klien dan server berada pada mesin yang sama, jadi kependaman
rangkaian Internet **tidak** termasuk.

```bash
set -a; source <(npx supabase status -o env | sed 's/^API_URL/SUPABASE_URL/;s/^ANON_KEY/SUPABASE_ANON_KEY/;s/^SERVICE_ROLE_KEY/SUPABASE_SERVICE_ROLE_KEY/'); set +a
node tests/backend-33.mjs
(cd web && npm run build && npx vite preview --port 4173) &   node tests/e2e-browser.mjs
```

**`tests/backend-33.mjs`: 40/40 lulus.** 1 guru + 33 klien supabase-js tanpa nama, setiap satu dengan WebSocket
Realtime sendiri; bot bergerak sepanjang maze dan menjawab soalan.

- 33 murid sertai serentak; pemain ke-34 → `ROOM_FULL`; nama berulang → `NAME_TAKEN`; kod salah → `ROOM_NOT_FOUND`.
- Murid tidak boleh membaca jawapan, mengubah skor atau status secara terus, menekan START, atau memanggil fungsi dalaman. Orang luar tidak nampak pemain atau menerima acara bilik.
- Penipuan ditolak: teleport, menembusi pagar, membuka atau menjawab checkpoint dari jauh, dan tamat tanpa 10 checkpoint.
- PAUSE membekukan pergerakan; RESUME tidak mengira masa jeda; sambung semula mengekalkan slot, nama dan skor.
- 33/33 tamat; **0 pembetulan palsu** untuk murid jujur; skor server = formula bagi semua 33.

**`tests/e2e-browser.mjs`: 20/20 lulus** dalam Chromium. Guru melalui UI (log masuk, cipta bilik), 2 murid melalui UI
pada saiz telefon landskap (844×390) dan 31 bot, iaitu 33 pemain.

- ROOM FULL dipaparkan kepada pemain ke-34.
- Kira detik muncul serentak; semua klien guna `start_at` yang sama.
- Joystick berfungsi; posisi murid di papan guru sepadan (beza 0.1 px selepas berhenti).
- Jawapan salah dipaparkan dengan jawapan betul.
- PAUSE/RESUME daripada UI guru berfungsi.
- **Muat semula halaman di tengah permainan → disambung semula dengan skor dan checkpoint yang sama.**
- Murid tamat dengan skor 960 yang dikira server; TAMATKAN SESI sampai ke semua murid; tiada ralat JavaScript.

### Prestasi yang diukur (33 pemain)

| Ukuran | Hasil |
|---|---|
| `sync_position` | p50 4.9 ms, p95 8.0 ms (localhost) · ±81 req/s untuk 33 murid pada 2 Hz |
| `submit_answer` / `open_checkpoint` | p50 ±3.5 ms, p95 ±7.5 ms |
| START → murid terima (Realtime) | 70–190 ms (kira detik 4 s) |
| Kelewatan posisi di paparan guru | usia data p50 256 ms, p95 504 ms; beza dari posisi sebenar p50 28 px, p95 59 px; ditambah penimbal interpolasi ±0.9 s |
| Payload sync bagi setiap murid | naik ±0.3 KB/s, turun ±2.1 KB/s (JSON sebelum gzip; tidak termasuk overhead HTTP/TLS) → ±70 KB/s turun untuk 33 murid |
| Mesej Realtime bagi satu permainan | ±170 `rooms` + ±400 `players` (jauh di bawah 2 juta/bulan pelan Free) |
| FPS murid, 33 avatar (Chromium headless, tanpa GPU) | 60 FPS; **58–60 FPS dengan CPU diperlahankan 4×** (visual v2: cache pada resolusi peranti, salinan piksel 1:1) |
| FPS papan pemuka guru (1280×800) | 60 FPS |

### Masalah yang ditemui semasa ujian dan dibaiki

1. Selepas START, siaran realtime kemas kini 33 pemain × 34 penerima membanjiri Realtime, dan hanya 13/33 murid menerima isyarat START. Dibaiki dengan:
   - menghapuskan kemas kini tidak perlu;
   - murid hanya melanggan `rooms`, dan leaderboard murid dimuat semula melalui `pv`.
2. Klien yang bergerak tepat ketika PAUSE kemudian dibetulkan oleh server. Dibaiki: klien menyelaraskan posisi dengan server setiap kali permainan tidak berjalan.
3. Lukisan terlalu perlahan pada CPU lemah (16 FPS pada CPU 4× dengan DPR 2). Dibaiki dengan cache sprite dan label, had DPR 1.5, dan kualiti adaptif (turun ke DPR 1).
4. **Diketahui:** sejurus selepas perkhidmatan Realtime dimulakan semula, acara boleh hilang (larian "sejuk": hanya 9/33 melalui realtime). Kesemua 33 murid tetap mendapat START sebelum kira detik tamat melalui denyutan sandaran. Ujian kini menyemak kedua-dua laluan.
4. Visual v2 (avatar, maze, cahaya checkpoint) pada mulanya menurunkan FPS CPU 4× kepada 35. Profil menunjukkan kos datang daripada penskalaan bilinear sprite, bukan JavaScript. Dibaiki dengan melukis semua cache pada skala peranti tepat (salinan 1:1) → 58–60 FPS.

### Visual v2 (tiada perubahan mekanik)

Fail yang diubah: `web/src/game/avatars.js`, `web/src/game/render.js`, `web/src/ui/*.jsx`, `web/src/styles.css`. Fail `map.js`, `net/*`, migration SQL dan semua RPC **tidak diubah**, jadi collision, laju, checkpoint dan pengesahan server kekal sama.

- **Avatar:** 12 avatar blok asli dengan muka, kasut, lencana, topi, rambut atau tudung. Ada pandangan depan, belakang dan sisi, dengan kitaran berjalan 8 bingkai (kaki dan tangan berayun, badan melantun) serta gerak "bernafas" ketika diam.
- **Maze:**
  - dinding pagar hidup bersambung (auto-tile) dengan bucu bulat;
  - pokok, batas bunga, pagar kayu dan jaring padang;
  - bangunan dengan tingkap, pintu, kanopi kantin dan tiang bendera;
  - bayang statik pada laluan.
- **Checkpoint:** cahaya berdenyut, pad bintang, cincin berputar, alur cahaya, kilauan dan lencana bernombor terapung. Yang selesai bertukar menjadi pad hijau ✓. Garisan TAMAT bercahaya apabila 10/10.
- **Jawapan betul:** cop ✓, "+markah" terapung, konfeti CSS, kilatan hijau dan letupan partikel di checkpoint dalam peta. Nod HUD "melantun".
- **Jawapan salah:** panel bergegar, cop ✗, kilatan merah, dan pilihan salah bergegar. Jawapan betul tetap dipaparkan oleh server.
- **HUD:** kad pemain (avatar, kedudukan, markah, masa), trek progres 10 checkpoint dengan bendera TAMAT, butang Ranking dan bunyi, serta peta mini berbingkai.
- **Ranking:** podium 3 teratas (emas, perak, gangsa) bersama jadual penuh untuk murid dan guru.
- **Landskap telefon:** diuji pada 844×390, 667×375 dan 568×320 tanpa tatal. Kamera boleh melepasi tepi peta supaya avatar tidak tersorok di bawah joystick. Mesej "pusingkan telefon" dipaparkan dalam mod potret.
- **Ringan:**
  - animasi UI hanya menggunakan `transform`/`opacity`;
  - partikel dihadkan kepada 90;
  - kualiti adaptif menurunkan DPR dan kemudian kesan cahaya jika FPS rendah;
  - `prefers-reduced-motion` mematikan animasi.

## 9. Had sebenar — yang BELUM diuji

- **Belum diuji pada Supabase Cloud, telefon Android/iPhone sebenar, atau rangkaian sekolah sebenar.** Kependaman di atas ialah localhost; jangkakan +30–150 ms setiap RPC melalui Internet ke Singapura. Bandwidth adalah anggaran berdasarkan saiz payload.
- **Beban server:** ±80 RPC/s bagi satu kelas 33 murid pada 2 Hz (lebih tinggi seketika apabila ramai menjawab serentak, kerana setiap murid memuat semula senarai pemain). Untuk beberapa kelas serentak, gunakan *compute* Small atau lebih besar, atau tetapkan `VITE_SYNC_INTERVAL_MS=1000`. Saya belum mengukur had maksimum bilangan bilik serentak.
- **Had pelan Free Supabase:** 200 sambungan Realtime serentak (≈ 5 kelas × 34). Projek pelan Free juga dijeda selepas tempoh tidak aktif.
- **Anti-tipu adalah munasabah, bukan mutlak.** Server menghalang teleport, menembusi dinding, menjawab dari jauh dan mengubah skor. Murid yang menulis skrip sendiri masih boleh "berjalan" laluan yang sah secara automatik pada laju maksimum. Selepas jawapan salah, jawapan betul dipaparkan (seperti prototaip), jadi markah cubaan seterusnya dikurangkan.
- Murid lain dipaparkan ±0.9 s di belakang masa sebenar (interpolasi). Pada selekoh, interpolasi lurus boleh kelihatan memotong sudut sedikit; ini kosmetik sahaja.
