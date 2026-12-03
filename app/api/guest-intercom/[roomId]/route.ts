import { NextResponse } from 'next/server';
import { findIntercomForGuestRoom, getGuestRoomUrl } from '@/lib/director-guest';

// Guest call page: is the Director's intercom running? Returns its Daily address, or null.
export async function GET(_req: Request, { params }: { params: { roomId: string } }) {
  const roomId = params.roomId;
  if (!(await getGuestRoomUrl(roomId))) {
    return NextResponse.json({ url: null }, { status: 404 });
  }
  const url = await findIntercomForGuestRoom(roomId);
  return NextResponse.json({ url }, { headers: { 'Cache-Control': 'no-store' } });
}
