'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import { ActionButton, ActionGroup } from '@/components/ui/ActionButtons';
import { Button } from '@/components/ui/Button';
import { FilterToolbar, FilterSearch, FilterSelect, FilterActions } from '@/components/ui/FilterToolbar';
import { Spinner } from '@/components/ui/Spinner';
import { Tab, type TabItem } from '@/components/ui/Tab';
import { Modal, ModalBody, ModalFooter, ModalDetailGrid, ModalDetailField, ModalField } from '@/components/ui/Modal';
import DetailHeader from '@/components/ui/DetailHeader';
import MultiSelectDropdown from '@/components/ui/MultiSelectDropdown';
import DatePicker from '@/components/ui/DatePicker';
import { DesktopFab } from '@/components/ui/DesktopFab';
import { MobileFab, MobileList, MobileListItem, MobileSheet, MobileKV } from '@/components/mobile';
import { useIsMobile } from '@/hooks/use-breakpoint';
import {
  KIR_PENDEKATAN_BAWAAN,
  kirBobot,
  kirDaftarIndikator,
  kirHitung,
  kirKodePendekatan,
  kirLabelVarian,
  kirMaksAspek,
  kirSkala,
  kirVarianCampuran,
  kirVarianUntuk,
  type KirIndikator,
  type KirLevel,
  type KirPendekatan,
  type KirPendekatanInfo,
  type KirSkorCampuran,
  type KirVarian,
  type RubrikVersi,
} from './rubrik';
import { cetakPenilaian } from './print';
import RubrikEditor from './rubrik-editor';
import PengujiTab from './penguji';
import ImporModal from './impor';
import { unduhRekap } from './excel';
import { kirKategori, kirKkm, kirKunciKarya, kirPengelola, kirRataPenguji, type KirKategori } from '@acca/shared';
import { errorMessage, kirApi } from './api';
import './kir.css';

export type Siswa = { nisn: string; nama: string; kelas: string };

export type Jenis = {
  id: string;
  nama: string;
  aktif: boolean;
  urutan: number;
  /** `kategori` = rentang kategori nilai rubrik aktif (untuk kategori rata-rata). */
  rubrik_aktif: { id: string; versi: number; kategori?: KirKategori[] } | null;
  jumlah_item?: number;
  /** Rubrik aktif sudah punya item penilaian. */
  siap?: boolean;
};

export type Penilaian = {
  id: string;
  rubrik_id: string;
  rubrik?: { versi: number; jenis_id: string; jenis: { nama: string } };
  tahun_ajaran: string | null;
  semester: string | null;
  kelas: string;
  anggota: Siswa[];
  judul: string;
  bidang: string | null;
  pendekatan: KirPendekatan;
  skor: Record<string, number>;
  skor_campuran: KirSkorCampuran | null;
  subtotal: Record<string, number | null>;
  total: number | null;
  skor_maks: number;
  nilai_akhir: string | number | null;
  kategori: string | null;
  kekuatan: string | null;
  perbaikan: string | null;
  saran: string | null;
  status: 'Draf' | 'Selesai';
  tanggal_penilaian: string;
  penilai_id: string;
  penilai_nama: string;
  updated_at: string;
};

type FormState = {
  id?: string;
  anggota: Siswa[];
  judul: string;
  bidang: string;
  pendekatan: KirPendekatan;
  tanggal_penilaian: string;
  skor: Record<string, number | undefined>;
  skor_campuran: KirSkorCampuran;
  kekuatan: string;
  perbaikan: string;
  saran: string;
};

const MAKS_ANGGOTA = 6;

/** Salinan isian form di localStorage, untuk dipulihkan setelah refresh/tab tertutup. */
type SalinanIsian = {
  f: FormState;
  rubrikId: string;
  jenisId: string;
  pindahRubrik: boolean;
  versiServer: string;
  waktu: number;
};

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const emptyForm = (pendekatan: string): FormState => ({
  anggota: [],
  judul: '',
  bidang: '',
  pendekatan,
  tanggal_penilaian: today(),
  skor: {},
  skor_campuran: {},
  kekuatan: '',
  perbaikan: '',
  saran: '',
});

const nilaiText = (v: string | number | null) =>
  v == null ? '-' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const tanggalText = (v: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(v));
const urutKelas = (a: string, b: string) => a.localeCompare(b, 'id', { numeric: true });

type TabKey = 'penilaian' | 'rubrik' | 'penguji';

export default function KirView({ user }: { user: { roles?: string[]; role?: string; nama?: string } }) {
  // Admin & Pembimbing KIR mengelola semua penilaian, rubrik, dan penguji.
  const isAdmin = kirPengelola(user);

  const [tab, setTab] = useState<TabKey>('penilaian');
  const [rows, setRows] = useState<Penilaian[]>([]);
  const [jenis, setJenis] = useState<Jenis[]>([]);
  const [pendekatan, setPendekatan] = useState<KirPendekatanInfo[]>(KIR_PENDEKATAN_BAWAAN);
  const cache = useRef(new Map<string, RubrikVersi>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [jenisFilter, setJenisFilter] = useState('');
  const [kelasFilter, setKelasFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [form, setForm] = useState<{ state: FormState; rubrik: RubrikVersi; jenis: Jenis; penguji: string; versiServer?: string } | null>(null);
  const [sheet, setSheet] = useState<Penilaian | null>(null);
  const [imporBuka, setImporBuka] = useState(false);
  const isMobile = useIsMobile();

  const getRubrik = useCallback(async (id: string) => {
    const hit = cache.current.get(id);
    if (hit) return hit;
    const r: RubrikVersi = await kirApi(`rubrik/${id}`);
    cache.current.set(r.id, r);
    return r;
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [list, daftarJenis, daftarPendekatan] = await Promise.all([kirApi('penilaian'), kirApi('jenis'), kirApi('pendekatan')]);
      setPendekatan(daftarPendekatan?.length ? daftarPendekatan : KIR_PENDEKATAN_BAWAAN);
      setRows(list);
      setJenis(daftarJenis);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const jenisAktif = jenis.filter((j) => j.aktif && j.rubrik_aktif && j.siap !== false);
  const banyakJenis = jenis.length > 1;
  const kelasOpsi = useMemo(
    () => [...new Set(rows.flatMap((r) => r.kelas.split(', ')))].filter(Boolean).sort(urutKelas),
    [rows]
  );

  // Rata-rata nilai Selesai per karya dari semua penguji. Penguji biasa hanya
  // menerima penilaiannya sendiri, jadi gabungan beberapa penguji praktis hanya
  // terlihat oleh admin.
  const rataKarya = useMemo(() => {
    const rata = kirRataPenguji(rows);
    return (r: Penilaian) => {
      const g = rata.get(kirKunciKarya(r));
      if (!g) return null;
      const kategori = jenis.find((j) => j.id === r.rubrik?.jenis_id)?.rubrik_aktif?.kategori;
      return { ...g, kategori: kategori?.length ? kirKategori({ kategori }, g.rata, kirKkm(r.anggota.map((a) => a.kelas)))?.label ?? null : null };
    };
  }, [rows, jenis]);

  /** Isi detail penilaian (modal desktop & sheet mobile); penguji & tanggal hanya tampil di sini. */
  const detailPenilaian = (r: Penilaian): [string, React.ReactNode][] => {
    const g = rataKarya(r);
    return [
      ['Judul', r.judul],
      ...(banyakJenis ? [['Jenis', r.rubrik?.jenis.nama ?? '-'] as [string, React.ReactNode]] : []),
      ['Tanggal', tanggalText(r.tanggal_penilaian)],
      ['Penguji', r.penilai_nama],
      ['Nilai', `${nilaiText(r.nilai_akhir)}${r.kategori ? ` (${r.kategori})` : ''}`],
      ['Status', r.status],
      ...(g && g.jumlah > 1 ? [[`Rata-rata ${g.jumlah} penguji`, `${nilaiText(g.rata)}${g.kategori ? ` (${g.kategori})` : ''} · ${g.penguji.join(', ')}`] as [string, React.ReactNode]] : []),
    ];
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!jenisFilter || r.rubrik?.jenis_id === jenisFilter) &&
        (!kelasFilter || r.kelas.split(', ').includes(kelasFilter)) &&
        (!statusFilter || r.status === statusFilter) &&
        (!q ||
          r.judul.toLowerCase().includes(q) ||
          r.anggota.some((a) => a.nama.toLowerCase().includes(q) || a.nisn.includes(q)))
    );
  }, [rows, jenisFilter, kelasFilter, statusFilter, search]);

  // Satu baris tabel per karya: penilaian dari beberapa penguji ditumpuk.
  const kelompok = useMemo(() => {
    const m = new Map<string, Penilaian[]>();
    for (const r of filtered) {
      const k = kirKunciKarya(r);
      m.set(k, [...(m.get(k) ?? []), r]);
    }
    return [...m].map(([kunci, isi]) => ({ kunci, isi }));
  }, [filtered]);

  const openForm = async (row?: Penilaian) => {
    setError('');
    setNotice('');
    setSheet(null);
    try {
      if (!row) {
        const j = jenisAktif.find((x) => x.id === jenisFilter) || jenisAktif[0];
        if (!j?.rubrik_aktif) return setError('Belum ada jenis penilaian yang aktif.');
        const awal = pendekatan.find((p) => p.aktif !== false && !p.gabungan) || pendekatan[0];
        return setForm({ state: emptyForm(awal?.kode || ''), rubrik: await getRubrik(j.rubrik_aktif.id), jenis: j, penguji: user?.nama || '' });
      }
      const rubrik = await getRubrik(row.rubrik_id);
      const j = jenis.find((x) => x.id === rubrik.jenis_id);
      if (!j) return setError('Jenis penilaian tidak ditemukan.');
      setForm({
        rubrik,
        jenis: j,
        penguji: row.penilai_nama,
        versiServer: row.updated_at,
        state: {
          id: row.id,
          anggota: row.anggota,
          judul: row.judul,
          bidang: row.bidang || '',
          pendekatan: kirKodePendekatan(row.pendekatan, pendekatan),
          tanggal_penilaian: String(row.tanggal_penilaian).slice(0, 10),
          skor: row.skor || {},
          skor_campuran: row.skor_campuran || {},
          kekuatan: row.kekuatan || '',
          perbaikan: row.perbaikan || '',
          saran: row.saran || '',
        },
      });
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const print = async (row: Penilaian) => {
    try {
      cetakPenilaian(row, await getRubrik(row.rubrik_id), pendekatan);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const remove = async (row: Penilaian) => {
    setSheet(null);
    const res = await Swal.fire({
      title: 'Hapus penilaian ini?',
      text: row.judul,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Hapus',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#ef4444',
    });
    if (!res.isConfirmed) return;
    try {
      await kirApi(`penilaian/${row.id}`, 'DELETE');
      setNotice('Penilaian dihapus.');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (form) {
    return (
      <KirForm
        initial={form.state}
        penguji={form.penguji}
        pendekatanList={pendekatan}
        rubrik={form.rubrik}
        jenis={form.jenis}
        jenisAktif={jenisAktif}
        getRubrik={getRubrik}
        kunciIsian={`kir-isian:${user?.nama || '-'}:${form.state.id || 'baru'}`}
        versiServer={form.versiServer || ''}
        onCancel={() => setForm(null)}
        onSaved={async (msg) => {
          setForm(null);
          setNotice(msg);
          await refresh();
        }}
      />
    );
  }

  const tabs: TabItem<TabKey>[] = [
    { key: 'penilaian', label: 'Penilaian', icon: 'journal-check' },
    { key: 'rubrik', label: 'Rubrik', icon: 'list-check' },
    { key: 'penguji', label: 'Penguji', icon: 'person-check' },
  ];

  return (
    <div className="kir-page">
      {tab === 'penilaian' && (
        <>
          <DesktopFab label="Tambah Penilaian" icon="plus-lg" onClick={() => openForm()} />
          <MobileFab label="Tambah Penilaian" icon="plus-lg" onClick={() => openForm()} />
        </>
      )}

      {isAdmin && <Tab<TabKey> tabs={tabs} activeTab={tab} onChange={setTab} ariaLabel="Navigasi KIR" variant="slider" />}

      {notice && (
        <div className="kir-alert success" role="status">
          <span>{notice}</span>
          <button onClick={() => setNotice('')} aria-label="Tutup">×</button>
        </div>
      )}
      {error && (
        <div className="kir-alert error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup">×</button>
        </div>
      )}

      {tab === 'penguji' && isAdmin ? (
        <PengujiTab onChanged={setNotice} />
      ) : tab === 'rubrik' && isAdmin ? (
        <RubrikEditor
          jenis={jenis}
          pendekatan={pendekatan}
          onChanged={async (msg) => {
            setNotice(msg);
            await refresh();
          }}
        />
      ) : (
        <>
          <FilterToolbar>
            {banyakJenis && (
              <FilterSelect
                label="Jenis"
                icon="journal-text"
                value={jenisFilter}
                onChange={setJenisFilter}
                options={[{ value: '', label: 'Semua Jenis' }, ...jenis.map((j) => ({ value: j.id, label: j.nama }))]}
              />
            )}
            <FilterSelect
              label="Kelas"
              icon="people"
              value={kelasFilter}
              onChange={setKelasFilter}
              options={[{ value: '', label: 'Semua Kelas' }, ...kelasOpsi.map((k) => ({ value: k, label: k }))]}
            />
            <FilterSelect
              label="Status"
              icon="funnel"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: '', label: 'Semua Status' },
                { value: 'Selesai', label: 'Selesai' },
                { value: 'Draf', label: 'Draf' },
              ]}
            />
            <FilterSearch label="Pencarian" value={search} onChange={setSearch} placeholder="Cari nama atau judul" grow={1} />
            <FilterActions>
              <Button variant="outline" icon="import" onClick={() => setImporBuka(true)} disabled={!jenisAktif.length}>Import</Button>
              <Button variant="outline" icon="export" onClick={() => unduhRekap(filtered, pendekatan, rataKarya)} disabled={!filtered.length}>Export</Button>
            </FilterActions>
          </FilterToolbar>

          <ImporModal
            open={imporBuka}
            onClose={() => setImporBuka(false)}
            jenisAktif={jenisAktif}
            getRubrik={getRubrik}
            pendekatan={pendekatan}
            muatRoster={muatRoster}
            onDone={(msg) => {
              setNotice(msg);
              refresh();
            }}
          />

          {loading ? (
            <div className="kir-card kir-loading"><Spinner variant="buble" size={28} /></div>
          ) : !filtered.length ? (
            <div className="kir-card kir-empty">Belum ada penilaian.</div>
          ) : !isMobile ? (
              <div className="kir-card kir-table-wrap">
                <table className="kir-table">
                  <thead>
                    <tr>
                      <th className="kir-num">No</th>
                      <th className="kir-kol-siswa">Siswa</th>
                      <th>Judul</th>
                      <th className="kir-num kir-kol-nilai">Nilai</th>
                      <th className="kir-num kir-kol-nilai">Rata-rata</th>
                      <th className="kir-aksi">Aksi</th>
                    </tr>
                  </thead>
                  {kelompok.map(({ kunci, isi }, i) => {
                    const pertama = isi[0];
                    const g = rataKarya(pertama);
                    const n = isi.length;
                    return (
                      <tbody key={kunci} className="kir-grup">
                        {isi.map((r, idx) => (
                          <tr key={r.id} className={idx > 0 ? 'kir-sub' : undefined}>
                            {idx === 0 && (
                              <>
                                <td rowSpan={n} className="kir-num kir-muted">{i + 1}</td>
                                <td rowSpan={n} className="kir-siswa-sel">
                                  {pertama.anggota.map((a) => (
                                    <div key={a.nisn}>
                                      <span className="kir-strong">{a.nama}</span>
                                      {a.kelas && <span className="kir-muted kir-small"> · {a.kelas}</span>}
                                    </div>
                                  ))}
                                  <div className="kir-penguji-baris" title="Penguji">
                                    <i className="bi bi-person-check" aria-hidden="true" />
                                    <span className="sr-only">Penguji: </span>
                                    {[...new Set(isi.map((x) => x.penilai_nama))].join(' | ')}
                                  </div>
                                </td>
                                <td rowSpan={n}><div className="kir-judul">{pertama.judul}</div></td>
                              </>
                            )}
                            <td className="kir-num" title={r.status === 'Selesai' ? r.penilai_nama : `${r.penilai_nama} · Draf, belum selesai`}>
                              {r.status === 'Selesai' ? (
                                <span className="kir-strong">{nilaiText(r.nilai_akhir)}</span>
                              ) : (
                                <span className="kir-nilai-draf">
                                  <i className="bi bi-pencil" aria-hidden="true" />
                                  {nilaiText(r.nilai_akhir)}
                                  <span className="sr-only"> (draf)</span>
                                </span>
                              )}
                            </td>
                            {idx === 0 && (
                              <td rowSpan={n} className="kir-num kir-rata-sel" title={g ? `Rata-rata dari ${g.penguji.join(', ')}` : undefined}>
                                {g ? (
                                  <>
                                    <span className="kir-strong">{nilaiText(g.rata)}</span>
                                    {g.kategori && <div className="kir-small">{g.kategori}</div>}
                                    <div className="kir-muted kir-small">{g.jumlah} penguji</div>
                                  </>
                                ) : (
                                  <span className="kir-muted">-</span>
                                )}
                              </td>
                            )}
                            <td>
                              <ActionGroup align="center">
                                <ActionButton action="view" tooltip="Detail" onClick={() => setSheet(r)} />
                                <ActionButton action="edit" tooltip="Ubah" onClick={() => openForm(r)} />
                                <ActionButton action="print" tooltip="Cetak" onClick={() => print(r)} />
                              </ActionGroup>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    );
                  })}
                </table>
              </div>
          ) : (
                <MobileList>
                  {filtered.map((r) => (
                    <MobileListItem
                      key={r.id}
                      title={r.anggota.map((a) => a.nama).join(', ')}
                      subtitle={`${r.kelas} | ${r.status === 'Selesai' ? `Nilai ${nilaiText(r.nilai_akhir)}` : 'Draf'}`}
                      seed={r.anggota[0]?.nisn}
                      onClick={() => setSheet(r)}
                    />
                  ))}
                </MobileList>
          )}
        </>
      )}

      {sheet && isMobile && (
        <MobileSheet
          title={sheet.anggota.map((a) => a.nama).join(', ')}
          subtitle={sheet.kelas}
          onClose={() => setSheet(null)}
          footer={
            <>
              <Button variant="outline" icon="print" onClick={() => print(sheet)}>Cetak</Button>
              <Button variant="primary" icon="edit" onClick={() => openForm(sheet)}>Ubah</Button>
            </>
          }
        >
          {detailPenilaian(sheet).map(([label, isi]) => (
            <MobileKV key={label} label={label}>{isi}</MobileKV>
          ))}
          <button type="button" className="kir-sheet-hapus" onClick={() => remove(sheet)}>Hapus penilaian</button>
        </MobileSheet>
      )}

      {sheet && !isMobile && (
        <Modal open onClose={() => setSheet(null)} size="lg" title="Detail Penilaian" subtitle={sheet.rubrik?.jenis.nama} icon="journal-richtext">
          <ModalBody>
            <ModalDetailGrid>
              <ModalDetailField label="Siswa" full>
                {sheet.anggota.map((a) => `${a.nama}${a.kelas ? ` (${a.kelas})` : ''}`).join(', ')}
              </ModalDetailField>
              {detailPenilaian(sheet).map(([label, isi]) => (
                <ModalDetailField key={label} label={label} full={label === 'Judul'}>{isi}</ModalDetailField>
              ))}
            </ModalDetailGrid>
          </ModalBody>
          <ModalFooter>
            <Button variant="danger" icon="delete" onClick={() => remove(sheet)}>Hapus</Button>
            <Button variant="outline" icon="print" onClick={() => print(sheet)}>Cetak</Button>
            <Button variant="primary" icon="edit" onClick={() => openForm(sheet)}>Ubah</Button>
          </ModalFooter>
        </Modal>
      )}
    </div>
  );
}

/* ============================== FORM PENILAIAN ============================== */

let rosterCache: Promise<Siswa[]> | null = null;
const muatRoster = () => {
  rosterCache ??= kirApi('siswa').catch((e) => {
    rosterCache = null;
    throw e;
  });
  return rosterCache;
};

function KirForm({
  initial,
  penguji,
  pendekatanList,
  rubrik: rubrikAwal,
  jenis: jenisAwal,
  jenisAktif,
  getRubrik,
  kunciIsian,
  versiServer,
  onCancel,
  onSaved,
}: {
  initial: FormState;
  penguji: string;
  pendekatanList: KirPendekatanInfo[];
  rubrik: RubrikVersi;
  jenis: Jenis;
  jenisAktif: Jenis[];
  getRubrik: (id: string) => Promise<RubrikVersi>;
  /** Kunci localStorage salinan isian yang belum tersimpan (per pengguna & penilaian). */
  kunciIsian: string;
  /** `updated_at` penilaian di server; salinan dari versi lain dianggap usang. */
  versiServer: string;
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const [f, setF] = useState<FormState>(initial);
  const [rubrik, setRubrik] = useState<RubrikVersi>(rubrikAwal);
  const [jenis, setJenis] = useState<Jenis>(jenisAwal);
  const [pindahRubrik, setPindahRubrik] = useState(false);
  const [roster, setRoster] = useState<Siswa[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Simpan otomatis ke browser baru aktif setelah tawaran pemulihan dijawab,
  // agar salinan lama tidak tertimpa sebelum sempat dipulihkan.
  const [siapSalin, setSiapSalin] = useState(false);
  const cekPulihkan = useRef(false);

  useEffect(() => {
    let alive = true;
    muatRoster()
      .then((d) => alive && setRoster(d))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, []);

  const data = rubrik.data;
  const skala = useMemo(() => kirSkala(data), [data]);
  const daftar = useMemo(() => kirDaftarIndikator(data), [data]);
  const infoPendekatan = useMemo<KirPendekatanInfo>(
    () => pendekatanList.find((p) => p.kode === f.pendekatan) || { kode: f.pendekatan, nama: f.pendekatan, gabungan: f.pendekatan === 'campuran' },
    [pendekatanList, f.pendekatan]
  );
  const hasil = useMemo(
    () => kirHitung(data, infoPendekatan, f.skor, f.skor_campuran, false, kirKkm(f.anggota.map((a) => a.kelas))),
    [data, infoPendekatan, f.skor, f.skor_campuran, f.anggota]
  );
  const adaSkor = Object.values(f.skor).some((v) => typeof v === 'number') || Object.keys(f.skor_campuran).length > 0;
  const versiAktif = jenis.rubrik_aktif;
  const berubah = useMemo(
    () => JSON.stringify(f) !== JSON.stringify(initial) || rubrik.id !== rubrikAwal.id || pindahRubrik,
    [f, initial, rubrik.id, rubrikAwal.id, pindahRubrik]
  );

  // Tawarkan pemulihan salinan isian yang belum tersimpan (sekali saat form dibuka).
  useEffect(() => {
    if (cekPulihkan.current) return;
    cekPulihkan.current = true;
    let salinan: SalinanIsian | null = null;
    try {
      salinan = JSON.parse(localStorage.getItem(kunciIsian) || 'null');
    } catch {
      salinan = null;
    }
    if (!salinan?.f || salinan.versiServer !== versiServer) {
      if (salinan) localStorage.removeItem(kunciIsian);
      setSiapSalin(true);
      return;
    }
    const s = salinan;
    (async () => {
      const res = await Swal.fire({
        title: 'Pulihkan isian yang belum tersimpan?',
        text: `Ada isian dari ${new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s.waktu))} yang belum disimpan.`,
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Pulihkan',
        cancelButtonText: 'Buang',
        allowOutsideClick: false,
      });
      if (res.isConfirmed) {
        try {
          const j = s.jenisId === jenis.id ? jenis : jenisAktif.find((x) => x.id === s.jenisId);
          if (!j) throw new Error('Jenis penilaian pada isian tersebut sudah tidak aktif.');
          if (s.rubrikId !== rubrik.id) setRubrik(await getRubrik(s.rubrikId));
          setJenis(j);
          setPindahRubrik(!!s.pindahRubrik);
          setF(s.f);
        } catch (e) {
          setError(`Isian tidak dapat dipulihkan: ${errorMessage(e)}`);
          localStorage.removeItem(kunciIsian);
        }
      } else {
        localStorage.removeItem(kunciIsian);
      }
      setSiapSalin(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Salin isian ke browser setiap kali berubah (jeda singkat agar tidak menulis tiap ketukan).
  useEffect(() => {
    if (!siapSalin) return;
    const t = setTimeout(() => {
      try {
        if (!berubah) return localStorage.removeItem(kunciIsian);
        const salinan: SalinanIsian = { f, rubrikId: rubrik.id, jenisId: jenis.id, pindahRubrik, versiServer, waktu: Date.now() };
        localStorage.setItem(kunciIsian, JSON.stringify(salinan));
      } catch {
        // Penyimpanan browser penuh/diblokir: peringatan sebelum keluar tetap berlaku.
      }
    }, 400);
    return () => clearTimeout(t);
  }, [siapSalin, berubah, f, rubrik.id, jenis.id, pindahRubrik, kunciIsian, versiServer]);

  // Peringatan browser saat refresh/tutup tab bila ada isian yang belum disimpan ke server.
  useEffect(() => {
    if (!berubah) return;
    const cegah = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', cegah);
    return () => window.removeEventListener('beforeunload', cegah);
  }, [berubah]);

  const keluar = async () => {
    if (berubah) {
      const res = await Swal.fire({
        title: 'Tinggalkan form?',
        text: 'Isian belum disimpan ke server. Salinannya tetap ada di browser ini dan bisa dipulihkan saat form dibuka lagi.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Tinggalkan',
        cancelButtonText: 'Tetap di sini',
      });
      if (!res.isConfirmed) return;
    }
    onCancel();
  };

  // Siswa yang sudah tersimpan tetap muncul walau tidak lagi ada di daftar kelas aktif.
  const siswaMap = useMemo(() => {
    const m = new Map<string, Siswa>();
    for (const s of roster || []) m.set(s.nisn, s);
    for (const s of f.anggota) if (!m.has(s.nisn)) m.set(s.nisn, s);
    return m;
  }, [roster, f.anggota]);
  const siswaOpsi = useMemo(
    () =>
      [...siswaMap.values()]
        .sort((a, b) => urutKelas(a.kelas, b.kelas) || a.nama.localeCompare(b.nama, 'id'))
        .map((s) => ({ value: s.nisn, label: s.nama, hint: s.kelas })),
    [siswaMap]
  );

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((p) => ({ ...p, [key]: value }));
  const setSkor = (no: number, v: number) => setF((p) => ({ ...p, skor: { ...p.skor, [no]: p.skor[no] === v ? undefined : v } }));
  const setCampuran = (no: number, varian: KirVarian, v: number) =>
    setF((p) => {
      const row = { ...(p.skor_campuran[no] || {}) };
      if (row[varian] === v) delete row[varian];
      else row[varian] = v;
      return { ...p, skor_campuran: { ...p.skor_campuran, [no]: row } };
    });

  const pilihSiswa = (nisns: string[]) =>
    set('anggota', nisns.slice(0, MAKS_ANGGOTA).map((n) => siswaMap.get(n)).filter((s): s is Siswa => !!s));

  const gantiJenis = async (id: string) => {
    const j = jenisAktif.find((x) => x.id === id);
    if (!j?.rubrik_aktif || j.id === jenis.id) return;
    if (adaSkor) {
      const res = await Swal.fire({
        title: 'Ganti jenis penilaian?',
        text: 'Skor yang sudah diisi akan dikosongkan.',
        icon: 'question',
        showCancelButton: true,
        confirmButtonText: 'Ganti',
        cancelButtonText: 'Batal',
      });
      if (!res.isConfirmed) return;
    }
    try {
      setRubrik(await getRubrik(j.rubrik_aktif.id));
      setJenis(j);
      setF((p) => ({ ...p, skor: {}, skor_campuran: {} }));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const pakaiRubrikAktif = async () => {
    if (!versiAktif) return;
    const res = await Swal.fire({
      title: 'Gunakan rubrik terbaru?',
      text: 'Skor yang sudah diisi akan dikosongkan.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Gunakan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    try {
      setRubrik(await getRubrik(versiAktif.id));
      setPindahRubrik(true);
      setF((p) => ({ ...p, skor: {}, skor_campuran: {} }));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const save = async (status: 'Draf' | 'Selesai') => {
    setError('');
    if (!f.anggota.length || !f.judul.trim()) {
      setError('Siswa dan judul wajib diisi.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (status === 'Selesai' && !hasil.lengkap) {
      setError(`Masih ada ${hasil.jumlah_indikator - hasil.terisi} indikator yang belum dinilai.`);
      return;
    }
    setBusy(true);
    try {
      const skor: Record<string, number> = {};
      for (const [k, v] of Object.entries(f.skor)) if (typeof v === 'number') skor[k] = v;
      const body = {
        jenis_id: jenis.id,
        anggota: f.anggota.map((a) => ({ nisn: a.nisn })),
        judul: f.judul,
        bidang: f.bidang,
        pendekatan: f.pendekatan,
        tanggal_penilaian: f.tanggal_penilaian,
        skor,
        skor_campuran: infoPendekatan.gabungan ? f.skor_campuran : null,
        kekuatan: f.kekuatan,
        perbaikan: f.perbaikan,
        saran: f.saran,
        status,
        ...(pindahRubrik ? { pakai_rubrik_aktif: true } : {}),
      };
      if (f.id) await kirApi(`penilaian/${f.id}`, 'PATCH', body);
      else await kirApi('penilaian', 'POST', body);
      try {
        localStorage.removeItem(kunciIsian);
      } catch {}
      onSaved(status === 'Selesai' ? 'Penilaian disimpan.' : 'Draf disimpan.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const tombol = (
    <>
      <Button variant="secondary" onClick={() => save('Draf')} disabled={busy}>Simpan Draf</Button>
      <Button variant="primary" icon="save" onClick={() => save('Selesai')} disabled={busy || !hasil.lengkap} isLoading={busy}>Simpan</Button>
    </>
  );

  return (
    <div className="kir-page kir-form">
      <DetailHeader
        onBack={keluar}
        avatar={false}
        name={f.id ? 'Ubah Penilaian' : 'Tambah Penilaian'}
        meta={`${jenis.nama} | Rubrik versi ${rubrik.versi}`}
      />

      {f.id && versiAktif && rubrik.id !== versiAktif.id && (
        <div className="kir-alert info">
          <span>Penilaian ini memakai rubrik lama (versi {rubrik.versi}).</span>
          <Button variant="outline" size="sm" onClick={pakaiRubrikAktif}>Gunakan rubrik terbaru</Button>
        </div>
      )}

      {error && (
        <div className="kir-alert error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup">×</button>
        </div>
      )}

      <div className="kir-kolom">
        <section className="kir-card kir-section">
          <h2 className="kir-h2">Data penilaian</h2>
          <div className="kir-data-grid">
            {jenisAktif.length > 1 && (
              <ModalField label="Jenis penilaian">
                <select value={jenis.id} onChange={(e) => gantiJenis(e.target.value)} disabled={!!f.id}>
                  {(f.id && !jenisAktif.some((j) => j.id === jenis.id) ? [jenis, ...jenisAktif] : jenisAktif).map((j) => (
                    <option key={j.id} value={j.id}>{j.nama}</option>
                  ))}
                </select>
              </ModalField>
            )}
            <ModalField label="Siswa" required hint={`Maksimal ${MAKS_ANGGOTA} siswa`}>
              <MultiSelectDropdown
                options={siswaOpsi}
                value={f.anggota.map((a) => a.nisn)}
                onChange={pilihSiswa}
                placeholder={roster ? 'Pilih siswa' : 'Memuat data siswa...'}
                searchable
                searchPlaceholder="Cari nama atau kelas"
                maxSelected={MAKS_ANGGOTA}
                showQuickActions={false}
                disabled={!roster}
              />
              {f.anggota.length > 0 && (
                <ul className="kir-terpilih">
                  {f.anggota.map((a) => (
                    <li key={a.nisn}>
                      <span>{a.nama}</span>
                      <span className="kir-muted">{a.kelas}</span>
                      <button type="button" aria-label={`Hapus ${a.nama}`} onClick={() => pilihSiswa(f.anggota.filter((x) => x.nisn !== a.nisn).map((x) => x.nisn))}>
                        <i className="bi bi-x-lg" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </ModalField>
            <ModalField label="Penguji">
              <input value={penguji} readOnly disabled />
            </ModalField>
            <ModalField label="Judul" required>
              <textarea rows={3} maxLength={500} value={f.judul} onChange={(e) => set('judul', e.target.value)} />
            </ModalField>
            <ModalField label="Bidang penelitian">
              <input maxLength={120} value={f.bidang} onChange={(e) => set('bidang', e.target.value)} />
            </ModalField>
            <ModalField label="Pendekatan">
              <select value={f.pendekatan} onChange={(e) => set('pendekatan', e.target.value as KirPendekatan)}>
                {pendekatanList.filter((p) => p.aktif !== false || p.kode === f.pendekatan).map((p) => (
                  <option key={p.kode} value={p.kode}>{p.nama}</option>
                ))}
              </select>
            </ModalField>
            <ModalField label="Tanggal">
              <DatePicker value={f.tanggal_penilaian} onChange={(v: string) => set('tanggal_penilaian', v)} />
            </ModalField>
          </div>
        </section>

        <section className="kir-card kir-section">
          <h2 className="kir-h2">Keterangan skor</h2>
          <table className="kir-keterangan">
            <tbody>
              {skala.map((l) => (
                <tr key={l.skor}>
                  <td className="kir-keterangan-skor">{l.skor}</td>
                  <td className="kir-strong">{l.label}</td>
                  <td className="kir-muted">{l.deskripsi || '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {data.aspek.map((aspek, ai) => {
          const milik = daftar.filter((d) => d.aspekIndex === ai);
          return (
            <section key={`${aspek.kode}-${ai}`} className="kir-aspek">
              <div className="kir-section-head">
                <h2 className="kir-h2">{aspek.kode}. {aspek.nama}</h2>
                <span className="kir-muted kir-num">{hasil.sementara[aspek.kode] ?? 0}/{kirMaksAspek(data, ai)}</span>
              </div>
              {milik.map((ind) => (
                <IndikatorRow
                  key={ind.no}
                  no={ind.no}
                  ind={ind}
                  skala={skala}
                  pendekatan={f.pendekatan}
                  gabungan={!!infoPendekatan.gabungan}
                  daftarPendekatan={pendekatanList}
                  skor={f.skor[ind.no]}
                  efektif={hasil.skor[String(ind.no)]}
                  campuran={f.skor_campuran[ind.no] || {}}
                  onSkor={(v) => setSkor(ind.no, v)}
                  onCampuran={(varian, v) => setCampuran(ind.no, varian, v)}
                />
              ))}
            </section>
          );
        })}

        <section className="kir-card kir-section">
          <h2 className="kir-h2">Catatan</h2>
          <div className="kir-fields">
            <ModalField label="Kekuatan">
              <textarea rows={2} maxLength={4000} value={f.kekuatan} onChange={(e) => set('kekuatan', e.target.value)} />
            </ModalField>
            <ModalField label="Perlu diperbaiki">
              <textarea rows={2} maxLength={4000} value={f.perbaikan} onChange={(e) => set('perbaikan', e.target.value)} />
            </ModalField>
            <ModalField label="Saran">
              <textarea rows={2} maxLength={4000} value={f.saran} onChange={(e) => set('saran', e.target.value)} />
            </ModalField>
          </div>
        </section>
        <section className="kir-card kir-section kir-rekap">
          <h2 className="kir-h2">Rekap nilai</h2>
          <table className="kir-rekap-table">
            <tbody>
              {data.aspek.map((a, ai) => (
                <tr key={`${a.kode}-${ai}`}>
                  <td>{a.kode}. {a.nama}</td>
                  <td className="kir-num">{hasil.sementara[a.kode] ?? 0}/{kirMaksAspek(data, ai)}</td>
                </tr>
              ))}
              <tr className="kir-rekap-total">
                <td>Total</td>
                <td className="kir-num">{Object.values(hasil.sementara).reduce((s, v) => s + v, 0)}/{hasil.skor_maks}</td>
              </tr>
            </tbody>
          </table>
          <div className="kir-rekap-nilai">
            <span>Nilai akhir</span>
            <strong>{hasil.lengkap ? nilaiText(hasil.nilai_akhir) : '-'}</strong>
          </div>
          <p className="kir-muted kir-small">
            {hasil.lengkap ? `${hasil.kategori}${hasil.keputusan ? `, ${hasil.keputusan.toLowerCase()}` : ''}` : `${hasil.terisi} dari ${hasil.jumlah_indikator} indikator dinilai`}
          </p>
        </section>
      </div>

      <div className="kir-bar">
        <span>
          Nilai <strong>{hasil.lengkap ? nilaiText(hasil.nilai_akhir) : '-'}</strong>
          {hasil.lengkap && hasil.kategori ? <em>{hasil.kategori}</em> : <em>{hasil.terisi}/{hasil.jumlah_indikator} item</em>}
        </span>
        <div>{tombol}</div>
      </div>
    </div>
  );
}

function SkorButtons({ value, onPick, label, skala }: { value?: number; onPick: (v: number) => void; label: string; skala: KirLevel[] }) {
  return (
    <div className="kir-skor" role="radiogroup" aria-label={label}>
      {skala.map((l) => (
        <button key={l.skor} type="button" role="radio" aria-checked={value === l.skor} className={value === l.skor ? 'on' : ''} onClick={() => onPick(l.skor)} title={l.label}>
          {l.skor}
        </button>
      ))}
    </div>
  );
}

function IndikatorRow({
  no,
  ind,
  skala,
  pendekatan,
  gabungan,
  daftarPendekatan,
  skor,
  efektif,
  campuran,
  onSkor,
  onCampuran,
}: {
  no: number;
  ind: KirIndikator;
  skala: KirLevel[];
  pendekatan: KirPendekatan;
  gabungan: boolean;
  daftarPendekatan: KirPendekatanInfo[];
  skor?: number;
  efektif?: number;
  campuran: Partial<Record<KirVarian, number | null>>;
  onSkor: (v: number) => void;
  onCampuran: (varian: KirVarian, v: number) => void;
}) {
  const isCampuran = gabungan && !!ind.varian;
  const varianKhusus = kirVarianUntuk(ind, pendekatan);
  // Pendekatan baru yang belum diberi deskriptor di rubrik ini: tampilkan varian pertama
  // yang ada agar item tetap bisa dinilai, dan beri tahu varian mana yang dipakai.
  const varian = varianKhusus ?? (ind.varian ? kirVarianCampuran(ind)[0] ?? null : null);
  const deskriptor = ind.deskriptor || (varian ? ind.varian?.[varian] : undefined);
  const bobot = kirBobot(ind);

  return (
    <div className="kir-card kir-ind">
      <div className="kir-ind-head">
        <h3 className="kir-h3">{no}. {ind.nama}</h3>
        {bobot > 1 && <span className="kir-muted kir-small">Bobot {bobot}</span>}
        {!isCampuran && ind.varian && varian && !varianKhusus && (
          <span className="kir-muted kir-small">Deskriptor {kirLabelVarian(varian, daftarPendekatan)}</span>
        )}
        {isCampuran && <span className="kir-strong kir-num">{efektif ?? '-'}</span>}
      </div>

      {!isCampuran && deskriptor && (
        <table className="kir-skor-tabel">
          <thead>
            <tr>
              <th>Deskripsi</th>
              <th className="kir-skor-kol">Skor</th>
              <th className="kir-centang-kol">Pilih</th>
            </tr>
          </thead>
          <tbody>
            {skala.map((l, idx) => {
              const dipilih = skor === l.skor;
              return (
                <tr key={l.skor} className={dipilih ? 'on' : ''} onClick={() => onSkor(l.skor)}>
                  <td>{deskriptor[idx]}</td>
                  <td className="kir-skor-kol">
                    <strong>{l.skor}</strong>
                    <span className="kir-muted kir-small">{l.label}</span>
                  </td>
                  <td className="kir-centang-kol">
                    <input
                      type="checkbox"
                      checked={dipilih}
                      onChange={() => onSkor(l.skor)}
                      onClick={(e) => e.stopPropagation()}
                      aria-label={`Skor ${l.skor} (${l.label}) untuk indikator ${no}`}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {isCampuran && ind.varian && (
        <div className="kir-campuran">
          {kirVarianCampuran(ind).map((v) => (
            <details key={v} className="kir-campuran-row">
              <summary>
                <span>{kirLabelVarian(v, daftarPendekatan)}</span>
                <span onClick={(e) => e.preventDefault()}>
                  <SkorButtons skala={skala} value={campuran[v] ?? undefined} onPick={(s) => onCampuran(v, s)} label={`Skor ${kirLabelVarian(v, daftarPendekatan)} indikator ${no}`} />
                </span>
              </summary>
              <ol className="kir-campuran-desc">
                {skala.map((l, idx) => (
                  <li key={l.skor}><b>{l.skor}</b> {ind.varian![v]![idx]}</li>
                ))}
              </ol>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
