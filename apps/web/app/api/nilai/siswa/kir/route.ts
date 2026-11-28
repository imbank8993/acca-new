import { proxy } from '@/lib/nest-proxy';
import { NextRequest } from 'next/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const nisn = request.nextUrl.searchParams.get('nisn') || '';
  return proxy(request, `/nilai/siswa/kir?nisn=${encodeURIComponent(nisn)}`);
}
