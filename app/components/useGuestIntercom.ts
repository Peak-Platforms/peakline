'use client';

// IFB for on-air guests and interviewers.
// While the Director's intercom is running, the guest call page also joins that
// private room (audio only, never streamed). The guest hears the Director in their
// earbuds, can hold a button to talk back, and sees the Director's MSG texts.
// Holding the talk button closes their on-air mic, so talkback never airs.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DailyCall } from '@daily-co/daily-js';

const DIRECTOR_NAME = 'DIRECTOR';
const POLL_MS = 15000;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

type Args = {
  enabled: boolean;
  roomId: string;
  role: 'guest' | 'interviewer';
  connected: boolean;
  mainCallRef: React.MutableRefObject<DailyCall | null>;
  producerMutedRef: React.MutableRefObject<boolean>;
};

export function useGuestIntercom({ enabled, roomId, role, connected, mainCallRef, producerMutedRef }: Args) {
  const icRef = useRef<DailyCall | null>(null);
  const icUrlRef = useRef<string | null>(null);
  const busy = useRef(false);
  const mySession = useRef('');
  const target = useRef('all');
  const audioEl = useRef<HTMLAudioElement | null>(null);
  const cloneRef = useRef<MediaStreamTrack | null>(null);
  const mainWasOn = useRef(false);
  const talkingRef = useRef(false);
  const chimeCtx = useRef<AudioContext | null>(null);
  const myName = `${role}:${roomId}`;

  const [on, setOn] = useState(false);
  const [directorHere, setDirectorHere] = useState(false);
  const [directorTalking, setDirectorTalking] = useState(false);
  const [toMe, setToMe] = useState(true);
  const [talking, setTalking] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  // Browsers only allow sound after a tap, so prepare the chime on the first tap.
  useEffect(() => {
    if (!enabled) return;
    const prep = () => {
      try {
        const AC = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (AC && !chimeCtx.current) chimeCtx.current = new AC();
        chimeCtx.current?.resume().catch(() => {});
      } catch {
        /* ignore */
      }
    };
    document.addEventListener('pointerdown', prep);
    return () => document.removeEventListener('pointerdown', prep);
  }, [enabled]);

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

  /* Play only the Director's voice, and only when talking to everyone or to me. */
  const syncAudio = useCallback(() => {
    const ic = icRef.current;
    if (!ic) return;
    const director = Object.values(ic.participants()).find(
      (p) => !p.local && (p.user_name || '').toUpperCase() === DIRECTOR_NAME
    );
    setDirectorHere(!!director);
    const forMe = target.current === 'all' || target.current === mySession.current;
    setToMe(forMe);
    const track = director?.tracks?.audio?.persistentTrack || null;
    if (!audioEl.current) {
      audioEl.current = document.createElement('audio');
      audioEl.current.autoplay = true;
      audioEl.current.style.display = 'none';
      document.body.appendChild(audioEl.current);
    }
    const el = audioEl.current;
    if (!track) {
      el.srcObject = null;
      return;
    }
    const cur = el.srcObject as MediaStream | null;
    if (!cur || cur.getAudioTracks()[0]?.id !== track.id) {
      el.srcObject = new MediaStream([track]);
      el.play().catch(() => {});
    }
    el.muted = !forMe;
  }, []);

  const leaveIc = useCallback(async () => {
    const ic = icRef.current;
    icRef.current = null;
    icUrlRef.current = null;
    setOn(false);
    setDirectorHere(false);
    setDirectorTalking(false);
    if (talkingRef.current) {
      talkingRef.current = false;
      setTalking(false);
      if (mainWasOn.current && !producerMutedRef.current) mainCallRef.current?.setLocalAudio(true);
    }
    cloneRef.current?.stop();
    cloneRef.current = null;
    if (audioEl.current) audioEl.current.srcObject = null;
    if (ic) {
      try {
        await ic.leave();
      } catch {
        /* ignore */
      }
      try {
        await ic.destroy();
      } catch {
        /* ignore */
      }
    }
  }, [mainCallRef, producerMutedRef]);

  const joinIc = useCallback(
    async (url: string) => {
      const Daily = (await import('@daily-co/daily-js')).default;
      const ic = Daily.createCallObject({
        allowMultipleCallInstances: true,
        audioSource: false, // the mic is handed over only while the talk button is held
        videoSource: false,
      } as any);
      icRef.current = ic;
      icUrlRef.current = url;
      ['participant-joined', 'participant-updated', 'participant-left', 'track-started', 'track-stopped'].forEach(
        (ev) => ic.on(ev as any, syncAudio)
      );
      ic.on('app-message', (e: any) => {
        const d = e?.data;
        if (!d) return;
        if (d.type === 'ic-target') {
          target.current = d.target || 'all';
          syncAudio();
        } else if (d.type === 'ic-talk') {
          setDirectorTalking(!!d.on);
        } else if (d.type === 'ic-msg') {
          const to = slug(String(d.to || 'all'));
          if (to === 'all' || to === slug(myName)) {
            setMessage(String(d.text || '').slice(0, 200));
            chime();
            try {
              navigator.vibrate?.([120, 60, 120]);
            } catch {
              /* ignore */
            }
          }
        }
      });
      ic.on('left-meeting', () => {
        if (icRef.current === ic) leaveIc();
      });
      await ic.join({ url, userName: myName, startVideoOff: true, startAudioOff: true });
      mySession.current = ic.participants().local?.session_id || '';
      setOn(true);
      syncAudio();
    },
    [syncAudio, chime, leaveIc, myName]
  );

  // Check every few seconds whether the Director's intercom is running.
  useEffect(() => {
    if (!enabled || !connected) return;
    let stop = false;
    const check = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        const r = await fetch(`/api/guest-intercom/${roomId}`, { cache: 'no-store' });
        const j = await r.json().catch(() => ({}));
        const url: string | null = r.ok ? j.url || null : null;
        if (stop) return;
        if (url !== icUrlRef.current) {
          if (icRef.current) await leaveIc();
          if (url && !stop) await joinIc(url);
        }
      } catch {
        /* try again next time */
      } finally {
        busy.current = false;
      }
    };
    check();
    const t = setInterval(check, POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
      leaveIc();
      audioEl.current?.remove();
      audioEl.current = null;
    };
  }, [enabled, connected, roomId, joinIc, leaveIc]);

  /* Hold to talk: borrow the call's mic, and close it on air while talking. */
  const startTalk = useCallback(async () => {
    const ic = icRef.current;
    const main = mainCallRef.current;
    if (!ic || talkingRef.current) return;
    talkingRef.current = true;
    setTalking(true);
    try {
      let src = main?.participants().local?.tracks?.audio?.persistentTrack || null;
      if (!src || src.readyState === 'ended') {
        const s = await navigator.mediaDevices.getUserMedia({ audio: true });
        src = s.getAudioTracks()[0];
      }
      const clone = src.clone();
      clone.enabled = true;
      mainWasOn.current = !!main?.localAudio();
      if (mainWasOn.current) main?.setLocalAudio(false);
      await ic.setInputDevicesAsync({ audioSource: clone });
      cloneRef.current?.stop();
      cloneRef.current = clone;
      if (!talkingRef.current) {
        // Let go before the mic was ready.
        ic.setLocalAudio(false);
        if (mainWasOn.current && !producerMutedRef.current) main?.setLocalAudio(true);
        return;
      }
      ic.setLocalAudio(true);
    } catch {
      talkingRef.current = false;
      setTalking(false);
      if (mainWasOn.current && !producerMutedRef.current) main?.setLocalAudio(true);
    }
  }, [mainCallRef, producerMutedRef]);

  const stopTalk = useCallback(() => {
    if (!talkingRef.current) return;
    talkingRef.current = false;
    setTalking(false);
    try {
      icRef.current?.setLocalAudio(false);
    } catch {
      /* ignore */
    }
    if (mainWasOn.current && !producerMutedRef.current) mainCallRef.current?.setLocalAudio(true);
  }, [mainCallRef, producerMutedRef]);

  return {
    on,
    directorHere,
    directorTalking: directorTalking && toMe,
    talking,
    message,
    dismissMessage: () => setMessage(null),
    startTalk,
    stopTalk,
  };
}
