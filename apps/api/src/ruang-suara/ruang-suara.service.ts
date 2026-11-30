import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHmac } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AccessService, can } from '../access/access.service';
import { aliasPeserta } from './ruang-suara.alias';

/**
 * RUANG SUARA — topik & komentar anonim.
 *
 * Anonim penuh: tidak ada user_id di tabel konten. Identitas seseorang di sebuah
 * topik hanyalah `kunci` = HMAC(RUANG_SUARA_SECRET, "<topik_id>:<user_id>"), 16 byte.
 * Karena topik_id ikut di-hash, kunci user yang sama berbeda di setiap topik dan
 * tidak bisa dihubungkan tanpa secret — bahkan oleh admin yang membaca database.
 *
 * Aturan yang WAJIB dijaga saat mengubah berkas ini:
 *  - Jangan pernah menulis user_id ke tabel ruang_suara_* atau ke log.
 *  - Jangan pernah mengirim kunci atau user_id ke klien.
 *  - Penghitung (jumlah_*) hanya menghitung konten berstatus 'tampil'.
 *
 * Semua query memakai SQL mentah (tabelnya sengaja tidak dimodelkan di Prisma)
 * dengan parameter posisi; kunci dikirim sebagai hex lalu di-decode di SQL.
 */

export const HALAMAN = 'ruang-suara';
export const KAPABILITAS_MODERASI = 'ruang_suara.moderasi';
export const MAKS_ISI_TOPIK = 3000;
export const MAKS_ISI_KOMENTAR = 3000;
/** Batas utama tulisan (topik, komentar, balasan); batas karakter hanya pengaman. */
export const MAKS_KATA = 250;
export const BATAS_LAPORAN_SEMBUNYI = 5;
export const ALASAN_LAPORAN = ['kasar', 'perundungan', 'sara', 'spam', 'data_pribadi', 'lainnya'] as const;
const PER_HALAMAN_TOPIK = 20;
const JUMLAH_POPULER = 5;
const HARI_NOTIF = 30;
const HARI_SIMPAN_NOTIF = 60;
const JUMLAH_NOTIF = 30;
const BATAS_PINDAI_NOTIF = 5000;
type JenisNotif = 'komentar' | 'balasan' | 'suka_topik' | 'suka_komentar';
const HARI_POPULER = 30;
const PER_HALAMAN_KOMENTAR = 30;
const PER_HALAMAN_BALASAN = 20;
const PRATINJAU_BALASAN = 2;
const BATAS_TOPIK = { jumlah: 5, jendelaMs: 60 * 60_000 };
const BATAS_KOMENTAR = { jumlah: 30, jendelaMs: 10 * 60_000 };
const TTL_AKSES_MS = 60_000;
const ISI_DIHAPUS = '[dihapus]';

type Db = Pick<PrismaService, '$queryRawUnsafe'>;
type StatusKonten = 'tampil' | 'disembunyikan' | 'dihapus';

export interface UserRuangSuara {
  id: bigint | string | number;
  role?: string | null;
  roles?: string[];
  nip?: string | null;
  username?: string | null;
  page_overrides?: unknown;
  caps?: string[];
}

function iso(d: unknown): string | null {
  if (!d) return null;
  return d instanceof Date ? d.toISOString() : new Date(String(d)).toISOString();
}

interface FlagTopik { milik: boolean; suka: boolean; semat: boolean }

function angka(v: unknown): number {
  return typeof v === 'bigint' ? Number(v) : Number(v ?? 0);
}

@Injectable()
export class RuangSuaraService {
  /** Penghitung laju di memori, sengaja tidak pernah disimpan ke database. */
  private readonly jejakLaju = new Map<string, number[]>();
  private readonly cacheAkses = new Map<string, { at: number; boleh: boolean }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: AccessService,
  ) {}

  // ───────────────────────── util ─────────────────────────

  private userId(user: UserRuangSuara): string {
    const id = String(user?.id ?? '').trim();
    if (!/^\d+$/.test(id)) throw new ForbiddenException('Pengguna tidak dikenali');
    return id;
  }

  /** Kunci peserta untuk satu topik, sebagai hex 32 karakter. */
  kunci(topikId: string, user: UserRuangSuara): string {
    const secret = process.env.RUANG_SUARA_SECRET || '';
    if (secret.length < 32) {
      throw new ServiceUnavailableException('Ruang Suara belum dikonfigurasi (RUANG_SUARA_SECRET).');
    }
    return createHmac('sha256', secret)
      .update(`${topikId}:${this.userId(user)}`)
      .digest()
      .subarray(0, 16)
      .toString('hex');
  }

  parseId(v: unknown, label = 'ID'): string {
    const s = String(v ?? '').trim();
    if (!/^\d{1,18}$/.test(s) || s === '0') throw new BadRequestException(`${label} tidak valid`);
    return s;
  }

  private parseIsi(v: unknown, maks: number): string {
    if (typeof v !== 'string') throw new BadRequestException('Isi wajib diisi');
    const isi = v.replace(/\r\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
    if (!isi) throw new BadRequestException('Isi wajib diisi');
    if (isi.split(/\s+/).length > MAKS_KATA) throw new BadRequestException(`Isi maksimal ${MAKS_KATA} kata`);
    if (isi.length > maks) throw new BadRequestException(`Isi maksimal ${maks} karakter`);
    return isi;
  }

  private cekLaju(jenis: 'topik' | 'komentar', user: UserRuangSuara) {
    const batas = jenis === 'topik' ? BATAS_TOPIK : BATAS_KOMENTAR;
    const key = `${jenis}:${this.userId(user)}`;
    const now = Date.now();
    const jejak = (this.jejakLaju.get(key) || []).filter((t) => now - t < batas.jendelaMs);
    if (jejak.length >= batas.jumlah) {
      throw new HttpException(
        jenis === 'topik'
          ? 'Terlalu banyak topik dalam satu jam. Coba lagi nanti.'
          : 'Terlalu banyak komentar dalam waktu singkat. Coba lagi beberapa menit lagi.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    jejak.push(now);
    this.jejakLaju.set(key, jejak);
    if (this.jejakLaju.size > 5000) {
      for (const [k, v] of this.jejakLaju) if (!v.some((t) => now - t < 60 * 60_000)) this.jejakLaju.delete(k);
    }
  }

  isModerator(user: UserRuangSuara): boolean {
    return can(user, KAPABILITAS_MODERASI);
  }

  /** Halaman ini diatur lewat Akses Halaman (role_pages), jadi API ikut memeriksanya. */
  async pastikanAkses(user: UserRuangSuara): Promise<void> {
    if (this.isModerator(user)) return;
    const id = this.userId(user);
    const now = Date.now();
    const cached = this.cacheAkses.get(id);
    let boleh = cached && now - cached.at < TTL_AKSES_MS ? cached.boleh : undefined;
    if (boleh === undefined) {
      const akses = await this.access.resolveUserAccess({
        id: BigInt(id),
        role: user.role ?? null,
        nip: user.nip ?? null,
        username: user.username ?? null,
        page_overrides: user.page_overrides ?? null,
      });
      boleh = akses.pageIds.includes(HALAMAN);
      if (this.cacheAkses.size > 5000) this.cacheAkses.clear();
      this.cacheAkses.set(id, { at: now, boleh });
    }
    if (!boleh) throw new ForbiddenException('Anda tidak memiliki akses ke Ruang Suara');
  }

  private async q<T = any>(db: Db, sql: string, ...params: unknown[]): Promise<T[]> {
    return (await db.$queryRawUnsafe(sql, ...params)) as T[];
  }

  private async nomorSaya(db: Db, topikId: string, kunci: string): Promise<number | null> {
    const [row] = await this.q(db,
      `SELECT nomor FROM ruang_suara_peserta WHERE topik_id = $1::bigint AND kunci = decode($2, 'hex')`,
      topikId, kunci);
    return row ? angka(row.nomor) : null;
  }

  // ───────────────────────── serialisasi ─────────────────────────

  private topikDto(r: any, f: Partial<FlagTopik> = {}) {
    const milik = !!f.milik, suka = !!f.suka;
    return {
      id: String(r.id),
      isi: r.isi,
      status: r.status as StatusKonten,
      alias: aliasPeserta(String(r.id), 0),
      milik_saya: milik,
      sudah_suka: suka,
      disematkan: !!f.semat,
      jumlah_komentar: angka(r.jumlah_komentar),
      jumlah_suka: angka(r.jumlah_suka),
      jumlah_semat: angka(r.jumlah_semat),
      created_at: iso(r.created_at),
      diedit: !!r.diedit_at,
    };
  }

  private komentarDto(r: any, topikId: string, nomorSaya: number | null) {
    const tampil = r.status === 'tampil';
    const nomor = angka(r.nomor);
    return {
      id: String(r.id),
      induk_id: r.induk_id ? String(r.induk_id) : null,
      status: r.status as StatusKonten,
      isi: tampil ? r.isi : null,
      alias: tampil ? aliasPeserta(topikId, nomor) : null,
      penulis_topik: tampil && nomor === 0,
      milik_saya: tampil && nomorSaya !== null && nomor === nomorSaya,
      sudah_suka: !!r.suka,
      jumlah_suka: angka(r.jumlah_suka),
      jumlah_balasan: angka(r.jumlah_balasan),
      created_at: iso(r.created_at),
      diedit: !!r.diedit_at,
    };
  }

  // ───────────────────────── topik ─────────────────────────

  /** Nomor halaman (1, 2, …) dari query; nilai tidak valid jatuh ke halaman 1. */
  private parseHalaman(v: unknown): number {
    const n = Number(v);
    return Number.isInteger(n) && n >= 1 && n <= 100000 ? n : 1;
  }

  /** Kata kunci pencarian → pola ILIKE yang aman (%, _ dan \ di-escape). */
  private polaCari(v: unknown): string | null {
    const q = typeof v === 'string' ? v.trim().slice(0, 100) : '';
    return q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  }

  /**
   * Daftar topik per tab dengan nomor halaman dan pencarian isi.
   * Terbaru/Sedang Aktif: LIMIT/OFFSET di atas indeks parsial status = 'tampil'.
   */
  async daftarTopik(user: UserRuangSuara, query: { urut?: string; halaman?: unknown; q?: unknown }) {
    await this.pastikanAkses(user);
    if (query.urut === 'populer') return this.daftarTopikPopuler(user);
    const halaman = this.parseHalaman(query.halaman);
    const pola = this.polaCari(query.q);
    if (query.urut === 'saya' || query.urut === 'semat') {
      return this.daftarTopikTerkunci(user, query.urut, halaman, pola);
    }
    // Kolom diurutkan lewat nama tabel: `id::text AS id` membuat `ORDER BY id`
    // mengurutkan teks ("9" sebelum "49").
    const order = query.urut === 'aktif'
      ? 'ruang_suara_topik.aktivitas_terakhir DESC, ruang_suara_topik.id DESC'
      : 'ruang_suara_topik.id DESC';
    const where = `status = 'tampil'${pola ? ` AND isi ILIKE $1 ESCAPE '\\'` : ''}`;
    const params = pola ? [pola] : [];
    const [{ total }] = await this.q(this.prisma,
      `SELECT COUNT(*)::int AS total FROM ruang_suara_topik WHERE ${where}`, ...params);
    const rows = await this.q(this.prisma,
      `SELECT id::text AS id, isi, status, jumlah_komentar, jumlah_suka, jumlah_semat, created_at, diedit_at
         FROM ruang_suara_topik
        WHERE ${where}
        ORDER BY ${order}
        LIMIT ${PER_HALAMAN_TOPIK} OFFSET ${(halaman - 1) * PER_HALAMAN_TOPIK}`,
      ...params);
    const flags = await this.flagTopik(rows.map((r) => String(r.id)), user);
    return {
      data: rows.map((r) => this.topikDto(r, flags.get(String(r.id)))),
      halaman, per_halaman: PER_HALAMAN_TOPIK, total: angka(total),
    };
  }

  /**
   * Topik Saya & Disematkan. Database sengaja tidak menyimpan user_id, jadi server
   * membaca pasangan (topik_id, kunci) dari indeks lalu mencocokkan kunci dengan
   * kunci pemanggil yang dihitung ulang (HMAC ±1 µs per baris).
   *  - 'saya'  : peserta nomor 0 (penulis), indeks parsial idx_rs_peserta_pemilik.
   *  - 'semat' : tabel ruang_suara_semat (PK topik_id, kunci).
   * Topik yang disembunyikan moderator ikut tampil agar pemiliknya tahu.
   */
  private async idTerkunci(user: UserRuangSuara, sumber: 'saya' | 'semat'): Promise<string[]> {
    const rows = await this.q(this.prisma,
      `SELECT topik_id::text AS id, encode(kunci, 'hex') AS k
         FROM ${sumber === 'saya' ? 'ruang_suara_peserta WHERE nomor = 0' : 'ruang_suara_semat'}`);
    return rows.filter((r) => r.k === this.kunci(String(r.id), user)).map((r) => String(r.id));
  }

  private async daftarTopikTerkunci(user: UserRuangSuara, sumber: 'saya' | 'semat', halaman: number, pola: string | null) {
    const ids = await this.idTerkunci(user, sumber);
    const kosong = { data: [], halaman, per_halaman: PER_HALAMAN_TOPIK, total: 0 };
    if (!ids.length) return kosong;
    const params: unknown[] = [ids];
    if (pola) params.push(pola);
    const where = `id = ANY($1::bigint[]) AND status <> 'dihapus'${pola ? ` AND isi ILIKE $2 ESCAPE '\\'` : ''}`;
    const [{ total }] = await this.q(this.prisma,
      `SELECT COUNT(*)::int AS total FROM ruang_suara_topik WHERE ${where}`, ...params);
    const rows = await this.q(this.prisma,
      `SELECT id::text AS id, isi, status, jumlah_komentar, jumlah_suka, jumlah_semat, created_at, diedit_at
         FROM ruang_suara_topik
        WHERE ${where}
        ORDER BY ruang_suara_topik.id DESC
        LIMIT ${PER_HALAMAN_TOPIK} OFFSET ${(halaman - 1) * PER_HALAMAN_TOPIK}`,
      ...params);
    const flags = await this.flagTopik(rows.map((r) => String(r.id)), user);
    return {
      data: rows.map((r) => this.topikDto(r, flags.get(String(r.id)))),
      halaman, per_halaman: PER_HALAMAN_TOPIK, total: angka(total),
    };
  }

  /**
   * Topik Populer (panel samping): 5 topik dengan komentar + suka terbanyak dalam
   * 30 hari terakhir. Memakai penghitung terdenormalisasi, tanpa COUNT/JOIN.
   */
  private async daftarTopikPopuler(user: UserRuangSuara) {
    const rows = await this.q(this.prisma,
      `SELECT id::text AS id, isi, status, jumlah_komentar, jumlah_suka, jumlah_semat, created_at, diedit_at
         FROM ruang_suara_topik
        WHERE status = 'tampil'
          AND created_at > NOW() - INTERVAL '${HARI_POPULER} days'
          AND jumlah_komentar + jumlah_suka > 0
        ORDER BY jumlah_komentar + jumlah_suka DESC, jumlah_komentar DESC, ruang_suara_topik.id DESC
        LIMIT ${JUMLAH_POPULER}`);
    const flags = await this.flagTopik(rows.map((r) => String(r.id)), user);
    return { data: rows.map((r) => this.topikDto(r, flags.get(String(r.id)))), halaman: 1, per_halaman: JUMLAH_POPULER, total: rows.length };
  }

  /** Penanda milik_saya, sudah_suka & disematkan untuk banyak topik dalam SATU query. */
  private async flagTopik(ids: string[], user: UserRuangSuara) {
    const map = new Map<string, FlagTopik>();
    if (!ids.length) return map;
    const kunci = ids.map((id) => this.kunci(id, user));
    const rows = await this.q(this.prisma,
      `SELECT x.id::text AS id,
              EXISTS (SELECT 1 FROM ruang_suara_peserta p
                       WHERE p.topik_id = x.id AND p.kunci = decode(x.k, 'hex') AND p.nomor = 0) AS milik,
              EXISTS (SELECT 1 FROM ruang_suara_suka s
                       WHERE s.topik_id = x.id AND s.komentar_id = 0 AND s.kunci = decode(x.k, 'hex')) AS suka,
              EXISTS (SELECT 1 FROM ruang_suara_semat m
                       WHERE m.topik_id = x.id AND m.kunci = decode(x.k, 'hex')) AS semat
         FROM unnest($1::bigint[], $2::text[]) AS x(id, k)`,
      ids, kunci);
    rows.forEach((r) => map.set(String(r.id), { milik: !!r.milik, suka: !!r.suka, semat: !!r.semat }));
    return map;
  }

  async detailTopik(user: UserRuangSuara, idRaw: unknown) {
    await this.pastikanAkses(user);
    const id = this.parseId(idRaw, 'ID topik');
    const [row] = await this.q(this.prisma,
      `SELECT id::text AS id, isi, status, jumlah_komentar, jumlah_suka, jumlah_semat, created_at, diedit_at
         FROM ruang_suara_topik WHERE id = $1::bigint`, id);
    if (!row || (row.status !== 'tampil' && !this.isModerator(user))) {
      throw new NotFoundException('Topik tidak ditemukan');
    }
    const flags = await this.flagTopik([id], user);
    return this.topikDto(row, flags.get(id));
  }

  async buatTopik(user: UserRuangSuara, body: { isi?: unknown }) {
    await this.pastikanAkses(user);
    const isi = this.parseIsi(body?.isi, MAKS_ISI_TOPIK);
    this.cekLaju('topik', user);
    const row = await this.prisma.$transaction(async (tx) => {
      const [t] = await this.q(tx,
        `INSERT INTO ruang_suara_topik (isi) VALUES ($1)
         RETURNING id::text AS id, isi, status, jumlah_komentar, jumlah_suka, jumlah_semat, created_at, diedit_at`, isi);
      await this.q(tx,
        `INSERT INTO ruang_suara_peserta (topik_id, kunci, nomor) VALUES ($1::bigint, decode($2, 'hex'), 0)`,
        t.id, this.kunci(t.id, user));
      return t;
    });
    return this.topikDto(row, { milik: true });
  }

  private async pastikanPemilikTopik(db: Db, topikId: string, user: UserRuangSuara) {
    const nomor = await this.nomorSaya(db, topikId, this.kunci(topikId, user));
    if (nomor !== 0) throw new ForbiddenException('Hanya penulis yang dapat mengubah topik ini');
  }

  async ubahTopik(user: UserRuangSuara, idRaw: unknown, body: { isi?: unknown }) {
    await this.pastikanAkses(user);
    const id = this.parseId(idRaw, 'ID topik');
    const isi = this.parseIsi(body?.isi, MAKS_ISI_TOPIK);
    await this.pastikanPemilikTopik(this.prisma, id, user);
    const [row] = await this.q(this.prisma,
      `UPDATE ruang_suara_topik SET isi = $2, diedit_at = NOW()
        WHERE id = $1::bigint AND status = 'tampil'
        RETURNING id::text AS id, isi, status, jumlah_komentar, jumlah_suka, jumlah_semat, created_at, diedit_at`, id, isi);
    if (!row) throw new NotFoundException('Topik tidak ditemukan atau sedang disembunyikan');
    const flags = await this.flagTopik([id], user);
    return this.topikDto(row, flags.get(id));
  }

  /** Penulis menghapus topiknya: dihapus permanen beserta seluruh komentar, suka, dan laporan. */
  async hapusTopik(user: UserRuangSuara, idRaw: unknown) {
    await this.pastikanAkses(user);
    const id = this.parseId(idRaw, 'ID topik');
    await this.pastikanPemilikTopik(this.prisma, id, user);
    await this.hapusTopikPermanen(id);
    return { id };
  }

  /** Hapus permanen topik beserta peserta, komentar, suka, semat, dan laporannya. */
  private async hapusTopikPermanen(id: string) {
    await this.prisma.$transaction(async (tx) => {
      await this.q(tx, `DELETE FROM ruang_suara_suka WHERE topik_id = $1::bigint`, id);
      await this.q(tx, `DELETE FROM ruang_suara_laporan WHERE topik_id = $1::bigint`, id);
      const hapus = await this.q(tx, `DELETE FROM ruang_suara_topik WHERE id = $1::bigint RETURNING id`, id);
      if (!hapus.length) throw new NotFoundException('Topik tidak ditemukan');
    });
  }

  // ───────────────────────── komentar ─────────────────────────

  private readonly kolomKomentar = `k.id::text AS id, k.induk_id::text AS induk_id, k.nomor, k.isi, k.status,
       k.jumlah_suka, k.jumlah_balasan, k.created_at, k.diedit_at`;

  async daftarKomentar(user: UserRuangSuara, topikRaw: unknown, query: { cursor?: string }) {
    await this.pastikanAkses(user);
    const topikId = this.parseId(topikRaw, 'ID topik');
    const [topik] = await this.q(this.prisma,
      `SELECT status FROM ruang_suara_topik WHERE id = $1::bigint`, topikId);
    if (!topik || (topik.status !== 'tampil' && !this.isModerator(user))) {
      throw new NotFoundException('Topik tidak ditemukan');
    }
    const kunci = this.kunci(topikId, user);
    const nomorSaya = await this.nomorSaya(this.prisma, topikId, kunci);
    const params: unknown[] = [topikId, kunci];
    let where = `k.topik_id = $1::bigint AND k.induk_id IS NULL AND (k.status = 'tampil' OR k.jumlah_balasan > 0)`;
    if (query.cursor) {
      params.push(this.parseId(query.cursor, 'Cursor'));
      where += ` AND k.id > $3::bigint`;
    }
    const rows = await this.q(this.prisma,
      `SELECT ${this.kolomKomentar},
              EXISTS (SELECT 1 FROM ruang_suara_suka s
                       WHERE s.topik_id = k.topik_id AND s.komentar_id = k.id AND s.kunci = decode($2, 'hex')) AS suka
         FROM ruang_suara_komentar k
        WHERE ${where}
        ORDER BY k.id
        LIMIT ${PER_HALAMAN_KOMENTAR + 1}`,
      ...params);
    const adaLagi = rows.length > PER_HALAMAN_KOMENTAR;
    const items = rows.slice(0, PER_HALAMAN_KOMENTAR);

    // Pratinjau balasan untuk semua komentar sekaligus (satu query, LATERAL).
    const indukIds = items.filter((r) => angka(r.jumlah_balasan) > 0).map((r) => String(r.id));
    const balasanPer = new Map<string, any[]>();
    if (indukIds.length) {
      const balasan = await this.q(this.prisma,
        `SELECT ${this.kolomKomentar},
                EXISTS (SELECT 1 FROM ruang_suara_suka s
                         WHERE s.topik_id = k.topik_id AND s.komentar_id = k.id AND s.kunci = decode($2, 'hex')) AS suka
           FROM unnest($1::bigint[]) AS i(id)
           CROSS JOIN LATERAL (
             SELECT * FROM ruang_suara_komentar b
              WHERE b.induk_id = i.id AND b.status = 'tampil'
              ORDER BY b.id LIMIT ${PRATINJAU_BALASAN}
           ) k
          ORDER BY k.id`,
        indukIds, kunci);
      balasan.forEach((b) => {
        const key = String(b.induk_id);
        if (!balasanPer.has(key)) balasanPer.set(key, []);
        balasanPer.get(key)!.push(this.komentarDto(b, topikId, nomorSaya));
      });
    }

    return {
      data: items.map((r) => ({
        ...this.komentarDto(r, topikId, nomorSaya),
        balasan: balasanPer.get(String(r.id)) || [],
      })),
      cursor: adaLagi ? String(items[items.length - 1].id) : null,
    };
  }

  async daftarBalasan(user: UserRuangSuara, indukRaw: unknown, query: { cursor?: string }) {
    await this.pastikanAkses(user);
    const indukId = this.parseId(indukRaw, 'ID komentar');
    const [induk] = await this.q(this.prisma,
      `SELECT k.topik_id::text AS topik_id, t.status AS status_topik
         FROM ruang_suara_komentar k JOIN ruang_suara_topik t ON t.id = k.topik_id
        WHERE k.id = $1::bigint AND k.induk_id IS NULL`, indukId);
    if (!induk || (induk.status_topik !== 'tampil' && !this.isModerator(user))) {
      throw new NotFoundException('Komentar tidak ditemukan');
    }
    const topikId = String(induk.topik_id);
    const kunci = this.kunci(topikId, user);
    const nomorSaya = await this.nomorSaya(this.prisma, topikId, kunci);
    const params: unknown[] = [indukId, kunci];
    let where = `k.induk_id = $1::bigint AND k.status = 'tampil'`;
    if (query.cursor) {
      params.push(this.parseId(query.cursor, 'Cursor'));
      where += ` AND k.id > $3::bigint`;
    }
    const rows = await this.q(this.prisma,
      `SELECT ${this.kolomKomentar},
              EXISTS (SELECT 1 FROM ruang_suara_suka s
                       WHERE s.topik_id = k.topik_id AND s.komentar_id = k.id AND s.kunci = decode($2, 'hex')) AS suka
         FROM ruang_suara_komentar k
        WHERE ${where}
        ORDER BY k.id
        LIMIT ${PER_HALAMAN_BALASAN + 1}`,
      ...params);
    const adaLagi = rows.length > PER_HALAMAN_BALASAN;
    const items = rows.slice(0, PER_HALAMAN_BALASAN);
    return {
      data: items.map((r) => this.komentarDto(r, topikId, nomorSaya)),
      cursor: adaLagi ? String(items[items.length - 1].id) : null,
    };
  }

  async buatKomentar(user: UserRuangSuara, topikRaw: unknown, body: { isi?: unknown; induk_id?: unknown }) {
    await this.pastikanAkses(user);
    const topikId = this.parseId(topikRaw, 'ID topik');
    const isi = this.parseIsi(body?.isi, MAKS_ISI_KOMENTAR);
    const indukId = body?.induk_id ? this.parseId(body.induk_id, 'ID komentar induk') : null;
    const kunci = this.kunci(topikId, user);
    this.cekLaju('komentar', user);

    const { row, nomor } = await this.prisma.$transaction(async (tx) => {
      // Mengunci baris topik menyerialkan pembagian nomor & pembaruan penghitung per topik.
      const [topik] = await this.q(tx,
        `SELECT status FROM ruang_suara_topik WHERE id = $1::bigint FOR UPDATE`, topikId);
      if (!topik || topik.status !== 'tampil') throw new NotFoundException('Topik tidak ditemukan');

      let nomor = await this.nomorSaya(tx, topikId, kunci);
      if (nomor === null) {
        const [n] = await this.q(tx,
          `UPDATE ruang_suara_topik SET jumlah_peserta = jumlah_peserta + 1
            WHERE id = $1::bigint RETURNING jumlah_peserta - 1 AS nomor`, topikId);
        nomor = angka(n.nomor);
        await this.q(tx,
          `INSERT INTO ruang_suara_peserta (topik_id, kunci, nomor) VALUES ($1::bigint, decode($2, 'hex'), $3::int)`,
          topikId, kunci, nomor);
      }

      let indukNomor: number | null = null;
      if (indukId) {
        const [induk] = await this.q(tx,
          `SELECT id, nomor FROM ruang_suara_komentar
            WHERE id = $1::bigint AND topik_id = $2::bigint AND induk_id IS NULL AND status = 'tampil'`,
          indukId, topikId);
        indukNomor = angka(induk?.nomor);
        if (!induk) throw new BadRequestException('Komentar yang dibalas tidak ditemukan');
        await this.q(tx,
          `UPDATE ruang_suara_komentar SET jumlah_balasan = jumlah_balasan + 1 WHERE id = $1::bigint`, indukId);
      }

      const [row] = await this.q(tx,
        `INSERT INTO ruang_suara_komentar (topik_id, nomor, induk_id, isi)
         VALUES ($1::bigint, $2::int, $3::bigint, $4)
         RETURNING id::text AS id, induk_id::text AS induk_id, nomor, isi, status,
                   jumlah_suka, jumlah_balasan, created_at, diedit_at`,
        topikId, nomor, indukId, isi);
      await this.q(tx,
        `UPDATE ruang_suara_topik
            SET jumlah_komentar = jumlah_komentar + 1, aktivitas_terakhir = NOW()
          WHERE id = $1::bigint`, topikId);
      // Notifikasi: penulis komentar yang dibalas, dan penulis topik.
      if (indukId && indukNomor !== null) {
        await this.catatNotif(tx, topikId, indukNomor, 'balasan', indukId, kunci);
      }
      if (indukNomor !== 0) await this.catatNotif(tx, topikId, 0, 'komentar', '0', kunci);
      return { row, nomor };
    });
    return { ...this.komentarDto(row, topikId, nomor), balasan: [] };
  }

  private async ambilKomentar(db: Db, idRaw: unknown) {
    const id = this.parseId(idRaw, 'ID komentar');
    const [row] = await this.q(db,
      `SELECT k.id::text AS id, k.topik_id::text AS topik_id, k.induk_id::text AS induk_id,
              k.nomor, k.status, t.status AS status_topik
         FROM ruang_suara_komentar k JOIN ruang_suara_topik t ON t.id = k.topik_id
        WHERE k.id = $1::bigint`, id);
    if (!row) throw new NotFoundException('Komentar tidak ditemukan');
    return row;
  }

  private async pastikanPemilikKomentar(db: Db, k: any, user: UserRuangSuara) {
    const nomor = await this.nomorSaya(db, String(k.topik_id), this.kunci(String(k.topik_id), user));
    if (nomor === null || nomor !== angka(k.nomor)) {
      throw new ForbiddenException('Hanya penulis yang dapat mengubah komentar ini');
    }
    return nomor;
  }

  async ubahKomentar(user: UserRuangSuara, idRaw: unknown, body: { isi?: unknown }) {
    await this.pastikanAkses(user);
    const isi = this.parseIsi(body?.isi, MAKS_ISI_KOMENTAR);
    const k = await this.ambilKomentar(this.prisma, idRaw);
    const nomor = await this.pastikanPemilikKomentar(this.prisma, k, user);
    const kunci = this.kunci(String(k.topik_id), user);
    const [row] = await this.q(this.prisma,
      `UPDATE ruang_suara_komentar k SET isi = $2, diedit_at = NOW()
        WHERE k.id = $1::bigint AND k.status = 'tampil'
        RETURNING ${this.kolomKomentar},
          EXISTS (SELECT 1 FROM ruang_suara_suka s
                   WHERE s.topik_id = k.topik_id AND s.komentar_id = k.id AND s.kunci = decode($3, 'hex')) AS suka`,
      k.id, isi, kunci);
    if (!row) throw new NotFoundException('Komentar tidak ditemukan atau sedang disembunyikan');
    return this.komentarDto(row, String(k.topik_id), nomor);
  }

  /**
   * Penyesuaian penghitung ketika status komentar berubah antara 'tampil' dan bukan.
   * delta +1 = menjadi tampil, -1 = berhenti tampil.
   */
  private async geserPenghitung(db: Db, k: any, delta: 1 | -1) {
    await this.q(db,
      `UPDATE ruang_suara_topik SET jumlah_komentar = GREATEST(jumlah_komentar + $2::int, 0) WHERE id = $1::bigint`,
      k.topik_id, delta);
    if (k.induk_id) {
      await this.q(db,
        `UPDATE ruang_suara_komentar SET jumlah_balasan = GREATEST(jumlah_balasan + $2::int, 0) WHERE id = $1::bigint`,
        k.induk_id, delta);
    }
  }

  /** Soft delete: isi ditimpa supaya teks aslinya benar-benar hilang, utas balasan tetap utuh. */
  async hapusKomentar(user: UserRuangSuara, idRaw: unknown) {
    await this.pastikanAkses(user);
    const awal = await this.ambilKomentar(this.prisma, idRaw);
    await this.pastikanPemilikKomentar(this.prisma, awal, user);
    await this.hapusKomentarInti(awal);
    return { id: String(awal.id) };
  }

  /**
   * Soft delete: isi ditimpa supaya teks aslinya benar-benar hilang, utas balasan
   * tetap utuh. Dipakai penulis (hapusKomentar) dan moderator (hapusModerator).
   */
  private async hapusKomentarInti(awal: any) {
    await this.prisma.$transaction(async (tx) => {
      await this.q(tx, `SELECT id FROM ruang_suara_topik WHERE id = $1::bigint FOR UPDATE`, awal.topik_id);
      const k = await this.ambilKomentar(tx, awal.id);
      if (k.status === 'dihapus') return;
      await this.q(tx,
        `UPDATE ruang_suara_komentar SET status = 'dihapus', isi = $2, jumlah_suka = 0, jumlah_laporan = 0
          WHERE id = $1::bigint`, k.id, ISI_DIHAPUS);
      await this.q(tx,
        `DELETE FROM ruang_suara_suka WHERE topik_id = $1::bigint AND komentar_id = $2::bigint`, k.topik_id, k.id);
      await this.q(tx,
        `DELETE FROM ruang_suara_laporan WHERE topik_id = $1::bigint AND komentar_id = $2::bigint`, k.topik_id, k.id);
      if (k.status === 'tampil') await this.geserPenghitung(tx, k, -1);
    });
  }

  // ───────────────────────── semat ─────────────────────────

  /** Semat pribadi: hanya pemanggil yang melihatnya di tab Disematkan. */
  async setSemat(user: UserRuangSuara, idRaw: unknown, semat: boolean) {
    await this.pastikanAkses(user);
    const topikId = this.parseId(idRaw, 'ID topik');
    const kunci = this.kunci(topikId, user);
    return this.prisma.$transaction(async (tx) => {
      const [t] = await this.q(tx,
        `SELECT status FROM ruang_suara_topik WHERE id = $1::bigint FOR UPDATE`, topikId);
      if (!t || (semat && t.status !== 'tampil')) throw new NotFoundException('Topik tidak ditemukan');
      const berubah = semat
        ? await this.q(tx,
          `INSERT INTO ruang_suara_semat (topik_id, kunci) VALUES ($1::bigint, decode($2, 'hex'))
           ON CONFLICT DO NOTHING RETURNING 1 AS ok`, topikId, kunci)
        : await this.q(tx,
          `DELETE FROM ruang_suara_semat WHERE topik_id = $1::bigint AND kunci = decode($2, 'hex')
           RETURNING 1 AS ok`, topikId, kunci);
      const [row] = berubah.length
        ? await this.q(tx,
          `UPDATE ruang_suara_topik SET jumlah_semat = GREATEST(jumlah_semat + $2::int, 0)
            WHERE id = $1::bigint RETURNING jumlah_semat`, topikId, semat ? 1 : -1)
        : await this.q(tx, `SELECT jumlah_semat FROM ruang_suara_topik WHERE id = $1::bigint`, topikId);
      return { disematkan: semat, jumlah_semat: angka(row.jumlah_semat) };
    });
  }

  /**
   * Info untuk kepala halaman: status moderator + angka di tab Topik Saya &
   * Disematkan. Pemilik tidak disimpan, jadi kunci dicocokkan per baris dari
   * indeks (idx_rs_peserta_pemilik & PK semat); ±1 µs HMAC per baris.
   */
  async infoSaya(user: UserRuangSuara) {
    await this.pastikanAkses(user);
    const [saya, semat] = await Promise.all([this.idTerkunci(user, 'saya'), this.idTerkunci(user, 'semat')]);
    return { moderator: this.isModerator(user), jumlah: { saya: saya.length, semat: semat.length } };
  }

  // ───────────────────────── suka ─────────────────────────

  async setSukaTopik(user: UserRuangSuara, idRaw: unknown, suka: boolean) {
    await this.pastikanAkses(user);
    const topikId = this.parseId(idRaw, 'ID topik');
    return this.setSuka(user, topikId, '0', suka);
  }

  async setSukaKomentar(user: UserRuangSuara, idRaw: unknown, suka: boolean) {
    await this.pastikanAkses(user);
    const k = await this.ambilKomentar(this.prisma, idRaw);
    if (k.status !== 'tampil') throw new NotFoundException('Komentar tidak ditemukan');
    return this.setSuka(user, String(k.topik_id), String(k.id), suka);
  }

  private async setSuka(user: UserRuangSuara, topikId: string, komentarId: string, suka: boolean) {
    const kunci = this.kunci(topikId, user);
    const target = komentarId === '0'
      ? { tabel: 'ruang_suara_topik', id: topikId }
      : { tabel: 'ruang_suara_komentar', id: komentarId };
    return this.prisma.$transaction(async (tx) => {
      const [t] = await this.q(tx,
        `SELECT status FROM ${target.tabel} WHERE id = $1::bigint FOR UPDATE`, target.id);
      if (!t || t.status !== 'tampil') throw new NotFoundException('Konten tidak ditemukan');
      const berubah = suka
        ? await this.q(tx,
          `INSERT INTO ruang_suara_suka (topik_id, komentar_id, kunci)
           VALUES ($1::bigint, $2::bigint, decode($3, 'hex')) ON CONFLICT DO NOTHING RETURNING 1 AS ok`,
          topikId, komentarId, kunci)
        : await this.q(tx,
          `DELETE FROM ruang_suara_suka
            WHERE topik_id = $1::bigint AND komentar_id = $2::bigint AND kunci = decode($3, 'hex') RETURNING 1 AS ok`,
          topikId, komentarId, kunci);
      const [row] = berubah.length
        ? await this.q(tx,
          `UPDATE ${target.tabel} SET jumlah_suka = GREATEST(jumlah_suka + $2::int, 0)
            WHERE id = $1::bigint RETURNING jumlah_suka`, target.id, suka ? 1 : -1)
        : await this.q(tx, `SELECT jumlah_suka FROM ${target.tabel} WHERE id = $1::bigint`, target.id);
      if (suka && berubah.length) {
        if (komentarId === '0') {
          await this.catatNotif(tx, topikId, 0, 'suka_topik', '0', kunci);
        } else {
          const [k] = await this.q(tx, `SELECT nomor FROM ruang_suara_komentar WHERE id = $1::bigint`, komentarId);
          if (k) await this.catatNotif(tx, topikId, angka(k.nomor), 'suka_komentar', komentarId, kunci);
        }
      }
      return { sudah_suka: suka, jumlah_suka: angka(row.jumlah_suka) };
    });
  }

  // ───────────────────────── notifikasi (anonim) ─────────────────────────

  /**
   * Catat notifikasi untuk peserta bernomor `nomorPenerima` di topik ini.
   * Penerima & pelaku disimpan sebagai KUNCI per topik (bukan user_id), jadi tabel
   * notifikasi tidak membuka siapa pemilik topik/komentar. Aksi terhadap tulisan
   * sendiri tidak dicatat. Satu orang hanya satu baris per sasaran (suka/batal suka
   * berulang tidak membanjiri), dan barisnya "dibangunkan" lagi bila terulang.
   */
  private async catatNotif(db: Db, topikId: string, nomorPenerima: number, jenis: JenisNotif,
    sasaranId: string, kunciPelaku: string) {
    await this.q(db,
      `INSERT INTO ruang_suara_notif (topik_id, kunci, jenis, komentar_id, pelaku)
       SELECT p.topik_id, p.kunci, $3, $4::bigint, decode($5, 'hex')
         FROM ruang_suara_peserta p
        WHERE p.topik_id = $1::bigint AND p.nomor = $2::int AND p.kunci <> decode($5, 'hex')
       ON CONFLICT (kunci, jenis, topik_id, komentar_id, pelaku)
       DO UPDATE SET dibaca = FALSE, created_at = NOW()`,
      topikId, nomorPenerima, jenis, sasaranId, kunciPelaku);
  }

  /**
   * Baris notifikasi milik pemanggil (30 hari terakhir). Kunci dihitung sekali per
   * topik lalu dicocokkan; tidak ada kolom yang bisa dipakai menebak penerimanya.
   */
  private async notifSaya(user: UserRuangSuara, hanyaBelumDibaca: boolean) {
    const rows = await this.q(this.prisma,
      `SELECT id::text AS id, topik_id::text AS topik_id, encode(kunci, 'hex') AS k, jenis,
              komentar_id::text AS komentar_id, dibaca, created_at
         FROM ruang_suara_notif
        WHERE created_at > NOW() - INTERVAL '${HARI_NOTIF} days'
              ${hanyaBelumDibaca ? 'AND dibaca = FALSE' : ''}
        ORDER BY id DESC
        LIMIT ${BATAS_PINDAI_NOTIF}`);
    const kunciTopik = new Map<string, string>();
    return rows.filter((r) => {
      const t = String(r.topik_id);
      if (!kunciTopik.has(t)) kunciTopik.set(t, this.kunci(t, user));
      return r.k === kunciTopik.get(t);
    });
  }

  /** Angka badge: jumlah kelompok notifikasi yang belum dibaca. */
  async jumlahNotifikasi(user: UserRuangSuara) {
    await this.pastikanAkses(user);
    if (Math.random() < 0.01) {
      // Pembersihan sesekali; notifikasi lama tidak pernah ditampilkan lagi.
      await this.q(this.prisma,
        `DELETE FROM ruang_suara_notif WHERE created_at < NOW() - INTERVAL '${HARI_SIMPAN_NOTIF} days'`);
    }
    const rows = await this.notifSaya(user, true);
    const grup = new Set(rows.map((r) => `${r.jenis}:${r.topik_id}:${r.komentar_id}`));
    return { belum_dibaca: grup.size };
  }

  /**
   * Daftar notifikasi, dikelompokkan per (jenis, topik, sasaran):
   * "3 orang menyukai topikmu", "2 komentar baru di topikmu", dst.
   */
  async daftarNotifikasi(user: UserRuangSuara) {
    await this.pastikanAkses(user);
    const rows = await this.notifSaya(user, false);
    const grup = new Map<string, {
      kunci: string; jenis: JenisNotif; topik_id: string; komentar_id: string;
      jumlah: number; belum_dibaca: number; terakhir: Date;
    }>();
    for (const r of rows) {
      const key = `${r.jenis}:${r.topik_id}:${r.komentar_id}`;
      const g = grup.get(key) || {
        kunci: key, jenis: r.jenis, topik_id: String(r.topik_id), komentar_id: String(r.komentar_id),
        jumlah: 0, belum_dibaca: 0, terakhir: new Date(r.created_at),
      };
      g.jumlah += 1;
      if (!r.dibaca) g.belum_dibaca += 1;
      const waktu = new Date(r.created_at);
      if (waktu > g.terakhir) g.terakhir = waktu;
      grup.set(key, g);
    }
    const daftar = [...grup.values()]
      .sort((a, b) => (b.belum_dibaca > 0 ? 1 : 0) - (a.belum_dibaca > 0 ? 1 : 0) || b.terakhir.getTime() - a.terakhir.getTime())
      .slice(0, JUMLAH_NOTIF);

    // Cuplikan topik & komentar sasaran dalam dua query.
    const topikIds = [...new Set(daftar.map((g) => g.topik_id))];
    const komentarIds = [...new Set(daftar.map((g) => g.komentar_id).filter((id) => id !== '0'))];
    const topik = topikIds.length ? await this.q(this.prisma,
      `SELECT id::text AS id, isi, status FROM ruang_suara_topik WHERE id = ANY($1::bigint[])`, topikIds) : [];
    const komentar = komentarIds.length ? await this.q(this.prisma,
      `SELECT id::text AS id, isi, status FROM ruang_suara_komentar WHERE id = ANY($1::bigint[])`, komentarIds) : [];
    const isiTopik = new Map(topik.map((t) => [String(t.id), t]));
    const isiKomentar = new Map(komentar.map((k) => [String(k.id), k]));
    const cuplik = (s: string) => (s.length > 90 ? `${s.slice(0, 90)}…` : s);

    return daftar
      .filter((g) => isiTopik.has(g.topik_id))
      .map((g) => {
        const t = isiTopik.get(g.topik_id);
        const k = g.komentar_id !== '0' ? isiKomentar.get(g.komentar_id) : null;
        return {
          kunci: g.kunci,
          jenis: g.jenis,
          topik_id: g.topik_id,
          komentar_id: g.komentar_id === '0' ? null : g.komentar_id,
          jumlah: g.jumlah,
          belum_dibaca: g.belum_dibaca,
          terakhir: g.terakhir.toISOString(),
          cuplikan_topik: t.status === 'tampil' ? cuplik(String(t.isi)) : null,
          cuplikan_komentar: k && k.status === 'tampil' ? cuplik(String(k.isi)) : null,
          topik_tampil: t.status === 'tampil',
        };
      });
  }

  /** Tandai dibaca: semua, atau satu kelompok (kunci "jenis:topik:sasaran"). */
  async tandaiNotifikasi(user: UserRuangSuara, body: { kunci?: unknown; semua?: unknown }) {
    await this.pastikanAkses(user);
    const rows = await this.notifSaya(user, true);
    const pilih = body?.semua ? rows : rows.filter((r) => `${r.jenis}:${r.topik_id}:${r.komentar_id}` === String(body?.kunci || ''));
    if (pilih.length) {
      await this.q(this.prisma,
        `UPDATE ruang_suara_notif SET dibaca = TRUE WHERE id = ANY($1::bigint[])`, pilih.map((r) => String(r.id)));
    }
    return { ditandai: pilih.length };
  }

  // ───────────────────────── laporan & moderasi ─────────────────────────

  async lapor(user: UserRuangSuara, body: { topik_id?: unknown; komentar_id?: unknown; alasan?: unknown }) {
    await this.pastikanAkses(user);
    const alasan = String(body?.alasan || '');
    if (!(ALASAN_LAPORAN as readonly string[]).includes(alasan)) {
      throw new BadRequestException('Alasan laporan tidak valid');
    }
    let topikId: string;
    let komentarId = '0';
    let nomorPenulis: number;
    if (body?.komentar_id) {
      const k = await this.ambilKomentar(this.prisma, body.komentar_id);
      if (k.status !== 'tampil') throw new NotFoundException('Komentar tidak ditemukan');
      topikId = String(k.topik_id);
      komentarId = String(k.id);
      nomorPenulis = angka(k.nomor);
    } else {
      topikId = this.parseId(body?.topik_id, 'ID topik');
      nomorPenulis = 0;
    }
    const kunci = this.kunci(topikId, user);
    if ((await this.nomorSaya(this.prisma, topikId, kunci)) === nomorPenulis) {
      throw new BadRequestException('Anda tidak dapat melaporkan tulisan sendiri');
    }
    const tabel = komentarId === '0' ? 'ruang_suara_topik' : 'ruang_suara_komentar';
    const targetId = komentarId === '0' ? topikId : komentarId;

    return this.prisma.$transaction(async (tx) => {
      if (komentarId !== '0') {
        await this.q(tx, `SELECT id FROM ruang_suara_topik WHERE id = $1::bigint FOR UPDATE`, topikId);
      }
      const [t] = await this.q(tx, `SELECT status FROM ${tabel} WHERE id = $1::bigint FOR UPDATE`, targetId);
      if (!t || t.status !== 'tampil') throw new NotFoundException('Konten tidak ditemukan');
      const baru = await this.q(tx,
        `INSERT INTO ruang_suara_laporan (topik_id, komentar_id, kunci, alasan)
         VALUES ($1::bigint, $2::bigint, decode($3, 'hex'), $4) ON CONFLICT DO NOTHING RETURNING 1 AS ok`,
        topikId, komentarId, kunci, alasan);
      if (!baru.length) return { dilaporkan: true, baru: false, disembunyikan: false };
      const [row] = await this.q(tx,
        `UPDATE ${tabel} SET jumlah_laporan = jumlah_laporan + 1
          WHERE id = $1::bigint RETURNING jumlah_laporan`, targetId);
      let disembunyikan = false;
      if (angka(row.jumlah_laporan) >= BATAS_LAPORAN_SEMBUNYI) {
        await this.q(tx, `UPDATE ${tabel} SET status = 'disembunyikan' WHERE id = $1::bigint`, targetId);
        if (komentarId !== '0') {
          const k = await this.ambilKomentar(tx, komentarId);
          await this.geserPenghitung(tx, k, -1);
        }
        disembunyikan = true;
      }
      return { dilaporkan: true, baru: true, disembunyikan };
    });
  }

  private pastikanModerator(user: UserRuangSuara) {
    if (!this.isModerator(user)) throw new ForbiddenException('Anda tidak memiliki izin moderasi Ruang Suara');
  }

  /**
   * Antrean tab Laporan. Moderator melihat isi, tidak pernah melihat penulis.
   * Berisi konten yang masih punya laporan (menunggu ditinjau) DAN konten yang
   * sedang disembunyikan, supaya sewaktu-waktu bisa ditampilkan kembali.
   */
  async antreanModerasi(user: UserRuangSuara) {
    this.pastikanModerator(user);
    const topik = await this.q(this.prisma,
      `SELECT t.id::text AS id, t.isi, t.status, t.jumlah_laporan, t.created_at,
              COALESCE((SELECT json_agg(json_build_object('alasan', a.alasan, 'jumlah', a.n))
                          FROM (SELECT alasan, COUNT(*)::int AS n FROM ruang_suara_laporan l
                                 WHERE l.topik_id = t.id AND l.komentar_id = 0 GROUP BY alasan) a), '[]') AS alasan
         FROM ruang_suara_topik t
        WHERE t.jumlah_laporan > 0 OR t.status = 'disembunyikan'
        ORDER BY (t.jumlah_laporan > 0) DESC, t.jumlah_laporan DESC, t.id DESC LIMIT 200`);
    const komentar = await this.q(this.prisma,
      `SELECT k.id::text AS id, k.topik_id::text AS topik_id, k.nomor, k.isi, k.status, k.jumlah_laporan, k.created_at,
              COALESCE((SELECT json_agg(json_build_object('alasan', a.alasan, 'jumlah', a.n))
                          FROM (SELECT alasan, COUNT(*)::int AS n FROM ruang_suara_laporan l
                                 WHERE l.topik_id = k.topik_id AND l.komentar_id = k.id GROUP BY alasan) a), '[]') AS alasan
         FROM ruang_suara_komentar k
        WHERE k.jumlah_laporan > 0 OR k.status = 'disembunyikan'
        ORDER BY (k.jumlah_laporan > 0) DESC, k.jumlah_laporan DESC, k.id DESC LIMIT 200`);
    const alasan = (v: unknown) => (typeof v === 'string' ? JSON.parse(v) : v) || [];
    return {
      topik: topik.map((r) => ({
        jenis: 'topik' as const, id: String(r.id), topik_id: String(r.id), isi: r.isi, status: r.status,
        alias: aliasPeserta(String(r.id), 0), jumlah_laporan: angka(r.jumlah_laporan),
        alasan: alasan(r.alasan), created_at: iso(r.created_at),
      })),
      komentar: komentar.map((r) => ({
        jenis: 'komentar' as const, id: String(r.id), topik_id: String(r.topik_id), isi: r.isi, status: r.status,
        alias: aliasPeserta(String(r.topik_id), angka(r.nomor)), jumlah_laporan: angka(r.jumlah_laporan),
        alasan: alasan(r.alasan), created_at: iso(r.created_at),
      })),
    };
  }

  /**
   * Moderator menghapus langsung, tanpa perlu disembunyikan dulu.
   * Topik: dihapus permanen beserta seluruh isinya. Komentar: isinya ditimpa
   * ("Komentar telah dihapus"), balasan di bawahnya tetap ada.
   */
  async hapusModerator(user: UserRuangSuara, jenis: string, idRaw: unknown) {
    this.pastikanModerator(user);
    const id = this.parseId(idRaw);
    if (jenis === 'topik') {
      await this.hapusTopikPermanen(id);
    } else if (jenis === 'komentar') {
      await this.hapusKomentarInti(await this.ambilKomentar(this.prisma, id));
    } else {
      throw new NotFoundException();
    }
    return { id, dihapus: true };
  }

  /**
   * Keputusan moderator: tampilkan atau sembunyikan. Laporan dibersihkan sehingga
   * konten keluar dari antrean dan tidak langsung tersembunyi lagi.
   */
  async putuskan(user: UserRuangSuara, jenis: string, idRaw: unknown, body: { status?: unknown }) {
    this.pastikanModerator(user);
    const status = String(body?.status || '');
    if (status !== 'tampil' && status !== 'disembunyikan') {
      throw new BadRequestException('Status harus tampil atau disembunyikan');
    }
    if (jenis !== 'topik' && jenis !== 'komentar') throw new NotFoundException();
    const id = this.parseId(idRaw);
    return this.prisma.$transaction(async (tx) => {
      if (jenis === 'topik') {
        const [row] = await this.q(tx,
          `UPDATE ruang_suara_topik SET status = $2, jumlah_laporan = 0
            WHERE id = $1::bigint AND status <> 'dihapus' RETURNING id`, id, status);
        if (!row) throw new NotFoundException('Topik tidak ditemukan');
        await this.q(tx, `DELETE FROM ruang_suara_laporan WHERE topik_id = $1::bigint AND komentar_id = 0`, id);
        return { id, status };
      }
      const awal = await this.ambilKomentar(tx, id);
      await this.q(tx, `SELECT id FROM ruang_suara_topik WHERE id = $1::bigint FOR UPDATE`, awal.topik_id);
      const k = await this.ambilKomentar(tx, id);
      if (k.status === 'dihapus') throw new NotFoundException('Komentar sudah dihapus penulisnya');
      await this.q(tx,
        `UPDATE ruang_suara_komentar SET status = $2, jumlah_laporan = 0 WHERE id = $1::bigint`, id, status);
      await this.q(tx,
        `DELETE FROM ruang_suara_laporan WHERE topik_id = $1::bigint AND komentar_id = $2::bigint`, k.topik_id, id);
      if (k.status !== status) await this.geserPenghitung(tx, k, status === 'tampil' ? 1 : -1);
      return { id, status };
    });
  }
}
