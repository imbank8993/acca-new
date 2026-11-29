import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { KIR_PENDEKATAN_BAWAAN, KIR_UMUM, KirRubrikError, kirDaftarIndikator, kirHitung, kirKkm, kirKodePendekatan, kirSkorMaks, kirValidasiRubrik, type KirPendekatanInfo, type RubrikData } from '@acca/shared';
import { PrismaService } from '../prisma/prisma.service';
import { RUBRIK_BAWAAN } from './kir-rubrik-bawaan';

const uuid = (v: any) => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const required = (v: any, label: string, max = 255) => {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) throw new BadRequestException(`${label} wajib diisi (maksimal ${max} karakter)`);
  return v.trim();
};
const optional = (v: any, label: string, max = 4000) => {
  if (v == null || v === '') return null;
  if (typeof v !== 'string' || v.trim().length > max) throw new BadRequestException(`${label} maksimal ${max} karakter`);
  return v.trim() || null;
};
const identity = (u: any) => ({ id: String(u?.authId || u?.auth_id || u?.id || ''), name: String(u?.nama || u?.name || u?.username || u?.nip || '') });
const isAdmin = (u: any) => [...(u?.roles || []), u?.role].some((r) => ['ADMIN', 'ADMINISTRATOR'].includes(String(r).toUpperCase()));
const MAKS_ANGGOTA = 6;
const PEMINATAN = ['sosiologi', 'biologi', 'bahasa', 'ekonomi', 'fisika', 'kimia', 'geografi', 'informatika', 'matematika', 'sejarah', 'peminatan', 'program', 'lintas minat', 'lanjut', 'utbk', 'snbt', 'snbp', 'tps'];
type Siswa = { nisn: string; nama: string; kelas: string };
const KUNCI_RUBRIK = 'kir_rubrik_versi';

const rubrikError = <T>(fn: () => T): T => {
  try {
    return fn();
  } catch (e) {
    if (e instanceof KirRubrikError) throw new BadRequestException(e.message);
    throw e;
  }
};

@Injectable()
export class KirService {
  constructor(private readonly prisma: PrismaService) {}

  private actor(user: any) {
    const a = identity(user);
    if (!a.id || !a.name) throw new ForbiddenException('Sesi tidak dikenali');
    return a;
  }

  private ensureAdmin(user: any) {
    if (!isAdmin(user)) throw new ForbiddenException('Hanya admin yang dapat mengubah rubrik KIR');
  }

  private async tahunAktif() {
    const row = await this.prisma.master_tahun_ajaran.findFirst({ where: { is_active: true }, orderBy: { id: 'desc' } });
    return { tahun_ajaran: row?.tahun_ajaran || null, semester: row?.semester || null };
  }

  /* ============================== PENDEKATAN ============================== */

  /** Daftar pendekatan dari database (cadangan: isi awal bila tabel masih kosong). */
  private async pendekatanDb(): Promise<KirPendekatanInfo[]> {
    const rows = await this.prisma.kir_pendekatan.findMany({ orderBy: [{ urutan: 'asc' }, { created_at: 'asc' }] });
    return rows.length ? rows.map(({ kode, nama, gabungan, aktif }) => ({ kode, nama, gabungan, aktif })) : KIR_PENDEKATAN_BAWAAN;
  }

  async daftarPendekatan(user: any) {
    const rows = await this.pendekatanDb();
    return { ok: true, data: isAdmin(user) ? rows : rows.filter((p) => p.aktif !== false) };
  }

  private async namaPendekatan(nama: unknown, kecuali?: string) {
    const n = required(nama, 'Nama pendekatan', 60);
    if (n.toLowerCase() === KIR_UMUM) throw new BadRequestException('Nama "Umum" dipakai untuk deskriptor cadangan di rubrik; gunakan nama lain');
    const dobel = await this.prisma.kir_pendekatan.findFirst({
      where: { nama: { equals: n, mode: 'insensitive' }, ...(kecuali ? { NOT: { kode: kecuali } } : {}) },
    });
    if (dobel) throw new BadRequestException(`Pendekatan "${n}" sudah ada`);
    return n;
  }

  async buatPendekatan(body: any, user: any) {
    this.ensureAdmin(user);
    const nama = await this.namaPendekatan(body?.nama);
    const dasar = nama.toLowerCase().replace(/&/g, 'n').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'pendekatan';
    let kode = dasar === KIR_UMUM ? `${dasar}_1` : dasar; // mis. "Umum!" → umum_1
    for (let i = 2; await this.prisma.kir_pendekatan.findUnique({ where: { kode } }); i++) kode = `${dasar}_${i}`;
    const last = await this.prisma.kir_pendekatan.findFirst({ orderBy: { urutan: 'desc' }, select: { urutan: true } });
    const data = await this.prisma.kir_pendekatan.create({
      data: { kode, nama, gabungan: body?.gabungan === true, urutan: (last?.urutan || 0) + 1 },
    });
    return { ok: true, data };
  }

  async ubahPendekatan(kode: string, body: any, user: any) {
    this.ensureAdmin(user);
    const row = await this.prisma.kir_pendekatan.findUnique({ where: { kode: String(kode || '') } });
    if (!row) throw new NotFoundException('Pendekatan tidak ditemukan');
    const data: { nama?: string; aktif?: boolean; gabungan?: boolean } = {};
    if (body?.nama !== undefined) data.nama = await this.namaPendekatan(body.nama, row.kode);
    if (body?.gabungan !== undefined) {
      if (typeof body.gabungan !== 'boolean') throw new BadRequestException('Data gabungan tidak valid');
      data.gabungan = body.gabungan;
    }
    if (body?.aktif !== undefined) {
      if (typeof body.aktif !== 'boolean') throw new BadRequestException('Status pendekatan tidak valid');
      if (!body.aktif && row.aktif && (await this.prisma.kir_pendekatan.count({ where: { aktif: true } })) <= 1)
        throw new BadRequestException('Minimal harus ada satu pendekatan yang aktif');
      data.aktif = body.aktif;
    }
    return { ok: true, data: await this.prisma.kir_pendekatan.update({ where: { kode: row.kode }, data }) };
  }

  /* ============================ JENIS & RUBRIK ============================ */

  private kunci(jenisId: string) {
    return `${KUNCI_RUBRIK}:${jenisId}`;
  }

  /** Saat belum ada jenis sama sekali, buat "Proposal KIR" dengan rubrik bawaan sebagai versi 1. */
  private async pastikanJenis() {
    if (await this.prisma.kir_jenis.count()) return;
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KUNCI_RUBRIK}::text))`;
      if (await tx.kir_jenis.count()) return;
      const jenis = await tx.kir_jenis.create({ data: { nama: 'Proposal KIR', urutan: 1 } });
      await tx.kir_rubrik.create({ data: { jenis_id: jenis.id, versi: 1, data: RUBRIK_BAWAAN as any, aktif: true, dibuat_oleh: 'Sistem', catatan: 'Rubrik bawaan' } });
    });
  }

  private async jenisById(id: unknown) {
    if (!uuid(id)) throw new BadRequestException('Jenis penilaian wajib dipilih');
    const row = await this.prisma.kir_jenis.findUnique({ where: { id: id as string } });
    if (!row) throw new NotFoundException('Jenis penilaian tidak ditemukan');
    return row;
  }

  /** Daftar jenis penilaian beserta versi rubrik aktifnya; non-admin hanya melihat yang aktif. */
  async daftarJenis(user: any) {
    await this.pastikanJenis();
    const rows = await this.prisma.kir_jenis.findMany({
      where: isAdmin(user) ? {} : { aktif: true },
      orderBy: [{ urutan: 'asc' }, { created_at: 'asc' }],
      include: { rubrik: { where: { aktif: true }, select: { id: true, versi: true, data: true } } },
    });
    // `siap` = rubrik aktif sudah punya item penilaian; jenis yang belum siap
    // tidak ditawarkan kepada penguji.
    return {
      ok: true,
      data: rows.map(({ rubrik, ...j }) => {
        const aktif = rubrik[0];
        const jumlahItem = aktif ? kirDaftarIndikator(aktif.data as unknown as RubrikData).length : 0;
        return { ...j, rubrik_aktif: aktif ? { id: aktif.id, versi: aktif.versi, kategori: (aktif.data as unknown as RubrikData).kategori ?? [] } : null, jumlah_item: jumlahItem, siap: jumlahItem > 0 };
      }),
    };
  }

  private async namaJenis(nama: unknown, kecuali?: string) {
    const n = required(nama, 'Nama jenis penilaian', 80);
    const dobel = await this.prisma.kir_jenis.findFirst({
      where: { nama: { equals: n, mode: 'insensitive' }, ...(kecuali ? { NOT: { id: kecuali } } : {}) },
    });
    if (dobel) throw new BadRequestException(`Jenis penilaian "${n}" sudah ada`);
    return n;
  }

  /**
   * Jenis baru dimulai dengan rubrik kosong: hanya skala skor 4–1 (tanpa
   * deskripsi); aspek, item, dan kategori diisi admin. `salin_dari` (opsional)
   * menyalin rubrik aktif jenis lain.
   */
  async buatJenis(body: any, user: any) {
    this.ensureAdmin(user);
    const actor = this.actor(user);
    await this.pastikanJenis();
    const nama = await this.namaJenis(body?.nama);
    let data: RubrikData = {
      judul: nama,
      petunjuk: '',
      skala: RUBRIK_BAWAAN.skala!.map(({ skor, label }) => ({ skor, label, deskripsi: '' })),
      aspek: [],
      kategori: [],
    };
    if (body?.salin_dari) data = (await this.rubrikAktif(body.salin_dari)).data as any;
    const jenis = await this.prisma.$transaction(async (tx) => {
      const last = await tx.kir_jenis.findFirst({ orderBy: { urutan: 'desc' }, select: { urutan: true } });
      const j = await tx.kir_jenis.create({ data: { nama, urutan: (last?.urutan || 0) + 1, dibuat_oleh: actor.name } });
      await tx.kir_rubrik.create({ data: { jenis_id: j.id, versi: 1, data: data as any, aktif: true, dibuat_oleh: actor.name, catatan: 'Rubrik awal' } });
      return j;
    });
    return { ok: true, data: jenis };
  }

  /** Ganti nama atau arsipkan/aktifkan jenis penilaian. */
  async ubahJenis(id: string, body: any, user: any) {
    this.ensureAdmin(user);
    const jenis = await this.jenisById(id);
    const data: { nama?: string; aktif?: boolean } = {};
    if (body?.nama !== undefined) data.nama = await this.namaJenis(body.nama, id);
    if (body?.aktif !== undefined) {
      if (typeof body.aktif !== 'boolean') throw new BadRequestException('Status jenis tidak valid');
      if (!body.aktif && jenis.aktif && (await this.prisma.kir_jenis.count({ where: { aktif: true } })) <= 1)
        throw new BadRequestException('Minimal harus ada satu jenis penilaian yang aktif');
      data.aktif = body.aktif;
    }
    return { ok: true, data: await this.prisma.kir_jenis.update({ where: { id }, data }) };
  }

  /** Simpan versi rubrik baru untuk satu jenis dan jadikan aktif. */
  private async versiBaru(jenisId: string, data: RubrikData, oleh: string, catatan: string | null) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${this.kunci(jenisId)}::text))`;
      const last = await tx.kir_rubrik.findFirst({ where: { jenis_id: jenisId }, orderBy: { versi: 'desc' }, select: { versi: true } });
      await tx.kir_rubrik.updateMany({ where: { jenis_id: jenisId, aktif: true }, data: { aktif: false } });
      return tx.kir_rubrik.create({
        data: { jenis_id: jenisId, versi: (last?.versi || 0) + 1, data: data as any, aktif: true, dibuat_oleh: oleh, catatan },
      });
    });
  }

  private async rubrikAktif(jenisId: unknown) {
    const jenis = await this.jenisById(jenisId);
    const row = await this.prisma.kir_rubrik.findFirst({ where: { jenis_id: jenis.id, aktif: true } });
    if (!row) throw new NotFoundException('Jenis penilaian ini belum memiliki rubrik aktif');
    return row;
  }

  private async rubrikById(id: string) {
    if (!uuid(id)) throw new BadRequestException('ID rubrik tidak valid');
    const row = await this.prisma.kir_rubrik.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Rubrik tidak ditemukan');
    return row;
  }

  /** Rubrik menurut ID versi, atau rubrik aktif suatu jenis (`?jenis_id=`). */
  async rubrik(id?: string, jenisId?: string) {
    if (id) return { ok: true, data: await this.rubrikById(id) };
    return { ok: true, data: await this.rubrikAktif(jenisId) };
  }

  async riwayatRubrik(jenisId: string) {
    const jenis = await this.jenisById(jenisId);
    const rows = await this.prisma.kir_rubrik.findMany({
      where: { jenis_id: jenis.id },
      orderBy: { versi: 'desc' },
      select: { id: true, jenis_id: true, versi: true, aktif: true, catatan: true, dibuat_oleh: true, created_at: true, _count: { select: { penilaian: true } } },
      take: 100,
    });
    return { ok: true, data: rows.map(({ _count, ...r }) => ({ ...r, jumlah_penilaian: _count.penilaian })) };
  }

  async simpanRubrik(body: any, user: any) {
    this.ensureAdmin(user);
    const actor = this.actor(user);
    const jenis = await this.jenisById(body?.jenis_id);
    const daftar = await this.pendekatanDb();
    const data = body?.reset === true ? RUBRIK_BAWAAN : rubrikError(() => kirValidasiRubrik(body?.data, daftar));
    const catatan = optional(body?.catatan, 'Catatan perubahan', 300) ?? (body?.reset === true ? 'Rubrik standar' : null);
    return { ok: true, data: await this.versiBaru(jenis.id, data, actor.name, catatan) };
  }

  /** Jadikan versi lama aktif kembali (dalam jenisnya sendiri). */
  async aktifkanRubrik(id: string, user: any) {
    this.ensureAdmin(user);
    const target = await this.rubrikById(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${this.kunci(target.jenis_id)}::text))`;
      await tx.kir_rubrik.updateMany({ where: { jenis_id: target.jenis_id, aktif: true }, data: { aktif: false } });
      await tx.kir_rubrik.update({ where: { id }, data: { aktif: true } });
    });
    return { ok: true, data: await this.rubrikById(id) };
  }

  /* ================================ PENGUJI =============================== */

  /**
   * Penguji = user yang diberi akses halaman KIR per user (page_overrides.add
   * berisi 'kir'). Mekanisme yang sama dipakai PTSP, jadi menu, guard halaman,
   * dan pengaturan user lain langsung mengikutinya tanpa query tambahan.
   */
  private bacaOverrides(raw: any) {
    let o: any = raw;
    if (typeof o === 'string') {
      try {
        o = JSON.parse(o);
      } catch {
        o = {};
      }
    }
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {};
    const add: string[] = Array.isArray(o.add) ? o.add.filter((x: unknown) => typeof x === 'string') : [];
    const remove: string[] = Array.isArray(o.remove) ? o.remove.filter((x: unknown) => typeof x === 'string') : [];
    return { o, add, remove };
  }

  private bukanPegawai(role: string | null | undefined) {
    const roles = String(role || '').toUpperCase().split(/[,|]/).map((r) => r.trim());
    return roles.some((r) => ['SISWA', 'ORANG_TUA', 'ORANGTUA'].includes(r));
  }

  async daftarPenguji(user: any) {
    this.ensureAdmin(user);
    const users = await this.prisma.public_users.findMany({
      where: { page_overrides: { path: ['add'], array_contains: ['kir'] } },
      select: { id: true, auth_id: true, nama: true, nama_lengkap: true, nip: true, username: true },
      take: 500,
    });
    const authIds = users.map((u) => u.auth_id).filter((v): v is string => !!v);
    const jumlah = authIds.length
      ? await this.prisma.kir_penilaian.groupBy({ by: ['penilai_id'], where: { penilai_id: { in: authIds } }, _count: { _all: true } })
      : [];
    const perAuth = new Map(jumlah.map((j) => [j.penilai_id, j._count._all]));
    const data = users
      .map((u) => ({
        id: String(u.id),
        nama: u.nama || u.nama_lengkap || u.username || '-',
        keterangan: u.nip || u.username || '',
        jumlah_penilaian: (u.auth_id && perAuth.get(u.auth_id)) || 0,
      }))
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
    return { ok: true, data };
  }

  /** Akun pegawai (bukan siswa/orang tua) yang aktif, untuk dipilih sebagai penguji. */
  async kandidatPenguji(user: any) {
    this.ensureAdmin(user);
    const users = await this.prisma.public_users.findMany({
      where: { NOT: { aktif: false } },
      select: { id: true, nama: true, nama_lengkap: true, nip: true, username: true, role: true },
      orderBy: { nama: 'asc' },
      take: 3000,
    });
    const data = users
      .filter((u) => !this.bukanPegawai(u.role))
      .map((u) => ({ id: String(u.id), nama: u.nama || u.nama_lengkap || u.username || '-', keterangan: u.nip || u.username || '' }));
    return { ok: true, data };
  }

  private userId(v: unknown) {
    const s = String(v ?? '').trim();
    if (!/^\d{1,18}$/.test(s)) throw new BadRequestException('User tidak valid');
    return BigInt(s);
  }

  async tambahPenguji(body: any, user: any) {
    this.ensureAdmin(user);
    const ids = Array.isArray(body?.user_ids) ? body.user_ids : [];
    if (!ids.length || ids.length > 50) throw new BadRequestException('Pilih 1–50 user');
    const userIds = [...new Set(ids.map((v: unknown) => this.userId(v)))] as bigint[];
    await this.prisma.$transaction(async (tx) => {
      for (const id of userIds) {
        const u = await tx.public_users.findUnique({ where: { id }, select: { id: true, role: true, page_overrides: true } });
        if (!u) throw new NotFoundException('User tidak ditemukan');
        if (this.bukanPegawai(u.role)) throw new BadRequestException('Siswa dan orang tua tidak dapat menjadi penguji');
        const { o, add, remove } = this.bacaOverrides(u.page_overrides);
        await tx.public_users.update({
          where: { id },
          data: { page_overrides: { ...o, add: [...new Set([...add, 'kir'])], remove: remove.filter((p) => p !== 'kir') } },
        });
      }
    });
    return { ok: true };
  }

  async hapusPenguji(id: string, user: any) {
    this.ensureAdmin(user);
    const userId = this.userId(id);
    await this.prisma.$transaction(async (tx) => {
      const u = await tx.public_users.findUnique({ where: { id: userId }, select: { id: true, page_overrides: true } });
      if (!u) throw new NotFoundException('User tidak ditemukan');
      const { o, add, remove } = this.bacaOverrides(u.page_overrides);
      await tx.public_users.update({ where: { id: userId }, data: { page_overrides: { ...o, add: add.filter((p) => p !== 'kir'), remove } } });
    });
    return { ok: true };
  }

  /* ============================= DATA SISWA ============================== */

  /**
   * Penanda kelas reguler: di master_kelas program kosong/"Reguler". Kelas
   * yang tidak tercatat di master dianggap reguler kecuali namanya berbau
   * kelas peminatan/bimbingan (aturan yang sama dengan dashboard).
   */
  private async penandaReguler() {
    const master = await this.prisma.master_kelas.findMany({ select: { nama: true, program: true } });
    const program = new Map(master.map((m) => [m.nama.trim().toLowerCase(), (m.program || '').trim().toLowerCase()]));
    return (kelas: string) => {
      const key = (kelas || '').trim().toLowerCase();
      if (!key) return false;
      if (program.has(key)) return ['', 'reguler'].includes(program.get(key)!);
      return !PEMINATAN.some((k) => key.includes(k));
    };
  }

  /**
   * Siswa beserta kelas regulernya pada tahun ajaran aktif. Untuk NISN yang
   * diminta tetapi tidak ada di tahun aktif (mis. menyunting penilaian lama),
   * dipakai kelas reguler terbaru dari tahun sebelumnya.
   */
  private async rosterReguler(nisns?: string[]) {
    const [aktif, reguler] = await Promise.all([this.tahunAktif(), this.penandaReguler()]);
    const rows = await this.prisma.siswa_kelas.findMany({
      where: {
        NOT: { aktif: false },
        ...(nisns ? { nisn: { in: nisns } } : aktif.tahun_ajaran ? { tahun_ajaran: aktif.tahun_ajaran } : {}),
      },
      select: { nisn: true, nama_siswa: true, kelas: true, tahun_ajaran: true },
    });
    const peringkat = (ta: string) => (ta === aktif.tahun_ajaran ? '9999' : ta || '');
    const hasil = new Map<string, Siswa & { ta: string }>();
    for (const r of rows) {
      const nisn = r.nisn?.trim();
      if (!nisn || !reguler(r.kelas)) continue;
      const ada = hasil.get(nisn);
      if (!ada || peringkat(r.tahun_ajaran) > peringkat(ada.ta)) hasil.set(nisn, { nisn, nama: r.nama_siswa, kelas: r.kelas, ta: r.tahun_ajaran });
    }
    return new Map([...hasil].map(([k, { ta: _ta, ...v }]) => [k, v as Siswa]));
  }

  /** Semua siswa kelas reguler tahun ajaran aktif, urut kelas lalu nama. */
  async siswa() {
    const roster = await this.rosterReguler();
    const data = [...roster.values()].sort(
      (a, b) => a.kelas.localeCompare(b.kelas, 'id', { numeric: true }) || a.nama.localeCompare(b.nama, 'id'),
    );
    return { ok: true, data };
  }

  /* =============================== PENILAIAN ============================== */

  async list(query: any, user: any) {
    const actor = this.actor(user);
    const kelas = typeof query?.kelas === 'string' && query.kelas.trim() ? query.kelas.trim().slice(0, 60) : undefined;
    const data = await this.prisma.kir_penilaian.findMany({
      where: { ...(isAdmin(user) ? {} : { penilai_id: actor.id }), ...(kelas ? { kelas } : {}) },
      include: { rubrik: { select: { versi: true, jenis_id: true, jenis: { select: { nama: true } } } } },
      orderBy: { updated_at: 'desc' },
      take: 1000,
    });
    return { ok: true, data };
  }

  private async owned(id: string, user: any) {
    if (!uuid(id)) throw new BadRequestException('ID penilaian tidak valid');
    const actor = this.actor(user);
    const row = await this.prisma.kir_penilaian.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Penilaian tidak ditemukan');
    if (row.penilai_id !== actor.id && !isAdmin(user)) throw new ForbiddenException('Penilaian ini milik penilai lain');
    return row;
  }

  async detail(id: string, user: any) {
    return { ok: true, data: await this.owned(id, user) };
  }

  /**
   * `lama` = kode pendekatan yang sudah tersimpan: saat menyunting, pendekatan
   * yang kini nonaktif tetap boleh dipakai bila tidak diganti.
   */
  private async fields(body: any, rubrik: { id: string; data: any }, lama?: string, daftarPendekatan?: KirPendekatanInfo[]) {
    const judul = required(body?.judul, 'Judul proposal', 500);
    const bidang = optional(body?.bidang, 'Bidang penelitian', 120);
    const daftar = daftarPendekatan || (await this.pendekatanDb());
    const kodePendekatan = kirKodePendekatan(body?.pendekatan, daftar);
    const infoPendekatan = daftar.find((x) => x.kode === kodePendekatan);
    if (!infoPendekatan || (infoPendekatan.aktif === false && kodePendekatan !== lama))
      throw new BadRequestException('Pendekatan penelitian tidak valid');
    const pendekatan = infoPendekatan.kode;
    if (!kirDaftarIndikator(rubrik.data as RubrikData).length)
      throw new BadRequestException('Rubrik jenis penilaian ini belum memiliki item penilaian. Lengkapi rubriknya dulu.');

    if (!Array.isArray(body?.anggota) || body.anggota.length < 1 || body.anggota.length > MAKS_ANGGOTA)
      throw new BadRequestException(`Pilih 1–${MAKS_ANGGOTA} siswa`);
    const nisns: string[] = [];
    for (const a of body.anggota) {
      const nisn = required(typeof a === 'string' ? a : a?.nisn, 'NISN', 30);
      if (nisns.includes(nisn)) throw new BadRequestException('Siswa yang sama dipilih lebih dari sekali');
      nisns.push(nisn);
    }
    // Nama dan kelas diambil dari data kelas, bukan dari kiriman klien.
    const roster = await this.rosterReguler(nisns);
    const anggota = nisns.map((nisn) => {
      const s = roster.get(nisn);
      if (!s) throw new BadRequestException(`Siswa dengan NISN ${nisn} tidak terdaftar di kelas reguler`);
      return s;
    });
    const kelas = [...new Set(anggota.map((a) => a.kelas))]
      .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }))
      .join(', ');

    const status = body?.status === 'Selesai' ? 'Selesai' : 'Draf';
    const data = rubrik.data as RubrikData;
    // Kategori mengikuti KKM tingkat kelas siswa (X = 70, XI = 72).
    const hasil = rubrikError(() => kirHitung(data, infoPendekatan, body?.skor, body?.skor_campuran, true, kirKkm(anggota.map((a) => a.kelas))));
    if (status === 'Selesai' && !hasil.lengkap)
      throw new BadRequestException(`Semua ${hasil.jumlah_indikator} indikator wajib diberi skor sebelum penilaian diselesaikan (baru ${hasil.terisi})`);

    let tanggal = new Date();
    if (body?.tanggal_penilaian) {
      if (typeof body.tanggal_penilaian !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.tanggal_penilaian)) throw new BadRequestException('Tanggal penilaian tidak valid');
      tanggal = new Date(`${body.tanggal_penilaian}T00:00:00Z`);
      if (!Number.isFinite(tanggal.getTime())) throw new BadRequestException('Tanggal penilaian tidak valid');
    }

    return {
      rubrik_id: rubrik.id,
      kelas,
      judul,
      bidang,
      pendekatan,
      anggota,
      skor: hasil.skor,
      skor_campuran: hasil.skor_campuran ?? Prisma.DbNull,
      subtotal: hasil.subtotal,
      total: hasil.total,
      skor_maks: kirSkorMaks(data),
      nilai_akhir: hasil.nilai_akhir,
      kategori: hasil.kategori,
      kekuatan: optional(body?.kekuatan, 'Kekuatan proposal'),
      perbaikan: optional(body?.perbaikan, 'Hal yang perlu diperbaiki'),
      saran: optional(body?.saran, 'Saran tindak lanjut'),
      status,
      tanggal_penilaian: tanggal,
    };
  }

  async create(body: any, user: any) {
    const actor = this.actor(user);
    const jenis = await this.jenisById(body?.jenis_id);
    if (!jenis.aktif) throw new BadRequestException('Jenis penilaian ini sudah diarsipkan');
    const rubrik = await this.rubrikAktif(jenis.id);
    const data = await this.fields(body, rubrik);
    const aktif = await this.tahunAktif();
    const row = await this.prisma.kir_penilaian.create({
      data: { ...data, ...aktif, penilai_id: actor.id, penilai_nama: actor.name },
    });
    return { ok: true, data: row };
  }

  /**
   * Impor hasil penilaian yang dikerjakan offline dari template Excel.
   * Baris dinilai dengan versi rubrik yang tercatat di template (bukan rubrik
   * aktif saat impor). Tiap baris divalidasi sama seperti input manual dan
   * diproses sendiri-sendiri: baris yang gagal tidak menggagalkan yang lain.
   * Baris dengan penguji, jenis, judul, dan siswa yang sama dengan penilaian
   * yang sudah ada akan memperbarui penilaian itu, sehingga impor ulang file
   * yang sama tidak membuat data ganda. Status Selesai bila semua indikator terisi.
   */
  async impor(body: any, user: any) {
    const actor = this.actor(user);
    const rubrik = await this.rubrikById(body?.rubrik_id);
    const jenis = await this.jenisById(rubrik.jenis_id);
    if (!jenis.aktif) throw new BadRequestException('Jenis penilaian ini sudah diarsipkan');
    const baris = Array.isArray(body?.baris) ? body.baris : [];
    if (!baris.length || baris.length > 200) throw new BadRequestException('Isi 1–200 baris penilaian');
    const aktif = await this.tahunAktif();
    const data = rubrik.data as unknown as RubrikData;
    const daftarPendekatan = await this.pendekatanDb();
    const hasil: { baris: number; ok: boolean; aksi?: 'ditambahkan' | 'diperbarui'; status?: string; error?: string }[] = [];

    for (const [i, row] of baris.entries()) {
      const nomor = Number.isInteger(row?.baris) ? row.baris : i + 1;
      try {
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw new BadRequestException('Format baris tidak valid');
        const info = daftarPendekatan.find((x) => x.kode === kirKodePendekatan(row.pendekatan, daftarPendekatan));
        const lengkap = rubrikError(() => kirHitung(data, info || String(row.pendekatan || ''), row.skor, null, false)).lengkap;
        const fields = await this.fields({ ...row, skor_campuran: null, status: lengkap ? 'Selesai' : 'Draf' }, rubrik, undefined, daftarPendekatan);
        const kunci = fields.anggota.map((a: Siswa) => a.nisn).sort().join(',');
        const kandidat = await this.prisma.kir_penilaian.findMany({
          where: { penilai_id: actor.id, judul: fields.judul, rubrik: { jenis_id: jenis.id } },
          select: { id: true, anggota: true },
        });
        const sama = kandidat.find((k) => ((k.anggota as any[]) || []).map((a) => a?.nisn).sort().join(',') === kunci);
        if (sama) {
          await this.prisma.kir_penilaian.updateMany({ where: { id: sama.id, penilai_id: actor.id }, data: fields });
        } else {
          await this.prisma.kir_penilaian.create({ data: { ...fields, ...aktif, penilai_id: actor.id, penilai_nama: actor.name } });
        }
        hasil.push({ baris: nomor, ok: true, aksi: sama ? 'diperbarui' : 'ditambahkan', status: fields.status });
      } catch (e: any) {
        hasil.push({ baris: nomor, ok: false, error: e?.message || 'Gagal menyimpan baris' });
      }
    }
    return { ok: true, data: hasil };
  }

  /**
   * Penilaian tetap memakai versi rubriknya sendiri. Dengan
   * `pakai_rubrik_aktif: true` penilaian dipindah ke rubrik aktif — skor harus
   * dikirim ulang sesuai rubrik tersebut.
   */
  async update(id: string, body: any, user: any) {
    const existing = await this.owned(id, user);
    const lama = await this.rubrikById(existing.rubrik_id);
    const rubrik = body?.pakai_rubrik_aktif === true ? await this.rubrikAktif(lama.jenis_id) : lama;
    const data = await this.fields(body, rubrik, kirKodePendekatan(existing.pendekatan));
    const result = await this.prisma.kir_penilaian.updateMany({ where: { id, penilai_id: existing.penilai_id }, data });
    if (!result.count) throw new NotFoundException('Penilaian tidak ditemukan');
    return { ok: true, data: await this.prisma.kir_penilaian.findUnique({ where: { id } }) };
  }

  async remove(id: string, user: any) {
    const existing = await this.owned(id, user);
    await this.prisma.kir_penilaian.deleteMany({ where: { id, penilai_id: existing.penilai_id } });
    return { ok: true };
  }
}
