BEGIN;

-- Migration: Ruang Suara — konten tersembunyi tetap tampil di tab Laporan.
-- Date: 2026-12-09
-- Antrean moderator kini memuat konten yang dilaporkan ATAU sedang disembunyikan.
-- Indeks parsial kecil agar bagian "Disembunyikan" tidak memindai seluruh tabel.

CREATE INDEX IF NOT EXISTS idx_rs_topik_tersembunyi
    ON public.ruang_suara_topik (id DESC)
    WHERE status = 'disembunyikan';

CREATE INDEX IF NOT EXISTS idx_rs_komentar_tersembunyi
    ON public.ruang_suara_komentar (id DESC)
    WHERE status = 'disembunyikan';

COMMIT;
