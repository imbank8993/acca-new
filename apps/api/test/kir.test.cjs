const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');
const shared = require('@acca/shared');

const transpile = (file) =>
  ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
  }).outputText;
const load = (file, requireFn) => {
  const box = { exports: {} };
  vm.runInNewContext(transpile(file), { module: box, exports: box.exports, require: requireFn });
  return box.exports;
};

const { RUBRIK_BAWAAN } = load('apps/api/src/kir/kir-rubrik-bawaan.ts', () => ({}));

class HttpError extends Error {}
class BadRequest extends HttpError {}
class Forbidden extends HttpError {}
class NotFound extends HttpError {}
const { KirService } = load('apps/api/src/kir/kir.service.ts', (n) =>
  n === '@nestjs/common'
    ? { Injectable: () => (x) => x, BadRequestException: BadRequest, ForbiddenException: Forbidden, NotFoundException: NotFound }
    : n === '@prisma/client'
      ? { Prisma: { DbNull: 'DbNull' } }
      : n === '@acca/shared'
        ? shared
        : n === './kir-rubrik-bawaan'
          ? { RUBRIK_BAWAAN }
          : {},
);

const { kirHitung, kirValidasiRubrik, kirSkorMaks } = shared;
const full = (v, n = 20) => Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i + 1), v]));
const clone = (v) => JSON.parse(JSON.stringify(v));

test('built-in rubric matches the paper form: 3 aspects, 20 indicators, max 80', () => {
  assert.deepEqual(clone(kirValidasiRubrik(RUBRIK_BAWAAN)), clone(RUBRIK_BAWAAN));
  assert.deepEqual(clone(RUBRIK_BAWAAN.aspek.map((a) => [a.kode, a.indikator.length])), [['A', 12], ['B', 4], ['C', 4]]);
  assert.equal(kirSkorMaks(RUBRIK_BAWAAN), 80);
});

test('totals, final grade and category follow the built-in rubric', () => {
  const all4 = kirHitung(RUBRIK_BAWAAN, 'Kuantitatif', full(4));
  assert.deepEqual(all4.subtotal, { A: 48, B: 16, C: 16 });
  assert.equal(all4.total, 80);
  assert.equal(all4.nilai_akhir, 100);
  assert.equal(all4.kategori, 'Sangat baik');
  const all3 = kirHitung(RUBRIK_BAWAAN, 'Kualitatif', full(3));
  assert.equal(all3.nilai_akhir, 75);
  assert.equal(all3.kategori, 'Baik');
  assert.equal(all3.keputusan, 'Layak dengan perbaikan kecil');
  const mixed = kirHitung(RUBRIK_BAWAAN, 'R&D', { ...full(3), 1: 2, 2: 2, 3: 2, 4: 2, 5: 2, 6: 2, 7: 2 });
  assert.equal(mixed.nilai_akhir, 66.25);
  assert.equal(mixed.kategori, 'Cukup');
  assert.equal(kirHitung(RUBRIK_BAWAAN, 'R&D', full(2)).kategori, 'Perlu perbaikan besar');
  const partial = kirHitung(RUBRIK_BAWAAN, 'Kuantitatif', { 1: 4, 13: 3 });
  assert.equal(partial.lengkap, false);
  assert.equal(partial.subtotal.A, null);
  assert.equal(partial.total, null);
});

test('mixed approach averages relevant descriptors and rounds half up', () => {
  const r = kirHitung(RUBRIK_BAWAAN, 'Campuran', { ...full(4), 8: 1 }, {
    8: { kuantitatif: 3, kualitatif: 2 },
    9: { umum: 4, rnd: 3 },
    10: { kuantitatif: 2, kualitatif: 2, rnd: 3 },
  });
  assert.equal(r.skor['8'], 3);
  assert.equal(r.skor['9'], 4);
  assert.equal(r.skor['10'], 2);
  assert.equal(r.total, 77);
  const tanpa910 = full(4); delete tanpa910['9']; delete tanpa910['10'];
  assert.equal(kirHitung(RUBRIK_BAWAAN, 'Campuran', tanpa910, { 8: { kuantitatif: 4 } }).lengkap, false);
  assert.throws(() => kirHitung(RUBRIK_BAWAAN, 'Campuran', full(4), { 9: { kuantitatif: 4 } }));
  assert.throws(() => kirHitung(RUBRIK_BAWAAN, 'Campuran', full(4), { 1: { umum: 4 } }));
});

test('invalid scores are rejected strictly but ignored in lenient (UI) mode', () => {
  for (const bad of [{ 1: 5 }, { 1: 0 }, { 21: 3 }, { '01': 3 }, { 1: 2.5 }, [1, 2]]) {
    assert.throws(() => kirHitung(RUBRIK_BAWAAN, 'Kuantitatif', bad));
    assert.doesNotThrow(() => kirHitung(RUBRIK_BAWAAN, 'Kuantitatif', bad, null, false));
  }
});

test('edited rubric changes indicators, max score and categories', () => {
  const r = clone(RUBRIK_BAWAAN);
  r.aspek.push({ kode: 'd', nama: 'Produk', indikator: [{ nama: 'Prototipe', deskriptor: ['a', 'b', 'c', 'd'] }] });
  r.kategori = [{ min: 0, label: 'Belum', keputusan: '' }, { min: 90, label: 'Lulus', keputusan: 'Lanjut' }];
  const v = kirValidasiRubrik(r);
  assert.equal(v.aspek[3].kode, 'D');
  assert.deepEqual(v.kategori.map((k) => k.label), ['Lulus', 'Belum']);
  assert.equal(kirSkorMaks(v), 84);
  const h = kirHitung(v, 'Kuantitatif', full(4, 21));
  assert.equal(h.total, 84);
  assert.equal(h.subtotal.D, 4);
  assert.equal(h.kategori, 'Lulus');
  assert.equal(kirHitung(v, 'Kuantitatif', { ...full(4, 21), 21: 1 }).kategori, 'Lulus'); // 81/84 = 96.4
  assert.throws(() => kirHitung(v, 'Kuantitatif', { 22: 4 }));
});

test('rubric validation rejects incomplete or inconsistent rubrics', () => {
  const ubah = (fn) => { const r = clone(RUBRIK_BAWAAN); fn(r); return r; };
  const bad = [
    ubah((r) => { r.aspek = []; }),
    ubah((r) => { r.aspek[0].indikator = []; }),
    ubah((r) => { r.aspek[0].indikator[0].nama = ' '; }),
    ubah((r) => { r.aspek[0].indikator[0].deskriptor = ['a', 'b', 'c']; }),
    ubah((r) => { r.aspek[0].indikator[0].deskriptor[2] = ''; }),
    ubah((r) => { r.aspek[1].kode = 'a'; }),
    ubah((r) => { r.skala = [{ skor: 1, label: 'Satu' }]; }),
    ubah((r) => { r.skala = [{ skor: 2, label: 'A' }, { skor: 3, label: 'B' }, { skor: 1, label: 'C' }, { skor: 0, label: 'D' }]; }),
    ubah((r) => { r.skala[3].skor = 3; }),
    ubah((r) => { r.skala[0].skor = 4.5; }),
    ubah((r) => { r.skala[1].label = ''; }),
    ubah((r) => { r.aspek[0].indikator[0].bobot = 0; }),
    ubah((r) => { r.aspek[0].indikator[0].bobot = 11; }),
    ubah((r) => { r.kategori = [{ min: 50, label: 'X', keputusan: '' }]; }),
    ubah((r) => { r.kategori.push({ min: 86, label: 'Dobel', keputusan: '' }); }),
    ubah((r) => { r.aspek[0].indikator[8].varian = { rnd: ['a', 'b', 'c', 'd'] }; }), // tidak ada deskriptor kuantitatif/kualitatif
    ubah((r) => { r.aspek[0].indikator[8].varian.lain = ['a', 'b', 'c', 'd']; }),
    'bukan objek',
  ];
  for (const r of bad) assert.throws(() => kirValidasiRubrik(r), shared.KirRubrikError);
});

test('admin-defined scale and weights drive scores, max score and grade', () => {
  const r = {
    judul: 'Laporan',
    petunjuk: '',
    skala: [{ skor: 5, label: 'Istimewa' }, { skor: 3, label: 'Cukup' }, { skor: 0, label: 'Tidak ada' }],
    aspek: [
      { kode: 'a', nama: 'Isi', indikator: [{ nama: 'Analisis', bobot: 2, deskriptor: ['x', 'y', 'z'] }, { nama: 'Simpulan', deskriptor: ['x', 'y', 'z'] }] },
      { kode: 'B', nama: 'Sikap', indikator: [{ nama: 'Etika', varian: { umum: ['x', 'y', 'z'], rnd: ['p', 'q', 'r'] } }] },
    ],
    kategori: [{ min: 0, label: 'Belum', keputusan: '' }, { min: 75, label: 'Lulus', keputusan: '' }],
  };
  const v = kirValidasiRubrik(r);
  assert.equal(v.aspek[0].kode, 'A');
  assert.equal(v.aspek[0].indikator[0].bobot, 2);
  assert.equal('bobot' in v.aspek[0].indikator[1], false);
  assert.equal(kirSkorMaks(v), 5 * 2 + 5 + 5); // 20
  const h = kirHitung(v, 'Kuantitatif', { 1: 5, 2: 3, 3: 0 });
  assert.deepEqual(clone(h.subtotal), { A: 13, B: 0 });
  assert.equal(h.total, 13);
  assert.equal(h.nilai_akhir, 65);
  assert.equal(h.kategori, 'Belum');
  assert.equal(kirHitung(v, 'R&D', { 1: 5, 2: 5, 3: 5 }).kategori, 'Lulus');
  assert.throws(() => kirHitung(v, 'Kuantitatif', { 1: 4 }), /5, 3, 0/); // 4 bukan tingkat skala
  // Campuran: rata-rata (5+0)/2 = 2,5 → tingkat terdekat 3.
  assert.equal(kirHitung(v, 'Campuran', { 1: 5, 2: 5 }, { 3: { umum: 5, rnd: 0 } }).skor['3'], 3);
  assert.throws(() => kirValidasiRubrik({ ...r, aspek: [{ kode: 'A', nama: 'Isi', indikator: [{ nama: 'X', deskriptor: ['a', 'b', 'c', 'd'] }] }] }), /3 deskriptor/);
});

test('rubrics saved before configurable scales still read as a 4–1 scale', () => {
  const lama = clone(RUBRIK_BAWAAN);
  lama.level = lama.skala.map((l) => l.label);
  delete lama.skala;
  assert.deepEqual(clone(shared.kirSkala(lama)), clone(RUBRIK_BAWAAN.skala));
  assert.equal(kirSkorMaks(lama), 80);
  assert.equal(kirHitung(lama, 'Kuantitatif', full(3)).nilai_akhir, 75);
  assert.deepEqual(clone(kirValidasiRubrik(lama)), clone(RUBRIK_BAWAAN));
});

/* ---------------------------------- service --------------------------------- */

const MASTER_KELAS = [
  { nama: 'XI A', program: 'Reguler' },
  { nama: 'XI B', program: null },
  { nama: 'Biologi XI', program: 'Peminatan' },
];
const SISWA_KELAS = [
  { nisn: '1', nama_siswa: 'Ani', kelas: 'XI A', tahun_ajaran: '2026/2027' },
  { nisn: '1', nama_siswa: 'Ani', kelas: 'Biologi XI', tahun_ajaran: '2026/2027' },
  { nisn: '2', nama_siswa: 'Budi', kelas: 'XI B', tahun_ajaran: '2026/2027' },
  { nisn: '3', nama_siswa: 'Cici', kelas: 'X C', tahun_ajaran: '2025/2026' },
  { nisn: '3', nama_siswa: 'Cici', kelas: 'XI UTBK', tahun_ajaran: '2026/2027' },
  { nisn: '4', nama_siswa: 'Dodi', kelas: 'Biologi XI', tahun_ajaran: '2026/2027' },
];

function fakePrisma() {
  const jenis = [];
  const rubrik = [];
  const rows = [];
  let seq = 0;
  const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  const cocok = (r, where = {}) =>
    Object.entries(where).every(([k, v]) => {
      if (k === 'NOT') return !cocok(r, v);
      if (v && typeof v === 'object' && 'equals' in v) return String(r[k]).toLowerCase() === String(v.equals).toLowerCase();
      if (v && typeof v === 'object' && 'in' in v) return v.in.includes(r[k]);
      return r[k] === v;
    });
  const p = {
    jenis,
    rubrik,
    rows,
    $executeRaw: async () => 1,
    master_tahun_ajaran: { findFirst: async () => ({ tahun_ajaran: '2026/2027', semester: 'Ganjil' }) },
    master_kelas: { findMany: async () => MASTER_KELAS },
    siswa_kelas: {
      findMany: async ({ where }) =>
        SISWA_KELAS.filter((s) => (where.nisn ? where.nisn.in.includes(s.nisn) : true) && (where.tahun_ajaran ? s.tahun_ajaran === where.tahun_ajaran : true)),
    },
    kir_jenis: {
      count: async ({ where } = {}) => jenis.filter((j) => cocok(j, where)).length,
      findUnique: async ({ where }) => jenis.find((j) => j.id === where.id) || null,
      findFirst: async ({ where, orderBy } = {}) => {
        let list = jenis.filter((j) => cocok(j, where));
        if (orderBy?.urutan === 'desc') list = [...list].sort((a, b) => b.urutan - a.urutan);
        return list[0] || null;
      },
      findMany: async ({ where }) =>
        jenis
          .filter((j) => cocok(j, where))
          .sort((a, b) => a.urutan - b.urutan)
          .map((j) => ({ ...j, rubrik: rubrik.filter((r) => r.jenis_id === j.id && r.aktif).map(({ id: rid, versi, data }) => ({ id: rid, versi, data })) })),
      create: async ({ data }) => { const j = { id: id(), aktif: true, urutan: 0, created_at: new Date(), ...data }; jenis.push(j); return j; },
      update: async ({ where, data }) => Object.assign(jenis.find((j) => j.id === where.id), data),
    },
    kir_rubrik: {
      findFirst: async ({ where, orderBy } = {}) => {
        let list = rubrik.filter((r) => cocok(r, where));
        if (orderBy?.versi === 'desc') list = [...list].sort((a, b) => b.versi - a.versi);
        return list[0] || null;
      },
      findUnique: async ({ where }) => rubrik.find((r) => r.id === where.id) || null,
      findMany: async ({ where }) =>
        rubrik
          .filter((r) => cocok(r, where))
          .sort((a, b) => b.versi - a.versi)
          .map((r) => ({ ...r, _count: { penilaian: rows.filter((x) => x.rubrik_id === r.id).length } })),
      create: async ({ data }) => { const r = { id: id(), created_at: new Date(), ...data }; rubrik.push(r); return r; },
      updateMany: async ({ where, data }) => { let c = 0; for (const r of rubrik) if (cocok(r, where)) { Object.assign(r, data); c++; } return { count: c }; },
      update: async ({ where, data }) => Object.assign(rubrik.find((r) => r.id === where.id), data),
    },
    kir_penilaian: {
      create: async ({ data }) => { const row = { id: id(), ...data }; rows.push(row); return row; },
      findUnique: async ({ where }) => rows.find((r) => r.id === where.id) || null,
      findMany: async ({ where }) => rows.filter((r) => !where.penilai_id || r.penilai_id === where.penilai_id),
      updateMany: async ({ where, data }) => { const r = rows.find((x) => x.id === where.id && x.penilai_id === where.penilai_id); if (r) Object.assign(r, data); return { count: r ? 1 : 0 }; },
      deleteMany: async ({ where }) => { const i = rows.findIndex((x) => x.id === where.id); if (i >= 0) rows.splice(i, 1); return { count: i >= 0 ? 1 : 0 }; },
    },
  };
  const users = [
    { id: 1n, auth_id: 'g-a', nama: 'Guru A', nip: '111', username: 'guru.a', role: 'GURU', aktif: true, page_overrides: { add: ['inventaris'], remove: ['kir'], pinned: true } },
    { id: 2n, auth_id: 'g-b', nama: 'Guru B', nip: '222', username: 'guru.b', role: 'GURU,WALI_KELAS', aktif: true, page_overrides: '{}' },
    { id: 3n, auth_id: 's-c', nama: 'Siswa C', nip: '333', username: '333', role: 'SISWA', aktif: true, page_overrides: null },
    { id: 4n, auth_id: 'g-d', nama: 'Guru D', nip: '444', username: 'guru.d', role: 'GURU', aktif: false, page_overrides: {} },
  ];
  p.users = users;
  p.public_users = {
    findMany: async ({ where }) =>
      users.filter((u) => {
        if (where?.page_overrides) return Array.isArray(u.page_overrides?.add) && u.page_overrides.add.includes('kir');
        if (where?.NOT?.aktif === false) return u.aktif !== false;
        return true;
      }),
    findUnique: async ({ where }) => users.find((u) => u.id === where.id) || null,
    update: async ({ where, data }) => Object.assign(users.find((u) => u.id === where.id), data),
  };
  p.kir_penilaian.groupBy = async ({ where }) => {
    const m = new Map();
    for (const r of rows) if (where.penilai_id.in.includes(r.penilai_id)) m.set(r.penilai_id, (m.get(r.penilai_id) || 0) + 1);
    return [...m].map(([penilai_id, n]) => ({ penilai_id, _count: { _all: n } }));
  };
  const pendekatan = shared.KIR_PENDEKATAN_BAWAAN.map((x, i) => ({ ...x, urutan: i + 1, created_at: new Date() }));
  p.pendekatanRows = pendekatan;
  p.kir_pendekatan = {
    findMany: async () => [...pendekatan].sort((a, b) => a.urutan - b.urutan),
    findUnique: async ({ where }) => pendekatan.find((x) => x.kode === where.kode) || null,
    findFirst: async ({ where, orderBy } = {}) => {
      if (orderBy?.urutan === 'desc') return [...pendekatan].sort((a, b) => b.urutan - a.urutan)[0] || null;
      return pendekatan.find((x) => x.nama.toLowerCase() === where.nama.equals.toLowerCase() && (!where.NOT || x.kode !== where.NOT.kode)) || null;
    },
    count: async ({ where } = {}) => pendekatan.filter((x) => !where || x.aktif === where.aktif).length,
    create: async ({ data }) => { const r = { aktif: true, gabungan: false, created_at: new Date(), ...data }; pendekatan.push(r); return r; },
    update: async ({ where, data }) => Object.assign(pendekatan.find((x) => x.kode === where.kode), data),
  };
  p.$transaction = (fn) => fn(p);
  return p;
}
const guru = (id) => ({ authId: id, nama: `Guru ${id}`, roles: ['GURU'] });
const admin = { authId: 'adm', nama: 'Admin', roles: ['ADMIN'] };

async function siap() {
  const prisma = fakePrisma();
  const service = new KirService(prisma);
  const [proposal] = (await service.daftarJenis(guru('a'))).data;
  const body = (extra = {}) => ({ jenis_id: proposal.id, judul: 'Pengaruh X terhadap Y', pendekatan: 'Kuantitatif', anggota: [{ nisn: '1' }], skor: full(3), ...extra });
  return { prisma, service, proposal, body };
}

test('first use creates the "Proposal KIR" type with the built-in rubric as version 1', async () => {
  const { prisma, service, proposal } = await siap();
  assert.equal(proposal.nama, 'Proposal KIR');
  assert.equal(proposal.rubrik_aktif.versi, 1);
  assert.equal(prisma.jenis.length, 1);
  await service.daftarJenis(guru('b'));
  assert.equal(prisma.jenis.length, 1);
  assert.equal(prisma.rubrik.length, 1);
});

test('student list contains only regular classes of the active year', async () => {
  const { service } = await siap();
  const data = clone((await service.siswa()).data);
  assert.deepEqual(data, [
    { nisn: '1', nama: 'Ani', kelas: 'XI A' },
    { nisn: '2', nama: 'Budi', kelas: 'XI B' },
  ]);
});

test('assessment takes names and classes from the roster and stores server-computed grades', async () => {
  const { service, body } = await siap();
  const created = (await service.create(body({ anggota: [{ nisn: '2', nama: 'Nama Palsu' }, { nisn: '1' }], status: 'Selesai', total: 999 }), guru('a'))).data;
  assert.deepEqual(clone(created.anggota), [{ nisn: '2', nama: 'Budi', kelas: 'XI B' }, { nisn: '1', nama: 'Ani', kelas: 'XI A' }]);
  assert.equal(created.kelas, 'XI A, XI B');
  assert.equal(created.total, 60);
  assert.equal(created.skor_maks, 80);
  assert.equal(created.nilai_akhir, 75);
  assert.deepEqual(clone(created.subtotal), { A: 36, B: 12, C: 12 });
  assert.equal(created.tahun_ajaran, '2026/2027');
  assert.equal(created.skor_campuran, 'DbNull');
  // Siswa dari tahun lalu tetap bisa dipakai dengan kelas reguler terakhirnya.
  assert.equal((await service.create(body({ anggota: [{ nisn: '3' }] }), guru('a'))).data.kelas, 'X C');
  await assert.rejects(service.create(body({ anggota: [{ nisn: '4' }] }), guru('a')), /kelas reguler/);
});

test('assessments are isolated per assessor', async () => {
  const { service, body } = await siap();
  const created = (await service.create(body(), guru('a'))).data;
  assert.equal((await service.list({}, guru('b'))).data.length, 0);
  assert.equal((await service.list({}, admin)).data.length, 1);
  await assert.rejects(service.detail(created.id, guru('b')), Forbidden);
  await assert.rejects(service.update(created.id, body(), guru('b')), Forbidden);
  await assert.rejects(service.remove(created.id, guru('b')), Forbidden);
  await assert.rejects(service.detail('bukan-uuid', guru('a')), BadRequest);
});

test('each assessment type has its own rubric and versions', async () => {
  const { prisma, service, proposal, body } = await siap();
  await assert.rejects(service.buatJenis({ nama: 'Laporan Akhir' }, guru('a')), Forbidden);
  await assert.rejects(service.buatJenis({ nama: 'proposal kir' }, admin), /sudah ada/);
  const laporan = (await service.buatJenis({ nama: 'Laporan Akhir', salin_dari: proposal.id }, admin)).data;

  const r = clone(RUBRIK_BAWAAN);
  r.aspek = [{ kode: 'A', nama: 'Hasil', indikator: [{ nama: 'Analisis', deskriptor: ['a', 'b', 'c', 'd'] }, { nama: 'Simpulan', deskriptor: ['a', 'b', 'c', 'd'] }] }];
  const v2 = (await service.simpanRubrik({ jenis_id: laporan.id, data: r }, admin)).data;
  assert.equal(v2.versi, 2);
  assert.equal(prisma.rubrik.filter((x) => x.aktif).length, 2); // satu aktif per jenis

  const lap = (await service.create(body({ jenis_id: laporan.id, skor: { 1: 4, 2: 3 }, status: 'Selesai' }), guru('a'))).data;
  assert.equal(lap.rubrik_id, v2.id);
  assert.equal(lap.skor_maks, 8);
  assert.equal(lap.nilai_akhir, 87.5);
  const prop = (await service.create(body({ status: 'Selesai' }), guru('a'))).data;
  assert.equal(prop.skor_maks, 80);
  assert.equal((await service.rubrik(undefined, proposal.id)).data.versi, 1);

  const daftar = (await service.list({}, admin)).data;
  assert.equal(daftar.length, 2);
  await assert.rejects(service.create(body({ jenis_id: undefined }), guru('a')), /Jenis penilaian/);

  // Arsip: tidak bisa dipakai untuk penilaian baru dan tidak tampil bagi guru, tetapi data lama tetap bisa diedit.
  await assert.rejects(service.ubahJenis(laporan.id, { aktif: false }, guru('a')), Forbidden);
  await service.ubahJenis(laporan.id, { aktif: false, nama: 'Laporan Akhir 2026' }, admin);
  await assert.rejects(service.create(body({ jenis_id: laporan.id, skor: {} }), guru('a')), /diarsipkan/);
  assert.deepEqual((await service.daftarJenis(guru('a'))).data.map((j) => j.nama), ['Proposal KIR']);
  assert.equal((await service.daftarJenis(admin)).data.length, 2);
  await service.update(lap.id, body({ skor: { 1: 2, 2: 2 } }), guru('a'));
  assert.equal(prisma.rows.find((x) => x.id === lap.id).nilai_akhir, 50);
  await assert.rejects(service.ubahJenis(proposal.id, { aktif: false }, admin), /Minimal/);
});

test('rubric versions apply to new assessments while old ones keep theirs', async () => {
  const { prisma, service, proposal, body } = await siap();
  const lama = (await service.create(body(), guru('a'))).data;

  const baru = clone(RUBRIK_BAWAAN);
  baru.aspek[2].indikator.push({ nama: 'Etika penelitian', deskriptor: ['a', 'b', 'c', 'd'] });
  await assert.rejects(service.simpanRubrik({ jenis_id: proposal.id, data: baru }, guru('a')), Forbidden);
  await assert.rejects(service.simpanRubrik({ jenis_id: proposal.id, data: { ...baru, aspek: [] } }, admin), BadRequest);
  await assert.rejects(service.simpanRubrik({ data: baru }, admin), BadRequest);
  const v2 = (await service.simpanRubrik({ jenis_id: proposal.id, data: baru, catatan: 'Tambah etika' }, admin)).data;
  assert.equal(v2.versi, 2);

  await assert.rejects(service.create(body({ status: 'Selesai' }), guru('a')), /21 indikator/);
  const baruRow = (await service.create(body({ skor: full(4, 21), status: 'Selesai' }), guru('a'))).data;
  assert.equal(baruRow.rubrik_id, v2.id);
  assert.equal(baruRow.skor_maks, 84);

  await service.update(lama.id, body({ skor: full(4) }), guru('a'));
  assert.equal(prisma.rows.find((r) => r.id === lama.id).skor_maks, 80);
  await service.update(lama.id, body({ skor: full(3, 21), pakai_rubrik_aktif: true }), guru('a'));
  assert.equal(prisma.rows.find((r) => r.id === lama.id).rubrik_id, v2.id);

  const v1 = prisma.rubrik.find((r) => r.versi === 1);
  await assert.rejects(service.aktifkanRubrik(v1.id, guru('a')), Forbidden);
  await service.aktifkanRubrik(v1.id, admin);
  assert.equal((await service.rubrik(undefined, proposal.id)).data.versi, 1);
  const v3 = (await service.simpanRubrik({ jenis_id: proposal.id, reset: true }, admin)).data;
  assert.equal(v3.versi, 3);
  assert.equal(v3.catatan, 'Rubrik standar');
  const riwayat = (await service.riwayatRubrik(proposal.id)).data;
  assert.deepEqual(riwayat.map((r) => [r.versi, r.aktif, r.jumlah_penilaian]), [[3, true, 0], [2, false, 2], [1, false, 0]]);
});

test('service validates completeness, members and identity fields', async () => {
  const { service, body } = await siap();
  await assert.rejects(service.create(body({ status: 'Selesai', skor: { 1: 4 } }), guru('a')), /20 indikator/);
  await service.create(body({ status: 'Draf', skor: { 1: 4 } }), guru('a'));
  await assert.rejects(service.create(body({ anggota: [] }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ anggota: [{ nisn: '1' }, { nisn: '1' }] }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ anggota: [{ nisn: 'X' }] }), guru('a')), /tidak terdaftar/);
  await assert.rejects(service.create(body({ pendekatan: 'Lainnya' }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ skor: { 1: 7 } }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ judul: '' }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ tanggal_penilaian: '28-11-2026' }), guru('a')), BadRequest);
  await assert.rejects(service.create(body(), { roles: ['GURU'] }), Forbidden);
});

test('admins pick examiners per user; examiners get the KIR page through page_overrides', async () => {
  const { prisma, service, body } = await siap();
  await assert.rejects(service.daftarPenguji(guru('g-a')), Forbidden);
  await assert.rejects(service.tambahPenguji({ user_ids: ['1'] }, guru('g-a')), Forbidden);

  const kandidat = clone((await service.kandidatPenguji(admin)).data);
  assert.deepEqual(kandidat.map((k) => k.nama), ['Guru A', 'Guru B']); // siswa & akun nonaktif tidak ikut

  await assert.rejects(service.tambahPenguji({ user_ids: ['3'] }, admin), /Siswa/);
  await assert.rejects(service.tambahPenguji({ user_ids: ['abc'] }, admin), BadRequest);
  await assert.rejects(service.tambahPenguji({ user_ids: [] }, admin), BadRequest);
  await service.tambahPenguji({ user_ids: ['1', '2', '1'] }, admin);
  // Override lain dipertahankan; 'kir' dipindah dari remove ke add.
  assert.deepEqual(clone(prisma.users[0].page_overrides), { add: ['inventaris', 'kir'], remove: [], pinned: true });
  assert.deepEqual(clone(prisma.users[1].page_overrides), { add: ['kir'], remove: [] });

  await service.create(body(), { authId: 'g-a', nama: 'Guru A', roles: ['GURU'] });
  const daftar = clone((await service.daftarPenguji(admin)).data);
  assert.deepEqual(daftar.map((d) => [d.id, d.nama, d.keterangan, d.jumlah_penilaian]), [['1', 'Guru A', '111', 1], ['2', 'Guru B', '222', 0]]);

  await service.hapusPenguji('1', admin);
  assert.deepEqual(clone(prisma.users[0].page_overrides), { add: ['inventaris'], remove: [], pinned: true });
  assert.equal((await service.daftarPenguji(admin)).data.length, 1);
  await assert.rejects(service.hapusPenguji('99', admin), NotFound);
});

test('offline Excel import: per-row validation, Draf/Selesai, re-import updates instead of duplicating', async () => {
  const { prisma, service, proposal } = await siap();
  const rubrikId = prisma.rubrik[0].id;
  const g = { authId: 'g-a', nama: 'Guru A', roles: ['GURU'] };
  const baris = [
    { baris: 2, anggota: [{ nisn: '2' }, { nisn: '1' }], judul: 'Air', pendekatan: 'Kuantitatif', tanggal_penilaian: '2026-11-20', skor: full(3) },
    { baris: 3, anggota: [{ nisn: '1' }], judul: 'Tanah', pendekatan: 'R&D', skor: { 1: 4 } },
    { baris: 4, anggota: [{ nisn: 'X' }], judul: 'Fiktif', pendekatan: 'Kualitatif', skor: {} },
    { baris: 5, anggota: [{ nisn: '1' }], judul: 'Skor salah', pendekatan: 'Kualitatif', skor: { 1: 9 } },
  ];
  const r1 = clone((await service.impor({ rubrik_id: rubrikId, baris }, g)).data);
  assert.deepEqual(r1.map((r) => [r.baris, r.ok, r.aksi ?? null, r.status ?? null]), [
    [2, true, 'ditambahkan', 'Selesai'],
    [3, true, 'ditambahkan', 'Draf'],
    [4, false, null, null],
    [5, false, null, null],
  ]);
  assert.match(r1[2].error, /kelas reguler/);
  assert.equal(prisma.rows.length, 2);
  assert.equal(prisma.rows[0].penilai_id, 'g-a');
  assert.equal(prisma.rows[0].kelas, 'XI A, XI B');
  assert.equal(prisma.rows[0].nilai_akhir, 75);

  // Impor ulang: urutan siswa berbeda tetap dianggap penilaian yang sama.
  const ulang = [{ ...baris[0], anggota: [{ nisn: '1' }, { nisn: '2' }], skor: full(4) }, { ...baris[1], skor: full(2) }];
  const r2 = clone((await service.impor({ rubrik_id: rubrikId, baris: ulang }, g)).data);
  assert.deepEqual(r2.map((r) => [r.aksi, r.status]), [['diperbarui', 'Selesai'], ['diperbarui', 'Selesai']]);
  assert.equal(prisma.rows.length, 2);
  assert.equal(prisma.rows[0].nilai_akhir, 100);

  // Penguji lain mengimpor judul & siswa yang sama → penilaian terpisah miliknya.
  await service.impor({ rubrik_id: rubrikId, baris: [baris[0]] }, { authId: 'g-b', nama: 'Guru B', roles: ['GURU'] });
  assert.equal(prisma.rows.length, 3);

  await assert.rejects(service.impor({ rubrik_id: rubrikId, baris: [] }, g), BadRequest);
  await assert.rejects(service.impor({ rubrik_id: 'x', baris }, g), BadRequest);
  await service.buatJenis({ nama: 'Laporan' }, admin);
  await service.ubahJenis(proposal.id, { aktif: false }, admin);
  await assert.rejects(service.impor({ rubrik_id: rubrikId, baris }, g), /diarsipkan/);
});

test('mixed approach accepts a direct indicator score when no per-descriptor scores are given', () => {
  const h = kirHitung(RUBRIK_BAWAAN, 'Campuran', full(4), null);
  assert.equal(h.lengkap, true);
  assert.equal(h.total, 80);
  // Skor per deskriptor tetap diutamakan bila diisi.
  assert.equal(kirHitung(RUBRIK_BAWAAN, 'Campuran', full(4), { 8: { kuantitatif: 1, kualitatif: 2 } }).skor['8'], 2);
});

test('approaches come from the database: admins add, rename and deactivate; rubrics and grading follow them', async () => {
  const { prisma, service, proposal, body } = await siap();
  const g = guru('a');
  assert.deepEqual(clone((await service.daftarPendekatan(g)).data).map((x) => x.kode), ['kuantitatif', 'kualitatif', 'rnd', 'campuran']);
  await assert.rejects(service.buatPendekatan({ nama: 'Studi Kasus' }, g), Forbidden);
  await assert.rejects(service.buatPendekatan({ nama: 'r&d' }, admin), /sudah ada/);
  const sk = (await service.buatPendekatan({ nama: 'Studi Kasus' }, admin)).data;
  assert.equal(sk.kode, 'studi_kasus');
  await assert.rejects(service.buatPendekatan({ nama: 'umum' }, admin), /cadangan/); // 'Umum' dicadangkan

  // Penilaian menyimpan kode; nama lama ('R&D') tetap dikenali.
  const a = (await service.create(body({ pendekatan: 'R&D' }), g)).data;
  assert.equal(a.pendekatan, 'rnd');
  const b = (await service.create(body({ pendekatan: 'studi_kasus' }), g)).data;
  assert.equal(b.pendekatan, 'studi_kasus');

  // Rubrik: varian untuk pendekatan baru diterima; pendekatan aktif non-gabungan wajib punya deskriptor (khusus atau Umum).
  const r = clone(RUBRIK_BAWAAN);
  const desk = ['a', 'b', 'c', 'd'];
  r.aspek[0].indikator[8].varian = { kuantitatif: desk, kualitatif: desk, rnd: desk };
  // Item 8 dan 10 belum punya deskriptor Studi Kasus / Umum → masih ditolak.
  r.aspek[0].indikator[8].varian.studi_kasus = desk;
  await assert.rejects(service.simpanRubrik({ jenis_id: proposal.id, data: r }, admin), /Indikator 8: .*Studi Kasus/);
  r.aspek[0].indikator[7].varian.studi_kasus = desk;
  r.aspek[0].indikator[9].varian.umum = desk;
  await service.simpanRubrik({ jenis_id: proposal.id, data: r }, admin);
  r.aspek[0].indikator[8].varian.tidak_ada = desk;
  await assert.rejects(service.simpanRubrik({ jenis_id: proposal.id, data: r }, admin), /tidak dikenal/);

  // Nonaktif: tak bisa dipakai untuk penilaian baru, tetapi penilaian lama tetap bisa disunting.
  await assert.rejects(service.ubahPendekatan('studi_kasus', { aktif: false }, g), Forbidden);
  await service.ubahPendekatan('studi_kasus', { aktif: false, nama: 'Studi Kasus Tunggal' }, admin);
  await assert.rejects(service.create(body({ pendekatan: 'studi_kasus' }), g), /Pendekatan/);
  await service.update(b.id, body({ pendekatan: 'studi_kasus', judul: 'Diubah' }), g);
  assert.equal(prisma.rows.find((x) => x.id === b.id).judul, 'Diubah');
  assert.equal(clone((await service.daftarPendekatan(g)).data).some((x) => x.kode === 'studi_kasus'), false);
  assert.equal(clone((await service.daftarPendekatan(admin)).data).find((x) => x.kode === 'studi_kasus').nama, 'Studi Kasus Tunggal');

  // Pendekatan gabungan baru berperilaku seperti Campuran.
  await service.buatPendekatan({ nama: 'Multi Metode', gabungan: true }, admin);
  const h = shared.kirHitung(RUBRIK_BAWAAN, { kode: 'multi_metode', nama: 'Multi Metode', gabungan: true }, full(4), { 9: { umum: 4, rnd: 1 } });
  assert.equal(h.skor['9'], 3);
});

test('a new assessment type starts with an empty rubric and cannot be used until items are added', async () => {
  const { prisma, service, body } = await siap();
  const baru = (await service.buatJenis({ nama: 'Seminar Hasil' }, admin)).data;
  const rb = prisma.rubrik.find((r) => r.jenis_id === baru.id);
  assert.equal(rb.versi, 1);
  assert.equal(rb.data.judul, 'Seminar Hasil');
  assert.deepEqual(clone(rb.data.aspek), []);
  assert.deepEqual(clone(rb.data.kategori), []);
  assert.deepEqual(clone(rb.data.skala).map((l) => [l.skor, l.deskripsi]), [[4, ''], [3, ''], [2, ''], [1, '']]);
  // Deskripsi kosong tidak diisi otomatis dari label standar.
  assert.deepEqual(clone(shared.kirSkala(rb.data)).map((l) => l.deskripsi), ['', '', '', '']);

  const daftar = clone((await service.daftarJenis(admin)).data);
  assert.deepEqual(daftar.map((j) => [j.nama, j.siap, j.jumlah_item]), [['Proposal KIR', true, 20], ['Seminar Hasil', false, 0]]);
  await assert.rejects(service.create(body({ jenis_id: baru.id, skor: {} }), guru('a')), /belum memiliki item/);

  const r = { ...clone(rb.data), aspek: [{ kode: 'A', nama: 'Presentasi', indikator: [{ nama: 'Kejelasan', deskriptor: ['a', 'b', 'c', 'd'] }] }], kategori: [{ min: 0, label: 'Selesai', keputusan: '' }] };
  await service.simpanRubrik({ jenis_id: baru.id, data: r }, admin);
  assert.equal(clone((await service.daftarJenis(admin)).data)[1].siap, true);
  const ok = (await service.create(body({ jenis_id: baru.id, skor: { 1: 4 }, status: 'Selesai' }), guru('a'))).data;
  assert.equal(ok.nilai_akhir, 100);
});

/* --------------------------------- migrasi ---------------------------------- */

async function dbDasar() {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE public.roles(name text primary key, description text);
    INSERT INTO public.roles VALUES ('ADMIN'),('GURU'),('SISWA');
    CREATE TABLE public.role_pages(role text, page_id text, sort_order int, UNIQUE(role, page_id));
    CREATE TABLE public.menu_layout(id int primary key, layout jsonb, updated_at timestamptz);
    INSERT INTO public.menu_layout VALUES (1, '{"groups":[{"key":"kesiswaan","pages":["prestasi"]}]}', now());
    CREATE TABLE public.users(id bigint primary key, auth_id uuid, role text, page_overrides json DEFAULT '{}');`);
  return db;
}
const SQL_1 = fs.readFileSync('apps/api/prisma/sql/20261128_kir_penilaian.sql', 'utf8');
const SQL_2 = fs.readFileSync('apps/api/prisma/sql/20261129_kir_jenis.sql', 'utf8');
const SQL_3 = fs.readFileSync('apps/api/prisma/sql/20261130_kir_penguji_per_user.sql', 'utf8');
const SQL_4 = fs.readFileSync('apps/api/prisma/sql/20261201_kir_pendekatan.sql', 'utf8');

test('fresh install: both migrations are idempotent, grant the page and add the menu', async () => {
  const db = await dbDasar();
  try {
    for (const sql of [SQL_1, SQL_2, SQL_3, SQL_4, SQL_1, SQL_2, SQL_3, SQL_4]) await db.exec(sql);
    const pdk = (await db.query('SELECT kode, nama, gabungan FROM public.kir_pendekatan ORDER BY urutan')).rows;
    assert.deepEqual(pdk.map((x) => [x.kode, x.nama, x.gabungan]), [['kuantitatif', 'Kuantitatif', false], ['kualitatif', 'Kualitatif', false], ['rnd', 'R&D', false], ['campuran', 'Campuran', true]]);
    await assert.rejects(db.exec("INSERT INTO public.kir_pendekatan(kode, nama) VALUES ('umum', 'Umum')"));
    await assert.rejects(db.exec("INSERT INTO public.kir_pendekatan(kode, nama) VALUES ('baru', 'r&d')"));
    const roles = (await db.query("SELECT role FROM public.role_pages WHERE page_id='kir' ORDER BY role")).rows.map((r) => r.role);
    assert.deepEqual(roles, ['ADMIN']);
    const layout = (await db.query('SELECT layout FROM public.menu_layout WHERE id=1')).rows[0].layout;
    assert.deepEqual(layout.groups[0].pages, ['prestasi', 'kir']);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.kir_jenis')).rows[0].n, 0);

    const j1 = (await db.query("INSERT INTO public.kir_jenis(nama) VALUES ('Proposal') RETURNING id")).rows[0].id;
    const j2 = (await db.query("INSERT INTO public.kir_jenis(nama) VALUES ('Laporan') RETURNING id")).rows[0].id;
    await assert.rejects(db.exec("INSERT INTO public.kir_jenis(nama) VALUES ('PROPOSAL')"));
    const r1 = (await db.query("INSERT INTO public.kir_rubrik(jenis_id, versi, data, aktif, dibuat_oleh) VALUES ($1, 1, '{}', true, 'x') RETURNING id", [j1])).rows[0].id;
    await db.query("INSERT INTO public.kir_rubrik(jenis_id, versi, data, aktif, dibuat_oleh) VALUES ($1, 1, '{}', true, 'x')", [j2]);
    await assert.rejects(db.query("INSERT INTO public.kir_rubrik(jenis_id, versi, data, aktif, dibuat_oleh) VALUES ($1, 2, '{}', true, 'x')", [j1]));
    await assert.rejects(db.query("INSERT INTO public.kir_rubrik(jenis_id, versi, data, aktif, dibuat_oleh) VALUES ($1, 1, '{}', false, 'x')", [j1]));
    await assert.rejects(db.exec("INSERT INTO public.kir_rubrik(versi, data, aktif, dibuat_oleh) VALUES (9, '{}', false, 'x')"));
    await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','Judul','R&D',80,'a','Guru')", [r1]);
    // Pendekatan kini kode dari kir_pendekatan; validasinya di aplikasi.
    await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','Judul','studi_kasus',80,'a','Guru')", [r1]);

    // Deploy berikutnya menjalankan ulang kedua berkas saat dua jenis sudah punya rubrik aktif.
    await db.exec(SQL_1);
    await db.exec(SQL_2);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.kir_rubrik WHERE aktif')).rows[0].n, 2);
  } finally {
    await db.close();
  }
});

test('upgrade: rubrics created before assessment types move to "Proposal KIR" without losing assessments', async () => {
  const db = await dbDasar();
  try {
    await db.exec(SQL_1);
    const r1 = (await db.query("INSERT INTO public.kir_rubrik(versi, data, aktif, dibuat_oleh) VALUES (1, '{}', false, 'Sistem') RETURNING id")).rows[0].id;
    await db.exec("INSERT INTO public.kir_rubrik(versi, data, aktif, dibuat_oleh) VALUES (2, '{}', true, 'Admin')");
    await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','Judul','R&D',80,'a','Guru')", [r1]);
    await db.exec(SQL_2);
    await db.exec(SQL_2);
    // Di produksi, tabel dari versi awal masih punya CHECK nama pendekatan.
    await db.exec("ALTER TABLE public.kir_penilaian ADD CONSTRAINT kir_penilaian_pendekatan_check CHECK (pendekatan IN ('Kuantitatif','Kualitatif','R&D','Campuran'))");
    await assert.rejects(db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','J','Lain',80,'a','Guru')", [r1]));
    await db.exec(SQL_4);
    await db.exec(SQL_4);
    assert.deepEqual((await db.query('SELECT pendekatan FROM public.kir_penilaian')).rows.map((x) => x.pendekatan), ['rnd']);
    await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','J','studi_kasus',80,'a','Guru')", [r1]);
    await db.exec('DELETE FROM public.kir_penilaian WHERE pendekatan = \'studi_kasus\'');
    const jenis = (await db.query('SELECT id, nama FROM public.kir_jenis')).rows;
    assert.deepEqual(jenis.map((j) => j.nama), ['Proposal KIR']);
    const rubrik = (await db.query('SELECT versi, aktif, jenis_id FROM public.kir_rubrik ORDER BY versi')).rows;
    assert.deepEqual(rubrik.map((r) => [r.versi, r.aktif, r.jenis_id === jenis[0].id]), [[1, false, true], [2, true, true]]);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM public.kir_penilaian')).rows[0].n, 1);

    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    const up = deploy.indexOf('docker compose up -d --no-build --remove-orphans');
    assert(deploy.indexOf('20261128_kir_penilaian.sql') > 0 && deploy.indexOf('20261128_kir_penilaian.sql') < deploy.indexOf('20261129_kir_jenis.sql'));
    assert(deploy.indexOf('20261129_kir_jenis.sql') < up);
  } finally {
    await db.close();
  }
});

test('per-user migration runs once: existing assessors keep access, GURU loses the role grant', async () => {
  const db = await dbDasar();
  try {
    await db.exec(SQL_1);
    await db.exec(SQL_2);
    // Keadaan produksi sebelum perubahan ini: GURU punya akses lewat role.
    await db.exec("INSERT INTO public.role_pages VALUES ('GURU','kir',0)");
    const A = '00000000-0000-4000-8000-00000000000a';
    const B = '00000000-0000-4000-8000-00000000000b';
    await db.query(`INSERT INTO public.users VALUES (1, $1, 'GURU', '{"add":["inventaris"],"remove":["kir"],"pinned":["x"]}'), (2, $2, 'GURU', NULL), (3, NULL, 'GURU', '"rusak"')`, [A, B]);
    const j = (await db.query("INSERT INTO public.kir_jenis(nama) VALUES ('Proposal KIR') RETURNING id")).rows[0].id;
    const r = (await db.query("INSERT INTO public.kir_rubrik(jenis_id, versi, data, aktif, dibuat_oleh) VALUES ($1,1,'{}',true,'x') RETURNING id", [j])).rows[0].id;
    await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','J','R&D',80,$2,'Guru A')", [r, A]);

    await db.exec(SQL_3);
    const ov = (await db.query('SELECT id, page_overrides::jsonb AS o FROM public.users ORDER BY id')).rows;
    assert.deepEqual(ov[0].o, { add: ['inventaris', 'kir'], remove: [], pinned: ['x'] });
    assert.equal(ov[1].o, null);
    assert.equal(ov[2].o, 'rusak');
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.role_pages WHERE page_id='kir' AND role='GURU'")).rows[0].n, 0);

    // Admin sengaja memberi lagi lewat role: deploy berikutnya tidak menimpanya.
    await db.exec("INSERT INTO public.role_pages VALUES ('GURU','kir',0)");
    for (const sql of [SQL_1, SQL_2, SQL_3]) await db.exec(sql);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.role_pages WHERE page_id='kir' AND role='GURU'")).rows[0].n, 1);

    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert(deploy.indexOf('20261129_kir_jenis.sql') < deploy.indexOf('20261130_kir_penguji_per_user.sql'));
    assert(deploy.indexOf('20261130_kir_penguji_per_user.sql') < deploy.indexOf('docker compose up -d --no-build --remove-orphans'));
  } finally {
    await db.close();
  }
});

test('rata-rata beberapa penguji per karya', () => {
  const dasar = { status: 'Selesai', tahun_ajaran: '2026/2027', rubrik: { jenis_id: 'J1' } };
  const rows = [
    { ...dasar, id: 'a', anggota: [{ nisn: '2' }, { nisn: '1' }], nilai_akhir: '80', penilai_id: 'P1', penilai_nama: 'Andi' },
    { ...dasar, id: 'b', anggota: [{ nisn: '1' }, { nisn: '2' }], nilai_akhir: 91, penilai_id: 'P2', penilai_nama: 'Budi' },
    { ...dasar, id: 'c', anggota: [{ nisn: '1' }, { nisn: '2' }], nilai_akhir: 50, penilai_id: 'P3', penilai_nama: 'Cici', status: 'Draf' },
    { ...dasar, id: 'd', anggota: [{ nisn: '3' }], nilai_akhir: 70, penilai_id: 'P1', penilai_nama: 'Andi' },
    { ...dasar, id: 'e', anggota: [{ nisn: '1' }, { nisn: '2' }], nilai_akhir: 70, penilai_id: 'P1', penilai_nama: 'Andi', rubrik: { jenis_id: 'J2' } },
  ];
  const hasil = shared.kirRataPenguji(rows);
  const g = hasil.get(shared.kirKunciKarya(rows[0]));
  assert.equal(g.rata, 85.5);
  assert.equal(g.jumlah, 2);
  assert.deepEqual(g.penguji, ['Andi', 'Budi']);
  assert.equal(hasil.get(shared.kirKunciKarya(rows[3])).jumlah, 1);
  assert.equal(hasil.get(shared.kirKunciKarya(rows[4])).jumlah, 1);
  // Dua penilaian dari penguji yang sama dirata-rata dulu: (80+60)/2=70, lalu (70+91)/2.
  const dobel = shared.kirRataPenguji([...rows.slice(0, 2), { ...rows[0], id: 'f', nilai_akhir: 60 }]);
  assert.equal(dobel.get(shared.kirKunciKarya(rows[0])).rata, 80.5);
});

const KAT4 = [
  { min: 86, label: 'Sangat baik', keputusan: 'a' },
  { min: 71, label: 'Baik', keputusan: 'b' },
  { min: 56, label: 'Cukup', keputusan: 'c' },
  { min: 0, label: 'Perlu perbaikan besar', keputusan: 'd' },
];

test('KKM per tingkat menentukan batas kategori', () => {
  assert.equal(shared.kirTingkat('XI C'), 'XI');
  assert.equal(shared.kirTingkat('X A'), 'X');
  assert.equal(shared.kirTingkat('XII IPA 1'), 'XII');
  assert.equal(shared.kirKkm('X A, X B'), 70);
  assert.equal(shared.kirKkm(['XI C', 'XI D']), 72);
  assert.equal(shared.kirKkm('XII A'), null);
  assert.deepEqual(shared.kirBatasKategori(KAT4, 70).map((k) => k.min), [90, 80, 70, 0]);
  assert.deepEqual(shared.kirBatasKategori(KAT4, 72).map((k) => k.min), [90.67, 81.33, 72, 0]);
  assert.deepEqual(shared.kirBatasKategori(KAT4, null).map((k) => k.min), [86, 71, 56, 0]);
  const kat = (n, kkm) => shared.kirKategori({ kategori: KAT4 }, n, kkm).label;
  assert.equal(kat(69.99, 70), 'Perlu perbaikan besar');
  assert.equal(kat(70, 70), 'Cukup');
  assert.equal(kat(71, 72), 'Perlu perbaikan besar');
  assert.equal(kat(81.25, 72), 'Cukup');
  assert.equal(kat(81.33, 72), 'Baik');
  assert.equal(kat(90.67, 72), 'Sangat baik');
  assert.equal(kat(88.75, 72), 'Baik');
  assert.equal(kat(88.75, null), 'Sangat baik');
});

test('migrasi kategori KKM sama dengan perhitungan aplikasi dan aman diulang', async () => {
  const db = await dbDasar();
  try {
    for (const sql of [SQL_1, SQL_2, SQL_3, SQL_4]) await db.exec(sql);
    const SQL_5 = fs.readFileSync('apps/api/prisma/sql/20261202_kir_kategori_kkm.sql', 'utf8');
    const j = (await db.query("INSERT INTO public.kir_jenis(nama) VALUES ('Proposal') RETURNING id")).rows[0].id;
    const r = (await db.query("INSERT INTO public.kir_rubrik(jenis_id, versi, data, aktif, dibuat_oleh) VALUES ($1, 1, $2, true, 'x') RETURNING id", [j, JSON.stringify({ kategori: KAT4 })])).rows[0].id;
    const kasus = [['X A', 69.99], ['X A', 70], ['X B', 90], ['XI C', 71], ['XI C, XI D', 81.25], ['XI D', 81.33], ['XI D', 90.67], ['XI C', 88.75], ['XII A', 88.75], ['XII A', 60]];
    for (const [kelas, nilai] of kasus)
      await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, nilai_akhir, kategori, penilai_id, penilai_nama, updated_at) VALUES ($1,$2,'J','rnd',80,$3,'lama','a','G','2026-01-01')", [r, kelas, nilai]);
    await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'X A','Draf','rnd',80,'a','G')", [r]);
    await db.exec(SQL_5);
    await db.exec(SQL_5);
    const rows = (await db.query("SELECT kelas, nilai_akhir::float AS n, kategori, (updated_at = '2026-01-01'::timestamptz) AS tetap FROM public.kir_penilaian WHERE nilai_akhir IS NOT NULL ORDER BY created_at, ctid")).rows;
    for (const row of rows) {
      assert.equal(row.kategori, shared.kirKategori({ kategori: KAT4 }, row.n, shared.kirKkm(row.kelas)).label, `${row.kelas} ${row.n}`);
      assert.equal(row.tetap, true);
    }
    assert.equal((await db.query("SELECT kategori FROM public.kir_penilaian WHERE judul='Draf'")).rows[0].kategori, null);
    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert(deploy.indexOf('20261201_kir_pendekatan.sql') < deploy.indexOf('20261202_kir_kategori_kkm.sql'));
    assert(deploy.indexOf('20261202_kir_kategori_kkm.sql') < deploy.indexOf('docker compose up -d --no-build --remove-orphans'));
  } finally {
    await db.close();
  }
});

test('Pembimbing KIR setara admin di halaman KIR', async () => {
  assert.equal(shared.kirPengelola({ roles: ['PEMBIMBING_KIR'] }), true);
  assert.equal(shared.kirPengelola({ role: 'GURU, pembimbing_kir' }), true);
  assert.equal(shared.kirPengelola({ roles: ['GURU'] }), false);
  const { service, proposal, body } = await siap();
  const pembimbing = { authId: 'pb', nama: 'Pembimbing', roles: ['GURU', 'PEMBIMBING_KIR'] };
  const dibuat = (await service.create(body(), guru('a'))).data;
  assert.equal((await service.list({}, pembimbing)).data.length, 1);
  await service.detail(dibuat.id, pembimbing);
  await service.update(dibuat.id, body({ judul: 'Diubah pembimbing' }), pembimbing);
  const jenis = (await service.buatJenis({ nama: 'Laporan Akhir', salin_dari: proposal.id }, pembimbing)).data;
  assert.equal(jenis.nama, 'Laporan Akhir');
  await service.remove(dibuat.id, pembimbing);
  await assert.rejects(service.buatJenis({ nama: 'Lain' }, guru('a')), Forbidden);
});

test('migrasi role Pembimbing KIR: role & akses halaman dibuat sekali', async () => {
  const db = await dbDasar();
  try {
    const SQL_6 = fs.readFileSync('apps/api/prisma/sql/20261203_kir_pembimbing.sql', 'utf8');
    await db.exec(SQL_1);
    await db.exec(SQL_6);
    await db.exec(SQL_6);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.roles WHERE name='PEMBIMBING_KIR'")).rows[0].n, 1);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.role_pages WHERE role='PEMBIMBING_KIR' AND page_id='kir'")).rows[0].n, 1);
    // Admin mencabut akses lewat pengaturan role: deploy berikutnya tidak memberikannya lagi.
    await db.exec("DELETE FROM public.role_pages WHERE role='PEMBIMBING_KIR'");
    await db.exec(SQL_6);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM public.role_pages WHERE role='PEMBIMBING_KIR'")).rows[0].n, 0);
    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert(deploy.indexOf('20261128_kir_penilaian.sql') < deploy.indexOf('20261203_kir_pembimbing.sql'));
    assert(deploy.indexOf('20261203_kir_pembimbing.sql') < deploy.indexOf('docker compose up -d --no-build --remove-orphans'));
  } finally {
    await db.close();
  }
});
