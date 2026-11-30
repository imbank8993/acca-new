/**
 * Nama samaran Ruang Suara — DIHITUNG, tidak disimpan di database.
 *
 * Di dalam satu topik, nomor peserta berbeda selalu menghasilkan nama berbeda.
 * Offset bergantung pada topik_id, jadi "peserta pertama" di dua topik mendapat
 * nama yang berbeda dan urutan bergabung tidak bisa dicocokkan dari namanya.
 *
 * Mengubah daftar di bawah ikut mengubah alias di topik lama (tidak perlu migrasi).
 */

const HEWAN = [
  'Elang', 'Rusa', 'Kucing', 'Lumba-lumba', 'Rubah', 'Panda', 'Kelinci', 'Penyu',
  'Merpati', 'Harimau', 'Koala', 'Gajah', 'Jerapah', 'Kakatua', 'Anoa', 'Maleo',
  'Tarsius', 'Kancil', 'Paus', 'Burung Hantu', 'Serigala', 'Berang-berang', 'Landak', 'Kupu-kupu',
  'Cendrawasih', 'Komodo', 'Beruang', 'Pinguin', 'Flamingo', 'Kuda', 'Singa', 'Rajawali',
  'Kolibri', 'Bangau', 'Tupai', 'Kijang', 'Lebah', 'Gurita', 'Bunglon', 'Camar',
] as const;

/** Nama warna + kode HEX untuk avatar. */
const WARNA: ReadonlyArray<readonly [string, string]> = [
  ['Biru', '#2563eb'],
  ['Jingga', '#ea580c'],
  ['Hijau', '#16a34a'],
  ['Ungu', '#7c3aed'],
  ['Merah', '#dc2626'],
  ['Toska', '#0d9488'],
  ['Kuning', '#ca8a04'],
  ['Merah Muda', '#db2777'],
  ['Nila', '#4f46e5'],
  ['Cokelat', '#92400e'],
  ['Zamrud', '#059669'],
  ['Kelabu', '#475569'],
];

const N = HEWAN.length * WARNA.length;

/** FNV-1a 32-bit. Cukup untuk menyebar offset; bukan untuk keamanan. */
function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export interface AliasRuangSuara {
  nama: string;
  warna: string;
}

export function aliasPeserta(topikId: string, nomor: number): AliasRuangSuara {
  const offset = hash32(`ruang-suara:${topikId}`) % N;
  const i = (nomor + offset) % N;
  const ulang = Math.floor(nomor / N);
  // i = 40q + r → (hewan r, warna (q + r) mod 12): tetap satu-satu untuk semua 480 kombinasi,
  // dan peserta berurutan mendapat hewan DAN warna yang berbeda (avatar mudah dibedakan).
  const [namaWarna, hex] = WARNA[(Math.floor(i / HEWAN.length) + i) % WARNA.length];
  return {
    nama: `${HEWAN[i % HEWAN.length]} ${namaWarna}${ulang ? ` ${ulang + 1}` : ''}`,
    warna: hex,
  };
}
