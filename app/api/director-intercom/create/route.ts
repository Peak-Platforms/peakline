import {
  GUEST_BASE_URL,
  INTERCOM_HOURS,
  INTERCOM_ROOM_PREFIX,
  cleanSchool,
  dailyPost,
  json,
  preflight,
  verifyStation,
} from '@/lib/director-guest';

export async function OPTIONS(req: Request) {
  return preflight(req);
}

// Director "Start intercom": makes a private audio room for the director and the
// camera operators. It is never live-streamed, so nothing said here reaches the air.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const school = cleanSchool(body.school);
  if (!school) return json(req, { error: 'bad_station' }, 400);

  if (!(await verifyStation(school, String(body.password || '')))) {
    return json(req, { error: 'bad_login' }, 401);
  }

  const suffix = Math.random().toString(36).slice(2, 12).padEnd(8, '0');
  const roomName = `${INTERCOM_ROOM_PREFIX}${school}-${suffix}`;

  const res = await dailyPost('/rooms', {
    name: roomName,
    properties: {
      exp: Math.round(Date.now() / 1000) + INTERCOM_HOURS * 60 * 60,
      eject_at_room_exp: true,
      max_participants: 12,
      enable_recording: false,
      start_video_off: true,
    },
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    console.error('Daily create intercom room failed:', res.status, JSON.stringify(err));
    return json(req, { error: 'daily_error', message: err.info || 'Could not create the intercom' }, 502);
  }
  const room = await res.json().catch(() => ({}));

  return json(req, {
    room: roomName,
    dailyUrl: room.url,
    operatorUrl: `${GUEST_BASE_URL}/intercom/${roomName}`,
    expiresInHours: INTERCOM_HOURS,
  });
}
