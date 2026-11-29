'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Swal from 'sweetalert2';
import { Button } from '@/components/ui/Button';
import { ActionButton, ActionGroup } from '@/components/ui/ActionButtons';
import { Spinner } from '@/components/ui/Spinner';
import { Modal, ModalBody, ModalField, ModalFooter } from '@/components/ui/Modal';
import {
  KIR_UMUM,
  kirLabelVarian,
  kirSkala,
  KIR_KKM,
  kirValidasiRubrik,
  type KirAspek,
  type KirLevel,
  type KirPendekatanInfo,
  type KirDeskriptor,
  type KirIndikator,
  type KirVarian,
  type RubrikData,
  type RubrikRiwayat,
  type RubrikVersi,
} from './rubrik';
import { errorMessage, kirApi } from './api';
import type { Jenis } from './view';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const kosong = (n: number): KirDeskriptor => Array.from({ length: n }, () => '');

/** Rubrik lama (label 4–1 tanpa `skala`) diubah ke bentuk skala agar bisa diedit. */
const normal = (d: RubrikData): RubrikData => {
  const out = clone(d);
  delete out.level;
  return { ...out, skala: clone(kirSkala(d)) };
};

/** Sisipkan / buang satu kolom deskriptor di semua indikator saat tingkat skala berubah. */
const ubahKolom = (d: RubrikData, fn: (desk: KirDeskriptor) => KirDeskriptor): RubrikData => ({
  ...d,
  aspek: d.aspek.map((a) => ({
    ...a,
    indikator: a.indikator.map((ind) =>
      ind.varian
        ? { ...ind, varian: Object.fromEntries(Object.entries(ind.varian).map(([k, v]) => [k, fn(v || [])])) }
        : { ...ind, deskriptor: fn(ind.deskriptor || []) }
    ),
  })),
});
const geser = <T,>(arr: T[], i: number, d: -1 | 1) => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};
const tanggal = (v: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v));

/** Textarea yang tingginya mengikuti isi teks (saat dibuka, diketik, atau lebar berubah). */
function AutoTextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const sesuaikan = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
  }, []);
  useLayoutEffect(sesuaikan, [props.value, sesuaikan]);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lebar = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lebar) {
        lebar = el.clientWidth;
        sesuaikan();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [sesuaikan]);
  return <textarea ref={ref} rows={1} {...props} className={`kir-auto ${props.className || ''}`.trim()} />;
}

type TanyaNama = {
  judul: string;
  label: string;
  nilai?: string;
  placeholder?: string;
  maks?: number;
  tombol?: string;
  /** Tampilkan pilihan "gabungan" (untuk pendekatan baru). */
  pilihGabungan?: boolean;
};
type JawabNama = { nama: string; gabungan: boolean };

/** Dialog isian nama memakai Modal bersama (lebih lebar daripada SweetAlert). */
function useTanyaNama() {
  const [opsi, setOpsi] = useState<(TanyaNama & { resolve: (v: JawabNama | null) => void }) | null>(null);
  const [nama, setNama] = useState('');
  const [gabungan, setGabungan] = useState(false);

  const tanya = (o: TanyaNama) =>
    new Promise<JawabNama | null>((resolve) => {
      setNama(o.nilai || '');
      setGabungan(false);
      setOpsi({ ...o, resolve });
    });
  const tutup = (v: JawabNama | null) => {
    opsi?.resolve(v);
    setOpsi(null);
  };

  const elemen = opsi ? (
    <Modal open onClose={() => tutup(null)} size="md" variant={opsi.nilai ? 'edit' : 'add'} title={opsi.judul} icon={opsi.nilai ? 'pencil-square' : 'plus-lg'}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (nama.trim()) tutup({ nama: nama.trim(), gabungan });
        }}
      >
        <ModalBody>
          <ModalField label={opsi.label} required>
            <input autoFocus maxLength={opsi.maks ?? 80} value={nama} placeholder={opsi.placeholder} onChange={(e) => setNama(e.target.value)} />
          </ModalField>
          {opsi.pilihGabungan && (
            <label className="kir-cek">
              <input type="checkbox" checked={gabungan} onChange={(e) => setGabungan(e.target.checked)} />
              <span>
                Gabungan
                <small className="kir-muted"> (seperti Campuran: skor item dirata-rata dari deskriptor beberapa pendekatan)</small>
              </span>
            </label>
          )}
        </ModalBody>
        <ModalFooter>
          <Button type="button" variant="cancel" onClick={() => tutup(null)}>Batal</Button>
          <Button type="submit" variant="primary" disabled={!nama.trim()}>{opsi.tombol || 'Simpan'}</Button>
        </ModalFooter>
      </form>
    </Modal>
  ) : null;

  return [elemen, tanya] as const;
}

function IconBtn({ icon, title, onClick, disabled, danger }: { icon: string; title: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button type="button" className={`kir-icon-btn ${danger ? 'danger' : ''}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
      <i className={`bi bi-${icon}`} />
    </button>
  );
}

export default function RubrikEditor({
  jenis,
  pendekatan,
  onChanged,
}: {
  jenis: Jenis[];
  pendekatan: KirPendekatanInfo[];
  onChanged: (msg: string) => void;
}) {
  /** Pilihan varian deskriptor: Umum + pendekatan non-gabungan dari database. */
  const opsiVarian = (ind: KirIndikator) => [
    KIR_UMUM,
    ...pendekatan.filter((p) => !p.gabungan && (p.aktif !== false || !!ind.varian?.[p.kode])).map((p) => p.kode),
    ...Object.keys(ind.varian || {}).filter((k) => k !== KIR_UMUM && !pendekatan.some((p) => p.kode === k)),
  ];
  const labelVarian = (k: string) => kirLabelVarian(k, pendekatan);
  const [dialogNama, tanyaNama] = useTanyaNama();
  const [bukaId, setBukaId] = useState<string | null>(null);
  const [riwayatJenis, setRiwayatJenis] = useState<Jenis | null>(null);
  const [rubrik, setRubrik] = useState<RubrikVersi | null>(null);
  const [draft, setDraft] = useState<RubrikData | null>(null);
  const [riwayat, setRiwayat] = useState<RubrikRiwayat[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pilih = jenis.find((j) => j.id === bukaId) || null;
  const aktifId = pilih?.rubrik_aktif?.id;

  useEffect(() => {
    if (!aktifId) {
      setRubrik(null);
      setDraft(null);
      return;
    }
    let alive = true;
    setRubrik(null);
    kirApi(`rubrik/${aktifId}`)
      .then((r: RubrikVersi) => {
        if (!alive) return;
        setRubrik(r);
        setDraft(normal(r.data));
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [aktifId]);

  const berubah = useMemo(() => !!rubrik && !!draft && JSON.stringify(draft) !== JSON.stringify(normal(rubrik.data)), [draft, rubrik]);
  const nLevel = draft?.skala?.length ?? 4;

  const jalankan = useCallback(
    async (fn: () => Promise<string>) => {
      setBusy(true);
      setError('');
      try {
        onChanged(await fn());
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [onChanged]
  );

  /* ------------------------------- jenis ------------------------------- */
  const tambahJenis = async () => {
    const res = await tanyaNama({ judul: 'Tambah jenis penilaian', label: 'Nama jenis penilaian', placeholder: 'Contoh: Laporan Akhir', tombol: 'Tambah' });
    if (!res) return;
    await jalankan(async () => {
      const j = await kirApi('jenis', 'POST', { nama: res.nama });
      setBukaId(j.id);
      return `${j.nama} ditambahkan. Lengkapi aspek, item penilaian, dan kategori nilainya.`;
    });
  };

  const gantiNama = async (pilih: Jenis) => {
    const res = await tanyaNama({ judul: 'Ubah nama jenis penilaian', label: 'Nama jenis penilaian', nilai: pilih.nama });
    if (!res) return;
    await jalankan(async () => {
      await kirApi(`jenis/${pilih.id}`, 'PATCH', { nama: res.nama });
      return 'Nama diperbarui.';
    });
  };

  const toggleArsip = async (pilih: Jenis) => {
    const arsip = pilih.aktif;
    const res = await Swal.fire({
      title: arsip ? `Nonaktifkan ${pilih.nama}?` : `Aktifkan ${pilih.nama}?`,
      text: arsip ? 'Jenis ini tidak bisa dipilih untuk penilaian baru.' : undefined,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: arsip ? 'Nonaktifkan' : 'Aktifkan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    await jalankan(async () => {
      await kirApi(`jenis/${pilih.id}`, 'PATCH', { aktif: !arsip });
      return arsip ? `${pilih.nama} dinonaktifkan.` : `${pilih.nama} diaktifkan.`;
    });
  };

  /* ------------------------------- rubrik ------------------------------ */
  const simpan = async () => {
    if (!draft || !rubrik) return;
    setError('');
    let data: RubrikData;
    try {
      data = kirValidasiRubrik(draft, pendekatan);
    } catch (e) {
      setError(errorMessage(e));
      return;
    }
    await jalankan(async () => {
      const saved = await kirApi('rubrik', 'POST', { jenis_id: rubrik.jenis_id, data });
      return `Rubrik disimpan (versi ${saved.versi}).`;
    });
  };

  const rubrikStandar = async (j: Jenis) => {
    const res = await Swal.fire({
      title: `Gunakan rubrik standar untuk ${j.nama}?`,
      text: 'Isi rubrik diganti dengan rubrik standar Proposal KIR Kelas XI.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Gunakan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    await jalankan(async () => {
      await kirApi('rubrik', 'POST', { jenis_id: j.id, reset: true });
      return 'Rubrik standar digunakan.';
    });
  };

  const bukaRiwayat = async (j: Jenis) => {
    try {
      setRiwayat(await kirApi(`rubrik/riwayat?jenis_id=${j.id}`));
      setRiwayatJenis(j);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const aktifkanVersi = async (r: RubrikRiwayat) => {
    setRiwayat(null);
    await jalankan(async () => {
      await kirApi(`rubrik/${r.id}/aktifkan`, 'PATCH');
      return `Versi ${r.versi} digunakan kembali.`;
    });
  };

  /* ------------------------------ pengubah ----------------------------- */
  const ubah = (fn: (d: RubrikData) => RubrikData) => setDraft((d) => (d ? fn(clone(d)) : d));
  const ubahAspek = (ai: number, fn: (a: KirAspek) => KirAspek) => ubah((d) => ({ ...d, aspek: d.aspek.map((a, i) => (i === ai ? fn(a) : a)) }));
  const ubahInd = (ai: number, ii: number, fn: (x: KirIndikator) => KirIndikator) =>
    ubahAspek(ai, (a) => ({ ...a, indikator: a.indikator.map((x, i) => (i === ii ? fn(x) : x)) }));

  const setPerPendekatan = (ai: number, ii: number, on: boolean) =>
    ubahInd(ai, ii, (x) =>
      on
        ? { nama: x.nama, ...(x.bobot ? { bobot: x.bobot } : {}), varian: { [KIR_UMUM]: x.deskriptor || kosong(nLevel) } }
        : { nama: x.nama, ...(x.bobot ? { bobot: x.bobot } : {}), deskriptor: x.varian?.[KIR_UMUM] || Object.values(x.varian || {}).find(Boolean) || kosong(nLevel) }
    );
  const toggleVarian = (ai: number, ii: number, v: KirVarian) =>
    ubahInd(ai, ii, (x) => {
      const varian = { ...(x.varian || {}) };
      if (varian[v]) delete varian[v];
      else varian[v] = kosong(nLevel);
      return { ...x, varian };
    });

  const ubahLevel = (i: number, patch: Partial<KirLevel>) =>
    ubah((d) => ({ ...d, skala: (d.skala || []).map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
  const tambahLevel = () =>
    ubah((d) => {
      const skala = d.skala || [];
      const akhir = skala[skala.length - 1]?.skor ?? 1;
      return ubahKolom({ ...d, skala: [...skala, { skor: Math.max(0, akhir - 1), label: '' }] }, (desk) => [...desk, '']);
    });
  const hapusLevel = (i: number) =>
    ubah((d) => ubahKolom({ ...d, skala: (d.skala || []).filter((_, j) => j !== i) }, (desk) => desk.filter((_, j) => j !== i)));

  const hapusAspek = async (ai: number) => {
    const res = await Swal.fire({ title: 'Hapus aspek ini?', icon: 'warning', showCancelButton: true, confirmButtonText: 'Hapus', cancelButtonText: 'Batal', confirmButtonColor: '#ef4444' });
    if (res.isConfirmed) ubah((d) => ({ ...d, aspek: d.aspek.filter((_, i) => i !== ai) }));
  };

  const toggleBuka = async (j: Jenis) => {
    if (berubah) {
      const res = await Swal.fire({
        title: 'Buang perubahan?',
        text: 'Perubahan rubrik yang belum disimpan akan hilang.',
        icon: 'warning',
        showCancelButton: true,
        confirmButtonText: 'Buang',
        cancelButtonText: 'Batal',
      });
      if (!res.isConfirmed) return;
    }
    setBukaId((id) => (id === j.id ? null : j.id));
  };

  return (
    <div className="kir-editor">
      {dialogNama}
      <PendekatanKelola pendekatan={pendekatan} onChanged={onChanged} />

      <div className="kir-rubrik-head">
        <h2 className="kir-h2">Rubrik penilaian</h2>
        <ActionButton action="add" tooltip="Tambah jenis penilaian" onClick={tambahJenis} disabled={busy || berubah} />
      </div>

      {error && (
        <div className="kir-alert error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup">×</button>
        </div>
      )}

      {jenis.map((j) => {
        const buka = j.id === bukaId;
        return (
          <React.Fragment key={j.id}>
            <div className={`kir-card kir-rubrik-item ${buka ? 'is-open' : ''} ${j.aktif ? '' : 'is-nonaktif'}`}>
              <button type="button" className="kir-rubrik-toggle" onClick={() => toggleBuka(j)} aria-expanded={buka}>
                <i className={`bi bi-chevron-${buka ? 'down' : 'right'}`} />
                <span className="kir-rubrik-nama">{j.nama}</span>
                <span className="kir-muted kir-small">Versi {j.rubrik_aktif?.versi ?? '-'}</span>
                {!j.aktif && <span className="kir-badge draft">Nonaktif</span>}
                {j.aktif && j.siap === false && <span className="kir-badge draft">Belum ada item</span>}
              </button>
              <ActionGroup>
                <ActionButton action="edit" tooltip="Ubah nama" onClick={() => gantiNama(j)} disabled={busy} />
                <ActionButton
                  action="toggle"
                  tooltip={j.aktif ? 'Nonaktifkan' : 'Aktifkan'}
                  icon={<i className={`bi bi-toggle-${j.aktif ? 'on' : 'off'}`} />}
                  onClick={() => toggleArsip(j)}
                  disabled={busy}
                />
                <ActionButton action="view" tooltip="Riwayat versi" icon={<i className="bi bi-clock-history" />} onClick={() => bukaRiwayat(j)} disabled={busy} />
                <ActionButton action="replace" tooltip="Gunakan rubrik standar" icon={<i className="bi bi-arrow-counterclockwise" />} onClick={() => rubrikStandar(j)} disabled={busy || (buka && berubah)} />
              </ActionGroup>
            </div>
            {buka && (
              <div className="kir-rubrik-isi">
      {!rubrik || !draft ? (
                <div className="kir-card kir-loading"><Spinner variant="buble" size={28} /></div>
              ) : (
                <>
                  <section className="kir-card kir-section">
                    <div className="kir-fields">
                      <ModalField label="Judul form">
                        <input maxLength={300} value={draft.judul} onChange={(e) => ubah((d) => ({ ...d, judul: e.target.value }))} />
                      </ModalField>
                      <ModalField label="Petunjuk">
                        <AutoTextarea maxLength={3000} value={draft.petunjuk} onChange={(e) => ubah((d) => ({ ...d, petunjuk: e.target.value }))} />
                      </ModalField>
                      <ModalField label="Skala skor" hint="Urutkan dari skor tertinggi. Menambah atau menghapus tingkat ikut mengubah kolom deskriptor di semua item.">
                        <div className="kir-skala">
                          {(draft.skala || []).map((l, i) => (
                            <div key={i} className="kir-skala-row">
                              <input type="number" min={0} max={100} value={l.skor} aria-label="Skor" onChange={(e) => ubahLevel(i, { skor: Number(e.target.value) })} />
                              <input maxLength={40} value={l.label} placeholder="Label, mis. Sangat baik" aria-label="Label skor" onChange={(e) => ubahLevel(i, { label: e.target.value })} />
                              <input maxLength={300} value={l.deskripsi ?? ''} placeholder="Deskripsi, mis. Proposal layak dilaksanakan" aria-label="Deskripsi skor" onChange={(e) => ubahLevel(i, { deskripsi: e.target.value })} />
                              <IconBtn icon="trash" title="Hapus tingkat" danger onClick={() => hapusLevel(i)} disabled={nLevel <= 2} />
                            </div>
                          ))}
                        </div>
                        {nLevel < 10 && (
                          <button type="button" className="kir-link-btn" onClick={tambahLevel}>+ Tambah tingkat skor</button>
                        )}
                      </ModalField>
                    </div>
                  </section>
        
                  {draft.aspek.map((aspek, ai) => {
                    const awal = draft.aspek.slice(0, ai).reduce((s, a) => s + a.indikator.length, 0);
                    return (
                      <section key={ai} className="kir-card kir-section">
                        <div className="kir-ed-row">
                          <input className="kir-ed-kode" maxLength={4} value={aspek.kode} onChange={(e) => ubahAspek(ai, (a) => ({ ...a, kode: e.target.value.toUpperCase() }))} aria-label="Kode aspek" />
                          <input className="kir-ed-grow kir-ed-strong" maxLength={300} value={aspek.nama} placeholder="Nama aspek" onChange={(e) => ubahAspek(ai, (a) => ({ ...a, nama: e.target.value }))} />
                          <IconBtn icon="arrow-up" title="Naikkan" onClick={() => ubah((d) => ({ ...d, aspek: geser(d.aspek, ai, -1) }))} disabled={ai === 0} />
                          <IconBtn icon="arrow-down" title="Turunkan" onClick={() => ubah((d) => ({ ...d, aspek: geser(d.aspek, ai, 1) }))} disabled={ai === draft.aspek.length - 1} />
                          <IconBtn icon="trash" title="Hapus aspek" danger onClick={() => hapusAspek(ai)} disabled={draft.aspek.length <= 1} />
                        </div>
        
                        {aspek.indikator.map((ind, ii) => (
                          <div key={ii} className="kir-ed-ind">
                            <div className="kir-ed-row">
                              <span className="kir-ed-no">{awal + ii + 1}</span>
                              <input className="kir-ed-grow" maxLength={300} value={ind.nama} placeholder="Nama item penilaian" onChange={(e) => ubahInd(ai, ii, (x) => ({ ...x, nama: e.target.value }))} />
                              <label className="kir-ed-bobot" title="Bobot: skor item dikalikan angka ini">
                                <span>Bobot</span>
                                <input
                                  type="number"
                                  min={1}
                                  max={10}
                                  value={ind.bobot ?? 1}
                                  onChange={(e) => ubahInd(ai, ii, (x) => {
                                    const b = Number(e.target.value);
                                    const rest = { ...x };
                                    delete rest.bobot;
                                    return b > 1 ? { ...rest, bobot: b } : rest;
                                  })}
                                />
                              </label>
                              <IconBtn icon="arrow-up" title="Naikkan" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: geser(a.indikator, ii, -1) }))} disabled={ii === 0} />
                              <IconBtn icon="arrow-down" title="Turunkan" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: geser(a.indikator, ii, 1) }))} disabled={ii === aspek.indikator.length - 1} />
                              <IconBtn icon="trash" title="Hapus indikator" danger onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: a.indikator.filter((_, i) => i !== ii) }))} disabled={aspek.indikator.length <= 1} />
                            </div>
        
                            <div className="kir-ed-opsi">
                              <label>
                                <input type="checkbox" checked={!!ind.varian} onChange={(e) => setPerPendekatan(ai, ii, e.target.checked)} />
                                Deskriptor berbeda per pendekatan
                              </label>
                              {ind.varian &&
                                opsiVarian(ind).map((v) => (
                                  <label key={v}>
                                    <input type="checkbox" checked={!!ind.varian?.[v]} onChange={() => toggleVarian(ai, ii, v)} />
                                    {labelVarian(v)}
                                  </label>
                                ))}
                            </div>
        
                            {(ind.varian ? opsiVarian(ind).filter((v) => ind.varian?.[v]) : [null]).map((v) => {
                              const desk = v ? ind.varian![v]! : ind.deskriptor || kosong(nLevel);
                              return (
                                <div key={v || 'tunggal'} className="kir-ed-desk">
                                  {v && <div className="kir-ed-desk-label">{labelVarian(v)}</div>}
                                  {(draft.skala || []).map((l, idx) => (
                                    <div key={idx} className="kir-ed-desk-row">
                                      <span>{l.skor}</span>
                                      <AutoTextarea
                                        maxLength={1000}
                                        value={desk[idx] ?? ''}
                                        placeholder={l.label}
                                        onChange={(e) =>
                                          ubahInd(ai, ii, (x) => {
                                            const baru = [...(v ? x.varian![v]! : x.deskriptor || kosong(nLevel))] as KirDeskriptor;
                                            baru[idx] = e.target.value;
                                            return v ? { ...x, varian: { ...x.varian, [v]: baru } } : { ...x, deskriptor: baru };
                                          })
                                        }
                                      />
                                    </div>
                                  ))}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                        <button type="button" className="kir-link-btn" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: [...a.indikator, { nama: '', deskriptor: kosong(nLevel) }] }))}>
                          + Tambah item penilaian
                        </button>
                      </section>
                    );
                  })}
        
                  {!draft.aspek.length && (
                    <div className="kir-card kir-empty">Belum ada aspek dan item penilaian. Tambahkan lewat tombol di bawah.</div>
                  )}
                  {draft.aspek.length < 8 && (
                    <button
                      type="button"
                      className="kir-link-btn"
                      onClick={() => ubah((d) => ({ ...d, aspek: [...d.aspek, { kode: String.fromCharCode(65 + d.aspek.length), nama: '', indikator: [{ nama: '', deskriptor: kosong(nLevel) }] }] }))}
                    >
                      + Tambah aspek
                    </button>
                  )}
        
                  <section className="kir-card kir-section">
                    <h2 className="kir-h2">Kategori nilai</h2>
                    {!draft.kategori.length && <p className="kir-muted kir-small">Belum ada kategori nilai, mis. 86 = Sangat baik, 71 = Baik.</p>}
                    <p className="kir-muted kir-small">
                      Untuk kelas {Object.entries(KIR_KKM).map(([t, v]) => `${t} (KKM ${v})`).join(' dan ')}, batas nilai dihitung otomatis dari KKM:
                      rentang di atas KKM dibagi sama rata, kategori terendah di bawah KKM. Nilai minimal di bawah ini dipakai untuk kelas lainnya;
                      nama kategori dan keputusan tetap dipakai semua kelas.
                    </p>
                    <div className="kir-ed-kat">
                      <div className="kir-ed-kat-head">
                        <span>Nilai minimal</span>
                        <span>Kategori</span>
                        <span>Keputusan</span>
                        <span />
                      </div>
                      {draft.kategori.map((k, i) => (
                        <div key={i} className="kir-ed-kat-row">
                          <input type="number" min={0} max={100} value={k.min} aria-label="Nilai minimal" onChange={(e) => ubah((d) => ({ ...d, kategori: d.kategori.map((x, j) => (j === i ? { ...x, min: Number(e.target.value) } : x)) }))} />
                          <input maxLength={60} value={k.label} aria-label="Kategori" onChange={(e) => ubah((d) => ({ ...d, kategori: d.kategori.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }))} />
                          <input maxLength={200} value={k.keputusan} aria-label="Keputusan" onChange={(e) => ubah((d) => ({ ...d, kategori: d.kategori.map((x, j) => (j === i ? { ...x, keputusan: e.target.value } : x)) }))} />
                          <IconBtn icon="trash" title="Hapus kategori" danger onClick={() => ubah((d) => ({ ...d, kategori: d.kategori.filter((_, j) => j !== i) }))} disabled={draft.kategori.length <= 1} />
                        </div>
                      ))}
                    </div>
                    {draft.kategori.length < 8 && (
                      <button type="button" className="kir-link-btn" onClick={() => ubah((d) => ({ ...d, kategori: [...d.kategori, { min: 0, label: '', keputusan: '' }] }))}>
                        + Tambah kategori
                      </button>
                    )}
                  </section>
        
                  {berubah && (
                    <div className="kir-summary">
                      <span className="kir-muted">Ada perubahan yang belum disimpan.</span>
                      <div className="kir-summary-actions">
                        <Button variant="cancel" onClick={() => setDraft(normal(rubrik.data))} disabled={busy}>Batal</Button>
                        <Button variant="primary" onClick={simpan} disabled={busy} isLoading={busy}>Simpan</Button>
                      </div>
                    </div>
                  )}
                </>
              )}
              </div>
            )}
          </React.Fragment>
        );
      })}

      <Modal open={!!riwayat} onClose={() => setRiwayat(null)} size="md" title={`Riwayat rubrik ${riwayatJenis?.nama ?? ''}`} icon="clock-history">
        <ModalBody>
          <table className="kir-table">
            <thead>
              <tr>
                <th>Versi</th>
                <th>Disimpan</th>
                <th style={{ textAlign: 'center' }}>Penilaian</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(riwayat || []).map((r) => (
                <tr key={r.id}>
                  <td>{r.versi}</td>
                  <td>{r.dibuat_oleh}<div className="kir-sub">{tanggal(r.created_at)}</div></td>
                  <td style={{ textAlign: 'center' }}>{r.jumlah_penilaian}</td>
                  <td style={{ textAlign: 'right' }}>
                    {r.aktif ? <span className="kir-badge done">Aktif</span> : <Button variant="outline" size="sm" onClick={() => aktifkanVersi(r)} disabled={busy}>Gunakan</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ModalBody>
      </Modal>
    </div>
  );
}

/* ======================== Pendekatan penelitian (admin) ======================== */

function PendekatanKelola({ pendekatan, onChanged }: { pendekatan: KirPendekatanInfo[]; onChanged: (msg: string) => void }) {
  const [dialogNama, tanyaNama] = useTanyaNama();
  const [buka, setBuka] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const jalankan = async (fn: () => Promise<string>) => {
    setBusy(true);
    setError('');
    try {
      onChanged(await fn());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const tambah = async () => {
    const res = await tanyaNama({ judul: 'Tambah pendekatan', label: 'Nama pendekatan', placeholder: 'Contoh: Studi Kasus', maks: 60, tombol: 'Tambah', pilihGabungan: true });
    if (!res) return;
    await jalankan(async () => {
      const p = await kirApi('pendekatan', 'POST', res);
      return `Pendekatan ${p.nama} ditambahkan.`;
    });
  };

  const ubahNama = async (p: KirPendekatanInfo) => {
    const res = await tanyaNama({ judul: 'Ubah nama pendekatan', label: 'Nama pendekatan', nilai: p.nama, maks: 60 });
    if (!res) return;
    await jalankan(async () => {
      await kirApi(`pendekatan/${p.kode}`, 'PATCH', { nama: res.nama });
      return 'Nama pendekatan diperbarui.';
    });
  };

  const toggle = async (p: KirPendekatanInfo) => {
    const aktif = p.aktif !== false;
    const res = await Swal.fire({
      title: aktif ? `Nonaktifkan ${p.nama}?` : `Aktifkan ${p.nama}?`,
      text: aktif ? 'Pendekatan ini tidak bisa dipilih untuk penilaian baru. Penilaian lama tetap tersimpan.' : undefined,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: aktif ? 'Nonaktifkan' : 'Aktifkan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    await jalankan(async () => {
      await kirApi(`pendekatan/${p.kode}`, 'PATCH', { aktif: !aktif });
      return aktif ? `${p.nama} dinonaktifkan.` : `${p.nama} diaktifkan.`;
    });
  };

  return (
    <>
      {dialogNama}
      <div className={`kir-card kir-rubrik-item ${buka ? 'is-open' : ''}`}>
        <button type="button" className="kir-rubrik-toggle" onClick={() => setBuka((b) => !b)} aria-expanded={buka}>
          <i className={`bi bi-chevron-${buka ? 'down' : 'right'}`} />
          <span className="kir-rubrik-nama">Pendekatan penelitian</span>
          <span className="kir-muted kir-small">{pendekatan.filter((p) => p.aktif !== false).map((p) => p.nama).join(', ')}</span>
        </button>
        <ActionGroup>
          <ActionButton action="add" tooltip="Tambah pendekatan" onClick={tambah} disabled={busy} />
        </ActionGroup>
      </div>
      {buka && (
        <div className="kir-rubrik-isi">
          {error && (
            <div className="kir-alert error" role="alert">
              <span>{error}</span>
              <button onClick={() => setError('')} aria-label="Tutup">×</button>
            </div>
          )}
          <div className="kir-card kir-table-wrap">
            <table className="kir-table">
              <thead>
                <tr>
                  <th>Pendekatan</th>
                  <th>Penilaian</th>
                  <th>Status</th>
                  <th className="kir-aksi">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pendekatan.map((p) => (
                  <tr key={p.kode}>
                    <td className="kir-strong">{p.nama}</td>
                    <td className="kir-muted">{p.gabungan ? 'Gabungan: skor item dirata-rata dari deskriptor yang relevan' : 'Memakai deskriptor pendekatan ini atau Umum'}</td>
                    <td><span className={`kir-badge ${p.aktif !== false ? 'done' : 'draft'}`}>{p.aktif !== false ? 'Aktif' : 'Nonaktif'}</span></td>
                    <td>
                      <ActionGroup align="center">
                        <ActionButton action="edit" tooltip="Ubah nama" onClick={() => ubahNama(p)} disabled={busy} />
                        <ActionButton
                          action="toggle"
                          tooltip={p.aktif !== false ? 'Nonaktifkan' : 'Aktifkan'}
                          icon={<i className={`bi bi-toggle-${p.aktif !== false ? 'on' : 'off'}`} />}
                          onClick={() => toggle(p)}
                          disabled={busy}
                        />
                      </ActionGroup>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </>
  );
}
