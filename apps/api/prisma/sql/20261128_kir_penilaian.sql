-- Penilaian proposal Karya Ilmiah Remaja (KIR).
-- Rubrik disimpan berversi; tiap penilaian terikat pada versi rubrik yang
-- dipakai saat menilai sehingga perubahan rubrik tidak mengubah nilai lama.
CREATE TABLE IF NOT EXISTS public.kir_rubrik (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  versi integer NOT NULL UNIQUE CHECK (versi > 0),
  data jsonb NOT NULL,
  aktif boolean NOT NULL DEFAULT false,
  catatan text,
  dibuat_oleh text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Batas "satu versi aktif" kini per jenis penilaian (lihat 20261129_kir_jenis.sql).
-- Jangan membuat ulang indeks global di sini: berkas ini dijalankan di setiap deploy
-- dan indeks global akan gagal begitu ada lebih dari satu jenis dengan rubrik aktif.

CREATE TABLE IF NOT EXISTS public.kir_penilaian (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rubrik_id uuid NOT NULL REFERENCES public.kir_rubrik(id),
  tahun_ajaran text,
  semester text,
  kelas text NOT NULL,
  anggota jsonb NOT NULL DEFAULT '[]'::jsonb,
  judul text NOT NULL,
  bidang text,
  pendekatan text NOT NULL CHECK (pendekatan IN ('Kuantitatif','Kualitatif','R&D','Campuran')),
  skor jsonb NOT NULL DEFAULT '{}'::jsonb,
  skor_campuran jsonb,
  subtotal jsonb NOT NULL DEFAULT '{}'::jsonb,
  total integer,
  skor_maks integer NOT NULL,
  nilai_akhir numeric(5,2),
  kategori text,
  kekuatan text,
  perbaikan text,
  saran text,
  status text NOT NULL DEFAULT 'Draf' CHECK (status IN ('Draf','Selesai')),
  tanggal_penilaian date NOT NULL DEFAULT CURRENT_DATE,
  penilai_id text NOT NULL,
  penilai_nama text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS kir_penilaian_penilai ON public.kir_penilaian(penilai_id, created_at DESC);
CREATE INDEX IF NOT EXISTS kir_penilaian_kelas ON public.kir_penilaian(tahun_ajaran, kelas);
CREATE INDEX IF NOT EXISTS kir_penilaian_rubrik ON public.kir_penilaian(rubrik_id);

-- Penguji dipilih per user (lihat 20261130_kir_penguji_per_user.sql), bukan per role.
INSERT INTO public.role_pages(role, page_id, sort_order)
SELECT r.name, 'kir', 0 FROM public.roles r
WHERE UPPER(r.name) IN ('ADMIN','ADMINISTRATOR')
ON CONFLICT (role, page_id) DO NOTHING;

-- Sisipkan halaman ke grup Kesiswaan pada susunan menu yang tersimpan.
WITH current_layout AS (
  SELECT id, layout,
    CASE WHEN jsonb_typeof(layout) = 'array' THEN layout ELSE layout->'groups' END AS groups
  FROM public.menu_layout WHERE id = 1
), updated_groups AS (
  SELECT c.id, c.layout,
    jsonb_agg(
      CASE WHEN g.value->>'key' = 'kesiswaan'
        THEN jsonb_set(g.value, '{pages}', COALESCE(g.value->'pages', '[]'::jsonb) || '"kir"'::jsonb)
        ELSE g.value END ORDER BY g.ordinality
    ) AS groups
  FROM current_layout c
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(c.groups) = 'array' THEN c.groups ELSE '[]'::jsonb END) WITH ORDINALITY AS g(value, ordinality)
  WHERE jsonb_typeof(c.groups) = 'array'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.groups) AS entry WHERE entry->>'key' = 'kesiswaan')
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(c.groups) AS entry WHERE entry->'pages' ? 'kir')
  GROUP BY c.id, c.layout
)
UPDATE public.menu_layout m
SET layout = CASE WHEN jsonb_typeof(u.layout) = 'array' THEN u.groups ELSE jsonb_set(u.layout, '{groups}', u.groups) END,
    updated_at = now()
FROM updated_groups u WHERE m.id = u.id;

-- Jika susunan kustom tidak punya grup Kesiswaan, buat grup KIR tersendiri.
WITH current_layout AS (
  SELECT id, layout,
    CASE WHEN jsonb_typeof(layout) = 'array' THEN layout ELSE layout->'groups' END AS groups
  FROM public.menu_layout WHERE id = 1
), updated_groups AS (
  SELECT id, layout,
    groups || jsonb_build_array(jsonb_build_object(
      'key', 'kir', 'label', 'Penilaian KIR',
      'icon', 'fa-flask', 'pages', jsonb_build_array('kir')
    )) AS groups
  FROM current_layout c
  WHERE jsonb_typeof(groups) = 'array'
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(c.groups) AS entry WHERE entry->'pages' ? 'kir')
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(c.groups) AS entry WHERE entry->>'key' = 'kesiswaan')
)
UPDATE public.menu_layout m
SET layout = CASE WHEN jsonb_typeof(u.layout) = 'array' THEN u.groups ELSE jsonb_set(u.layout, '{groups}', u.groups) END,
    updated_at = now()
FROM updated_groups u WHERE m.id = u.id;
