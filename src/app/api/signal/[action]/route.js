import { getHub } from '@/server/hub';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const MAX_BODY = 2 * 1024 * 1024;
const NO_STORE = { 'Cache-Control': 'no-store' };
const reply = (body, status = 200) => Response.json(body, { status, headers: NO_STORE });

function clientIp(request) {
  return request.headers.get('x-forwarded-for')?.split(',')[0].trim()
    || request.headers.get('x-real-ip')
    || 'local';
}

export async function POST(request, { params }) {
  const { action } = await params;
  if (Number(request.headers.get('content-length')) > MAX_BODY) return reply({ error: 'too-large' }, 413);

  let body;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY) return reply({ error: 'too-large' }, 413);
    body = JSON.parse(text);
  } catch {
    return reply({ error: 'bad-request' }, 400);
  }
  if (!body || typeof body !== 'object') return reply({ error: 'bad-request' }, 400);

  const hub = getHub();
  switch (action) {
    case 'connect': {
      const { status = 200, ...result } = hub.connect({ nickname: body.nickname, ip: clientIp(request) });
      return reply(result, status);
    }
    case 'poll': {
      const messages = await hub.poll(body.token, Number(body.ack) || 0, request.signal);
      return messages ? reply({ messages }) : reply({ error: 'unknown-client' }, 410);
    }
    case 'send': {
      if (!Array.isArray(body.messages) || !Number.isInteger(body.batch)) return reply({ error: 'bad-request' }, 400);
      return hub.receive(body.token, body.batch, body.messages)
        ? reply({ ok: true })
        : reply({ error: 'unknown-client' }, 410);
    }
    case 'bye':
      hub.disconnect(body.token);
      return reply({ ok: true });
    default:
      return reply({ error: 'not-found' }, 404);
  }
}
