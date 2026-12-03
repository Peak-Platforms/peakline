import {
  cleanSchool,
  dailyDelete,
  json,
  parseIntercomRoom,
  preflight,
  verifyStation,
} from '@/lib/director-guest';

export async function OPTIONS(req: Request) {
  return preflight(req);
}

// Director "End intercom": deletes the room so the operator link stops working.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const school = cleanSchool(body.school);
  if (!school) return json(req, { error: 'bad_station' }, 400);

  if (!(await verifyStation(school, String(body.password || '')))) {
    return json(req, { error: 'bad_login' }, 401);
  }
  if (!parseIntercomRoom(body.room, school)) return json(req, { error: 'bad_room' }, 400);

  await dailyDelete(`/rooms/${String(body.room)}`).catch(() => {});
  return json(req, { ok: true });
}
