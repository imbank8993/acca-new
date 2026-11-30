BEGIN;

-- Migration: Ruang Suara — semat (pin) topik pribadi + tab "Disematkan".
-- Date: 2026-12-07
-- Tanpa user_id: pemilik semat dikenali lewat kunci anonim per topik
-- (HMAC, sama seperti suka), sehingga semat lintas topik tidak bisa dihubungkan.

CREATE TABLE IF NOT EXISTS public.ruang_suara_semat (
    topik_id   BIGINT NOT NULL REFERENCES public.ruang_suara_topik(id) ON DELETE CASCADE,
    kunci      BYTEA  NOT NULL CHECK (octet_length(kunci) = 16),
    PRIMARY KEY (topik_id, kunci)
);

COMMIT;
