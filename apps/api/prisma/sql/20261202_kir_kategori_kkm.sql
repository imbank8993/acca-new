-- Kategori penilaian KIR mengikuti KKM tingkat kelas siswa (X = 70, XI = 72;
-- sama dengan KIR_KKM di packages/shared/src/kir-rubrik.ts). Rentang di atas
-- KKM dibagi sama rata: interval = (100 - KKM) / (jumlah kategori - 1);
-- kategori terendah berada di bawah KKM. Label kategori tetap dari rubrik.
-- Kelas tanpa KKM (mis. XII) memakai batas rubrik.
-- Aman dijalankan di setiap deploy: hanya baris yang kategorinya berbeda yang
-- diperbarui, dan updated_at tidak disentuh.
WITH dasar AS (
  SELECT p.id, p.nilai_akhir, r.data -> 'kategori' AS kat,
    (SELECT MAX(CASE
        WHEN t ~* '^\s*XII([^A-Za-z]|$)' THEN NULL
        WHEN t ~* '^\s*XI([^A-Za-z]|$)' THEN 72
        WHEN t ~* '^\s*X([^A-Za-z]|$)' THEN 70
      END)
     FROM unnest(string_to_array(p.kelas, ',')) AS t) AS kkm
  FROM public.kir_penilaian p
  JOIN public.kir_rubrik r ON r.id = p.rubrik_id
  WHERE p.nilai_akhir IS NOT NULL
    AND jsonb_typeof(r.data -> 'kategori') = 'array'
    AND jsonb_array_length(r.data -> 'kategori') >= 1
),
urut AS (
  SELECT d.id, d.nilai_akhir, d.kkm, e.k ->> 'label' AS label, (e.k ->> 'min')::numeric AS min_asli,
    (row_number() OVER (PARTITION BY d.id ORDER BY (e.k ->> 'min')::numeric DESC) - 1)::int AS i,
    (count(*) OVER (PARTITION BY d.id))::int AS n
  FROM dasar d
  CROSS JOIN LATERAL jsonb_array_elements(d.kat) AS e(k)
),
batas AS (
  SELECT id, nilai_akhir, label, i, n,
    CASE
      WHEN kkm IS NULL OR n < 2 THEN min_asli
      WHEN i = n - 1 THEN 0
      ELSE round(kkm + (n - 2 - i) * (100 - kkm)::numeric / (n - 1), 2)
    END AS batas_min
  FROM urut
),
pilih AS (
  SELECT DISTINCT ON (id) id, label
  FROM batas
  WHERE nilai_akhir >= batas_min OR i = n - 1
  ORDER BY id, i
)
UPDATE public.kir_penilaian p
SET kategori = pilih.label
FROM pilih
WHERE p.id = pilih.id AND p.kategori IS DISTINCT FROM pilih.label;
