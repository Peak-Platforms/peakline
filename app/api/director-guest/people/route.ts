import {
  cleanSchool,
  dailyGet,
  isGroupRoom,
  json,
  parseGuestRoom,
  preflight,
  verifyStation,
} from '@/lib/director-guest';

export async function OPTIONS(req: Request) {
  return preflight(req);
}

// Director panel: who is in the group room right now.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const school = cleanSchool(body.school);
  if (!school) return json(req, { error: 'bad_station' }, 400);

  if (!(await verifyStation(school, String(body.password || '')))) {
    return json(req, { error: 'bad_login' }, 401);
  }

  const room = String(body.room);
  if (!parseGuestRoom(body.room, school) || !isGroupRoom(room)) return json(req, { error: 'bad_room' }, 400);

  const res = await dailyGet(`/rooms/${room}/presence`);
  if (res.status === 404) return json(req, { error: 'room_gone' }, 404);
  if (!res.ok) return json(req, { error: 'daily_error' }, 502);
  const data = ((await res.json().catch(() => ({}))).data || []) as any[];

  return json(req, { people: data.map((p) => ({ id: p.id, name: p.userName || 'Guest' })) });
}
