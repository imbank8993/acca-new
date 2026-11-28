import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { KIR_PENDEKATAN, KirRubrikError, kirHitung, kirSkorMaks, kirValidasiRubrik, type KirPendekatan, type RubrikData } from '@acca/shared';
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

  /* ================================ RUBRIK ================================ */

  /** Simpan versi rubrik baru dan jadikan aktif (serial lewat advisory lock). */
  private async versiBaru(data: RubrikData, oleh: string, catatan: string | null) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KUNCI_RUBRIK}::text))`;
      const last = await tx.kir_rubrik.findFirst({ orderBy: { versi: 'desc' }, select: { versi: true } });
      await tx.kir_rubrik.updateMany({ where: { aktif: true }, data: { aktif: false } });
      return tx.kir_rubrik.create({ data: { versi: (last?.versi || 0) + 1, data: data as any, aktif: true, dibuat_oleh: oleh, catatan } });
    });
  }

  /** Rubrik aktif; saat pertama kali dipakai, rubrik bawaan disimpan sebagai versi 1. */
  private async rubrikAktif() {
    const aktif = await this.prisma.kir_rubrik.findFirst({ where: { aktif: true } });
    if (aktif) return aktif;
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KUNCI_RUBRIK}::text))`;
      const again = await tx.kir_rubrik.findFirst({ where: { aktif: true } });
      if (again) return again;
      const last = await tx.kir_rubrik.findFirst({ orderBy: { versi: 'desc' }, select: { versi: true } });
      return tx.kir_rubrik.create({ data: { versi: (last?.versi || 0) + 1, data: RUBRIK_BAWAAN as any, aktif: true, dibuat_oleh: 'Sistem', catatan: 'Rubrik bawaan' } });
    });
  }

  private async rubrikById(id: string) {
    if (!uuid(id)) throw new BadRequestException('ID rubrik tidak valid');
    const row = await this.prisma.kir_rubrik.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Rubrik tidak ditemukan');
    return row;
  }

  async rubrik(id?: string) {
    return { ok: true, data: id ? await this.rubrikById(id) : await this.rubrikAktif() };
  }

  async riwayatRubrik() {
    await this.rubrikAktif();
    const rows = await this.prisma.kir_rubrik.findMany({
      orderBy: { versi: 'desc' },
      select: { id: true, versi: true, aktif: true, catatan: true, dibuat_oleh: true, created_at: true, _count: { select: { penilaian: true } } },
      take: 100,
    });
    return { ok: true, data: rows.map(({ _count, ...r }) => ({ ...r, jumlah_penilaian: _count.penilaian })) };
  }

  async simpanRubrik(body: any, user: any) {
    this.ensureAdmin(user);
    const actor = this.actor(user);
    const data = body?.reset === true ? RUBRIK_BAWAAN : rubrikError(() => kirValidasiRubrik(body?.data));
    const catatan = optional(body?.catatan, 'Catatan perubahan', 300) ?? (body?.reset === true ? 'Dikembalikan ke rubrik bawaan' : null);
    return { ok: true, data: await this.versiBaru(data, actor.name, catatan) };
  }

  /** Jadikan versi lama aktif kembali. */
  async aktifkanRubrik(id: string, user: any) {
    this.ensureAdmin(user);
    await this.rubrikById(id);
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KUNCI_RUBRIK}::text))`;
      await tx.kir_rubrik.updateMany({ where: { aktif: true }, data: { aktif: false } });
      await tx.kir_rubrik.update({ where: { id }, data: { aktif: true } });
    });
    return { ok: true, data: await this.rubrikById(id) };
  }

  /* ============================= DATA SISWA ============================== */

  /** Tahun ajaran aktif dan daftar kelas yang punya siswa. */
  async opsi() {
    const aktif = await this.tahunAktif();
    const rows = aktif.tahun_ajaran
      ? await this.prisma.siswa_kelas.findMany({
          where: { tahun_ajaran: aktif.tahun_ajaran, NOT: { aktif: false } },
          distinct: ['kelas'],
          select: { kelas: true },
        })
      : [];
    const kelas = rows.map((r) => r.kelas).filter(Boolean).sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
    return { ok: true, data: { ...aktif, kelas } };
  }

  async siswa(query: any) {
    const kelas = typeof query?.kelas === 'string' ? query.kelas.trim().slice(0, 60) : '';
    if (!kelas) throw new BadRequestException('Kelas wajib dipilih');
    const aktif = await this.tahunAktif();
    const rows = await this.prisma.siswa_kelas.findMany({
      where: { kelas, NOT: { aktif: false }, ...(aktif.tahun_ajaran ? { tahun_ajaran: aktif.tahun_ajaran } : {}) },
      select: { nisn: true, nama_siswa: true },
      orderBy: { nama_siswa: 'asc' },
    });
    // Siswa bisa tercatat di Ganjil dan Genap — tampilkan sekali.
    const perNisn = new Map<string, { nisn: string; nama: string }>();
    for (const r of rows) if (r.nisn && !perNisn.has(r.nisn.trim())) perNisn.set(r.nisn.trim(), { nisn: r.nisn.trim(), nama: r.nama_siswa });
    return { ok: true, data: [...perNisn.values()] };
  }

  /* =============================== PENILAIAN ============================== */

  async list(query: any, user: any) {
    const actor = this.actor(user);
    const kelas = typeof query?.kelas === 'string' && query.kelas.trim() ? query.kelas.trim().slice(0, 60) : undefined;
    const data = await this.prisma.kir_penilaian.findMany({
      where: { ...(isAdmin(user) ? {} : { penilai_id: actor.id }), ...(kelas ? { kelas } : {}) },
      include: { rubrik: { select: { versi: true } } },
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

  private async fields(body: any, rubrik: { id: string; data: any }) {
    const kelas = required(body?.kelas, 'Kelas', 60);
    const judul = required(body?.judul, 'Judul proposal', 500);
    const bidang = optional(body?.bidang, 'Bidang penelitian', 120);
    const pendekatan = body?.pendekatan as KirPendekatan;
    if (!(KIR_PENDEKATAN as readonly string[]).includes(pendekatan)) throw new BadRequestException('Pendekatan penelitian tidak valid');

    if (!Array.isArray(body?.anggota) || body.anggota.length < 1 || body.anggota.length > MAKS_ANGGOTA)
      throw new BadRequestException(`Pilih 1–${MAKS_ANGGOTA} siswa`);
    const seen = new Set<string>();
    const anggota = body.anggota.map((a: any) => {
      const nisn = required(a?.nisn, 'NISN', 30);
      if (seen.has(nisn)) throw new BadRequestException('Siswa yang sama dipilih lebih dari sekali');
      seen.add(nisn);
      return { nisn, nama: required(a?.nama, 'Nama siswa', 200) };
    });
    const known = await this.prisma.siswa_kelas.findMany({ where: { nisn: { in: [...seen] } }, select: { nisn: true }, distinct: ['nisn'] });
    if (known.length !== seen.size) throw new BadRequestException('Ada siswa yang tidak terdaftar di data kelas');

    const status = body?.status === 'Selesai' ? 'Selesai' : 'Draf';
    const data = rubrik.data as RubrikData;
    const hasil = rubrikError(() => kirHitung(data, pendekatan, body?.skor, body?.skor_campuran));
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
    const rubrik = await this.rubrikAktif();
    const data = await this.fields(body, rubrik);
    const aktif = await this.tahunAktif();
    const row = await this.prisma.kir_penilaian.create({
      data: { ...data, ...aktif, penilai_id: actor.id, penilai_nama: actor.name },
    });
    return { ok: true, data: row };
  }

  /**
   * Penilaian tetap memakai versi rubriknya sendiri. Dengan
   * `pakai_rubrik_aktif: true` penilaian dipindah ke rubrik aktif — skor harus
   * dikirim ulang sesuai rubrik tersebut.
   */
  async update(id: string, body: any, user: any) {
    const existing = await this.owned(id, user);
    const rubrik = body?.pakai_rubrik_aktif === true ? await this.rubrikAktif() : await this.rubrikById(existing.rubrik_id);
    const data = await this.fields(body, rubrik);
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
