'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Swal from 'sweetalert2';
import { Button } from '@/components/ui/Button';
import { ActionButton } from '@/components/ui/ActionButtons';
import { Spinner } from '@/components/ui/Spinner';
import { Modal, ModalBody, ModalFooter, ModalField } from '@/components/ui/Modal';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { MobileList, MobileListItem } from '@/components/mobile';
import { useIsMobile } from '@/hooks/use-breakpoint';
import { errorMessage, kirApi } from './api';

type Penguji = { id: string; nama: string; keterangan: string; jumlah_penilaian: number };
type Kandidat = { id: string; nama: string; keterangan: string };

/** Admin memilih akun yang boleh menilai KIR. Admin sendiri selalu punya akses. */
export default function PengujiTab({ onChanged }: { onChanged: (msg: string) => void }) {
  const [rows, setRows] = useState<Penguji[] | null>(null);
  const [kandidat, setKandidat] = useState<Kandidat[] | null>(null);
  const [pilih, setPilih] = useState<string[]>([]);
  const [modal, setModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const isMobile = useIsMobile();

  const muat = useCallback(async () => {
    try {
      setRows(await kirApi('penguji'));
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    muat();
  }, [muat]);

  const bukaTambah = async () => {
    setPilih([]);
    setModal(true);
    if (!kandidat) {
      try {
        setKandidat(await kirApi('penguji/kandidat'));
      } catch (e) {
        setError(errorMessage(e));
      }
    }
  };

  const simpan = async () => {
    if (!pilih.length) return;
    setBusy(true);
    try {
      await kirApi('penguji', 'POST', { user_ids: pilih });
      setModal(false);
      onChanged(`${pilih.length} penguji ditambahkan.`);
      await muat();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const hapus = async (p: Penguji) => {
    const res = await Swal.fire({
      title: `Hapus ${p.nama} dari penguji?`,
      text: p.jumlah_penilaian ? 'Penilaian yang sudah dibuat tetap tersimpan.' : undefined,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Hapus',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#ef4444',
    });
    if (!res.isConfirmed) return;
    try {
      await kirApi(`penguji/${p.id}`, 'DELETE');
      onChanged(`${p.nama} tidak lagi menjadi penguji.`);
      await muat();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const sudah = new Set((rows || []).map((r) => r.id));
  const opsi = (kandidat || []).filter((k) => !sudah.has(k.id)).map((k) => ({ value: k.id, label: k.nama, subLabel: k.keterangan }));

  return (
    <div className="kir-editor">
      <div className="kir-card kir-toolbar">
        <span className="kir-strong">Penguji</span>
        {rows && <span className="kir-muted">{rows.length} orang</span>}
        <div className="kir-toolbar-actions">
          <Button variant="primary" size="sm" icon="add" onClick={bukaTambah}>Tambah penguji</Button>
        </div>
      </div>

      {error && (
        <div className="kir-alert error" role="alert">
          <span>{error}</span>
          <button onClick={() => setError('')} aria-label="Tutup">×</button>
        </div>
      )}

      {!rows ? (
        <div className="kir-card kir-loading"><Spinner variant="buble" size={28} /></div>
      ) : !rows.length ? (
        <div className="kir-card kir-empty">Belum ada penguji. Hanya admin dan pembimbing KIR yang dapat menilai.</div>
      ) : isMobile ? (
        <MobileList>
          {rows.map((p) => (
            <MobileListItem key={p.id} title={p.nama} subtitle={`${p.keterangan} | ${p.jumlah_penilaian} penilaian`} onClick={() => hapus(p)} />
          ))}
        </MobileList>
      ) : (
        <div className="kir-card kir-table-wrap">
          <table className="kir-table">
            <thead>
              <tr>
                <th className="kir-num">No</th>
                <th>Nama</th>
                <th>NIP / Username</th>
                <th className="kir-num">Penilaian</th>
                <th className="kir-aksi">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => (
                <tr key={p.id}>
                  <td className="kir-num kir-muted">{i + 1}</td>
                  <td className="kir-strong">{p.nama}</td>
                  <td>{p.keterangan || '-'}</td>
                  <td className="kir-num">{p.jumlah_penilaian}</td>
                  <td style={{ textAlign: 'center' }}>
                    <ActionButton action="delete" tooltip="Hapus dari penguji" onClick={() => hapus(p)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal open={modal} onClose={() => setModal(false)} size="md" variant="add" title="Tambah penguji" icon="person-plus">
        <ModalBody>
          <ModalField label="Pilih user">
            <SearchableSelect
              multiple
              options={opsi}
              value={pilih}
              onChange={(v) => setPilih((Array.isArray(v) ? v : [v]).map(String))}
              placeholder={kandidat ? 'Cari nama atau NIP' : 'Memuat data user...'}
              itemLabel="user"
              showQuickActions={false}
              disabled={!kandidat}
            />
          </ModalField>
        </ModalBody>
        <ModalFooter>
          <Button variant="cancel" onClick={() => setModal(false)} disabled={busy}>Batal</Button>
          <Button variant="primary" onClick={simpan} disabled={busy || !pilih.length} isLoading={busy}>Tambah</Button>
        </ModalFooter>
      </Modal>
    </div>
  );
}
