'use client'

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Swal from 'sweetalert2'
import {
  Heart, MessageCircle, MoreHorizontal, Send, ShieldCheck, Flag, Pencil, Trash2, Pin, PinOff, Flame,
  EyeOff, Eye, Drama,
} from 'lucide-react'
import type { User } from '@/lib/types'
import './ruang-suara.css'

// ───────────────────────── tipe ─────────────────────────

interface Alias { nama: string; warna: string }
type Status = 'tampil' | 'disembunyikan' | 'dihapus'

interface Topik {
  id: string
  isi: string
  status: Status
  alias: Alias
  milik_saya: boolean
  sudah_suka: boolean
  disematkan: boolean
  jumlah_komentar: number
  jumlah_suka: number
  created_at: string
  diedit: boolean
}

interface Komentar {
  id: string
  induk_id: string | null
  status: Status
  isi: string | null
  alias: Alias | null
  penulis_topik: boolean
  milik_saya: boolean
  sudah_suka: boolean
  jumlah_suka: number
  jumlah_balasan: number
  created_at: string
  diedit: boolean
  balasan?: Komentar[]
}

interface ItemModerasi {
  jenis: 'topik' | 'komentar'
  id: string
  topik_id: string
  isi: string
  status: Status
  alias: Alias
  jumlah_laporan: number
  alasan: { alasan: string; jumlah: number }[]
  created_at: string
}

/** Batas tulisan: 250 kata (dan 3000 karakter sebagai pengaman), sama dengan API. */
const MAKS_KATA = 250
const MAKS_KARAKTER = 3000
const hitungKata = (s: string) => (s.trim() ? s.trim().split(/\s+/).length : 0)
const LABEL_ALASAN: Record<string, string> = {
  kasar: 'Kata-kata kasar',
  perundungan: 'Perundungan / menyerang seseorang',
  sara: 'SARA / ujaran kebencian',
  spam: 'Spam / tidak relevan',
  data_pribadi: 'Membuka data pribadi orang lain',
  lainnya: 'Lainnya',
}

// ───────────────────────── util ─────────────────────────

async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/ruang-suara/${path}`, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    cache: 'no-store',
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) {
    const msg = Array.isArray(body?.message) ? body.message[0] : body?.message || body?.error
    throw new Error(msg || 'Permintaan gagal')
  }
  return body as T
}

function waktuRelatif(iso: string): string {
  const detik = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (detik < 60) return 'baru saja'
  if (detik < 3600) return `${Math.floor(detik / 60)} mnt`
  if (detik < 86400) return `${Math.floor(detik / 3600)} jam`
  if (detik < 7 * 86400) return `${Math.floor(detik / 86400)} hari`
  return new Date(iso).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
}

function gagal(e: unknown) {
  Swal.fire({ icon: 'error', title: 'Gagal', text: e instanceof Error ? e.message : 'Terjadi kesalahan' })
}

async function mintaTeks(judul: string, awal: string, maks: number): Promise<string | null> {
  const { value, isConfirmed } = await Swal.fire({
    title: judul,
    input: 'textarea',
    inputValue: awal,
    inputAttributes: { maxlength: String(maks) },
    showCancelButton: true,
    confirmButtonText: 'Simpan',
    cancelButtonText: 'Batal',
    inputValidator: (v) => (!v?.trim() ? 'Isi tidak boleh kosong'
      : hitungKata(v) > MAKS_KATA ? `Maksimal ${MAKS_KATA} kata (sekarang ${hitungKata(v)})` : undefined),
  })
  return isConfirmed ? String(value).trim() : null
}

async function konfirmasi(judul: string, teks: string): Promise<boolean> {
  const r = await Swal.fire({
    icon: 'warning', title: judul, text: teks, showCancelButton: true,
    confirmButtonText: 'Hapus', cancelButtonText: 'Batal', confirmButtonColor: '#dc2626',
  })
  return r.isConfirmed
}

async function laporkan(target: { topik_id?: string; komentar_id?: string }) {
  const { value, isConfirmed } = await Swal.fire({
    title: 'Laporkan tulisan',
    text: 'Laporan bersifat anonim. Tulisan otomatis disembunyikan bila banyak yang melaporkan.',
    input: 'select',
    inputOptions: LABEL_ALASAN,
    inputPlaceholder: 'Pilih alasan',
    showCancelButton: true,
    confirmButtonText: 'Laporkan',
    cancelButtonText: 'Batal',
    inputValidator: (v) => (!v ? 'Pilih salah satu alasan' : undefined),
  })
  if (!isConfirmed) return null
  try {
    const r = await api<{ data: { baru: boolean; disembunyikan: boolean } }>('laporan', {
      method: 'POST', body: JSON.stringify({ ...target, alasan: value }),
    })
    Swal.fire({
      icon: 'success', timer: 1800, showConfirmButton: false,
      title: r.data.baru ? 'Terima kasih, laporan terkirim' : 'Anda sudah melaporkan tulisan ini',
    })
    return r.data
  } catch (e) { gagal(e); return null }
}

function tampilkanEtika() {
  Swal.fire({
    title: 'Etika bersuara',
    html: `<ul class="rs-etika-daftar">
      <li><b>Jangan menyebut nama</b>, kelas, jabatan, atau ciri yang mengarah ke orang tertentu, termasuk dirimu sendiri.</li>
      <li><b>Gunakan bahasa yang santun.</b> Hindari kata kasar, hinaan, ejekan, dan ucapan bernuansa SARA.</li>
      <li>Kritik perilaku atau kebijakannya, <b>bukan orangnya</b>. Sertakan usulan bila bisa.</li>
      <li>Tulisan yang melanggar dapat dilaporkan dan <b>disembunyikan</b> oleh moderator.</li>
    </ul>`,
    confirmButtonText: 'Saya mengerti',
  })
}

// ───────────────────────── komponen kecil ─────────────────────────

function Avatar({ alias, kecil }: { alias: Alias; kecil?: boolean }) {
  return (
    <span className={`rs-avatar${kecil ? ' rs-avatar--kecil' : ''}`} style={{ background: alias.warna }} aria-hidden>
      {alias.nama.charAt(0)}
    </span>
  )
}

function Menu({ items }: { items: { label: string; icon: React.ReactNode; onClick: () => void; bahaya?: boolean }[] }) {
  const [buka, setBuka] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!buka) return
    const tutup = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setBuka(false) }
    document.addEventListener('mousedown', tutup)
    return () => document.removeEventListener('mousedown', tutup)
  }, [buka])
  if (!items.length) return null
  return (
    <div className="rs-menu" ref={ref}>
      <button type="button" className="rs-ikon-btn" aria-label="Pilihan" onClick={() => setBuka((v) => !v)}>
        <MoreHorizontal size={18} />
      </button>
      {buka && (
        <div className="rs-menu__isi" role="menu">
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem"
              className={`rs-menu__item${it.bahaya ? ' rs-menu__item--bahaya' : ''}`}
              onClick={() => { setBuka(false); it.onClick() }}>
              {it.icon}{it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function KotakTulis({ placeholder, onKirim, autoFocus, kecil }: {
  placeholder: string; onKirim: (isi: string) => Promise<boolean>; autoFocus?: boolean; kecil?: boolean
}) {
  const [isi, setIsi] = useState('')
  const [kirim, setKirim] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const kata = hitungKata(isi)
  const lewat = kata > MAKS_KATA

  // Tinggi kolom mengikuti isi; setelah batas tinggi, kolom bisa digulir.
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight + 2}px`
  }, [isi])

  const submit = async () => {
    if (!isi.trim() || kirim || lewat) return
    setKirim(true)
    const ok = await onKirim(isi.trim())
    setKirim(false)
    if (ok) setIsi('')
  }
  return (
    <div className={`rs-tulis${kecil ? ' rs-tulis--kecil' : ''}`}>
      <textarea
        ref={ref}
        value={isi}
        autoFocus={autoFocus}
        maxLength={MAKS_KARAKTER}
        rows={kecil ? 1 : 2}
        placeholder={placeholder}
        aria-invalid={lewat}
        onChange={(e) => setIsi(e.target.value)}
        onKeyDown={(e) => {
          // Enter = kirim, Shift+Enter = baris baru. Abaikan saat IME sedang merangkai huruf.
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
      />
      <div className="rs-tulis__aksi">
        {kata > MAKS_KATA * 0.8 && (
          <span className={`rs-tulis__hitung${lewat ? ' rs-tulis__hitung--lewat' : ''}`}>{kata}/{MAKS_KATA} kata</span>
        )}
        <button type="button" className="rs-btn rs-btn--utama" disabled={!isi.trim() || kirim || lewat} onClick={submit}
          title={lewat ? `Maksimal ${MAKS_KATA} kata` : 'Kirim (Enter)'}>
          <Send size={15} />{kecil ? '' : ' Kirim'}
        </button>
      </div>
    </div>
  )
}

// ───────────────────────── komentar ─────────────────────────

function ItemKomentar({ k, onUbah, onBalas }: {
  k: Komentar
  onUbah: (k: Komentar | null, id: string) => void
  onBalas?: () => void
}) {
  if (k.status !== 'tampil' || !k.alias) {
    return (
      <div className="rs-komentar rs-komentar--hilang">
        {k.status === 'dihapus' ? 'Komentar telah dihapus penulisnya.' : 'Komentar disembunyikan moderator.'}
      </div>
    )
  }
  const suka = async () => {
    try {
      const r = await api<{ data: { sudah_suka: boolean; jumlah_suka: number } }>(
        `komentar/${k.id}/suka`, { method: k.sudah_suka ? 'DELETE' : 'PUT' })
      onUbah({ ...k, ...r.data }, k.id)
    } catch (e) { gagal(e) }
  }
  const menu = k.milik_saya
    ? [
      { label: 'Edit', icon: <Pencil size={14} />, onClick: async () => {
        const isi = await mintaTeks('Edit komentar', k.isi || '', MAKS_KARAKTER)
        if (!isi) return
        try { const r = await api<{ data: Komentar }>(`komentar/${k.id}`, { method: 'PATCH', body: JSON.stringify({ isi }) }); onUbah({ ...k, ...r.data, balasan: k.balasan }, k.id) } catch (e) { gagal(e) }
      } },
      { label: 'Hapus', bahaya: true, icon: <Trash2 size={14} />, onClick: async () => {
        if (!(await konfirmasi('Hapus komentar?', 'Isi komentar akan dihapus permanen.'))) return
        try { await api(`komentar/${k.id}`, { method: 'DELETE' }); onUbah(null, k.id) } catch (e) { gagal(e) }
      } },
    ]
    : [{ label: 'Laporkan', icon: <Flag size={14} />, onClick: async () => {
      const r = await laporkan({ komentar_id: k.id })
      if (r?.disembunyikan) onUbah({ ...k, status: 'disembunyikan', isi: null, alias: null }, k.id)
    } }]

  return (
    <div className="rs-komentar">
      <Avatar alias={k.alias} kecil />
      <div className="rs-komentar__badan">
        <div className="rs-komentar__gelembung">
          <div className="rs-komentar__kepala">
            <span className="rs-nama">{k.alias.nama}</span>
            {k.penulis_topik && <span className="rs-lencana">Penulis</span>}
            {k.milik_saya && <span className="rs-lencana rs-lencana--saya">Kamu</span>}
          </div>
          <p className="rs-isi">{k.isi}</p>
        </div>
        <div className="rs-komentar__aksi">
          <span>{waktuRelatif(k.created_at)}{k.diedit ? ' · diedit' : ''}</span>
          <button type="button" className={k.sudah_suka ? 'rs-aktif' : ''} onClick={suka}>
            Suka{k.jumlah_suka ? ` · ${k.jumlah_suka}` : ''}
          </button>
          {onBalas && <button type="button" onClick={onBalas}>Balas</button>}
          <Menu items={menu} />
        </div>
      </div>
    </div>
  )
}

function UtasKomentar({ topikId, k, onUbah, onTambahKomentar }: {
  topikId: string
  k: Komentar
  onUbah: (k: Komentar | null, id: string) => void
  onTambahKomentar: () => void
}) {
  const [balasan, setBalasan] = useState<Komentar[]>(k.balasan || [])
  const [cursor, setCursor] = useState<string | null | undefined>(undefined)
  const [tulisBalas, setTulisBalas] = useState(false)
  const sisa = k.jumlah_balasan - balasan.length

  const muatBalasan = async () => {
    try {
      const after = cursor ?? (balasan.length ? balasan[balasan.length - 1].id : null)
      const r = await api<{ data: Komentar[]; cursor: string | null }>(
        `komentar/${k.id}/balasan${after ? `?cursor=${after}` : ''}`)
      setBalasan((b) => [...b, ...r.data.filter((x) => !b.some((y) => y.id === x.id))])
      setCursor(r.cursor)
    } catch (e) { gagal(e) }
  }

  const ubahBalasan = (baru: Komentar | null, id: string) => {
    setBalasan((b) => (baru ? b.map((x) => (x.id === id ? baru : x)) : b.filter((x) => x.id !== id)))
    if (!baru || baru.status !== 'tampil') onUbah({ ...k, jumlah_balasan: Math.max(0, k.jumlah_balasan - 1) }, k.id)
  }

  return (
    <div className="rs-utas">
      <ItemKomentar k={k} onUbah={onUbah} onBalas={k.status === 'tampil' ? () => setTulisBalas(true) : undefined} />
      {(balasan.length > 0 || tulisBalas || sisa > 0) && (
        <div className="rs-balasan">
          {balasan.map((b) => <ItemKomentar key={b.id} k={b} onUbah={ubahBalasan} />)}
          {sisa > 0 && cursor !== null && (
            <button type="button" className="rs-link" onClick={muatBalasan}>Lihat {sisa} balasan lainnya</button>
          )}
          {tulisBalas && (
            <KotakTulis kecil autoFocus placeholder="Tulis balasan anonim…"
              onKirim={async (isi) => {
                try {
                  const r = await api<{ data: Komentar }>(`topik/${topikId}/komentar`, {
                    method: 'POST', body: JSON.stringify({ isi, induk_id: k.id }),
                  })
                  setBalasan((b) => [...b, r.data])
                  onUbah({ ...k, jumlah_balasan: k.jumlah_balasan + 1 }, k.id)
                  onTambahKomentar()
                  return true
                } catch (e) { gagal(e); return false }
              }} />
          )}
        </div>
      )}
    </div>
  )
}

function DaftarKomentar({ topikId, onJumlah }: { topikId: string; onJumlah: (delta: number) => void }) {
  const [items, setItems] = useState<Komentar[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [memuat, setMemuat] = useState(true)

  const muat = useCallback(async (after?: string | null) => {
    setMemuat(true)
    try {
      const r = await api<{ data: Komentar[]; cursor: string | null }>(
        `topik/${topikId}/komentar${after ? `?cursor=${after}` : ''}`)
      setItems((x) => (after ? [...x, ...r.data] : r.data))
      setCursor(r.cursor)
    } catch (e) { gagal(e) } finally { setMemuat(false) }
  }, [topikId])

  useEffect(() => { muat(null) }, [muat])

  const ubah = (baru: Komentar | null, id: string) => {
    setItems((x) => x.map((k) => (k.id === id
      ? (baru ?? { ...k, status: 'dihapus' as Status, isi: null, alias: null })
      : k)).filter((k) => k.status === 'tampil' || k.jumlah_balasan > 0))
    if (!baru || baru.status !== 'tampil') onJumlah(-1)
  }

  return (
    <div className="rs-komentar-wrap">
      {items.map((k) => (
        <UtasKomentar key={k.id} topikId={topikId} k={k} onUbah={ubah} onTambahKomentar={() => onJumlah(1)} />
      ))}
      {memuat && <div className="rs-muat">Memuat komentar…</div>}
      {!memuat && cursor && <button type="button" className="rs-link" onClick={() => muat(cursor)}>Muat komentar lainnya</button>}
      <KotakTulis kecil placeholder="Tulis komentar anonim…"
        onKirim={async (isi) => {
          try {
            const r = await api<{ data: Komentar }>(`topik/${topikId}/komentar`, { method: 'POST', body: JSON.stringify({ isi }) })
            if (!cursor) setItems((x) => [...x, r.data])
            onJumlah(1)
            return true
          } catch (e) { gagal(e); return false }
        }} />
    </div>
  )
}

// ───────────────────────── topik ─────────────────────────

function KartuTopik({ t, onUbah }: { t: Topik; onUbah: (t: Topik | null) => void }) {
  const [bukaKomentar, setBukaKomentar] = useState(false)
  const [panjang, setPanjang] = useState(t.isi.length <= 400)

  const suka = async () => {
    try {
      const r = await api<{ data: { sudah_suka: boolean; jumlah_suka: number } }>(
        `topik/${t.id}/suka`, { method: t.sudah_suka ? 'DELETE' : 'PUT' })
      onUbah({ ...t, ...r.data })
    } catch (e) { gagal(e) }
  }

  const semat = async () => {
    try {
      const r = await api<{ data: { disematkan: boolean } }>(
        `topik/${t.id}/semat`, { method: t.disematkan ? 'DELETE' : 'PUT' })
      onUbah({ ...t, ...r.data })
    } catch (e) { gagal(e) }
  }
  const itemSemat = t.disematkan
    ? { label: 'Lepas semat', icon: <PinOff size={14} />, onClick: semat }
    : { label: 'Sematkan', icon: <Pin size={14} />, onClick: semat }

  const menu = [...(t.status === 'tampil' ? [] : [itemSemat]), ...(t.milik_saya
    ? [
      { label: 'Edit', icon: <Pencil size={14} />, onClick: async () => {
        const isi = await mintaTeks('Edit topik', t.isi, MAKS_KARAKTER)
        if (!isi) return
        try { const r = await api<{ data: Topik }>(`topik/${t.id}`, { method: 'PATCH', body: JSON.stringify({ isi }) }); onUbah(r.data) } catch (e) { gagal(e) }
      } },
      { label: 'Hapus', bahaya: true, icon: <Trash2 size={14} />, onClick: async () => {
        if (!(await konfirmasi('Hapus topik?', 'Topik beserta seluruh komentarnya akan dihapus permanen.'))) return
        try { await api(`topik/${t.id}`, { method: 'DELETE' }); onUbah(null) } catch (e) { gagal(e) }
      } },
    ]
    : [{ label: 'Laporkan', icon: <Flag size={14} />, onClick: async () => {
      const r = await laporkan({ topik_id: t.id })
      if (r?.disembunyikan) onUbah(null)
    } }])]

  return (
    <article className="rs-kartu">
      <header className="rs-kartu__kepala">
        <Avatar alias={t.alias} />
        <div className="rs-kartu__identitas">
          <span className="rs-nama">
            {t.alias.nama}
            {t.milik_saya && <span className="rs-lencana rs-lencana--saya">Kamu</span>}
          </span>
          <span className="rs-waktu">{waktuRelatif(t.created_at)}{t.diedit ? ' · diedit' : ''}</span>
        </div>
        {t.status === 'disembunyikan' && <span className="rs-lencana rs-lencana--bahaya">Disembunyikan moderator</span>}
        <Menu items={t.status === 'tampil' ? menu : menu.filter((m) => m.label === 'Hapus' || m.label === 'Lepas semat')} />
      </header>
      <p className="rs-isi rs-isi--topik">{panjang ? t.isi : `${t.isi.slice(0, 400)}…`}</p>
      {!panjang && <button type="button" className="rs-link" onClick={() => setPanjang(true)}>Lihat selengkapnya</button>}
      {(t.jumlah_suka > 0 || t.jumlah_komentar > 0) && (
        <div className="rs-kartu__statistik">
          <span>{t.jumlah_suka > 0 && <><Heart size={13} className="rs-hati-kecil" /> {t.jumlah_suka}</>}</span>
          <button type="button" className="rs-link" onClick={() => setBukaKomentar((v) => !v)}>
            {t.jumlah_komentar > 0 ? `${t.jumlah_komentar} komentar` : ''}
          </button>
        </div>
      )}
      {t.status === 'tampil' && <div className="rs-kartu__aksi">
        <button type="button" className={t.sudah_suka ? 'rs-aktif' : ''} onClick={suka}>
          <Heart size={17} fill={t.sudah_suka ? 'currentColor' : 'none'} /> Suka
        </button>
        <button type="button" onClick={() => setBukaKomentar((v) => !v)}>
          <MessageCircle size={17} /> Komentar
        </button>
        <button type="button" className={t.disematkan ? 'rs-aktif-semat' : ''} onClick={semat}
          aria-pressed={t.disematkan} title={t.disematkan ? 'Lepas semat' : 'Sematkan topik ini'}>
          <Pin size={17} fill={t.disematkan ? 'currentColor' : 'none'} /> {t.disematkan ? 'Disematkan' : 'Sematkan'}
        </button>
      </div>}
      {bukaKomentar && t.status === 'tampil' && (
        <DaftarKomentar topikId={t.id}
          onJumlah={(d) => onUbah({ ...t, jumlah_komentar: Math.max(0, t.jumlah_komentar + d) })} />
      )}
    </article>
  )
}

// ───────────────────────── moderasi ─────────────────────────

function Moderasi() {
  const [data, setData] = useState<{ topik: ItemModerasi[]; komentar: ItemModerasi[] } | null>(null)
  useEffect(() => {
    let batal = false
    api<{ data: { topik: ItemModerasi[]; komentar: ItemModerasi[] } }>('moderasi')
      .then((r) => { if (!batal) setData(r.data) })
      .catch(gagal)
    return () => { batal = true }
  }, [])

  const putuskan = async (it: ItemModerasi, status: 'tampil' | 'disembunyikan') => {
    try {
      await api(`moderasi/${it.jenis}/${it.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      setData((d) => d && {
        topik: d.topik.filter((x) => !(it.jenis === 'topik' && x.id === it.id)),
        komentar: d.komentar.filter((x) => !(it.jenis === 'komentar' && x.id === it.id)),
      })
    } catch (e) { gagal(e) }
  }

  if (!data) return <div className="rs-muat">Memuat antrean…</div>
  const semua = [...data.topik, ...data.komentar].sort((a, b) => b.jumlah_laporan - a.jumlah_laporan)
  return (
    <div className="rs-moderasi">
      {semua.length === 0 && <div className="rs-kosong">Tidak ada laporan yang menunggu ditinjau.</div>}
      {semua.map((it) => (
        <article key={`${it.jenis}-${it.id}`} className="rs-kartu">
          <header className="rs-kartu__kepala">
            <Avatar alias={it.alias} />
            <div className="rs-kartu__identitas">
              <span className="rs-nama">{it.alias.nama} <span className="rs-lencana">{it.jenis}</span>
                {it.status === 'disembunyikan' && <span className="rs-lencana rs-lencana--bahaya">tersembunyi otomatis</span>}
              </span>
              <span className="rs-waktu">{waktuRelatif(it.created_at)} · {it.jumlah_laporan} laporan</span>
            </div>
          </header>
          <p className="rs-isi rs-isi--topik">{it.isi}</p>
          <div className="rs-alasan">
            {it.alasan.map((a) => <span key={a.alasan} className="rs-chip">{LABEL_ALASAN[a.alasan] || a.alasan} · {a.jumlah}</span>)}
          </div>
          <div className="rs-kartu__aksi">
            <button type="button" onClick={() => putuskan(it, 'tampil')}><Eye size={16} /> Tampilkan</button>
            <button type="button" className="rs-bahaya" onClick={() => putuskan(it, 'disembunyikan')}><EyeOff size={16} /> Sembunyikan</button>
          </div>
        </article>
      ))}
    </div>
  )
}

// ───────────────────────── topik populer (panel 40%) ─────────────────────────

function PanelPopuler({ versi }: { versi: number }) {
  const [data, setData] = useState<Topik[] | null>(null)
  const [terbuka, setTerbuka] = useState<string | null>(null)

  useEffect(() => {
    let batal = false
    api<{ data: Topik[] }>('topik?urut=populer')
      .then((r) => { if (!batal) setData(r.data) })
      .catch(() => { if (!batal) setData([]) })
    return () => { batal = true }
  }, [versi])

  const ubah = (id: string) => (baru: Topik | null) =>
    setData((x) => x && (baru ? x.map((t) => (t.id === id ? baru : t)) : x.filter((t) => t.id !== id)))

  return (
    <aside className="rs-populer" aria-label="Topik populer">
      <div className="rs-populer__judul">
        <Flame size={18} /> Topik Populer
        <span>30 hari terakhir</span>
      </div>
      {data === null && <div className="rs-muat">Memuat…</div>}
      {data?.length === 0 && <div className="rs-populer__kosong">Belum ada topik yang ramai dibicarakan.</div>}
      <ol className="rs-populer__daftar">
        {data?.map((t, i) => (
          <li key={t.id}>
            {terbuka === t.id ? (
              <div className="rs-populer__buka">
                <button type="button" className="rs-link" onClick={() => setTerbuka(null)}>Tutup</button>
                <KartuTopik t={t} onUbah={ubah(t.id)} />
              </div>
            ) : (
              <button type="button" className="rs-populer__item" onClick={() => setTerbuka(t.id)}>
                <span className="rs-populer__peringkat">{i + 1}</span>
                <span className="rs-populer__badan">
                  <span className="rs-populer__isi">{t.isi}</span>
                  <span className="rs-populer__statistik">
                    <span><Heart size={13} /> {t.jumlah_suka}</span>
                    <span><MessageCircle size={13} /> {t.jumlah_komentar}</span>
                    <span>{waktuRelatif(t.created_at)}</span>
                  </span>
                </span>
              </button>
            )}
          </li>
        ))}
      </ol>
    </aside>
  )
}

// ───────────────────────── halaman ─────────────────────────

type Urut = 'terbaru' | 'aktif' | 'saya' | 'semat'
const LABEL_TAB: Record<Urut, string> = {
  terbaru: 'Terbaru', aktif: 'Sedang Aktif', saya: 'Topik Saya', semat: 'Disematkan',
}

export default function RuangSuaraView({ user: _user }: { user: User }) {
  const [tab, setTab] = useState<Urut>('terbaru')
  const [moderator, setModerator] = useState(false)
  // Tab Laporan: antrean laporan, hanya tampil untuk moderator.
  const [modeModerasi, setModeModerasi] = useState(false)
  const [versiPopuler, setVersiPopuler] = useState(0)
  const [topik, setTopik] = useState<Topik[]>([])
  const [cursor, setCursor] = useState<string | null>(null)
  const [memuat, setMemuat] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const sentinel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    api<{ data: { moderator: boolean } }>('saya').then((r) => setModerator(r.data.moderator)).catch(() => {})
  }, [])

  const muat = useCallback(async (urut: Urut, after: string | null) => {
    setMemuat(true)
    setError(null)
    try {
      const q = new URLSearchParams({ urut })
      if (after) q.set('cursor', after)
      const r = await api<{ data: Topik[]; cursor: string | null }>(`topik?${q}`)
      setTopik((x) => (after ? [...x, ...r.data.filter((t) => !x.some((y) => y.id === t.id))] : r.data))
      setCursor(r.cursor)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat Ruang Suara')
    } finally { setMemuat(false) }
  }, [])

  useEffect(() => { if (!modeModerasi) muat(tab, null) }, [tab, modeModerasi, muat])

  // Gulir tak terbatas
  useEffect(() => {
    const el = sentinel.current
    if (!el || !cursor || modeModerasi) return
    const obs = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !memuat) muat(tab, cursor)
    }, { rootMargin: '400px' })
    obs.observe(el)
    return () => obs.disconnect()
  }, [cursor, memuat, tab, modeModerasi, muat])

  // Di tab Disematkan, topik yang dilepas semat langsung keluar dari daftar.
  const ubahTopik = (id: string) => (baru: Topik | null) =>
    setTopik((x) => (baru && !(tab === 'semat' && !baru.disematkan)
      ? x.map((t) => (t.id === id ? baru : t))
      : x.filter((t) => t.id !== id)))

  return (
    <div className="rs-halaman">
      <div className="rs-kolom rs-grid">
        <div className="rs-utama">
        <section className="rs-kartu rs-kartu--tulis">
          <KotakTulis placeholder="Apa yang ingin kamu suarakan?"
            onKirim={async (isi) => {
              try {
                const r = await api<{ data: Topik }>('topik', { method: 'POST', body: JSON.stringify({ isi }) })
                if (!modeModerasi && tab !== 'semat') setTopik((x) => [r.data, ...x])
                setVersiPopuler((v) => v + 1)
                return true
              } catch (e) { gagal(e); return false }
            }} />
          <p className="rs-catatan">
            <Drama size={15} />
            Kamu tampil anonim. Nama samaranmu berbeda di setiap topik.
            <button type="button" className="rs-ikon-btn rs-etika-btn" title="Etika bersuara"
              aria-label="Etika bersuara" onClick={tampilkanEtika}>
              <ShieldCheck size={17} />
            </button>
          </p>
        </section>

        <nav className="rs-tab" role="tablist">
          {(Object.keys(LABEL_TAB) as Urut[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={!modeModerasi && tab === k}
              className={!modeModerasi && tab === k ? 'rs-tab--aktif' : ''}
              onClick={() => { setModeModerasi(false); setTab(k); setVersiPopuler((v) => v + 1) }}>
              {LABEL_TAB[k]}
            </button>
          ))}
          {moderator && (
            <button type="button" role="tab" aria-selected={modeModerasi}
              className={modeModerasi ? 'rs-tab--aktif' : ''} onClick={() => setModeModerasi(true)}>
              <Flag size={15} /> Laporan
            </button>
          )}
        </nav>

        {modeModerasi ? <Moderasi /> : (
          <>
            {error && <div className="rs-kosong rs-kosong--error">{error}</div>}
            {!error && !memuat && topik.length === 0 && (
              <div className="rs-kosong">
                {tab === 'saya' ? 'Kamu belum membuat topik.'
                  : tab === 'semat' ? 'Belum ada topik yang disematkan. Pilih ⋯ → Sematkan pada topik.'
                    : 'Belum ada topik. Jadilah yang pertama bersuara.'}
              </div>
            )}
            {topik.map((t) => <KartuTopik key={t.id} t={t} onUbah={ubahTopik(t.id)} />)}
            {memuat && <div className="rs-muat">Memuat…</div>}
            <div ref={sentinel} />
          </>
        )}
        </div>
        <PanelPopuler versi={versiPopuler} />
      </div>
    </div>
  )
}
