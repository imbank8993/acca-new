BEGIN;

-- Migration: Ruang Suara — topik & komentar anonim (anonim berbeda di setiap topik)
-- Date: 2026-12-04
--
-- Prinsip anonimitas:
--   * Tidak ada kolom user_id di tabel konten mana pun.
--   * Identitas pengguna di dalam satu topik = "kunci", yaitu
--       HMAC-SHA256(RUANG_SUARA_SECRET, '<topik_id>:<user_id>') dipotong 16 byte.
--     Kunci dihitung di server; secret tidak pernah masuk database.
--     Karena topik_id ikut di-hash, kunci user yang sama berbeda di setiap topik,
--     sehingga aktivitas lintas topik tidak bisa dihubungkan, bahkan oleh admin DB.
--   * Nama samaran (alias) tidak disimpan; dihitung di kode dari (topik_id, nomor).

-- 1. Topik (status / postingan)
CREATE TABLE IF NOT EXISTS public.ruang_suara_topik (
    id                 BIGSERIAL PRIMARY KEY,
    isi                VARCHAR(2000) NOT NULL CHECK (char_length(btrim(isi)) > 0),
    status             VARCHAR(14) NOT NULL DEFAULT 'tampil'
                       CHECK (status IN ('tampil', 'disembunyikan', 'dihapus')),
    -- Penghitung terdenormalisasi: daftar topik tidak perlu COUNT(*).
    -- jumlah_peserta sekaligus menjadi pembagi nomor anonim berikutnya
    -- (pemilik topik = nomor 0, jadi nilai awalnya 1).
    jumlah_peserta     INT NOT NULL DEFAULT 1,
    jumlah_komentar    INT NOT NULL DEFAULT 0,
    jumlah_suka        INT NOT NULL DEFAULT 0,
    jumlah_laporan     INT NOT NULL DEFAULT 0,
    aktivitas_terakhir TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    diedit_at          TIMESTAMPTZ
);

-- Beranda "Terbaru": keyset pagination WHERE id < :cursor ORDER BY id DESC
CREATE INDEX IF NOT EXISTS idx_rs_topik_terbaru
    ON public.ruang_suara_topik (id DESC)
    WHERE status = 'tampil';

-- Beranda "Ramai": diurutkan berdasarkan aktivitas terakhir
CREATE INDEX IF NOT EXISTS idx_rs_topik_ramai
    ON public.ruang_suara_topik (aktivitas_terakhir DESC, id DESC)
    WHERE status = 'tampil';

-- Antrean moderasi
CREATE INDEX IF NOT EXISTS idx_rs_topik_dilaporkan
    ON public.ruang_suara_topik (jumlah_laporan DESC, id DESC)
    WHERE jumlah_laporan > 0;

-- 2. Peserta per topik: pemetaan kunci -> nomor anonim.
--    Satu baris per (topik, user yang pernah menulis di topik itu).
CREATE TABLE IF NOT EXISTS public.ruang_suara_peserta (
    topik_id   BIGINT NOT NULL REFERENCES public.ruang_suara_topik(id) ON DELETE CASCADE,
    kunci      BYTEA  NOT NULL CHECK (octet_length(kunci) = 16),
    nomor      INT    NOT NULL CHECK (nomor >= 0),
    PRIMARY KEY (topik_id, kunci),
    CONSTRAINT uq_rs_peserta_nomor UNIQUE (topik_id, nomor)
);

-- 3. Komentar & balasan (satu tingkat, seperti Facebook).
--    Menyimpan (topik_id, nomor), bukan user: alias langsung dihitung tanpa JOIN.
CREATE TABLE IF NOT EXISTS public.ruang_suara_komentar (
    id              BIGSERIAL PRIMARY KEY,
    topik_id        BIGINT NOT NULL,
    nomor           INT    NOT NULL,
    induk_id        BIGINT REFERENCES public.ruang_suara_komentar(id) ON DELETE CASCADE,
    isi             VARCHAR(1000) NOT NULL CHECK (char_length(btrim(isi)) > 0),
    status          VARCHAR(14) NOT NULL DEFAULT 'tampil'
                    CHECK (status IN ('tampil', 'disembunyikan', 'dihapus')),
    jumlah_suka     INT NOT NULL DEFAULT 0,
    jumlah_balasan  INT NOT NULL DEFAULT 0,
    jumlah_laporan  INT NOT NULL DEFAULT 0,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    diedit_at       TIMESTAMPTZ,
    CONSTRAINT fk_rs_komentar_peserta
        FOREIGN KEY (topik_id, nomor)
        REFERENCES public.ruang_suara_peserta (topik_id, nomor) ON DELETE CASCADE
);

-- Komentar utama sebuah topik (urut lama -> baru)
CREATE INDEX IF NOT EXISTS idx_rs_komentar_utama
    ON public.ruang_suara_komentar (topik_id, id)
    WHERE induk_id IS NULL;

-- Balasan sebuah komentar
CREATE INDEX IF NOT EXISTS idx_rs_komentar_balasan
    ON public.ruang_suara_komentar (induk_id, id)
    WHERE induk_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rs_komentar_dilaporkan
    ON public.ruang_suara_komentar (jumlah_laporan DESC, id DESC)
    WHERE jumlah_laporan > 0;

-- 4. Suka. komentar_id = 0 berarti suka pada topiknya.
--    Memakai kunci (bukan nomor) agar menyukai tidak membuat nomor anonim baru.
CREATE TABLE IF NOT EXISTS public.ruang_suara_suka (
    topik_id    BIGINT NOT NULL REFERENCES public.ruang_suara_topik(id) ON DELETE CASCADE,
    komentar_id BIGINT NOT NULL DEFAULT 0,
    kunci       BYTEA  NOT NULL CHECK (octet_length(kunci) = 16),
    PRIMARY KEY (topik_id, komentar_id, kunci)
);

-- 5. Laporan konten. Satu pelapor hanya bisa melapor sekali per target.
CREATE TABLE IF NOT EXISTS public.ruang_suara_laporan (
    topik_id    BIGINT NOT NULL REFERENCES public.ruang_suara_topik(id) ON DELETE CASCADE,
    komentar_id BIGINT NOT NULL DEFAULT 0,
    kunci       BYTEA  NOT NULL CHECK (octet_length(kunci) = 16),
    alasan      VARCHAR(20) NOT NULL
                CHECK (alasan IN ('kasar', 'perundungan', 'sara', 'spam', 'data_pribadi', 'lainnya')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    PRIMARY KEY (topik_id, komentar_id, kunci)
);

COMMIT;
