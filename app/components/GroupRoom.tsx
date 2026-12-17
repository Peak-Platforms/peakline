'use client';

// Director group room: up to five guests and a host who all see and hear each other.
// The whole room is streamed to the station as one picture. Separate guest rooms use CallRoom.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyCall, DailyParticipant } from '@daily-co/daily-js';

type Props = {
  roomUrl: string;
  accent: string;
  onJoined?: () => void;
  onLeft?: () => void;
  onError?: (message: string) => void;
};

function trackOf(p: DailyParticipant, kind: 'audio' | 'video'): MediaStreamTrack | null {
  const t = p.tracks?.[kind];
  if (!t || (t.state !== 'playable' && t.state !== 'interrupted')) return null;
  return t.persistentTrack ?? t.track ?? null;
}

function Media({ kind, track, mirror }: { kind: 'audio' | 'video'; track: MediaStreamTrack; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = new MediaStream([track]);
    el.play().catch(() => {});
  }, [track]);
  if (kind === 'audio') return <audio ref={ref} autoPlay />;
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      style={{ width: '100%', height: '100%', objectFit: 'contain', transform: mirror ? 'scaleX(-1)' : undefined }}
    />
  );
}

export default function GroupRoom({ roomUrl, accent, onJoined, onLeft, onError }: Props) {
  const callRef = useRef<DailyCall | null>(null);
  const cbRef = useRef({ onJoined, onLeft, onError });
  cbRef.current = { onJoined, onLeft, onError };

  const [name, setName] = useState('');
  const [entered, setEntered] = useState(false);
  const [people, setPeople] = useState<DailyParticipant[]>([]);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [producerMuted, setProducerMuted] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    try {
      const host = new URLSearchParams(window.location.search).get('role') === 'host';
      setName(localStorage.getItem('peaklink-group-name') || (host ? 'Host' : ''));
    } catch {
      /* ignore */
    }
  }, []);

  const refresh = useCallback(() => {
    const call = callRef.current;
    if (!call) return;
    setPeople(Object.values(call.participants()));
    setMic(call.localAudio());
    setCam(call.localVideo());
  }, []);

  useEffect(() => {
    if (!entered) return;
    let cancelled = false;
    let call: DailyCall | null = null;

    (async () => {
      try {
        const Daily = (await import('@daily-co/daily-js')).default;
        if (cancelled) return;
        const existing = Daily.getCallInstance();
        if (existing) await existing.destroy();
        call = Daily.createCallObject();
        callRef.current = call;
        ['participant-joined', 'participant-updated', 'participant-left', 'joined-meeting'].forEach((ev) =>
          call!.on(ev as any, refresh)
        );
        call.on('app-message', (e: any) => {
          if (e?.data?.type !== 'peaklink-onair-mute') return;
          setProducerMuted(!!e.data.muted);
          callRef.current?.setLocalAudio(!e.data.muted);
        });
        call.on('camera-error', () => setNotice('Camera or microphone is blocked. Check permissions, then rejoin.'));
        call.on('error', (e: any) => cbRef.current.onError?.(e?.errorMsg || 'The call ended unexpectedly.'));
        call.on('left-meeting', () => {
          if (!cancelled) cbRef.current.onLeft?.();
        });
        await call.join({ url: roomUrl, userName: name.trim().slice(0, 30) });
        if (cancelled) return;
        refresh();
        cbRef.current.onJoined?.();
      } catch (err: any) {
        if (!cancelled) cbRef.current.onError?.(err?.errorMsg || "Couldn't connect. You can try again.");
      }
    })();

    return () => {
      cancelled = true;
      const c = call;
      callRef.current = null;
      if (c) c.leave().catch(() => {}).finally(() => c.destroy().catch(() => {}));
    };
    // The name is fixed once the person is in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entered, roomUrl, refresh]);

  const button = (bg: string): React.CSSProperties => ({
    background: bg,
    color: '#fff',
    border: 'none',
    borderRadius: 8,
    padding: '12px 20px',
    fontSize: 15,
    fontWeight: 600,
    cursor: 'pointer',
  });

  if (!entered) {
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          try {
            localStorage.setItem('peaklink-group-name', name.trim());
          } catch {
            /* private browsing */
          }
          setEntered(true);
        }}
        style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 }}
      >
        <label htmlFor="who" style={{ fontSize: 16, color: '#333' }}>Your name</label>
        <input
          id="who"
          value={name}
          maxLength={30}
          onChange={(e) => setName(e.target.value)}
          style={{ fontSize: 16, padding: '10px 12px', borderRadius: 8, border: '1px solid #c9ced6', width: 240 }}
        />
        <button type="submit" style={button(accent)}>Join the group</button>
        <p style={{ fontSize: 12, color: '#8a94a3', maxWidth: 260, textAlign: 'center' }}>
          Please wear headphones or earbuds so nobody hears an echo.
        </p>
      </form>
    );
  }

  const cols = people.length <= 1 ? 1 : people.length <= 4 ? 2 : 3;

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#0f141b', color: '#fff', display: 'flex', flexDirection: 'column' }}>
      {(producerMuted || notice) && (
        <div style={{ padding: 8, textAlign: 'center', background: '#b45309', fontSize: 14 }}>
          {notice || 'The producer has muted your microphone.'}
        </div>
      )}
      <div style={{ flex: 1, minHeight: 0, display: 'grid', gap: 4, padding: 4, gridTemplateColumns: `repeat(${cols}, 1fr)`, gridAutoRows: '1fr' }}>
        {people.map((p) => {
          const video = trackOf(p, 'video');
          const audio = p.local ? null : trackOf(p, 'audio');
          return (
            <div key={p.session_id} style={{ position: 'relative', minHeight: 0, background: '#1c2430', borderRadius: 8, overflow: 'hidden' }}>
              {video && <Media kind="video" track={video} mirror={p.local} />}
              {audio && <Media kind="audio" track={audio} />}
              <span style={{ position: 'absolute', left: 6, bottom: 4, fontSize: 13, background: 'rgba(0,0,0,0.55)', borderRadius: 4, padding: '2px 6px' }}>
                {p.local ? 'You' : p.user_name || 'Guest'}
              </span>
            </div>
          );
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', gap: 10, padding: 12, flexWrap: 'wrap' }}>
        <button
          disabled={producerMuted}
          onClick={() => {
            callRef.current?.setLocalAudio(!mic);
            setMic(!mic);
          }}
          style={{ ...button(mic ? '#333c48' : '#c0392b'), opacity: producerMuted ? 0.5 : 1 }}
        >
          {mic ? 'Mic on' : 'Mic off'}
        </button>
        <button
          onClick={() => {
            callRef.current?.setLocalVideo(!cam);
            setCam(!cam);
          }}
          style={button(cam ? '#333c48' : '#c0392b')}
        >
          {cam ? 'Camera on' : 'Camera off'}
        </button>
        <button onClick={() => callRef.current?.leave()} style={button('#c0392b')}>Leave</button>
      </div>
    </div>
  );
}
