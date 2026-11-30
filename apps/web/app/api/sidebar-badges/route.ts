/**
 * GET /api/sidebar-badges
 * Jumlah antrean yang menunggu tindakan user yang sedang login, per id menu sidebar.
 *
 * Perhitungan sengaja di server (service role) supaya aturan "siapa boleh menindak apa"
 * tinggal di satu tempat dan klien tidak perlu diberi akses baca ke tabel antrean.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getApiUser, unauthorizedResponse } from '@/lib/api-auth';
import { computeSidebarBadges } from '@/lib/sidebar-badges';
import { extractRequestToken } from '@/lib/app-jwt';
import { nestFetchAsUser } from '@/lib/nest-api';

/**
 * Notifikasi Ruang Suara yang belum dibaca. Dihitung di API NestJS dari kunci anonim
 * per topik (tidak ada user_id di tabelnya). User tanpa akses halaman → 0.
 */
async function jumlahRuangSuara(request: NextRequest): Promise<number> {
    const token = extractRequestToken(request);
    if (!token) return 0;
    const { status, body } = await nestFetchAsUser('/ruang-suara/notifikasi/jumlah', token, {
        signal: AbortSignal.timeout(5000),
    });
    return status === 200 ? Number(body?.data?.belum_dibaca) || 0 : 0;
}

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
    try {
        const user = await getApiUser(request);
        if (!user) return unauthorizedResponse();

        const [badges, ruangSuara] = await Promise.all([
            computeSidebarBadges({
                nip: user.nip,
                roles: user.roles,
                // Antrean klinik ikut penunjukan petugas, bukan nama role.
                caps: user.caps,
                authId: user.authId,
            }),
            jumlahRuangSuara(request).catch(() => 0),
        ]);
        if (ruangSuara > 0) badges.counts['ruang-suara'] = ruangSuara;

        return NextResponse.json({ ok: true, ...badges });
    } catch (err: any) {
        console.error('[sidebar-badges] error:', err);
        return NextResponse.json({ ok: false, error: err?.message || 'Gagal menghitung antrean' }, { status: 500 });
    }
}
