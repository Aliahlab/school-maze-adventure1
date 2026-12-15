-- HANYA untuk pembangunan tempatan: e-mel guru ujian.
-- Di produksi, tambah e-mel guru sebenar melalui SQL Editor (lihat README).
insert into public.teachers(email) values ('guru@sekolah.test') on conflict do nothing;
