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
  assert.equal(kirHitung(RUBRIK_BAWAAN, 'Campuran', full(4), { 8: { kuantitatif: 4 } }).lengkap, false);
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
    ubah((r) => { r.level = ['a', 'b', 'c']; }),
    ubah((r) => { r.kategori = [{ min: 50, label: 'X', keputusan: '' }]; }),
    ubah((r) => { r.kategori.push({ min: 86, label: 'Dobel', keputusan: '' }); }),
    ubah((r) => { r.aspek[0].indikator[8].varian = { rnd: ['a', 'b', 'c', 'd'] }; }), // tidak ada deskriptor kuantitatif/kualitatif
    ubah((r) => { r.aspek[0].indikator[8].varian.lain = ['a', 'b', 'c', 'd']; }),
    'bukan objek',
  ];
  for (const r of bad) assert.throws(() => kirValidasiRubrik(r), shared.KirRubrikError);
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
          .map((j) => ({ ...j, rubrik: rubrik.filter((r) => r.jenis_id === j.id && r.aktif).map(({ id: rid, versi }) => ({ id: rid, versi })) })),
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
  assert.equal(v3.catatan, 'Dikembalikan ke rubrik bawaan');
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

/* --------------------------------- migrasi ---------------------------------- */

async function dbDasar() {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE public.roles(name text primary key);
    INSERT INTO public.roles VALUES ('ADMIN'),('GURU'),('SISWA');
    CREATE TABLE public.role_pages(role text, page_id text, sort_order int, UNIQUE(role, page_id));
    CREATE TABLE public.menu_layout(id int primary key, layout jsonb, updated_at timestamptz);
    INSERT INTO public.menu_layout VALUES (1, '{"groups":[{"key":"kesiswaan","pages":["prestasi"]}]}', now());`);
  return db;
}
const SQL_1 = fs.readFileSync('apps/api/prisma/sql/20261128_kir_penilaian.sql', 'utf8');
const SQL_2 = fs.readFileSync('apps/api/prisma/sql/20261129_kir_jenis.sql', 'utf8');

test('fresh install: both migrations are idempotent, grant the page and add the menu', async () => {
  const db = await dbDasar();
  try {
    for (const sql of [SQL_1, SQL_2, SQL_1, SQL_2]) await db.exec(sql);
    const roles = (await db.query("SELECT role FROM public.role_pages WHERE page_id='kir' ORDER BY role")).rows.map((r) => r.role);
    assert.deepEqual(roles, ['ADMIN', 'GURU']);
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
    await assert.rejects(db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','Judul','Lain',80,'a','Guru')", [r1]));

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
