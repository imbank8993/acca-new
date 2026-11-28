'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Swal from 'sweetalert2';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Modal, ModalBody } from '@/components/ui/Modal';
import {
  KIR_LABEL_VARIAN,
  KIR_VARIAN,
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
import type { Jenis } from './view';

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const kosong = (): KirDeskriptor => ['', '', '', ''];
const geser = <T,>(arr: T[], i: number, d: -1 | 1) => {
  const j = i + d;
  if (j < 0 || j >= arr.length) return arr;
  const out = [...arr];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};
const tanggal = (v: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(v));

function IconBtn({ icon, title, onClick, disabled, danger }: { icon: string; title: string; onClick: () => void; disabled?: boolean; danger?: boolean }) {
  return (
    <button type="button" className={`kir-icon-btn ${danger ? 'danger' : ''}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
      <i className={`bi bi-${icon}`} />
    </button>
  );
}

export default function RubrikEditor({ jenis, onChanged }: { jenis: Jenis[]; onChanged: (msg: string) => void }) {
  const [pilihId, setPilihId] = useState('');
  const [rubrik, setRubrik] = useState<RubrikVersi | null>(null);
  const [draft, setDraft] = useState<RubrikData | null>(null);
  const [riwayat, setRiwayat] = useState<RubrikRiwayat[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const pilih = jenis.find((j) => j.id === pilihId) || jenis[0];
  const aktifId = pilih?.rubrik_aktif?.id;

  useEffect(() => {
    if (!aktifId) return;
    let alive = true;
    setRubrik(null);
    kirApi(`rubrik/${aktifId}`)
      .then((r: RubrikVersi) => {
        if (!alive) return;
        setRubrik(r);
        setDraft(clone(r.data));
      })
      .catch((e) => alive && setError(errorMessage(e)));
    return () => {
      alive = false;
    };
  }, [aktifId]);

  const berubah = useMemo(() => !!rubrik && !!draft && JSON.stringify(draft) !== JSON.stringify(rubrik.data), [draft, rubrik]);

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
    const res = await Swal.fire({
      title: 'Tambah jenis penilaian',
      input: 'text',
      inputPlaceholder: 'Contoh: Laporan Akhir',
      inputAttributes: { maxlength: '80' },
      showCancelButton: true,
      confirmButtonText: 'Tambah',
      cancelButtonText: 'Batal',
      inputValidator: (v) => (!v.trim() ? 'Nama wajib diisi' : undefined),
    });
    if (!res.isConfirmed) return;
    await jalankan(async () => {
      const j = await kirApi('jenis', 'POST', { nama: res.value, salin_dari: pilih?.id });
      setPilihId(j.id);
      return `${j.nama} ditambahkan.`;
    });
  };

  const gantiNama = async () => {
    if (!pilih) return;
    const res = await Swal.fire({
      title: 'Ubah nama',
      input: 'text',
      inputValue: pilih.nama,
      inputAttributes: { maxlength: '80' },
      showCancelButton: true,
      confirmButtonText: 'Simpan',
      cancelButtonText: 'Batal',
      inputValidator: (v) => (!v.trim() ? 'Nama wajib diisi' : undefined),
    });
    if (!res.isConfirmed) return;
    await jalankan(async () => {
      await kirApi(`jenis/${pilih.id}`, 'PATCH', { nama: res.value });
      return 'Nama diperbarui.';
    });
  };

  const toggleArsip = async () => {
    if (!pilih) return;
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
      data = kirValidasiRubrik(draft);
    } catch (e) {
      setError(errorMessage(e));
      return;
    }
    await jalankan(async () => {
      const saved = await kirApi('rubrik', 'POST', { jenis_id: rubrik.jenis_id, data });
      return `Rubrik disimpan (versi ${saved.versi}).`;
    });
  };

  const rubrikStandar = async () => {
    if (!rubrik) return;
    const res = await Swal.fire({
      title: 'Gunakan rubrik standar?',
      text: 'Isi rubrik diganti dengan rubrik standar Proposal KIR Kelas XI.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Gunakan',
      cancelButtonText: 'Batal',
    });
    if (!res.isConfirmed) return;
    await jalankan(async () => {
      await kirApi('rubrik', 'POST', { jenis_id: rubrik.jenis_id, reset: true });
      return 'Rubrik standar digunakan.';
    });
  };

  const bukaRiwayat = async () => {
    if (!rubrik) return;
    try {
      setRiwayat(await kirApi(`rubrik/riwayat?jenis_id=${rubrik.jenis_id}`));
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
        ? { nama: x.nama, varian: { umum: x.deskriptor || kosong(), rnd: kosong() } }
        : { nama: x.nama, deskriptor: x.varian?.umum || x.varian?.kuantitatif || Object.values(x.varian || {})[0] || kosong() }
    );
  const toggleVarian = (ai: number, ii: number, v: KirVarian) =>
    ubahInd(ai, ii, (x) => {
      const varian = { ...(x.varian || {}) };
      if (varian[v]) delete varian[v];
      else varian[v] = kosong();
      return { ...x, varian };
    });

  const hapusAspek = async (ai: number) => {
    const res = await Swal.fire({ title: 'Hapus aspek ini?', icon: 'warning', showCancelButton: true, confirmButtonText: 'Hapus', cancelButtonText: 'Batal', confirmButtonColor: '#ef4444' });
    if (res.isConfirmed) ubah((d) => ({ ...d, aspek: d.aspek.filter((_, i) => i !== ai) }));
  };

  if (!pilih) return null;

  return (
    <div className="kir-editor">
      <div className="kir-card kir-toolbar">
        <select value={pilih.id} onChange={(e) => setPilihId(e.target.value)} disabled={berubah} title={berubah ? 'Simpan atau batalkan perubahan dulu' : undefined}>
          {jenis.map((j) => (
            <option key={j.id} value={j.id}>{j.nama}{j.aktif ? '' : ' (nonaktif)'}</option>
          ))}
        </select>
        {rubrik && <span className="kir-muted">Versi {rubrik.versi}</span>}
        <div className="kir-toolbar-actions">
          <Button variant="ghost" size="sm" onClick={tambahJenis} disabled={busy || berubah}>Tambah jenis</Button>
          <Button variant="ghost" size="sm" onClick={gantiNama} disabled={busy}>Ubah nama</Button>
          <Button variant="ghost" size="sm" onClick={toggleArsip} disabled={busy}>{pilih.aktif ? 'Nonaktifkan' : 'Aktifkan'}</Button>
          <Button variant="ghost" size="sm" onClick={bukaRiwayat} disabled={busy || !rubrik}>Riwayat</Button>
          <Button variant="ghost" size="sm" onClick={rubrikStandar} disabled={busy || !rubrik}>Gunakan rubrik standar</Button>
        </div>
      </div>

      {error && (
        <div className="kir-alert error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup">×</button>
        </div>
      )}

      {!rubrik || !draft ? (
        <div className="kir-card kir-loading"><Spinner variant="buble" size={28} /></div>
      ) : (
        <>
          <section className="kir-card kir-section">
            <div className="kir-grid">
              <label className="kir-field kir-span2">
                <span>Judul form</span>
                <input maxLength={300} value={draft.judul} onChange={(e) => ubah((d) => ({ ...d, judul: e.target.value }))} />
              </label>
              <label className="kir-field kir-span2">
                <span>Petunjuk</span>
                <textarea rows={2} maxLength={3000} value={draft.petunjuk} onChange={(e) => ubah((d) => ({ ...d, petunjuk: e.target.value }))} />
              </label>
              <div className="kir-field kir-span2">
                <span>Label skor</span>
                <div className="kir-level-labels">
                  {[4, 3, 2, 1].map((s, i) => (
                    <label key={s}>
                      <b>{s}</b>
                      <input
                        maxLength={40}
                        value={draft.level[i]}
                        onChange={(e) => ubah((d) => { const level = [...d.level] as RubrikData['level']; level[i] = e.target.value; return { ...d, level }; })}
                      />
                    </label>
                  ))}
                </div>
              </div>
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
                      <input className="kir-ed-grow" maxLength={300} value={ind.nama} placeholder="Nama indikator" onChange={(e) => ubahInd(ai, ii, (x) => ({ ...x, nama: e.target.value }))} />
                      <IconBtn icon="arrow-up" title="Naikkan" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: geser(a.indikator, ii, -1) }))} disabled={ii === 0} />
                      <IconBtn icon="arrow-down" title="Turunkan" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: geser(a.indikator, ii, 1) }))} disabled={ii === aspek.indikator.length - 1} />
                      <IconBtn icon="trash" title="Hapus indikator" danger onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: a.indikator.filter((_, i) => i !== ii) }))} disabled={aspek.indikator.length <= 1} />
                    </div>

                    <div className="kir-ed-opsi">
                      <label>
                        <input type="checkbox" checked={!!ind.varian} onChange={(e) => setPerPendekatan(ai, ii, e.target.checked)} />
                        Beda per pendekatan
                      </label>
                      {ind.varian &&
                        KIR_VARIAN.map((v) => (
                          <label key={v}>
                            <input type="checkbox" checked={!!ind.varian?.[v]} onChange={() => toggleVarian(ai, ii, v)} />
                            {KIR_LABEL_VARIAN[v]}
                          </label>
                        ))}
                    </div>

                    {(ind.varian ? KIR_VARIAN.filter((v) => ind.varian?.[v]) : [null]).map((v) => {
                      const desk = v ? ind.varian![v]! : ind.deskriptor || kosong();
                      return (
                        <div key={v || 'tunggal'} className="kir-ed-desk">
                          {v && <div className="kir-ed-desk-label">{KIR_LABEL_VARIAN[v]}</div>}
                          {[4, 3, 2, 1].map((s, idx) => (
                            <div key={s} className="kir-ed-desk-row">
                              <span>{s}</span>
                              <textarea
                                rows={1}
                                maxLength={1000}
                                value={desk[idx]}
                                placeholder={draft.level[idx]}
                                onChange={(e) =>
                                  ubahInd(ai, ii, (x) => {
                                    const baru = [...(v ? x.varian![v]! : x.deskriptor || kosong())] as KirDeskriptor;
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
                <button type="button" className="kir-link-btn" onClick={() => ubahAspek(ai, (a) => ({ ...a, indikator: [...a.indikator, { nama: '', deskriptor: kosong() }] }))}>
                  + Tambah indikator
                </button>
              </section>
            );
          })}

          {draft.aspek.length < 8 && (
            <button
              type="button"
              className="kir-link-btn"
              onClick={() => ubah((d) => ({ ...d, aspek: [...d.aspek, { kode: String.fromCharCode(65 + d.aspek.length), nama: '', indikator: [{ nama: '', deskriptor: kosong() }] }] }))}
            >
              + Tambah aspek
            </button>
          )}

          <section className="kir-card kir-section">
            <h2>Kategori nilai</h2>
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
                <Button variant="cancel" onClick={() => setDraft(clone(rubrik.data))} disabled={busy}>Batal</Button>
                <Button variant="primary" onClick={simpan} disabled={busy} isLoading={busy}>Simpan</Button>
              </div>
            </div>
          )}
        </>
      )}

      <Modal open={!!riwayat} onClose={() => setRiwayat(null)} size="md" title={`Riwayat rubrik ${pilih.nama}`} icon="clock-history">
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
