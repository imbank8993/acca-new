-- Penguji KIR dipilih per user oleh admin (users.page_overrides.add berisi 'kir'),
-- bukan lewat role. Dijalankan di setiap deploy, tetapi isinya hanya bekerja
-- sekali: selama belum ada satu pun user dengan akses KIR per user.
--   1. User yang sudah pernah menilai dijadikan penguji agar pekerjaannya tetap bisa dibuka.
--   2. Akses KIR untuk role GURU dicabut.
-- Setelah itu admin bebas mengatur penguji (atau memberi akses lewat role lagi)
-- tanpa ditimpa deploy berikutnya.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users
    WHERE jsonb_typeof(page_overrides::jsonb) = 'object'
      AND jsonb_typeof(page_overrides::jsonb -> 'add') = 'array'
      AND (page_overrides::jsonb -> 'add') ? 'kir'
  ) THEN
    UPDATE public.users u
    SET page_overrides = jsonb_build_object(
      'add', (
        SELECT COALESCE(jsonb_agg(DISTINCT x), '[]'::jsonb)
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(u.page_overrides::jsonb -> 'add') = 'array' THEN u.page_overrides::jsonb -> 'add' ELSE '[]'::jsonb END
          || '["kir"]'::jsonb
        ) AS x
      ),
      'remove', (
        SELECT COALESCE(jsonb_agg(x), '[]'::jsonb)
        FROM jsonb_array_elements_text(
          CASE WHEN jsonb_typeof(u.page_overrides::jsonb -> 'remove') = 'array' THEN u.page_overrides::jsonb -> 'remove' ELSE '[]'::jsonb END
        ) AS x
        WHERE x <> 'kir'
      )
    ) || CASE WHEN jsonb_typeof(u.page_overrides::jsonb) = 'object'
              THEN (u.page_overrides::jsonb - 'add' - 'remove') ELSE '{}'::jsonb END
    WHERE u.auth_id::text IN (SELECT DISTINCT penilai_id FROM public.kir_penilaian);

    DELETE FROM public.role_pages WHERE page_id = 'kir' AND UPPER(role) = 'GURU';
  END IF;
END $$;
