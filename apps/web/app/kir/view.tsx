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

type Anggota = { nisn: string; nama: string };

export type Penilaian = {
  id: string;
  rubrik_id: string;
  rubrik?: { versi: number };
  tahun_ajaran: string | null;
  semester: string | null;
  kelas: string;
  anggota: Anggota[];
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
  kelas: string;
  anggota: Anggota[];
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

const today = () => {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};

const emptyForm = (): FormState => ({
  kelas: '',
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

const formatTanggal = (v: string | null) =>
  v ? new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(v)) : '—';
const nilaiText = (v: string | number | null) =>
  v == null ? '—' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 });

/** Warna kategori menurut urutannya di rubrik (teratas = terbaik). */
const kategoriClass = (rubrik: RubrikVersi | undefined, k: string | null) => {
  if (!k || !rubrik) return '';
  const idx = rubrik.data.kategori.findIndex((x) => x.label === k);
  const n = rubrik.data.kategori.length;
  if (idx < 0) return 'b';
  if (idx === 0) return 'sb';
  if (idx === n - 1) return 'k';
  return idx === 1 ? 'b' : 'c';
};

type TabKey = 'penilaian' | 'rubrik';

export default function KirView({ user }: { user: { roles?: string[]; role?: string; nama?: string } }) {
  const isAdmin = [...(user?.roles || []), user?.role].some((r) =>
    ['ADMIN', 'ADMINISTRATOR'].includes(String(r).toUpperCase())
  );

  const [tab, setTab] = useState<TabKey>('penilaian');
  const [rows, setRows] = useState<Penilaian[]>([]);
  const [kelasList, setKelasList] = useState<string[]>([]);
  const [tahun, setTahun] = useState<{ tahun_ajaran: string | null; semester: string | null }>({ tahun_ajaran: null, semester: null });
  const [rubrikAktif, setRubrikAktif] = useState<RubrikVersi | null>(null);
  const cache = useRef(new Map<string, RubrikVersi>());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [kelasFilter, setKelasFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const [form, setForm] = useState<{ state: FormState; rubrik: RubrikVersi } | null>(null);

  const ingat = (r: RubrikVersi) => {
    cache.current.set(r.id, r);
    return r;
  };
  const getRubrik = useCallback(async (id: string) => {
    const hit = cache.current.get(id);
    if (hit) return hit;
    return ingat(await kirApi(`rubrik/${id}`));
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [list, opsi, rubrik] = await Promise.all([kirApi('penilaian'), kirApi('opsi'), kirApi('rubrik')]);
      setRows(list);
      setKelasList(opsi.kelas || []);
      setTahun({ tahun_ajaran: opsi.tahun_ajaran, semester: opsi.semester });
      setRubrikAktif(ingat(rubrik));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!kelasFilter || r.kelas === kelasFilter) &&
        (!statusFilter || r.status === statusFilter) &&
        (!q ||
          r.judul.toLowerCase().includes(q) ||
          (r.bidang || '').toLowerCase().includes(q) ||
          r.anggota.some((a) => a.nama.toLowerCase().includes(q) || a.nisn.includes(q)))
    );
  }, [rows, kelasFilter, statusFilter, search]);

  const selesai = rows.filter((r) => r.status === 'Selesai');
  const rataRata = selesai.length
    ? selesai.reduce((s, r) => s + Number(r.nilai_akhir || 0), 0) / selesai.length
    : null;

  const openForm = async (row?: Penilaian) => {
    setError('');
    setNotice('');
    try {
      if (!row) {
        if (!rubrikAktif) return;
        return setForm({ state: emptyForm(), rubrik: rubrikAktif });
      }
      const rubrik = await getRubrik(row.rubrik_id);
      setForm({
        rubrik,
        state: {
          id: row.id,
          kelas: row.kelas,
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
      title: 'Hapus penilaian?',
      text: `Penilaian "${row.judul}" akan dihapus permanen.`,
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

  if (form && rubrikAktif) {
    return (
      <KirForm
        initial={form.state}
        rubrik={form.rubrik}
        rubrikAktif={rubrikAktif}
        kelasList={kelasList}
        penilai={user?.nama || ''}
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
    { key: 'penilaian', label: 'Penilaian', icon: 'journal-check', badge: rows.length || undefined },
    { key: 'rubrik', label: 'Rubrik', icon: 'list-check', hint: rubrikAktif ? `Versi ${rubrikAktif.versi}` : undefined },
  ];

  return (
    <div className="kir-page">
      {tab === 'penilaian' && (
        <>
          <DesktopFab label="Nilai Proposal" icon="plus-lg" onClick={() => openForm()} />
          <MobileFab label="Nilai Proposal" icon="plus-lg" onClick={() => openForm()} />
        </>
      )}

      <header className="kir-head">
        <div>
          <h1>Penilaian Proposal KIR</h1>
          <p>
            Karya Ilmiah Remaja · Performance Assessment
            {tahun.tahun_ajaran ? ` · TA ${tahun.tahun_ajaran}${tahun.semester ? ` ${tahun.semester}` : ''}` : ''}
            {rubrikAktif ? ` · Rubrik versi ${rubrikAktif.versi}` : ''}
          </p>
        </div>
      </header>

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
        rubrikAktif ? (
          <RubrikEditor
            rubrikAktif={rubrikAktif}
            onChanged={async (r, msg) => {
              setRubrikAktif(ingat(r));
              setNotice(msg);
              await refresh();
            }}
          />
        ) : (
          <div className="kir-card kir-loading"><Spinner variant="buble" size={28} /></div>
        )
      ) : (
        <>
          <div className="kir-stats">
            <div className="kir-stat">
              <span>Total penilaian</span>
              <strong>{rows.length}</strong>
              <small>{isAdmin ? 'Seluruh penilai' : 'Yang Anda nilai'}</small>
            </div>
            <div className="kir-stat">
              <span>Selesai dinilai</span>
              <strong>{selesai.length}</strong>
              <small>{rows.length - selesai.length} masih draf</small>
            </div>
            <div className="kir-stat">
              <span>Rata-rata nilai</span>
              <strong>{rataRata == null ? '—' : nilaiText(Math.round(rataRata * 100) / 100)}</strong>
              <small>Dari penilaian selesai</small>
            </div>
          </div>

          <FilterToolbar>
            <FilterSelect
              label="Kelas"
              icon="people"
              value={kelasFilter}
              onChange={setKelasFilter}
              options={[{ value: '', label: 'Semua Kelas' }, ...[...new Set([...kelasList, ...rows.map((r) => r.kelas)])].sort().map((k) => ({ value: k, label: k }))]}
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
            <FilterSearch label="Pencarian" value={search} onChange={setSearch} placeholder="Cari judul, siswa, NISN..." />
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
                      <th>Siswa / Kelompok</th>
                      <th>Judul Proposal</th>
                      <th>Pendekatan</th>
                      <th>Status</th>
                      <th style={{ textAlign: 'center' }}>Skor</th>
                      <th style={{ textAlign: 'center' }}>Nilai</th>
                      <th>Kategori</th>
                      <th style={{ textAlign: 'center', width: 130 }}>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((r, i) => (
                      <tr key={r.id}>
                        <td style={{ textAlign: 'center', color: 'var(--n-muted)' }}>{i + 1}</td>
                        <td>
                          <div className="kir-title">{r.anggota.map((a) => a.nama).join(', ')}</div>
                          <div className="kir-sub">{r.kelas} · {formatTanggal(r.tanggal_penilaian)}{isAdmin ? ` · ${r.penilai_nama}` : ''}</div>
                        </td>
                        <td>
                          <div className="kir-judul" title={r.judul}>{r.judul}</div>
                          <div className="kir-sub">
                            {r.bidang ? `${r.bidang} · ` : ''}Rubrik v{r.rubrik?.versi ?? '?'}
                          </div>
                        </td>
                        <td>{r.pendekatan}</td>
                        <td><span className={`kir-badge ${r.status === 'Selesai' ? 'done' : 'draft'}`}>{r.status}</span></td>
                        <td style={{ textAlign: 'center' }}>{r.total ?? '—'}<span className="kir-sub"> / {r.skor_maks}</span></td>
                        <td style={{ textAlign: 'center' }}><strong>{nilaiText(r.nilai_akhir)}</strong></td>
                        <td>{r.kategori ? <span className={`kir-kat ${kategoriClass(cache.current.get(r.rubrik_id) || rubrikAktif || undefined, r.kategori)}`}>{r.kategori}</span> : '—'}</td>
                        <td>
                          <ActionGroup align="center">
                            <ActionButton action="edit" tooltip="Ubah Penilaian" onClick={() => openForm(r)} />
                            <ActionButton action="print" tooltip="Cetak Form Penilaian" onClick={() => print(r)} />
                            <ActionButton action="delete" tooltip="Hapus" onClick={() => remove(r)} />
                          </ActionGroup>
                        </td>
                      </tr>
                    ))}
                    {!filtered.length && (
                      <tr>
                        <td colSpan={9}>
                          <div className="kir-empty">
                            <i className="bi bi-journal-richtext" />
                            <h4>Belum ada penilaian</h4>
                            <p>Klik &ldquo;Nilai Proposal&rdquo; untuk mulai menilai proposal KIR siswa.</p>
                          </div>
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

/* ============================== FORM PENILAIAN ============================== */

function KirForm({
  initial,
  rubrik: rubrikAwal,
  rubrikAktif,
  kelasList,
  penilai,
  onCancel,
  onSaved,
}: {
  initial: FormState;
  rubrik: RubrikVersi;
  rubrikAktif: RubrikVersi;
  kelasList: string[];
  penilai: string;
  onCancel: () => void;
  onSaved: (msg: string) => void;
}) {
  const [f, setF] = useState<FormState>(initial);
  const [rubrik, setRubrik] = useState<RubrikVersi>(rubrikAwal);
  const [pindahRubrik, setPindahRubrik] = useState(false);
  const [siswa, setSiswa] = useState<Anggota[]>([]);
  const [siswaLoading, setSiswaLoading] = useState(false);
  const [siswaSearch, setSiswaSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!f.kelas) return setSiswa([]);
    let alive = true;
    setSiswaLoading(true);
    kirApi(`siswa?kelas=${encodeURIComponent(f.kelas)}`)
      .then((d) => alive && setSiswa(d))
      .catch((e) => alive && setError(errorMessage(e)))
      .finally(() => alive && setSiswaLoading(false));
    return () => {
      alive = false;
    };
  }, [f.kelas]);

  const data = rubrik.data;
  const daftar = useMemo(() => kirDaftarIndikator(data), [data]);
  const hasil = useMemo(() => kirHitung(data, f.pendekatan, f.skor, f.skor_campuran, false), [data, f.pendekatan, f.skor, f.skor_campuran]);
  const adaVarian = daftar.some((d) => d.varian);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setF((p) => ({ ...p, [key]: value }));
  const setSkor = (no: number, v: number) => setF((p) => ({ ...p, skor: { ...p.skor, [no]: p.skor[no] === v ? undefined : v } }));
  const setCampuran = (no: number, varian: KirVarian, v: number) =>
    setF((p) => {
      const row = { ...(p.skor_campuran[no] || {}) };
      if (row[varian] === v) delete row[varian];
      else row[varian] = v;
      return { ...p, skor_campuran: { ...p.skor_campuran, [no]: row } };
    });

  const toggleSiswa = (s: Anggota) =>
    setF((p) => {
      const ada = p.anggota.some((a) => a.nisn === s.nisn);
      if (!ada && p.anggota.length >= 6) return p;
      return { ...p, anggota: ada ? p.anggota.filter((a) => a.nisn !== s.nisn) : [...p.anggota, s] };
    });

  const pakaiRubrikAktif = async () => {
    const res = await Swal.fire({
      title: `Pindah ke rubrik versi ${rubrikAktif.versi}?`,
      text: 'Semua skor indikator akan dikosongkan dan perlu dinilai ulang. Identitas dan umpan balik tetap.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Pindah',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    setRubrik(rubrikAktif);
    setPindahRubrik(true);
    setF((p) => ({ ...p, skor: {}, skor_campuran: {} }));
  };

  const save = async (status: 'Draf' | 'Selesai') => {
    setError('');
    if (!f.kelas || !f.anggota.length || !f.judul.trim()) {
      setError('Lengkapi kelas, siswa, dan judul proposal terlebih dahulu.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (status === 'Selesai' && !hasil.lengkap) {
      setError(`Baru ${hasil.terisi} dari ${hasil.jumlah_indikator} indikator yang diberi skor. Lengkapi semua indikator atau simpan sebagai draf.`);
      return;
    }
    setBusy(true);
    try {
      const skor: Record<string, number> = {};
      for (const [k, v] of Object.entries(f.skor)) if (typeof v === 'number') skor[k] = v;
      const body = {
        kelas: f.kelas,
        anggota: f.anggota,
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
      onSaved(status === 'Selesai' ? 'Penilaian disimpan dan ditandai selesai.' : 'Draf penilaian disimpan.');
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const siswaTampil = siswa.filter(
    (s) => !siswaSearch.trim() || s.nama.toLowerCase().includes(siswaSearch.toLowerCase()) || s.nisn.includes(siswaSearch)
  );

  return (
    <div className="kir-page kir-form">
      <header className="kir-head">
        <button type="button" className="kir-back" onClick={onCancel} aria-label="Kembali">
          <i className="bi bi-arrow-left" />
        </button>
        <div>
          <h1>{f.id ? 'Ubah Penilaian Proposal' : 'Penilaian Proposal KIR'}</h1>
          <p>{data.petunjuk || 'Berikan skor 1–4 pada setiap indikator sesuai deskriptor yang paling mendekati kinerja siswa.'}</p>
        </div>
      </header>

      {f.id && rubrik.id !== rubrikAktif.id && (
        <div className="kir-alert info">
          <span>
            Penilaian ini memakai <b>rubrik versi {rubrik.versi}</b>. Rubrik aktif saat ini versi {rubrikAktif.versi}.
          </span>
          <Button variant="outline" size="sm" onClick={pakaiRubrikAktif}>Pakai versi {rubrikAktif.versi}</Button>
        </div>
      )}

      {error && (
        <div className="kir-alert error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup">×</button>
        </div>
      )}

      {/* ------------------------------ Identitas ------------------------------ */}
      <section className="kir-card kir-section">
        <h2>Identitas</h2>
        <div className="kir-grid">
          <label className="kir-field">
            <span>Kelas <b>*</b></span>
            <select value={f.kelas} onChange={(e) => setF((p) => ({ ...p, kelas: e.target.value, anggota: p.kelas === e.target.value ? p.anggota : [] }))}>
              <option value="">— Pilih kelas —</option>
              {[...new Set([...kelasList, ...(f.kelas ? [f.kelas] : [])])].map((k) => (
                <option key={k} value={k}>{k}</option>
              ))}
            </select>
          </label>
          <label className="kir-field">
            <span>Hari / tanggal penilaian</span>
            <input type="date" value={f.tanggal_penilaian} onChange={(e) => set('tanggal_penilaian', e.target.value)} />
          </label>
          <label className="kir-field kir-span2">
            <span>Judul proposal <b>*</b></span>
            <textarea rows={2} maxLength={500} value={f.judul} onChange={(e) => set('judul', e.target.value)} placeholder="Tulis judul proposal penelitian" />
          </label>
          <label className="kir-field">
            <span>Bidang penelitian</span>
            <input maxLength={120} value={f.bidang} onChange={(e) => set('bidang', e.target.value)} placeholder="Contoh: Biologi, Sosial, Teknologi" />
          </label>
          <div className="kir-field">
            <span>Nama penilai</span>
            <input value={penilai} readOnly disabled />
          </div>
          <div className="kir-field kir-span2">
            <span>Pendekatan penelitian <b>*</b></span>
            <div className="kir-chips" role="radiogroup">
              {KIR_PENDEKATAN.map((p) => (
                <button key={p} type="button" role="radio" aria-checked={f.pendekatan === p} className={f.pendekatan === p ? 'on' : ''} onClick={() => set('pendekatan', p)}>
                  {p}
                </button>
              ))}
            </div>
            {f.pendekatan === 'Campuran' && adaVarian && (
              <small className="kir-hint">Indikator dengan deskriptor per pendekatan dinilai pada tiap deskriptor yang relevan; skornya rata-rata yang dibulatkan.</small>
            )}
          </div>
          <div className="kir-field kir-span2">
            <span>Nama siswa / kelompok <b>*</b> <em>({f.anggota.length}/6 dipilih)</em></span>
            {f.anggota.length > 0 && (
              <div className="kir-selected">
                {f.anggota.map((a, i) => (
                  <span key={a.nisn}>
                    {i + 1}. {a.nama}
                    <button type="button" onClick={() => toggleSiswa(a)} aria-label={`Hapus ${a.nama}`}>×</button>
                  </span>
                ))}
              </div>
            )}
            {!f.kelas ? (
              <small className="kir-hint">Pilih kelas untuk menampilkan daftar siswa.</small>
            ) : siswaLoading ? (
              <div className="kir-loading small"><Spinner variant="buble" size={20} /></div>
            ) : (
              <div className="kir-siswa">
                <input value={siswaSearch} onChange={(e) => setSiswaSearch(e.target.value)} placeholder="Cari nama atau NISN" />
                <div className="kir-siswa-list">
                  {siswaTampil.map((s) => {
                    const on = f.anggota.some((a) => a.nisn === s.nisn);
                    return (
                      <label key={s.nisn} className={on ? 'on' : ''}>
                        <input type="checkbox" checked={on} onChange={() => toggleSiswa(s)} disabled={!on && f.anggota.length >= 6} />
                        <span>{s.nama}</span>
                        <small>{s.nisn}</small>
                      </label>
                    );
                  })}
                  {!siswaTampil.length && <small className="kir-hint">Tidak ada siswa.</small>}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ------------------------------- Rubrik -------------------------------- */}
      {data.aspek.map((aspek, ai) => {
        const milik = daftar.filter((d) => d.aspekIndex === ai);
        const terisi = milik.filter((d) => typeof hasil.skor[String(d.no)] === 'number').length;
        return (
          <section key={`${aspek.kode}-${ai}`} className="kir-card kir-section">
            <div className="kir-section-head">
              <h2>{aspek.kode}. {aspek.nama}</h2>
              <span className="kir-subtotal">
                Subtotal {aspek.kode}: <strong>{hasil.sementara[aspek.kode] ?? 0}</strong> / {milik.length * 4}
                <small> · {terisi}/{milik.length} terisi</small>
              </span>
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

      {/* ---------------------------- Umpan balik ----------------------------- */}
      <section className="kir-card kir-section">
        <h2>Catatan dan Umpan Balik</h2>
        <div className="kir-grid">
          <label className="kir-field kir-span2">
            <span>Kekuatan proposal</span>
            <textarea rows={3} maxLength={4000} value={f.kekuatan} onChange={(e) => set('kekuatan', e.target.value)} />
          </label>
          <label className="kir-field kir-span2">
            <span>Hal yang perlu diperbaiki</span>
            <textarea rows={3} maxLength={4000} value={f.perbaikan} onChange={(e) => set('perbaikan', e.target.value)} />
          </label>
          <label className="kir-field kir-span2">
            <span>Saran tindak lanjut</span>
            <textarea rows={3} maxLength={4000} value={f.saran} onChange={(e) => set('saran', e.target.value)} />
          </label>
        </div>
      </section>

      {/* ----------------------- Rekapitulasi (sticky) ------------------------ */}
      <div className="kir-summary">
        <div className="kir-summary-scores">
          {data.aspek.map((a, ai) => (
            <span key={`${a.kode}-${ai}`}>
              {a.kode}: <strong>{hasil.sementara[a.kode] ?? 0}</strong>/{daftar.filter((d) => d.aspekIndex === ai).length * 4}
            </span>
          ))}
          <span>Total: <strong>{Object.values(hasil.sementara).reduce((s, v) => s + v, 0)}</strong>/{hasil.skor_maks}</span>
          <span className="kir-summary-nilai">
            Nilai: <strong>{hasil.nilai_akhir == null ? '—' : nilaiText(hasil.nilai_akhir)}</strong>
            {hasil.kategori && (
              <em className={`kir-kat ${kategoriClass(rubrik, hasil.kategori)}`}>
                {hasil.kategori}{hasil.keputusan ? ` · ${hasil.keputusan}` : ''}
              </em>
            )}
            {!hasil.lengkap && <small> ({hasil.terisi}/{hasil.jumlah_indikator} terisi)</small>}
          </span>
        </div>
        <div className="kir-summary-actions">
          <Button variant="cancel" onClick={onCancel} disabled={busy}>Batal</Button>
          <Button variant="secondary" onClick={() => save('Draf')} disabled={busy} icon="save">Simpan Draf</Button>
          <Button variant="primary" onClick={() => save('Selesai')} disabled={busy || !hasil.lengkap} isLoading={busy} icon="save">Selesai &amp; Simpan</Button>
        </div>
      </div>
    </div>
  );
}

function SkorButtons({ value, onPick, label, level }: { value?: number; onPick: (v: number) => void; label: string; level: string[] }) {
  return (
    <div className="kir-skor" role="radiogroup" aria-label={label}>
      {[4, 3, 2, 1].map((s, i) => (
        <button key={s} type="button" role="radio" aria-checked={value === s} className={value === s ? `on s${s}` : ''} onClick={() => onPick(s)} title={level[i]}>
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
    <div className={`kir-ind ${efektif ? 'filled' : ''}`}>
      <div className="kir-ind-head">
        <span className="kir-ind-no">{no}</span>
        <h3>{ind.nama}</h3>
        {isCampuran && <span className="kir-ind-score">Skor: <strong>{efektif ?? '—'}</strong></span>}
      </div>

      {!isCampuran && deskriptor && (
        <>
          {varian && <small className="kir-hint">Deskriptor {KIR_LABEL_VARIAN[varian]}</small>}
          <div className="kir-levels" role="radiogroup" aria-label={`Skor indikator ${no}`}>
            {[4, 3, 2, 1].map((s, idx) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={skor === s}
                className={`kir-level ${skor === s ? `on s${s}` : ''}`}
                onClick={() => onSkor(s)}
              >
                <span className="kir-level-score">{s} <em>{level[idx]}</em></span>
                <span className="kir-level-text">{deskriptor[idx]}</span>
              </button>
            ))}
          </div>
        </>
      )}

      {isCampuran && ind.varian && (
        <div className="kir-campuran">
          {kirVarianCampuran(ind).map((v) => (
            <details key={v} className="kir-campuran-row">
              <summary>
                <span>{KIR_LABEL_VARIAN[v]}</span>
                <span onClick={(e) => e.preventDefault()}>
                  <SkorButtons value={campuran[v] ?? undefined} level={level} onPick={(s) => onCampuran(v, s)} label={`Skor ${KIR_LABEL_VARIAN[v]} indikator ${no}`} />
                </span>
              </summary>
              <ol className="kir-campuran-desc">
                {[4, 3, 2, 1].map((s, idx) => (
                  <li key={s}><b>{s}</b> {ind.varian![v]![idx]}</li>
                ))}
              </ol>
            </details>
          ))}
          <small className="kir-hint">Kosongkan deskriptor yang tidak relevan. Klik baris untuk melihat deskriptor.</small>
        </div>
      )}
    </div>
  );
}
