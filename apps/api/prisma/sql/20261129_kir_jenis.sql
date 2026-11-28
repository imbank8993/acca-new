-- Jenis penilaian KIR (mis. Proposal, Laporan Akhir, Seminar Hasil).
-- Tiap jenis punya rubrik dan riwayat versinya sendiri; satu versi aktif per jenis.
CREATE TABLE IF NOT EXISTS public.kir_jenis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nama text NOT NULL,
  aktif boolean NOT NULL DEFAULT true,
  urutan integer NOT NULL DEFAULT 0,
  dibuat_oleh text NOT NULL DEFAULT 'Sistem',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS kir_jenis_nama ON public.kir_jenis(lower(nama));

ALTER TABLE public.kir_rubrik ADD COLUMN IF NOT EXISTS jenis_id uuid REFERENCES public.kir_jenis(id);

-- Rubrik yang sudah ada (dari 20261128) menjadi jenis "Proposal KIR".
INSERT INTO public.kir_jenis(nama, urutan)
SELECT 'Proposal KIR', 1
WHERE EXISTS (SELECT 1 FROM public.kir_rubrik WHERE jenis_id IS NULL)
  AND NOT EXISTS (SELECT 1 FROM public.kir_jenis WHERE lower(nama) = 'proposal kir');
UPDATE public.kir_rubrik
SET jenis_id = (SELECT id FROM public.kir_jenis WHERE lower(nama) = 'proposal kir')
WHERE jenis_id IS NULL;
ALTER TABLE public.kir_rubrik ALTER COLUMN jenis_id SET NOT NULL;

-- Nomor versi dan versi aktif kini per jenis.
ALTER TABLE public.kir_rubrik DROP CONSTRAINT IF EXISTS kir_rubrik_versi_key;
DROP INDEX IF EXISTS public.kir_rubrik_satu_aktif;
CREATE UNIQUE INDEX IF NOT EXISTS kir_rubrik_jenis_versi ON public.kir_rubrik(jenis_id, versi);
CREATE UNIQUE INDEX IF NOT EXISTS kir_rubrik_aktif_per_jenis ON public.kir_rubrik(jenis_id) WHERE aktif;
