# Rancangan Ruang Suara

## 1. Tujuan

Ruang Suara adalah halaman tempat pengguna ACCA menulis **topik** (seperti status di Facebook/Twitter), lalu semua pengguna bisa **berkomentar**, **membalas**, dan **menyukai**. Semua penulis tampil anonim.

Aturan anonimitas:

1. Di dalam satu topik, satu pengguna selalu memakai nama samaran yang sama (mis. "Elang Biru"), supaya percakapan bisa diikuti.
2. Di topik lain, pengguna yang sama mendapat nama samaran **yang berbeda**. Aktivitas seseorang di beberapa topik tidak bisa dihubungkan.
3. Penulis topik juga mendapat nama samaran di topiknya, ditambah lencana **"Penulis"** saat ia berkomentar.
4. Server tidak pernah mengirim `user_id` ke browser. Database juga tidak menyimpan `user_id` di tabel konten.

**Keputusan (2026-11-30): anonim penuh.** Admin pun tidak bisa melacak penulis. Moderasi hanya menyembunyikan konten, tidak memberi sanksi kepada orang.

Implementasi:

- Migrasi: [20261204_ruang_suara.sql](../apps/api/prisma/sql/20261204_ruang_suara.sql)
- API: [apps/api/src/ruang-suara](../apps/api/src/ruang-suara)
- Halaman: [apps/web/app/ruang-suara/view.tsx](../apps/web/app/ruang-suara/view.tsx)
- Tes: [apps/api/test/ruang-suara.test.cjs](../apps/api/test/ruang-suara.test.cjs) (`node --test apps/api/test/ruang-suara.test.cjs`)

## 2. Inti mekanisme: kunci per topik

```
kunci = HMAC-SHA256(RUANG_SUARA_SECRET, "<topik_id>:<user_id>")  → ambil 16 byte pertama
```

- `RUANG_SUARA_SECRET` disimpan di `.env` API, **tidak** di database.
- `topik_id` ikut di-hash, sehingga kunci user yang sama berbeda di setiap topik. Tanpa secret, isi database tidak bisa dipakai untuk menebak siapa penulisnya atau menghubungkan dua topik.
- Saat user membuka atau menulis di topik, server menghitung ulang kuncinya (sekitar 1 µs) untuk tahu "apakah ini komentar saya" atau "apakah saya sudah menyukai ini".
- 16 byte cukup: peluang tabrakan nol secara praktis untuk skala sekolah, dan setengah ukuran SHA-256 penuh.

> **Penting:** jika secret diganti atau hilang, pengguna tidak lagi bisa mengedit atau menghapus tulisan lamanya, dan suka mereka bisa tercatat dua kali. Backup secret bersama backup `.env`, dan jangan pernah merotasinya.

## 3. Skema database

```
ruang_suara_topik ──┬── ruang_suara_peserta  (topik_id, kunci) → nomor
                    ├── ruang_suara_komentar (topik_id, nomor) ── induk_id → komentar
                    ├── ruang_suara_suka     (topik_id, komentar_id, kunci)
                    └── ruang_suara_laporan  (topik_id, komentar_id, kunci, alasan)
```

| Tabel | Isi | Catatan efisiensi |
|---|---|---|
| `ruang_suara_topik` | isi, status, penghitung | `jumlah_komentar`, `jumlah_suka`, dan penghitung lain disimpan langsung, jadi beranda tidak perlu `COUNT(*)`. `jumlah_peserta` juga dipakai sebagai pembagi nomor anonim berikutnya. |
| `ruang_suara_peserta` | kunci → nomor anonim per topik | Satu baris per (topik, penulis), bukan per komentar. Pemilik topik = nomor 0. |
| `ruang_suara_komentar` | komentar & balasan satu tingkat | Menyimpan `nomor`, **bukan** referensi user. Alias dihitung dari `(topik_id, nomor)` sehingga daftar komentar dibaca **tanpa JOIN**. |
| `ruang_suara_suka` | suka topik (`komentar_id = 0`) & suka komentar | PK komposit sekaligus menjadi indeks dan mencegah suka ganda. Memakai kunci agar menyukai tidak membuat nomor anonim baru. |
| `ruang_suara_laporan` | laporan konten | Satu pelapor hanya bisa melapor sekali per target. |

### Mengapa efisien

- **Tanpa kolom identitas berulang.** Komentar hanya membawa `nomor` (4 byte). Kunci 16 byte disimpan sekali per peserta.
- **Alias tidak disimpan.** Nama samaran dihitung di kode, jadi tidak perlu kolom teks per baris.
- **Keyset pagination** (`WHERE id < :cursor ORDER BY id DESC LIMIT 20`) dengan indeks parsial `WHERE status = 'tampil'`. Kecepatannya tetap konstan meski topik bertambah banyak. Tidak memakai `OFFSET`.
- **Indeks parsial** hanya berisi baris yang relevan (tampil / dilaporkan), sehingga ukurannya kecil.
- Perkiraan ukuran baris komentar: sekitar 60 byte + teks. 100.000 komentar ≈ 20–30 MB termasuk indeks.

## 4. Nama samaran (dihitung, tidak disimpan)

Lihat [ruang-suara.alias.ts](../apps/api/src/ruang-suara/ruang-suara.alias.ts): 40 nama hewan × 12 warna = 480 kombinasi.

```ts
const offset = hash32(`ruang-suara:${topikId}`) % N;
const i = (nomor + offset) % N;        // permutasi berbeda di setiap topik
const ulang = Math.floor(nomor / N);   // >480 peserta → "Elang Biru 2"
```

- Di satu topik, nomor yang berbeda selalu menghasilkan alias berbeda.
- Karena `offset` bergantung pada `topik_id`, "peserta ke-1" di topik A dan B mendapat nama berbeda, sehingga urutan bergabung tidak bisa dicocokkan dari namanya.
- Daftar nama bisa diubah kapan saja tanpa migrasi. Akibatnya, alias di topik lama juga ikut berubah.

## 5. Alur utama (API `ruang-suara`, NestJS, `JwtAuthGuard`)

| Endpoint | Fungsi |
|---|---|
| `GET /ruang-suara/saya` | Cek akses + apakah pemanggil moderator |
| `GET /ruang-suara/topik?urut=terbaru\|aktif&cursor=` | Beranda, 20 topik per halaman |
| `POST /ruang-suara/topik` | Buat topik |
| `GET /ruang-suara/topik/:id` | Detail satu topik |
| `PATCH/DELETE /ruang-suara/topik/:id` | Edit / hapus topik sendiri (hapus = permanen beserta komentarnya) |
| `GET /ruang-suara/topik/:id/komentar?cursor=` | Komentar utama + 2 balasan pertama |
| `GET /ruang-suara/komentar/:id/balasan?cursor=` | Balasan lainnya |
| `POST /ruang-suara/topik/:id/komentar` | Komentar / balasan (`induk_id` opsional) |
| `PATCH/DELETE /ruang-suara/komentar/:id` | Edit / hapus komentar sendiri |
| `PUT/DELETE /ruang-suara/topik/:id/suka` · `/komentar/:id/suka` | Suka / batal suka |
| `POST /ruang-suara/laporan` | Laporkan topik/komentar |
| `GET /ruang-suara/moderasi` · `PATCH /ruang-suara/moderasi/:jenis/:id` | Antrean laporan, sembunyikan/tampilkan (kapabilitas `ruang_suara.moderasi`) |

### Membuat topik (satu transaksi)

1. `INSERT INTO ruang_suara_topik (isi) RETURNING id`
2. `INSERT INTO ruang_suara_peserta (topik_id, kunci, nomor) VALUES (id, kunci(id, user), 0)`

### Berkomentar (satu transaksi)

1. `k = kunci(topik_id, user)`
2. `SELECT nomor FROM ruang_suara_peserta WHERE topik_id = $1 AND kunci = $2` (lookup PK)
3. Jika belum ada:
   `UPDATE ruang_suara_topik SET jumlah_peserta = jumlah_peserta + 1 WHERE id = $1 AND status = 'tampil' RETURNING jumlah_peserta - 1 AS nomor`
   lalu `INSERT ... peserta ON CONFLICT (topik_id, kunci) DO NOTHING`. Jika terjadi konflik (dua tab bersamaan), baca ulang nomornya. Celah pada urutan nomor tidak masalah.
4. `INSERT INTO ruang_suara_komentar (topik_id, nomor, induk_id, isi)`. Jika `induk_id` diisi, server memastikan induknya komentar utama di topik yang sama.
5. `UPDATE ruang_suara_topik SET jumlah_komentar = jumlah_komentar + 1, aktivitas_terakhir = NOW()`, dan `jumlah_balasan + 1` pada induk jika berupa balasan.

### Membaca beranda tanpa N+1

1. Ambil 20 topik (satu query dengan indeks).
2. Hitung 20 kunci di server, lalu jalankan **satu** query:
   ```sql
   SELECT s.topik_id FROM ruang_suara_suka s
   JOIN unnest($1::bigint[], $2::bytea[]) AS x(topik_id, kunci)
     ON s.topik_id = x.topik_id AND s.kunci = x.kunci AND s.komentar_id = 0;
   ```
   Pola yang sama dipakai untuk penanda `milik_saya` (peserta dengan `nomor = 0`).

### Respons ke browser

```json
{ "id": "812", "isi": "...", "alias": { "nama": "Rubah Ungu", "warna": "ungu" },
  "milik_saya": true, "sudah_suka": false, "jumlah_suka": 4, "created_at": "..." }
```

Respons tidak memuat `user_id`, kunci, maupun nomor mentah. `milik_saya` hanya untuk pemiliknya sendiri, supaya tombol Edit/Hapus muncul.

## 6. Menutup celah kebocoran identitas

| Celah | Penanganan |
|---|---|
| Audit log / log request mencatat `user_id` + URL topik | Kecualikan rute `/ruang-suara/*` dari audit log dan log body. Log akses cukup mencatat status dan durasi. |
| Admin membaca database | Tidak ada `user_id`; tanpa `RUANG_SUARA_SECRET`, kunci tidak bisa dibalik. |
| Mencocokkan waktu ("dia baru online lalu ada topik") | Tampilkan waktu relatif kasar ("5 menit lalu"). Lokasi "Ruang Suara" **tidak dicatat** ke `last_location` (halaman Monitoring), lihat `heartbeat` di users.service. |
| Menebak dari urutan alias | Offset alias diacak per topik (§4). |
| Notifikasi "X membalas komentar Anda" | Notifikasi hanya untuk penerima, ditautkan lewat kunci, dan tanpa identitas pengirim. Isinya: "Ada balasan baru di topik yang Anda ikuti". |
| Cache bersama | `Cache-Control: private, no-store`, karena `milik_saya` dan `sudah_suka` berbeda per user. |

Gaya tulisan dan isi yang menyebut diri sendiri tetap bisa membuka identitas. Hal ini perlu disampaikan di halaman sebagai pengingat.

## 7. Moderasi

- **Laporan:** 6 alasan baku. Setiap laporan menambah `jumlah_laporan`. Jika mencapai **5** (bisa diatur), konten otomatis berstatus `disembunyikan` sampai ditinjau moderator.
- **Moderator** (hak akses fitur baru, mis. `ruang_suara.moderasi`) melihat antrean dari indeks `*_dilaporkan`, lalu memilih **tampilkan** atau **sembunyikan**. Moderator tetap tidak bisa melihat penulisnya.
- **Hapus oleh penulis:** soft delete (`status = 'dihapus'`). Jika masih ada balasan, kontennya diganti "Komentar telah dihapus" agar utas tidak rusak.
- **Pembatasan laju:** maksimal 5 topik/jam dan 30 komentar/10 menit per user. Penghitungnya di memori (atau Redis) dengan TTL dan **tidak** disimpan di database.
- **Filter kata:** daftar kata terlarang dicek di server sebelum disimpan.
- Batas panjang: **250 kata** untuk topik, komentar, dan balasan (pengaman 3.000 karakter; migrasi `20261205_ruang_suara_batas_kata.sql`). Teks polos, di-escape saat ditampilkan. Enter = kirim, Shift+Enter = baris baru.

## 8. Halaman web (`apps/web/app/ruang-suara`)

- **Atas:** kotak "Apa yang ingin kamu suarakan?" dengan keterangan "Kamu akan tampil anonim, dan namamu berbeda di setiap topik."
- **Tab:** Terbaru · Sedang Aktif (urut aktivitas terakhir) · Moderasi (khusus moderator).
- **Kartu topik:** avatar inisial berwarna sesuai alias, nama alias, waktu relatif, isi, tombol ♥ Suka, 💬 Komentar, dan ⋯ (Edit/Hapus jika milik sendiri, Laporkan jika milik orang lain).
- **Detail topik:** komentar utama berurutan, balasan menjorok satu tingkat ("Lihat 5 balasan lainnya"), dan label "Kamu" kecil di samping alias milik sendiri, yang hanya terlihat oleh diri sendiri.
- **Muat lebih banyak:** gulir tak terbatas dengan cursor.
- **Pembaruan langsung (opsional, tahap 2):** polling ringan setiap 30 detik untuk menampilkan "3 topik baru".
- Halaman `ruang-suara` ada di grup Beranda dan **diatur lewat Akses Halaman**. Admin memilih role yang boleh ikut (guru saja, siswa saja, atau semua). API ikut memeriksa akses halaman ini.

## 9. Tahapan implementasi (semua tahap sudah dikerjakan)

1. Migrasi SQL + `RUANG_SUARA_SECRET` di `.env` + daftarkan file di `deploy.yml`.
2. Modul API `ruang-suara` (service, controller, alias, kunci, rate limit), lalu kecualikan dari audit log.
3. Halaman web: beranda, detail, komentar/balasan, suka.
4. Laporan + halaman moderasi + hak akses fitur.
5. Uji: dua akun di satu topik mendapat alias berbeda; satu akun di dua topik mendapat alias berbeda; respons API tidak memuat `user_id`; suka ganda ditolak.

## 10. Keputusan

1. **Tingkat anonimitas:** anonim penuh (diputuskan 2026-11-30).
2. **Siapa yang boleh ikut:** satu ruang; role yang ikut dipilih admin di Akses Halaman. Jika kelak ingin ruang siswa dan ruang guru terpisah, tambahkan kolom `ruang VARCHAR(10)` di `ruang_suara_topik` dan masukkan ke indeks beranda.
3. **Batas laporan otomatis tersembunyi:** 5 (konstanta `BATAS_LAPORAN_SEMBUNYI` di service).
