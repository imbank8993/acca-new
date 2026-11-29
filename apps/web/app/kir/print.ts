import { KIR_PENDEKATAN_BAWAAN, kirBatasKategori, kirBobot, kirKkm, kirKodePendekatan, kirLabelVarian, kirDaftarIndikator, kirMaksAspek, kirSkala, kirVarianCampuran, kirVarianUntuk, type KirPendekatanInfo, type KirVarian, type RubrikVersi } from './rubrik';
import type { Penilaian } from './view';

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const multiline = (v: string | null) => (v ? esc(v).replace(/\n/g, '<br>') : '&nbsp;');

/** Cetak form penilaian proposal KIR memakai versi rubrik penilaian tersebut. */
export function cetakPenilaian(r: Penilaian, rubrik: RubrikVersi, daftarPendekatan: KirPendekatanInfo[] = KIR_PENDEKATAN_BAWAAN) {
  const kodePendekatan = kirKodePendekatan(r.pendekatan, daftarPendekatan);
  const gabungan = (daftarPendekatan.find((p) => p.kode === kodePendekatan) || KIR_PENDEKATAN_BAWAAN.find((p) => p.kode === kodePendekatan))?.gabungan ?? false;
  const label = (k: string) => kirLabelVarian(k, daftarPendekatan);
  const data = rubrik.data;
  const daftar = kirDaftarIndikator(data);
  const skala = kirSkala(data);
  const tanggal = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(r.tanggal_penilaian));
  const campuran = r.skor_campuran || {};
  const nilai = r.nilai_akhir == null ? '' : Number(r.nilai_akhir).toLocaleString('id-ID', { maximumFractionDigits: 2 });
  const kat = data.kategori.find((k) => k.label === r.kategori);
  const [judulUtama, ...subJudul] = data.judul.split(' — ');

  const aspekHtml = data.aspek
    .map((a, ai) => {
      const milik = daftar.filter((d) => d.aspekIndex === ai);
      const rows = milik
        .map((ind) => {
          let cells: string;
          if (ind.deskriptor) {
            cells = ind.deskriptor.map((d) => `<td>${esc(d)}</td>`).join('');
          } else {
            const keys = (gabungan ? kirVarianCampuran(ind) : [kirVarianUntuk(ind, kodePendekatan) ?? kirVarianCampuran(ind)[0]].filter(Boolean)) as KirVarian[];
            cells = skala.map((_l, i) => i)
              .map((idx) => `<td>${keys.map((k) => `${keys.length > 1 ? `<b>${esc(label(k))}:</b> ` : ''}${esc(ind.varian![k]![idx])}`).join('<br>')}</td>`)
              .join('');
          }
          const key = String(ind.no);
          let skor = r.skor?.[key] != null ? String(r.skor[key]) : '';
          if (gabungan && ind.varian && campuran[key]) {
            const detail = Object.entries(campuran[key])
              .map(([k, v]) => `${esc(label(k as KirVarian))} ${v}`)
              .join(', ');
            skor += `<div class="mini">(${detail})</div>`;
          }
          return `<tr><td class="c">${ind.no}</td><td>${esc(ind.nama)}${kirBobot(ind) > 1 ? ` <i>(bobot ${kirBobot(ind)})</i>` : ""}</td>${cells}<td class="c skor">${skor}</td></tr>`;
        })
        .join('');
      return `<h3>${esc(a.kode)}. ${esc(a.nama)}</h3>
      <table class="rubrik"><thead><tr><th>No</th><th>Indikator</th>${skala.map((l) => `<th>${l.skor} (${esc(l.label)})</th>`).join('')}<th>Skor</th></tr></thead>
      <tbody>${rows}</tbody></table>
      <p class="sub">Subtotal ${esc(a.kode)} (maks. ${kirMaksAspek(data, ai)}): <b>${r.subtotal?.[a.kode] ?? '____'}</b></p>`;
    })
    .join('');

  const rekap = data.aspek
    .map((a, ai) => `<tr><td>${esc(a.kode)}. ${esc(a.nama)}</td><td class="c">${r.subtotal?.[a.kode] ?? ''}</td><td class="c">${kirMaksAspek(data, ai)}</td></tr>`)
    .join('');
  // Rentang kategori mengikuti KKM tingkat kelas siswa (X = 70, XI = 72).
  const kkm = kirKkm(r.anggota.map((a) => a.kelas));
  const batasKategori = kirBatasKategori(data.kategori, kkm);
  const fmt = (v: number) => v.toLocaleString('id-ID', { maximumFractionDigits: 2 });
  const kategoriRows = batasKategori
    .map((k, i) => {
      const atas = i === 0 ? 100 : batasKategori[i - 1].min;
      const rentang = i === 0 ? `${fmt(k.min)}–100` : k.min === 0 ? `Kurang dari ${fmt(atas)}` : `${fmt(k.min)}–<${fmt(atas)}`;
      return `<tr${k.label === r.kategori ? ' class="pilih"' : ''}><td>${esc(rentang)}</td><td>${esc(k.label)}</td><td>${esc(k.keputusan)}</td></tr>`;
    })
    .join('');

  const html = `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Penilaian KIR - ${esc(r.judul)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  body { font-family: Arial, Helvetica, sans-serif; font-size: 10.5px; color: #000; margin: 0; }
  h1 { font-size: 15px; text-align: center; margin: 0; text-transform: uppercase; }
  .lead { text-align: center; margin: 2px 0 4px; font-size: 11px; }
  .ver { text-align: center; margin: 0 0 12px; font-size: 9px; color: #555; }
  h3 { font-size: 12px; margin: 14px 0 6px; }
  table { width: 100%; border-collapse: collapse; }
  td, th { border: 1px solid #888; padding: 4px 6px; vertical-align: top; text-align: left; }
  th { background: #dbe4f3; text-align: center; }
  .ident td:first-child { width: 28%; background: #f2f2f2; font-weight: bold; }
  .rubrik td:nth-child(1) { width: 3%; } .rubrik td:nth-child(2) { width: 12%; }
  .rubrik td:nth-child(n+3):nth-child(-n+6) { width: 19%; } .rubrik td:last-child { width: 5%; }
  .c { text-align: center; } .skor { font-weight: bold; font-size: 12px; }
  .mini { font-size: 8.5px; font-weight: normal; }
  .sub { font-weight: bold; margin: 4px 0 0; }
  tr { page-break-inside: avoid; }
  tr.pilih td { background: #eef5ff; font-weight: bold; }
  .box { display: inline-block; margin-right: 14px; }
  .fb td:first-child { width: 22%; background: #f2f2f2; font-weight: bold; } .fb td { height: 42px; }
  .sign { width: 40%; margin-top: 16px; } .sign td { text-align: center; } .sign .space { height: 60px; }
</style></head><body>
<h1>${esc(judulUtama)}</h1>
${subJudul.length ? `<p class="lead">${esc(subJudul.join(' — '))}</p>` : ''}
<p class="ver">Rubrik versi ${rubrik.versi}</p>
<h3>Identitas</h3>
<table class="ident">
  <tr><td>Nama siswa / kelompok</td><td>${r.anggota.map((a, i) => `${i + 1}. ${esc(a.nama)} (${esc(a.nisn)})`).join('<br>')}</td></tr>
  <tr><td>Kelas</td><td>${esc(r.kelas)}</td></tr>
  <tr><td>Judul proposal</td><td>${esc(r.judul)}</td></tr>
  <tr><td>Bidang penelitian</td><td>${esc(r.bidang)}</td></tr>
  <tr><td>Pendekatan penelitian</td><td>${daftarPendekatan.filter((p) => p.aktif !== false || p.kode === kodePendekatan).map((p) => `<span class="box">${p.kode === kodePendekatan ? '☑' : '☐'} ${esc(p.nama)}</span>`).join('')}</td></tr>
  <tr><td>Nama penguji</td><td>${esc(r.penilai_nama)}</td></tr>
  <tr><td>Hari / tanggal penilaian</td><td>${esc(tanggal)}</td></tr>
</table>
${data.petunjuk ? `<h3>Petunjuk Penilaian</h3><p>${esc(data.petunjuk)}</p>` : ''}
<h3>Keterangan Skor</h3>
<table><tr><th>Skor</th><th style="text-align:left">Kategori</th><th style="text-align:left">Deskripsi</th></tr>${kirSkala(data).map((l) => `<tr><td class="c">${l.skor}</td><td>${esc(l.label)}</td><td>${esc(l.deskripsi || '')}</td></tr>`).join('')}</table>
${aspekHtml}
<h3>Rekapitulasi Nilai</h3>
<table>
  <tr><th style="text-align:left">Aspek</th><th>Skor diperoleh</th><th>Skor maksimal</th></tr>
  ${rekap}
  <tr><td><b>Total</b></td><td class="c"><b>${r.total ?? ''}</b></td><td class="c">${r.skor_maks}</td></tr>
</table>
<p class="sub">Nilai akhir = (total skor ÷ ${r.skor_maks}) × 100 = ${nilai || '________'}${kat ? ` &nbsp;→&nbsp; ${esc(kat.label)}${kat.keputusan ? ` (${esc(kat.keputusan)})` : ''}` : ''}</p>
<table style="margin-top:8px"><tr><th style="text-align:left">Rentang nilai${kkm != null ? ` (KKM ${kkm})` : ''}</th><th>Kategori</th><th>Keputusan</th></tr>${kategoriRows}</table>
<h3>Catatan dan Umpan Balik</h3>
<table class="fb">
  <tr><td>Kekuatan proposal</td><td>${multiline(r.kekuatan)}</td></tr>
  <tr><td>Hal yang perlu diperbaiki</td><td>${multiline(r.perbaikan)}</td></tr>
  <tr><td>Saran tindak lanjut</td><td>${multiline(r.saran)}</td></tr>
</table>
<h3>Pengesahan</h3>
<table class="sign"><tr><th>Penguji</th></tr><tr><td class="space"></td></tr><tr><td>${esc(r.penilai_nama)}</td></tr></table>
</body></html>`;

  const w = window.open('', '_blank');
  if (!w) {
    alert('Jendela cetak diblokir browser. Izinkan pop-up untuk mencetak.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
  // Jendela about:blank mewarisi CSP halaman, jadi cetak dipicu dari sini, bukan skrip inline.
  setTimeout(() => {
    w.focus();
    w.print();
  }, 300);
}
