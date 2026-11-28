/**
 * Rubrik bawaan: Form Penilaian Proposal KIR Kelas XI (versi kertas).
 * Dipakai sebagai versi 1 saat belum ada rubrik tersimpan, dan saat admin
 * memilih "Kembalikan ke bawaan".
 */
import type { RubrikData } from '@acca/shared';

export const RUBRIK_BAWAAN: RubrikData = {
  "judul": "Form Penilaian Proposal Penelitian Siswa SMA — Performance Assessment Karya Ilmiah Remaja (KIR)",
  "petunjuk": "Berikan skor 1–4 pada setiap indikator sesuai deskriptor yang paling mendekati kinerja siswa. Pada indikator dengan deskriptor per pendekatan, gunakan deskriptor sesuai pendekatan penelitian; proposal campuran dinilai pada tiap deskriptor yang relevan dan diambil skor rata-rata yang dibulatkan.",
  "skala": [
    {
      "skor": 4,
      "label": "Sangat baik",
      "deskripsi": "Proposal layak dilaksanakan"
    },
    {
      "skor": 3,
      "label": "Baik",
      "deskripsi": "Layak dengan perbaikan kecil"
    },
    {
      "skor": 2,
      "label": "Cukup",
      "deskripsi": "Perlu revisi dan konsultasi ulang"
    },
    {
      "skor": 1,
      "label": "Kurang",
      "deskripsi": "Proposal disusun ulang"
    }
  ],
  "aspek": [
    {
      "kode": "A",
      "nama": "Dokumen Proposal",
      "indikator": [
        {
          "nama": "Judul penelitian",
          "deskriptor": [
            "Spesifik, singkat, mencerminkan variabel dan objek penelitian",
            "Cukup spesifik dan sesuai isi, sedikit bagian kurang ringkas",
            "Terlalu umum atau kurang menggambarkan variabel penelitian",
            "Tidak sesuai dengan isi atau terlalu luas"
          ]
        },
        {
          "nama": "Latar belakang masalah",
          "deskriptor": [
            "Masalah kontekstual, didukung data atau fakta relevan (untuk R&D: analisis kebutuhan atau studi pendahuluan), ada kesenjangan (gap) yang jelas, dan urgensi meyakinkan",
            "Masalah jelas dan didukung data, urgensi cukup jelas",
            "Masalah kurang fokus, data minim",
            "Tidak ada masalah yang jelas atau tanpa dukungan data"
          ]
        },
        {
          "nama": "Kebaruan (novelty) dan orisinalitas gagasan",
          "deskriptor": [
            "Kebaruan dinyatakan eksplisit (variabel, objek, lokasi, metode, pendekatan, atau produk) dan dibuktikan dengan perbandingan terhadap penelitian terdahulu",
            "Ada unsur kebaruan dan dinyatakan, tetapi pembanding dengan penelitian terdahulu terbatas",
            "Kebaruan kurang jelas; mirip penelitian terdahulu dengan modifikasi minimal",
            "Tidak ada kebaruan; menyalin atau mereplikasi penelitian lain tanpa perubahan"
          ]
        },
        {
          "nama": "Rumusan masalah dan tujuan",
          "deskriptor": [
            "Rumusan berupa pertanyaan yang dapat diteliti; tujuan selaras dan terukur",
            "Rumusan jelas; tujuan selaras dengan rumusan",
            "Rumusan kurang tajam atau tujuan kurang selaras",
            "Rumusan dan tujuan tidak jelas atau tidak berkaitan"
          ]
        },
        {
          "nama": "Batasan masalah dan ruang lingkup",
          "deskriptor": [
            "Objek, variabel, lokasi, dan waktu dibatasi jelas serta realistis sesuai kemampuan siswa",
            "Batasan jelas, sebagian kecil masih terlalu luas",
            "Batasan kurang spesifik",
            "Tidak ada batasan; topik terlalu luas"
          ]
        },
        {
          "nama": "Manfaat penelitian",
          "deskriptor": [
            "Manfaat teoretis dan praktis jelas, spesifik, serta relevan bagi sekolah atau masyarakat",
            "Manfaat jelas tetapi kurang spesifik",
            "Manfaat bersifat umum dan kurang berkaitan dengan penelitian",
            "Manfaat tidak dicantumkan"
          ]
        },
        {
          "nama": "Kajian pustaka",
          "deskriptor": [
            "Teori dan penelitian terdahulu relevan, mutakhir, dari sumber kredibel, dan dikaitkan dengan penelitian",
            "Teori relevan dan sumber cukup kredibel, keterkaitan cukup jelas",
            "Teori terbatas atau kurang relevan, sumber kurang kredibel",
            "Hampir tidak ada kajian teori atau hanya salin tempel"
          ]
        },
        {
          "nama": "Hipotesis dan variabel (kuantitatif), fokus penelitian (kualitatif), atau spesifikasi produk (R&D)",
          "varian": {
            "kuantitatif": [
              "Hipotesis logis; variabel bebas, terikat, dan kontrol teridentifikasi lengkap dengan definisi operasional",
              "Hipotesis dan variabel teridentifikasi, definisi operasional cukup jelas",
              "Variabel teridentifikasi sebagian, definisi operasional kurang jelas",
              "Hipotesis dan variabel tidak jelas"
            ],
            "kualitatif": [
              "Fokus penelitian dan konsep kunci dirumuskan jelas serta batas kajian tegas",
              "Fokus dan konsep kunci jelas, batas kajian cukup tegas",
              "Fokus terlalu luas atau konsep kunci kurang jelas",
              "Tidak ada fokus penelitian yang jelas"
            ],
            "rnd": [
              "Spesifikasi produk, kebutuhan pengguna, dan kriteria kelayakan produk (valid, praktis, efektif) dirumuskan jelas",
              "Spesifikasi produk dan kriteria kelayakan jelas, sebagian kurang rinci",
              "Spesifikasi produk atau kriteria kelayakan kurang jelas",
              "Produk yang dikembangkan dan kriteria kelayakannya tidak jelas"
            ]
          }
        },
        {
          "nama": "Metode penelitian",
          "varian": {
            "umum": [
              "Desain, populasi atau sampel (atau partisipan/informan), alat dan bahan, serta prosedur rinci, logis, dapat direplikasi, dan memperhatikan etika serta keselamatan kerja",
              "Metode lengkap dan sesuai, sedikit bagian kurang rinci",
              "Metode kurang rinci atau sebagian tidak sesuai tujuan",
              "Metode tidak sesuai atau tidak dapat dilaksanakan"
            ],
            "rnd": [
              "Model pengembangan (misalnya ADDIE, 4D, Borg & Gall) dijelaskan beserta alasan pemilihan, tahapan, dan subjek uji coba secara rinci",
              "Model dan tahapan jelas; alasan pemilihan model atau subjek uji coba kurang rinci",
              "Tahapan pengembangan tidak lengkap atau tidak sesuai model",
              "Metode tidak sesuai atau tidak dapat dilaksanakan"
            ]
          }
        },
        {
          "nama": "Instrumen dan teknik analisis data",
          "varian": {
            "kuantitatif": [
              "Instrumen sesuai variabel, ada rencana uji validitas, keterandalan, atau kalibrasi; teknik analisis tepat",
              "Instrumen dan analisis sesuai; uji kualitas instrumen belum dijelaskan",
              "Instrumen kurang sesuai atau analisis tidak rinci",
              "Tidak ada instrumen dan rencana analisis data"
            ],
            "kualitatif": [
              "Pedoman wawancara, observasi, atau dokumentasi sesuai fokus; ada strategi keabsahan data (misalnya triangulasi); teknik analisis jelas",
              "Instrumen dan analisis sesuai; strategi keabsahan data belum dijelaskan",
              "Pedoman pengumpulan data bersifat umum, teknik analisis tidak rinci",
              "Tidak ada instrumen dan rencana analisis data"
            ],
            "rnd": [
              "Instrumen validasi ahli, kepraktisan, dan keefektifan sesuai produk; ada kriteria interpretasi dan teknik analisis yang tepat (misalnya persentase kelayakan, N-gain)",
              "Instrumen validasi, kepraktisan, dan keefektifan sesuai; kriteria interpretasi kurang rinci",
              "Hanya sebagian aspek (valid, praktis, efektif) yang memiliki instrumen, atau analisis tidak rinci",
              "Tidak ada instrumen dan rencana analisis data"
            ]
          }
        },
        {
          "nama": "Koherensi antarbagian proposal",
          "deskriptor": [
            "Judul, masalah, tujuan, hipotesis, metode, dan analisis saling selaras",
            "Sebagian besar selaras, ada satu ketidaksesuaian kecil",
            "Beberapa bagian tidak selaras",
            "Antarbagian tidak berhubungan"
          ]
        },
        {
          "nama": "Daftar pustaka dan tata tulis",
          "deskriptor": [
            "Sitasi dan daftar pustaka konsisten sesuai format baku; bahasa baku dan sistematika rapi",
            "Sebagian kecil sitasi tidak konsisten; bahasa dan sistematika baik",
            "Banyak sitasi tidak konsisten, bahasa kurang baku",
            "Tidak ada daftar pustaka atau tata tulis tidak sesuai"
          ]
        }
      ]
    },
    {
      "kode": "B",
      "nama": "Presentasi dan Tanya Jawab",
      "indikator": [
        {
          "nama": "Sistematika dan kejelasan penyampaian",
          "deskriptor": [
            "Runtut, jelas, sesuai waktu, dan mudah dipahami",
            "Cukup runtut dan jelas, waktu hampir sesuai",
            "Kurang runtut atau waktu tidak sesuai",
            "Tidak runtut dan sulit dipahami"
          ]
        },
        {
          "nama": "Penguasaan materi",
          "deskriptor": [
            "Menjelaskan seluruh isi proposal dengan percaya diri tanpa banyak membaca",
            "Menguasai sebagian besar isi, sesekali membaca",
            "Penguasaan terbatas, banyak membaca teks",
            "Tidak menguasai isi proposal"
          ]
        },
        {
          "nama": "Tanya jawab",
          "deskriptor": [
            "Menjawab tepat, logis, dan didukung argumen ilmiah",
            "Menjawab cukup tepat dengan argumen sederhana",
            "Jawaban kurang tepat atau kurang argumen",
            "Tidak mampu menjawab"
          ]
        },
        {
          "nama": "Media dan bahasa",
          "deskriptor": [
            "Media visual menarik dan informatif; bahasa lisan komunikatif, intonasi dan sikap baik",
            "Media dan bahasa cukup baik",
            "Media kurang mendukung, bahasa kurang komunikatif",
            "Media tidak mendukung dan bahasa tidak sesuai"
          ]
        }
      ]
    },
    {
      "kode": "C",
      "nama": "Sikap Ilmiah dan Kerja Sama",
      "indikator": [
        {
          "nama": "Kejujuran dan integritas akademik",
          "deskriptor": [
            "Seluruh kutipan dan sumber dicantumkan; tidak ada indikasi plagiarisme",
            "Sumber hampir seluruhnya dicantumkan",
            "Sebagian kutipan tidak disertai sumber",
            "Terindikasi plagiarisme"
          ]
        },
        {
          "nama": "Kerja sama dan kontribusi (kemandirian bagi proposal individu)",
          "deskriptor": [
            "Semua anggota berperan aktif dan seimbang; kemandirian sangat baik",
            "Sebagian besar anggota berperan aktif",
            "Peran tidak seimbang, bergantung pada satu orang",
            "Tidak ada kerja sama atau kontribusi yang jelas"
          ]
        },
        {
          "nama": "Tanggung jawab dan ketepatan waktu",
          "deskriptor": [
            "Mengumpulkan tepat waktu dan rutin berkonsultasi dengan pembimbing",
            "Tepat waktu, konsultasi cukup rutin",
            "Terlambat atau jarang berkonsultasi",
            "Sangat terlambat dan tidak berkonsultasi"
          ]
        },
        {
          "nama": "Sikap kritis dan keterbukaan terhadap masukan",
          "deskriptor": [
            "Aktif bertanya, kritis, dan merevisi proposal berdasarkan masukan",
            "Menerima masukan dan sebagian menindaklanjuti",
            "Menerima masukan tetapi jarang menindaklanjuti",
            "Menolak atau mengabaikan masukan"
          ]
        }
      ]
    }
  ],
  "kategori": [
    {
      "min": 86,
      "label": "Sangat baik",
      "keputusan": "Proposal layak dilaksanakan"
    },
    {
      "min": 71,
      "label": "Baik",
      "keputusan": "Layak dengan perbaikan kecil"
    },
    {
      "min": 56,
      "label": "Cukup",
      "keputusan": "Perlu revisi dan konsultasi ulang"
    },
    {
      "min": 0,
      "label": "Perlu perbaikan besar",
      "keputusan": "Proposal disusun ulang"
    }
  ]
};
