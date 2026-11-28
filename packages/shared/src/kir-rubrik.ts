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

export const KIR_PENDEKATAN = ['Kuantitatif', 'Kualitatif', 'R&D', 'Campuran'] as const;
export type KirPendekatan = (typeof KIR_PENDEKATAN)[number];

export const KIR_VARIAN = ['umum', 'kuantitatif', 'kualitatif', 'rnd'] as const;
export type KirVarian = (typeof KIR_VARIAN)[number];
export const KIR_LABEL_VARIAN: Record<KirVarian, string> = {
  umum: 'Umum',
  kuantitatif: 'Kuantitatif',
  kualitatif: 'Kualitatif',
  rnd: 'R&D',
};

/** Satu tingkat skala skor, mis. { skor: 4, label: 'Sangat baik' }. */
export interface KirLevel {
  skor: number;
  label: string;
}

/** Teks deskriptor, satu per tingkat skala (urutan sama dengan skala). */
export type KirDeskriptor = string[];

export interface KirIndikator {
  nama: string;
  /** Pengali skor indikator ini (bilangan bulat 1–10). Default 1. */
  bobot?: number;
  /** Deskriptor tunggal untuk semua pendekatan. */
  deskriptor?: KirDeskriptor;
  /** Deskriptor berbeda per pendekatan. */
  varian?: Partial<Record<KirVarian, KirDeskriptor>>;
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
export type KirSkorCampuran = Record<string, Partial<Record<KirVarian, number | null>>>;

export class KirRubrikError extends Error {}

const BATAS = { aspek: 8, indikator: 60, teks: 1000, nama: 300, kategori: 8, levelMin: 2, levelMax: 10, skorMax: 100, bobotMax: 10 };

/** Skala skor rubrik, dari tertinggi ke terendah. */
export function kirSkala(r: RubrikData): KirLevel[] {
  if (Array.isArray(r.skala) && r.skala.length) return r.skala;
  const lama = Array.isArray(r.level) && r.level.length === 4 ? r.level : ['Sangat baik', 'Baik', 'Cukup', 'Kurang'];
  return lama.map((label, i) => ({ skor: 4 - i, label }));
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

/** Varian deskriptor yang dipakai untuk pendekatan tunggal. */
export function kirVarianUntuk(ind: KirIndikator, pendekatan: KirPendekatan): KirVarian | null {
  const v = ind.varian;
  if (!v) return null;
  const pilih: KirVarian | undefined =
    pendekatan === 'R&D' ? (v.rnd ? 'rnd' : v.umum ? 'umum' : undefined)
      : pendekatan === 'Kualitatif' ? (v.kualitatif ? 'kualitatif' : v.umum ? 'umum' : undefined)
        : v.kuantitatif ? 'kuantitatif' : v.umum ? 'umum' : undefined;
  return pilih ?? null;
}

/** Varian yang dinilai untuk proposal campuran: semua varian yang ada. */
export const kirVarianCampuran = (ind: KirIndikator) => KIR_VARIAN.filter((k) => !!ind.varian?.[k]);

const teks = (v: unknown, label: string, max: number) => {
  if (typeof v !== 'string' || !v.trim()) throw new KirRubrikError(`${label} wajib diisi`);
  if (v.trim().length > max) throw new KirRubrikError(`${label} maksimal ${max} karakter`);
  return v.trim();
};

/** Validasi & normalisasi rubrik kiriman admin. Hasilnya selalu memakai `skala`. */
export function kirValidasiRubrik(input: unknown): RubrikData {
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
    return { skor, label: teks(l?.label, `Label skor ${skor}`, 40) };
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
        const varian: KirIndikator['varian'] = {};
        for (const [k, d] of Object.entries(ind.varian)) {
          if (d == null) continue;
          if (!(KIR_VARIAN as readonly string[]).includes(k)) throw new KirRubrikError(`${label}: varian ${k} tidak dikenal`);
          varian[k as KirVarian] = deskriptor(d, `${label} (${KIR_LABEL_VARIAN[k as KirVarian]})`);
        }
        const hasil = { ...dasar, varian };
        for (const p of ['Kuantitatif', 'Kualitatif', 'R&D'] as const)
          if (!kirVarianUntuk(hasil, p)) throw new KirRubrikError(`${label}: deskriptor untuk pendekatan ${p} belum ada (isi varian ${p} atau Umum)`);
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

export function kirKategori(r: RubrikData, nilai: number) {
  return r.kategori.find((k) => nilai >= k.min) || r.kategori[r.kategori.length - 1];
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
  pendekatan: KirPendekatan,
  skorInput: unknown,
  campuranInput: unknown,
  ketat = true,
): KirHasil {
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
  if (pendekatan === 'Campuran') {
    skorCampuran = {};
    const masukan = obj(campuranInput, 'skor campuran');
    for (const [key, variants] of Object.entries(masukan)) {
      const ind = daftar.find((d) => String(d.no) === key);
      if (!ind || !ind.varian) {
        gagal(`Indikator ${key} tidak memakai skor campuran`);
        continue;
      }
      const allowed = kirVarianCampuran(ind);
      const row: Partial<Record<KirVarian, number>> = {};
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
        row[k as KirVarian] = v;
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
  const kat = nilai == null ? null : kirKategori(r, nilai);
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
