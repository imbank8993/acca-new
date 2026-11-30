const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const { PGlite } = require('@electric-sql/pglite');

const MIGRASI = 'apps/api/prisma/sql/20261204_ruang_suara.sql';
const MIGRASI_KATA = 'apps/api/prisma/sql/20261205_ruang_suara_batas_kata.sql';
const MIGRASI_SAYA = 'apps/api/prisma/sql/20261206_ruang_suara_topik_saya.sql';
const MIGRASI_SEMAT = 'apps/api/prisma/sql/20261207_ruang_suara_semat.sql';

function muat(file, requireFn) {
  const box = { exports: {} };
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, experimentalDecorators: true },
  }).outputText;
  vm.runInNewContext(js, { module: box, exports: box.exports, require: requireFn, process, Buffer });
  return box.exports;
}

class HttpErr extends Error {
  constructor(message, status) { super(typeof message === 'string' ? message : 'err'); this.status = status; }
}
const exc = (status) => class extends HttpErr { constructor(m) { super(m, status); } };
const nest = {
  Injectable: () => (x) => x,
  BadRequestException: exc(400), ForbiddenException: exc(403), NotFoundException: exc(404),
  ServiceUnavailableException: exc(503), HttpException: HttpErr, HttpStatus: { TOO_MANY_REQUESTS: 429 },
};
const alias = muat('apps/api/src/ruang-suara/ruang-suara.alias.ts', () => ({}));
const mod = muat('apps/api/src/ruang-suara/ruang-suara.service.ts', (n) => {
  if (n === '@nestjs/common') return nest;
  if (n === 'node:crypto') return require('node:crypto');
  if (n === './ruang-suara.alias') return alias;
  if (n === '../access/access.service') return { AccessService: class {}, can: (u, k) => (u.caps || []).includes(k) };
  return {};
});

function prismaDari(db) {
  const wrap = (c) => ({ $queryRawUnsafe: async (sql, ...p) => (await c.query(sql, p)).rows });
  return { ...wrap(db), $transaction: (fn) => db.transaction((tx) => fn(wrap(tx))) };
}

async function siapkan({ halaman = ['ruang-suara'] } = {}) {
  process.env.RUANG_SUARA_SECRET = 'rahasia-uji-yang-panjangnya-lebih-dari-32-karakter';
  const db = new PGlite();
  await db.exec(fs.readFileSync(MIGRASI, 'utf8'));
  await db.exec(fs.readFileSync(MIGRASI_KATA, 'utf8'));
  await db.exec(fs.readFileSync(MIGRASI_SAYA, 'utf8'));
  await db.exec(fs.readFileSync(MIGRASI_SEMAT, 'utf8'));
  const access = { resolveUserAccess: async () => ({ pageIds: halaman }) };
  const service = new mod.RuangSuaraService(prismaDari(db), access);
  return { db, service };
}
const U = (id, extra = {}) => ({ id: BigInt(id), role: 'GURU', roles: ['GURU'], caps: [], ...extra });

test('migrasi idempoten, tanpa kolom user_id di tabel mana pun', async () => {
  const db = new PGlite();
  try {
    const sql = fs.readFileSync(MIGRASI, 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const { rows } = await db.query(
      `SELECT table_name, column_name FROM information_schema.columns WHERE table_name LIKE 'ruang_suara_%'`);
    assert.equal(new Set(rows.map((r) => r.table_name)).size, 5);
    assert.ok(!rows.some((r) => /user/i.test(r.column_name)), 'tidak boleh ada kolom identitas user');
  } finally { await db.close(); }
});

test('alias: berbeda antar peserta dalam satu topik, dan berbeda antar topik untuk nomor yang sama', () => {
  const nama = new Set();
  for (let n = 0; n < 1000; n++) nama.add(alias.aliasPeserta('42', n).nama);
  assert.equal(nama.size, 1000);
  const beda = ['1', '2', '3', '4', '5'].map((t) => alias.aliasPeserta(t, 1).nama);
  assert.ok(new Set(beda).size > 1);
});

test('anonim per topik: satu user konsisten di satu topik, kunci berbeda di topik lain', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1), b = U(2);
    const t1 = await service.buatTopik(a, { isi: 'Topik pertama' });
    const t2 = await service.buatTopik(b, { isi: 'Topik kedua' });
    assert.equal(t1.milik_saya, true);
    assert.ok(!('user_id' in t1));

    const kb1 = await service.buatKomentar(b, t1.id, { isi: 'komentar b' });
    const kb2 = await service.buatKomentar(b, t1.id, { isi: 'komentar b lagi' });
    const ka = await service.buatKomentar(a, t1.id, { isi: 'balasan penulis' });
    assert.equal(kb1.alias.nama, kb2.alias.nama, 'alias sama di topik yang sama');
    assert.notEqual(kb1.alias.nama, ka.alias.nama);
    assert.equal(ka.penulis_topik, true);
    assert.equal(kb1.penulis_topik, false);

    const kunci = (await db.query(`SELECT encode(kunci,'hex') k FROM ruang_suara_peserta`)).rows.map((r) => r.k);
    assert.equal(new Set(kunci).size, kunci.length, 'kunci user b di t1 dan t2 berbeda');
    assert.equal(service.kunci(t1.id, b) === service.kunci(t2.id, b), false);

    // dari sudut pandang a, komentar b bukan miliknya
    const lihatA = await service.daftarKomentar(a, t1.id, {});
    assert.deepEqual(lihatA.data.map((k) => k.milik_saya), [false, false, true]);
    const topik = (await db.query(`SELECT jumlah_komentar, jumlah_peserta FROM ruang_suara_topik WHERE id=$1`, [t1.id])).rows[0];
    assert.equal(topik.jumlah_komentar, 3);
    assert.equal(topik.jumlah_peserta, 2);
  } finally { await db.close(); }
});

test('balasan, suka ganda ditolak, hapus komentar menjaga utas & penghitung', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1), b = U(2), c = U(3);
    const t = await service.buatTopik(a, { isi: 'Apa pendapat kalian?' });
    const induk = await service.buatKomentar(b, t.id, { isi: 'induk' });
    await service.buatKomentar(c, t.id, { isi: 'balas 1', induk_id: induk.id });
    await service.buatKomentar(a, t.id, { isi: 'balas 2', induk_id: induk.id });
    await service.buatKomentar(c, t.id, { isi: 'balas 3', induk_id: induk.id });
    await assert.rejects(service.buatKomentar(c, t.id, { isi: 'x', induk_id: '999' }));

    const r1 = await service.setSukaTopik(b, t.id, true);
    const r2 = await service.setSukaTopik(b, t.id, true);
    assert.equal(r1.jumlah_suka, 1);
    assert.equal(r2.jumlah_suka, 1);
    await service.setSukaKomentar(a, induk.id, true);

    let daftar = await service.daftarKomentar(b, t.id, {});
    assert.equal(daftar.data.length, 1);
    assert.equal(daftar.data[0].jumlah_balasan, 3);
    assert.equal(daftar.data[0].balasan.length, 2, 'pratinjau 2 balasan');
    assert.equal((await service.daftarBalasan(b, induk.id, {})).data.length, 3);
    const feed = await service.daftarTopik(b, {});
    assert.equal(feed.data[0].sudah_suka, true);
    assert.equal(feed.data[0].jumlah_komentar, 4);

    await assert.rejects(service.hapusKomentar(c, induk.id), /penulis/);
    await service.hapusKomentar(b, induk.id);
    daftar = await service.daftarKomentar(a, t.id, {});
    assert.equal(daftar.data[0].status, 'dihapus');
    assert.equal(daftar.data[0].isi, null);
    assert.equal(daftar.data[0].alias, null);
    const asli = (await db.query(`SELECT isi FROM ruang_suara_komentar WHERE id=$1`, [induk.id])).rows[0].isi;
    assert.equal(asli, '[dihapus]', 'teks asli benar-benar ditimpa');
    assert.equal((await service.detailTopik(a, t.id)).jumlah_komentar, 3);
  } finally { await db.close(); }
});

test('laporan: 5 pelapor menyembunyikan, moderator memulihkan, pelapor ganda & lapor diri ditolak', async () => {
  const { db, service } = await siapkan();
  try {
    const penulis = U(1);
    const t = await service.buatTopik(penulis, { isi: 'Isi bermasalah' });
    await assert.rejects(service.lapor(penulis, { topik_id: t.id, alasan: 'spam' }));
    await assert.rejects(service.lapor(U(2), { topik_id: t.id, alasan: 'ngawur' }));
    const r = await service.lapor(U(2), { topik_id: t.id, alasan: 'kasar' });
    assert.equal(r.baru, true);
    assert.equal((await service.lapor(U(2), { topik_id: t.id, alasan: 'kasar' })).baru, false);
    for (const id of [3, 4, 5]) await service.lapor(U(id), { topik_id: t.id, alasan: 'spam' });
    const terakhir = await service.lapor(U(6), { topik_id: t.id, alasan: 'spam' });
    assert.equal(terakhir.disembunyikan, true);
    assert.equal((await service.daftarTopik(U(7), {})).data.length, 0);
    await assert.rejects(service.detailTopik(U(7), t.id), /tidak ditemukan/);

    await assert.rejects(service.antreanModerasi(U(7)), /izin/);
    const mod = U(9, { caps: ['ruang_suara.moderasi'] });
    const antrean = await service.antreanModerasi(mod);
    assert.equal(antrean.topik.length, 1);
    assert.equal(antrean.topik[0].jumlah_laporan, 5);
    assert.ok(!JSON.stringify(antrean).includes('kunci'));
    await service.putuskan(mod, 'topik', t.id, { status: 'tampil' });
    assert.equal((await service.daftarTopik(U(7), {})).data.length, 1);
    assert.equal((await service.antreanModerasi(mod)).topik.length, 0);
  } finally { await db.close(); }
});

test('akses: tanpa halaman ruang-suara ditolak; tanpa secret layanan menolak', async () => {
  const { db, service } = await siapkan({ halaman: [] });
  try {
    await assert.rejects(service.daftarTopik(U(1), {}), /akses/);
    process.env.RUANG_SUARA_SECRET = '';
    await assert.rejects(Promise.resolve().then(() => service.kunci('1', U(1))), /dikonfigurasi/);
  } finally { await db.close(); }
});

test('pagination keyset beranda & hapus topik membersihkan seluruh datanya', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1);
    let last;
    for (let i = 0; i < 5; i++) last = await service.buatTopik(U(100 + i), { isi: `topik ${i}` });
    for (let i = 0; i < 20; i++) await db.query(`INSERT INTO ruang_suara_topik (isi) VALUES ('isi ${i}')`);
    const hal1 = await service.daftarTopik(a, {});
    assert.equal(hal1.data.length, 20);
    const hal2 = await service.daftarTopik(a, { cursor: hal1.cursor });
    assert.equal(hal2.data.length, 5);
    assert.equal(hal2.cursor, null);
    const aktif = await service.daftarTopik(a, { urut: 'aktif' });
    const aktif2 = await service.daftarTopik(a, { urut: 'aktif', cursor: aktif.cursor });
    assert.equal(aktif.data.length + aktif2.data.length, 25);

    await service.buatKomentar(a, last.id, { isi: 'hai' });
    await service.setSukaTopik(a, last.id, true);
    await assert.rejects(service.hapusTopik(a, last.id), /penulis/);
    await service.hapusTopik(U(104), last.id);
    for (const tabel of ['peserta', 'komentar', 'suka']) {
      const n = (await db.query(`SELECT COUNT(*)::int n FROM ruang_suara_${tabel} WHERE topik_id=$1`, [last.id])).rows[0].n;
      assert.equal(n, 0, tabel);
    }
  } finally { await db.close(); }
});

test('migrasi terdaftar di deploy sebelum aplikasi dijalankan ulang', () => {
  const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
  const i = deploy.indexOf('20261204_ruang_suara.sql');
  assert.ok(i > 0);
  assert.ok(i < deploy.indexOf('docker compose up -d --no-build --remove-orphans'));
});

test('batas 250 kata berlaku untuk topik dan komentar; komentar panjang muat di kolom', async () => {
  const { db, service } = await siapkan();
  try {
    const kata = (n, w = 'belajar') => Array.from({ length: n }, () => w).join(' ');
    const t = await service.buatTopik(U(1), { isi: kata(250) });
    await assert.rejects(service.buatTopik(U(1), { isi: kata(251) }), /250 kata/);
    const k = await service.buatKomentar(U(2), t.id, { isi: kata(150, 'pembelajaran') });
    assert.ok(k.isi.length > 1000, 'komentar >1000 karakter tersimpan');
    await assert.rejects(service.buatKomentar(U(2), t.id, { isi: kata(251) }), /250 kata/);
    await assert.rejects(service.ubahKomentar(U(2), k.id, { isi: kata(251) }), /250 kata/);
    const sql = fs.readFileSync(MIGRASI_KATA, 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert.ok(deploy.indexOf('20261204_ruang_suara.sql') < deploy.indexOf('20261205_ruang_suara_batas_kata.sql'));
  } finally { await db.close(); }
});

test('Topik Saya: hanya topik milik pemanggil, berhalaman, termasuk yang disembunyikan', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1), b = U(2);
    const milikA = [];
    for (let i = 0; i < 25; i++) {
      milikA.push((await service.buatTopik(U(1), { isi: `A ${i}` })).id);
      service.jejakLaju.clear();
      await service.buatTopik(b, { isi: `B ${i}` });
      service.jejakLaju.clear();
    }
    // A berkomentar di topik B: tidak boleh membuat topik B masuk Topik Saya milik A
    const feed = await service.daftarTopik(a, {});
    await service.buatKomentar(a, feed.data.find((t) => t.isi.startsWith('B')).id, { isi: 'hai' });

    const hal1 = await service.daftarTopik(a, { urut: 'saya' });
    assert.equal(hal1.data.length, 20);
    assert.ok(hal1.data.every((t) => t.isi.startsWith('A ') && t.milik_saya));
    const hal2 = await service.daftarTopik(a, { urut: 'saya', cursor: hal1.cursor });
    assert.equal(hal2.data.length, 5);
    assert.equal(hal2.cursor, null);
    assert.deepEqual([...hal1.data, ...hal2.data].map((t) => t.id).sort(), [...milikA].sort());

    await db.query(`UPDATE ruang_suara_topik SET status = 'disembunyikan' WHERE id = $1`, [milikA[24]]);
    const lagi = await service.daftarTopik(a, { urut: 'saya' });
    assert.equal(lagi.data[0].status, 'disembunyikan');
    assert.equal((await service.daftarTopik(U(3), { urut: 'saya' })).data.length, 0);
    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert.ok(deploy.indexOf('20261205_ruang_suara_batas_kata.sql') < deploy.indexOf('20261206_ruang_suara_topik_saya.sql'));
  } finally { await db.close(); }
});

test('semat pribadi: tab Disematkan hanya milik pemanggil, tanpa user_id, ikut terhapus bersama topik', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1), b = U(2);
    const t1 = await service.buatTopik(U(5), { isi: 'satu' });
    const t2 = await service.buatTopik(U(6), { isi: 'dua' });
    const t3 = await service.buatTopik(a, { isi: 'tiga milik A' });
    await service.setSemat(a, t1.id, true);
    await service.setSemat(a, t1.id, true); // idempoten
    await service.setSemat(a, t3.id, true);
    await service.setSemat(b, t2.id, true);

    const semA = await service.daftarTopik(a, { urut: 'semat' });
    assert.deepEqual(semA.data.map((t) => t.isi), ['tiga milik A', 'satu']);
    assert.ok(semA.data.every((t) => t.disematkan));
    assert.deepEqual((await service.daftarTopik(b, { urut: 'semat' })).data.map((t) => t.isi), ['dua']);
    const feedA = await service.daftarTopik(a, {});
    assert.equal(feedA.data.find((t) => t.id === t2.id).disematkan, false);

    await service.setSemat(a, t1.id, false);
    assert.deepEqual((await service.daftarTopik(a, { urut: 'semat' })).data.map((t) => t.isi), ['tiga milik A']);

    const kolom = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'ruang_suara_semat'`)).rows;
    assert.ok(!kolom.some((r) => /user/i.test(r.column_name)));
    await service.hapusTopik(a, t3.id);
    assert.equal((await db.query(`SELECT COUNT(*)::int n FROM ruang_suara_semat WHERE topik_id = $1`, [t3.id])).rows[0].n, 0);
    await assert.rejects(service.setSemat(a, '99999', true), /tidak ditemukan/);
    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert.ok(deploy.indexOf('20261206_ruang_suara_topik_saya.sql') < deploy.indexOf('20261207_ruang_suara_semat.sql'));
  } finally { await db.close(); }
});

test('Topik Populer: urut komentar + suka, hanya 30 hari terakhir, maksimal 5, tanpa topik sepi', async () => {
  const { db, service } = await siapkan();
  try {
    const t = [];
    for (let i = 0; i < 7; i++) { t.push(await service.buatTopik(U(100 + i), { isi: `topik ${i}` })); service.jejakLaju.clear(); }
    const skor = [0, 3, 8, 1, 5, 2, 9];
    for (let i = 0; i < 7; i++) {
      await db.query(`UPDATE ruang_suara_topik SET jumlah_komentar = $2, jumlah_suka = $3 WHERE id = $1`, [t[i].id, Math.ceil(skor[i] / 2), Math.floor(skor[i] / 2)]);
    }
    await db.query(`UPDATE ruang_suara_topik SET created_at = NOW() - INTERVAL '40 days' WHERE id = $1`, [t[6].id]);
    const r = await service.daftarTopik(U(1), { urut: 'populer' });
    assert.deepEqual(r.data.map((x) => x.isi), ['topik 2', 'topik 4', 'topik 1', 'topik 5', 'topik 3']);
    assert.equal(r.cursor, null);
  } finally { await db.close(); }
});
