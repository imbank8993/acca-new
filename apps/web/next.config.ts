import type { NextConfig } from "next";
import path from "path";

// Dibekukan sekali per build (bukan per request), lalu dipakai
// components/AppUpdateChecker.tsx untuk mendeteksi PWA iOS yang macet di
// build lama — WKWebView standalone tidak refetch sendiri seperti tab
// Safari biasa. VERCEL_GIT_COMMIT_SHA otomatis tersedia saat build di
// Vercel; Date.now() jadi fallback untuk build lokal/non-Vercel.
const BUILD_ID = process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now());

const nextConfig: NextConfig = {
  // Perlindungan version skew: tab yang dibuka sebelum deploy memegang berkas JS
  // build lama yang sudah tidak ada di server, sehingga navigasi (mis. login →
  // /dashboard) macet di animasi memuat. Dengan deploymentId, Next.js mendeteksi
  // build yang berbeda dan otomatis memuat ulang halaman penuh.
  deploymentId: BUILD_ID,
  transpilePackages: ["@acca/shared", "react-icons"],
  env: {
    NEXT_PUBLIC_BUILD_ID: BUILD_ID,
  },
  turbopack: {
    root: path.resolve(__dirname, "../.."),
    // Turbopack MENGABAIKAN blok `webpack` di bawah, jadi workaround react-pdf
    // harus ditulis ulang di sini. Padanan `config.resolve.alias.canvas = false`
    // adalah alias ke modul kosong: Turbopack tidak menerima nilai `false`.
    resolveAlias: {
      canvas: './empty-module.ts',
    },
  },
  typescript: {
    ignoreBuildErrors: true,
  },

  async redirects() {
    return [
      // Legacy CBT pages now enter the external application through authenticated SSO.
      ...['cbt-dashboard', 'cbt-bank-soal', 'cbt-ujian', 'cbt-nilai', 'cbt-pantau'].map((page) => ({
        source: `/${page}`,
        destination: '/api/sso/cbt',
        permanent: false,
      })),
      {
        source: '/wordpress',
        destination: '/api/sso/wordpress',
        permanent: false,
      },
      {
        source: '/wordpress-app',
        destination: '/api/sso/wordpress',
        permanent: false,
      },
      {
        source: '/personal-documents',
        destination: '/dokumen?tab=pribadi',
        permanent: true,
      },
      {
        source: '/unggah-dokumen',
        destination: '/dokumen?tab=sekolah',
        permanent: true,
      },
      {
        source: '/upload-dokumen',
        destination: '/dokumen?tab=sekolah',
        permanent: true,
      },
    ];
  },

  // Rewrites to NestJS REST API (Port 3007)
  async rewrites() {
    const nestUrl = process.env.NEXT_PUBLIC_NEST_API_URL || 'http://localhost:3007/api';
    return [
      {
        source: '/api/nest/:path*',
        destination: `${nestUrl}/:path*`,
      },
      {
        source: '/lckh-verification/:code',
        destination: '/lckh/verification/:code',
      },
    ];
  },

  // Optimization settings
  experimental: {
    optimizePackageImports: ['lucide-react', 'react-icons', '@supabase/supabase-js'],
  },
  serverExternalPackages: ['pdfjs-dist', '@whiskeysockets/baileys', 'sharp'],
  outputFileTracingIncludes: {
    '/api/public/e-sertifikat-worker': ['../../node_modules/pdfjs-dist/build/pdf.worker.min.js'],
  },

  // Fix: react-pdf / pdfjs-dist uses `this` at module-scope which breaks in webpack-bundled ESM with eval source maps.
  // Hanya dipakai oleh `next build --webpack` dan `next dev --webpack`; dev
  // biasa sekarang lewat Turbopack (lihat blok `turbopack` di atas).
  webpack: (config, { dev, isServer }) => {
    // Next.js uses eval-source-map by default in dev mode. pdfjs-dist 4+ crashes when evaluated in an eval wrapper.
    // `source-map` penuh membuat rebuild dev sangat lambat dan menggelembungkan
    // .next/cache sampai ukuran GB. `cheap-module-source-map` sama-sama bukan
    // `eval` (jadi pdfjs tetap aman) tapi jauh lebih murah.
    if (dev && !isServer) {
      config.devtool = 'cheap-module-source-map';
    }
    // react-pdf requires this to prevent canvas missing errors in browser
    config.resolve.alias = {
      ...config.resolve.alias,
      '@': path.resolve(__dirname),
      canvas: false,
    };
    
    // Stop Webpack from enforcing strict ESM on pdf.mjs so that `this` is not undefined
    config.module.rules.push({
      test: /pdf\.mjs$/,
      type: 'javascript/auto',
    });

    return config;
  },

  // Headers for iframe and CORS
  async headers() {
    return [
      {
        // Auth endpoints: never cache, always vary by cookie
        source: '/api/auth/:path*',
        headers: [
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
          { key: 'Expires', value: '0' },
          { key: 'Vary', value: 'Cookie, Authorization' },
        ]
      },
      {
        // All other API routes: no-store + vary by cookie to prevent cross-user caching
        source: '/api/:path*',
        headers: [
          { key: "Access-Control-Allow-Credentials", value: "true" },
          // IMPORTANT: Do NOT use wildcard (*) with credentials — specify exact origin in nginx/env if needed
          { key: "Access-Control-Allow-Origin", value: process.env.NEXT_PUBLIC_APP_URL || "https://icgowa.sch.id" },
          { key: "Access-Control-Allow-Methods", value: "GET,OPTIONS,PATCH,DELETE,POST,PUT" },
          { key: "Access-Control-Allow-Headers", value: "X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization" },
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate' },
          { key: 'Vary', value: 'Cookie, Authorization' },
        ]
      },
      {
        // HTML pages: prevent intermediate proxies from caching dynamic HTML and stale chunk references
        source: '/:path*',
        headers: [
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self' https://icgowa.sch.id/acca-v2/ http://localhost:3000 http://localhost:3001 http://localhost:3006 http://localhost:3007 http://localhost:3008 https://*.icgowa.sch.id" },
          { key: 'Vary', value: 'Cookie' },
          { key: 'Cache-Control', value: 'no-store, no-cache, must-revalidate, proxy-revalidate' },
          { key: 'Pragma', value: 'no-cache' },
        ]
      },
      {
        // Gambar & font statis di /public. Aturan /:path* di atas memberi SEMUA
        // respons no-store, termasuk artwork login dan logo, sehingga browser
        // mengunduh ulang semuanya setiap refresh (halaman login sempat
        // menampilkan warna dasar panel cukup lama). Aturan yang cocok belakangan
        // menimpa header yang sama, jadi ini harus tetap DI BAWAH /:path*.
        // Dikecualikan: api/ dan _next/ (punya aturan sendiri), uploads/ (berkas
        // unggahan), branding/ (logo yang bisa diganti admin, harus segera tampil).
        // Berkas yang tidak ber-?v= tetap segar paling lambat 1 hari; SWR membuat
        // versi lama tetap dipakai sambil diperbarui di latar belakang.
        source: '/:path((?!api/|_next/|uploads/|branding/).*\\.(?:png|jpe?g|webp|gif|svg|ico|woff2?|ttf|otf))',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' },
          { key: 'Vary', value: 'Accept-Encoding' },
        ]
      },
      {
        // Next.js hashed static assets: immutable cache (overrides /:path* for _next/static)
        source: '/_next/static/:path*',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
        ]
      }
    ]
  },
};

export default nextConfig;
