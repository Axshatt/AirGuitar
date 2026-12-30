'use client';

import { useEffect, useRef, useState } from 'react';
import { useHandTracking } from '../lib/useHandTracking';
import { createGestureState, updateGestures } from '../lib/gestures';
import { createPluckState, findPlucks } from '../lib/strings';
import { burst, emitEmbers, updateParticles } from '../lib/particles';
import { PluckAudio, type Instrument } from '../lib/audio';
import { renderFrame } from '../lib/render';
import type { Hand, Particle, StringData } from '../lib/types';
import { GUITAR_CHORDS } from '../lib/chords';
import DottedWaves from './DottedWaves';
import ASCIIText from './ASCIIText';

export default function AirStrings() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { start, stop, detect } = useHandTracking();
  const audio = useRef<PluckAudio | null>(null);
  const hands = useRef<[Hand | null, Hand | null]>([null, null]);
  const strings = useRef<StringData[]>([]);
  const particles = useRef<Particle[]>([]);
  const gesture = useRef(createGestureState());
  const pluck = useRef(createPluckState());
  const skeletonRef = useRef(true);
  const running = useRef(false);
  const busy = useRef(false);
  const forceRedraw = useRef(true);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'tracking' | 'running' | 'error'>('idle');
  const [error, setError] = useState('');
  const [muted, setMuted] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(true);
  const [instrument, setInstrument] = useState<Instrument>('guitar');
  const [soundLoading, setSoundLoading] = useState(false);
  const [soundError, setSoundError] = useState('');

  useEffect(() => {
    audio.current = new PluckAudio();
    let request = 0, previousTime = performance.now();
    let viewWidth = window.innerWidth;
    let viewHeight = window.innerHeight;
    const measure = () => {
      const canvas = canvasRef.current;
      viewWidth = canvas ? canvas.clientWidth : window.innerWidth;
      viewHeight = canvas ? canvas.clientHeight : window.innerHeight;
      forceRedraw.current = true;
    };
    measure();
    window.addEventListener('resize', measure);
    const loop = (now: number) => {
      if (document.hidden) {
        previousTime = now;
        request = requestAnimationFrame(loop);
        return;
      }
      const canvas = canvasRef.current, video = videoRef.current;
      const dt = Math.min(0.05, (now - previousTime) / 1000);
      previousTime = now;
      if (canvas && video) {
        let detected = false;
        if (running.current) {
          try {
            const result = detect(video, viewWidth, viewHeight);
            if (result) {
              detected = true;
              hands.current = result;
              updateGestures(result, gesture.current, strings.current, viewWidth, viewHeight, now);
              for (const event of findPlucks(result, strings.current, pluck.current, viewWidth, viewHeight, now)) {
                event.string.pluckTime = now;
                event.string.pluckAt = event.along;
                event.string.amplitude = Math.min(48, 13 + event.speed / 55);
                burst(particles.current, event.point, viewWidth, viewHeight, event.speed);
                audio.current?.pluck(GUITAR_CHORDS[event.string.chordIndex], event.speed);
              }
            }
          } catch (cause) {
            running.current = false;
            stop(video);
            setError(cause instanceof Error ? cause.message : 'Hand tracking stopped unexpectedly.');
            setPhase('error');
          }
        }
        let vibrating = false;
        for (let i = 0; i < strings.current.length; i++) {
          const string = strings.current[i];
          if (now - string.pluckTime < 2100) {
            vibrating = true;
            emitEmbers(particles.current, string, now, dt);
          }
        }
        const hadParticles = particles.current.length > 0;
        if (hadParticles) updateParticles(particles.current, dt);
        const hasStrings = strings.current.length > 0;
        if (detected || forceRedraw.current || gesture.current.preview || hadParticles || vibrating || hasStrings) {
          renderFrame(canvas, hands.current, gesture.current.preview, strings.current, particles.current, skeletonRef.current, now, gesture.current.grabs, viewWidth, viewHeight);
          forceRedraw.current = false;
        }
      }
      request = requestAnimationFrame(loop);
    };
    request = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(request);
      window.removeEventListener('resize', measure);
      running.current = false;
      stop(videoRef.current);
      audio.current?.close();
      audio.current = null;
    };
  }, [detect, stop]);

  const begin = async () => {
    const video = videoRef.current;
    if (!video || busy.current) return;
    busy.current = true;
    setPhase('loading');
    setError('');
    try {
      // Audio is unlocked by this click, but sample downloads need not hold up the camera.
      void audio.current?.start().catch(cause => {
        setSoundError(cause instanceof Error ? cause.message : 'Could not load guitar sounds.');
      });
      await start(video, () => setPhase('tracking'));
      hands.current = [null, null];
      gesture.current = createGestureState();
      pluck.current = createPluckState();
      running.current = true;
      setPhase('running');
    } catch (cause) {
      stop(video);
      const name = cause instanceof DOMException ? cause.name : '';
      const message = name === 'NotAllowedError'
        ? 'Camera permission was denied. Allow the camera for this site and try again.'
        : name === 'NotFoundError'
        ? 'No camera was found. Connect a webcam and try again.'
        : cause instanceof Error ? cause.message : 'Camera could not start.';
      setError(message);
      setPhase('error');
    } finally {
      busy.current = false;
    }
  };

  const clear = () => {
    strings.current = [];
    particles.current = [];
    gesture.current = createGestureState();
    pluck.current = createPluckState();
    forceRedraw.current = true;
  };
  const toggleMute = () => { audio.current?.setMuted(!muted); setMuted(!muted); };
  const toggleSkeleton = () => { skeletonRef.current = !showSkeleton; setShowSkeleton(!showSkeleton); forceRedraw.current = true; };
  const chooseInstrument = async (next: Instrument) => {
    if (soundLoading || next === instrument) return;
    setSoundLoading(true);
    setSoundError('');
    try {
      await audio.current?.selectInstrument(next);
      setInstrument(next);
    } catch (cause) {
      setSoundError(cause instanceof Error ? cause.message : 'Could not load the selected sound.');
    } finally {
      setSoundLoading(false);
    }
  };

  return <main className="relative h-dvh w-screen overflow-hidden bg-[#0a0a0a] text-white">
    <video ref={videoRef} autoPlay muted playsInline aria-label="Mirrored live webcam" className={`absolute inset-0 h-full w-full scale-x-[-1] object-cover brightness-[.72] sepia-[.16] saturate-[.9] ${phase === 'running' || phase === 'tracking' ? 'opacity-100' : 'opacity-0'}`} />
    {phase === 'running' && <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(180deg,rgba(12,6,2,.34),transparent_25%,transparent_72%,rgba(12,6,2,.4))]" />}
    <canvas ref={canvasRef} className={`pointer-events-none absolute inset-0 h-full w-full ${phase === 'running' ? 'opacity-100' : 'opacity-0'}`} aria-label="Air strings and tracked hands" />

    {phase !== 'running' && phase !== 'tracking' && <section className="relative z-10 flex h-full w-full flex-col justify-between overflow-hidden bg-[#0a0a0a] px-6 py-7 sm:px-10 sm:py-9">
      <DottedWaves
        className="absolute inset-0 h-full w-full"
        colors={['#5227FF', '#B19EEF']}
        backgroundColor="#0a0a0a"
        pattern="noise"
        spacing={22}
        size={3.8}
        jump={2.6}
        speed={0.22}
        frequency={0.072}
        turbulence={0.28}
        drift={0.06}
        direction={18}
        shrink={0.94}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_62%_56%_at_50%_46%,rgba(10,10,10,0.78)_0%,rgba(10,10,10,0.44)_58%,rgba(10,10,10,0.12)_100%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#0a0a0a]/90 via-[#0a0a0a]/35 to-transparent"
      />

      <header className="relative z-10 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <span className="h-1.5 w-1.5 rounded-full bg-[#B19EEF] shadow-[0_0_12px_rgba(177,158,239,0.9)]" />
          <span className="font-mono text-[11px] font-medium uppercase tracking-[0.28em] text-white/80">Air Strings</span>
        </div>
      </header>

      <div className="relative z-10 mx-auto flex w-full max-w-4xl flex-col items-center text-center">
        <h1 className="sr-only">Air Strings — Play light</h1>
        <div className="relative w-full">
          <ASCIIText
            text="AIR STRINGS"
            className="h-[clamp(124px,20vw,220px)] w-full cursor-default"
            asciiFontSize={7}
            textScale={0.78}
            enableWaves={true}
            waveSpeed={1.65}
            waveFrequency={0.085}
            waveAmplitude={4.5}
            enableHover={true}
            mouseRadius={125}
            accentColor="#d8ceff"
          />
        </div>
        <h2 className="font-display mt-1 text-[clamp(2.25rem,5vw,3.9rem)] font-normal leading-none tracking-[-0.025em] text-white">
          Play <em className="italic text-[#d8ceff]">light.</em>
        </h2>
        <p className="mt-4 font-mono text-[11px] uppercase tracking-[0.32em] text-white/55">
          Pinch · Stretch · Strum
        </p>

        {error && (
          <p role="alert" className="mt-5 max-w-sm rounded-xl border border-red-400/25 bg-red-500/15 px-4 py-2.5 text-sm text-red-100 backdrop-blur-md">
            {error}
          </p>
        )}

        <div className="mt-9 flex flex-col items-center">
          <button
            onClick={begin}
            disabled={phase === 'loading'}
            className="group inline-flex items-center gap-2.5 rounded-full bg-white px-8 py-3.5 text-sm font-semibold tracking-[-0.01em] text-[#090909] shadow-[0_12px_40px_rgba(82,39,255,0.32)] transition duration-200 hover:bg-[#ebe6ff] hover:shadow-[0_14px_46px_rgba(177,158,239,0.42)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#B19EEF] disabled:cursor-wait disabled:opacity-65"
          >
            <span>{phase === 'loading' ? 'Loading…' : 'Start'}</span>
            {phase !== 'loading' && (
              <span aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5">→</span>
            )}
          </button>
        </div>
      </div>

      <footer className="relative z-10 mx-auto w-full max-w-xl">
        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 border-t border-white/10 pt-5 font-mono text-[10px] uppercase tracking-[0.22em] text-white/50">
          <span><span className="text-[#B19EEF]">01</span> Create</span>
          <span><span className="text-[#B19EEF]">02</span> Tune</span>
          <span><span className="text-[#B19EEF]">03</span> Strum</span>
          <span className="text-white/35">On-device</span>
        </div>
      </footer>
    </section>}

    {phase === 'tracking' && <div className="pointer-events-none absolute bottom-8 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-5 py-2 text-sm text-white backdrop-blur">Camera ready · loading hand tracking…</div>}

    {phase === 'running' && <>
      <div className="pointer-events-none absolute left-4 top-4 rounded-full bg-black/45 px-3 py-1.5 text-xs tracking-widest text-white/80 backdrop-blur">AIR STRINGS</div>
      <div className="absolute bottom-5 left-1/2 flex w-[min(96vw,680px)] -translate-x-1/2 flex-wrap justify-center gap-1 rounded-2xl border border-white/15 bg-black/55 p-2 text-sm backdrop-blur-md">
        <button onClick={() => chooseInstrument('guitar')} disabled={soundLoading} aria-pressed={instrument === 'guitar'} className={`rounded-full px-4 py-2 disabled:opacity-50 ${instrument === 'guitar' ? 'bg-white text-black' : 'hover:bg-white/15'}`}>Guitar</button>
        <button onClick={() => chooseInstrument('piano')} disabled={soundLoading} aria-pressed={instrument === 'piano'} className={`rounded-full px-4 py-2 disabled:opacity-50 ${instrument === 'piano' ? 'bg-white text-black' : 'hover:bg-white/15'}`}>{soundLoading ? 'Loading…' : 'Piano'}</button>
        <button onClick={clear} className="rounded-full px-4 py-2 hover:bg-white/15">Clear all</button>
        <button onClick={toggleMute} aria-pressed={muted} className="rounded-full px-4 py-2 hover:bg-white/15">{muted ? 'Unmute' : 'Mute'}</button>
        <button onClick={toggleSkeleton} aria-pressed={showSkeleton} className="rounded-full px-4 py-2 hover:bg-white/15">{showSkeleton ? 'Hide hands' : 'Show hands'}</button>
      </div>
      {soundError && <div role="alert" className="absolute bottom-40 left-1/2 w-[min(90vw,500px)] -translate-x-1/2 rounded-lg bg-red-900/80 px-4 py-2 text-center text-sm">{soundError}</div>}
      <div className="pointer-events-none absolute bottom-32 left-1/2 w-[min(90vw,490px)] -translate-x-1/2 rounded-full bg-black/35 px-4 py-2 text-center text-xs text-white/70 backdrop-blur sm:bottom-20">
        Pinch both hands to create · pinch a string end to resize · swipe to strum
      </div>
    </>}
  </main>;
}
