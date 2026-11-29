'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import { Modal, ModalBody, ModalFooter, ModalDetailGrid, ModalDetailField } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { ActionButton } from '@/components/ui/ActionButtons';
import { kirKategori, kirKkm, kirKunciKarya, kirMaksAspek, kirRataPenguji } from '@acca/shared';
import { cetakPenilaian } from '@/app/kir/print';
import type { Penilaian } from '@/app/kir/view';
import type { KirPendekatanInfo, RubrikVersi } from '@/app/kir/rubrik';

type KirRow = Penilaian & { rubrik: RubrikVersi & { jenis: { nama: string } } };

const nilaiText = (v: string | number | null) =>
  v == null ? '-' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const tanggal = (v: string) => new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium' }).format(new Date(v));

/**
 * Nilai Karya Ilmiah Remaja (KIR) siswa — kartu terpisah dari nilai mapel,
 * karena nilainya berasal dari rubrik penilaian KIR, bukan tagihan mapel.
 * Hanya penilaian berstatus Selesai yang dikirim server.
 */
export default function KirCard({ nisn, tahunAjaran }: { nisn: string; tahunAjaran?: string }) {
  const [rows, setRows] = useState<KirRow[]>([]);
  const [detail, setDetail] = useState<KirRow | null>(null);
  const [pendekatan, setPendekatan] = useState<KirPendekatanInfo[] | undefined>(undefined);

  useEffect(() => {
    if (!nisn) return;
    let alive = true;
    // Kegagalan ditelan: kartu ini pelengkap, tabel nilai mapel tidak boleh ikut gagal.
    fetch(`/api/nilai/siswa/kir?nisn=${encodeURIComponent(nisn)}`)
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        setRows(j?.ok ? j.data || [] : []);
        setPendekatan(Array.isArray(j?.pendekatan) && j.pendekatan.length ? j.pendekatan : undefined);
      })
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [nisn]);

  // Penilaian karya yang sama dari beberapa penguji dikelompokkan; urutan
  // kelompok mengikuti penilaian terbarunya.
  const { tampil, kelompok } = useMemo(() => {
    const tampil = rows.filter((r) => !tahunAjaran || !r.tahun_ajaran || r.tahun_ajaran === tahunAjaran);
    const rata = kirRataPenguji(tampil);
    const urut = new Map<string, KirRow[]>();
    for (const r of tampil) {
      const k = kirKunciKarya(r);
      urut.set(k, [...(urut.get(k) ?? []), r]);
    }
    const kelompok = [...urut].map(([kunci, isi]) => {
      const g = rata.get(kunci);
      const gabungan = g && g.jumlah > 1 ? g : null;
      return { kunci, isi, gabungan, kategori: gabungan ? kirKategori(isi[0].rubrik.data, gabungan.rata, kirKkm(isi[0].anggota.map((a) => a.kelas)))?.label ?? null : null };
    });
    return { tampil, kelompok };
  }, [rows, tahunAjaran]);
  if (!tampil.length) return null;

  return (
    <div className="nilai-page__mapel-card">
      <div className="nilai-page__mapel-header">
        <div className="nilai-page__mapel-header-left">
          <div className="nilai-page__mapel-icon">
            <i className="bi bi-journal-richtext" style={{ fontSize: '1.1rem' }} />
          </div>
          <div className="nilai-page__mapel-info">
            <h3 className="nilai-page__mapel-title">Karya Ilmiah Remaja (KIR)</h3>
          </div>
        </div>
      </div>
      <div className="nilai-page__mapel-body">
        <div className="nilai-page__table-wrap">
          <table className="nilai-page__table">
            <thead>
              <tr>
                <th className="nilai-page__th">Judul</th>
                <th className="nilai-page__th">Jenis</th>
                <th className="nilai-page__th">Penguji</th>
                <th className="nilai-page__th nilai-page__th--right">Nilai</th>
                <th className="nilai-page__th" style={{ width: 60 }} />
              </tr>
            </thead>
            <tbody>
              {kelompok.map(({ kunci, isi, gabungan, kategori }) => (
                <Fragment key={kunci}>
                  {isi.map((r) => (
                <tr key={r.id} className="nilai-page__tr">
                  <td className="nilai-page__td nilai-page__td--sumatif">{r.judul}</td>
                  <td className="nilai-page__td">{r.rubrik.jenis.nama}</td>
                  <td className="nilai-page__td nilai-page__td--muted">
                    {r.penilai_nama}, {tanggal(r.tanggal_penilaian)}
                  </td>
                  <td className="nilai-page__td nilai-page__td--right">
                    <span className="nilai-page__nilai-badge">{nilaiText(r.nilai_akhir)}</span>
                  </td>
                  <td className="nilai-page__td">
                    <ActionButton action="view" tooltip="Rincian" onClick={() => setDetail(r)} />
                  </td>
                </tr>
                  ))}
                  {gabungan && (
                    <tr className="nilai-page__tr">
                      <td className="nilai-page__td nilai-page__td--sumatif" colSpan={3} style={{ fontWeight: 600 }}>
                        Nilai akhir (rata-rata {gabungan.jumlah} penguji){kategori ? ` · ${kategori}` : ''}
                      </td>
                      <td className="nilai-page__td nilai-page__td--right">
                        <span className="nilai-page__nilai-badge">{nilaiText(gabungan.rata)}</span>
                      </td>
                      <td className="nilai-page__td" />
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>

        <div className="nilai-page__mobile-cards" style={{ gap: '10px' }}>
          {kelompok.map(({ kunci, isi, gabungan, kategori }) => (
            <Fragment key={kunci}>
          {isi.map((r) => (
            <button key={r.id} type="button" className="nilai-page__mobile-card" style={{ textAlign: 'left', width: '100%' }} onClick={() => setDetail(r)}>
              <div className="nilai-page__mobile-card-header">
                <span className="nilai-page__jenis-badge">{r.rubrik.jenis.nama}</span>
                <span className="nilai-page__nilai-badge">{nilaiText(r.nilai_akhir)}</span>
              </div>
              <div className="nilai-page__mobile-card-topic" style={{ margin: 0 }}>{r.judul}</div>
              <div className="nilai-page__mobile-card-meta" style={{ marginTop: 4 }}>{r.penilai_nama}, {tanggal(r.tanggal_penilaian)}</div>
            </button>
          ))}
          {gabungan && (
            <div className="nilai-page__mobile-card">
              <div className="nilai-page__mobile-card-header">
                <span className="nilai-page__jenis-badge">Rata-rata {gabungan.jumlah} penguji</span>
                <span className="nilai-page__nilai-badge">{nilaiText(gabungan.rata)}</span>
              </div>
              <div className="nilai-page__mobile-card-meta" style={{ marginTop: 4 }}>
                {gabungan.penguji.join(', ')}{kategori ? ` · ${kategori}` : ''}
              </div>
            </div>
          )}
            </Fragment>
          ))}
        </div>
      </div>

      {detail && <KirDetail row={detail} pendekatan={pendekatan} onClose={() => setDetail(null)} />}
    </div>
  );
}

function KirDetail({ row, pendekatan, onClose }: { row: KirRow; pendekatan?: KirPendekatanInfo[]; onClose: () => void }) {
  const data = row.rubrik.data;
  return (
    <Modal open onClose={onClose} size="lg" title={row.rubrik.jenis.nama} subtitle={row.judul} icon="journal-richtext">
      <ModalBody>
        <ModalDetailGrid>
          <ModalDetailField label="Siswa">{row.anggota.map((a) => a.nama).join(', ')}</ModalDetailField>
          <ModalDetailField label="Kelas">{row.kelas}</ModalDetailField>
          <ModalDetailField label="Nilai akhir">{nilaiText(row.nilai_akhir)}</ModalDetailField>
          <ModalDetailField label="Kategori">{row.kategori || '-'}</ModalDetailField>
        </ModalDetailGrid>

        <table className="nilai-page__table" style={{ marginTop: 16 }}>
          <thead>
            <tr>
              <th className="nilai-page__th">Aspek</th>
              <th className="nilai-page__th nilai-page__th--right">Skor</th>
            </tr>
          </thead>
          <tbody>
            {data.aspek.map((a, ai) => (
              <tr key={`${a.kode}-${ai}`} className="nilai-page__tr">
                <td className="nilai-page__td">{a.kode}. {a.nama}</td>
                <td className="nilai-page__td nilai-page__td--right">
                  {row.subtotal?.[a.kode] ?? '-'} / {kirMaksAspek(data, ai)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {(row.kekuatan || row.perbaikan || row.saran) && (
          <ModalDetailGrid>
            {row.kekuatan && <ModalDetailField label="Kekuatan" full>{row.kekuatan}</ModalDetailField>}
            {row.perbaikan && <ModalDetailField label="Perlu diperbaiki" full>{row.perbaikan}</ModalDetailField>}
            {row.saran && <ModalDetailField label="Saran" full>{row.saran}</ModalDetailField>}
          </ModalDetailGrid>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="cancel" onClick={onClose}>Tutup</Button>
        <Button variant="primary" icon="print" onClick={() => cetakPenilaian(row, row.rubrik, pendekatan)}>Cetak</Button>
      </ModalFooter>
    </Modal>
  );
}
