BEGIN;

-- Migration: Ruang Suara — indeks untuk tab "Topik Saya".
-- Date: 2026-12-06
-- Pemilik topik tidak disimpan; server mencocokkan kunci penulis (nomor 0)
-- dari yang terbaru. Indeks parsial ini memuat hanya baris penulis topik
-- beserta kuncinya, sehingga pemindaian cukup dari indeks (index-only scan).

CREATE INDEX IF NOT EXISTS idx_rs_peserta_pemilik
    ON public.ruang_suara_peserta (topik_id DESC, kunci)
    WHERE nomor = 0;

COMMIT;
