import { NextRequest, NextResponse } from 'next/server';
import { proxy } from '@/lib/nest-proxy';

export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ path: string[] }> };
type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

async function forward(request: NextRequest, context: Context, method: Method) {
  const { path } = await context.params;
  const valid =
    (path.length === 1 && ['jenis', 'siswa', 'penilaian', 'rubrik', 'penguji', 'pendekatan'].includes(path[0])) ||
    (path.length === 2 && ['jenis', 'penilaian', 'rubrik', 'penguji', 'pendekatan'].includes(path[0])) ||
    (path.length === 3 && path[0] === 'rubrik' && path[2] === 'aktifkan');
  if (!valid) return NextResponse.json({ ok: false, error: 'Rute tidak valid' }, { status: 404 });
  const withBody = method === 'POST' || (method === 'PATCH' && ['penilaian', 'jenis', 'pendekatan'].includes(path[0]));
  const body = withBody ? await request.json().catch(() => null) : undefined;
  if (withBody && !body) return NextResponse.json({ ok: false, error: 'JSON tidak valid' }, { status: 400 });
  return proxy(request, `/kir/${path.map(encodeURIComponent).join('/')}${method === 'GET' ? request.nextUrl.search : ''}`, {
    method,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}
export const GET = (request: NextRequest, context: Context) => forward(request, context, 'GET');
export const POST = (request: NextRequest, context: Context) => forward(request, context, 'POST');
export const PATCH = (request: NextRequest, context: Context) => forward(request, context, 'PATCH');
export const DELETE = (request: NextRequest, context: Context) => forward(request, context, 'DELETE');
