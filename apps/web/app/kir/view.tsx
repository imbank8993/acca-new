'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import { ActionButton, ActionGroup } from '@/components/ui/ActionButtons';
import { Button } from '@/components/ui/Button';
import { FilterToolbar, FilterSearch, FilterSelect } from '@/components/ui/FilterToolbar';
import { Spinner } from '@/components/ui/Spinner';
import { Tab, type TabItem } from '@/components/ui/Tab';
import { MobileFab } from '@/components/mobile';
import { DesktopFab } from '@/components/ui/DesktopFab';
import {
  KIR_LABEL_VARIAN,
  KIR_PENDEKATAN,
  kirDaftarIndikator,
  kirHitung,
  kirVarianCampuran,
  kirVarianUntuk,
  type KirIndikator,
  type KirPendekatan,
  type KirSkorCampuran,
  type KirVarian,
  type RubrikVersi,
} from './rubrik';
import { cetakPenilaian } from './print';
import RubrikEditor from './rubrik-editor';
import { errorMessage, kirApi } from './api';
import './kir.css';

export type Siswa = { nisn: string; nama: string; kelas: string };

export type Jenis = {
  id: string;
  nama: string;
  aktif: boolean;
  urutan: number;
  rubrik_aktif: { id: string; versi: number } | null;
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

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const emptyForm = (): FormState => ({
  anggota: [],
  judul: '',
  bidang: '',
  pendekatan: 'Kuantitatif',
  tanggal_penilaian: today(),
  skor: {},
  skor_campuran: {},
  kekuatan: '',
  perbaikan: '',
  saran: '',
});

const nilaiText = (v: string | number | null) =>
  v == null ? '-' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const urutKelas = (a: string, b: string) => a.localeCompare(b, 'id', { numeric: true });

type TabKey = 'penilaian' | 'rubrik';

export default function KirView({ user }: { user: { roles?: string[]; role?: string; nama?: string } }) {
  const isAdmin = [...(user?.roles || []), user?.role].some((r) =>
    ['ADMIN', 'ADMINISTRATOR'].includes(String(r).toUpperCase())
  );

  const [tab, setTab] = useState<TabKey>('penilaian');
  const [rows, setRows] = useState<Penilaian[]>([]);
  const [jenis, setJenis] = useState<Jenis[]>([]);
  const cache = useRef(new Map<string, RubrikVersi>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [jenisFilter, setJenisFilter] = useState('');
  const [kelasFilter, setKelasFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [form, setForm] = useState<{ state: FormState; rubrik: RubrikVersi; jenis: Jenis } | null>(null);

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
      const [list, daftarJenis] = await Promise.all([kirApi('penilaian'), kirApi('jenis')]);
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

  const jenisAktif = jenis.filter((j) => j.aktif && j.rubrik_aktif);
  const kelasOpsi = useMemo(
    () => [...new Set(rows.flatMap((r) => r.kelas.split(', ')))].filter(Boolean).sort(urutKelas),
    [rows]
  );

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

  const openForm = async (row?: Penilaian) => {
    setError('');
    setNotice('');
    try {
      if (!row) {
        const j = jenisAktif.find((x) => x.id === jenisFilter) || jenisAktif[0];
        if (!j?.rubrik_aktif) return setError('Belum ada jenis penilaian yang aktif.');
        return setForm({ state: emptyForm(), rubrik: await getRubrik(j.rubrik_aktif.id), jenis: j });
      }
      const rubrik = await getRubrik(row.rubrik_id);
      const j = jenis.find((x) => x.id === rubrik.jenis_id);
      if (!j) return setError('Jenis penilaian tidak ditemukan.');
      setForm({
        rubrik,
        jenis: j,
        state: {
          id: row.id,
          anggota: row.anggota,
          judul: row.judul,
          bidang: row.bidang || '',
          pendekatan: row.pendekatan,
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
      cetakPenilaian(row, await getRubrik(row.rubrik_id));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const remove = async (row: Penilaian) => {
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
        rubrik={form.rubrik}
        jenis={form.jenis}
        jenisAktif={jenisAktif}
        getRubrik={getRubrik}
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

      {tab === 'rubrik' && isAdmin ? (
        <RubrikEditor
          jenis={jenis}
          onChanged={async (msg) => {
            setNotice(msg);
            await refresh();
          }}
        />
      ) : (
        <>
          <FilterToolbar>
            {jenis.length > 1 && (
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
            <FilterSearch label="Pencarian" value={search} onChange={setSearch} placeholder="Cari nama atau judul" />
          </FilterToolbar>

          <div className="kir-card">
            {loading ? (
              <div className="kir-loading"><Spinner variant="buble" size={28} /></div>
            ) : (
              <div className="kir-table-wrap">
                <table className="kir-table">
                  <thead>
                    <tr>
                      <th style={{ width: 45, textAlign: 'center' }}>No</th>
                      <th>Siswa</th>
                      <th>Judul</th>
                      {jenis.length > 1 && <th>Jenis</th>}
                      <th style={{ textAlign: 'center' }}>Nilai</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'center', width: 130 }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r, i) => (
                      <tr key={r.id}>
                        <td style={{ textAlign: 'center', color: 'var(--n-muted)' }}>{i + 1}</td>
                        <td>
                          <div className="kir-title">{r.anggota.map((a) => a.nama).join(', ')}</div>
                          <div className="kir-sub">{r.kelas}{isAdmin ? ` | ${r.penilai_nama}` : ''}</div>
                        </td>
                        <td><div className="kir-judul" title={r.judul}>{r.judul}</div></td>
                        {jenis.length > 1 && <td>{r.rubrik?.jenis.nama ?? '-'}</td>}
                        <td style={{ textAlign: 'center' }}>
                          <strong>{nilaiText(r.nilai_akhir)}</strong>
                          {r.kategori && <div className="kir-sub">{r.kategori}</div>}
                        </td>
                        <td><span className={`kir-badge ${r.status === 'Selesai' ? 'done' : 'draft'}`}>{r.status}</span></td>
                        <td>
                          <ActionGroup align="center">
                            <ActionButton action="edit" tooltip="Ubah" onClick={() => openForm(r)} />
                            <ActionButton action="print" tooltip="Cetak" onClick={() => print(r)} />
                            <ActionButton action="delete" tooltip="Hapus" onClick={() => remove(r)} />
                          </ActionGroup>
                        </td>
                      </tr>
                    ))}
                    {!filtered.length && (
                      <tr>
                        <td colSpan={7}>
                          <div className="kir-empty">Belum ada penilaian.</div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ============================== PILIH SISWA ============================== */

let rosterCache: Promise<Siswa[]> | null = null;
const muatRoster = () => {
  rosterCache ??= kirApi('siswa').catch((e) => {
    rosterCache = null;
    throw e;
  });
  return rosterCache;
};

function PilihSiswa({ value, onChange }: { value: Siswa[]; onChange: (v: Siswa[]) => void }) {
  const [roster, setRoster] = useState<Siswa[] | null>(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    let alive = true;
    muatRoster()
      .then((d) => alive && setRoster(d))
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, []);

  const dipilih = new Set(value.map((v) => v.nisn));
  const kata = q.trim().toLowerCase();
  const hasil = kata
    ? (roster || []).filter((s) => s.nama.toLowerCase().includes(kata) || s.nisn.includes(kata) || s.kelas.toLowerCase().includes(kata)).slice(0, 30)
    : [];

  const tambah = (s: Siswa) => {
    if (!dipilih.has(s.nisn) && value.length < MAKS_ANGGOTA) onChange([...value, s]);
    setQ('');
  };
  const hapus = (s: Siswa) => onChange(value.filter((v) => v.nisn !== s.nisn));

  return (
    <div className="kir-siswa">
      {value.map((a) => (
        <div key={a.nisn} className="kir-siswa-item">
          <span>{a.nama}</span>
          <small>{a.kelas}</small>
          <button type="button" onClick={() => hapus(a)} aria-label={`Hapus ${a.nama}`}><i className="bi bi-x-lg" /></button>
        </div>
      ))}
      {value.length < MAKS_ANGGOTA && (
        <div className="kir-siswa-cari">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={roster ? 'Ketik nama siswa' : 'Memuat data siswa...'}
            disabled={!roster}
          />
          {kata && (
            <div className="kir-siswa-hasil">
              {hasil.map((s) => (
                <button key={s.nisn} type="button" onClick={() => tambah(s)} disabled={dipilih.has(s.nisn)}>
                  <span>{s.nama}</span>
                  <small>{s.kelas}</small>
                </button>
              ))}
              {!hasil.length && <div className="kir-siswa-kosong">Tidak ditemukan</div>}
            </div>
          )}
        </div>
      )}
      {error && <small className="kir-error-text">{error}</small>}
    </div>
  );
}

/* ============================== FORM PENILAIAN ============================== */

function KirForm({
  initial,
  rubrik: rubrikAwal,
  jenis: jenisAwal,
  jenisAktif,
  getRubrik,
  onCancel,
  onSaved,
}: {
  initial: FormState;
  rubrik: RubrikVersi;
  jenis: Jenis;
  jenisAktif: Jenis[];
  getRubrik: (id: string) => Promise<RubrikVersi>;
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const [f, setF] = useState<FormState>(initial);
  const [rubrik, setRubrik] = useState<RubrikVersi>(rubrikAwal);
  const [jenis, setJenis] = useState<Jenis>(jenisAwal);
  const [pindahRubrik, setPindahRubrik] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const data = rubrik.data;
  const daftar = useMemo(() => kirDaftarIndikator(data), [data]);
  const hasil = useMemo(() => kirHitung(data, f.pendekatan, f.skor, f.skor_campuran, false), [data, f.pendekatan, f.skor, f.skor_campuran]);
  const adaSkor = Object.values(f.skor).some((v) => typeof v === 'number') || Object.keys(f.skor_campuran).length > 0;
  const versiAktif = jenis.rubrik_aktif;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((p) => ({ ...p, [key]: value }));
  const setSkor = (no: number, v: number) => setF((p) => ({ ...p, skor: { ...p.skor, [no]: p.skor[no] === v ? undefined : v } }));
  const setCampuran = (no: number, varian: KirVarian, v: number) =>
    setF((p) => {
      const row = { ...(p.skor_campuran[no] || {}) };
      if (row[varian] === v) delete row[varian];
      else row[varian] = v;
      return { ...p, skor_campuran: { ...p.skor_campuran, [no]: row } };
    });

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
        skor_campuran: f.pendekatan === 'Campuran' ? f.skor_campuran : null,
        kekuatan: f.kekuatan,
        perbaikan: f.perbaikan,
        saran: f.saran,
        status,
        ...(pindahRubrik ? { pakai_rubrik_aktif: true } : {}),
      };
      if (f.id) await kirApi(`penilaian/${f.id}`, 'PATCH', body);
      else await kirApi('penilaian', 'POST', body);
      onSaved(status === 'Selesai' ? 'Penilaian disimpan.' : 'Draf disimpan.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kir-page kir-form">
      <div className="kir-head">
        <button type="button" className="kir-back" onClick={onCancel} aria-label="Kembali">
          <i className="bi bi-arrow-left" />
        </button>
        <h1>{f.id ? 'Ubah Penilaian' : 'Tambah Penilaian'}</h1>
      </div>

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

      <section className="kir-card kir-section">
        <div className="kir-grid">
          {jenisAktif.length > 1 && (
            <label className="kir-field">
              <span>Jenis penilaian</span>
              <select value={jenis.id} onChange={(e) => gantiJenis(e.target.value)} disabled={!!f.id}>
                {(f.id && !jenisAktif.some((j) => j.id === jenis.id) ? [jenis, ...jenisAktif] : jenisAktif).map((j) => (
                  <option key={j.id} value={j.id}>{j.nama}</option>
                ))}
              </select>
            </label>
          )}
          <label className="kir-field">
            <span>Tanggal</span>
            <input type="date" value={f.tanggal_penilaian} onChange={(e) => set('tanggal_penilaian', e.target.value)} />
          </label>
          <div className="kir-field kir-span2">
            <span>Siswa</span>
            <PilihSiswa value={f.anggota} onChange={(v) => set('anggota', v)} />
          </div>
          <label className="kir-field kir-span2">
            <span>Judul</span>
            <textarea rows={2} maxLength={500} value={f.judul} onChange={(e) => set('judul', e.target.value)} />
          </label>
          <label className="kir-field">
            <span>Bidang penelitian</span>
            <input maxLength={120} value={f.bidang} onChange={(e) => set('bidang', e.target.value)} />
          </label>
          <label className="kir-field">
            <span>Pendekatan</span>
            <select value={f.pendekatan} onChange={(e) => set('pendekatan', e.target.value as KirPendekatan)}>
              {KIR_PENDEKATAN.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>
        </div>
      </section>

      {data.aspek.map((aspek, ai) => {
        const milik = daftar.filter((d) => d.aspekIndex === ai);
        return (
          <section key={`${aspek.kode}-${ai}`} className="kir-card kir-section">
            <div className="kir-section-head">
              <h2>{aspek.kode}. {aspek.nama}</h2>
              <span className="kir-subtotal">{hasil.sementara[aspek.kode] ?? 0}/{milik.length * 4}</span>
            </div>
            {milik.map((ind) => (
              <IndikatorRow
                key={ind.no}
                no={ind.no}
                ind={ind}
                level={data.level}
                pendekatan={f.pendekatan}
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
        <h2>Catatan</h2>
        <div className="kir-grid">
          <label className="kir-field kir-span2">
            <span>Kekuatan</span>
            <textarea rows={2} maxLength={4000} value={f.kekuatan} onChange={(e) => set('kekuatan', e.target.value)} />
          </label>
          <label className="kir-field kir-span2">
            <span>Perlu diperbaiki</span>
            <textarea rows={2} maxLength={4000} value={f.perbaikan} onChange={(e) => set('perbaikan', e.target.value)} />
          </label>
          <label className="kir-field kir-span2">
            <span>Saran</span>
            <textarea rows={2} maxLength={4000} value={f.saran} onChange={(e) => set('saran', e.target.value)} />
          </label>
        </div>
      </section>

      <div className="kir-summary">
        <div className="kir-summary-nilai">
          {hasil.lengkap ? (
            <>
              Nilai <strong>{nilaiText(hasil.nilai_akhir)}</strong>
              {hasil.kategori && <span>{hasil.kategori}</span>}
            </>
          ) : (
            <span>{hasil.terisi} dari {hasil.jumlah_indikator} indikator dinilai</span>
          )}
        </div>
        <div className="kir-summary-actions">
          <Button variant="cancel" onClick={onCancel} disabled={busy}>Batal</Button>
          <Button variant="secondary" onClick={() => save('Draf')} disabled={busy}>Simpan Draf</Button>
          <Button variant="primary" onClick={() => save('Selesai')} disabled={busy || !hasil.lengkap} isLoading={busy}>Simpan</Button>
        </div>
      </div>
    </div>
  );
}

function SkorButtons({ value, onPick, label }: { value?: number; onPick: (v: number) => void; label: string }) {
  return (
    <div className="kir-skor" role="radiogroup" aria-label={label}>
      {[4, 3, 2, 1].map((s) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} className={value === s ? 'on' : ''} onClick={() => onPick(s)}>
          {s}
        </button>
      ))}
    </div>
  );
}

function IndikatorRow({
  no,
  ind,
  level,
  pendekatan,
  skor,
  efektif,
  campuran,
  onSkor,
  onCampuran,
}: {
  no: number;
  ind: KirIndikator;
  level: string[];
  pendekatan: KirPendekatan;
  skor?: number;
  efektif?: number;
  campuran: Partial<Record<KirVarian, number | null>>;
  onSkor: (v: number) => void;
  onCampuran: (varian: KirVarian, v: number) => void;
}) {
  const isCampuran = pendekatan === 'Campuran' && !!ind.varian;
  const varian = kirVarianUntuk(ind, pendekatan);
  const deskriptor = ind.deskriptor || (varian ? ind.varian?.[varian] : undefined);

  return (
    <div className="kir-ind">
      <div className="kir-ind-head">
        <h3>{no}. {ind.nama}</h3>
        {isCampuran && <span className="kir-ind-score">{efektif ?? '-'}</span>}
      </div>

      {!isCampuran && deskriptor && (
        <div className="kir-levels" role="radiogroup" aria-label={`Skor indikator ${no}`}>
          {[4, 3, 2, 1].map((s, idx) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={skor === s}
              className={`kir-level ${skor === s ? 'on' : ''}`}
              onClick={() => onSkor(s)}
            >
              <span className="kir-level-score">{s}</span>
              <span className="kir-level-text">
                <b>{level[idx]}</b> {deskriptor[idx]}
              </span>
            </button>
          ))}
        </div>
      )}

      {isCampuran && ind.varian && (
        <div className="kir-campuran">
          {kirVarianCampuran(ind).map((v) => (
            <details key={v} className="kir-campuran-row">
              <summary>
                <span>{KIR_LABEL_VARIAN[v]}</span>
                <span onClick={(e) => e.preventDefault()}>
                  <SkorButtons value={campuran[v] ?? undefined} onPick={(s) => onCampuran(v, s)} label={`Skor ${KIR_LABEL_VARIAN[v]} indikator ${no}`} />
                </span>
              </summary>
              <ol className="kir-campuran-desc">
                {[4, 3, 2, 1].map((s, idx) => (
                  <li key={s}><b>{s}</b> {ind.varian![v]![idx]}</li>
                ))}
              </ol>
            </details>
          ))}
        </div>
      )}
    </div>
  );
}
