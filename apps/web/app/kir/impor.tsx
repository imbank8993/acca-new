'use client';

import React, { useState } from 'react';
import { Modal, ModalBody, ModalFooter, ModalField, ModalFileInput } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { errorMessage, kirApi } from './api';
import { bacaTemplate, unduhTemplate, type HasilBaca } from './excel';
import type { KirPendekatanInfo, RubrikVersi } from './rubrik';
import type { Jenis, Siswa } from './view';

type HasilSimpan = { baris: number; ok: boolean; aksi?: string; status?: string; error?: string };

/**
 * Penilaian offline: unduh template Excel saat masih online, isi di luar
 * jaringan, lalu impor hasilnya. Pratinjau dibaca di browser; baris yang
 * bermasalah tidak dikirim.
 */
export default function ImporModal({
  open,
  onClose,
  jenisAktif,
  getRubrik,
  pendekatan,
  muatRoster,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  jenisAktif: Jenis[];
  getRubrik: (id: string) => Promise<RubrikVersi>;
  pendekatan: KirPendekatanInfo[];
  muatRoster: () => Promise<Siswa[]>;
  onDone: (msg: string) => void;
}) {
  const [jenisId, setJenisId] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [baca, setBaca] = useState<HasilBaca | null>(null);
  const [hasil, setHasil] = useState<HasilSimpan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const jenis = jenisAktif.find((j) => j.id === jenisId) || jenisAktif[0];

  const tutup = () => {
    setFiles([]);
    setBaca(null);
    setHasil(null);
    setError('');
    onClose();
  };

  const template = async () => {
    if (!jenis?.rubrik_aktif) return;
    setBusy(true);
    setError('');
    try {
      const [rubrik, roster] = await Promise.all([getRubrik(jenis.rubrik_aktif.id), muatRoster()]);
      await unduhTemplate(rubrik, jenis.nama, roster, pendekatan);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const pilihFile = async (f: File[]) => {
    setFiles(f.slice(-1));
    setBaca(null);
    setHasil(null);
    setError('');
    if (!f.length) return;
    setBusy(true);
    try {
      setBaca(await bacaTemplate(f[f.length - 1], getRubrik, await muatRoster(), pendekatan));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const valid = baca?.baris.filter((b) => !b.masalah.length) || [];

  const simpan = async () => {
    if (!baca || !valid.length) return;
    setBusy(true);
    setError('');
    try {
      const res: HasilSimpan[] = await kirApi('penilaian/impor', 'POST', {
        rubrik_id: baca.rubrikId,
        baris: valid.map((b) => ({
          baris: b.baris,
          anggota: b.anggota,
          judul: b.judul,
          bidang: b.bidang,
          pendekatan: b.pendekatan,
          tanggal_penilaian: b.tanggal_penilaian,
          skor: b.skor,
          kekuatan: b.kekuatan,
          perbaikan: b.perbaikan,
          saran: b.saran,
        })),
      });
      setHasil(res);
      const ok = res.filter((r) => r.ok).length;
      onDone(`${ok} dari ${res.length} penilaian berhasil diimpor.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const gagalServer = new Map((hasil || []).filter((h) => !h.ok).map((h) => [h.baris, h.error]));
  const okServer = new Map((hasil || []).filter((h) => h.ok).map((h) => [h.baris, h]));

  return (
    <Modal open={open} onClose={tutup} size="xl" title="Import penilaian dari Excel" icon="file-earmark-spreadsheet">
      <ModalBody>
        <div className="kir-fields">
          <div className="kir-impor-langkah">
            <ModalField label="1. Unduh template" hint="Unduh saat masih online. Tiap lembar berbentuk form penilaian lengkap dengan rubrik; nilai langsung terhitung di Excel.">
              <div className="kir-impor-row">
                {jenisAktif.length > 1 && (
                  <select value={jenis?.id || ''} onChange={(e) => setJenisId(e.target.value)}>
                    {jenisAktif.map((j) => (
                      <option key={j.id} value={j.id}>{j.nama}</option>
                    ))}
                  </select>
                )}
                <Button variant="outline" icon="download" onClick={template} disabled={busy || !jenis}>Unduh template</Button>
              </div>
            </ModalField>
          </div>

          <ModalField label="2. Unggah hasil" hint="File .xlsx dari template yang sudah diisi. Lembar form yang kosong diabaikan.">
            <ModalFileInput files={files} onPick={pilihFile} accept=".xlsx" disabled={busy} placeholder="Pilih file Excel atau seret ke sini" />
          </ModalField>

          {error && <div className="kir-alert error"><span>{error}</span></div>}

          {baca && (
            <div className="kir-impor-pratinjau">
              <p className="kir-muted kir-small">
                Rubrik versi {baca.versi} | {baca.baris.length} lembar terisi | {valid.length} siap diimpor
                {baca.baris.length - valid.length > 0 ? ` | ${baca.baris.length - valid.length} bermasalah dan dilewati` : ''}
              </p>
              <div className="kir-table-wrap kir-impor-tabel">
                <table className="kir-table">
                  <thead>
                    <tr>
                      <th>Lembar</th>
                      <th>Siswa</th>
                      <th>Judul</th>
                      <th>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {baca.baris.map((b) => {
                      const errServer = gagalServer.get(b.baris);
                      const okS = okServer.get(b.baris);
                      return (
                        <tr key={b.baris}>
                          <td className="kir-nowrap kir-muted">{b.lembar}</td>
                          <td>{b.nama.join(', ') || '-'}</td>
                          <td><div className="kir-judul">{b.judul || '-'}</div></td>
                          <td>
                            {b.masalah.length ? (
                              <span className="kir-teks-gagal">{b.masalah.join('; ')}</span>
                            ) : errServer ? (
                              <span className="kir-teks-gagal">{errServer}</span>
                            ) : okS ? (
                              <span className="kir-teks-ok">{okS.aksi === 'diperbarui' ? 'Diperbarui' : 'Ditambahkan'} ({okS.status})</span>
                            ) : (
                              <span>{b.lengkap ? 'Siap, Selesai' : 'Siap, Draf'}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </ModalBody>
      <ModalFooter>
        <Button variant="cancel" onClick={tutup} disabled={busy}>{hasil ? 'Tutup' : 'Batal'}</Button>
        {!hasil && (
          <Button variant="primary" icon="import" onClick={simpan} disabled={busy || !valid.length} isLoading={busy && !!baca}>
            Import {valid.length || ''} penilaian
          </Button>
        )}
      </ModalFooter>
    </Modal>
  );
}
