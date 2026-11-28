-- Pendekatan penelitian KIR sebagai data yang dikelola admin.
-- `kode` dipakai sebagai kunci varian deskriptor di rubrik dan disimpan di
-- kir_penilaian.pendekatan; `gabungan` = pendekatan campuran (skor item dari
-- rata-rata deskriptor yang relevan). 'umum' dicadangkan untuk deskriptor
-- cadangan di rubrik, jadi tidak boleh dipakai sebagai kode.
CREATE TABLE IF NOT EXISTS public.kir_pendekatan (
  kode text PRIMARY KEY CHECK (kode ~ '^[a-z0-9_]{1,40}$' AND kode <> 'umum'),
  nama text NOT NULL,
  gabungan boolean NOT NULL DEFAULT false,
  aktif boolean NOT NULL DEFAULT true,
  urutan integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kir_pendekatan_nama ON public.kir_pendekatan(lower(nama));

INSERT INTO public.kir_pendekatan(kode, nama, gabungan, urutan) VALUES
  ('kuantitatif', 'Kuantitatif', false, 1),
  ('kualitatif', 'Kualitatif', false, 2),
  ('rnd', 'R&D', false, 3),
  ('campuran', 'Campuran', true, 4)
ON CONFLICT (kode) DO NOTHING;

-- Penilaian menyimpan kode pendekatan, bukan nama tetap.
ALTER TABLE public.kir_penilaian DROP CONSTRAINT IF EXISTS kir_penilaian_pendekatan_check;
UPDATE public.kir_penilaian SET pendekatan = CASE pendekatan
    WHEN 'Kuantitatif' THEN 'kuantitatif'
    WHEN 'Kualitatif' THEN 'kualitatif'
    WHEN 'R&D' THEN 'rnd'
    WHEN 'Campuran' THEN 'campuran'
  END
WHERE pendekatan IN ('Kuantitatif', 'Kualitatif', 'R&D', 'Campuran');
