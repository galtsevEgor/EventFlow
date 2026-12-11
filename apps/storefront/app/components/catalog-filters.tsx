'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { AnimatePresence, LayoutGroup, motion, useIsPresent } from 'motion/react';
import { SPRING_TACTILE } from '@eventflow/ui/motion';
import { useReducedMotion } from './use-reduced-motion';

type City = { label: string; count: number; countLabel: string; selected: boolean; href: string };

export function CityPills({
  allHref,
  allSelected,
  cities,
}: {
  allHref: string;
  allSelected: boolean;
  cities: City[];
}) {
  const reduced = useReducedMotion();
  function highlight() {
    return (
      <motion.span
        className="city-pill-highlight"
        {...(!reduced && { layoutId: 'active-city-pill' })}
        transition={{ type: 'spring', ...SPRING_TACTILE }}
        aria-hidden="true"
      />
    );
  }
  return (
    <LayoutGroup id="catalog-cities">
      <nav className="city-pills" aria-label="Быстрый выбор города">
        <Link
          href={allHref}
          className={`city-pill${allSelected ? ' is-active' : ''}`}
          aria-current={allSelected ? 'true' : undefined}
        >
          {allSelected && highlight()}
          <span>Все</span>
        </Link>
        {cities.map((city) => (
          <Link
            key={city.label}
            href={city.href}
            className={`city-pill${city.selected ? ' is-active' : ''}`}
            aria-current={city.selected ? 'true' : undefined}
            aria-label={`${city.label}, ${city.countLabel}`}
          >
            {city.selected && highlight()}
            <span>{city.label}</span>
            <small aria-hidden="true">{city.count}</small>
          </Link>
        ))}
      </nav>
    </LayoutGroup>
  );
}

function FilterPanel({ id, children }: { id: string; children: ReactNode }) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  return (
    <motion.div
      id={id}
      className="catalog-filter-panel"
      initial={{ opacity: 0, scale: reduced ? 1 : 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: reduced ? 1 : 0.96 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      inert={!present}
    >
      <fieldset className="catalog-filter-fieldset" disabled={!present}>
        <legend className="sr-only">Дополнительные фильтры</legend>
        {children}
      </fieldset>
    </motion.div>
  );
}

export function FilterPopover({
  badgeCount,
  applied,
  children,
}: {
  badgeCount: number;
  applied: Record<string, string>;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const drawer = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();

  useEffect(() => {
    if (!open) return;
    function handlePointer(event: PointerEvent) {
      if (event.target instanceof Node && !drawer.current?.contains(event.target)) setOpen(false);
    }
    function handleKey(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      event.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    }
    document.addEventListener('pointerdown', handlePointer);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handlePointer);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  return (
    <div className="catalog-filter-drawer" ref={drawer}>
      <button
        className="catalog-filter-trigger"
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(!open)}
      >
        <SlidersHorizontal size={14} strokeWidth={2} aria-hidden="true" />
        Фильтры{badgeCount > 0 && <span>{badgeCount}</span>}
      </button>
      <AnimatePresence>
        {open && <FilterPanel id={panelId}>{children}</FilterPanel>}
      </AnimatePresence>
      {!open &&
        Object.entries(applied).map(
          ([key, value]) => value && <input key={key} type="hidden" name={key} value={value} />,
        )}
    </div>
  );
}
