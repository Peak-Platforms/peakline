import {
  cleanSchool,
  dailyPost,
  isGroupRoom,
  json,
  parseGuestRoom,
  preflight,
  verifyStation,
} from '@/lib/director-guest';

export async function OPTIONS(req: Request) {
  return preflight(req);
}

// Director "Mute on air" / "Unmute on air" for one person in a guest room
// (the guest, or the interviewer who joined with the interviewer link).
// Tells the guest's call screen to switch their microphone off (or back on),
// so they are silent in the broadcast. The guest can't unmute themselves.
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const school = cleanSchool(body.school);
  if (!school) return json(req, { error: 'bad_station' }, 400);

  if (!(await verifyStation(school, String(body.password || '')))) {
    return json(req, { error: 'bad_login' }, 401);
  }

  if (!parseGuestRoom(body.room, school)) return json(req, { error: 'bad_room' }, 400);
  const room = String(body.room);
  const muted = body.muted === true;
  // Group room: mute one person, picked by their place in the call.
  if (isGroupRoom(room)) {
    const id = String(body.participant || '');
    if (!/^[a-zA-Z0-9-]{8,64}$/.test(id)) return json(req, { error: 'bad_person' }, 400);
    const sent = await dailyPost(`/rooms/${room}/send-app-message`, {
      data: { type: 'peaklink-onair-mute', muted },
      recipient: id,
    });
    if (!sent.ok) return json(req, { error: 'daily_error', message: 'Could not reach that person' }, 502);
    return json(req, { ok: true, muted });
  }

  // Which person in the guest room: the guest (default) or the interviewer.
  const target = body.target === 'interviewer' ? 'interviewer' : 'guest';

  // Save it on the room first, so a guest who rejoins gets the same state.
  // Best effort: the live message below is what acts right away.
  await dailyPost(`/rooms/${room}/set-session-data`, {
    data: { [`onAirMuted_${target}`]: muted },
    mergeStrategy: 'shallow-merge',
  }).catch(() => null);

  const res = await dailyPost(`/rooms/${room}/send-app-message`, {
    data: { type: 'peaklink-onair-mute', muted, target },
    recipient: '*',
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    // Daily answers 404 when nobody is in the room yet; the saved state covers that.
    if (res.status === 404) return json(req, { ok: true, muted, target, guestPresent: false });
    console.error('Daily send-app-message failed:', res.status, JSON.stringify(err));
    return json(req, { error: 'daily_error', message: err.info || 'Could not reach the guest' }, 502);
  }

  return json(req, { ok: true, muted, target, guestPresent: true });
}
