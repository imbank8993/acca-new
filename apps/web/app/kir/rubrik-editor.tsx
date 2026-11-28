'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Swal from 'sweetalert2';
import { Button } from '@/components/ui/Button';
import {
  KIR_LABEL_VARIAN,
  KIR_VARIAN,
  kirSkorMaks,
  kirValidasiRubrik,
  type KirAspek,
  type KirDeskriptor,
  type KirIndikator,
  type KirVarian,
  type RubrikData,
  type RubrikRiwayat,
  type RubrikVersi,
} from './rubrik';
import { errorMessage, kirApi } from './api';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const kosong = (): KirDeskriptor => ['', '', '', ''];
const geser = <T,>(arr: T[], i: number, d: -1 | 1) => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};
const formatWaktu = (v: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v));

export default function RubrikEditor({
  rubrikAktif,
  onChanged,
}: {
  rubrikAktif: RubrikVersi;
  onChanged: (r: RubrikVersi, msg: string) => void;
}) {
  const [draft, setDraft] = useState<RubrikData>(() => clone(rubrikAktif.data));
  const [catatan, setCatatan] = useState('');
  const [riwayat, setRiwayat] = useState<RubrikRiwayat[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setDraft(clone(rubrikAktif.data));
  }, [rubrikAktif]);

  const muatRiwayat = useCallback(() => {
    kirApi('rubrik/riwayat').then(setRiwayat).catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(() => {
    muatRiwayat();
  }, [muatRiwayat, rubrikAktif.id]);

  const berubah = useMemo(() => JSON.stringify(draft) !== JSON.stringify(rubrikAktif.data), [draft, rubrikAktif]);
  const jumlahIndikator = draft.aspek.reduce((s, a) => s + a.indikator.length, 0);

  /* ------------------------------ pengubah ------------------------------ */
  const ubahAspek = (ai: number, fn: (a: KirAspek) => KirAspek) =>
    setDraft((d) => ({ ...d, aspek: d.aspek.map((a, i) => (i === ai ? fn(clone(a)) : a)) }));
  const ubahIndikator = (ai: number, ii: number, fn: (ind: KirIndikator) => KirIndikator) =>
    ubahAspek(ai, (a) => ({ ...a, indikator: a.indikator.map((ind, i) => (i === ii ? fn(ind) : ind)) }));

  const tambahAspek = () =>
    setDraft((d) => {
      const kode = String.fromCharCode(65 + d.aspek.length);
      return { ...d, aspek: [...d.aspek, { kode, nama: '', indikator: [{ nama: '', deskriptor: kosong() }] }] };
    });
  const hapusAspek = async (ai: number) => {
    const res = await Swal.fire({ title: 'Hapus aspek ini?', text: 'Seluruh indikator di dalamnya ikut terhapus dari draf.', icon: 'warning', showCancelButton: true, confirmButtonText: 'Hapus', cancelButtonText: 'Batal', confirmButtonColor: '#ef4444' });
    if (res.isConfirmed) setDraft((d) => ({ ...d, aspek: d.aspek.filter((_, i) => i !== ai) }));
  };

  const setMode = (ai: number, ii: number, perPendekatan: boolean) =>
    ubahIndikator(ai, ii, (ind) => {
      if (perPendekatan) {
        const dasar = ind.deskriptor || kosong();
        return { nama: ind.nama, varian: { umum: [...dasar] as KirDeskriptor, rnd: kosong() } };
      }
      const dasar = ind.varian?.umum || ind.varian?.kuantitatif || Object.values(ind.varian || {})[0] || kosong();
      return { nama: ind.nama, deskriptor: [...dasar] as KirDeskriptor };
    });
  const toggleVarian = (ai: number, ii: number, v: KirVarian) =>
    ubahIndikator(ai, ii, (ind) => {
      const varian = { ...(ind.varian || {}) };
      if (varian[v]) delete varian[v];
      else varian[v] = kosong();
      return { ...ind, varian };
    });

  /* -------------------------------- aksi -------------------------------- */
  const simpan = async () => {
    setError('');
    let data: RubrikData;
    try {
      data = kirValidasiRubrik(draft);
    } catch (e) {
      setError(errorMessage(e));
      return;
    }
    const res = await Swal.fire({
      title: `Simpan sebagai rubrik versi ${Math.max(0, ...riwayat.map((r) => r.versi)) + 1}?`,
      html: 'Rubrik baru langsung dipakai untuk <b>penilaian baru</b>. Penilaian yang sudah ada tetap memakai versi rubriknya sendiri sehingga nilainya tidak berubah.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Simpan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    setBusy(true);
    try {
      const saved = await kirApi('rubrik', 'POST', { data, catatan });
      setCatatan('');
      onChanged(saved, `Rubrik versi ${saved.versi} disimpan dan diaktifkan.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const kembalikanBawaan = async () => {
    const res = await Swal.fire({
      title: 'Kembalikan ke rubrik bawaan?',
      text: 'Rubrik bawaan (sesuai form kertas KIR Kelas XI) disimpan sebagai versi baru dan diaktifkan. Versi lama tetap tersimpan di riwayat.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Kembalikan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    setBusy(true);
    try {
      const saved = await kirApi('rubrik', 'POST', { reset: true });
      onChanged(saved, `Rubrik bawaan diaktifkan sebagai versi ${saved.versi}.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const aktifkan = async (r: RubrikRiwayat) => {
    const res = await Swal.fire({
      title: `Aktifkan rubrik versi ${r.versi}?`,
      text: 'Penilaian baru akan memakai versi ini. Penilaian yang sudah ada tidak berubah.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Aktifkan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    setBusy(true);
    try {
      const saved = await kirApi(`rubrik/${r.id}/aktifkan`, 'PATCH');
      onChanged(saved, `Rubrik versi ${saved.versi} diaktifkan kembali.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="kir-editor">
      <div className="kir-alert info">
        <span>
          Rubrik aktif: <b>versi {rubrikAktif.versi}</b> · {rubrikAktif.dibuat_oleh} · {formatWaktu(rubrikAktif.created_at)}.
          Perubahan disimpan sebagai versi baru; penilaian lama tetap memakai versi rubriknya.
        </span>
      </div>
      {error && (
        <div className="kir-alert error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup">×</button>
        </div>
      )}

      {/* ------------------------------- Umum ------------------------------- */}
      <section className="kir-card kir-section">
        <h2>Informasi Rubrik</h2>
        <div className="kir-grid">
          <label className="kir-field kir-span2">
            <span>Judul form <b>*</b></span>
            <input maxLength={300} value={draft.judul} onChange={(e) => setDraft({ ...draft, judul: e.target.value })} />
            <small className="kir-hint">Pisahkan subjudul dengan &ldquo; — &rdquo; agar tercetak di baris kedua.</small>
          </label>
          <label className="kir-field kir-span2">
            <span>Petunjuk penilaian</span>
            <textarea rows={3} maxLength={3000} value={draft.petunjuk} onChange={(e) => setDraft({ ...draft, petunjuk: e.target.value })} />
          </label>
          <div className="kir-field kir-span2">
            <span>Label skor <b>*</b></span>
            <div className="kir-level-labels">
              {[4, 3, 2, 1].map((s, i) => (
                <label key={s}>
                  <b>{s}</b>
                  <input
                    maxLength={40}
                    value={draft.level[i]}
                    onChange={(e) => {
                      const level = [...draft.level] as RubrikData['level'];
                      level[i] = e.target.value;
                      setDraft({ ...draft, level });
                    }}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ------------------------- Aspek & indikator ------------------------- */}
      {draft.aspek.map((aspek, ai) => (
        <section key={ai} className="kir-card kir-section">
          <div className="kir-ed-aspek">
            <label className="kir-field kir-ed-kode">
              <span>Kode</span>
              <input maxLength={4} value={aspek.kode} onChange={(e) => ubahAspek(ai, (a) => ({ ...a, kode: e.target.value.toUpperCase() }))} />
            </label>
            <label className="kir-field kir-ed-grow">
              <span>Nama aspek</span>
              <input maxLength={300} value={aspek.nama} onChange={(e) => ubahAspek(ai, (a) => ({ ...a, nama: e.target.value }))} />
            </label>
            <div className="kir-ed-tools">
              <button type="button" title="Naikkan" onClick={() => setDraft((d) => ({ ...d, aspek: geser(d.aspek, ai, -1) }))} disabled={ai === 0}><i className="bi bi-arrow-up" /></button>
              <button type="button" title="Turunkan" onClick={() => setDraft((d) => ({ ...d, aspek: geser(d.aspek, ai, 1) }))} disabled={ai === draft.aspek.length - 1}><i className="bi bi-arrow-down" /></button>
              <button type="button" title="Hapus aspek" className="danger" onClick={() => hapusAspek(ai)} disabled={draft.aspek.length <= 1}><i className="bi bi-trash" /></button>
            </div>
          </div>
          <small className="kir-hint">{aspek.indikator.length} indikator · skor maksimal {aspek.indikator.length * 4}</small>

          {aspek.indikator.map((ind, ii) => {
            const no = draft.aspek.slice(0, ai).reduce((s, a) => s + a.indikator.length, 0) + ii + 1;
            const perPendekatan = !!ind.varian;
            return (
              <div key={ii} className="kir-ed-ind">
                <div className="kir-ed-ind-head">
                  <span className="kir-ind-no">{no}</span>
                  <input
                    className="kir-ed-ind-nama"
                    maxLength={300}
                    placeholder="Nama indikator"
                    value={ind.nama}
                    onChange={(e) => ubahIndikator(ai, ii, (x) => ({ ...x, nama: e.target.value }))}
                  />
                  <div className="kir-ed-tools">
                    <button type="button" title="Naikkan" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: geser(a.indikator, ii, -1) }))} disabled={ii === 0}><i className="bi bi-arrow-up" /></button>
                    <button type="button" title="Turunkan" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: geser(a.indikator, ii, 1) }))} disabled={ii === aspek.indikator.length - 1}><i className="bi bi-arrow-down" /></button>
                    <button type="button" title="Hapus indikator" className="danger" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: a.indikator.filter((_, i) => i !== ii) }))} disabled={aspek.indikator.length <= 1}><i className="bi bi-trash" /></button>
                  </div>
                </div>

                <label className="kir-ed-switch">
                  <input type="checkbox" checked={perPendekatan} onChange={(e) => setMode(ai, ii, e.target.checked)} />
                  Deskriptor berbeda per pendekatan penelitian
                </label>

                {perPendekatan && (
                  <div className="kir-ed-varian-pilih">
                    {KIR_VARIAN.map((v) => (
                      <label key={v}>
                        <input type="checkbox" checked={!!ind.varian?.[v]} onChange={() => toggleVarian(ai, ii, v)} />
                        {KIR_LABEL_VARIAN[v]}
                      </label>
                    ))}
                    <small className="kir-hint">&ldquo;Umum&rdquo; dipakai untuk pendekatan yang tidak punya deskriptor khusus.</small>
                  </div>
                )}

                {(perPendekatan ? KIR_VARIAN.filter((v) => ind.varian?.[v]) : [null]).map((v) => {
                  const desk = v ? ind.varian![v]! : ind.deskriptor || kosong();
                  return (
                    <div key={v || 'tunggal'} className="kir-ed-desk">
                      {v && <div className="kir-ed-desk-label">{KIR_LABEL_VARIAN[v]}</div>}
                      <div className="kir-ed-desk-grid">
                        {[4, 3, 2, 1].map((s, idx) => (
                          <label key={s} className={`s${s}`}>
                            <span>{s} · {draft.level[idx]}</span>
                            <textarea
                              rows={3}
                              maxLength={1000}
                              value={desk[idx]}
                              onChange={(e) =>
                                ubahIndikator(ai, ii, (x) => {
                                  const baru = [...(v ? x.varian![v]! : x.deskriptor || kosong())] as KirDeskriptor;
                                  baru[idx] = e.target.value;
                                  return v ? { ...x, varian: { ...x.varian, [v]: baru } } : { ...x, deskriptor: baru };
                                })
                              }
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
          <Button variant="outline" size="sm" icon="add" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: [...a.indikator, { nama: '', deskriptor: kosong() }] }))}>
            Tambah indikator
          </Button>
        </section>
      ))}
      <div>
        <Button variant="outline" icon="add" onClick={tambahAspek} disabled={draft.aspek.length >= 8}>Tambah aspek</Button>
      </div>

      {/* ----------------------------- Kategori ------------------------------ */}
      <section className="kir-card kir-section">
        <h2>Kategori Nilai Akhir</h2>
        <small className="kir-hint">Nilai akhir = total skor ÷ {jumlahIndikator * 4} × 100. Kategori dipilih dari batas bawah tertinggi yang terpenuhi; kategori terendah harus mulai dari 0.</small>
        <div className="kir-ed-kategori">
          {draft.kategori.map((k, i) => (
            <div key={i} className="kir-ed-kat-row">
              <label className="kir-field">
                <span>Mulai dari</span>
                <input type="number" min={0} max={100} value={k.min} onChange={(e) => setDraft((d) => ({ ...d, kategori: d.kategori.map((x, j) => (j === i ? { ...x, min: Number(e.target.value) } : x)) }))} />
              </label>
              <label className="kir-field">
                <span>Kategori</span>
                <input maxLength={60} value={k.label} onChange={(e) => setDraft((d) => ({ ...d, kategori: d.kategori.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) }))} />
              </label>
              <label className="kir-field kir-ed-grow">
                <span>Keputusan</span>
                <input maxLength={200} value={k.keputusan} onChange={(e) => setDraft((d) => ({ ...d, kategori: d.kategori.map((x, j) => (j === i ? { ...x, keputusan: e.target.value } : x)) }))} />
              </label>
              <div className="kir-ed-tools">
                <button type="button" title="Hapus kategori" className="danger" onClick={() => setDraft((d) => ({ ...d, kategori: d.kategori.filter((_, j) => j !== i) }))} disabled={draft.kategori.length <= 1}><i className="bi bi-trash" /></button>
              </div>
            </div>
          ))}
        </div>
        <Button variant="outline" size="sm" icon="add" onClick={() => setDraft((d) => ({ ...d, kategori: [...d.kategori, { min: 0, label: '', keputusan: '' }] }))} disabled={draft.kategori.length >= 8}>
          Tambah kategori
        </Button>
      </section>

      {/* ------------------------------ Riwayat ------------------------------ */}
      <section className="kir-card kir-section">
        <h2>Riwayat Versi</h2>
        <div className="kir-table-wrap">
          <table className="kir-table">
            <thead>
              <tr>
                <th>Versi</th>
                <th>Dibuat</th>
                <th>Catatan</th>
                <th style={{ textAlign: 'center' }}>Dipakai</th>
                <th style={{ textAlign: 'center' }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {riwayat.map((r) => (
                <tr key={r.id}>
                  <td><strong>v{r.versi}</strong></td>
                  <td>{r.dibuat_oleh}<div className="kir-sub">{formatWaktu(r.created_at)}</div></td>
                  <td>{r.catatan || '—'}</td>
                  <td style={{ textAlign: 'center' }}>{r.jumlah_penilaian} penilaian</td>
                  <td style={{ textAlign: 'center' }}>
                    {r.aktif ? (
                      <span className="kir-badge done">Aktif</span>
                    ) : (
                      <Button variant="outline" size="sm" onClick={() => aktifkan(r)} disabled={busy}>Aktifkan</Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ------------------------------- Simpan ------------------------------ */}
      <div className="kir-summary">
        <div className="kir-summary-scores">
          <span>{draft.aspek.length} aspek · {jumlahIndikator} indikator · skor maks <strong>{kirSkorMaks(draft)}</strong></span>
          {berubah && <span className="kir-ed-dirty">Ada perubahan belum disimpan</span>}
          <input className="kir-ed-catatan" maxLength={300} placeholder="Catatan perubahan (opsional)" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
        </div>
        <div className="kir-summary-actions">
          <Button variant="reset" onClick={kembalikanBawaan} disabled={busy}>Kembalikan ke bawaan</Button>
          <Button variant="cancel" onClick={() => setDraft(clone(rubrikAktif.data))} disabled={busy || !berubah}>Batalkan perubahan</Button>
          <Button variant="primary" icon="save" onClick={simpan} disabled={busy || !berubah} isLoading={busy}>Simpan versi baru</Button>
        </div>
      </div>
    </div>
  );
}
