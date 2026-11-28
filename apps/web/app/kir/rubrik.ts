/**
 * Rubrik KIR kini berupa data berversi dari server (tabel kir_rubrik) dan
 * dapat diubah admin. Aturan & perhitungannya ada di @acca/shared agar sama
 * persis dengan yang dipakai server.
 */
import type { RubrikData } from '@acca/shared';

export {
  KIR_LABEL_VARIAN,
  KIR_PENDEKATAN,
  KIR_VARIAN,
  kirBobot,
  kirDaftarIndikator,
  kirMaksAspek,
  kirSkala,
  kirHitung,
  kirSkorMaks,
  kirValidasiRubrik,
  kirVarianCampuran,
  kirVarianUntuk,
} from '@acca/shared';
export type {
  KirAspek,
  KirDeskriptor,
  KirIndikator,
  KirKategori,
  KirLevel,
  KirPendekatan,
  KirSkor,
  KirSkorCampuran,
  KirVarian,
  RubrikData,
} from '@acca/shared';

export type RubrikVersi = {
  jenis_id: string;
  id: string;
  versi: number;
  data: RubrikData;
  aktif: boolean;
  catatan: string | null;
  dibuat_oleh: string;
  created_at: string;
};

export type RubrikRiwayat = Omit<RubrikVersi, 'data'> & { jumlah_penilaian: number };
