import { getHub } from '@/server/hub';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json(
    { status: 'ok', uptime: Math.floor(process.uptime()), ...getHub().stats() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
