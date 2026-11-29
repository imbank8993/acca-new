const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const XLSX = require('xlsx-js-style');
const shared = require('@acca/shared');

// Muat app/kir/excel.ts apa adanya; impor './rubrik' diarahkan ke @acca/shared.
const box = { exports: {} };
vm.runInNewContext(
  ts.transpileModule(fs.readFileSync('apps/web/app/kir/excel.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText,
  { module: box, exports: box.exports, require: (n) => (n === 'xlsx-js-style' ? XLSX : n === 'jszip' ? { default: require('jszip') } : n === './rubrik' ? shared : {}), Date, Map, Set, Number, String, Object, Math, Promise }
);
const { buatTemplate, bacaTemplate } = box.exports;
const j = (v) => JSON.parse(JSON.stringify(v));

const bawaanSrc = fs.readFileSync('apps/api/src/kir/kir-rubrik-bawaan.ts', 'utf8');
const RUBRIK = JSON.parse(bawaanSrc.slice(bawaanSrc.indexOf('= {') + 2).replace(/;\s*$/, ''));
const rubrik = { id: '00000000-0000-4000-8000-000000000001', jenis_id: 'j1', versi: 3, data: RUBRIK, aktif: true, catatan: null, dibuat_oleh: 'x', created_at: '' };
const roster = [
  { nisn: '0012345678', nama: 'Ani', kelas: 'XI A' },
  { nisn: '0012345679', nama: 'Budi', kelas: 'XI B' },
];
const C_ISI = 2;
const C_SKOR = 2 + 4;
const C_KUNCI = C_SKOR + 1;

async function tulisTemplate() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kir-xlsx-'));
  const file = path.join(dir, 'Template.xlsx');
  fs.writeFileSync(file, Buffer.from(await buatTemplate(rubrik, 'Proposal KIR', roster)));
  return { dir, file };
}

/** Isi satu lembar form seperti guru di Excel: cari baris lewat kolom kunci tersembunyi. */
function isiLembar(ws, isian) {
  const range = XLSX.utils.decode_range(ws['!ref']);
  for (let r = range.s.r; r <= range.e.r; r++) {
    const k = ws[XLSX.utils.encode_cell({ r, c: C_KUNCI })]?.v;
    if (!(k in isian)) continue;
    const v = isian[k];
    const c = String(k).startsWith('item:') ? C_SKOR : C_ISI;
    ws[XLSX.utils.encode_cell({ r, c })] = v instanceof Date ? { t: 'd', v } : { t: typeof v === 'number' ? 'n' : 's', v };
  }
}

const bacaFile = async (p) => {
  const buf = fs.readFileSync(p);
  const f = { name: path.basename(p), size: buf.length, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  return bacaTemplate(f, async (id) => { assert.equal(id, rubrik.id); return rubrik; }, roster);
};

test('template berbentuk form penilaian per lembar, sesuai susunan rubrik', async () => {
  const { file } = await tulisTemplate();
  const wb = XLSX.readFile(file, { cellFormula: true });
  assert.equal(wb.SheetNames.filter((n) => n.startsWith('Penilaian ')).length, 10);
  assert.deepEqual(wb.SheetNames.slice(-3), ['Siswa', 'Petunjuk', '_meta']);

  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Penilaian 1'], { header: 1, defval: '' });
  const teks = rows.map((r) => r.join(' | ')).join('\n');
  // Urutan bagian sama dengan form: identitas, aspek A–C, rekap, catatan.
  const posisi = ['Identitas', 'A. Dokumen Proposal', 'B. Presentasi dan Tanya Jawab', 'C. Sikap Ilmiah dan Kerja Sama', 'Rekapitulasi Nilai', 'Catatan dan Umpan Balik'].map((s) => teks.indexOf(s));
  assert(posisi.every((p, i) => p >= 0 && (i === 0 || p > posisi[i - 1])), 'urutan bagian form');
  assert(teks.includes('4 (Sangat baik) | 3 (Baik) | 2 (Cukup) | 1 (Kurang) | Skor'));
  assert(teks.includes('Spesifik, singkat, mencerminkan variabel dan objek penelitian'));
  assert(teks.toLowerCase().includes('kuantitatif: hipotesis logis')); // deskriptor per pendekatan dalam satu sel
  const kunci = rows.map((r) => r[C_KUNCI]).filter(Boolean);
  assert.equal(kunci.filter((k) => String(k).startsWith('item:')).length, 20);
  // Rumus nilai ada di lembar.
  const rumus = Object.values(wb.Sheets['Penilaian 1']).filter((c) => c && c.f).map((c) => c.f).join(' ');
  assert(/ROUND\(.+\/80\*100,2\)/.test(rumus));
  assert(rumus.includes('"Sangat baik"'));
  // Rumus dihitung ulang saat file dibuka.
  const xml = await (await require('jszip').loadAsync(fs.readFileSync(file))).file('xl/workbook.xml').async('string');
  assert.match(xml, /<calcPr calcId="0" fullCalcOnLoad="1"\/>/);
});

test('lembar yang diisi (termasuk salinan) terbaca; lembar kosong diabaikan', async () => {
  const { dir, file } = await tulisTemplate();
  const wb = XLSX.readFile(file, { cellStyles: true, cellFormula: true });
  const skor = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`item:${i + 1}`, 3]));
  isiLembar(wb.Sheets['Penilaian 1'], {
    nisn: '12345679, 0012345678', judul: 'Pengaruh air', pendekatan: 'kuantitatif', tanggal: new Date(2026, 10, 20), kekuatan: 'Bagus', ...skor,
  });
  isiLembar(wb.Sheets['Penilaian 3'], { nisn: '0012345678', judul: 'Draf saja', bidang: 'Biologi', pendekatan: 'R&D', tanggal: '28/11/2026', 'item:1': 4 });
  // Lembar hasil "Move or Copy" di Excel.
  const salinan = JSON.parse(JSON.stringify(wb.Sheets['Penilaian 2']));
  isiLembar(salinan, { nisn: '999', pendekatan: 'Lain', tanggal: 'kemarin', 'item:2': 7 });
  XLSX.utils.book_append_sheet(wb, salinan, 'Penilaian 1 (2)');
  const out = path.join(dir, 'isi.xlsx');
  XLSX.writeFile(wb, out);

  const hasil = await bacaFile(out);
  assert.equal(hasil.rubrikId, rubrik.id);
  assert.deepEqual(j(hasil.baris.map((b) => b.lembar)), ['Penilaian 1', 'Penilaian 3', 'Penilaian 1 (2)']);
  const [a, b, c] = hasil.baris;
  assert.deepEqual(j(a.anggota.map((x) => x.nisn)), ['0012345679', '0012345678']);
  assert.equal(a.pendekatan, 'kuantitatif');
  assert.equal(a.tanggal_penilaian, '2026-11-20');
  assert.equal(a.lengkap, true);
  assert.equal(a.kekuatan, 'Bagus');
  assert.deepEqual(j(a.masalah), []);

  assert.equal(b.tanggal_penilaian, '2026-11-28');
  assert.equal(b.bidang, 'Biologi');
  assert.equal(b.lengkap, false);
  assert.deepEqual(j(b.skor), { 1: 4 });
  assert.deepEqual(j(b.masalah), []);

  assert.equal(c.masalah.length, 5); // NISN, judul, pendekatan, tanggal, skor
});

test('file selain template KIR ditolak', async () => {
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['a']]), 'Sheet1');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  const f = { name: 'lain.xlsx', size: buf.length, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  await assert.rejects(bacaTemplate(f, async () => rubrik, roster), /bukan template/);
  await assert.rejects(bacaTemplate({ ...f, name: 'a.csv' }, async () => rubrik, roster), /xlsx/);
});

test('rumus kategori di template mengikuti KKM kelas siswa', async () => {
  const wb = XLSX.read(Buffer.from(await buatTemplate(rubrik, 'Proposal KIR', roster)), { type: 'buffer' });
  const ws = wb.Sheets['Penilaian 1'];
  const sel = Object.keys(ws).filter((k) => !k.startsWith('!'));
  const kanan = (k) => { const c = XLSX.utils.decode_cell(k); return XLSX.utils.encode_cell({ r: c.r, c: C_ISI }); };
  const label = (t) => sel.find((k) => ws[k].v === t && ws[kanan(k)]?.f);
  const kkm = kanan(label('KKM (dari kelas siswa)'));
  assert.match(ws[kkm].f, /VLOOKUP\(.*Siswa!\$A:\$C,3,FALSE\)/);
  assert.match(ws[kkm].f, /"XI",72/);
  assert.match(ws[kkm].f, /"X",70/);
  const f = ws[kanan(label('Kategori'))].f;
  assert(f.includes(`IF(${kkm}="",86,ROUND(${kkm}+2*(100-${kkm})/3,2))`), f);
  assert(f.includes(`IF(${kkm}="",71,ROUND(${kkm}+1*(100-${kkm})/3,2))`), f);
  assert(f.includes(`IF(${kkm}="",56,ROUND(${kkm}+0*(100-${kkm})/3,2))`), f);
});
