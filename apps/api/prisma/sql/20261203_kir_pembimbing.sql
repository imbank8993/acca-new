-- Role Pembimbing KIR: setara admin, khusus halaman KIR (semua penilaian,
-- rubrik, jenis, pendekatan, dan daftar penguji). Hak kelolanya ada di kode
-- (KIR_ROLE_PENGELOLA di packages/shared/src/kir-rubrik.ts).
-- Akses halaman hanya diberikan saat role pertama kali dibuat, sehingga admin
-- tetap bebas mengubahnya lewat pengaturan role tanpa ditimpa deploy berikutnya.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.roles WHERE UPPER(name) = 'PEMBIMBING_KIR') THEN
    INSERT INTO public.roles(name, description)
    VALUES ('PEMBIMBING_KIR', 'Pembimbing KIR: mengelola penilaian, rubrik, dan penguji KIR');

    INSERT INTO public.role_pages(role, page_id, sort_order)
    VALUES ('PEMBIMBING_KIR', 'kir', 0)
    ON CONFLICT (role, page_id) DO NOTHING;
  END IF;
END $$;
