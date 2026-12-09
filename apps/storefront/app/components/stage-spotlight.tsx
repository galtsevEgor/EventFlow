'use client';

import { useEffect, useRef } from 'react';
import type { SpotlightMood } from '../demo/data';

const MOOD_COLORS: Record<SpotlightMood, [number, number, number]> = {
  amber: [245, 166, 35],
  crimson: [255, 90, 60],
  emerald: [34, 211, 165],
  gold: [255, 204, 102],
};

export function StageSpotlight({ initialMood = 'amber' }: { initialMood?: SpotlightMood }) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const targetRgb = [...MOOD_COLORS[initialMood]] as [number, number, number];
    const currentRgb = [...MOOD_COLORS[initialMood]] as [number, number, number];
    let pointerX = 68;
    let pointerY = 24;
    let currentX = pointerX;
    let currentY = pointerY;
    let frame = 0;

    const applyVars = () => {
      layer.style.setProperty('--spot-r', String(Math.round(currentRgb[0])));
      layer.style.setProperty('--spot-g', String(Math.round(currentRgb[1])));
      layer.style.setProperty('--spot-b', String(Math.round(currentRgb[2])));
      layer.style.setProperty('--spot-x', `${currentX.toFixed(2)}%`);
      layer.style.setProperty('--spot-y', `${currentY.toFixed(2)}%`);
    };

    const tick = () => {
      frame = 0;
      let moving = false;
      for (let i = 0; i < 3; i++) {
        const diff = targetRgb[i]! - currentRgb[i]!;
        if (Math.abs(diff) > 0.4) {
          currentRgb[i]! += diff * 0.08;
          moving = true;
        } else {
          currentRgb[i] = targetRgb[i]!;
        }
      }
      if (Math.abs(pointerX - currentX) > 0.08 || Math.abs(pointerY - currentY) > 0.08) {
        currentX += (pointerX - currentX) * 0.06;
        currentY += (pointerY - currentY) * 0.06;
        moving = true;
      }
      applyVars();
      if (moving && !reduced) {
        frame = requestAnimationFrame(tick);
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(tick);
    };

    const onMood = (event: Event) => {
      const mood = (event as CustomEvent<SpotlightMood>).detail;
      const next = MOOD_COLORS[mood] ?? MOOD_COLORS.amber;
      targetRgb[0] = next[0];
      targetRgb[1] = next[1];
      targetRgb[2] = next[2];
      if (reduced) {
        currentRgb[0] = next[0];
        currentRgb[1] = next[1];
        currentRgb[2] = next[2];
        applyVars();
      } else {
        schedule();
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (reduced || event.pointerType !== 'mouse' || window.scrollY > 700) return;
      pointerX = 54 + (event.clientX / Math.max(1, window.innerWidth)) * 24;
      pointerY = 14 + (event.clientY / Math.max(1, window.innerHeight)) * 20;
      schedule();
    };

    applyVars();
    window.addEventListener('ef:spotlight-mood', onMood);
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('ef:spotlight-mood', onMood);
      window.removeEventListener('pointermove', onPointerMove);
    };
  }, [initialMood]);

  return <div ref={layerRef} className="stage-spotlight-layer" aria-hidden="true" />;
}
