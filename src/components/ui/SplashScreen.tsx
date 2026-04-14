import { useState, useEffect } from 'react';
import type { AudioControls } from '../../hooks/useAudio';

interface SplashScreenProps {
  onComplete: () => void;
  audio?: AudioControls;
}

const LOADING_STEPS = [
  '3D Engine',
  'Photorealistic Tiles',
  'Flight Data',
  'Satellite Orbits',
  'Seismic Feed',
  'CCTV Network',
  'Shaders',
  'Drone Systems',
];

export default function SplashScreen({ onComplete, audio }: SplashScreenProps) {
  const [progress, setProgress] = useState(0);
  const [ready, setReady] = useState(false);

  // Animate progress through loading steps
  useEffect(() => {
    if (progress >= LOADING_STEPS.length) {
      setReady(true);
      return;
    }
    const delay = 200 + Math.random() * 250;
    const timer = setTimeout(() => setProgress((p) => p + 1), delay);
    return () => clearTimeout(timer);
  }, [progress]);

  // Play ready sound
  useEffect(() => {
    if (ready) audio?.play('bootReady');
  }, [ready, audio]);

  // Enter on click/key
  useEffect(() => {
    if (!ready) return;
    const handler = () => onComplete();
    window.addEventListener('keydown', handler);
    window.addEventListener('click', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      window.removeEventListener('click', handler);
    };
  }, [ready, onComplete]);

  const pct = Math.round((progress / LOADING_STEPS.length) * 100);

  return (
    <div className="fixed inset-0 bg-wv-black z-[100] flex items-center justify-center">
      <div className="w-full max-w-sm px-8 text-center">
        {/* Brand */}
        <h1 className="text-2xl font-semibold text-wv-text tracking-tight mb-1">
          Saturnus
        </h1>
        <p className="text-xs text-wv-muted mb-8">
          Mona Lisa Software
        </p>

        {/* Progress bar */}
        <div className="w-full h-1 rounded-full bg-white/10 mb-3 overflow-hidden">
          <div
            className="h-full rounded-full bg-wv-cyan transition-all duration-300 ease-out"
            style={{ width: `${pct}%` }}
          />
        </div>

        {/* Current step */}
        <p className="text-[11px] text-wv-muted h-4">
          {progress < LOADING_STEPS.length
            ? `Loading ${LOADING_STEPS[progress]}…`
            : ''}
        </p>

        {/* Enter prompt */}
        {ready && (
          <button
            onClick={onComplete}
            className="mt-6 px-6 py-2 rounded-md text-sm font-medium
                       text-wv-cyan border border-wv-cyan/30 hover:bg-wv-cyan/10
                       transition-colors cursor-pointer"
          >
            Enter
          </button>
        )}
      </div>
    </div>
  );
}
