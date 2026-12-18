/** BACKEND: POST /api/ai-check. Tells which AI providers and keys of this server answer right now (signed-in people only; never shows a key). */
import { NextResponse } from 'next/server';
import { requireUser, guard } from '@/server/core/guard';
import { toResponse } from '@/server/core/http';
import { AiError, checkSlots, slots } from '@/server/core/llm';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    await requireUser(request);
    guard(request);
    if (!slots().length) return NextResponse.json({ checks: [], detail: 'No AI key is set on the server.' });
    return NextResponse.json({ checks: await checkSlots() });
  } catch (error) {
    if (error instanceof AiError) return NextResponse.json({ detail: error.message }, { status: 503 });
    return toResponse(error);
  }
}
