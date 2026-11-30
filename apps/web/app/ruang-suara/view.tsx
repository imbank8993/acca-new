'use client'

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import Swal from 'sweetalert2'
import {
  Heart, MessageCircle, MoreHorizontal, Send, ShieldCheck, Flag, Pencil, Trash2, Bookmark, BookmarkMinus, Flame, Search, X, Bell, CheckCheck, CornerDownRight, Clock, TrendingUp, UserRound,
  EyeOff, Eye, Drama,
} from 'lucide-react'
import type { User } from '@/lib/types'
import Pagination from '@/components/ui/Pagination'
import Button from '@/components/ui/Button'
import { InlineSelect } from '@/components/ui/InlineSelect'
import { Modal, ModalBody, ModalFooter } from '@/components/ui/Modal'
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
  jumlah_semat: number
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

type TargetLaporan = { topik_id?: string; komentar_id?: string }
type HasilLaporan = { baru: boolean; disembunyikan: boolean } | null

/**
 * Laporan memakai modal React (Modal + InlineSelect proyek), bukan <select> bawaan
 * SweetAlert. `laporkan()` tetap berupa Promise agar pemanggilnya tidak berubah;
 * modalnya dipasang sekali oleh <ModalLaporan /> di halaman utama.
 */
let bukaModalLaporan: ((target: TargetLaporan, selesai: (h: HasilLaporan) => void) => void) | null = null

function laporkan(target: TargetLaporan): Promise<HasilLaporan> {
  return new Promise((selesai) => {
    if (bukaModalLaporan) bukaModalLaporan(target, selesai)
    else selesai(null)
  })
}

function ModalLaporan() {
  const [aktif, setAktif] = useState<{ target: TargetLaporan; selesai: (h: HasilLaporan) => void } | null>(null)
  const [alasan, setAlasan] = useState('')
  const [kirim, setKirim] = useState(false)

  useEffect(() => {
    bukaModalLaporan = (target, selesai) => { setAlasan(''); setAktif({ target, selesai }) }
    return () => { bukaModalLaporan = null }
  }, [])

  if (!aktif) return null

  const tutup = (hasil: HasilLaporan) => {
    aktif.selesai(hasil)
    setAktif(null)
  }

  const submit = async () => {
    if (!alasan || kirim) return
    setKirim(true)
    try {
      const r = await api<{ data: { baru: boolean; disembunyikan: boolean } }>('laporan', {
        method: 'POST', body: JSON.stringify({ ...aktif.target, alasan }),
      })
      tutup(r.data)
      Swal.fire({
        icon: 'success', timer: 1800, showConfirmButton: false,
        title: r.data.baru ? 'Terima kasih, laporan terkirim' : 'Anda sudah melaporkan tulisan ini',
      })
    } catch (e) {
      gagal(e)
    } finally { setKirim(false) }
  }

  return (
    <Modal open size="sm" icon="flag" title="Laporkan tulisan"
      subtitle={aktif.target.komentar_id ? 'Komentar' : 'Topik'} onClose={() => tutup(null)}>
      <ModalBody>
        <p className="rs-laporan__info">
          Laporan bersifat anonim. Tulisan otomatis disembunyikan bila banyak yang melaporkan.
        </p>
        <span className="rs-laporan__label">Alasan</span>
        <InlineSelect value={alasan} onChange={setAlasan} minWidth="100%" height="40px" title="Alasan laporan"
          options={[{ value: '', label: 'Pilih alasan…', disabled: true },
            ...Object.entries(LABEL_ALASAN).map(([value, label]) => ({ value, label }))]} />
      </ModalBody>
      <ModalFooter>
        <Button type="button" variant="cancel" onClick={() => tutup(null)}>Batal</Button>
        <Button type="button" variant="danger" onClick={submit} disabled={!alasan || kirim}>
          {kirim ? 'Mengirim…' : 'Laporkan'}
        </Button>
      </ModalFooter>
    </Modal>
  )
}

function tampilkanEtika() {
  Swal.fire({
    title: 'Etika bersuara',
    html: `<ol class="rs-etika-daftar">
      <li><b>Jangan menyebut identitas.</b> Hindari nama, kelas, jabatan, atau ciri yang mengarah ke orang tertentu, termasuk dirimu sendiri.</li>
      <li><b>Gunakan bahasa yang santun.</b> Hindari kata kasar, hinaan, ejekan, dan ucapan bernuansa SARA.</li>
      <li><b>Kritik kebijakannya, bukan orangnya.</b> Sampaikan masalahnya dengan jelas dan sertakan usulan bila bisa.</li>
    </ol>`,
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

function KartuTopik({ t, onUbah, bukaAwal }: { t: Topik; onUbah: (t: Topik | null) => void; bukaAwal?: boolean }) {
  const [bukaKomentar, setBukaKomentar] = useState(!!bukaAwal)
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
      const r = await api<{ data: { disematkan: boolean; jumlah_semat: number } }>(
        `topik/${t.id}/semat`, { method: t.disematkan ? 'DELETE' : 'PUT' })
      onUbah({ ...t, ...r.data })
    } catch (e) { gagal(e) }
  }
  const itemSemat = t.disematkan
    ? { label: 'Lepas semat', icon: <BookmarkMinus size={14} />, onClick: semat }
    : { label: 'Sematkan', icon: <Bookmark size={14} />, onClick: semat }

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
      {t.status === 'tampil' && <div className="rs-kartu__aksi">
        <button type="button" className={t.sudah_suka ? 'rs-aktif' : ''} onClick={suka}
          aria-label={`Suka (${t.jumlah_suka})`}>
          <span className="rs-angka">{t.jumlah_suka}</span>
          <Heart size={17} fill={t.sudah_suka ? 'currentColor' : 'none'} /> <span className="rs-aksi-label">Suka</span>
        </button>
        <button type="button" onClick={() => setBukaKomentar((v) => !v)} aria-expanded={bukaKomentar}
          aria-label={`Komentar (${t.jumlah_komentar})`}>
          <span className="rs-angka">{t.jumlah_komentar}</span>
          <MessageCircle size={17} /> <span className="rs-aksi-label">Komentar</span>
        </button>
        <button type="button" className={t.disematkan ? 'rs-aktif-semat' : ''} onClick={semat}
          aria-pressed={t.disematkan} title={t.disematkan ? 'Lepas semat' : 'Sematkan topik ini'}
          aria-label={`${t.disematkan ? 'Disematkan' : 'Sematkan'} (${t.jumlah_semat} orang menyematkan)`}>
          <span className="rs-angka">{t.jumlah_semat}</span>
          <Bookmark size={17} fill={t.disematkan ? 'currentColor' : 'none'} />{' '}
          <span className="rs-aksi-label">{t.disematkan ? 'Disematkan' : 'Sematkan'}</span>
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

  const ganti = (it: ItemModerasi, baru: ItemModerasi | null) => setData((d) => d && {
    topik: it.jenis === 'topik' ? d.topik.flatMap((x) => (x.id === it.id ? (baru ? [baru] : []) : [x])) : d.topik,
    komentar: it.jenis === 'komentar' ? d.komentar.flatMap((x) => (x.id === it.id ? (baru ? [baru] : []) : [x])) : d.komentar,
  })

  // Tampilkan → keluar dari tab. Sembunyikan → tetap di tab, pindah ke bagian "Disembunyikan".
  const putuskan = async (it: ItemModerasi, status: 'tampil' | 'disembunyikan') => {
    try {
      await api(`moderasi/${it.jenis}/${it.id}`, { method: 'PATCH', body: JSON.stringify({ status }) })
      ganti(it, status === 'tampil' ? null : { ...it, status, jumlah_laporan: 0, alasan: [] })
    } catch (e) { gagal(e) }
  }

  const hapus = async (it: ItemModerasi) => {
    const pesan = it.jenis === 'topik'
      ? 'Topik beserta seluruh komentarnya akan dihapus permanen dan tidak bisa dikembalikan.'
      : 'Isi komentar akan dihapus permanen. Balasan di bawahnya tetap ada.'
    if (!(await konfirmasi(it.jenis === 'topik' ? 'Hapus topik ini?' : 'Hapus komentar ini?', pesan))) return
    try {
      await api(`moderasi/${it.jenis}/${it.id}`, { method: 'DELETE' })
      ganti(it, null)
    } catch (e) { gagal(e) }
  }

  if (!data) return <div className="rs-muat">Memuat antrean…</div>
  const semua = [...data.topik, ...data.komentar]
  const menunggu = semua.filter((x) => x.jumlah_laporan > 0).sort((a, b) => b.jumlah_laporan - a.jumlah_laporan)
  const tersembunyi = semua.filter((x) => x.jumlah_laporan === 0 && x.status === 'disembunyikan')
    .sort((a, b) => b.created_at.localeCompare(a.created_at))

  const kartu = (it: ItemModerasi) => (
    <article key={`${it.jenis}-${it.id}`} className={`rs-kartu${it.status === 'disembunyikan' ? ' rs-kartu--tersembunyi' : ''}`}>
      <header className="rs-kartu__kepala">
        <Avatar alias={it.alias} />
        <div className="rs-kartu__identitas">
          <span className="rs-nama">{it.alias.nama} <span className="rs-lencana">{it.jenis}</span>
            {it.status === 'disembunyikan' && (
              <span className="rs-lencana rs-lencana--bahaya">
                {it.jumlah_laporan > 0 ? 'tersembunyi otomatis' : 'disembunyikan'}
              </span>
            )}
          </span>
          <span className="rs-waktu">
            {waktuRelatif(it.created_at)}{it.jumlah_laporan > 0 ? ` · ${it.jumlah_laporan} laporan` : ''}
          </span>
        </div>
      </header>
      <p className="rs-isi rs-isi--topik">{it.isi}</p>
      {it.alasan.length > 0 && (
        <div className="rs-alasan">
          {it.alasan.map((a) => <span key={a.alasan} className="rs-chip">{LABEL_ALASAN[a.alasan] || a.alasan} · {a.jumlah}</span>)}
        </div>
      )}
      <div className="rs-kartu__aksi">
        <button type="button" onClick={() => putuskan(it, 'tampil')}><Eye size={16} /> Tampilkan</button>
        {(it.status !== 'disembunyikan' || it.jumlah_laporan > 0) && (
          <button type="button" onClick={() => putuskan(it, 'disembunyikan')}><EyeOff size={16} /> Sembunyikan</button>
        )}
        <button type="button" className="rs-bahaya" onClick={() => hapus(it)}><Trash2 size={16} /> Hapus</button>
      </div>
    </article>
  )

  return (
    <div className="rs-moderasi">
      <h3 className="rs-moderasi__judul">Menunggu ditinjau <span>{menunggu.length}</span></h3>
      {menunggu.length === 0
        ? <div className="rs-kosong">Tidak ada laporan yang menunggu ditinjau.</div>
        : menunggu.map(kartu)}
      {tersembunyi.length > 0 && (
        <>
          <h3 className="rs-moderasi__judul">Disembunyikan <span>{tersembunyi.length}</span></h3>
          {tersembunyi.map(kartu)}
        </>
      )}
    </div>
  )
}

// ───────────────────────── topik populer (panel 40%) ─────────────────────────

function PanelPopuler({ versi, onUbah }: {
  versi: number
  onUbah?: (lama: Topik | undefined, baru: Topik | null) => void
}) {
  const [data, setData] = useState<Topik[] | null>(null)
  const [terbuka, setTerbuka] = useState<string | null>(null)

  useEffect(() => {
    let batal = false
    api<{ data: Topik[] }>('topik?urut=populer')
      .then((r) => { if (!batal) setData(r.data) })
      .catch(() => { if (!batal) setData([]) })
    return () => { batal = true }
  }, [versi])

  const ubah = (id: string) => (baru: Topik | null) => {
    onUbah?.(data?.find((t) => t.id === id), baru)
    setData((x) => x && (baru ? x.map((t) => (t.id === id ? baru : t)) : x.filter((t) => t.id !== id)))
  }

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

// ───────────────────────── notifikasi (lonceng) ─────────────────────────

interface Notifikasi {
  kunci: string
  jenis: 'komentar' | 'balasan' | 'suka_topik' | 'suka_komentar'
  topik_id: string
  komentar_id: string | null
  jumlah: number
  belum_dibaca: number
  terakhir: string
  cuplikan_topik: string | null
  cuplikan_komentar: string | null
  topik_tampil: boolean
}

const POLL_NOTIF_MS = 60_000

function kalimatNotif(n: Notifikasi): string {
  const siapa = n.jumlah > 1 ? `${n.jumlah} orang` : 'Seseorang'
  switch (n.jenis) {
    case 'komentar': return `${siapa} mengomentari topikmu`
    case 'balasan': return `${siapa} membalas komentarmu`
    case 'suka_topik': return `${siapa} menyukai topikmu`
    default: return `${siapa} menyukai komentarmu`
  }
}

/** Minta sidebar menghitung ulang badge (angka Ruang Suara ikut di dalamnya). */
const segarkanBadgeSidebar = () => window.dispatchEvent(new Event('sidebar-badges:refresh'))

function LoncengNotif({ onBukaTopik }: { onBukaTopik: (topikId: string) => void }) {
  const [jumlah, setJumlah] = useState(0)
  const [buka, setBuka] = useState(false)
  const [daftar, setDaftar] = useState<Notifikasi[] | null>(null)
  const [versi, setVersi] = useState(0)
  const ref = useRef<HTMLDivElement>(null)

  // Angka di lonceng: saat dimuat, berkala, dan saat tab kembali aktif.
  useEffect(() => {
    let batal = false
    const muat = () => api<{ data: { belum_dibaca: number } }>('notifikasi/jumlah')
      .then((r) => { if (!batal) setJumlah(r.data.belum_dibaca) })
      .catch(() => {})
    muat()
    const t = setInterval(muat, POLL_NOTIF_MS)
    const fokus = () => { if (document.visibilityState === 'visible') muat() }
    document.addEventListener('visibilitychange', fokus)
    return () => { batal = true; clearInterval(t); document.removeEventListener('visibilitychange', fokus) }
  }, [versi])

  useEffect(() => {
    if (!buka) return
    let batal = false
    api<{ data: Notifikasi[] }>('notifikasi')
      .then((r) => { if (!batal) setDaftar(r.data) })
      .catch((e) => { if (!batal) { setDaftar([]); gagal(e) } })
    const tutup = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setBuka(false) }
    document.addEventListener('mousedown', tutup)
    return () => { batal = true; document.removeEventListener('mousedown', tutup) }
  }, [buka])

  const tandai = async (body: { kunci?: string; semua?: boolean }) => {
    try {
      await api('notifikasi/baca', { method: 'POST', body: JSON.stringify(body) })
      setDaftar((d) => d && d.map((n) => (body.semua || n.kunci === body.kunci ? { ...n, belum_dibaca: 0 } : n)))
      setVersi((v) => v + 1)
      segarkanBadgeSidebar()
    } catch (e) { gagal(e) }
  }

  const pilih = (n: Notifikasi) => {
    if (n.belum_dibaca) void tandai({ kunci: n.kunci })
    setBuka(false)
    if (n.topik_tampil) onBukaTopik(n.topik_id)
  }

  return (
    <div className="rs-lonceng" ref={ref}>
      <button type="button" className="rs-ikon-btn rs-lonceng__btn" onClick={() => setBuka((v) => !v)}
        aria-label={jumlah ? `Notifikasi (${jumlah} belum dibaca)` : 'Notifikasi'} aria-expanded={buka}
        title="Notifikasi Ruang Suara">
        <Bell size={17} />
        {jumlah > 0 && <span className="rs-lonceng__angka">{jumlah > 99 ? '99+' : jumlah}</span>}
      </button>
      {buka && (
        <div className="rs-lonceng__panel" role="dialog" aria-label="Notifikasi">
          <div className="rs-lonceng__kepala">
            <span>Notifikasi</span>
            {daftar?.some((n) => n.belum_dibaca) && (
              <button type="button" className="rs-link" onClick={() => tandai({ semua: true })}>
                <CheckCheck size={14} /> Tandai semua dibaca
              </button>
            )}
          </div>
          {daftar === null && <div className="rs-muat">Memuat…</div>}
          {daftar?.length === 0 && (
            <div className="rs-lonceng__kosong">Belum ada notifikasi. Komentar dan suka pada tulisanmu akan muncul di sini.</div>
          )}
          <ul className="rs-lonceng__daftar">
            {daftar?.map((n) => (
              <li key={n.kunci}>
                <button type="button" className={`rs-lonceng__item${n.belum_dibaca ? ' rs-lonceng__item--baru' : ''}`}
                  onClick={() => pilih(n)}>
                  <span className={`rs-lonceng__ikon rs-lonceng__ikon--${n.jenis}`}>
                    {n.jenis === 'komentar' ? <MessageCircle size={15} />
                      : n.jenis === 'balasan' ? <CornerDownRight size={15} />
                        : <Heart size={15} fill="currentColor" />}
                  </span>
                  <span className="rs-lonceng__teks">
                    <b>{kalimatNotif(n)}</b>
                    <span className="rs-lonceng__cuplikan">
                      {n.topik_tampil ? `“${n.cuplikan_komentar || n.cuplikan_topik}”` : 'Topik sedang disembunyikan moderator'}
                    </span>
                    <span className="rs-lonceng__waktu">{waktuRelatif(n.terakhir)}</span>
                  </span>
                  {n.belum_dibaca > 0 && <span className="rs-lonceng__titik" aria-label="Belum dibaca" />}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

/** Membuka satu topik (dari notifikasi) dalam modal, dengan komentar langsung terbuka. */
function ModalTopik({ topikId, onClose }: { topikId: string; onClose: () => void }) {
  const [t, setT] = useState<Topik | null>(null)
  useEffect(() => {
    let batal = false
    api<{ data: Topik }>(`topik/${topikId}`)
      .then((r) => { if (!batal) setT(r.data) })
      .catch((e) => { if (!batal) { gagal(e); onClose() } })
    return () => { batal = true }
  }, [topikId, onClose])
  return (
    <Modal open size="lg" icon="chat-square-text" title="Topik" onClose={onClose}>
      <ModalBody>
        {t ? <KartuTopik t={t} bukaAwal onUbah={(baru) => (baru ? setT(baru) : onClose())} />
          : <div className="rs-muat">Memuat…</div>}
      </ModalBody>
    </Modal>
  )
}

// ───────────────────────── halaman ─────────────────────────

type Urut = 'terbaru' | 'aktif' | 'saya' | 'semat'
const IKON_TAB: Record<Urut, typeof Clock> = {
  terbaru: Clock, aktif: TrendingUp, saya: UserRound, semat: Bookmark,
}
const LABEL_TAB: Record<Urut, string> = {
  terbaru: 'Terbaru', aktif: 'Sedang Aktif', saya: 'Topik Saya', semat: 'Disematkan',
}

/** Apakah perubahan topik memengaruhi angka di tab (semat berubah / topik dihapus)? */
const ubahAngkaTab = (lama: Topik | undefined, baru: Topik | null) =>
  !baru || (lama ? lama.disematkan !== baru.disematkan : true)

export default function RuangSuaraView({ user: _user }: { user: User }) {
  const [tab, setTab] = useState<Urut>('terbaru')
  const [moderator, setModerator] = useState(false)
  const [jumlahTab, setJumlahTab] = useState<{ saya: number; semat: number } | null>(null)
  const [versiInfo, setVersiInfo] = useState(0)
  // Tab Laporan: antrean laporan, hanya tampil untuk moderator.
  const [modeModerasi, setModeModerasi] = useState(false)
  const [versiPopuler, setVersiPopuler] = useState(0)
  const [topik, setTopik] = useState<Topik[]>([])
  const [halaman, setHalaman] = useState(1)
  const [total, setTotal] = useState(0)
  const [perHalaman, setPerHalaman] = useState(20)
  const [cari, setCari] = useState('')
  const [kataKunci, setKataKunci] = useState('')
  const [memuat, setMemuat] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const atasDaftar = useRef<HTMLDivElement>(null)
  const [topikDibuka, setTopikDibuka] = useState<string | null>(null)
  const tutupTopik = useCallback(() => setTopikDibuka(null), [])

  // Status moderator + angka di tab Topik Saya & Disematkan.
  useEffect(() => {
    let batal = false
    api<{ data: { moderator: boolean; jumlah: { saya: number; semat: number } } }>('saya')
      .then((r) => { if (!batal) { setModerator(r.data.moderator); setJumlahTab(r.data.jumlah) } })
      .catch(() => {})
    return () => { batal = true }
  }, [versiInfo])

  // Pencarian menunggu 400 ms setelah berhenti mengetik, lalu kembali ke halaman 1.
  useEffect(() => {
    const t = setTimeout(() => { setKataKunci(cari.trim()); setHalaman(1) }, 400)
    return () => clearTimeout(t)
  }, [cari])

  const muat = useCallback(async (urut: Urut, hal: number, q: string) => {
    setMemuat(true)
    setError(null)
    try {
      const p = new URLSearchParams({ urut, halaman: String(hal) })
      if (q) p.set('q', q)
      const r = await api<{ data: Topik[]; total: number; per_halaman: number }>(`topik?${p}`)
      setTopik(r.data)
      setTotal(r.total)
      setPerHalaman(r.per_halaman)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat Ruang Suara')
    } finally { setMemuat(false) }
  }, [])

  useEffect(() => { if (!modeModerasi) muat(tab, halaman, kataKunci) }, [tab, halaman, kataKunci, modeModerasi, muat])

  const gantiHalaman = (h: number) => {
    setHalaman(h)
    atasDaftar.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  // Di tab Disematkan, topik yang dilepas semat langsung keluar dari daftar.
  const ubahTopik = (id: string) => (baru: Topik | null) => {
    const lama = topik.find((t) => t.id === id)
    if (ubahAngkaTab(lama, baru)) setVersiInfo((v) => v + 1)
    if (!baru) setTotal((n) => Math.max(0, n - 1))
    setTopik((x) => (baru && !(tab === 'semat' && !baru.disematkan)
      ? x.map((t) => (t.id === id ? baru : t))
      : x.filter((t) => t.id !== id)))
  }

  const labelTab = (k: Urut) => {
    const n = k === 'saya' ? jumlahTab?.saya : k === 'semat' ? jumlahTab?.semat : undefined
    const Ikon = IKON_TAB[k]
    return (
      <>
        <Ikon size={16} aria-hidden />
        <span className="rs-tab__label">{LABEL_TAB[k]}</span>
        {n !== undefined && <span className="rs-tab__angka">{n}</span>}
      </>
    )
  }

  const totalHalaman = Math.max(1, Math.ceil(total / perHalaman))

  return (
    <div className="rs-halaman">
      <div className="rs-kolom rs-grid">
        <div className="rs-utama">
        <section className="rs-kartu rs-kartu--tulis">
          <KotakTulis placeholder="Apa yang ingin kamu suarakan?"
            onKirim={async (isi) => {
              try {
                const r = await api<{ data: Topik }>('topik', { method: 'POST', body: JSON.stringify({ isi }) })
                if (!modeModerasi && tab !== 'semat' && halaman === 1 && !kataKunci) {
                  setTopik((x) => [r.data, ...x].slice(0, perHalaman))
                  setTotal((n) => n + 1)
                }
                setVersiPopuler((v) => v + 1)
                setVersiInfo((v) => v + 1)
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
            <LoncengNotif onBukaTopik={setTopikDibuka} />
          </p>
        </section>

        <nav className="rs-tab" role="tablist">
          {(Object.keys(LABEL_TAB) as Urut[]).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={!modeModerasi && tab === k}
              className={!modeModerasi && tab === k ? 'rs-tab--aktif' : ''}
              title={LABEL_TAB[k]} aria-label={LABEL_TAB[k]}
              onClick={() => {
                setModeModerasi(false); setTab(k); setHalaman(1)
                setVersiPopuler((v) => v + 1); setVersiInfo((v) => v + 1)
              }}>
              {labelTab(k)}
            </button>
          ))}
          {moderator && (
            <button type="button" role="tab" aria-selected={modeModerasi}
              className={modeModerasi ? 'rs-tab--aktif' : ''} onClick={() => setModeModerasi(true)}
              title="Laporan" aria-label="Laporan">
              <Flag size={16} aria-hidden /> <span className="rs-tab__label">Laporan</span>
            </button>
          )}
        </nav>

        {modeModerasi ? <Moderasi /> : (
          <>
            <div className="rs-cari" ref={atasDaftar}>
              <Search size={17} aria-hidden />
              <input type="search" value={cari} onChange={(e) => setCari(e.target.value)}
                placeholder={`Cari di ${LABEL_TAB[tab]}…`} aria-label="Cari topik" maxLength={100} />
              {cari && (
                <button type="button" className="rs-ikon-btn" aria-label="Hapus pencarian" onClick={() => setCari('')}>
                  <X size={16} />
                </button>
              )}
            </div>
            {kataKunci && !memuat && !error && (
              <div className="rs-cari__hasil">{total} topik cocok dengan &ldquo;{kataKunci}&rdquo;</div>
            )}
            {error && <div className="rs-kosong rs-kosong--error">{error}</div>}
            {!error && !memuat && topik.length === 0 && (
              <div className="rs-kosong">
                {kataKunci ? 'Tidak ada topik yang cocok dengan pencarian.'
                  : tab === 'saya' ? 'Kamu belum membuat topik.'
                    : tab === 'semat' ? 'Belum ada topik yang disematkan. Tekan Sematkan pada topik.'
                      : 'Belum ada topik. Jadilah yang pertama bersuara.'}
              </div>
            )}
            {memuat ? <div className="rs-muat">Memuat…</div>
              : topik.map((t) => <KartuTopik key={t.id} t={t} onUbah={ubahTopik(t.id)} />)}
            {!memuat && totalHalaman > 1 && (
              <div className="rs-pagination">
                <Pagination currentPage={halaman} totalPages={totalHalaman} limit={perHalaman}
                  totalItems={total} recordCount={topik.length} itemLabel="topik" onPageChange={gantiHalaman} />
              </div>
            )}
          </>
        )}
        </div>
        <PanelPopuler versi={versiPopuler}
          onUbah={(lama, baru) => { if (ubahAngkaTab(lama, baru)) setVersiInfo((v) => v + 1) }} />
      </div>
      <ModalLaporan />
      {topikDibuka && <ModalTopik topikId={topikDibuka} onClose={tutupTopik} />}
    </div>
  )
}
