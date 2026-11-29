/**
 * Rubrik penilaian Karya Ilmiah Remaja (KIR).
 *
 * Rubrik disimpan sebagai data berversi (tabel kir_rubrik) dan diatur admin:
 * aspek, indikator, deskriptor, skala skor (jumlah tingkat, nilai, label),
 * bobot tiap indikator, dan rentang kategori. Indikator dinomori berurutan
 * lintas aspek mulai 1; skor penilaian disimpan dengan kunci nomor tersebut
 * dan selalu dibaca bersama versi rubrik yang dipakai saat menilai.
 *
 * Rubrik versi awal memakai `level` (4 label untuk skor 4, 3, 2, 1) tanpa
 * `skala`; bentuk itu tetap dibaca lewat kirSkala().
 *
 * Modul ini dipakai server (sumber kebenaran nilai) dan tampilan web.
 */

/**
 * Pendekatan penelitian dikelola admin (tabel kir_pendekatan). `kode` menjadi
 * kunci varian deskriptor di rubrik dan disimpan di penilaian. Pendekatan
 * `gabungan` (mis. Campuran) dinilai pada semua deskriptor yang relevan dan
 * skornya dirata-rata. Varian 'umum' adalah deskriptor cadangan untuk
 * pendekatan yang tidak punya deskriptor khusus.
 */
export interface KirPendekatanInfo {
  kode: string;
  nama: string;
  gabungan?: boolean;
  aktif?: boolean;
}
/** Kode pendekatan (mis. 'kuantitatif'). */
export type KirPendekatan = string;
/** Kunci varian deskriptor: kode pendekatan atau 'umum'. */
export type KirVarian = string;
export const KIR_UMUM = 'umum';

/** Isi awal tabel kir_pendekatan; juga cadangan bila daftar belum dimuat. */
export const KIR_PENDEKATAN_BAWAAN: KirPendekatanInfo[] = [
  { kode: 'kuantitatif', nama: 'Kuantitatif', gabungan: false, aktif: true },
  { kode: 'kualitatif', nama: 'Kualitatif', gabungan: false, aktif: true },
  { kode: 'rnd', nama: 'R&D', gabungan: false, aktif: true },
  { kode: 'campuran', nama: 'Campuran', gabungan: true, aktif: true },
];

/** Kode pendekatan dari kode atau nama (termasuk nama lama seperti 'R&D'). */
export function kirKodePendekatan(v: unknown, daftar: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN): string {
  const s = String(v ?? '').trim();
  if (!s) return '';
  const cocok = [...daftar, ...KIR_PENDEKATAN_BAWAAN].find((p) => p.kode === s || p.nama.toLowerCase() === s.toLowerCase());
  return cocok ? cocok.kode : s;
}

/** Label varian deskriptor: 'Umum' atau nama pendekatan. */
export function kirLabelVarian(kode: string, daftar: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN): string {
  if (kode === KIR_UMUM) return 'Umum';
  return [...daftar, ...KIR_PENDEKATAN_BAWAAN].find((p) => p.kode === kode)?.nama || kode;
}

/** Satu tingkat skala skor, mis. { skor: 4, label: 'Sangat baik', deskripsi: '…' }. */
export interface KirLevel {
  skor: number;
  label: string;
  /** Keterangan umum tingkat ini; kosong = tanpa keterangan. */
  deskripsi?: string;
}

/**
 * Keterangan bawaan untuk label standar (Form Penilaian Proposal KIR). Dipakai
 * bila tingkat belum punya `deskripsi`, termasuk rubrik versi lama.
 */
export const KIR_DESKRIPSI_STANDAR: Record<string, string> = {
  'sangat baik': 'Proposal layak dilaksanakan',
  baik: 'Layak dengan perbaikan kecil',
  cukup: 'Perlu revisi dan konsultasi ulang',
  kurang: 'Proposal disusun ulang',
};

/** Teks deskriptor, satu per tingkat skala (urutan sama dengan skala). */
export type KirDeskriptor = string[];

export interface KirIndikator {
  nama: string;
  /** Pengali skor indikator ini (bilangan bulat 1–10). Default 1. */
  bobot?: number;
  /** Deskriptor tunggal untuk semua pendekatan. */
  deskriptor?: KirDeskriptor;
  /** Deskriptor berbeda per pendekatan. */
  varian?: Record<KirVarian, KirDeskriptor | undefined>;
}

export interface KirAspek {
  kode: string;
  nama: string;
  indikator: KirIndikator[];
}

export interface KirKategori {
  /** Nilai akhir minimum (0–100) untuk masuk kategori ini. */
  min: number;
  label: string;
  keputusan: string;
}

export interface RubrikData {
  judul: string;
  petunjuk: string;
  /** Tingkat skor dari tertinggi ke terendah. */
  skala?: KirLevel[];
  /** Bentuk lama: label skor 4, 3, 2, 1. */
  level?: string[];
  aspek: KirAspek[];
  kategori: KirKategori[];
}

export type KirSkor = Record<string, number | null | undefined>;
export type KirSkorCampuran = Record<string, Record<KirVarian, number | null | undefined>>;

export class KirRubrikError extends Error {}

const BATAS = { aspek: 8, indikator: 60, teks: 1000, nama: 300, kategori: 8, levelMin: 2, levelMax: 10, skorMax: 100, bobotMax: 10 };

/** Skala skor rubrik, dari tertinggi ke terendah. */
export function kirSkala(r: RubrikData): KirLevel[] {
  const dasar: KirLevel[] =
    Array.isArray(r.skala) && r.skala.length
      ? r.skala
      : (Array.isArray(r.level) && r.level.length === 4 ? r.level : ['Sangat baik', 'Baik', 'Cukup', 'Kurang']).map((label, i) => ({ skor: 4 - i, label }));
  return dasar.map((l) =>
    l.deskripsi === undefined && KIR_DESKRIPSI_STANDAR[l.label.trim().toLowerCase()]
      ? { ...l, deskripsi: KIR_DESKRIPSI_STANDAR[l.label.trim().toLowerCase()] }
      : l
  );
}

export const kirBobot = (ind: KirIndikator) => (Number.isInteger(ind.bobot) && (ind.bobot as number) > 0 ? (ind.bobot as number) : 1);
export const kirSkorTertinggi = (r: RubrikData) => Math.max(...kirSkala(r).map((l) => l.skor));

/** Indikator beserta nomor urutnya (1, 2, …) lintas aspek. */
export function kirDaftarIndikator(r: RubrikData) {
  let no = 0;
  return r.aspek.flatMap((a, ai) => a.indikator.map((ind) => ({ ...ind, no: ++no, aspekIndex: ai })));
}

/** Skor maksimal satu aspek (memperhitungkan bobot). */
export const kirMaksAspek = (r: RubrikData, aspekIndex: number) =>
  (r.aspek[aspekIndex]?.indikator || []).reduce((s, ind) => s + kirSkorTertinggi(r) * kirBobot(ind), 0);

export const kirSkorMaks = (r: RubrikData) => r.aspek.reduce((s, _a, i) => s + kirMaksAspek(r, i), 0);

/** Varian deskriptor yang dipakai untuk satu pendekatan: varian khususnya, atau 'umum'. */
export function kirVarianUntuk(ind: KirIndikator, pendekatan: KirPendekatan): KirVarian | null {
  const v = ind.varian;
  if (!v) return null;
  const kode = kirKodePendekatan(pendekatan);
  if (v[kode]) return kode;
  return v[KIR_UMUM] ? KIR_UMUM : null;
}

/** Varian yang dinilai untuk pendekatan gabungan: semua varian yang ada ('umum' lebih dulu). */
export const kirVarianCampuran = (ind: KirIndikator): KirVarian[] =>
  Object.keys(ind.varian || {})
    .filter((k) => !!ind.varian?.[k])
    .sort((a, b) => (a === KIR_UMUM ? -1 : b === KIR_UMUM ? 1 : 0));

const teks = (v: unknown, label: string, max: number) => {
  if (typeof v !== 'string' || !v.trim()) throw new KirRubrikError(`${label} wajib diisi`);
  if (v.trim().length > max) throw new KirRubrikError(`${label} maksimal ${max} karakter`);
  return v.trim();
};

/**
 * Validasi & normalisasi rubrik kiriman admin. Hasilnya selalu memakai `skala`.
 * `pendekatan` = daftar pendekatan dari database: kunci varian harus salah satu
 * kodenya (atau 'umum'), dan setiap pendekatan aktif non-gabungan harus punya
 * deskriptor (khusus atau Umum) pada item yang deskriptornya dibedakan.
 */
export function kirValidasiRubrik(input: unknown, pendekatan: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN): RubrikData {
  const kodeSah = new Set([KIR_UMUM, ...pendekatan.map((p) => p.kode)]);
  const wajib = pendekatan.filter((p) => p.aktif !== false && !p.gabungan);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new KirRubrikError('Format rubrik tidak valid');
  const r = input as Record<string, any>;
  const judul = teks(r.judul, 'Judul rubrik', BATAS.nama);
  const petunjuk = typeof r.petunjuk === 'string' ? r.petunjuk.trim().slice(0, 3000) : '';

  const skalaMasuk = Array.isArray(r.skala) ? r.skala : Array.isArray(r.level) && r.level.length === 4 ? kirSkala({ level: r.level } as RubrikData) : null;
  if (!skalaMasuk || skalaMasuk.length < BATAS.levelMin || skalaMasuk.length > BATAS.levelMax)
    throw new KirRubrikError(`Skala skor harus ${BATAS.levelMin}–${BATAS.levelMax} tingkat`);
  const skala: KirLevel[] = skalaMasuk.map((l: any, i: number) => {
    const skor = Number(l?.skor);
    if (!Number.isInteger(skor) || skor < 0 || skor > BATAS.skorMax) throw new KirRubrikError(`Skor tingkat ${i + 1} harus bilangan bulat 0–${BATAS.skorMax}`);
    const deskripsi = typeof l?.deskripsi === 'string' ? l.deskripsi.trim() : undefined;
    if (deskripsi && deskripsi.length > 300) throw new KirRubrikError(`Deskripsi skor ${skor} maksimal 300 karakter`);
    return deskripsi === undefined ? { skor, label: teks(l?.label, `Label skor ${skor}`, 40) } : { skor, label: teks(l?.label, `Label skor ${skor}`, 40), deskripsi };
  });
  for (let i = 1; i < skala.length; i++)
    if (skala[i].skor >= skala[i - 1].skor) throw new KirRubrikError('Urutkan skala skor dari terbesar ke terkecil, tanpa nilai yang sama');
  if (skala[0].skor < 1) throw new KirRubrikError('Skor tertinggi minimal 1');

  const deskriptor = (v: unknown, label: string): KirDeskriptor => {
    if (!Array.isArray(v) || v.length !== skala.length) throw new KirRubrikError(`${label} harus berisi ${skala.length} deskriptor (satu per tingkat skor)`);
    return v.map((d, i) => teks(d, `${label} skor ${skala[i].skor}`, BATAS.teks));
  };

  if (!Array.isArray(r.aspek) || !r.aspek.length || r.aspek.length > BATAS.aspek)
    throw new KirRubrikError(`Rubrik harus memiliki 1–${BATAS.aspek} aspek`);
  let jumlah = 0;
  const kodeDipakai = new Set<string>();
  const aspek: KirAspek[] = r.aspek.map((a: any, ai: number) => {
    if (!a || typeof a !== 'object') throw new KirRubrikError(`Aspek ${ai + 1} tidak valid`);
    const kode = teks(a.kode, `Kode aspek ${ai + 1}`, 4).toUpperCase();
    if (kodeDipakai.has(kode)) throw new KirRubrikError(`Kode aspek ${kode} dipakai lebih dari sekali`);
    kodeDipakai.add(kode);
    const nama = teks(a.nama, `Nama aspek ${kode}`, BATAS.nama);
    if (!Array.isArray(a.indikator) || !a.indikator.length) throw new KirRubrikError(`Aspek ${kode} minimal memiliki 1 indikator`);
    const indikator = a.indikator.map((ind: any): KirIndikator => {
      jumlah += 1;
      const label = `Indikator ${jumlah}`;
      if (!ind || typeof ind !== 'object') throw new KirRubrikError(`${label} tidak valid`);
      const namaInd = teks(ind.nama, `Nama ${label.toLowerCase()}`, BATAS.nama);
      const bobot = ind.bobot == null || ind.bobot === '' ? 1 : Number(ind.bobot);
      if (!Number.isInteger(bobot) || bobot < 1 || bobot > BATAS.bobotMax) throw new KirRubrikError(`${label}: bobot harus bilangan bulat 1–${BATAS.bobotMax}`);
      const dasar: KirIndikator = bobot === 1 ? { nama: namaInd } : { nama: namaInd, bobot };
      if (ind.varian && typeof ind.varian === 'object' && !Array.isArray(ind.varian)) {
        const varian: Record<KirVarian, KirDeskriptor> = {};
        for (const [k, d] of Object.entries(ind.varian)) {
          if (d == null) continue;
          if (!kodeSah.has(k)) throw new KirRubrikError(`${label}: pendekatan ${k} tidak dikenal`);
          varian[k] = deskriptor(d, `${label} (${kirLabelVarian(k, pendekatan)})`);
        }
        if (!Object.keys(varian).length) throw new KirRubrikError(`${label}: pilih minimal satu pendekatan untuk deskriptornya`);
        const hasil = { ...dasar, varian };
        for (const p of wajib)
          if (!kirVarianUntuk(hasil, p.kode)) throw new KirRubrikError(`${label}: deskriptor untuk pendekatan ${p.nama} belum ada (isi ${p.nama} atau Umum)`);
        return hasil;
      }
      return { ...dasar, deskriptor: deskriptor(ind.deskriptor, label) };
    });
    return { kode, nama, indikator };
  });
  if (jumlah > BATAS.indikator) throw new KirRubrikError(`Jumlah indikator maksimal ${BATAS.indikator}`);

  if (!Array.isArray(r.kategori) || !r.kategori.length || r.kategori.length > BATAS.kategori)
    throw new KirRubrikError(`Kategori nilai harus 1–${BATAS.kategori} baris`);
  const kategori: KirKategori[] = r.kategori
    .map((k: any, i: number) => {
      const min = Number(k?.min);
      if (!Number.isFinite(min) || min < 0 || min > 100) throw new KirRubrikError(`Batas bawah kategori ${i + 1} harus 0–100`);
      return { min: Math.round(min * 100) / 100, label: teks(k?.label, `Nama kategori ${i + 1}`, 60), keputusan: typeof k?.keputusan === 'string' ? k.keputusan.trim().slice(0, 200) : '' };
    })
    .sort((a: KirKategori, b: KirKategori) => b.min - a.min);
  if (new Set(kategori.map((k) => k.min)).size !== kategori.length) throw new KirRubrikError('Batas bawah kategori tidak boleh sama');
  if (kategori[kategori.length - 1].min !== 0) throw new KirRubrikError('Kategori terendah harus mulai dari nilai 0');

  return { judul, petunjuk, skala, aspek, kategori };
}

/**
 * Rata-rata skor yang dibulatkan ke tingkat skala terdekat (seri → tingkat
 * lebih tinggi). Untuk skala 1–4 sama dengan pembulatan biasa: 2,5 → 3.
 */
export function kirRataBulat(values: number[], skala?: KirLevel[]) {
  if (!values.length) return null;
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  if (!skala?.length) return Math.round(avg);
  let best = skala[0].skor;
  for (const l of skala) {
    const d = Math.abs(l.skor - avg);
    const db = Math.abs(best - avg);
    if (d < db - 1e-9 || (Math.abs(d - db) < 1e-9 && l.skor > best)) best = l.skor;
  }
  return best;
}

/* ================================ KKM ================================== */

/** KKM per tingkat kelas. Tingkat yang tidak tercantum memakai batas rubrik. */
export const KIR_KKM: Record<string, number> = { X: 70, XI: 72 };

/** Tingkat (X/XI/XII) dari nama kelas, mis. "XI C" → "XI". */
export function kirTingkat(kelas: unknown): string | null {
  const m = /^\s*(XII|XI|X)(?![A-Z])/i.exec(String(kelas ?? ''));
  return m ? m[1].toUpperCase() : null;
}

/**
 * KKM untuk satu penilaian dari kelas anggotanya (satu kelompok berasal dari
 * satu angkatan; bila tercampur, dipakai KKM tertinggi). null = tidak ada KKM.
 */
export function kirKkm(kelas: unknown[] | string | null | undefined): number | null {
  const daftar = Array.isArray(kelas) ? kelas : String(kelas ?? '').split(',');
  const kkm = daftar.map((k) => KIR_KKM[kirTingkat(k) ?? ''] ?? null).filter((v): v is number => v != null);
  return kkm.length ? Math.max(...kkm) : null;
}

/**
 * Batas kategori. Dengan KKM, rentang di atas KKM dibagi sama rata
 * (interval = (100 − KKM) / (jumlah kategori − 1)): kategori terendah di bawah
 * KKM, kategori berikutnya mulai dari KKM, dan seterusnya. Label & keputusan
 * tetap dari rubrik. Tanpa KKM dipakai batas di rubrik.
 */
export function kirBatasKategori(kategori: KirKategori[], kkm?: number | null): KirKategori[] {
  const urut = [...kategori].sort((a, b) => b.min - a.min);
  if (kkm == null || !Number.isFinite(kkm) || urut.length < 2) return urut;
  const n = urut.length;
  const interval = (100 - kkm) / (n - 1);
  return urut.map((k, i) => ({ ...k, min: i === n - 1 ? 0 : Math.round((kkm + (n - 2 - i) * interval) * 100) / 100 }));
}

export function kirKategori(r: Pick<RubrikData, 'kategori'>, nilai: number, kkm?: number | null) {
  const batas = kirBatasKategori(r.kategori, kkm);
  return batas.find((k) => nilai >= k.min) || batas[batas.length - 1];
}

export interface KirHasil {
  skor: Record<string, number>;
  skor_campuran: KirSkorCampuran | null;
  /** Jumlah skor berbobot per kode aspek; null jika aspek belum lengkap. */
  subtotal: Record<string, number | null>;
  /** Jumlah skor berbobot yang sudah terisi per aspek (untuk tampilan). */
  sementara: Record<string, number>;
  terisi: number;
  jumlah_indikator: number;
  lengkap: boolean;
  total: number | null;
  skor_maks: number;
  nilai_akhir: number | null;
  kategori: string | null;
  keputusan: string | null;
}

/**
 * Hitung skor terhadap rubrik. `ketat` = tolak skor/kunci yang tidak sah
 * (server); tanpa `ketat` nilai tak sah diabaikan (tampilan).
 */
export function kirHitung(
  r: RubrikData,
  pendekatan: KirPendekatan | KirPendekatanInfo,
  skorInput: unknown,
  campuranInput: unknown,
  ketat = true,
  /** KKM kelas siswa (lihat `kirKkm`); menentukan batas kategori. */
  kkm: number | null = null,
): KirHasil {
  // Pendekatan gabungan: dari info database, atau kode/nama bawaan 'campuran'.
  const gabungan = typeof pendekatan === 'object' && pendekatan
    ? !!pendekatan.gabungan
    : kirKodePendekatan(pendekatan) === 'campuran';
  const daftar = kirDaftarIndikator(r);
  const skala = kirSkala(r);
  const sah = new Set(skala.map((l) => l.skor));
  const daftarSkor = [...sah].sort((a, b) => b - a).join(', ');
  const skorValid = (v: unknown): v is number => typeof v === 'number' && sah.has(v);
  const gagal = (msg: string) => {
    if (ketat) throw new KirRubrikError(msg);
  };
  const obj = (v: unknown, label: string) => {
    if (v == null) return {} as Record<string, unknown>;
    if (typeof v !== 'object' || Array.isArray(v)) {
      gagal(`Format ${label} tidak valid`);
      return {} as Record<string, unknown>;
    }
    return v as Record<string, unknown>;
  };

  const skor: Record<string, number> = {};
  for (const [key, raw] of Object.entries(obj(skorInput, 'skor'))) {
    const n = Number(key);
    if (!Number.isInteger(n) || n < 1 || n > daftar.length || String(n) !== key) {
      gagal(`Indikator ${key} tidak dikenal`);
      continue;
    }
    if (raw == null || raw === '') continue;
    const v = Number(raw);
    if (!skorValid(v)) {
      gagal(`Skor indikator ${key} harus salah satu dari ${daftarSkor}`);
      continue;
    }
    skor[key] = v;
  }

  let skorCampuran: KirSkorCampuran | null = null;
  if (gabungan) {
    skorCampuran = {};
    const masukan = obj(campuranInput, 'skor campuran');
    for (const [key, variants] of Object.entries(masukan)) {
      const ind = daftar.find((d) => String(d.no) === key);
      if (!ind || !ind.varian) {
        gagal(`Indikator ${key} tidak memakai skor campuran`);
        continue;
      }
      const allowed = kirVarianCampuran(ind);
      const row: Record<KirVarian, number> = {};
      for (const [k, raw] of Object.entries(obj(variants, 'skor campuran'))) {
        if (!(allowed as string[]).includes(k)) {
          gagal(`Deskriptor ${k} tidak berlaku untuk indikator ${key}`);
          continue;
        }
        if (raw == null || raw === '') continue;
        const v = Number(raw);
        if (!skorValid(v)) {
          gagal(`Skor campuran indikator ${key} harus salah satu dari ${daftarSkor}`);
          continue;
        }
        row[k] = v;
      }
      if (Object.keys(row).length) skorCampuran[key] = row;
    }
    for (const ind of daftar) {
      if (!ind.varian) continue;
      const key = String(ind.no);
      const avg = kirRataBulat(Object.values(skorCampuran[key] || {}).filter(skorValid), skala);
      // Tanpa skor per deskriptor, skor indikator yang diisi langsung tetap dipakai
      // (mis. hasil impor Excel yang hanya punya satu kolom per indikator).
      if (avg != null) skor[key] = avg;
    }
  }

  const subtotal: Record<string, number | null> = {};
  const sementara: Record<string, number> = {};
  r.aspek.forEach((a, ai) => {
    const milik = daftar.filter((d) => d.aspekIndex === ai);
    let jumlah = 0;
    let isi = 0;
    for (const d of milik) {
      const v = skor[String(d.no)];
      if (skorValid(v)) {
        jumlah += v * kirBobot(d);
        isi += 1;
      }
    }
    sementara[a.kode] = jumlah;
    subtotal[a.kode] = isi === milik.length ? jumlah : null;
  });
  const terisi = Object.keys(skor).length;
  const lengkap = terisi === daftar.length;
  const skorMaks = kirSkorMaks(r);
  const total = lengkap ? Object.values(sementara).reduce((s, v) => s + v, 0) : null;
  const nilai = total == null || !skorMaks ? null : Math.round((total / skorMaks) * 10000) / 100;
  const kat = nilai == null ? null : kirKategori(r, nilai, kkm);
  return {
    skor,
    skor_campuran: skorCampuran,
    subtotal,
    sementara,
    terisi,
    jumlah_indikator: daftar.length,
    lengkap,
    total,
    skor_maks: skorMaks,
    nilai_akhir: nilai,
    kategori: kat?.label ?? null,
    keputusan: kat?.keputusan ?? null,
  };
}

/* ======================== RATA-RATA BEBERAPA PENGUJI ======================= */

/** Bagian penilaian yang dibutuhkan untuk menggabungkan nilai antarpenguji. */
export interface KirPenilaianRingkas {
  id: string;
  status: string;
  tahun_ajaran: string | null;
  anggota: { nisn: string }[];
  nilai_akhir: string | number | null;
  penilai_id: string;
  penilai_nama: string;
  rubrik?: { jenis_id: string } | null;
}

export interface KirRataPenguji {
  kunci: string;
  /** Rata-rata nilai akhir, dibulatkan 2 desimal. */
  rata: number;
  /** Banyak penguji berbeda yang penilaiannya ikut dirata-rata. */
  jumlah: number;
  penguji: string[];
  ids: string[];
}

/**
 * Karya yang sama = jenis penilaian, tahun ajaran, dan susunan siswa yang sama.
 * Judul sengaja tidak dipakai agar beda ketik antarpenguji tidak memecah karya.
 */
export function kirKunciKarya(r: KirPenilaianRingkas) {
  const nisn = (r.anggota || []).map((a) => String(a?.nisn ?? '')).sort().join(',');
  return [r.rubrik?.jenis_id ?? '', r.tahun_ajaran ?? '', nisn].join('|');
}

/**
 * Rata-rata nilai akhir per karya dari semua penguji. Hanya penilaian Selesai
 * yang dihitung; bila satu penguji punya lebih dari satu penilaian untuk karya
 * yang sama, nilainya dirata-rata dulu agar bobot tiap penguji sama.
 */
export function kirRataPenguji(rows: KirPenilaianRingkas[]): Map<string, KirRataPenguji> {
  const grup = new Map<string, Map<string, { nama: string; nilai: number[]; ids: string[] }>>();
  for (const r of rows) {
    if (r.status !== 'Selesai' || r.nilai_akhir == null || r.nilai_akhir === '') continue;
    const nilai = Number(r.nilai_akhir);
    if (!Number.isFinite(nilai)) continue;
    const kunci = kirKunciKarya(r);
    const perPenguji = grup.get(kunci) ?? new Map();
    const p = perPenguji.get(r.penilai_id) ?? { nama: r.penilai_nama, nilai: [], ids: [] };
    p.nilai.push(nilai);
    p.ids.push(r.id);
    perPenguji.set(r.penilai_id, p);
    grup.set(kunci, perPenguji);
  }
  const hasil = new Map<string, KirRataPenguji>();
  for (const [kunci, perPenguji] of grup) {
    const daftar = [...perPenguji.values()];
    const rataPenguji = daftar.map((p) => p.nilai.reduce((a, b) => a + b, 0) / p.nilai.length);
    const rata = Math.round((rataPenguji.reduce((a, b) => a + b, 0) / rataPenguji.length) * 100) / 100;
    hasil.set(kunci, { kunci, rata, jumlah: daftar.length, penguji: daftar.map((p) => p.nama), ids: daftar.flatMap((p) => p.ids) });
  }
  return hasil;
}

/* ============================ PENGELOLA KIR ============================ */

/**
 * Role yang mengelola KIR sepenuhnya (semua penilaian, rubrik, jenis,
 * pendekatan, dan daftar penguji). Pembimbing KIR setara admin, tetapi hanya
 * untuk halaman KIR.
 */
export const KIR_ROLE_PENGELOLA = ['ADMIN', 'ADMINISTRATOR', 'PEMBIMBING_KIR'];

export function kirPengelola(user: { roles?: unknown; role?: unknown } | null | undefined): boolean {
  const roles = [...(Array.isArray(user?.roles) ? user!.roles : []), ...String(user?.role ?? '').split(/[,|]/)]
    .map((r) => String(r).trim().toUpperCase())
    .filter(Boolean);
  return roles.some((r) => KIR_ROLE_PENGELOLA.includes(r));
}
