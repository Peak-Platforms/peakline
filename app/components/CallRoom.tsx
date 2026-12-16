'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyCall, DailyParticipant } from '@daily-co/daily-js';
import { useGuestIntercom } from './useGuestIntercom';

type Props = {
  /** Daily room URL to join. */
  roomUrl: string;
  /** Guest rooms (g-...): the room id, used to join the Director's intercom (IFB). */
  guestRoomId?: string;
  /** Called once, right after the connection to the room succeeds. */
  onJoined?: () => void;
  /** Called when the user leaves (or is removed from) the call. */
  onLeft?: () => void;
  /** Called if joining fails or the call hits a fatal error. */
  onError?: (message: string) => void;
  /** Label shown on the other person's tile. */
  remoteLabel?: string;
  /** Accent color for the primary highlights. */
  accent?: string;
  /** Professional's logo/photo, shown small in the bottom-right corner. */
  logoUrl?: string | null;
  /** Join with the camera off (audio only); the person can turn it on. */
  startVideoOff?: boolean;
  /** Show the Music Mode button (off for Director guest rooms). */
  allowMusicMode?: boolean;
  /** Director guest rooms: the producer can mute this person on air. */
  producerMute?: boolean;
  /** Show the Background button (blur or a picture behind you). Off for Director guest rooms for now. */
  allowBackgrounds?: boolean;
};

/* Backgrounds: Daily replaces or blurs what's behind the person, on their own device.
   Pictures live in /public/backgrounds. */
const BACKGROUNDS: { id: string; label: string; file?: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'blur', label: 'Blur' },
  { id: 'peak-navy', label: 'Peak Navy', file: '/backgrounds/peak-navy.jpg' },
  { id: 'warm-studio', label: 'Warm Studio', file: '/backgrounds/warm-studio.jpg' },
  { id: 'clean-light', label: 'Clean Light', file: '/backgrounds/clean-light.jpg' },
];
const BG_KEY = 'peaklink-background';

type TrackInfo = { track: MediaStreamTrack | null; on: boolean };

type Snapshot = {
  local: { video: TrackInfo; audio: MediaStreamTrack | null };
  remote: { present: boolean; video: TrackInfo; audio: MediaStreamTrack | null } | null;
};

const EMPTY: Snapshot = { local: { video: { track: null, on: false }, audio: null }, remote: null };

/* Messages the two sides send each other over Daily's app-message channel. */
type SyncMessage =
  | { type: 'peaklink-music'; on: boolean }
  | { type: 'peaklink-recording'; on: boolean }
  | { type: 'peaklink-onair-mute'; muted: boolean; target?: 'guest' | 'interviewer' };

function pickRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  // Prefer .m4a (AAC) — it opens almost anywhere. Older Chrome/Firefox fall back to .webm.
  const options = ['audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/aac', 'audio/webm;codecs=opus', 'audio/webm'];
  return options.find((m) => MediaRecorder.isTypeSupported?.(m)) || '';
}

function recordingFileName(ext: string): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Peak Link recording ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours()
  )}${pad(d.getMinutes())}.${ext}`;
}

function pickTrack(t: DailyParticipant['tracks']['video'] | undefined): TrackInfo {
  if (!t) return { track: null, on: false };
  const usable = t.state === 'playable' || t.state === 'interrupted';
  const track = usable ? t.persistentTrack ?? t.track ?? null : null;
  return { track, on: !!track };
}

function snapshot(call: DailyCall): Snapshot {
  const all = call.participants();
  const local = all.local;
  const remoteList = Object.values(all).filter((p) => !p.local);
  const r = remoteList[0];
  const la = local?.tracks?.audio;
  return {
    local: {
      video: pickTrack(local?.tracks?.video),
      audio: la?.persistentTrack ?? la?.track ?? null,
    },
    remote: r
      ? {
          present: true,
          video: pickTrack(r.tracks?.video),
          audio:
            r.tracks?.audio && (r.tracks.audio.state === 'playable' || r.tracks.audio.state === 'interrupted')
              ? r.tracks.audio.persistentTrack ?? r.tracks.audio.track ?? null
              : null,
        }
      : null,
  };
}

/* ───────── small pieces ───────── */

function VideoSurface({
  track,
  mirrorIfFront,
  fit,
}: {
  track: MediaStreamTrack | null;
  mirrorIfFront?: boolean;
  fit: 'contain' | 'cover';
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [mirror, setMirror] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (track) {
      el.srcObject = new MediaStream([track]);
      el.play().catch(() => {});
      if (mirrorIfFront) {
        // Rear ("environment") cameras should not be mirrored.
        const facing = track.getSettings?.().facingMode;
        setMirror(facing !== 'environment');
      }
    } else {
      el.srcObject = null;
    }
  }, [track, mirrorIfFront]);

  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      style={{
        width: '100%',
        height: '100%',
        objectFit: fit,
        background: '#000',
        display: 'block',
        transform: mirrorIfFront && mirror ? 'scaleX(-1)' : undefined,
      }}
    />
  );
}

function Placeholder({ text }: { text: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#1c2430',
        color: 'rgba(255,255,255,0.7)',
        fontSize: 14,
        textAlign: 'center',
        padding: 8,
      }}
    >
      {text}
    </div>
  );
}

const iconProps = {
  width: 22,
  height: 22,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

const MicIcon = () => (
  <svg {...iconProps}>
    <rect x="9" y="3" width="6" height="11" rx="3" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);
const MicOffIcon = () => (
  <svg {...iconProps}>
    <path d="M3 3l18 18" />
    <path d="M9 9v2a3 3 0 0 0 5 2.2M15 9.3V6a3 3 0 0 0-5.7-1.3" />
    <path d="M5 11a7 7 0 0 0 11.3 5.5M19 11a7 7 0 0 1-.6 2.8M12 18v3" />
  </svg>
);
const CamIcon = () => (
  <svg {...iconProps}>
    <rect x="2" y="6" width="13" height="12" rx="2" />
    <path d="M15 10l7-4v12l-7-4" />
  </svg>
);
const CamOffIcon = () => (
  <svg {...iconProps}>
    <path d="M3 3l18 18" />
    <path d="M7 6h6a2 2 0 0 1 2 2v3.5M15 14.5V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2" />
    <path d="M15 10l7-4v12l-4-2.3" />
  </svg>
);
const FlipIcon = () => (
  <svg {...iconProps}>
    <path d="M4 8V6a2 2 0 0 1 2-2h3l1.5 2H18a2 2 0 0 1 2 2v2" />
    <path d="M20 16v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2" />
    <path d="M9 12a3 3 0 0 1 5.2-2M15 12a3 3 0 0 1-5.2 2" />
    <path d="M14.5 8.5v2h-2M9.5 15.5v-2h2" />
  </svg>
);
const SwapIcon = () => (
  <svg {...iconProps}>
    <path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" />
  </svg>
);
const MusicIcon = () => (
  <svg {...iconProps}>
    <path d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="16" r="3" />
  </svg>
);
const RecordIcon = ({ on }: { on: boolean }) => (
  <svg {...iconProps}>
    {on ? (
      <rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none" />
    ) : (
      <circle cx="12" cy="12" r="6" fill="#e74c3c" stroke="none" />
    )}
  </svg>
);
const BackgroundIcon = () => (
  <svg {...iconProps}>
    <rect x="2" y="4" width="20" height="16" rx="2" />
    <path d="M2 16l5-5 4 4 3-3 8 8" />
    <circle cx="12" cy="10" r="2.5" />
  </svg>
);
const LeaveIcon = () => (
  <svg {...iconProps}>
    <path d="M3 14c5-5 13-5 18 0l-2.5 2.5-3-1.5v-2.5a11 11 0 0 0-7 0V15l-3 1.5L3 14z" />
  </svg>
);

function RoundButton({
  label,
  onClick,
  children,
  active = true,
  danger = false,
  highlight,
  disabled = false,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
  danger?: boolean;
  /** Solid background color, used to show a feature is switched on. */
  highlight?: string;
  disabled?: boolean;
}) {
  const bg = highlight || (danger ? '#c0392b' : active ? 'rgba(255,255,255,0.16)' : '#fff');
  const color = highlight || danger ? '#fff' : active ? '#fff' : '#161B22';
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      style={{
        width: 52,
        height: 52,
        padding: 0,
        margin: 0,
        borderRadius: '50%',
        border: 'none',
        background: bg,
        color,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.6 : 1,
        flex: '0 0 auto',
        outline: 'none',
      }}
    >
      {children}
    </button>
  );
}

/* ───────── main component ───────── */

export default function CallRoom({
  roomUrl,
  onJoined,
  onLeft,
  onError,
  remoteLabel = 'Other person',
  accent = '#F2A93B',
  logoUrl = null,
  startVideoOff = false,
  allowMusicMode = true,
  producerMute = false,
  allowBackgrounds = true,
  guestRoomId,
}: Props) {
  const callRef = useRef<DailyCall | null>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const cbRef = useRef({ onJoined, onLeft, onError });
  cbRef.current = { onJoined, onLeft, onError };

  const [connected, setConnected] = useState(false);
  const [snap, setSnap] = useState<Snapshot>(EMPTY);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [cameraCount, setCameraCount] = useState(0);
  const [isTouchDevice, setIsTouchDevice] = useState(false);
  useEffect(() => {
    setIsTouchDevice(/Android|iPhone|iPad|iPod|Silk|Kindle/i.test(navigator.userAgent) || navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  }, []);
  const [swapped, setSwapped] = useState(false); // false: other person big, you small
  const [notice, setNotice] = useState('');
  const [hint, setHint] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);
  const hintShown = useRef(false);

  /* Music Mode: speech filters off, call routed through Daily's server at
     256 kbps stereo. Both sides switch together via app messages. */
  const [musicOn, setMusicOn] = useState(false);
  const [musicBusy, setMusicBusy] = useState(false);
  const [headphonesHint, setHeadphonesHint] = useState(false);
  const musicOnRef = useRef(false);
  const musicTrackRef = useRef<MediaStreamTrack | null>(null);
  const micDeviceIdRef = useRef<string | undefined>(undefined);
  const musicQueue = useRef<Promise<void>>(Promise.resolve());

  /* Director "Mute on air": the producer can switch this person's mic off. */
  const [producerMuted, setProducerMuted] = useState(false);
  const producerMutedRef = useRef(false);
  // Guest rooms have two kinds of links: the guest's, and the interviewer's (?role=interviewer).
  // The producer mutes each one separately.
  const producerRole = useRef<'guest' | 'interviewer'>('guest');
  if (typeof window !== 'undefined') {
    try {
      producerRole.current =
        new URLSearchParams(window.location.search).get('role') === 'interviewer' ? 'interviewer' : 'guest';
    } catch {
      /* ignore */
    }
  }
  const applyProducerMute = useCallback((muted: boolean) => {
    if (producerMutedRef.current === muted) return;
    producerMutedRef.current = muted;
    setProducerMuted(muted);
    const call = callRef.current;
    if (call) call.setLocalAudio(!muted);
  }, []);

  /* IFB: the Director's intercom, joined automatically on guest links while it's running. */
  const ifb = useGuestIntercom({
    enabled: !!guestRoomId,
    roomId: guestRoomId || '',
    role: producerRole.current,
    connected,
    mainCallRef: callRef,
    producerMutedRef,
  });

  /* Background (blur or picture). Only shown where Daily says this browser can do it. */
  const canBackground = allowBackgrounds && !guestRoomId;
  const [bgSupported, setBgSupported] = useState(false);
  const [bgShow, setBgShow] = useState(false); // laptops/desktops: button always shown
  const [bgWhy, setBgWhy] = useState('');
  const [bgChoice, setBgChoice] = useState('none');
  const [bgOpen, setBgOpen] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);

  const applyBackground = useCallback(async (id: string) => {
    const call = callRef.current;
    if (!call) return;
    const choice = BACKGROUNDS.find((b) => b.id === id) || BACKGROUNDS[0];
    const processor: any =
      choice.id === 'blur'
        ? { type: 'background-blur', config: { strength: 0.6 } }
        : choice.file
          ? { type: 'background-image', config: { source: window.location.origin + choice.file } }
          : { type: 'none' };
    setBgBusy(true);
    try {
      await call.updateInputSettings({ video: { processor } });
      setBgChoice(choice.id);
      try {
        localStorage.setItem(BG_KEY, choice.id);
      } catch {
        /* private browsing */
      }
    } catch {
      setNotice("Couldn't change the background on this device.");
    } finally {
      setBgBusy(false);
    }
  }, []);

  /* Local audio recording (saved on this device only). */
  const [recording, setRecording] = useState(false);
  const [remoteRecording, setRemoteRecording] = useState(false);
  const recordingRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const recDestRef = useRef<MediaStreamAudioDestinationNode | null>(null);
  const recSourcesRef = useRef<Map<string, MediaStreamAudioSourceNode>>(new Map());
  // Director guest links (on-air guests) don't get a record button; the show is recorded from the Director.
  const canRecord = !guestRoomId && typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined';

  // Test aid: open the call link with ?debug=1 to see whether the call is
  // direct (peer-to-peer) or going through Daily's servers. Hidden otherwise.
  const [debugMode, setDebugMode] = useState(false);
  const [topology, setTopology] = useState('');
  useEffect(() => {
    try {
      setDebugMode(new URLSearchParams(window.location.search).get('debug') === '1');
    } catch {
      /* ignore */
    }
  }, []);

  const refresh = useCallback(() => {
    const call = callRef.current;
    if (!call) return;
    setSnap(snapshot(call));
    setMicOn(call.localAudio());
    setCamOn(call.localVideo());
  }, []);

  /* Turn Music Mode on or off on this side. When `broadcast` is true, the other
     person's screen follows. Calls are queued so quick taps can't overlap. */
  const applyMusic = useCallback(
    (on: boolean, broadcast: boolean) => {
      musicQueue.current = musicQueue.current.then(async () => {
        const call = callRef.current;
        if (!call) return;
        const send = () => {
          const msg: SyncMessage = { type: 'peaklink-music', on };
          call.sendAppMessage(msg, '*');
        };
        if (musicOnRef.current === on) {
          if (broadcast) send();
          return;
        }
        setMusicBusy(true);
        const micWasOn = call.localAudio();
        try {
          if (on) {
            const current = call.participants().local?.tracks?.audio?.persistentTrack;
            micDeviceIdRef.current = current?.getSettings?.().deviceId || undefined;
            const stream = await navigator.mediaDevices.getUserMedia({
              audio: {
                deviceId: micDeviceIdRef.current ? { exact: micDeviceIdRef.current } : undefined,
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
                channelCount: 2,
              },
            });
            const track = stream.getAudioTracks()[0];
            musicTrackRef.current = track;
            await call.setInputDevicesAsync({ audioSource: track });
            // Daily's 256 kbps stereo music audio only works when the call goes
            // through its server, so switch the route for this call.
            const res = await call.setNetworkTopology({ topology: 'sfu' });
            if (res?.error) console.warn('Music Mode: could not switch to server route:', res.error);
          } else {
            let deviceId = micDeviceIdRef.current;
            if (!deviceId) {
              const { devices } = await call.enumerateDevices();
              deviceId = devices.find((d) => d.kind === 'audioinput')?.deviceId;
            }
            await call.setInputDevicesAsync({ audioDeviceId: deviceId || null });
            musicTrackRef.current?.stop();
            musicTrackRef.current = null;
            // Back to a direct, end-to-end encrypted route for a 1:1 call.
            if (Object.keys(call.participants()).length <= 2) {
              const res = await call.setNetworkTopology({ topology: 'peer' });
              if (res?.error) console.warn('Music Mode: could not switch back to direct route:', res.error);
            }
          }
          call.setLocalAudio(micWasOn);
          musicOnRef.current = on;
          setMusicOn(on);
          setHeadphonesHint(on);
          if (broadcast) send();
        } catch {
          setNotice(
            on
              ? "Couldn't turn on Music Mode. Check microphone permissions and try again."
              : "Couldn't turn off Music Mode. Leave and rejoin to reset."
          );
        } finally {
          setMusicBusy(false);
          refresh();
        }
      });
    },
    [refresh]
  );

  /* Recording: feed every voice in the call into one mixed audio stream. */
  const connectRecSources = useCallback(() => {
    const ctx = audioCtxRef.current;
    const dest = recDestRef.current;
    const call = callRef.current;
    if (!ctx || !dest || !call) return;
    const tracks = Object.values(call.participants())
      .map((p) => p.tracks?.audio?.persistentTrack)
      .filter((t): t is MediaStreamTrack => !!t && t.readyState === 'live');
    const want = new Set(tracks.map((t) => t.id));
    recSourcesRef.current.forEach((node, id) => {
      if (!want.has(id)) {
        node.disconnect();
        recSourcesRef.current.delete(id);
      }
    });
    for (const t of tracks) {
      if (recSourcesRef.current.has(t.id)) continue;
      const node = ctx.createMediaStreamSource(new MediaStream([t]));
      node.connect(dest);
      recSourcesRef.current.set(t.id, node);
    }
  }, []);

  const stopRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec) return;
    recorderRef.current = null;
    recordingRef.current = false;
    setRecording(false);
    if (rec.state !== 'inactive') rec.stop(); // onstop saves the file
    try {
      const msg: SyncMessage = { type: 'peaklink-recording', on: false };
      callRef.current?.sendAppMessage(msg, '*');
    } catch {
      /* call already gone */
    }
  }, []);

  const startRecording = async () => {
    const call = callRef.current;
    if (!call || recordingRef.current) return;
    try {
      const Ctx: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      const ctx = new Ctx();
      await ctx.resume();
      const dest = ctx.createMediaStreamDestination();
      audioCtxRef.current = ctx;
      recDestRef.current = dest;
      connectRecSources();

      const mime = pickRecorderMime();
      const rec = new MediaRecorder(dest.stream, mime ? { mimeType: mime, audioBitsPerSecond: 128000 } : undefined);
      const chunks: Blob[] = [];
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        const type = rec.mimeType || mime || 'audio/webm';
        const blob = new Blob(chunks, { type });
        const ext = type.includes('mp4') || type.includes('aac') ? 'm4a' : 'webm';
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = recordingFileName(ext);
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        recSourcesRef.current.forEach((n) => n.disconnect());
        recSourcesRef.current.clear();
        ctx.close().catch(() => {});
        if (audioCtxRef.current === ctx) {
          audioCtxRef.current = null;
          recDestRef.current = null;
        }
      };
      rec.start(1000);
      recorderRef.current = rec;
      recordingRef.current = true;
      setRecording(true);
      const msg: SyncMessage = { type: 'peaklink-recording', on: true };
      call.sendAppMessage(msg, '*');
    } catch {
      setNotice("Couldn't start recording on this device.");
    }
  };

  /* Create the call object and join. Depends only on the room URL. */
  useEffect(() => {
    let cancelled = false;
    let call: DailyCall | null = null;

    (async () => {
      try {
        const Daily = (await import('@daily-co/daily-js')).default;
        if (cancelled) return;

        // Only one Daily instance may exist at a time (also guards React dev double-mount).
        const existing = guestRoomId ? null : Daily.getCallInstance();
        if (existing) await existing.destroy();
        if (cancelled) return;

        // 'music' only takes effect while the call goes through Daily's server
        // (Music Mode); normal 1:1 calls stay direct and unaffected.
        // Guest rooms may also join the Director's intercom, which needs a second call instance.
        const opts: any = {};
        if (allowMusicMode) opts.dailyConfig = { micAudioMode: 'music' };
        if (guestRoomId) opts.allowMultipleCallInstances = true;
        call = Daily.createCallObject(Object.keys(opts).length ? opts : undefined);
        callRef.current = call;
        const thisCall = call;

        const onChange = () => refresh();
        call.on('participant-joined', onChange);
        // Someone new joined: tell them what's already switched on.
        call.on('participant-joined', (e: any) => {
          const id = e?.participant?.session_id;
          if (!id) return;
          if (musicOnRef.current) thisCall.sendAppMessage({ type: 'peaklink-music', on: true }, id);
          if (recordingRef.current) thisCall.sendAppMessage({ type: 'peaklink-recording', on: true }, id);
        });
        call.on('participant-left', () => setRemoteRecording(false));
        call.on('app-message', (e: any) => {
          const data = e?.data as SyncMessage | undefined;
          if (data?.type === 'peaklink-music' && allowMusicMode) applyMusic(!!data.on, false);
          else if (data?.type === 'peaklink-recording') setRemoteRecording(!!data.on);
          else if (
            data?.type === 'peaklink-onair-mute' &&
            producerMute &&
            (data.target || 'guest') === producerRole.current
          )
            applyProducerMute(!!data.muted);
        });
        // The mute is also saved on the room, so it holds if the guest rejoins.
        if (producerMute) {
          call.on('meeting-session-state-updated', (e: any) => {
            const v = e?.meetingSessionState?.data?.[`onAirMuted_${producerRole.current}`];
            if (typeof v === 'boolean') applyProducerMute(v);
          });
        }
        call.on('participant-updated', onChange);
        // Phones only list all their cameras after camera permission is granted,
        // so re-count when our camera starts (guests start with it off). Links with
        // ?cam=back switch to the rear camera the first time the camera comes on.
        let wantBack = new URLSearchParams(window.location.search).get('cam') === 'back';
        call.on('track-started', async (e: any) => {
          if (!e?.participant?.local || e?.track?.kind !== 'video') return;
          try {
            const { devices } = await thisCall.enumerateDevices();
            if (!cancelled) setCameraCount(devices.filter((d) => d.kind === 'videoinput').length);
          } catch {
            /* ignore */
          }
          if (wantBack) {
            wantBack = false;
            const facing = (e.track as MediaStreamTrack).getSettings?.().facingMode;
            if (facing !== 'environment') {
              thisCall.cycleCamera({ preferDifferentFacingMode: true }).catch(() => {});
            }
          }
        });
        call.on('participant-left', onChange);
        call.on('joined-meeting', onChange);
        call.on('camera-error', () => {
          setNotice('Camera or microphone is blocked. Check your browser permissions, then rejoin.');
        });
        call.on('error', (e: any) => {
          cbRef.current.onError?.(e?.errorMsg || 'The call ended unexpectedly.');
        });
        call.on('left-meeting', () => {
          if (!cancelled) cbRef.current.onLeft?.();
        });

        // Named so the Director stream can tell the interviewer from the guest.
        const interviewer = !!guestRoomId && producerRole.current === 'interviewer';
        await call.join({ url: roomUrl, startVideoOff, ...(interviewer ? { userName: 'interviewer' } : {}) });
        if (cancelled) return;

        setConnected(true);
        refresh();
        cbRef.current.onJoined?.();

        if (producerMute) {
          try {
            const d: any = call.meetingSessionState()?.data;
            if (d?.[`onAirMuted_${producerRole.current}`] === true) applyProducerMute(true);
          } catch {
            /* ignore */
          }
        }

        // Background: only where this browser supports it (not phones), and restore the last choice.
        if (canBackground) {
          try {
            const info = Daily.supportedBrowser();
            const ok = !!info?.supportsVideoProcessing && !info?.mobile;
            if (!cancelled) {
              setBgSupported(ok);
              setBgShow(!info?.mobile);
              setBgWhy(
                `Backgrounds aren't available in this browser on this computer (${info?.name || 'browser'} ${
                  info?.version || ''
                }). They need graphics acceleration; try Chrome or Edge on a laptop or desktop with it turned on.`
              );
            }
            const saved = ok ? localStorage.getItem(BG_KEY) : null;
            if (saved && saved !== 'none' && BACKGROUNDS.some((b) => b.id === saved)) applyBackground(saved);
          } catch {
            /* button stays hidden */
          }
        }

        // Links made with "Start in Music Mode" carry ?music=1.
        try {
          if (allowMusicMode && new URLSearchParams(window.location.search).get('music') === '1') {
            applyMusic(true, true);
          }
        } catch {
          /* ignore */
        }

        try {
          const { devices } = await call.enumerateDevices();
          if (!cancelled) setCameraCount(devices.filter((d) => d.kind === 'videoinput').length);
        } catch {
          /* flip button just stays hidden */
        }
      } catch (err: any) {
        if (!cancelled) {
          cbRef.current.onError?.(
            typeof err?.errorMsg === 'string'
              ? err.errorMsg
              : "Couldn't connect. You can try again."
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      stopRecording(); // saves whatever was recorded
      const c = call;
      callRef.current = null;
      if (c) {
        c.leave().catch(() => {}).finally(() => c.destroy().catch(() => {}));
      }
      musicTrackRef.current?.stop();
      musicTrackRef.current = null;
      musicOnRef.current = false;
    };
  }, [roomUrl, refresh, allowMusicMode, producerMute, applyMusic, applyProducerMute, stopRecording, guestRoomId, canBackground, applyBackground]);

  /* Keep the recording mix up to date when either side's microphone changes. */
  const localAudioId = snap.local.audio?.id;
  const remoteAudioId = snap.remote?.audio?.id;
  useEffect(() => {
    if (recording) connectRecSources();
  }, [recording, localAudioId, remoteAudioId, connectRecSources]);

  /* The headphones reminder fades after a few seconds. */
  useEffect(() => {
    if (!headphonesHint) return;
    const t = setTimeout(() => setHeadphonesHint(false), 8000);
    return () => clearTimeout(t);
  }, [headphonesHint]);

  /* Remote audio. */
  const remoteAudio = snap.remote?.audio ?? null;
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    if (remoteAudio) {
      el.srcObject = new MediaStream([remoteAudio]);
      el.play().then(() => setSoundBlocked(false)).catch(() => setSoundBlocked(true));
    } else {
      el.srcObject = null;
    }
  }, [remoteAudio]);

  /* One-time hint when the other person first appears. */
  const remotePresent = !!snap.remote?.present;

  useEffect(() => {
    if (!debugMode || !connected) return;
    let stopped = false;
    const check = async () => {
      const call = callRef.current;
      if (!call) return;
      try {
        const res = await (call as any).getNetworkTopology();
        if (!stopped) setTopology(res?.topology || res?.error || 'unknown');
      } catch {
        if (!stopped) setTopology('unknown');
      }
    };
    check();
    const t = setInterval(check, 3000);
    return () => {
      stopped = true;
      clearInterval(t);
    };
  }, [debugMode, connected, remotePresent]);
  useEffect(() => {
    if (remotePresent && !hintShown.current) {
      hintShown.current = true;
      setHint(true);
      const t = setTimeout(() => setHint(false), 6000);
      return () => clearTimeout(t);
    }
  }, [remotePresent]);

  /* If the other person leaves, always show yourself full screen again. */
  useEffect(() => {
    if (!remotePresent) setSwapped(false);
  }, [remotePresent]);

  const toggleMic = () => {
    if (producerMutedRef.current) {
      setNotice('The producer has muted you on air. They will unmute you when it is your turn.');
      return;
    }
    callRef.current?.setLocalAudio(!callRef.current.localAudio());
  };
  const toggleCam = () => callRef.current?.setLocalVideo(!callRef.current.localVideo());
  const flipCamera = () =>
    callRef.current?.cycleCamera({ preferDifferentFacingMode: true }).catch(() => {});
  const leave = () => {
    stopRecording();
    callRef.current?.leave().catch(() => {});
  };
  const toggleMusic = () => {
    if (!musicBusy) applyMusic(!musicOnRef.current, true);
  };
  const toggleRecording = () => (recordingRef.current ? stopRecording() : startRecording());
  const enableSound = () => {
    audioRef.current?.play().then(() => setSoundBlocked(false)).catch(() => {});
  };

  /* Layout: one tile is big (fills the screen), the other is a small floating picture. */
  const localIsBig = !remotePresent || swapped;
  const bigStyle: React.CSSProperties = { position: 'absolute', inset: 0, zIndex: 1 };
  const smallStyle: React.CSSProperties = {
    position: 'absolute',
    top: 'max(12px, env(safe-area-inset-top))',
    right: 12,
    width: 'clamp(96px, 28vw, 150px)',
    aspectRatio: '3 / 4',
    zIndex: 3,
    borderRadius: 12,
    overflow: 'hidden',
    border: '2px solid rgba(255,255,255,0.85)',
    boxShadow: '0 4px 18px rgba(0,0,0,0.5)',
    cursor: 'pointer',
    background: '#000',
  };

  const localTile = (
    <div
      key="local"
      style={{ ...(localIsBig ? bigStyle : smallStyle), overflow: 'hidden', background: '#000' }}
    >
      {snap.local.video.on ? (
        <VideoSurface track={snap.local.video.track} mirrorIfFront fit={localIsBig ? 'contain' : 'cover'} />
      ) : (
        <Placeholder text="Your camera is off" />
      )}
      <Label text="You" />
    </div>
  );

  const remoteTile = snap.remote ? (
    <div
      key="remote"
      style={{ ...(localIsBig ? smallStyle : bigStyle), overflow: 'hidden', background: '#000' }}
    >
      {snap.remote.video.on ? (
        <VideoSurface track={snap.remote.video.track} fit={localIsBig ? 'cover' : 'contain'} />
      ) : (
        <Placeholder text={`${remoteLabel}'s camera is off`} />
      )}
      <Label text={remoteLabel} />
    </div>
  ) : null;

  // The small picture is the one you tap to swap.
  const onSmallTap = () => setSwapped((s) => !s);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        height: '100dvh',
        background: '#000',
        overflow: 'hidden',
        color: '#fff',
        fontFamily: "'DM Sans', system-ui, sans-serif",
        touchAction: 'manipulation',
      }}
    >
      {/* The tap-to-swap button below sits above both tiles. */}
      {localTile}
      {remoteTile}
      {remotePresent && (
        <button
          type="button"
          aria-label="Swap big and small views"
          onClick={onSmallTap}
          style={{
            position: 'absolute',
            top: 'max(12px, env(safe-area-inset-top))',
            right: 12,
            width: 'clamp(96px, 28vw, 150px)',
            aspectRatio: '3 / 4',
            zIndex: 4,
            background: 'transparent',
            border: 'none',
            padding: 0,
            margin: 0,
            cursor: 'pointer',
          }}
        />
      )}

      <audio ref={audioRef} autoPlay playsInline />

      {/* Status banners */}
      <div
        style={{
          position: 'absolute',
          top: 'max(12px, env(safe-area-inset-top))',
          left: 12,
          right: remotePresent ? 'calc(clamp(96px, 28vw, 150px) + 24px)' : 12,
          zIndex: 5,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
          pointerEvents: 'none',
        }}
      >
        {!connected && <Banner>Connecting…</Banner>}
        {connected && !remotePresent && <Banner>Waiting for the other person to join…</Banner>}
        {notice && <Banner warn>{notice}</Banner>}
        {(recording || remoteRecording) && (
          <Banner warn>
            ● {recording && remoteRecording
              ? 'You and the other person are recording audio'
              : recording
                ? 'Recording audio (saved to this device)'
                : 'The other person is recording audio'}
          </Banner>
        )}
        {producerMuted && <Banner warn>🔇 The producer has muted you on air</Banner>}
        {ifb.on && (
          <Banner>
            🎧 Director talkback on · wear earbuds
            {ifb.directorTalking ? ' · Director is talking to you' : ''}
          </Banner>
        )}
        {musicOn && <Banner>♪ Music Mode on · encrypted in transit</Banner>}
        {headphonesHint && <Banner>🎧 Use headphones in Music Mode to avoid echo</Banner>}
        {hint && <Banner>Tap the small picture to swap views</Banner>}
        {debugMode && connected && (
          <Banner>
            {topology === 'peer'
              ? 'Direct (peer-to-peer)'
              : topology === 'sfu'
                ? 'Via server (not peer-to-peer)'
                : 'Checking connection type…'}
          </Banner>
        )}
      </div>

      {soundBlocked && (
        <button
          type="button"
          onClick={enableSound}
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            zIndex: 6,
            width: 'auto',
            margin: 0,
            padding: '12px 22px',
            borderRadius: 24,
            border: 'none',
            background: accent,
            color: '#fff',
            fontSize: 15,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Tap to turn on sound
        </button>
      )}

      {/* Professional's logo, bottom right, just above the controls */}
      {logoUrl && (
        <img
          src={logoUrl}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            right: 12,
            bottom: 'calc(max(18px, env(safe-area-inset-bottom)) + 70px)',
            width: 48,
            height: 48,
            borderRadius: '50%',
            objectFit: 'cover',
            border: `2px solid ${accent}`,
            background: '#fff',
            opacity: 0.95,
            zIndex: 4,
            pointerEvents: 'none',
          }}
        />
      )}

      {ifb.message && (
        <button
          type="button"
          onClick={ifb.dismissMessage}
          style={{
            position: 'absolute',
            left: 12,
            right: 12,
            top: '30%',
            zIndex: 7,
            padding: '18px 16px',
            borderRadius: 14,
            border: '2px solid #F2A93B',
            background: 'rgba(20,20,20,0.92)',
            color: '#fff',
            fontSize: 22,
            fontWeight: 700,
            textAlign: 'center',
            cursor: 'pointer',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 600, color: '#F2A93B', marginBottom: 6 }}>
            MESSAGE FROM DIRECTOR · tap to close
          </div>
          {ifb.message}
        </button>
      )}

      {ifb.on && (
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            try {
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
            } catch {
              /* ignore */
            }
            ifb.startTalk();
          }}
          onPointerUp={ifb.stopTalk}
          onPointerCancel={ifb.stopTalk}
          onContextMenu={(e) => e.preventDefault()}
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: 'calc(140px + env(safe-area-inset-bottom))',
            zIndex: 6,
            padding: '14px 22px',
            borderRadius: 999,
            border: 'none',
            background: ifb.talking ? '#d93025' : 'rgba(255,255,255,0.18)',
            color: '#fff',
            fontSize: 16,
            fontWeight: 700,
            userSelect: 'none',
            WebkitUserSelect: 'none',
            touchAction: 'none',
            cursor: 'pointer',
          }}
        >
          {ifb.talking ? '🎙 Talking to Director (off air)…' : 'Hold to talk to Director'}
        </button>
      )}

      {bgOpen && (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            transform: 'translateX(-50%)',
            bottom: 'calc(max(18px, env(safe-area-inset-bottom)) + 76px)',
            zIndex: 6,
            width: 'min(520px, calc(100% - 24px))',
            padding: 12,
            borderRadius: 14,
            background: 'rgba(20,20,20,0.92)',
            boxShadow: '0 6px 24px rgba(0,0,0,0.5)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Background</span>
            <button
              type="button"
              onClick={() => setBgOpen(false)}
              style={{ width: 'auto', margin: 0, padding: '4px 10px', border: 'none', borderRadius: 8, background: 'rgba(255,255,255,0.14)', color: '#fff', fontSize: 13, cursor: 'pointer' }}
            >
              Done
            </button>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(88px, 1fr))', gap: 8 }}>
            {BACKGROUNDS.map((b) => {
              const on = bgChoice === b.id;
              return (
                <button
                  key={b.id}
                  type="button"
                  disabled={bgBusy}
                  onClick={() => applyBackground(b.id)}
                  style={{
                    width: '100%',
                    margin: 0,
                    padding: 0,
                    aspectRatio: '16 / 9',
                    borderRadius: 8,
                    border: on ? `3px solid ${accent}` : '2px solid rgba(255,255,255,0.25)',
                    background: b.file ? `center / cover no-repeat url(${b.file})` : '#2b3442',
                    color: '#fff',
                    fontSize: 12,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'center',
                    cursor: bgBusy ? 'default' : 'pointer',
                    overflow: 'hidden',
                  }}
                >
                  <span style={{ width: '100%', padding: '2px 0', background: 'rgba(0,0,0,0.55)' }}>{b.label}</span>
                </button>
              );
            })}
          </div>
          <div style={{ marginTop: 8, fontSize: 11, color: 'rgba(255,255,255,0.6)' }}>
            Only the other person sees it once your camera is on. Edges may shimmer; good light helps.
          </div>
        </div>
      )}

      {/* Controls */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 5,
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: 12,
          padding: '14px 12px max(18px, env(safe-area-inset-bottom))',
          background: 'linear-gradient(to top, rgba(0,0,0,0.65), rgba(0,0,0,0))',
        }}
      >
        <RoundButton
          label={producerMuted ? 'Muted by the producer' : micOn ? 'Mute microphone' : 'Unmute microphone'}
          onClick={toggleMic}
          active={micOn}
          disabled={producerMuted}
        >
          {micOn ? <MicIcon /> : <MicOffIcon />}
        </RoundButton>
        <RoundButton label={camOn ? 'Turn camera off' : 'Turn camera on'} onClick={toggleCam} active={camOn}>
          {camOn ? <CamIcon /> : <CamOffIcon />}
        </RoundButton>
        {(cameraCount > 1 || isTouchDevice) && (
          <RoundButton label="Flip camera" onClick={flipCamera}>
            <FlipIcon />
          </RoundButton>
        )}
        {remotePresent && (
          <RoundButton label="Swap big and small views" onClick={onSmallTap}>
            <SwapIcon />
          </RoundButton>
        )}
        {canBackground && bgShow && connected && (
          <RoundButton
            label="Choose background"
            onClick={() => (bgSupported ? setBgOpen((o) => !o) : setNotice(bgWhy))}
            highlight={bgChoice !== 'none' ? accent : undefined}
          >
            <BackgroundIcon />
          </RoundButton>
        )}
        {allowMusicMode && connected && (
          <RoundButton
            label={musicOn ? 'Turn Music Mode off' : 'Turn Music Mode on'}
            onClick={toggleMusic}
            highlight={musicOn ? accent : undefined}
            disabled={musicBusy}
          >
            <MusicIcon />
          </RoundButton>
        )}
        {canRecord && connected && (
          <RoundButton label={recording ? 'Stop recording and save' : 'Record audio'} onClick={toggleRecording}>
            <RecordIcon on={recording} />
          </RoundButton>
        )}
        <RoundButton label="Leave call" onClick={leave} danger>
          <LeaveIcon />
        </RoundButton>
      </div>
    </div>
  );
}

function Label({ text }: { text: string }) {
  return (
    <div
      style={{
        position: 'absolute',
        left: 8,
        bottom: 8,
        padding: '2px 8px',
        borderRadius: 10,
        background: 'rgba(0,0,0,0.55)',
        color: '#fff',
        fontSize: 12,
        pointerEvents: 'none',
      }}
    >
      {text}
    </div>
  );
}

function Banner({ children, warn = false }: { children: React.ReactNode; warn?: boolean }) {
  return (
    <div
      style={{
        alignSelf: 'flex-start',
        padding: '8px 12px',
        borderRadius: 10,
        background: warn ? 'rgba(192,57,43,0.92)' : 'rgba(0,0,0,0.6)',
        color: '#fff',
        fontSize: 13,
        lineHeight: 1.35,
      }}
    >
      {children}
    </div>
  );
}
