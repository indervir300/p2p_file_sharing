import { getHub } from '@/server/hub';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(request) {
  const seen = Object.fromEntries([...request.headers].filter(([k]) => /ip|forward|cdn|via|client|remote/i.test(k)));
  return Response.json(
    { status: 'ok', seen, uptime: Math.floor(process.uptime()), ...getHub().stats() },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
