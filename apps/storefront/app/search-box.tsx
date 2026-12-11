'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MapPin } from 'lucide-react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import type { Schemas } from '@eventflow/api-client';
import { useReducedMotion } from './components/use-reduced-motion';

const SUGGESTIONS_DEBOUNCE_MS = 220;

type Suggestion = Schemas['SearchSuggestions']['suggestions'][number];

function Suggestions({
  id,
  suggestions,
  active,
  pending,
  choose,
}: {
  id: string;
  suggestions: Suggestion[];
  active: number;
  pending: boolean;
  choose: (suggestion: Suggestion) => void;
}) {
  const present = useIsPresent();
  const reduced = useReducedMotion();
  return (
    <motion.ul
      id={id + '-options'}
      role="listbox"
      aria-label="Подсказки мероприятий"
      aria-busy={pending}
      className="search-suggestions"
      initial={{ opacity: 0, y: reduced ? 0 : -4 }}
      animate={{ opacity: pending ? 0.82 : 1, y: 0 }}
      exit={{ opacity: 0, y: reduced ? 0 : -4 }}
      transition={{ duration: 0.15 }}
      inert={!present}
    >
      {suggestions.map((suggestion, index) => (
        <li
          key={suggestion.id}
          id={id + '-option-' + index}
          role="option"
          aria-selected={active === index}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(suggestion)}
        >
          <span>{suggestion.title}</span>
          <small>
            <MapPin size={12} strokeWidth={2} aria-hidden="true" />
            {suggestion.city}
          </small>
        </li>
      ))}
    </motion.ul>
  );
}

export function SearchBox({ initialValue }: { initialValue: string }) {
  const [query, setQuery] = useState(initialValue);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [resolvedQuery, setResolvedQuery] = useState('');
  const [active, setActive] = useState(-1),
    [open, setOpen] = useState(false);
  const dismissed = useRef(true),
    inputRef = useRef<HTMLInputElement>(null),
    id = useId(),
    router = useRouter();

  useEffect(() => {
    function onGlobalKey(event: KeyboardEvent) {
      if (
        (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) ||
        (event.key === '/' &&
          !(
            event.target instanceof Element &&
            event.target.closest('input,select,textarea,[contenteditable]')
          ))
      ) {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, []);

  useEffect(() => {
    if (query.trim().length < 2) return;
    const controller = new AbortController();
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          '/api/v1/search/suggest?' + new URLSearchParams({ q: query }),
          {
            signal: controller.signal,
            cache: 'no-store',
          },
        );
        if (!response.ok) throw new Error('Suggestions unavailable');
        const data: Schemas['SearchSuggestions'] = await response.json();
        if (current) {
          setResolvedQuery(query);
          setSuggestions(data.suggestions);
          setActive(-1);
          setOpen(!dismissed.current && data.suggestions.length > 0);
        }
      } catch {
        if (current) {
          setResolvedQuery(query);
          setSuggestions([]);
          setOpen(false);
        }
      }
    }, SUGGESTIONS_DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);
  const choose = (suggestion: Suggestion) => {
    dismissed.current = true;
    setOpen(false);
    router.push('/events/' + suggestion.id);
  };
  return (
    <div className="search-box">
      <label className="sr-only" htmlFor={id}>
        Название или описание
      </label>
      <input
        ref={inputRef}
        id={id}
        name="q"
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? id + '-options' : undefined}
        aria-activedescendant={open && active >= 0 ? id + '-option-' + active : undefined}
        autoComplete="off"
        maxLength={160}
        placeholder="Что ищем?"
        value={query}
        onChange={(event) => {
          dismissed.current = false;
          setActive(-1);
          if (event.target.value.trim().length < 2) setOpen(false);
          setQuery(event.target.value);
        }}
        onFocus={() => {
          dismissed.current = false;
          if (query.trim().length >= 2 && suggestions.length) setOpen(true);
        }}
        onBlur={() => {
          dismissed.current = true;
          setOpen(false);
        }}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') {
            event.preventDefault();
            dismissed.current = true;
            setOpen(false);
            setActive(-1);
          }
          if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault();
            setActive((value) => {
              const direction = event.key === 'ArrowDown' ? 1 : -1;
              if (value < 0) return direction === 1 ? 0 : suggestions.length - 1;
              return (value + direction + suggestions.length) % suggestions.length;
            });
          }
          if (open && event.key === 'Enter' && active >= 0) {
            event.preventDefault();
            choose(suggestions[active]!);
          }
        }}
      />
      <AnimatePresence>
        {open && (
          <Suggestions
            id={id}
            suggestions={suggestions}
            active={active}
            pending={resolvedQuery !== query}
            choose={choose}
          />
        )}
      </AnimatePresence>
      <span className="sr-only" aria-live="polite">
        {open ? 'Подсказок: ' + suggestions.length : ''}
      </span>
    </div>
  );
}
