/**
 * Excel untuk penilaian KIR offline.
 *
 * Template berbentuk formulir penilaian yang sama dengan form jenis
 * penilaiannya: satu lembar = satu penilaian (identitas, tiap aspek dengan
 * deskriptor per skor dan kolom Skor, rekap dengan rumus nilai, catatan).
 * Lembar Siswa berisi daftar NISN, lembar _meta (tersembunyi) mencatat versi
 * rubrik. Lembar form boleh disalin di Excel; semua lembar form dibaca saat
 * impor lewat kolom kunci tersembunyi di tiap lembar.
 *
 * File dibaca di browser; server hanya menerima JSON dan memvalidasi ulang
 * setiap penilaian seperti input manual.
 */
import * as XLSX from 'xlsx-js-style';
import JSZip from 'jszip';
import {
  KIR_KKM,
  KIR_PENDEKATAN_BAWAAN,
  kirBobot,
  kirDaftarIndikator,
  kirKodePendekatan,
  kirLabelVarian,
  kirMaksAspek,
  kirSkala,
  kirSkorMaks,
  kirVarianCampuran,
  type KirPendekatan,
  type KirPendekatanInfo,
  type RubrikVersi,
} from './rubrik';
import type { Penilaian, Siswa } from './view';

const FORMAT = 'acca-kir-form-v2';
const JUMLAH_LEMBAR = 10;

const tepi = { style: 'thin', color: { rgb: '94A3B8' } };
const BORDER = { top: tepi, bottom: tepi, left: tepi, right: tepi };
const S = {
  judul: { font: { bold: true, sz: 14 }, alignment: { horizontal: 'center' } },
  sub: { font: { italic: true, sz: 10, color: { rgb: '475569' } }, alignment: { horizontal: 'center' } },
  bagian: { font: { bold: true, sz: 11 } },
  label: { font: { bold: true }, fill: { fgColor: { rgb: 'F1F5F9' } }, border: BORDER, alignment: { vertical: 'top', wrapText: true } },
  isian: { fill: { fgColor: { rgb: 'FFFBEB' } }, border: BORDER, alignment: { vertical: 'top', wrapText: true }, numFmt: '@' },
  head: { font: { bold: true }, fill: { fgColor: { rgb: 'DBE4F3' } }, border: BORDER, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } },
  sel: { border: BORDER, alignment: { vertical: 'top', wrapText: true }, font: { sz: 9 } },
  no: { border: BORDER, alignment: { horizontal: 'center', vertical: 'top' } },
  skor: { fill: { fgColor: { rgb: 'FFFBEB' } }, border: BORDER, alignment: { horizontal: 'center', vertical: 'center' }, font: { bold: true, sz: 12 } },
  hitung: { font: { bold: true }, border: BORDER, alignment: { horizontal: 'center' } },
  catatan: { font: { italic: true, sz: 9, color: { rgb: '64748B' } }, alignment: { wrapText: true } },
};

const namaFile = (s: string) => s.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'KIR';
const hariIni = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
const kolomHuruf = (c: number) => XLSX.utils.encode_col(c);
const strRumus = (s: string) => `"${s.replace(/"/g, '""')}"`;

/* ================================ TEMPLATE ================================ */

/**
 * Satu lembar formulir. Kolom: A No, B Item, lalu satu kolom per tingkat
 * skala, lalu Skor; kolom terakhir (tersembunyi) berisi kunci untuk impor.
 */
function lembarForm(rubrik: RubrikVersi, jenisNama: string, daftarPendekatan: KirPendekatanInfo[]) {
  const data = rubrik.data;
  const skala = kirSkala(data);
  const daftar = kirDaftarIndikator(data);
  const L = skala.length;
  const cSkor = 2 + L;
  const cKunci = cSkor + 1;
  const akhir = cSkor;
  const ws: XLSX.WorkSheet = {};
  const merges: XLSX.Range[] = [];
  let r = 0;

  const set = (row: number, col: number, cell: XLSX.CellObject) => {
    ws[XLSX.utils.encode_cell({ r: row, c: col })] = cell;
  };
  const teks = (row: number, col: number, v: string, s?: object) => set(row, col, { t: 's', v, s } as XLSX.CellObject);
  const kunci = (row: number, k: string) => teks(row, cKunci, k);
  const gabung = (row: number, c1: number, c2: number) => merges.push({ s: { r: row, c: c1 }, e: { r: row, c: c2 } });
  const isiKosong = (row: number, c1: number, c2: number, style: object) => {
    for (let c = c1; c <= c2; c++) set(row, c, { t: 's', v: '', s: style } as XLSX.CellObject);
  };
  const ref = (row: number, col: number) => `${kolomHuruf(col)}${row + 1}`;

  // Judul
  const [judulUtama, ...subJudul] = data.judul.split(' — ');
  teks(r, 0, judulUtama.toUpperCase(), S.judul);
  gabung(r, 0, akhir);
  kunci(r, FORMAT);
  r++;
  teks(r, 0, `${subJudul.join(' — ') || jenisNama} | Rubrik versi ${rubrik.versi}`, S.sub);
  gabung(r, 0, akhir);
  r += 2;

  // Identitas
  teks(r++, 0, 'Identitas', S.bagian);
  const identitas: [string, string, string][] = [
    ['nisn', 'NISN siswa / kelompok', 'Salin dari lembar Siswa; pisahkan dengan koma, maksimal 6'],
    ['judul', 'Judul', ''],
    ['bidang', 'Bidang penelitian', ''],
    ['pendekatan', 'Pendekatan penelitian', daftarPendekatan.filter((p) => p.aktif !== false).map((p) => p.nama).join(' / ')],
    ['tanggal', 'Hari / tanggal penilaian', 'TTTT-BB-HH, mis. 2026-11-28'],
  ];
  let selNisn = '';
  for (const [k, label, petunjuk] of identitas) {
    if (k === 'nisn') selNisn = ref(r, 2);
    teks(r, 0, label, S.label);
    set(r, 1, { t: 's', v: '', s: S.label } as XLSX.CellObject);
    gabung(r, 0, 1);
    isiKosong(r, 2, akhir, S.isian);
    gabung(r, 2, akhir);
    kunci(r, k);
    if (petunjuk) teks(r, cKunci + 1, petunjuk, S.catatan);
    r++;
  }
  teks(r, 0, 'Penguji', S.label);
  set(r, 1, { t: 's', v: '', s: S.label } as XLSX.CellObject);
  gabung(r, 0, 1);
  teks(r, 2, 'Otomatis dari akun yang mengimpor', { ...S.sel, font: { italic: true, color: { rgb: '64748B' } } });
  isiKosong(r, 3, akhir, S.sel);
  gabung(r, 2, akhir);
  r += 2;

  if (data.petunjuk) {
    teks(r, 0, 'Petunjuk Penilaian', S.bagian);
    r++;
    teks(r, 0, data.petunjuk, { alignment: { wrapText: true, vertical: 'top' } });
    gabung(r, 0, akhir);
    r += 2;
  }

  // Keterangan skor
  teks(r++, 0, 'Keterangan Skor', S.bagian);
  teks(r, 0, 'Skor', S.head);
  teks(r, 1, 'Kategori', S.head);
  teks(r, 2, 'Deskripsi', S.head);
  isiKosong(r, 3, akhir, S.head);
  gabung(r, 2, akhir);
  r++;
  for (const l of skala) {
    set(r, 0, { t: 'n', v: l.skor, s: S.no } as XLSX.CellObject);
    teks(r, 1, l.label, S.sel);
    teks(r, 2, l.deskripsi || '', S.sel);
    isiKosong(r, 3, akhir, S.sel);
    gabung(r, 2, akhir);
    r++;
  }
  r++;

  // Aspek
  const selSkor: string[] = [];
  const selSubtotal: string[] = [];
  data.aspek.forEach((a, ai) => {
    teks(r++, 0, `${a.kode}. ${a.nama}`, S.bagian);
    teks(r, 0, 'No', S.head);
    teks(r, 1, 'Item penilaian', S.head);
    skala.forEach((l, i) => teks(r, 2 + i, `${l.skor} (${l.label})`, S.head));
    teks(r, cSkor, 'Skor', S.head);
    r++;
    const suku: string[] = [];
    for (const d of daftar.filter((x) => x.aspekIndex === ai)) {
      set(r, 0, { t: 'n', v: d.no, s: S.no } as XLSX.CellObject);
      const bobot = kirBobot(d);
      teks(r, 1, bobot > 1 ? `${d.nama} (bobot ${bobot})` : d.nama, S.sel);
      skala.forEach((_l, i) => {
        const isi = d.deskriptor
          ? d.deskriptor[i]
          : kirVarianCampuran(d).map((v) => `${kirLabelVarian(v, daftarPendekatan)}: ${d.varian?.[v]?.[i] ?? ''}`).join('\n');
        teks(r, 2 + i, isi || '', S.sel);
      });
      set(r, cSkor, { t: 's', v: '', s: S.skor } as XLSX.CellObject);
      kunci(r, `item:${d.no}`);
      selSkor.push(ref(r, cSkor));
      suku.push(bobot > 1 ? `${ref(r, cSkor)}*${bobot}` : `N(${ref(r, cSkor)})`);
      r++;
    }
    teks(r, 0, `Subtotal ${a.kode} (maks. ${kirMaksAspek(data, ai)})`, { font: { bold: true } });
    gabung(r, 0, cSkor - 1);
    set(r, cSkor, { t: 'n', v: 0, f: suku.join('+'), s: S.hitung } as XLSX.CellObject);
    selSubtotal.push(ref(r, cSkor));
    r += 2;
  });

  // Rekap
  const maks = kirSkorMaks(data);
  teks(r++, 0, 'Rekapitulasi Nilai', S.bagian);
  const baris = (label: string, cell: XLSX.CellObject) => {
    teks(r, 0, label, S.label);
    set(r, 1, { t: 's', v: '', s: S.label } as XLSX.CellObject);
    gabung(r, 0, 1);
    set(r, 2, { ...cell, s: S.hitung } as XLSX.CellObject);
    return ref(r++, 2);
  };
  const lengkap = `COUNT(${selSkor.join(',')})=${selSkor.length}`;
  const total = baris(`Total skor (maks. ${maks})`, { t: 'n', v: 0, f: selSubtotal.join('+') } as XLSX.CellObject);
  const nilai = baris('Nilai akhir = total ÷ maks × 100', { t: 's', v: '', f: `IF(${lengkap},ROUND(${total}/${maks}*100,2),"")` } as XLSX.CellObject);
  // KKM dari tingkat kelas siswa pertama (lembar Siswa): batas kategori dibagi
  // sama rata di atas KKM, seperti di aplikasi. Tanpa KKM dipakai batas rubrik.
  const nisnPertama = `TRIM(LEFT(${selNisn}&",",FIND(",",${selNisn}&",")-1))`;
  const kelasSiswa = `IFERROR(VLOOKUP(${nisnPertama},Siswa!$A:$C,3,FALSE),"")`;
  const kkm = baris('KKM (dari kelas siswa)', {
    t: 's',
    v: '',
    f: `IF(LEFT(${kelasSiswa},3)="XII","",IF(LEFT(${kelasSiswa},2)="XI",${KIR_KKM.XI},IF(LEFT(${kelasSiswa},1)="X",${KIR_KKM.X},"")))`,
  } as XLSX.CellObject);
  const kat = [...data.kategori].sort((x, y) => y.min - x.min);
  const n = kat.length;
  const batas = (k: (typeof kat)[number], i: number) =>
    n < 2 ? String(k.min) : `IF(${kkm}="",${k.min},ROUND(${kkm}+${n - 2 - i}*(100-${kkm})/${n - 1},2))`;
  const rumusKat = kat.slice(0, -1).reduceRight(
    (acc, k, i) => `IF(${nilai}>=${batas(k, i)},${strRumus(k.label)},${acc})`,
    strRumus(kat[kat.length - 1]?.label || '')
  );
  baris('Kategori', { t: 's', v: '', f: `IF(${nilai}="","",${rumusKat})` } as XLSX.CellObject);
  teks(r++, 0, 'Nilai dan kategori muncul setelah semua item diberi skor.', S.catatan);
  r++;

  // Catatan
  teks(r++, 0, 'Catatan dan Umpan Balik', S.bagian);
  for (const [k, label] of [['kekuatan', 'Kekuatan'], ['perbaikan', 'Hal yang perlu diperbaiki'], ['saran', 'Saran tindak lanjut']]) {
    teks(r, 0, label, S.label);
    set(r, 1, { t: 's', v: '', s: S.label } as XLSX.CellObject);
    gabung(r, 0, 1);
    isiKosong(r, 2, akhir, S.isian);
    gabung(r, 2, akhir);
    kunci(r, k);
    r++;
  }

  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: cKunci + 1 } });
  ws['!merges'] = merges;
  ws['!cols'] = [
    { wch: 5 },
    { wch: 26 },
    ...skala.map(() => ({ wch: L > 5 ? 22 : 30 })),
    { wch: 8 },
    { wch: 12, hidden: true },
    { wch: 40 },
  ];
  return ws;
}

/** Buat isi file template (.xlsx). Dipisah dari unduhan agar bisa diuji. */
export async function buatTemplate(
  rubrik: RubrikVersi,
  jenisNama: string,
  roster: Siswa[],
  daftarPendekatan: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN,
  jumlah = JUMLAH_LEMBAR
): Promise<Uint8Array> {
  const wb = XLSX.utils.book_new();
  const n = Math.min(50, Math.max(1, jumlah));
  for (let i = 1; i <= n; i++) XLSX.utils.book_append_sheet(wb, lembarForm(rubrik, jenisNama, daftarPendekatan), `Penilaian ${i}`);

  const wsSiswa = XLSX.utils.aoa_to_sheet([['NISN', 'Nama', 'Kelas'], ...roster.map((s) => [s.nisn, s.nama, s.kelas])]);
  for (let r = 1; r <= roster.length; r++) {
    const ref = XLSX.utils.encode_cell({ r, c: 0 });
    if (wsSiswa[ref]) wsSiswa[ref] = { v: String(wsSiswa[ref].v), t: 's', z: '@' };
  }
  ['A1', 'B1', 'C1'].forEach((c) => { if (wsSiswa[c]) wsSiswa[c].s = S.head; });
  wsSiswa['!cols'] = [{ wch: 14 }, { wch: 34 }, { wch: 12 }];
  XLSX.utils.book_append_sheet(wb, wsSiswa, 'Siswa');

  const wsPetunjuk = XLSX.utils.aoa_to_sheet([
    [`Template ${jenisNama} (rubrik versi ${rubrik.versi})`],
    [''],
    ['1. Satu lembar "Penilaian" untuk satu penilaian (satu siswa atau satu kelompok).'],
    ['2. Isi kotak kuning: NISN (salin dari lembar Siswa), judul, bidang, pendekatan, tanggal, skor tiap item, dan catatan.'],
    [`3. Skor diisi salah satu dari: ${kirSkala(rubrik.data).map((l) => `${l.skor} = ${l.label}${l.deskripsi ? ` (${l.deskripsi})` : ''}`).join('; ')}. Untuk pendekatan gabungan (mis. Campuran), isi skor akhir item.`],
    ['4. Butuh lebih banyak lembar? Klik kanan tab "Penilaian 1" → Move or Copy → centang Create a copy. Lembar kosong diabaikan saat impor.'],
    ['5. Lembar yang semua itemnya terisi disimpan sebagai Selesai; selebihnya sebagai Draf.'],
    ['6. Mengimpor ulang file yang sama memperbarui penilaian dengan judul dan siswa yang sama, bukan menambah data ganda.'],
    ['7. Jangan mengubah susunan baris form dan jangan menghapus lembar _meta.'],
  ]);
  wsPetunjuk['!cols'] = [{ wch: 120 }];
  XLSX.utils.book_append_sheet(wb, wsPetunjuk, 'Petunjuk');

  const wsMeta = XLSX.utils.aoa_to_sheet([
    ['format', FORMAT],
    ['rubrik_id', rubrik.id],
    ['jenis_id', rubrik.jenis_id],
    ['versi', rubrik.versi],
  ]);
  XLSX.utils.book_append_sheet(wb, wsMeta, '_meta');
  wb.Workbook = { Sheets: wb.SheetNames.map((nama) => (nama === '_meta' ? { Hidden: 1 } : {})) };
  const xlsx = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  // Minta Excel/LibreOffice menghitung ulang rumus saat file dibuka, agar nilai
  // langsung tampil dan tidak tertahan di nilai awal 0.
  const zip = await JSZip.loadAsync(xlsx);
  const path = 'xl/workbook.xml';
  const xml = await zip.file(path)!.async('string');
  if (!/<calcPr\b/.test(xml)) {
    const calc = '<calcPr calcId="0" fullCalcOnLoad="1"/>';
    zip.file(path, /<\/definedNames>/.test(xml) ? xml.replace('</definedNames>', `</definedNames>${calc}`) : xml.replace('</sheets>', `</sheets>${calc}`));
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function unduhTemplate(rubrik: RubrikVersi, jenisNama: string, roster: Siswa[], daftarPendekatan: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN) {
  const isi = await buatTemplate(rubrik, jenisNama, roster, daftarPendekatan);
  const blob = new Blob([isi as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Template_${namaFile(jenisNama)}_v${rubrik.versi}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ================================== BACA ================================== */

export type BarisImpor = {
  baris: number;
  lembar: string;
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

const teksSel = (v: unknown) => (v == null ? '' : v instanceof Date ? '' : String(v).trim());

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
  roster: Siswa[],
  daftarPendekatan: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN
): Promise<HasilBaca> {
  if (!/\.xlsx$/i.test(file.name)) throw new Error('Gunakan file .xlsx dari template KIR.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran file maksimal 5 MB.');
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true });

  const meta = wb.Sheets['_meta'];
  const metaRows = meta ? (XLSX.utils.sheet_to_json(meta, { header: 1 }) as unknown[][]) : [];
  const metaMap = Object.fromEntries(metaRows.map((r) => [teksSel(r[0]), r[1]]));
  if (metaMap.format !== FORMAT || !metaMap.rubrik_id) throw new Error('File ini bukan template penilaian KIR terbaru. Unduh template dari halaman KIR.');
  const rubrik = await ambilRubrik(teksSel(metaMap.rubrik_id));
  const daftar = kirDaftarIndikator(rubrik.data);
  const skala = kirSkala(rubrik.data);
  const sah = new Set(skala.map((l) => l.skor));
  const cSkor = 2 + skala.length;
  const cKunci = cSkor + 1;

  const siswa = new Map(roster.map((s) => [s.nisn, s]));
  const cariNisn = (raw: string) => {
    if (siswa.has(raw)) return raw;
    const pad = /^\d+$/.test(raw) ? raw.padStart(10, '0') : raw; // nol di depan yang hilang di Excel
    return siswa.has(pad) ? pad : null;
  };

  const hasil: BarisImpor[] = [];
  for (const nama of wb.SheetNames) {
    const ws = wb.Sheets[nama];
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true }) as unknown[][];
    if (teksSel(rows[0]?.[cKunci]) !== FORMAT) continue; // bukan lembar form

    const nilai: Record<string, unknown> = {};
    const skorMentah: Record<number, unknown> = {};
    rows.forEach((row) => {
      const k = teksSel(row[cKunci]);
      if (!k) return;
      const m = /^item:(\d+)$/.exec(k);
      if (m) skorMentah[Number(m[1])] = row[cSkor];
      else nilai[k] = row[2];
    });

    const kosong =
      !teksSel(nilai.nisn) && !teksSel(nilai.judul) && Object.values(skorMentah).every((v) => teksSel(v) === '');
    if (kosong) continue;

    const masalah: string[] = [];
    if (daftar.some((d) => !(d.no in skorMentah))) masalah.push('Susunan form tidak sesuai versi rubrik');

    const nisnMentah = teksSel(nilai.nisn).split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean);
    const anggota: { nisn: string }[] = [];
    const namaSiswa: string[] = [];
    for (const n of nisnMentah) {
      const cocok = cariNisn(n);
      if (!cocok) masalah.push(`NISN ${n} tidak ditemukan di kelas reguler`);
      else if (!anggota.some((a) => a.nisn === cocok)) {
        anggota.push({ nisn: cocok });
        namaSiswa.push(siswa.get(cocok)!.nama);
      }
    }
    if (!nisnMentah.length) masalah.push('NISN kosong');
    if (anggota.length > 6) masalah.push('Maksimal 6 siswa');

    const judul = teksSel(nilai.judul);
    if (!judul) masalah.push('Judul kosong');
    const pendekatanMentah = teksSel(nilai.pendekatan);
    const kodeCocok = kirKodePendekatan(pendekatanMentah, daftarPendekatan);
    const pendekatan = (daftarPendekatan.find((p) => p.aktif !== false && p.kode === kodeCocok)?.kode || '') as KirPendekatan;
    if (!pendekatan) masalah.push(pendekatanMentah ? `Pendekatan "${pendekatanMentah}" tidak dikenal` : 'Pendekatan kosong');
    const tgl = tanggal(nilai.tanggal);
    if (!tgl) masalah.push('Format tanggal tidak dikenal');

    const skor: Record<string, number> = {};
    for (const d of daftar) {
      const raw = skorMentah[d.no];
      if (raw === '' || raw == null) continue;
      const v = Number(String(raw).replace(',', '.'));
      if (!sah.has(v)) masalah.push(`Skor item ${d.no} (${teksSel(raw)}) tidak ada di skala`);
      else skor[String(d.no)] = v;
    }

    hasil.push({
      baris: hasil.length + 1,
      lembar: nama,
      anggota,
      nama: namaSiswa,
      judul,
      bidang: teksSel(nilai.bidang),
      pendekatan,
      tanggal_penilaian: tgl || '',
      skor,
      kekuatan: teksSel(nilai.kekuatan),
      perbaikan: teksSel(nilai.perbaikan),
      saran: teksSel(nilai.saran),
      lengkap: Object.keys(skor).length === daftar.length,
      masalah,
    });
  }
  if (!hasil.length) throw new Error('Belum ada lembar penilaian yang diisi.');
  if (hasil.length > 200) throw new Error('Maksimal 200 penilaian per impor. Bagi menjadi beberapa file.');
  return { rubrikId: rubrik.id, versi: rubrik.versi, baris: hasil };
}

/* ================================== REKAP ================================== */

function gayaHeader(ws: XLSX.WorkSheet, kolom: number) {
  for (let c = 0; c < kolom; c++) {
    const ref = XLSX.utils.encode_cell({ r: 0, c });
    if (ws[ref]) ws[ref].s = S.head;
  }
}

export function unduhRekap(
  rows: Penilaian[],
  daftarPendekatan: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN,
  rataKarya?: (r: Penilaian) => { rata: number; jumlah: number; kategori: string | null } | null
) {
  const data = rows.map((r, i) => ({
    No: i + 1,
    Siswa: r.anggota.map((a) => a.nama).join(', '),
    NISN: r.anggota.map((a) => a.nisn).join(', '),
    Kelas: r.kelas,
    Judul: r.judul,
    Jenis: r.rubrik?.jenis.nama ?? '',
    'Versi rubrik': r.rubrik?.versi ?? '',
    Pendekatan: kirLabelVarian(kirKodePendekatan(r.pendekatan, daftarPendekatan), daftarPendekatan),
    Tanggal: String(r.tanggal_penilaian).slice(0, 10),
    Penguji: r.penilai_nama,
    Skor: r.total ?? '',
    'Skor maks.': r.skor_maks,
    Nilai: r.nilai_akhir == null ? '' : Number(r.nilai_akhir),
    Kategori: r.kategori ?? '',
    Status: r.status,
    ...(rataKarya
      ? (() => {
          const g = rataKarya(r);
          return { 'Jumlah penguji': g?.jumlah ?? '', 'Rata-rata penguji': g?.rata ?? '', 'Kategori rata-rata': g?.kategori ?? '' };
        })()
      : {}),
  }));
  const ws = XLSX.utils.json_to_sheet(data);
  const kolom = Object.keys(data[0] || { No: '' });
  ws['!cols'] = kolom.map((k) => ({ wch: ['Siswa', 'Judul'].includes(k) ? 40 : 14 }));
  gayaHeader(ws, kolom.length);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap KIR');
  XLSX.writeFile(wb, `Rekap_KIR_${hariIni()}.xlsx`);
}
