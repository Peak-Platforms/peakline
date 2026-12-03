'use client';

/* Camera-operator intercom (talkback). Audio only, never broadcast.
   The operator hears the Director, can hold a button to talk back,
   and sees text messages the Director sends from the MSG bar. */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import Daily, { DailyCall } from '@daily-co/daily-js';

type Phase = 'loading' | 'setup' | 'joining' | 'in' | 'error' | 'left';

type IcMessage =
  | { type: 'ic-target'; target: string }
  | { type: 'ic-talk'; on: boolean }
  | { type: 'ic-msg'; to: string; text: string };

const DIRECTOR_NAME = 'DIRECTOR';
const NAMES = ['CAM 1', 'CAM 2', 'CAM 3', 'CAM 4', 'CAM 5', 'CAM 6'];

// "CAM 1" -> "cam1", to match the Director's MSG target list.
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export default function IntercomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const [phase, setPhase] = useState<Phase>('loading');
  const [error, setError] = useState('');
  const [roomUrl, setRoomUrl] = useState<string | null>(null);
  const [name, setName] = useState('CAM 1');
  const [custom, setCustom] = useState('');

  const callRef = useRef<DailyCall | null>(null);
  const mySessionRef = useRef<string>('');
  const myNameRef = useRef<string>('');
  const targetRef = useRef<string>('all');
  const audioBox = useRef<HTMLDivElement | null>(null);
  const chimeCtx = useRef<AudioContext | null>(null);

  /* Short two-note chime for incoming messages (plays in their earbuds, never on air). */
  const chime = useCallback(() => {
    const ctx = chimeCtx.current;
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const t0 = ctx.currentTime;
      [880, 1320].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const start = t0 + i * 0.18;
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(0.35, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.35);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.4);
      });
    } catch {
      /* ignore */
    }
  }, []);

  const [talking, setTalking] = useState(false);
  const [directorHere, setDirectorHere] = useState(false);
  const [directorTalking, setDirectorTalking] = useState(false);
  const [toMe, setToMe] = useState(true);
  const [message, setMessage] = useState<{ text: string; at: string } | null>(null);

  useEffect(() => {
    fetch(`/api/intercom-info/${roomId}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.message || 'This intercom link is not working.');
        setRoomUrl(j.url);
        try {
          const saved = localStorage.getItem('ic-name');
          if (saved) {
            if (NAMES.includes(saved)) setName(saved);
            else {
              setName('custom');
              setCustom(saved);
            }
          }
        } catch {
          /* ignore */
        }
        setPhase('setup');
      })
      .catch((e) => {
        setError(e.message);
        setPhase('error');
      });
  }, [roomId]);

  /* Play only the Director's voice, and only when they're talking to everyone or to me. */
  const syncAudio = useCallback(() => {
    const call = callRef.current;
    const box = audioBox.current;
    if (!call || !box) return;
    const ps = Object.values(call.participants()).filter((p) => !p.local);
    const director = ps.find((p) => (p.user_name || '').toUpperCase() === DIRECTOR_NAME);
    setDirectorHere(!!director);
    const target = targetRef.current;
    const forMe = target === 'all' || target === mySessionRef.current;
    setToMe(forMe);

    let el = box.querySelector('audio') as HTMLAudioElement | null;
    const track = director?.tracks?.audio?.persistentTrack || null;
    if (!track) {
      if (el) el.srcObject = null;
      return;
    }
    if (!el) {
      el = document.createElement('audio');
      el.autoplay = true;
      box.appendChild(el);
    }
    const cur = el.srcObject as MediaStream | null;
    if (!cur || cur.getAudioTracks()[0]?.id !== track.id) {
      el.srcObject = new MediaStream([track]);
      el.play().catch(() => {});
    }
    el.muted = !forMe;
  }, []);

  const join = async () => {
    if (!roomUrl) return;
    const finalName = (name === 'custom' ? custom.trim() : name).slice(0, 24) || 'OPERATOR';
    myNameRef.current = finalName;
    try {
      localStorage.setItem('ic-name', finalName);
    } catch {
      /* ignore */
    }
    setPhase('joining');
    try {
      // Create the chime's audio context during the tap so the browser allows it to play later.
      const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
      if (AC && !chimeCtx.current) chimeCtx.current = new AC();
      chimeCtx.current?.resume().catch(() => {});
    } catch {
      /* ignore */
    }
    try {
      const call = Daily.createCallObject({ audioSource: true, videoSource: false });
      callRef.current = call;
      const update = () => syncAudio();
      ['participant-joined', 'participant-updated', 'participant-left', 'track-started', 'track-stopped'].forEach(
        (ev) => call.on(ev as any, update)
      );
      call.on('app-message', (e: any) => {
        const d = e?.data as IcMessage | undefined;
        if (!d) return;
        if (d.type === 'ic-target') {
          targetRef.current = d.target || 'all';
          syncAudio();
        } else if (d.type === 'ic-talk') {
          setDirectorTalking(!!d.on);
        } else if (d.type === 'ic-msg') {
          const to = slug(d.to || 'all');
          if (to === 'all' || to === slug(myNameRef.current)) {
            setMessage({
              text: String(d.text || '').slice(0, 200),
              at: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
            });
            chime();
            try {
              navigator.vibrate?.([120, 60, 120]);
            } catch {
              /* ignore */
            }
          }
        }
      });
      call.on('left-meeting', () => setPhase('left'));
      call.on('error', (e: any) => {
        setError(e?.errorMsg || 'The intercom disconnected.');
        setPhase('error');
      });
      await call.join({ url: roomUrl, userName: finalName, startVideoOff: true, startAudioOff: true });
      mySessionRef.current = call.participants().local?.session_id || '';
      setPhase('in');
      syncAudio();
      // Keep the phone screen on so the audio doesn't stop.
      try {
        await (navigator as any).wakeLock?.request('screen');
      } catch {
        /* ignore */
      }
    } catch (e: any) {
      setError(e?.message || 'Could not join the intercom. Check microphone permission.');
      setPhase('error');
    }
  };

  const setTalk = (on: boolean) => {
    const call = callRef.current;
    if (!call) return;
    call.setLocalAudio(on);
    setTalking(on);
  };

  useEffect(() => {
    return () => {
      const c = callRef.current;
      callRef.current = null;
      if (c) c.leave().catch(() => {}).finally(() => c.destroy().catch(() => {}));
    };
  }, []);

  const page: React.CSSProperties = {
    minHeight: '100dvh',
    background: '#0b0d10',
    color: '#e8e8e8',
    fontFamily: 'system-ui, sans-serif',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '24px 16px',
    gap: 18,
    textAlign: 'center',
  };
  const big: React.CSSProperties = {
    fontSize: 18,
    padding: '12px 18px',
    borderRadius: 10,
    border: '1px solid #333',
    background: '#161a1f',
    color: '#e8e8e8',
    width: '100%',
    maxWidth: 340,
  };

  if (phase === 'loading') return <div style={page}>Loading…</div>;
  if (phase === 'error')
    return (
      <div style={page}>
        <h2 style={{ margin: 0 }}>Intercom</h2>
        <p>{error}</p>
      </div>
    );
  if (phase === 'left')
    return (
      <div style={page}>
        <h2 style={{ margin: 0 }}>You left the intercom</h2>
        <button style={{ ...big, background: '#2a7de1', border: 0 }} onClick={() => location.reload()}>
          Rejoin
        </button>
      </div>
    );

  if (phase === 'setup' || phase === 'joining')
    return (
      <div style={page}>
        <h2 style={{ margin: 0 }}>Director intercom</h2>
        <p style={{ margin: 0, color: '#9aa', maxWidth: 340 }}>
          Private talkback from the Director. Nothing said here goes on air. Wear earbuds.
        </p>
        <label style={{ width: '100%', maxWidth: 340, textAlign: 'left', color: '#9aa' }}>Your position</label>
        <select style={big} value={name} onChange={(e) => setName(e.target.value)}>
          {NAMES.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
          <option value="custom">Other…</option>
        </select>
        {name === 'custom' && (
          <input
            style={big}
            placeholder="Your name or position"
            value={custom}
            maxLength={24}
            onChange={(e) => setCustom(e.target.value)}
          />
        )}
        <button
          style={{ ...big, background: '#2a7de1', border: 0, fontWeight: 600 }}
          onClick={join}
          disabled={phase === 'joining'}
        >
          {phase === 'joining' ? 'Joining…' : 'Join intercom'}
        </button>
      </div>
    );

  // In the intercom
  const status = !directorHere
    ? 'Waiting for the Director…'
    : directorTalking
      ? toMe
        ? '🔊 Director is talking to you'
        : 'Director is talking to another operator'
      : 'Director connected';

  return (
    <div style={page}>
      <div ref={audioBox} style={{ display: 'none' }} />
      <div style={{ fontSize: 13, color: '#9aa', letterSpacing: '.1em' }}>INTERCOM · {myNameRef.current}</div>
      <div
        style={{
          ...big,
          fontSize: 20,
          fontWeight: 600,
          background: directorTalking && toMe ? '#14532d' : '#161a1f',
          borderColor: directorTalking && toMe ? '#22c55e' : '#333',
        }}
      >
        {status}
      </div>

      {message && (
        <div style={{ ...big, background: '#3b2a06', borderColor: '#d97706', fontSize: 24, fontWeight: 700 }}>
          {message.text}
          <div style={{ fontSize: 12, fontWeight: 400, color: '#d6b36a', marginTop: 6 }}>
            from Director · {message.at}{' '}
            <button
              onClick={() => setMessage(null)}
              style={{ marginLeft: 8, background: 'none', border: '1px solid #d6b36a', color: '#d6b36a', borderRadius: 6 }}
            >
              OK
            </button>
          </div>
        </div>
      )}

      <button
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
          setTalk(true);
        }}
        onPointerUp={() => setTalk(false)}
        onPointerCancel={() => setTalk(false)}
        onContextMenu={(e) => e.preventDefault()}
        style={{
          width: 200,
          height: 200,
          borderRadius: '50%',
          border: 0,
          marginTop: 10,
          fontSize: 20,
          fontWeight: 700,
          color: '#fff',
          background: talking ? '#dc2626' : '#2a2f36',
          boxShadow: talking ? '0 0 30px rgba(220,38,38,.6)' : 'none',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >
        {talking ? 'TALKING' : 'HOLD TO TALK'}
      </button>
      <div style={{ fontSize: 13, color: '#778' }}>Only the Director hears you.</div>

      <button
        onClick={() => callRef.current?.leave()}
        style={{ marginTop: 'auto', background: 'none', border: '1px solid #555', color: '#aaa', borderRadius: 8, padding: '8px 14px' }}
      >
        Leave intercom
      </button>
    </div>
  );
}
