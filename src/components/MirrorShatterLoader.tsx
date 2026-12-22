import { useEffect, useRef, useState } from 'react';
import { PkBrandLogo } from './PkAiLogo.tsx';

export type MirrorLoaderPhase = 'loading' | 'exit';

interface MirrorShatterLoaderProps {
  active: boolean;
  label: string;
  onSwitchContent: () => void;
  onComplete: () => void;
}

/**
 * Compact page-transition loader with a small, clean PK logo and orange orbit ring.
 * Mirror glass cover, cracks, and shard effects have been removed.
 */
export function MirrorShatterLoader({
  active,
  label,
  onSwitchContent,
  onComplete,
}: MirrorShatterLoaderProps) {
  const [phase, setPhase] = useState<MirrorLoaderPhase>('loading');
  const [progress, setProgress] = useState(0);
  const onSwitchRef = useRef(onSwitchContent);
  const onCompleteRef = useRef(onComplete);

  onSwitchRef.current = onSwitchContent;
  onCompleteRef.current = onComplete;

  useEffect(() => {
    if (!active) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      onSwitchRef.current();
      const quickTimer = window.setTimeout(() => {
        onCompleteRef.current();
      }, 100);
      return () => window.clearTimeout(quickTimer);
    }

    setPhase('loading');
    setProgress(15);

    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const pct = Math.min(100, Math.round((elapsed / 360) * 100));
      setProgress(pct);
      if (elapsed < 360) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);

    const switchTimer = window.setTimeout(() => {
      setProgress(100);
      setPhase('exit');
      onSwitchRef.current();
    }, 360);

    const doneTimer = window.setTimeout(() => {
      onCompleteRef.current();
    }, 560);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(switchTimer);
      window.clearTimeout(doneTimer);
    };
  }, [active]);

  if (!active) return null;

  const isExiting = phase === 'exit';

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Loading ${label}`}
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-[#050806]/82 backdrop-blur-sm transition-opacity duration-200 ${
        isExiting ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      <div className="flex flex-col items-center gap-2.5 px-6 text-center">
        <div className="relative flex h-14 w-14 items-center justify-center">
          <div
            aria-hidden="true"
            className="animate-orange-orbit pointer-events-none absolute inset-0 rounded-full border-2 border-[#FF7A00]/20 border-t-[#FF7A00] border-r-[#FF9E3D]"
          />
          <PkBrandLogo
            className="h-8 w-8 rounded-lg border border-[#00FF66]/80 shadow-[0_0_12px_rgba(0,255,102,0.3)]"
            svgClassName="h-6 w-6"
          />
        </div>

        <div className="space-y-0.5">
          <p className="font-display text-xs font-bold tracking-wide text-white">
            {label}
          </p>
          <p className="font-mono-tabular text-[10px] font-semibold text-[#FF7A00]">
            {String(progress).padStart(2, '0')}%
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * Compact boot/session loader with a small normal PK logo and orange orbit ring.
 */
export function MirrorBootLoader() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#050806] text-[#F2F7F4]">
      <div className="relative flex h-14 w-14 items-center justify-center">
        <div className="animate-orange-orbit absolute inset-0 rounded-full border-2 border-[#FF7A00]/20 border-t-[#FF7A00] border-r-[#FF9E3D]" />
        <PkBrandLogo
          className="h-8 w-8 rounded-lg border border-[#00FF66]/80 shadow-[0_0_12px_rgba(0,255,102,0.3)]"
          svgClassName="h-6 w-6"
        />
      </div>
      <div className="space-y-0.5 text-center">
        <p className="font-display text-xs font-bold text-white">Opening PK All...</p>
        <p className="font-mono-tabular text-[10px] font-semibold text-[#FF7A00]">
          Securing your session
        </p>
      </div>
    </div>
  );
}
