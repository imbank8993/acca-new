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

function fakePrisma() {
  const rubrik = [];
  const rows = [];
  let seq = 0;
  const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  const p = {
    rubrik,
    rows,
    $executeRaw: async () => 1,
    master_tahun_ajaran: { findFirst: async () => ({ tahun_ajaran: '2026/2027', semester: 'Ganjil' }) },
    siswa_kelas: { findMany: async ({ where }) => (where?.nisn?.in || []).filter((n) => n !== 'X').map((nisn) => ({ nisn })) },
    kir_rubrik: {
      findFirst: async ({ where, orderBy } = {}) => {
        let list = rubrik.filter((r) => !where || where.aktif === undefined || r.aktif === where.aktif);
        if (orderBy?.versi === 'desc') list = [...list].sort((a, b) => b.versi - a.versi);
        return list[0] || null;
      },
      findUnique: async ({ where }) => rubrik.find((r) => r.id === where.id) || null,
      findMany: async () => [...rubrik].sort((a, b) => b.versi - a.versi).map((r) => ({ ...r, _count: { penilaian: rows.filter((x) => x.rubrik_id === r.id).length } })),
      create: async ({ data }) => { const r = { id: id(), created_at: new Date(), ...data }; rubrik.push(r); return r; },
      updateMany: async ({ where, data }) => { let c = 0; for (const r of rubrik) if (r.aktif === where.aktif) { Object.assign(r, data); c++; } return { count: c }; },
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
const body = (extra = {}) => ({ kelas: 'XI A', judul: 'Pengaruh X terhadap Y', pendekatan: 'Kuantitatif', anggota: [{ nisn: '1', nama: 'Ani' }], skor: full(3), ...extra });

test('first use seeds the built-in rubric as version 1 and stores server-computed grades', async () => {
  const prisma = fakePrisma();
  const service = new KirService(prisma);
  const created = (await service.create(body({ status: 'Selesai', total: 999, nilai_akhir: 100 }), guru('a'))).data;
  assert.equal(prisma.rubrik.length, 1);
  assert.equal(prisma.rubrik[0].versi, 1);
  assert.equal(created.rubrik_id, prisma.rubrik[0].id);
  assert.equal(created.total, 60);
  assert.equal(created.skor_maks, 80);
  assert.equal(created.nilai_akhir, 75);
  assert.deepEqual(created.subtotal, { A: 36, B: 12, C: 12 });
  assert.equal(created.status, 'Selesai');
  assert.equal(created.tahun_ajaran, '2026/2027');
  assert.equal(created.skor_campuran, 'DbNull');
});

test('assessments are isolated per assessor', async () => {
  const service = new KirService(fakePrisma());
  const created = (await service.create(body(), guru('a'))).data;
  assert.equal((await service.list({}, guru('b'))).data.length, 0);
  assert.equal((await service.list({}, admin)).data.length, 1);
  await assert.rejects(service.detail(created.id, guru('b')), Forbidden);
  await assert.rejects(service.update(created.id, body(), guru('b')), Forbidden);
  await assert.rejects(service.remove(created.id, guru('b')), Forbidden);
  await assert.rejects(service.detail('bukan-uuid', guru('a')), BadRequest);
});

test('only admins edit the rubric; new versions apply to new assessments while old ones keep theirs', async () => {
  const prisma = fakePrisma();
  const service = new KirService(prisma);
  const lama = (await service.create(body(), guru('a'))).data;

  const baru = clone(RUBRIK_BAWAAN);
  baru.aspek[2].indikator.push({ nama: 'Etika penelitian', deskriptor: ['a', 'b', 'c', 'd'] });
  await assert.rejects(service.simpanRubrik({ data: baru }, guru('a')), Forbidden);
  await assert.rejects(service.simpanRubrik({ data: { ...baru, aspek: [] } }, admin), BadRequest);
  const v2 = (await service.simpanRubrik({ data: baru, catatan: 'Tambah etika' }, admin)).data;
  assert.equal(v2.versi, 2);
  assert.equal(v2.aktif, true);
  assert.equal(prisma.rubrik.filter((r) => r.aktif).length, 1);

  // Penilaian baru memakai versi 2 (21 indikator).
  await assert.rejects(service.create(body({ status: 'Selesai' }), guru('a')), /21 indikator/);
  const baruRow = (await service.create(body({ skor: full(4, 21), status: 'Selesai' }), guru('a'))).data;
  assert.equal(baruRow.rubrik_id, v2.id);
  assert.equal(baruRow.skor_maks, 84);
  assert.equal(baruRow.nilai_akhir, 100);

  // Penilaian lama tetap di versi 1 saat diedit.
  await service.update(lama.id, body({ skor: full(4) }), guru('a'));
  assert.equal(prisma.rows.find((r) => r.id === lama.id).rubrik_id, prisma.rubrik[0].id);
  assert.equal(prisma.rows.find((r) => r.id === lama.id).skor_maks, 80);
  // …kecuali dipindah eksplisit ke rubrik aktif.
  await service.update(lama.id, body({ skor: full(3, 21), pakai_rubrik_aktif: true }), guru('a'));
  assert.equal(prisma.rows.find((r) => r.id === lama.id).rubrik_id, v2.id);

  // Aktifkan kembali versi 1 dan kembalikan ke bawaan.
  await assert.rejects(service.aktifkanRubrik(prisma.rubrik[0].id, guru('a')), Forbidden);
  await service.aktifkanRubrik(prisma.rubrik[0].id, admin);
  assert.equal((await service.rubrik()).data.versi, 1);
  const v3 = (await service.simpanRubrik({ reset: true }, admin)).data;
  assert.equal(v3.versi, 3);
  assert.equal(v3.catatan, 'Dikembalikan ke rubrik bawaan');
  const riwayat = (await service.riwayatRubrik()).data;
  assert.deepEqual(riwayat.map((r) => [r.versi, r.aktif, r.jumlah_penilaian]), [[3, true, 0], [2, false, 2], [1, false, 0]]);
});

test('service validates completeness, members and identity fields', async () => {
  const service = new KirService(fakePrisma());
  await assert.rejects(service.create(body({ status: 'Selesai', skor: { 1: 4 } }), guru('a')), /20 indikator/);
  await service.create(body({ status: 'Draf', skor: { 1: 4 } }), guru('a'));
  await assert.rejects(service.create(body({ anggota: [] }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ anggota: [{ nisn: '1', nama: 'A' }, { nisn: '1', nama: 'A' }] }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ anggota: [{ nisn: 'X', nama: 'Fiktif' }] }), guru('a')), /tidak terdaftar/);
  await assert.rejects(service.create(body({ pendekatan: 'Lainnya' }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ skor: { 1: 7 } }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ judul: '' }), guru('a')), BadRequest);
  await assert.rejects(service.create(body({ tanggal_penilaian: '28-11-2026' }), guru('a')), BadRequest);
  await assert.rejects(service.create(body(), { roles: ['GURU'] }), Forbidden);
});

test('deployment migration is idempotent, keeps one active rubric, grants the page and adds the menu', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE public.roles(name text primary key);
      INSERT INTO public.roles VALUES ('ADMIN'),('GURU'),('SISWA');
      CREATE TABLE public.role_pages(role text, page_id text, sort_order int, UNIQUE(role, page_id));
      CREATE TABLE public.menu_layout(id int primary key, layout jsonb, updated_at timestamptz);
      INSERT INTO public.menu_layout VALUES (1, '{"groups":[{"key":"kesiswaan","pages":["prestasi"]}]}', now());`);
    const sql = fs.readFileSync('apps/api/prisma/sql/20261128_kir_penilaian.sql', 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const roles = (await db.query("SELECT role FROM public.role_pages WHERE page_id='kir' ORDER BY role")).rows.map((r) => r.role);
    assert.deepEqual(roles, ['ADMIN', 'GURU']);
    const layout = (await db.query('SELECT layout FROM public.menu_layout WHERE id=1')).rows[0].layout;
    assert.deepEqual(layout.groups[0].pages, ['prestasi', 'kir']);

    const rid = (await db.query("INSERT INTO public.kir_rubrik(versi, data, aktif, dibuat_oleh) VALUES (1, '{}', true, 'x') RETURNING id")).rows[0].id;
    await assert.rejects(db.exec("INSERT INTO public.kir_rubrik(versi, data, aktif, dibuat_oleh) VALUES (2, '{}', true, 'x')"));
    await db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','Judul','R&D',80,'a','Guru')", [rid]);
    await assert.rejects(db.query("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES ($1,'XI A','Judul','Lain',80,'a','Guru')", [rid]));
    await assert.rejects(db.exec("INSERT INTO public.kir_penilaian(rubrik_id, kelas, judul, pendekatan, skor_maks, penilai_id, penilai_nama) VALUES (gen_random_uuid(),'XI A','Judul','R&D',80,'a','Guru')"));

    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert(deploy.indexOf('20261128_kir_penilaian.sql') > 0);
    assert(deploy.indexOf('20261128_kir_penilaian.sql') < deploy.indexOf('docker compose up -d --no-build --remove-orphans'));
  } finally {
    await db.close();
  }
});
