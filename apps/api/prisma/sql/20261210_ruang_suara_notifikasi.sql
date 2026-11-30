BEGIN;

-- Migration: Ruang Suara — notifikasi anonim (komentar, balasan, suka).
-- Date: 2026-12-10
-- Penerima & pelaku disimpan sebagai KUNCI per topik (HMAC), bukan user_id,
-- sehingga tabel ini tidak membuka siapa pemilik topik/komentar.
-- komentar_id = sasaran milik penerima (0 = topiknya sendiri).

CREATE TABLE IF NOT EXISTS public.ruang_suara_notif (
    id          BIGSERIAL PRIMARY KEY,
    topik_id    BIGINT NOT NULL REFERENCES public.ruang_suara_topik(id) ON DELETE CASCADE,
    kunci       BYTEA  NOT NULL CHECK (octet_length(kunci) = 16),
    jenis       VARCHAR(16) NOT NULL
                CHECK (jenis IN ('komentar', 'balasan', 'suka_topik', 'suka_komentar')),
    komentar_id BIGINT NOT NULL DEFAULT 0,
    pelaku      BYTEA  NOT NULL CHECK (octet_length(pelaku) = 16),
    dibaca      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_rs_notif UNIQUE (kunci, jenis, topik_id, komentar_id, pelaku)
);

-- Badge: hanya baris belum dibaca.
CREATE INDEX IF NOT EXISTS idx_rs_notif_belum
    ON public.ruang_suara_notif (id DESC)
    WHERE dibaca = FALSE;

-- Daftar & pembersihan berdasarkan waktu.
CREATE INDEX IF NOT EXISTS idx_rs_notif_waktu
    ON public.ruang_suara_notif (created_at DESC);

COMMIT;
