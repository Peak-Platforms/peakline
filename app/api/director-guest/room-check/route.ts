import { NextResponse } from 'next/server';
import { GUEST_ROOM_PREFIX, cleanSchool, dailyGet } from '@/lib/director-guest';

// Used by the broadcast server's publish check: "is there a live guest room for this stream key?"
// Stream keys are <station>_src_<code>; the room is g-<station>-<code>.
// Answers yes/no only. It reveals nothing else about the room.
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const school = cleanSchool(url.searchParams.get('school'));
  const code = (url.searchParams.get('code') || '').toLowerCase();
  if (!school || !/^[a-z0-9]{4,16}$/.test(code)) return NextResponse.json({ ok: false }, { status: 400 });

  const r = await dailyGet(`/rooms/${GUEST_ROOM_PREFIX}${school}-${code}`);
  if (!r.ok) return NextResponse.json({ ok: false });
  const room = await r.json().catch(() => null);
  const exp = room?.config?.exp;
  const live = !!room && (!exp || exp > Math.floor(Date.now() / 1000));
  return NextResponse.json({ ok: live });
}
