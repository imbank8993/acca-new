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
const MIGRASI_JUMLAH_SEMAT = 'apps/api/prisma/sql/20261208_ruang_suara_jumlah_semat.sql';
const MIGRASI_TERSEMBUNYI = 'apps/api/prisma/sql/20261209_ruang_suara_indeks_tersembunyi.sql';
const MIGRASI_NOTIF = 'apps/api/prisma/sql/20261210_ruang_suara_notifikasi.sql';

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
  await db.exec(fs.readFileSync(MIGRASI_JUMLAH_SEMAT, 'utf8'));
  await db.exec(fs.readFileSync(MIGRASI_TERSEMBUNYI, 'utf8'));
  await db.exec(fs.readFileSync(MIGRASI_NOTIF, 'utf8'));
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

test('pagination bernomor, pencarian & hapus topik membersihkan seluruh datanya', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1);
    let last;
    for (let i = 0; i < 5; i++) last = await service.buatTopik(U(100 + i), { isi: `topik ${i}` });
    for (let i = 0; i < 20; i++) await db.query(`INSERT INTO ruang_suara_topik (isi) VALUES ('isi ${i}')`);
    const hal1 = await service.daftarTopik(a, {});
    assert.equal(hal1.data.length, 20);
    assert.equal(hal1.total, 25);
    const hal2 = await service.daftarTopik(a, { halaman: '2' });
    assert.equal(hal2.data.length, 5);
    assert.equal(hal2.halaman, 2);
    const aktif = await service.daftarTopik(a, { urut: 'aktif' });
    const aktif2 = await service.daftarTopik(a, { urut: 'aktif', halaman: 2 });
    assert.equal(new Set([...aktif.data, ...aktif2.data].map((t) => t.id)).size, 25);
    assert.equal((await service.daftarTopik(a, { halaman: 'x' })).halaman, 1);

    // Pencarian: tidak peka huruf besar, wildcard % _ diperlakukan sebagai teks biasa
    await db.query(`INSERT INTO ruang_suara_topik (isi) VALUES ('Diskon 50% kantin'), ('nilai_akhir')`);
    assert.deepEqual((await service.daftarTopik(a, { q: 'TOPIK' })).data.map((t) => t.isi).sort(),
      ['topik 0', 'topik 1', 'topik 2', 'topik 3', 'topik 4']);
    assert.equal((await service.daftarTopik(a, { q: 'TOPIK' })).total, 5);
    assert.deepEqual((await service.daftarTopik(a, { q: '50%' })).data.map((t) => t.isi), ['Diskon 50% kantin']);
    assert.deepEqual((await service.daftarTopik(a, { q: '_' })).data.map((t) => t.isi), ['nilai_akhir']);
    assert.equal((await service.daftarTopik(a, { q: 'tidak-ada-yang-cocok' })).total, 0);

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
    assert.equal(hal1.total, 25);
    const hal2 = await service.daftarTopik(a, { urut: 'saya', halaman: 2 });
    assert.equal(hal2.data.length, 5);
    assert.deepEqual((await service.daftarTopik(a, { urut: 'saya', q: 'A 1' })).data.map((t) => t.isi).sort(),
      ['A 1', 'A 10', 'A 11', 'A 12', 'A 13', 'A 14', 'A 15', 'A 16', 'A 17', 'A 18', 'A 19']);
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
    assert.equal(r.total, 5);
  } finally { await db.close(); }
});

test('jumlah semat per topik & angka tab Topik Saya / Disematkan', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1), b = U(2);
    const t1 = await service.buatTopik(a, { isi: 'punya A' }); service.jejakLaju.clear();
    const t2 = await service.buatTopik(b, { isi: 'punya B' }); service.jejakLaju.clear();
    await service.buatTopik(a, { isi: 'punya A juga' }); service.jejakLaju.clear();
    assert.equal((await service.setSemat(a, t2.id, true)).jumlah_semat, 1);
    assert.equal((await service.setSemat(a, t2.id, true)).jumlah_semat, 1, 'semat ganda tidak menambah');
    assert.equal((await service.setSemat(b, t2.id, true)).jumlah_semat, 2);
    await service.setSemat(b, t1.id, true);
    assert.equal((await service.detailTopik(a, t2.id)).jumlah_semat, 2);
    assert.equal((await service.setSemat(a, t2.id, false)).jumlah_semat, 1);
    assert.equal((await service.setSemat(a, t2.id, false)).jumlah_semat, 1, 'lepas ganda tidak mengurangi');

    assert.equal(JSON.stringify((await service.infoSaya(a)).jumlah), JSON.stringify({ saya: 2, semat: 0 }));
    assert.equal(JSON.stringify((await service.infoSaya(b)).jumlah), JSON.stringify({ saya: 1, semat: 2 }));
    assert.equal((await service.infoSaya(a)).moderator, false);

    // backfill migrasi idempoten
    await db.query(`UPDATE ruang_suara_topik SET jumlah_semat = 0`);
    const sql = fs.readFileSync(MIGRASI_JUMLAH_SEMAT, 'utf8');
    await db.exec(sql); await db.exec(sql);
    assert.equal((await service.detailTopik(a, t2.id)).jumlah_semat, 1);
    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert.ok(deploy.indexOf('20261207_ruang_suara_semat.sql') < deploy.indexOf('20261208_ruang_suara_jumlah_semat.sql'));
  } finally { await db.close(); }
});

test('tab Laporan: konten tersembunyi tetap ada & bisa ditampilkan; moderator bisa hapus langsung', async () => {
  const { db, service } = await siapkan();
  try {
    const mod = U(9, { caps: ['ruang_suara.moderasi'] });
    const t = await service.buatTopik(U(1), { isi: 'topik bermasalah' }); service.jejakLaju.clear();
    const k = await service.buatKomentar(U(2), t.id, { isi: 'komentar bermasalah' });
    await service.lapor(U(3), { topik_id: t.id, alasan: 'kasar' });
    await service.lapor(U(3), { komentar_id: k.id, alasan: 'spam' });

    await service.putuskan(mod, 'topik', t.id, { status: 'disembunyikan' });
    await service.putuskan(mod, 'komentar', k.id, { status: 'disembunyikan' });
    let antrean = await service.antreanModerasi(mod);
    assert.equal(antrean.topik.length, 1);
    assert.equal(antrean.topik[0].status, 'disembunyikan');
    assert.equal(antrean.topik[0].jumlah_laporan, 0, 'laporan sudah ditinjau');
    assert.equal(antrean.komentar.length, 1);

    // Laporan baru yang menunggu ditinjau berada di atas konten tersembunyi
    const t2 = await service.buatTopik(U(4), { isi: 'laporan baru' }); service.jejakLaju.clear();
    await service.lapor(U(5), { topik_id: t2.id, alasan: 'sara' });
    antrean = await service.antreanModerasi(mod);
    assert.deepEqual(antrean.topik.map((x) => x.isi), ['laporan baru', 'topik bermasalah']);

    await service.putuskan(mod, 'topik', t.id, { status: 'tampil' });
    await service.putuskan(mod, 'komentar', k.id, { status: 'tampil' });
    antrean = await service.antreanModerasi(mod);
    assert.deepEqual(antrean.topik.map((x) => x.isi), ['laporan baru']);
    assert.equal(antrean.komentar.length, 0);
    assert.equal((await service.detailTopik(U(6), t.id)).jumlah_komentar, 1, 'penghitung pulih');

    // Hapus langsung oleh moderator (tanpa disembunyikan)
    await assert.rejects(service.hapusModerator(U(6), 'topik', t2.id), /izin/);
    await service.hapusModerator(mod, 'komentar', k.id);
    const isi = (await db.query(`SELECT isi, status FROM ruang_suara_komentar WHERE id = $1`, [k.id])).rows[0];
    assert.deepEqual([isi.isi, isi.status], ['[dihapus]', 'dihapus']);
    assert.equal((await service.detailTopik(U(6), t.id)).jumlah_komentar, 0);
    await service.hapusModerator(mod, 'topik', t2.id);
    assert.equal((await db.query(`SELECT COUNT(*)::int n FROM ruang_suara_topik WHERE id = $1`, [t2.id])).rows[0].n, 0);
    assert.equal((await db.query(`SELECT COUNT(*)::int n FROM ruang_suara_laporan WHERE topik_id = $1`, [t2.id])).rows[0].n, 0);
    assert.equal((await service.antreanModerasi(mod)).topik.length, 0);
    await assert.rejects(service.hapusModerator(mod, 'topik', t2.id), /tidak ditemukan/);

    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert.ok(deploy.indexOf('20261208_ruang_suara_jumlah_semat.sql') < deploy.indexOf('20261209_ruang_suara_indeks_tersembunyi.sql'));
  } finally { await db.close(); }
});

test('notifikasi anonim: komentar, balasan, suka; bukan untuk aksi sendiri; tanpa user_id', async () => {
  const { db, service } = await siapkan();
  try {
    const a = U(1), b = U(2), c = U(3);
    const t = await service.buatTopik(a, { isi: 'Topik milik A tentang jadwal piket kelas' });
    service.jejakLaju.clear();

    // A berkomentar & menyukai topiknya sendiri: tidak ada notifikasi
    const kA = await service.buatKomentar(a, t.id, { isi: 'pembuka dari A' });
    await service.setSukaTopik(a, t.id, true);
    assert.equal((await service.jumlahNotifikasi(a)).belum_dibaca, 0);

    // B & C berkomentar → satu kelompok "komentar" untuk A
    const kB = await service.buatKomentar(b, t.id, { isi: 'komentar B' });
    await service.buatKomentar(c, t.id, { isi: 'komentar C' });
    // B membalas komentar A → kelompok "balasan" (bukan "komentar" ganda)
    await service.buatKomentar(b, t.id, { isi: 'balas A', induk_id: kA.id });
    // C membalas komentar B → B dapat "balasan", A dapat "komentar"
    await service.buatKomentar(c, t.id, { isi: 'balas B', induk_id: kB.id });
    // Suka berulang dari orang yang sama tidak menumpuk
    await service.setSukaTopik(b, t.id, true);
    await service.setSukaTopik(b, t.id, false);
    await service.setSukaTopik(b, t.id, true);
    await service.setSukaTopik(c, t.id, true);
    await service.setSukaKomentar(c, kB.id, true);

    const notifA = await service.daftarNotifikasi(a);
    const per = Object.fromEntries(notifA.map((n) => [n.jenis, n]));
    assert.deepEqual(Object.keys(per).sort(), ['balasan', 'komentar', 'suka_topik']);
    assert.equal(per.komentar.jumlah, 2, 'dua orang (B, C) mengomentari topik A');
    assert.equal(per.balasan.jumlah, 1);
    assert.equal(per.balasan.komentar_id, kA.id);
    assert.equal(per.suka_topik.jumlah, 2, 'B & C menyukai, suka berulang B dihitung sekali');
    assert.ok(per.komentar.cuplikan_topik.startsWith('Topik milik A'));
    assert.equal((await service.jumlahNotifikasi(a)).belum_dibaca, 3);

    const notifB = await service.daftarNotifikasi(b);
    assert.equal(notifB.map((n) => n.jenis).sort().join(','), 'balasan,suka_komentar');
    assert.equal(notifB.find((n) => n.jenis === 'suka_komentar').cuplikan_komentar, 'komentar B');
    assert.equal((await service.daftarNotifikasi(U(7))).length, 0);

    // Tandai satu kelompok, lalu semua
    await service.tandaiNotifikasi(a, { kunci: per.komentar.kunci });
    assert.equal((await service.jumlahNotifikasi(a)).belum_dibaca, 2);
    await service.tandaiNotifikasi(a, { semua: true });
    assert.equal((await service.jumlahNotifikasi(a)).belum_dibaca, 0);
    assert.equal((await service.daftarNotifikasi(a)).length, 3, 'yang sudah dibaca tetap ada di daftar');

    // Komentar baru dari orang yang sama membangunkan lagi notifikasinya
    await service.buatKomentar(b, t.id, { isi: 'komentar B lagi' });
    assert.equal((await service.jumlahNotifikasi(a)).belum_dibaca, 1);

    const kolom = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'ruang_suara_notif'`)).rows;
    assert.ok(!kolom.some((r) => /user/i.test(r.column_name)));
    await service.hapusTopik(a, t.id);
    assert.equal((await db.query(`SELECT COUNT(*)::int n FROM ruang_suara_notif`)).rows[0].n, 0, 'ikut terhapus bersama topik');
    const deploy = fs.readFileSync('.github/workflows/deploy.yml', 'utf8');
    assert.ok(deploy.indexOf('20261209_ruang_suara_indeks_tersembunyi.sql') < deploy.indexOf('20261210_ruang_suara_notifikasi.sql'));
  } finally { await db.close(); }
});
