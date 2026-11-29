'use client';

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Swal from 'sweetalert2';
import { PageLoader } from '@/components/ui/Spinner';
import SearchableSelect, { type Option } from '@/components/ui/SearchableSelect';
import FilterToolbar, { FilterSearch, FilterSelect } from '@/components/ui/FilterToolbar';
import { formatRoleDisplay } from '@/lib/auth';
import Button from '@/components/ui/Button';
import { MobileSheet } from '@/components/mobile/MobileSheet';
import { useIsMobile } from '@/hooks/use-breakpoint';

interface UserAccessItem {
    id: string;
    nama: string;
    role?: string;
    nip?: string;
    username?: string;
}

interface RoleApiItem {
    name?: string;
    role?: string;
    description?: string;
}

interface UserApiItem {
    id?: string | number;
    user_id?: string | number;
    nama?: string;
    name?: string;
    nama_lengkap?: string;
    role?: string;
    roles?: string[];
    nip?: string;
    nisn?: string;
    username?: string;
}

interface AccessConfig {
    allowedRoles: string[];
    allowedUsers: UserAccessItem[];
    revokedUsers?: UserAccessItem[];
    capabilityManaged?: boolean;
    legacyPending?: boolean;
}

interface ModulItem {
    settingKey: string;
    judul: string;
    ikon: string;
    keterangan: string;
    peranBawaan?: string[];
    isCapability?: boolean;
    /** Grup halaman — harus cocok dengan label sidebar / susun menu. */
    grup: string;
}

/**
 * Modul yang hak pengelolanya diatur di tab ini. Tiap modul disimpan sebagai
 * satu baris `site_settings` berisi JSON `{ allowedRoles, allowedUsers }`, dan
 * dibaca backend lewat `FeatureAccessGuard`.
 *
 * Menambah modul baru cukup menambah satu entri di sini lalu memasang
 * `@FeatureAccess('<settingKey>')` pada endpoint terkait.
 */
const MODUL: ModulItem[] = [
    // ─── KLINIK PEMBELAJARAN ─────────────────────────────────────────────
    {
        settingKey: 'klinik.kelola_sesi',
        isCapability: true,
        judul: 'Bentuk & Kelola Sesi',
        ikon: 'bi-calendar2-plus-fill',
        keterangan: 'Membentuk sesi untuk guru lain, mengubah/menghapus sesi siapa pun, serta menelusuri daftar kelas & kandidat siswa.',
        grup: 'Klinik Pembelajaran',
    },
    {
        settingKey: 'klinik.approve_slot',
        isCapability: true,
        judul: 'Persetujuan Jadwal Sesi',
        ikon: 'bi-calendar-check-fill',
        keterangan: 'Menyetujui atau menolak pengajuan klinik kelompok dari siswa.',
        grup: 'Klinik Pembelajaran',
    },
    {
        settingKey: 'klinik.approve_laporan',
        isCapability: true,
        judul: 'Persetujuan Laporan',
        ikon: 'bi-file-earmark-check-fill',
        keterangan: 'Menyetujui atau meminta revisi laporan pelaksanaan klinik dari guru.',
        grup: 'Klinik Pembelajaran',
    },
    {
        settingKey: 'klinik.rekap',
        isCapability: true,
        judul: 'Rekap & Laporan Dokumen',
        ikon: 'bi-file-earmark-bar-graph-fill',
        keterangan: 'Mencetak rekap & laporan dokumen seluruh sesi klinik (memuat nama peserta dan foto dokumentasi).',
        grup: 'Klinik Pembelajaran',
    },
    // ─── PUSAT DOKUMEN ──────────────────────────────────────────────────
    {
        settingKey: 'dokumen_access_config',
        judul: 'Pengelola Dokumen',
        ikon: 'bi-folder-fill',
        keterangan: 'Daftar role dan pengguna yang diberikan akses pengelola dokumen.',
        grup: 'Pusat Dokumen',
    },
    // ─── GURU ASUH ────────────────────────────────────────────────────────
    {
        settingKey: 'guru_asuh_approval_access_config',
        judul: 'Approval Laporan Bulanan',
        ikon: 'bi-patch-check-fill',
        keterangan: 'Meninjau, menyetujui, meminta revisi, dan mengesahkan laporan bulanan guru asuh. Hanya role ADMIN yang melekat di kode; role lain atau pengguna tertentu ditunjuk di sini (bawaan: WKM_KEASRAMAAN).',
        peranBawaan: ['WKM_KEASRAMAAN'],
        grup: 'Guru Asuh',
    },
    // ─── JURNAL PEMBELAJARAN ─────────────────────────────────────────────
    {
        settingKey: 'jurnal_access_config', judul: 'Pengelola Jurnal (semua fitur)',
        ikon: 'bi-shield-check', grup: 'Jurnal Pembelajaran',
        keterangan: 'Akses umum yang juga berlaku untuk input, review banding, generate, dan pengelolaan massal jurnal. Cabut penunjukan di sini untuk membatasi izin umum yang sudah diberikan.',
    },
    {
        settingKey: 'jurnal_input_access_config',
        judul: 'Input Jurnal',
        ikon: 'bi-pencil-square',
        keterangan: 'Role dan pengguna yang berwenang mengisi formulir jurnal pembelajaran kelas/mata pelajaran (bawaan: PENGURUS_KELAS).',
        peranBawaan: ['PENGURUS_KELAS'],
        grup: 'Jurnal Pembelajaran',
    },
    {
        settingKey: 'jurnal_review_banding_access_config',
        judul: 'Review Banding',
        ikon: 'bi-shield-check',
        keterangan: 'Role dan pengguna yang berwenang meninjau, menyetujui, atau menolak permohonan banding jurnal dari guru (bawaan: ADMIN, OP_JURNAL).',
        peranBawaan: ['OP_JURNAL'],
        grup: 'Jurnal Pembelajaran',
    },
    {
        settingKey: 'jurnal_generate_access_config',
        judul: 'Generate & Kelola Massal',
        ikon: 'bi-magic',
        keterangan: 'Role dan pengguna yang berwenang mengatur jadwal generate harian otomatis, generate manual, import, dan hapus massal jurnal (bawaan: ADMIN, OP_JURNAL).',
        peranBawaan: ['OP_JURNAL'],
        grup: 'Jurnal Pembelajaran',
    },
    // ─── JADWAL ─────────────────────────────────────────────────────────
    {
        settingKey: 'jadwal_sementara_access_config',
        judul: 'Kelola Jadwal Sementara',
        ikon: 'bi-calendar-week',
        keterangan: 'Menukar jadwal PBM dan piket tanpa persetujuan guru selama periode tertentu, serta membatalkannya. Jadwal normal kembali otomatis setelah periode berakhir.',
        grup: 'Jadwal',
    },
    {
        settingKey: 'jadwal_generate_access_config',
        judul: 'Generate PBM & Piket',
        ikon: 'bi-calendar-week-fill',
        keterangan: 'Role dan pengguna yang boleh membuat, mengimpor, mengubah, dan menghapus jadwal PBM & piket.',
        grup: 'Jadwal',
    },
    {
        settingKey: 'tukar_jadwal_review_access_config',
        judul: 'Tinjau Tukar Jadwal',
        ikon: 'bi-arrow-left-right',
        keterangan:
            'Menyetujui atau menolak pengajuan tukar jadwal PBM dan piket, membatalkan '
            + 'pengajuan orang lain, dan menelusuri pengajuan milik guru lain. Dipisahkan dari '
            + '"Kelola Jadwal": menyusun jadwal dan menyetujui pertukaran adalah dua wewenang '
            + 'berbeda. CATATAN: WKM Akademik dan Kurikulum dulu memegang ini secara melekat di '
            + 'kode; sekarang perlu ditunjuk di sini. Guru tetap bisa mengajukan dan menanggapi '
            + 'pertukaran yang melibatkan dirinya tanpa ditunjuk.',
        grup: 'Jadwal',
    },
    // ─── IZIN GURU ──────────────────────────────────────────────────────
    {
        settingKey: 'izin_guru_approval_access_config',
        judul: 'Setujui Izin & Sakit',
        ikon: 'bi-check2-square',
        keterangan:
            'Menyetujui atau menolak pengajuan Izin dan Sakit di halaman Izin Guru. CATATAN: '
            + 'role KAMAD dulu memegang ini secara melekat di kode; sekarang perlu ditunjuk di '
            + 'sini. Setiap pegawai tetap bisa mengajukan izin untuk dirinya sendiri tanpa '
            + 'ditunjuk.',
        grup: 'Izin Guru',
    },
    {
        settingKey: 'izin_guru_dinas_access_config',
        judul: 'Verifikasi Dinas Luar',
        ikon: 'bi-briefcase-fill',
        keterangan:
            'Memverifikasi pengajuan Dinas Luar. Dipisahkan dari persetujuan Izin & Sakit '
            + 'karena keduanya memang wewenang berbeda. CATATAN: dulu melekat pada OP_IZINGURU.',
        grup: 'Izin Guru',
    },
    {
        settingKey: 'izin_guru_kelola_access_config',
        judul: 'Kelola Semua Pengajuan',
        ikon: 'bi-folder-check',
        keterangan:
            'Melihat, menyunting, dan menghapus pengajuan izin milik siapa pun, termasuk yang '
            + 'sudah diproses. Pemegangnya otomatis juga boleh menyetujui Izin/Sakit dan '
            + 'memverifikasi Dinas Luar. CATATAN: dulu melekat pada OP_IZINGURU.',
        grup: 'Izin Guru',
    },
    // ─── KINERJA GURU ───────────────────────────────────────────────────
    {
        settingKey: 'kinerja_guru_cetak_rekap_access_config',
        judul: 'Cetak Rekap 10 Besar',
        ikon: 'bi-printer-fill',
        keterangan: 'Mencetak rekapan 10 besar kinerja guru secara detail (memuat rincian insiden dan status izin/sakit guru).',
        grup: 'Kinerja Guru',
    },
    // ─── ABSENSI ────────────────────────────────────────────────────────
    {
        settingKey: 'absensi_access_config',
        judul: 'Kelola Absensi (Tab Kelola)',
        ikon: 'bi-journal-check',
        keterangan: 'Daftar role dan pengguna yang diberikan akses ke Tab Kelola pada modul Absensi.',
        grup: 'Absensi',
    },
    // ─── SURVEI ─────────────────────────────────────────────────────────
    {
        settingKey: 'pengembangan_diri_access_config',
        judul: 'Kelola Survei Pengembangan Diri',
        ikon: 'bi-clipboard-data-fill',
        keterangan: 'Role dan pengguna yang boleh melihat rekap dan menghapus respon survei Pengembangan Diri. '
            + 'Hanya ADMIN yang melekat di kode -- tidak ada role operator bawaan, karena di basis data tidak ada '
            + 'role operator yang cocok untuk survei ini.',
        grup: 'Lainnya',
    },
    // ─── MASTER DATA, PER TAB ─────────────────────────────────────────────────
    {
        settingKey: 'master_tahun_ajaran_access_config',
        judul: 'Tahun Ajaran',
        ikon: 'bi-calendar-range-fill',
        keterangan: 'Menambah, mengubah, menghapus tahun ajaran & semester, serta menyalakan periode aktif.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_siswa_access_config',
        judul: 'Siswa',
        ikon: 'bi-people-fill',
        keterangan: 'Data induk siswa, termasuk kolom pribadi: NIK, tempat & tanggal lahir, nama dan nomor HP orang tua, alamat, asal sekolah.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_guru_access_config',
        judul: 'Guru & Tendik',
        ikon: 'bi-person-vcard-fill',
        keterangan: 'Data induk pegawai (kedua tab sekaligus — satu tabel, dibedakan jenis pegawai), termasuk kolom pribadi: alamat, nomor HP, tanggal lahir, riwayat pendidikan, dan nomor rekening.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_kode_guru_access_config',
        judul: 'Kode Guru',
        ikon: 'bi-person-badge-fill',
        keterangan: 'Kode singkat pegawai yang dipakai pada penyusunan jadwal.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_mapel_access_config',
        judul: 'Mata Pelajaran',
        ikon: 'bi-book-fill',
        keterangan: 'Daftar mata pelajaran & kelompoknya, termasuk pemetaan mapel ke kelas dan guru pengampu.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_kelas_access_config',
        judul: 'Kelas',
        ikon: 'bi-building-fill',
        keterangan: 'Rombongan belajar: nama kelas, tingkat, program, dan kode.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_ruangan_access_config',
        judul: 'Ruangan',
        ikon: 'bi-door-open-fill',
        keterangan: 'Daftar ruangan pelaksanaan kegiatan dan klinik: nama ruangan, kode, lokasi/gedung, kapasitas, dan keterangan.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_waktu_access_config',
        judul: 'Waktu (Jam Pelajaran)',
        ikon: 'bi-clock-fill',
        keterangan: 'Jam pelajaran per hari & program, termasuk penanda jam istirahat.',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_jp_mapel_access_config',
        judul: 'JP Mapel',
        ikon: 'bi-hourglass-split',
        keterangan: 'Alokasi jam pelajaran per mapel & tingkat kelas (intra dan kokurikuler).',
        grup: 'Master Data',
    },
    {
        settingKey: 'master_ekskul_access_config',
        judul: 'Ekstrakurikuler',
        ikon: 'bi-volleyball',
        keterangan: 'Daftar ekstrakurikuler: menambah, mengubah, menghapus. CATATAN: WKM Kesiswaan dulu memegang ini secara melekat di kode; sekarang perlu ditunjuk di sini.',
        grup: 'Master Data',
    },
    // ─── PENGATURAN DATA, PER TAB ─────────────────────────────────────────────
    {
        settingKey: 'pengaturan_data_siswa_kelas_access_config',
        judul: 'Siswa Kelas',
        ikon: 'bi-people',
        keterangan: 'Menambah, mengubah, menghapus penempatan siswa ke kelas, termasuk impor massal per rombel.',
        grup: 'Pengaturan Data',
    },
    {
        settingKey: 'pengaturan_data_guru_mapel_access_config',
        judul: 'Guru Mapel',
        ikon: 'bi-book',
        keterangan: 'Menambah, mengubah, menghapus pemetaan guru ke mata pelajaran yang diampunya.',
        grup: 'Pengaturan Data',
    },
    {
        settingKey: 'pengaturan_data_ekskul_siswa_access_config',
        judul: 'Siswa Ekskul',
        ikon: 'bi-volleyball',
        keterangan: 'Mengelola keanggotaan siswa pada ekstrakurikuler dari sisi pengelola. WKM Kesiswaan dulu memegang ini secara melekat di kode; sekarang perlu ditunjuk di sini. Pendaftaran mandiri oleh siswa sendiri tidak dipengaruhi.',
        grup: 'Pengaturan Data',
    },
    {
        settingKey: 'pengaturan_data_relasi_ortu_access_config',
        judul: 'Relasi Orang Tua',
        ikon: 'bi-people-fill',
        keterangan: 'Melihat dan mengelola tautan akun orang tua ke siswa: menautkan, mengubah status keluarga, menghapus relasi, dan mencari siswa untuk form tambah.',
        grup: 'Pengaturan Data',
    },
    {
        settingKey: 'pengaturan_data_dropdown_access_config',
        judul: 'Dropdown',
        ikon: 'bi-list-columns',
        keterangan: 'Mengelola daftar pilihan yang dipakai dropdown di seluruh aplikasi: kategori kehadiran, golongan, pangkat, jenis surat, dan lainnya.',
        grup: 'Pengaturan Data',
    },
    {
        settingKey: 'pengaturan_data_ganti_massal_access_config',
        judul: 'Ganti Data Massal',
        ikon: 'bi-arrow-repeat',
        keterangan:
            'Mencari sebuah nilai di seluruh basis data lalu menggantinya berikut seluruh '
            + 'kolom lain yang menyimpannya — dipakai untuk membetulkan salah tulis nama, NIP, '
            + 'atau NISN. Berikan hanya kepada yang benar-benar perlu: daftar kolom yang boleh '
            + 'diganti mencakup role, username, dan email pada tabel users.',
        grup: 'Pengaturan Data',
    },
    // ── Halaman Pengaturan Tugas ────────────────────────────────────────────
    {
        settingKey: 'pengaturan_tugas_wali_kelas_access_config',
        judul: 'Wali Kelas',
        ikon: 'bi-person-workspace',
        keterangan: 'Menetapkan dan mencabut wali kelas per rombel. Menentukan role WALI_KELAS, yang membuka data absensi dan nilai kelas yang diampu.',
        grup: 'Pengaturan Tugas',
    },
    {
        settingKey: 'pengaturan_tugas_guru_asuh_access_config',
        judul: 'Guru Asuh',
        ikon: 'bi-heart-fill',
        keterangan: 'Mengelola siswa asuh untuk SEMUA guru, termasuk pengosongan massal. Tanpa ini, guru tetap bisa mengurus siswa asuhnya sendiri.',
        grup: 'Pengaturan Tugas',
    },
    {
        settingKey: 'pengaturan_tugas_ploting_access_config',
        judul: 'Tugas Tambahan',
        ikon: 'bi-person-vcard',
        keterangan:
            'Menetapkan dan mencabut tugas tambahan. Berikan hanya kepada yang benar-benar perlu: '
            + 'tabel ini menentukan role tugas (WALI_KELAS, PEMBINA_EKSKUL) yang ikut dihitung saat '
            + 'login, jadi menulis di sini berarti memberi atau mencabut hak akses. Penulisan jurnal '
            + 'harian oleh pemegang tugasnya sendiri tidak dipengaruhi pengaturan ini.',
        grup: 'Pengaturan Tugas',
    },
    {
        settingKey: 'pengaturan_tugas_pembina_ekskul_access_config',
        judul: 'Pembina Ekskul',
        ikon: 'bi-people-fill',
        keterangan: 'Menetapkan dan mencabut pembina ekstrakurikuler. Ikut menentukan role PEMBINA_EKSKUL. Hanya ADMIN yang melekat di kode — WKM Kesiswaan kini perlu ditunjuk di sini.',
        grup: 'Pengaturan Tugas',
    },
    // ─── INFORMASI ──────────────────────────────────────────────────────
    {
        settingKey: 'pengumuman_access_config',
        judul: 'Kelola Pengumuman',
        ikon: 'bi-megaphone-fill',
        keterangan: 'Daftar role dan pengguna yang diberikan akses untuk mengelola pengumuman (tambah, edit, pin, hapus).',
        grup: 'Informasi',
        peranBawaan: ['OP_PENGUMUMAN'],
    },
    {
        settingKey: 'informasi_access_config', judul: 'Pengelola Semua Folder',
        ikon: 'bi-folder-fill', grup: 'Informasi',
        keterangan: 'Akses umum ke semua divisi Informasi. Penunjukan ini tetap berlaku di samping pengaturan per divisi di bawah.',
    },
    {
        settingKey: 'informasi_akademik_access_config',
        judul: 'Kelola Folder Akademik',
        ikon: 'bi-mortarboard-fill',
        keterangan: 'Role WKM_AKADEMIK memiliki akses bawaan. Tambahkan role atau pengguna khusus untuk mengelola folder & dokumen kategori Akademik.',
        peranBawaan: ['WKM_AKADEMIK'],
        grup: 'Informasi',
    },
    {
        settingKey: 'informasi_keasramaan_access_config',
        judul: 'Kelola Folder Keasramaan',
        ikon: 'bi-building-fill',
        keterangan: 'Role WKM_KEASRAMAAN memiliki akses bawaan. Tambahkan role atau pengguna khusus untuk mengelola folder & dokumen kategori Keasramaan.',
        peranBawaan: ['WKM_KEASRAMAAN'],
        grup: 'Informasi',
    },
    {
        settingKey: 'informasi_kesiswaan_access_config',
        judul: 'Kelola Folder Kesiswaan',
        ikon: 'bi-people-fill',
        keterangan: 'Role WKM_KESISWAAN memiliki akses bawaan. Tambahkan role atau pengguna khusus untuk mengelola folder & dokumen kategori Kesiswaan.',
        peranBawaan: ['WKM_KESISWAAN'],
        grup: 'Informasi',
    },
    {
        settingKey: 'informasi_umum_access_config',
        judul: 'Kelola Folder Umum',
        ikon: 'bi-info-circle-fill',
        keterangan: 'Role WKM_HUMAS memiliki akses bawaan. Tambahkan role atau pengguna khusus untuk mengelola folder & dokumen kategori Umum.',
        peranBawaan: ['WKM_HUMAS'],
        grup: 'Informasi',
    },
    // ─── AGENDA MADRASAH ────────────────────────────────────────────────
    {
        settingKey: 'agenda_access_config',
        judul: 'Kelola Agenda',
        ikon: 'bi-calendar-event-fill',
        keterangan: 'Role OP_AGENDA memiliki akses bawaan. Tambahkan role atau pengguna khusus untuk mengelola agenda madrasah (tambah, edit, hapus agenda, kategori, dan foto).',
        peranBawaan: ['OP_AGENDA'],
        grup: 'Agenda Madrasah',
    },
    {
        settingKey: 'libur_access_config',
        judul: 'Kelola Data Libur',
        ikon: 'bi-calendar-x-fill',
        keterangan: 'Role OP_JURNAL memiliki akses bawaan. Tambahkan role atau pengguna khusus untuk mengelola kalender dan penetapan hari libur madrasah.',
        peranBawaan: ['OP_JURNAL'],
        grup: 'Agenda Madrasah',
    },
    // ─── NOTULENSI RAPAT ────────────────────────────────────────────────
    {
        settingKey: 'notulensi_access_config',
        judul: 'Pengelola Notulensi Rapat',
        ikon: 'bi-journal-check',
        keterangan: 'Role dan pengguna yang berwenang menambah, mengubah, dan menghapus catatan serta poin-poin hasil rapat.',
        grup: 'Notulensi Rapat',
    },
    // ─── BANK DATA ──────────────────────────────────────────────────────
    {
        settingKey: 'bank_data.kelola',
        isCapability: true,
        judul: 'Pengelola Bank Data',
        ikon: 'bi-database-fill-gear',
        keterangan: 'Menyalakan dataset, memilih kolom yang boleh keluar, dan mengelola konfigurasi Bank Data.',
        grup: 'Bank Data',
    },
];

/** Ikon per grup — dipakai di header grup. */
const GRUP_IKON: Record<string, string> = {
    'Klinik Pembelajaran': 'bi-plus-square-fill',
    'Pusat Dokumen': 'bi-folder-fill',
    'Guru Asuh': 'bi-person-heart',
    'Jurnal Pembelajaran': 'bi-book-fill',
    'Jadwal': 'bi-calendar-week-fill',
    'Izin Guru': 'bi-calendar-plus',
    'Absensi': 'bi-check-square-fill',
    'Master Data': 'bi-database-fill',
    'Pengaturan Data': 'bi-sliders',
    'Pengaturan Tugas': 'bi-calendar-plus-fill',
    'Informasi': 'bi-megaphone-fill',
    'Agenda Madrasah': 'bi-calendar-event-fill',
    'Notulensi Rapat': 'bi-journal-check',
    'Bank Data': 'bi-database-fill-gear',
    'Lainnya': 'bi-grid-fill',
};

/** Urutan tetap supaya grup tidak melompat-lompat. */
const GRUP_ORDER = [
    'Klinik Pembelajaran',
    'Pusat Dokumen',
    'Guru Asuh',
    'Jurnal Pembelajaran',
    'Jadwal',
    'Izin Guru',
    'Kinerja Guru',
    'Absensi',
    'Master Data',
    'Pengaturan Data',
    'Pengaturan Tugas',
    'Informasi',
    'Agenda Madrasah',
    'Notulensi Rapat',
    'Bank Data',
    'Lainnya',
];

/** Selalu punya akses penuh; tidak ditawarkan & tidak bisa dicabut dari sini. */
const ROLE_ADMIN = ['ADMIN', 'ADMINISTRATOR'];
const KONFIG_AWAL: AccessConfig = { allowedRoles: [...ROLE_ADMIN], allowedUsers: [] };

/** Modul yang konfigurasinya gagal dimuat — penyimpanannya ditahan. */
type GagalMuat = Set<string>;

function parseKonfig(nilai: unknown): AccessConfig {
    let raw: unknown = nilai;
    if (typeof raw === 'string') {
        raw = JSON.parse(raw);
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Format konfigurasi akses tidak valid');
    const config = raw as Record<string, unknown>;
    if (!Array.isArray(config.allowedRoles) || !Array.isArray(config.allowedUsers)) throw new Error('Daftar izin tidak valid');
    return {
        capabilityManaged: config.capabilityManaged === true,
        allowedRoles: Array.isArray(config.allowedRoles)
            ? config.allowedRoles.filter((role): role is string => typeof role === 'string').map(role => role.trim().toUpperCase()).filter(Boolean)
            : [...ROLE_ADMIN],
        allowedUsers: Array.isArray(config.allowedUsers)
            ? config.allowedUsers.filter((user): user is UserAccessItem =>
                !!user && typeof user === 'object' && ('id' in user || 'nip' in user))
                .map(user => ({ ...user, id: String(user.id || `nip:${user.nip}`), nama: user.nama || user.nip || `User #${user.id}` }))
            : [],
    };
}

const configSnapshot = (cfg: AccessConfig) => JSON.stringify({ roles: [...cfg.allowedRoles].sort(), users: cfg.allowedUsers.map(u => String(u.id)).sort(), revokes: (cfg.revokedUsers || []).map(u => String(u.id)).sort() });

type StatusFilter = 'all' | 'extra' | 'dirty' | 'failed';

/** Fitur turunan yang ikut menerima akses dari kartu induknya. */
const SUMBER_WARISAN: Record<string, string> = {
    jurnal_input_access_config: 'jurnal_access_config',
    jurnal_review_banding_access_config: 'jurnal_access_config',
    jurnal_generate_access_config: 'jurnal_access_config',
    informasi_akademik_access_config: 'informasi_access_config',
    informasi_keasramaan_access_config: 'informasi_access_config',
    informasi_kesiswaan_access_config: 'informasi_access_config',
    informasi_umum_access_config: 'informasi_access_config',
};

export default function FeatureAccessTab({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void } = {}) {
    const [loading, setLoading] = useState(true);
    const [savingKey, setSavingKey] = useState<string | null>(null);

    /** Konfigurasi per modul, dikunci `settingKey`. */
    const [konfig, setKonfig] = useState<Record<string, AccessConfig>>({});
    const [gagalMuat, setGagalMuat] = useState<GagalMuat>(new Set());
    const [savedSnapshots, setSavedSnapshots] = useState<Record<string, string>>({});
    const loadId = useRef(0);

    const [dbRoles, setDbRoles] = useState<RoleApiItem[]>([]);
    const [rawUserList, setRawUserList] = useState<UserApiItem[]>([]);


    /** Pencarian, saringan, dan fitur yang sedang dibuka. */
    const [search, setSearch] = useState('');
    const [filterGrup, setFilterGrup] = useState<string | null>(null);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
    const [selectedKey, setSelectedKey] = useState<string>(MODUL[0].settingKey);
    /** Mobile: fitur yang dibuka di lembar bawah. */
    const [sheetKey, setSheetKey] = useState<string | null>(null);
    const isMobile = useIsMobile();

    const muatSemua = useCallback(async () => {
        const request = ++loadId.current;
        try {
            setLoading(true);
            const [usersRes, rolesRes, ssAllRes] = await Promise.all([
                fetch('/api/admin/users').then(r => r.json()).catch(() => ({})),
                fetch('/api/admin/roles').then(r => r.json()).catch(() => ({})),
                fetch('/api/site-settings').then(r => r.json()).catch(() => ({})),
            ]);

            const usersList: UserApiItem[] = usersRes.ok && Array.isArray(usersRes.data) ? usersRes.data : [];
            if (request !== loadId.current) return;
            if (usersRes.ok && Array.isArray(usersRes.data)) setRawUserList(usersRes.data);
            if (rolesRes.ok && Array.isArray(rolesRes.data)) setDbRoles(rolesRes.data);

            const allSettings: any[] = ssAllRes.ok && Array.isArray(ssAllRes.data) ? ssAllRes.data : [];
            const settingsMap = new Map<string, any>(allSettings.map((s: any) => [s.key, s]));

            // Muat grants kapabilitas khusus untuk modul bertanda isCapability
            const capResList = await Promise.all(
                MODUL.filter(m => m.isCapability).map(async (m) => {
                    const res = await fetch(`/api/admin/capabilities?capability=${encodeURIComponent(m.settingKey)}`).then(r => r.json()).catch(() => ({}));
                    return { key: m.settingKey, res };
                })
            );
            const capMap = new Map(capResList.map(c => [c.key, c.res]));

            const hasil: Record<string, AccessConfig> = {};
            const gagal = new Set<string>();

            for (const m of MODUL) {
                const kunci = m.settingKey;
                const settingRow = settingsMap.get(kunci);
                if (!usersRes.ok || !Array.isArray(usersRes.data) || !rolesRes.ok || !Array.isArray(rolesRes.data) || !ssAllRes.ok || !Array.isArray(ssAllRes.data)) gagal.add(kunci);
                try {
                if (m.isCapability) {
                    const capJson = capMap.get(kunci);
                    if (!capJson?.ok || !Array.isArray(capJson.roles) || !Array.isArray(capJson.grants) || !Array.isArray(capJson.revokes)) gagal.add(kunci);
                    let capUsers: UserAccessItem[] = [];
                    if (capJson?.ok && Array.isArray(capJson.grants)) {
                        const grantedIds = capJson.grants.map((g: { user_id: string | number }) => String(g.user_id));
                        capUsers = grantedIds.map((id: string) => {
                            const found = usersList.find(u => String(u.id || u.user_id) === id);
                            return {
                                id,
                                nama: found?.nama || found?.name || found?.nama_lengkap || `User #${id}`,
                                role: found?.role || (Array.isArray(found?.roles) ? found.roles[0] : ''),
                                nip: found?.nip || found?.nisn || '',
                                username: found?.username || '',
                            };
                        });
                    }

                    const ssCfg = settingRow ? parseKonfig(settingRow.value) : { ...KONFIG_AWAL };
                    const revokedUsers: UserAccessItem[] = (Array.isArray(capJson?.revokes) ? capJson.revokes : []).map((entry: { user_id: string; nama?: string }) => {
                        const found = usersList.find(u => String(u.id || u.user_id) === String(entry.user_id));
                        return { id: String(entry.user_id), nama: found?.nama || entry.nama || `User #${entry.user_id}` };
                    });
                    const capRoles: string[] = Array.isArray(capJson?.roles) ? capJson.roles : [];
                    const managed = ssCfg.capabilityManaged === true;
                    const legacyUsers = managed ? [] : ssCfg.allowedUsers.map(u => {
                        if (/^\d+$/.test(String(u.id))) return u;
                        const found = u.nip ? usersList.find(candidate => String(candidate.nip || candidate.nisn || '') === String(u.nip)) : undefined;
                        if (!found) throw new Error('Penunjukan lama belum dapat dicocokkan ke akun pengguna');
                        return { ...u, id: String(found.id || found.user_id) };
                    });
                    const mergedUsers = [...new Map([...legacyUsers, ...capUsers].map(u => [String(u.id), u])).values()].filter(u => !revokedUsers.some(r => r.id === String(u.id)));
                    hasil[kunci] = {
                        allowedRoles: [...new Set([...(managed ? ROLE_ADMIN : ssCfg.allowedRoles), ...capRoles])],
                        allowedUsers: mergedUsers,
                        revokedUsers,
                        legacyPending: !managed && (ssCfg.allowedRoles.some(r => !ROLE_ADMIN.includes(r) && !capRoles.includes(r)) || mergedUsers.some(u => !capUsers.some(c => c.id === u.id))),
                    };
                } else {
                    if (settingRow) {
                        hasil[kunci] = parseKonfig(settingRow.value);
                    } else if (ssAllRes.ok) {
                        hasil[kunci] = { ...KONFIG_AWAL };
                    } else {
                        hasil[kunci] = { ...KONFIG_AWAL };
                        gagal.add(kunci);
                    }
                }
                } catch {
                    hasil[kunci] = { ...KONFIG_AWAL };
                    gagal.add(kunci);
                }
            }
            if (request !== loadId.current) return;
            setKonfig(hasil);
            setSavedSnapshots(Object.fromEntries(Object.entries(hasil).map(([key, cfg]) => [key, configSnapshot(cfg)])));
            setGagalMuat(gagal);
        } catch (err) {
            console.error(err);
            if (request === loadId.current) setGagalMuat(new Set(MODUL.map(m => m.settingKey)));
        } finally {
            if (request === loadId.current) setLoading(false);
        }
    }, []);

    useEffect(() => { void muatSemua(); return () => { loadId.current++; }; }, [muatSemua]);
    const dirty = Object.entries(konfig).some(([key, cfg]) => savedSnapshots[key] !== configSnapshot(cfg));
    useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

    const roleOptions: Option[] = useMemo(() => {
        return dbRoles
            .filter(r => !ROLE_ADMIN.includes(String(r.name || r.role || '').toUpperCase()))
            .map(r => {
                const name = String(r.name || r.role || '').toUpperCase();
                return {
                    value: name,
                    label: formatRoleDisplay(name),
                    subLabel: r.description ? r.description : `Role ID: ${name}`,
                };
            });
    }, [dbRoles]);

    const userOptions: Option[] = useMemo(() => {
        const options = rawUserList.map(u => {
            const roleStr = u.role || (Array.isArray(u.roles) ? u.roles[0] : '');
            const formattedRole = roleStr ? formatRoleDisplay(roleStr) : '';
            return {
                value: String(u.id || u.user_id || ''),
                label: u.nama || u.name || u.nama_lengkap || u.username || 'User',
                subLabel: u.nip ? `NIP: ${u.nip}` : u.nisn ? `NISN: ${u.nisn}` : formattedRole ? `Role: ${formattedRole}` : '',
            };
        });
        const known = new Set(options.map(o => o.value));
        for (const cfg of Object.values(konfig)) for (const user of [...cfg.allowedUsers, ...(cfg.revokedUsers || [])]) {
            const id = String(user.id);
            if (!known.has(id)) { known.add(id); options.push({ value: id, label: user.nama || `User #${id}`, subLabel: user.nip || 'Penunjukan tersimpan' }); }
        }
        return options;
    }, [rawUserList, konfig]);

    const ubahRole = (m: ModulItem, dipilih: string | number | (string | number)[]) => {
        const nilai = (Array.isArray(dipilih) ? dipilih : [dipilih]).map(String).filter(Boolean);
        const defaults = [...ROLE_ADMIN, ...(m.peranBawaan || [])];
        setKonfig(prev => ({
            ...prev,
            [m.settingKey]: {
                ...prev[m.settingKey],
                allowedRoles: Array.from(new Set([...defaults, ...nilai])),
                allowedUsers: prev[m.settingKey]?.allowedUsers ?? [],
            },
        }));
    };

    const ubahUser = (settingKey: string, dipilih: string | number | (string | number)[], revoke = false) => {
        const ids = (Array.isArray(dipilih) ? dipilih : [dipilih]).map(String).filter(Boolean);
        setKonfig(prev => {
            const lama = (revoke ? prev[settingKey]?.revokedUsers : prev[settingKey]?.allowedUsers) ?? [];
            const baru: UserAccessItem[] = ids.map(id => {
                const ada = lama.find(u => String(u.id) === id);
                if (ada) return ada;
                const found = rawUserList.find(u => String(u.id || u.user_id) === id);
                return {
                    id,
                    nama: found?.nama || found?.name || found?.nama_lengkap || 'Pengguna',
                    role: found?.role || (Array.isArray(found?.roles) ? found.roles[0] : ''),
                    nip: found?.nip || found?.nisn || '',
                    username: found?.username || '',
                };
            });
            return {
                ...prev,
                [settingKey]: {
                    ...prev[settingKey],
                    allowedRoles: prev[settingKey]?.allowedRoles ?? [...ROLE_ADMIN],
                    allowedUsers: revoke ? (prev[settingKey]?.allowedUsers || []).filter(u => !ids.includes(String(u.id))) : baru,
                    revokedUsers: revoke ? baru : (prev[settingKey]?.revokedUsers || []).filter(u => !ids.includes(String(u.id))),
                },
            };
        });
    };

    const simpan = async (m: ModulItem) => {
        if (savingKey) return;
        if (gagalMuat.has(m.settingKey)) {
            Swal.fire(
                'Tidak bisa menyimpan',
                `Konfigurasi "${m.judul}" gagal dimuat, jadi yang tampil di layar belum tentu sama dengan yang tersimpan. Muat ulang halaman lebih dulu — menyimpan sekarang berisiko menghapus penunjukan yang sudah ada.`,
                'warning',
            );
            return;
        }

        setSavingKey(m.settingKey);
        try {
            const currentCfg = konfig[m.settingKey] ?? KONFIG_AWAL;
            const defaults = [...ROLE_ADMIN, ...(m.peranBawaan || [])];
            const mergedRoles = Array.from(new Set([...defaults, ...(currentCfg.allowedRoles || [])]));
            const payloadValue = {
                allowedRoles: mergedRoles,
                allowedUsers: currentCfg.allowedUsers || [],
            };

            const res = await fetch(m.isCapability ? '/api/admin/capabilities' : '/api/site-settings', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(m.isCapability ? {
                    capability: m.settingKey, roles: mergedRoles,
                    userIds: currentCfg.allowedUsers.map(u => String(u.id)),
                    revokedUserIds: (currentCfg.revokedUsers || []).map(u => String(u.id)),
                } : {
                    key: m.settingKey,
                    value: JSON.stringify(payloadValue),
                    label: `Pengaturan Akses ${m.judul}`,
                    description: m.keterangan,
                }),
            });
            const json = await res.json();
            if (!res.ok || !json.ok) throw new Error(json.message || json.error || 'Gagal menyimpan pengaturan');

            const saved = { ...currentCfg, ...payloadValue, legacyPending: false, capabilityManaged: !!m.isCapability };
            setKonfig(prev => ({ ...prev, [m.settingKey]: saved }));
            setSavedSnapshots(prev => ({ ...prev, [m.settingKey]: configSnapshot(saved) }));
            Swal.fire('Berhasil!', `Hak akses ${m.judul} berhasil disimpan.`, 'success');
        } catch (err: unknown) {
            Swal.fire('Error', err instanceof Error ? err.message : 'Terjadi kesalahan', 'error');
        } finally {
            setSavingKey(null);
        }
    };

    /** Ringkasan satu fitur — dipakai di daftar maupun panel detail. */
    const ringkas = (m: ModulItem) => {
        const cfg = konfig[m.settingKey] ?? KONFIG_AWAL;
        const bawaan = [...ROLE_ADMIN, ...(m.peranBawaan || [])];
        const roleTerpilih = cfg.allowedRoles.filter(r => !bawaan.includes(String(r).toUpperCase()));
        const userTerpilih = cfg.allowedUsers;
        const dikecualikan = cfg.revokedUsers || [];
        const berubah = savedSnapshots[m.settingKey] !== configSnapshot(cfg);
        const gagal = gagalMuat.has(m.settingKey);
        const sourceKey = SUMBER_WARISAN[m.settingKey] || null;
        const sourceCfg = sourceKey ? konfig[sourceKey] : null;
        const warisanRole = sourceCfg ? sourceCfg.allowedRoles.filter(r => !ROLE_ADMIN.includes(r.toUpperCase())) : [];
        const warisanUser = sourceCfg ? sourceCfg.allowedUsers.map(u => u.nama) : [];
        const bagian: string[] = [];
        if (roleTerpilih.length) bagian.push(`${roleTerpilih.length} role`);
        if (userTerpilih.length) bagian.push(`${userTerpilih.length} pengguna`);
        if (dikecualikan.length) bagian.push(`${dikecualikan.length} dikecualikan`);
        const teks = gagal ? 'Gagal dimuat' : bagian.length ? bagian.join(' · ') : 'Hanya bawaan';
        return { cfg, bawaan, roleTerpilih, userTerpilih, dikecualikan, berubah, gagal, sourceKey, warisanRole, warisanUser, teks, punyaTambahan: bagian.length > 0 };
    };

    /** Bangun pengelompokan: { grupName → ModulItem[] } */
    const groupedModuls = useMemo(() => {
        const map = new Map<string, ModulItem[]>();
        const q = search.toLowerCase().trim();
        for (const m of MODUL) {
            const r = ringkas(m);
            if (statusFilter === 'dirty' && !r.berubah) continue;
            if (statusFilter === 'extra' && !r.punyaTambahan) continue;
            if (statusFilter === 'failed' && !r.gagal) continue;
            if (filterGrup && m.grup !== filterGrup) continue;
            if (q) {
                // Cocokkan juga nama role / pengguna yang diberi akses: "fitur apa saja milik Andi?"
                const teksCari = [
                    m.judul, m.keterangan, m.grup,
                    ...r.cfg.allowedRoles.map(x => `${x} ${formatRoleDisplay(x)}`),
                    ...r.userTerpilih.map(u => u.nama || ''),
                    ...r.dikecualikan.map(u => u.nama || ''),
                ].join(' ').toLowerCase();
                if (!teksCari.includes(q)) continue;
            }
            if (!map.has(m.grup)) map.set(m.grup, []);
            map.get(m.grup)!.push(m);
        }
        const sorted: [string, ModulItem[]][] = [];
        for (const g of GRUP_ORDER) if (map.has(g)) sorted.push([g, map.get(g)!]);
        for (const [g, items] of map) if (!GRUP_ORDER.includes(g)) sorted.push([g, items]);
        return sorted;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [search, filterGrup, statusFilter, savedSnapshots, konfig, gagalMuat]);

    /** Daftar semua grup unik (untuk filter). */
    const allGroups = useMemo(() => {
        const result: string[] = [];
        for (const g of [...new Set([...GRUP_ORDER, ...MODUL.map(m => m.grup)])]) {
            if (MODUL.some(m => m.grup === g) && !result.includes(g)) result.push(g);
        }
        return result;
    }, []);

    const toggleGroup = (grup: string) => {
        setCollapsedGroups(prev => {
            const next = new Set(prev);
            if (next.has(grup)) next.delete(grup); else next.add(grup);
            return next;
        });
    };

    const visibleModuls = groupedModuls.flatMap(([, items]) => items);
    const dirtyCount = MODUL.filter(m => savedSnapshots[m.settingKey] !== configSnapshot(konfig[m.settingKey] ?? KONFIG_AWAL)).length;

    // Desktop: bila fitur terpilih tersaring keluar, pindah ke fitur pertama yang tampil.
    useEffect(() => {
        if (isMobile || !visibleModuls.length) return;
        if (!visibleModuls.some(m => m.settingKey === selectedKey)) setSelectedKey(visibleModuls[0].settingKey);
    }, [isMobile, visibleModuls, selectedKey]);

    const batalkan = (m: ModulItem) => {
        const snap = savedSnapshots[m.settingKey];
        if (!snap) return;
        const s = JSON.parse(snap) as { roles: string[]; users: string[]; revokes: string[] };
        setKonfig(prev => {
            const cur = prev[m.settingKey] ?? KONFIG_AWAL;
            const semuaUser = new Map<string, UserAccessItem>();
            [...cur.allowedUsers, ...(cur.revokedUsers || [])].forEach(u => semuaUser.set(String(u.id), u));
            const ambil = (id: string): UserAccessItem => {
                const ada = semuaUser.get(id);
                if (ada) return ada;
                const found = rawUserList.find(u => String(u.id || u.user_id) === id);
                return { id, nama: found?.nama || found?.name || found?.nama_lengkap || `User #${id}` };
            };
            return { ...prev, [m.settingKey]: { ...cur, allowedRoles: s.roles, allowedUsers: s.users.map(ambil), revokedUsers: s.revokes.map(ambil) } };
        });
    };

    if (loading) return <PageLoader minHeight="300px" dotsOnly size={18} />;

    const statusChips: { key: StatusFilter; label: string; count?: number }[] = [
        { key: 'all', label: 'Semua' },
        { key: 'extra', label: 'Ada tambahan' },
        { key: 'dirty', label: 'Belum disimpan', count: dirtyCount },
        ...(gagalMuat.size ? [{ key: 'failed' as StatusFilter, label: 'Gagal dimuat', count: gagalMuat.size }] : []),
    ];

    /** Isi detail satu fitur — sama untuk panel kanan (desktop) dan lembar bawah (mobile). */
    const renderDetail = (m: ModulItem) => {
        const r = ringkas(m);
        const kunci = r.gagal || !!savingKey;
        const filteredRoleOptions = roleOptions.filter(opt => !(m.peranBawaan || []).includes(String(opt.value).toUpperCase()));
        const sumberJudul = r.sourceKey ? MODUL.find(x => x.settingKey === r.sourceKey)?.judul || r.sourceKey : '';
        return (
            <div className="fx-detail">
                {r.gagal && <p role="alert" className="fx-alert">Konfigurasi fitur ini belum berhasil dimuat. Gunakan Coba lagi sebelum mengubah izin.</p>}
                {r.cfg.legacyPending && <p className="fx-alert fx-alert--warn">Penunjukan lama turut dimuat. Simpan fitur ini untuk menyelaraskannya dengan izin server.</p>}

                <section className="fx-sec">
                    <h4 className="fx-secTitle"><i className="bi bi-lock"></i> Bawaan sistem — selalu boleh</h4>
                    <div className="fx-chips">
                        {['ADMIN', ...(m.peranBawaan || [])].map(x => <span key={x} className="fx-chip fx-chip--lock">{formatRoleDisplay(x)}</span>)}
                    </div>
                </section>

                {r.sourceKey && (
                    <section className="fx-sec">
                        <h4 className="fx-secTitle"><i className="bi bi-arrow-return-right"></i> Diwarisi dari &ldquo;{sumberJudul}&rdquo;</h4>
                        <div className="fx-chips">
                            {r.warisanRole.length + r.warisanUser.length === 0
                                ? <span className="fx-muted">Belum ada penunjukan.</span>
                                : <>
                                    {r.warisanRole.map(x => <span key={`r-${x}`} className="fx-chip fx-chip--lock">{formatRoleDisplay(x)}</span>)}
                                    {r.warisanUser.map((x, i) => <span key={`u-${i}`} className="fx-chip fx-chip--lock"><i className="bi bi-person"></i>{x}</span>)}
                                </>}
                        </div>
                    </section>
                )}

                <section className="fx-sec">
                    <h4 className="fx-secTitle"><i className="bi bi-people"></i> Role tambahan</h4>
                    {r.roleTerpilih.length > 0 && (
                        <div className="fx-chips">
                            {r.roleTerpilih.map(x => (
                                <span key={x} className="fx-chip fx-chip--on">
                                    {formatRoleDisplay(x)}
                                    <button type="button" aria-label={`Hapus role ${formatRoleDisplay(x)}`} disabled={kunci} onClick={() => ubahRole(m, r.roleTerpilih.filter(y => y !== x))}><i className="bi bi-x"></i></button>
                                </span>
                            ))}
                        </div>
                    )}
                    <SearchableSelect options={filteredRoleOptions} value={r.roleTerpilih} onChange={v => ubahRole(m, v)} placeholder="Tambah role…" itemLabel="role" multiple showQuickActions={false} disabled={kunci} />
                </section>

                <section className="fx-sec">
                    <h4 className="fx-secTitle"><i className="bi bi-person"></i> Pengguna khusus</h4>
                    {r.userTerpilih.length > 0 && (
                        <div className="fx-chips">
                            {r.userTerpilih.map(u => (
                                <span key={u.id} className="fx-chip fx-chip--on" title={u.nip || u.username || ''}>
                                    {u.nama}
                                    <button type="button" aria-label={`Hapus ${u.nama}`} disabled={kunci} onClick={() => ubahUser(m.settingKey, r.userTerpilih.filter(y => y.id !== u.id).map(y => String(y.id)))}><i className="bi bi-x"></i></button>
                                </span>
                            ))}
                        </div>
                    )}
                    <SearchableSelect options={userOptions} value={r.userTerpilih.map(u => String(u.id))} onChange={v => ubahUser(m.settingKey, v)} placeholder="Tambah pengguna…" itemLabel="pengguna" multiple showQuickActions={false} disabled={kunci} />
                </section>

                {m.isCapability && (
                    <section className="fx-sec">
                        <h4 className="fx-secTitle fx-secTitle--danger"><i className="bi bi-slash-circle"></i> Dikecualikan — mengalahkan izin role</h4>
                        {r.dikecualikan.length > 0 && (
                            <div className="fx-chips">
                                {r.dikecualikan.map(u => (
                                    <span key={u.id} className="fx-chip fx-chip--off">
                                        {u.nama}
                                        <button type="button" aria-label={`Hapus pengecualian ${u.nama}`} disabled={kunci} onClick={() => ubahUser(m.settingKey, r.dikecualikan.filter(y => y.id !== u.id).map(y => String(y.id)), true)}><i className="bi bi-x"></i></button>
                                    </span>
                                ))}
                            </div>
                        )}
                        <SearchableSelect options={userOptions} value={r.dikecualikan.map(u => String(u.id))} onChange={v => ubahUser(m.settingKey, v, true)} placeholder="Kecualikan pengguna…" itemLabel="pengguna" multiple showQuickActions={false} disabled={kunci} />
                    </section>
                )}
            </div>
        );
    };

    const totalEfektif = (m: ModulItem) => {
        const r = ringkas(m);
        const roleCount = 1 + (m.peranBawaan?.length || 0) + r.roleTerpilih.length + r.warisanRole.length;
        const orang = r.userTerpilih.length + r.warisanUser.length;
        return `Total: ${roleCount} role${orang ? ` + ${orang} orang` : ''}${r.dikecualikan.length ? `, ${r.dikecualikan.length} dikecualikan` : ''}`;
    };

    const tombolSimpan = (m: ModulItem) => {
        const r = ringkas(m);
        return (
            <>
                <span className="fx-saveText">{r.berubah ? 'Belum disimpan · ' : ''}{totalEfektif(m)}</span>
                {r.berubah && <button type="button" className="fx-link" onClick={() => batalkan(m)} disabled={!!savingKey}>Batalkan</button>}
                <Button variant="primary" icon="save" onClick={() => void simpan(m)} isLoading={savingKey === m.settingKey} disabled={!!savingKey || r.gagal || (!r.berubah && !r.cfg.legacyPending)}>
                    Simpan
                </Button>
            </>
        );
    };

    const selected = MODUL.find(m => m.settingKey === selectedKey) || MODUL[0];
    const sheetModul = sheetKey ? MODUL.find(m => m.settingKey === sheetKey) : null;

    const daftar = (
        <div className="fx-list">
            {groupedModuls.map(([grup, items]) => {
                const isCollapsed = collapsedGroups.has(grup) && !search;
                const dirtyInGroup = items.filter(m => ringkas(m).berubah).length;
                return (
                    <div className="fx-group" key={grup}>
                        <button type="button" className="fx-groupHead" aria-expanded={!isCollapsed} onClick={() => toggleGroup(grup)}>
                            <i className={`bi ${isCollapsed ? 'bi-chevron-right' : 'bi-chevron-down'} fx-chev`}></i>
                            <i className={`bi ${GRUP_IKON[grup] || 'bi-folder-fill'} fx-groupIcon`}></i>
                            <span className="fx-groupName">{grup}</span>
                            {dirtyInGroup > 0 && <span className="fx-dot" title={`${dirtyInGroup} belum disimpan`}></span>}
                            <span className="fx-count">{items.length}</span>
                        </button>
                        {!isCollapsed && items.map(m => {
                            const r = ringkas(m);
                            const active = !isMobile && m.settingKey === selected.settingKey;
                            return (
                                <button
                                    key={m.settingKey}
                                    type="button"
                                    className={`fx-item ${active ? 'isActive' : ''}`}
                                    aria-current={active ? 'true' : undefined}
                                    onClick={() => (isMobile ? setSheetKey(m.settingKey) : setSelectedKey(m.settingKey))}
                                >
                                    <span className="fx-itemText">
                                        <span className="fx-itemTitle">{m.judul}{r.berubah && <span className="fx-dot" title="Belum disimpan"></span>}</span>
                                        <span className={`fx-itemMeta ${r.gagal ? 'isErr' : r.punyaTambahan ? 'isExtra' : ''}`}>{r.teks}</span>
                                    </span>
                                    {isMobile && <i className="bi bi-chevron-right fx-chev"></i>}
                                </button>
                            );
                        })}
                    </div>
                );
            })}
            {groupedModuls.length === 0 && (
                <div className="fx-empty"><i className="bi bi-search"></i><p>Tidak ada fitur yang cocok.</p></div>
            )}
        </div>
    );

    return (
        <div className="fx-page">
            {gagalMuat.size > 0 && <div role="alert" className="fx-alert">
                <span>Sebagian pengaturan gagal dimuat. Fitur yang bermasalah dikunci agar izin tersimpan tetap aman.</span>
                <button type="button" className="fx-link" disabled={!!savingKey} onClick={async () => {
                    if (dirty && !(await Swal.fire({ title: 'Muat ulang pengaturan?', text: 'Perubahan yang belum disimpan akan dibatalkan.', icon: 'warning', showCancelButton: true, confirmButtonText: 'Muat ulang', cancelButtonText: 'Batal' })).isConfirmed) return;
                    void muatSemua();
                }}>Coba lagi</button>
            </div>}

            <FilterToolbar>
                <FilterSearch value={search} onChange={setSearch} placeholder="Cari fitur, role, atau nama pengguna" />
                <FilterSelect
                    label="Grup Halaman"
                    icon="grid"
                    value={filterGrup ?? 'all'}
                    onChange={value => setFilterGrup(value === 'all' ? null : value)}
                    options={[{ value: 'all', label: 'Semua Grup' }, ...allGroups.map(grup => ({ value: grup, label: grup }))]}
                />
            </FilterToolbar>

            <div className="fx-bar">
                <div className="fx-filterChips" role="group" aria-label="Saring status">
                    {statusChips.map(c => (
                        <button key={c.key} type="button" className={`fx-fchip ${statusFilter === c.key ? 'isOn' : ''}`} aria-pressed={statusFilter === c.key} onClick={() => setStatusFilter(c.key)}>
                            {c.label}{c.count ? <span className="fx-fcount">{c.count}</span> : null}
                        </button>
                    ))}
                </div>
                <span className="fx-muted fx-hint"><i className="bi bi-info-circle"></i> Mengatur tindakan di dalam halaman. Akses membuka halaman diatur di tab Akses Halaman.</span>
            </div>

            {isMobile ? (
                <div className="fx-card">{daftar}</div>
            ) : (
                <div className="fx-card fx-split">
                    <div className="fx-rail">{daftar}</div>
                    {visibleModuls.length > 0 ? (
                        <div className="fx-panel">
                            <div className="fx-panelHead">
                                <i className={`bi ${selected.ikon} fx-panelIcon`}></i>
                                <div>
                                    <h3 className="fx-panelTitle">{selected.judul}</h3>
                                    <p className="fx-muted">{selected.keterangan}</p>
                                </div>
                            </div>
                            {renderDetail(selected)}
                            <div className={`fx-saveBar ${ringkas(selected).berubah ? 'isDirty' : ''}`}>{tombolSimpan(selected)}</div>
                        </div>
                    ) : <div className="fx-panel fx-empty"><p>Pilih fitur di kiri.</p></div>}
                </div>
            )}

            {isMobile && sheetModul && (
                <MobileSheet
                    title={sheetModul.judul}
                    subtitle={sheetModul.grup}
                    onClose={() => setSheetKey(null)}
                    full
                    footer={<div className="fx-sheetFoot">{tombolSimpan(sheetModul)}</div>}
                >
                    <p className="fx-muted fx-sheetDesc">{sheetModul.keterangan}</p>
                    {renderDetail(sheetModul)}
                </MobileSheet>
            )}

            <style jsx global>{`
                .fx-page { display: flex; flex-direction: column; gap: 10px; }
                .fx-muted { color: var(--n-muted, #64748b); font-size: 0.78rem; margin: 0; }
                .fx-card { background: var(--n-card, #fff); border: 1px solid var(--n-border, #e2e8f0); border-radius: 14px; overflow: hidden; }
                .fx-split { display: grid; grid-template-columns: 300px minmax(0, 1fr); min-height: 540px; }
                .fx-rail { border-right: 1px solid var(--n-border, #e2e8f0); max-height: 72vh; overflow-y: auto; }

                .fx-alert { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 9px 12px; border-radius: 10px; background: rgba(239, 68, 68, .08); color: #b91c1c; font-size: 0.8rem; margin: 0; }
                .fx-alert--warn { background: rgba(245, 158, 11, .12); color: #b45309; }
                .fx-link { border: 0; background: transparent; color: var(--n-primary, #1d6bf3); font: inherit; font-size: 0.8rem; cursor: pointer; padding: 0; white-space: nowrap; }
                .fx-link:hover { text-decoration: underline; }
                .fx-link:disabled { opacity: .5; cursor: not-allowed; }

                .fx-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
                .fx-filterChips { display: flex; gap: 6px; flex-wrap: wrap; }
                .fx-fchip { border: 1px solid var(--n-border, #e2e8f0); background: var(--n-card, #fff); color: var(--n-muted, #475569); border-radius: 999px; padding: 4px 11px; font: inherit; font-size: 0.75rem; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
                .fx-fchip.isOn { background: var(--n-soft, #e8f1ff); border-color: transparent; color: var(--n-primary, #1d6bf3); font-weight: 600; }
                .fx-fcount { font-size: 0.68rem; }
                .fx-hint { display: inline-flex; gap: 6px; align-items: center; }

                .fx-group + .fx-group { border-top: 1px solid var(--n-border, #e2e8f0); }
                .fx-groupHead { width: 100%; display: flex; align-items: center; gap: 8px; padding: 9px 12px; border: 0; background: var(--n-bg, #f8fafc); font: inherit; cursor: pointer; text-align: left; color: var(--n-ink, #0f172a); position: sticky; top: 0; z-index: 1; }
                .fx-groupIcon { color: var(--n-primary, #1d6bf3); font-size: 0.82rem; }
                .fx-groupName { font-size: 0.8rem; font-weight: 700; flex: 1; min-width: 0; }
                .fx-count { font-size: 0.72rem; color: var(--n-muted, #64748b); }
                .fx-chev { color: var(--n-muted, #94a3b8); font-size: 0.75rem; }
                .fx-dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #f59e0b; margin-left: 6px; flex-shrink: 0; }

                .fx-item { width: 100%; display: flex; align-items: center; gap: 8px; text-align: left; padding: 9px 12px 9px 34px; border: 0; border-top: 1px solid var(--n-border, #f1f5f9); border-left: 3px solid transparent; background: transparent; font: inherit; cursor: pointer; color: var(--n-ink, #0f172a); }
                .fx-item:hover { background: var(--n-soft, #f6f9ff); }
                .fx-item.isActive { background: var(--n-soft, #e8f1ff); border-left-color: var(--n-primary, #1d6bf3); }
                .fx-item.isActive .fx-itemTitle { color: var(--n-primary, #1d6bf3); }
                .fx-itemText { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; }
                .fx-itemTitle { font-size: 0.83rem; font-weight: 600; display: inline-flex; align-items: center; }
                .fx-itemMeta { font-size: 0.72rem; color: var(--n-muted, #64748b); }
                .fx-itemMeta.isExtra { color: var(--n-primary, #1d6bf3); }
                .fx-itemMeta.isErr { color: #b91c1c; }

                .fx-panel { display: flex; flex-direction: column; min-width: 0; }
                .fx-panelHead { display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px 10px; }
                .fx-panelIcon { font-size: 1.1rem; color: var(--n-primary, #1d6bf3); background: var(--n-soft, #e8f1ff); border-radius: 10px; width: 36px; height: 36px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
                .fx-panelTitle { margin: 0 0 2px; font-size: 1rem; font-weight: 700; color: var(--n-ink, #0f172a); }

                .fx-detail { flex: 1; display: flex; flex-direction: column; }
                .fx-detail > .fx-alert { margin: 0 16px 10px; }
                .fx-sec { padding: 11px 16px; border-top: 1px solid var(--n-border, #eef2f7); display: flex; flex-direction: column; gap: 8px; }
                .fx-secTitle { margin: 0; font-size: 0.76rem; font-weight: 600; color: var(--n-muted, #475569); display: flex; align-items: center; gap: 6px; }
                .fx-secTitle--danger { color: #b91c1c; }
                .fx-chips { display: flex; flex-wrap: wrap; gap: 6px; }
                .fx-chip { display: inline-flex; align-items: center; gap: 4px; font-size: 0.75rem; border-radius: 999px; padding: 3px 10px; }
                .fx-chip button { border: 0; background: transparent; color: inherit; padding: 0; margin-right: -4px; cursor: pointer; display: inline-flex; font-size: 0.9rem; line-height: 1; }
                .fx-chip button:disabled { cursor: not-allowed; opacity: .5; }
                .fx-chip--lock { background: var(--n-bg, #f1f5f9); color: var(--n-muted, #475569); }
                .fx-chip--on { background: var(--n-soft, #e8f1ff); color: var(--n-primary, #1d6bf3); }
                .fx-chip--off { background: rgba(239, 68, 68, .1); color: #b91c1c; }

                .fx-saveBar { position: sticky; bottom: 0; display: flex; align-items: center; gap: 12px; padding: 9px 16px; border-top: 1px solid var(--n-border, #e2e8f0); background: var(--n-card, #fff); }
                .fx-saveBar.isDirty { background: var(--n-soft, #e8f1ff); }
                .fx-saveText { flex: 1; font-size: 0.8rem; color: var(--n-muted, #64748b); }
                .fx-saveBar.isDirty .fx-saveText { color: var(--n-primary, #1d6bf3); font-weight: 600; }
                .fx-sheetFoot { display: flex; align-items: center; gap: 10px; width: 100%; }
                .fx-sheetDesc { padding: 0 16px 10px; }

                .fx-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 40px 16px; color: var(--n-muted, #64748b); font-size: 0.84rem; }
                .fx-empty p { margin: 0; }

                @media (max-width: 1023.98px) {
                    .fx-hint { display: none; }
                    .fx-filterChips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; width: 100%; }
                    .fx-item { padding: 12px 12px 12px 34px; }
                    .fx-sec { padding: 11px 16px; }
                    .fx-saveText { font-size: 0.74rem; }
                }
            `}</style>
        </div>
    );
}
