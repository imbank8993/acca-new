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
  { module: box, exports: box.exports, require: (n) => (n === 'xlsx-js-style' ? XLSX : n === './rubrik' ? shared : {}), Date, Map, Set, Number, String, Object, Math }
);
const { unduhTemplate, bacaTemplate } = box.exports;
const j = (v) => JSON.parse(JSON.stringify(v));

const bawaanSrc = fs.readFileSync('apps/api/src/kir/kir-rubrik-bawaan.ts', 'utf8');
const RUBRIK = JSON.parse(bawaanSrc.slice(bawaanSrc.indexOf('= {') + 2).replace(/;\s*$/, ''));
const rubrik = { id: '00000000-0000-4000-8000-000000000001', jenis_id: 'j1', versi: 3, data: RUBRIK, aktif: true, catatan: null, dibuat_oleh: 'x', created_at: '' };
const roster = [
  { nisn: '0012345678', nama: 'Ani', kelas: 'XI A' },
  { nisn: '0012345679', nama: 'Budi', kelas: 'XI B' },
];

test('template round-trip: guru mengisi di Excel lalu hasilnya terbaca sesuai rubrik', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kir-xlsx-'));
  const cwd = process.cwd();
  process.chdir(dir);
  try {
    unduhTemplate(rubrik, 'Proposal KIR', roster);
  } finally {
    process.chdir(cwd);
  }
  const file = path.join(dir, 'Template_Proposal_KIR_v3.xlsx');
  assert(fs.existsSync(file));

  const wb = XLSX.readFile(file);
  assert.deepEqual(wb.SheetNames, ['Penilaian', 'Rubrik', 'Siswa', 'Petunjuk', '_meta']);
  const header = XLSX.utils.sheet_to_json(wb.Sheets.Penilaian, { header: 1 })[0];
  assert.equal(header.length, 5 + 20 + 3);
  assert.equal(header[5], '1. Judul penelitian');

  // Isi seperti di Excel: NISN tanpa nol di depan, tanggal jadi Date, satu baris kosong di tengah.
  const isi = (r, nilai) => nilai.forEach((v, c) => { if (v !== undefined) wb.Sheets.Penilaian[XLSX.utils.encode_cell({ r, c })] = v instanceof Date ? { t: 'd', v } : { t: typeof v === 'number' ? 'n' : 's', v }; });
  isi(1, ['12345679, 0012345678', 'Pengaruh air', '', 'kuantitatif', new Date(2026, 10, 20), ...Array(20).fill(3), 'Bagus', '', '']);
  isi(3, ['0012345678', 'Draf saja', 'Biologi', 'R&D', '28/11/2026', 4]);
  isi(4, ['999', '', '', 'Lain', 'kemarin', 7]);
  const out = path.join(dir, 'isi.xlsx');
  XLSX.writeFile(wb, out);

  const buf = fs.readFileSync(out);
  const fileLike = { name: 'isi.xlsx', size: buf.length, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.length) };
  const hasil = await bacaTemplate(fileLike, async (id) => { assert.equal(id, rubrik.id); return rubrik; }, roster);

  assert.equal(hasil.rubrikId, rubrik.id);
  assert.equal(hasil.baris.length, 3);
  const [a, b, c] = hasil.baris;
  assert.equal(a.baris, 2);
  assert.deepEqual(j(a.anggota.map((x) => x.nisn)), ['0012345679', '0012345678']);
  assert.equal(a.pendekatan, 'Kuantitatif');
  assert.equal(a.tanggal_penilaian, '2026-11-20');
  assert.equal(a.lengkap, true);
  assert.deepEqual(j(a.masalah), []);
  assert.equal(a.kekuatan, 'Bagus');

  assert.equal(b.baris, 4);
  assert.equal(b.tanggal_penilaian, '2026-11-28');
  assert.equal(b.lengkap, false);
  assert.deepEqual(j(b.skor), { 1: 4 });
  assert.deepEqual(j(b.masalah), []);

  assert.equal(c.baris, 5);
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
