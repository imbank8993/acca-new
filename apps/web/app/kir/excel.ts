/**
 * Excel untuk penilaian KIR offline.
 *
 * Template berisi lembar Penilaian (diisi), Rubrik (acuan deskriptor), Siswa
 * (daftar NISN), Petunjuk, dan lembar tersembunyi _meta yang mencatat versi
 * rubrik. File dibaca di browser; server hanya menerima JSON dan memvalidasi
 * ulang setiap baris seperti input manual.
 */
import * as XLSX from 'xlsx-js-style';
import {
  KIR_LABEL_VARIAN,
  KIR_PENDEKATAN,
  kirBobot,
  kirDaftarIndikator,
  kirSkala,
  kirVarianCampuran,
  type KirPendekatan,
  type RubrikVersi,
} from './rubrik';
import type { Penilaian, Siswa } from './view';

const FORMAT = 'acca-kir-penilaian-v1';
const HEAD = {
  font: { bold: true, color: { rgb: 'FFFFFF' } },
  fill: { fgColor: { rgb: '2563EB' } },
  alignment: { vertical: 'center', horizontal: 'center', wrapText: true },
  border: { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } },
};
const WRAP = { alignment: { vertical: 'top', wrapText: true } };
const KOLOM_AWAL = ['NISN', 'Judul', 'Bidang', 'Pendekatan', 'Tanggal'] as const;
const KOLOM_AKHIR = ['Kekuatan', 'Perlu diperbaiki', 'Saran'] as const;
const BARIS_KOSONG = 100;

const namaFile = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'KIR';
const hariIni = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

function gayaHeader(ws: XLSX.WorkSheet, kolom: number) {
  for (let c = 0; c < kolom; c++) {
    const ref = XLSX.utils.encode_cell({ r: 0, c });
    if (ws[ref]) ws[ref].s = HEAD;
  }
}

/* ================================ TEMPLATE ================================ */

export function unduhTemplate(rubrik: RubrikVersi, jenisNama: string, roster: Siswa[]) {
  const data = rubrik.data;
  const daftar = kirDaftarIndikator(data);
  const skala = kirSkala(data);
  const skorSah = skala.map((l) => l.skor).join(', ');

  // Lembar Penilaian
  const header = [...KOLOM_AWAL, ...daftar.map((d) => `${d.no}. ${d.nama}`), ...KOLOM_AKHIR];
  const ws = XLSX.utils.aoa_to_sheet([header]);
  for (let r = 1; r <= BARIS_KOSONG; r++) {
    // NISN dan tanggal sebagai teks agar nol di depan NISN tidak hilang.
    for (const c of [0, 4]) ws[XLSX.utils.encode_cell({ r, c })] = { v: '', t: 's', z: '@', s: { numFmt: '@' } };
  }
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: BARIS_KOSONG, c: header.length - 1 } });
  ws['!cols'] = header.map((h, i) => ({ wch: i === 1 ? 40 : i < KOLOM_AWAL.length ? 16 : Math.min(28, Math.max(12, h.length / 2)) }));
  ws['!rows'] = [{ hpt: 48 }];
  ws['!freeze'] = { xSplit: 2, ySplit: 1 };
  gayaHeader(ws, header.length);

  // Lembar Rubrik
  const rubrikRows: (string | number)[][] = [['No', 'Aspek', 'Item penilaian', 'Bobot', 'Deskriptor untuk', ...skala.map((l) => `${l.skor} (${l.label})`)]];
  for (const d of daftar) {
    const aspek = `${data.aspek[d.aspekIndex].kode}. ${data.aspek[d.aspekIndex].nama}`;
    if (d.deskriptor) rubrikRows.push([d.no, aspek, d.nama, kirBobot(d), 'Semua pendekatan', ...d.deskriptor]);
    else for (const v of kirVarianCampuran(d)) rubrikRows.push([d.no, aspek, d.nama, kirBobot(d), KIR_LABEL_VARIAN[v], ...(d.varian?.[v] || [])]);
  }
  const wsRubrik = XLSX.utils.aoa_to_sheet(rubrikRows);
  wsRubrik['!cols'] = [{ wch: 5 }, { wch: 24 }, { wch: 30 }, { wch: 7 }, { wch: 16 }, ...skala.map(() => ({ wch: 36 }))];
  gayaHeader(wsRubrik, rubrikRows[0].length);
  for (let r = 1; r < rubrikRows.length; r++)
    for (let c = 0; c < rubrikRows[0].length; c++) {
      const ref = XLSX.utils.encode_cell({ r, c });
      if (wsRubrik[ref]) wsRubrik[ref].s = WRAP;
    }

  // Lembar Siswa
  const wsSiswa = XLSX.utils.aoa_to_sheet([['NISN', 'Nama', 'Kelas'], ...roster.map((s) => [s.nisn, s.nama, s.kelas])]);
  for (let r = 1; r <= roster.length; r++) {
    const ref = XLSX.utils.encode_cell({ r, c: 0 });
    if (wsSiswa[ref]) wsSiswa[ref] = { v: String(wsSiswa[ref].v), t: 's', z: '@' };
  }
  wsSiswa['!cols'] = [{ wch: 14 }, { wch: 34 }, { wch: 12 }];
  gayaHeader(wsSiswa, 3);

  // Lembar Petunjuk
  const petunjuk = [
    [`Template penilaian: ${jenisNama} (rubrik versi ${rubrik.versi})`],
    [''],
    ['Cara mengisi lembar Penilaian:'],
    ['1. Satu baris untuk satu penilaian (satu siswa atau satu kelompok).'],
    ['2. NISN: salin dari lembar Siswa. Untuk kelompok, pisahkan dengan koma, mis. 0012345678, 0012345679 (maksimal 6).'],
    [`3. Pendekatan: ${KIR_PENDEKATAN.join(' / ')}.`],
    ['4. Tanggal: format TTTT-BB-HH, mis. 2026-11-28. Kosongkan untuk tanggal impor.'],
    [`5. Kolom item penilaian diisi skor: ${skorSah}. Deskriptor tiap skor ada di lembar Rubrik.`],
    ['   Untuk pendekatan Campuran, isi skor akhir item (rata-rata deskriptor yang relevan, dibulatkan).'],
    ['6. Baris yang semua itemnya terisi disimpan sebagai Selesai; selebihnya sebagai Draf.'],
    ['7. Mengimpor ulang file yang sama memperbarui penilaian dengan judul dan siswa yang sama, bukan menambah data ganda.'],
    ['8. Jangan mengubah judul kolom dan jangan menghapus lembar _meta.'],
  ];
  const wsPetunjuk = XLSX.utils.aoa_to_sheet(petunjuk);
  wsPetunjuk['!cols'] = [{ wch: 110 }];

  const wsMeta = XLSX.utils.aoa_to_sheet([
    ['format', FORMAT],
    ['rubrik_id', rubrik.id],
    ['jenis_id', rubrik.jenis_id],
    ['versi', rubrik.versi],
  ]);

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Penilaian');
  XLSX.utils.book_append_sheet(wb, wsRubrik, 'Rubrik');
  XLSX.utils.book_append_sheet(wb, wsSiswa, 'Siswa');
  XLSX.utils.book_append_sheet(wb, wsPetunjuk, 'Petunjuk');
  XLSX.utils.book_append_sheet(wb, wsMeta, '_meta');
  wb.Workbook = { Sheets: [{}, {}, {}, {}, { Hidden: 1 }] };
  XLSX.writeFile(wb, `Template_${namaFile(jenisNama)}_v${rubrik.versi}.xlsx`);
}

/* ================================== BACA ================================== */

export type BarisImpor = {
  baris: number;
  anggota: { nisn: string }[];
  nama: string[];
  judul: string;
  bidang: string;
  pendekatan: KirPendekatan;
  tanggal_penilaian: string;
  skor: Record<string, number>;
  kekuatan: string;
  perbaikan: string;
  saran: string;
  lengkap: boolean;
  masalah: string[];
};

export type HasilBaca = { rubrikId: string; versi: number; baris: BarisImpor[] };

const teks = (v: unknown) => (v == null ? '' : v instanceof Date ? '' : String(v).trim());

function tanggal(v: unknown): string | null {
  if (v == null || v === '') return hariIni();
  if (v instanceof Date && !isNaN(v.getTime())) {
    return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }
  const s = String(v).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
}

/** Baca file template yang sudah diisi. `ambilRubrik` memuat versi rubrik dari server. */
export async function bacaTemplate(
  file: File,
  ambilRubrik: (id: string) => Promise<RubrikVersi>,
  roster: Siswa[]
): Promise<HasilBaca> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Gunakan file .xlsx dari template KIR.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran file maksimal 5 MB.');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });

  const meta = wb.Sheets['_meta'];
  const metaRows = meta ? (XLSX.utils.sheet_to_json(meta, { header: 1 }) as unknown[][]) : [];
  const metaMap = Object.fromEntries(metaRows.map((r) => [teks(r[0]), r[1]]));
  if (metaMap.format !== FORMAT || !metaMap.rubrik_id) throw new Error('File ini bukan template penilaian KIR. Unduh template dari halaman KIR.');
  const rubrik = await ambilRubrik(teks(metaMap.rubrik_id));
  const daftar = kirDaftarIndikator(rubrik.data);
  const sah = new Set(kirSkala(rubrik.data).map((l) => l.skor));

  const ws = wb.Sheets['Penilaian'];
  if (!ws) throw new Error('Lembar "Penilaian" tidak ditemukan.');
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true }) as unknown[][];
  const header = (rows[0] || []).map(teks);
  const kolom = (nama: string) => header.indexOf(nama);
  for (const k of [...KOLOM_AWAL, ...KOLOM_AKHIR]) if (kolom(k) < 0) throw new Error(`Kolom "${k}" tidak ditemukan. Jangan mengubah judul kolom template.`);
  const kolomItem = new Map<number, number>();
  header.forEach((h, i) => {
    const m = /^(\d+)\./.exec(h);
    if (m) kolomItem.set(Number(m[1]), i);
  });
  if (daftar.some((d) => !kolomItem.has(d.no))) throw new Error('Kolom item penilaian tidak lengkap. Gunakan template yang sesuai versi rubriknya.');

  const siswa = new Map(roster.map((s) => [s.nisn, s]));
  const cariNisn = (raw: string) => {
    if (siswa.has(raw)) return raw;
    const pad = /^\d+$/.test(raw) ? raw.padStart(10, '0') : raw; // nol di depan yang hilang di Excel
    return siswa.has(pad) ? pad : null;
  };

  const hasil: BarisImpor[] = [];
  rows.slice(1).forEach((row, idx) => {
    const sel = (i: number) => row[i];
    if (!row.some((v) => teks(v) !== '' || v instanceof Date)) return; // baris kosong
    const masalah: string[] = [];

    const nisnMentah = teks(sel(kolom('NISN'))).split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    const anggota: { nisn: string }[] = [];
    const nama: string[] = [];
    for (const n of nisnMentah) {
      const cocok = cariNisn(n);
      if (!cocok) masalah.push(`NISN ${n} tidak ditemukan di kelas reguler`);
      else if (!anggota.some((a) => a.nisn === cocok)) {
        anggota.push({ nisn: cocok });
        nama.push(siswa.get(cocok)!.nama);
      }
    }
    if (!nisnMentah.length) masalah.push('NISN kosong');
    if (anggota.length > 6) masalah.push('Maksimal 6 siswa');

    const judul = teks(sel(kolom('Judul')));
    if (!judul) masalah.push('Judul kosong');
    const pendekatanMentah = teks(sel(kolom('Pendekatan')));
    const pendekatan = (KIR_PENDEKATAN.find((p) => p.toLowerCase() === pendekatanMentah.toLowerCase()) || '') as KirPendekatan;
    if (!pendekatan) masalah.push(pendekatanMentah ? `Pendekatan "${pendekatanMentah}" tidak dikenal` : 'Pendekatan kosong');
    const tgl = tanggal(sel(kolom('Tanggal')));
    if (!tgl) masalah.push('Format tanggal tidak dikenal');

    const skor: Record<string, number> = {};
    for (const d of daftar) {
      const raw = sel(kolomItem.get(d.no)!);
      if (raw === '' || raw == null) continue;
      const v = Number(String(raw).replace(',', '.'));
      if (!sah.has(v)) masalah.push(`Skor item ${d.no} (${teks(raw)}) tidak ada di skala`);
      else skor[String(d.no)] = v;
    }

    hasil.push({
      baris: idx + 2,
      anggota,
      nama,
      judul,
      bidang: teks(sel(kolom('Bidang'))),
      pendekatan,
      tanggal_penilaian: tgl || '',
      skor,
      kekuatan: teks(sel(kolom('Kekuatan'))),
      perbaikan: teks(sel(kolom('Perlu diperbaiki'))),
      saran: teks(sel(kolom('Saran'))),
      lengkap: Object.keys(skor).length === daftar.length,
      masalah,
    });
  });
  if (!hasil.length) throw new Error('Lembar Penilaian belum berisi data.');
  if (hasil.length > 200) throw new Error('Maksimal 200 baris per impor. Bagi menjadi beberapa file.');
  return { rubrikId: rubrik.id, versi: rubrik.versi, baris: hasil };
}

/* ================================== REKAP ================================== */

export function unduhRekap(rows: Penilaian[]) {
  const data = rows.map((r, i) => ({
    No: i + 1,
    Siswa: r.anggota.map((a) => a.nama).join(', '),
    NISN: r.anggota.map((a) => a.nisn).join(', '),
    Kelas: r.kelas,
    Judul: r.judul,
    Jenis: r.rubrik?.jenis.nama ?? '',
    'Versi rubrik': r.rubrik?.versi ?? '',
    Pendekatan: r.pendekatan,
    Tanggal: String(r.tanggal_penilaian).slice(0, 10),
    Penguji: r.penilai_nama,
    Skor: r.total ?? '',
    'Skor maks.': r.skor_maks,
    Nilai: r.nilai_akhir == null ? '' : Number(r.nilai_akhir),
    Kategori: r.kategori ?? '',
    Status: r.status,
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const kolom = Object.keys(data[0] || { No: '' });
  ws['!cols'] = kolom.map((k) => ({ wch: ['Siswa', 'Judul'].includes(k) ? 40 : 14 }));
  gayaHeader(ws, kolom.length);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap KIR');
  XLSX.writeFile(wb, `Rekap_KIR_${hariIni()}.xlsx`);
}
