BEGIN;

-- Migration: Ruang Suara — batas tulisan menjadi 250 kata.
-- Date: 2026-12-05
-- 250 kata bisa melebihi batas karakter lama, jadi kolom isi topik dan komentar
-- dilebarkan menjadi 3000 karakter (pengaman; batas utama 250 kata dicek di API).
-- Melebarkan VARCHAR tidak menulis ulang tabel.

ALTER TABLE public.ruang_suara_topik ALTER COLUMN isi TYPE VARCHAR(3000);
ALTER TABLE public.ruang_suara_komentar ALTER COLUMN isi TYPE VARCHAR(3000);

COMMIT;
