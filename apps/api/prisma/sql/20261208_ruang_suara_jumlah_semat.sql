BEGIN;

-- Migration: Ruang Suara — penghitung jumlah orang yang menyematkan topik.
-- Date: 2026-12-08
-- Terdenormalisasi seperti jumlah_suka, agar kartu topik tidak perlu COUNT(*).

ALTER TABLE public.ruang_suara_topik
    ADD COLUMN IF NOT EXISTS jumlah_semat INT NOT NULL DEFAULT 0;

UPDATE public.ruang_suara_topik t
   SET jumlah_semat = s.n
  FROM (SELECT topik_id, COUNT(*)::int AS n FROM public.ruang_suara_semat GROUP BY topik_id) s
 WHERE s.topik_id = t.id AND t.jumlah_semat <> s.n;

COMMIT;
