'use client';

import type { ReactNode } from 'react';
import { MotionConfig, motion, useScroll } from 'motion/react';
import { QueryProvider } from '../booking/client';

export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  return (
    <motion.div
      className="ef-scroll-progress"
      style={{ scaleX: scrollYProgress }}
      aria-hidden="true"
    />
  );
}

export function SmoothScrollProvider({ children }: { children: ReactNode }) {
  return (
    <QueryProvider>
      <MotionConfig reducedMotion="user">
        <ScrollProgressBar />
        {children}
      </MotionConfig>
    </QueryProvider>
  );
}
