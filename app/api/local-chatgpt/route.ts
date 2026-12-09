import { NextResponse } from 'next/server';
import { changeLocalChatGPTSession, getLocalChatGPTState, isLocalChatGPTRequest, localChatGPTError } from '@/lib/local-chatgpt';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };

export async function GET(request: Request) {
  if (!isLocalChatGPTRequest(request)) return new Response(null, { status: 404 });
  try {
    return NextResponse.json(await getLocalChatGPTState(), { headers });
  } catch (error) {
    return NextResponse.json({ error: localChatGPTError(error) }, { status: 503, headers });
  }
}

export async function POST(request: Request) {
  if (!isLocalChatGPTRequest(request)) return new Response(null, { status: 404 });
  const body = await request.json().catch(() => null);
  if (!['connect', 'reconnect', 'switch', 'cancel', 'disconnect'].includes(body?.action)) {
    return NextResponse.json({ error: 'Acción de ChatGPT inválida.' }, { status: 400, headers });
  }
  try {
    await changeLocalChatGPTSession(body.action);
    return NextResponse.json(await getLocalChatGPTState(), { headers });
  } catch (error) {
    return NextResponse.json({ error: localChatGPTError(error) }, { status: 503, headers });
  }
}
