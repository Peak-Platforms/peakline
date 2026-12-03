import { NextResponse } from 'next/server';
import { getIntercomRoomUrl } from '@/lib/director-guest';

// Operator page: returns the Daily address of a live intercom room.
export async function GET(_req: Request, { params }: { params: { roomId: string } }) {
  const url = await getIntercomRoomUrl(params.roomId);
  if (!url) {
    return NextResponse.json(
      { error: 'not_found', message: 'This intercom has ended or the link is wrong.' },
      { status: 404 }
    );
  }
  return NextResponse.json({ url });
}
