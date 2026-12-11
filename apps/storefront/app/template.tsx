'use client';

import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { useReducedMotion } from './components/use-reduced-motion';

export default function Template({ children }: { children: ReactNode }) {
  const reducedMotion = useReducedMotion();
  return (
    <motion.div
      className="storefront-template"
      initial={reducedMotion ? false : { opacity: 0.6, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: 'easeOut' }}
    >
      {children}
    </motion.div>
  );
}
