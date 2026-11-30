import { NextRequest, NextResponse } from 'next/server';
import { extractRequestToken } from '@/lib/app-jwt';
import { nestFetchAsUser } from '@/lib/nest-api';

export const dynamic = 'force-dynamic';

/**
 * Proxy Ruang Suara → NestJS `/ruang-suara/*`. Sengaja tidak mencatat apa pun:
 * menggabungkan identitas pemanggil dengan rute topik akan membuka anonimitas.
 */
type Ctx = { params: Promise<{ path: string[] }> };

async function proxy(req: NextRequest, { params }: Ctx) {
    const token = extractRequestToken(req);
    if (!token) return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
    const { path } = await params;
    if (!path?.length || !path.every((s) => /^[a-z0-9-]{1,40}$/.test(s))) {
        return NextResponse.json({ ok: false, error: 'Not found' }, { status: 404 });
    }
    const sp = req.nextUrl.searchParams.toString();
    const url = `/ruang-suara/${path.join('/')}` + (sp ? `?${sp}` : '');
    const init: RequestInit = { method: req.method };
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        const text = await req.text();
        if (text) init.body = text;
    }
    const { status, body } = await nestFetchAsUser(url, token, init);
    return NextResponse.json(body || {}, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
export const DELETE = proxy;
