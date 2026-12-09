'use client';
import { useEffect, useRef, useState } from 'react';
import { List, Map as MapIcon, Maximize2, Minus, Plus } from 'lucide-react';
import { attachAsync } from './lifecycle.js';
import { canSelect, categoryColor, describeSeat } from './presentation.js';
import type { MapRenderer } from './renderer.js';
import type { VenueMapViewProps } from './types.js';

const PAGE_SIZE = 50;
const toolbarStyle = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' as const };

export function VenueMapView(props: VenueMapViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<MapRenderer | undefined>(undefined);
  const latest = useRef(props);
  latest.current = props;
  const [fallback, setFallback] = useState(false);
  const [ready, setReady] = useState(false);
  const [showList, setShowList] = useState(false);
  const [tooltip, setTooltip] = useState('');
  const [page, setPage] = useState(0);
  useEffect(() => {
    const element = host.current;
    if (!element || fallback) return;
    const detach = attachAsync(
      async (signal) => {
        const module = await import('./renderer.js');
        if (signal.aborted) throw new Error('Unmounted');
        return module.createRenderer(
          element,
          latest.current,
          setTooltip,
          () => setFallback(true),
          signal,
        );
      },
      (value) => {
        renderer.current = value;
        value.update(latest.current);
        setReady(true);
      },
      () => {
        renderer.current = undefined;
        setFallback(true);
      },
    );
    return () => {
      detach();
      renderer.current = undefined;
    };
  }, [fallback]);
  useEffect(() => {
    renderer.current?.update(props);
  }, [
    props.map,
    props.seats,
    props.selectedIds,
    props.disabledIds,
    props.disabled,
    props.edit,
    props.tool,
    props.onSelect,
    props.onMove,
    props.onBoxSelect,
    props.currency,
  ]);
  const ids = new Set(props.map.seats.map((seat) => seat.seatId));
  const seats = props.seats.filter((seat) => ids.has(seat.seatId));
  const categories = [
    ...new Map(
      seats.map((seat) => [seat.categoryId, { id: seat.categoryId, name: seat.categoryName }]),
    ).values(),
  ];
  const pageCount = Math.max(1, Math.ceil(seats.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const listVisible = fallback || showList;
  return (
    <section
      aria-label={props.edit ? 'Редактор плана зала' : 'Выбор мест в зале'}
      style={{ minWidth: 0, width: '100%' }}
    >
      <div className="ef-map-toolbar">
        <div className="ef-map-modes" role="group" aria-label="Представление зала">
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-pressed={!listVisible}
            disabled={fallback}
            onClick={() => setShowList(false)}
          >
            <MapIcon size={15} strokeWidth={1.9} aria-hidden="true" />
            План зала
          </button>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-pressed={listVisible}
            onClick={() => setShowList(true)}
          >
            <List size={15} strokeWidth={1.9} aria-hidden="true" />
            Список мест
          </button>
        </div>
        <div style={toolbarStyle}>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-label="Увеличить план"
            disabled={fallback || !ready || showList}
            onClick={() => renderer.current?.zoom(1.25)}
          >
            <Plus size={15} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            aria-label="Уменьшить план"
            disabled={fallback || !ready || showList}
            onClick={() => renderer.current?.zoom(0.8)}
          >
            <Minus size={15} strokeWidth={2} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ef-button ef-button--secondary"
            disabled={fallback || !ready || showList}
            onClick={() => renderer.current?.fit()}
          >
            <Maximize2 size={14} strokeWidth={1.9} aria-hidden="true" />
            Показать весь зал
          </button>
        </div>
      </div>
      {fallback && <p role="status">Графический план недоступен. Выберите места в списке.</p>}
      {!fallback && !ready && <p role="status">Загрузка плана…</p>}
      <div
        ref={host}
        className="venue-map-canvas"
        aria-label="План зала. Для выбора с клавиатуры откройте список мест."
        style={{
          height: 'var(--ef-venue-map-height, clamp(280px, 55vh, 580px))',
          width: '100%',
          display: listVisible ? 'none' : 'block',
          touchAction: 'none',
          overflow: 'hidden',
          background: '#08080e',
          border: '1px solid var(--ef-border, rgba(255, 255, 255, 0.1))',
          borderRadius: 12,
          marginTop: 10,
        }}
      />
      {!listVisible && (
        <p className="ef-map-hint" data-seat-preview={tooltip ? '' : undefined}>
          {tooltip ||
            'Нажмите на место, чтобы выбрать его. Масштаб меняется колесом мыши или жестом двумя пальцами.'}
        </p>
      )}
      {listVisible && (
        <div aria-label="Доступные места" style={{ marginTop: 12 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))',
              gap: 8,
            }}
          >
            {seats.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map((seat) => (
              <button
                key={seat.seatId}
                type="button"
                className="ef-button ef-button--secondary ef-seat-choice"
                aria-pressed={props.selectedIds.includes(seat.seatId)}
                disabled={!canSelect(seat, props)}
                onClick={(event) =>
                  props.onSelect(
                    seat.seatId,
                    props.edit ? event.shiftKey || event.ctrlKey || event.metaKey : true,
                  )
                }
              >
                {describeSeat(seat, props.currency)}
              </button>
            ))}
          </div>
          {pageCount > 1 && (
            <nav aria-label="Страницы мест" style={{ ...toolbarStyle, marginTop: 12 }}>
              <button
                type="button"
                className="ef-button ef-button--secondary"
                disabled={currentPage === 0}
                onClick={() => setPage(currentPage - 1)}
              >
                Предыдущие места
              </button>
              <span>
                Страница {currentPage + 1} из {pageCount}
              </span>
              <button
                type="button"
                className="ef-button ef-button--secondary"
                disabled={currentPage + 1 >= pageCount}
                onClick={() => setPage(currentPage + 1)}
              >
                Следующие места
              </button>
            </nav>
          )}
        </div>
      )}
      <ul
        aria-label="Легенда плана"
        style={{
          display: 'flex',
          gap: '8px 14px',
          flexWrap: 'wrap',
          listStyle: 'none',
          padding: 0,
          margin: '12px 0 0',
          fontSize: 13,
          color: 'var(--ef-muted, #a19bb0)',
        }}
      >
        {categories.map((category) => (
          <li
            key={category.id}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                display: 'inline-block',
                width: 10,
                height: 10,
                borderRadius: 3,
                background: `#${categoryColor(category.id).toString(16).padStart(6, '0')}`,
              }}
            />
            {category.name}
          </li>
        ))}
        <li style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 10,
              height: 10,
              borderRadius: 3,
              border: '2px solid #fff6e5',
              background: 'rgba(245, 166, 35, 0.35)',
            }}
          />
          Выбрано
        </li>
        <li style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 10,
              height: 10,
              borderRadius: 3,
              background: '#92400e',
              border: '1px solid #f59e0b',
            }}
          />
          Забронировано
        </li>
        <li style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 10,
              height: 10,
              borderRadius: 3,
              background: '#1b1b27',
              border: '1px solid #313144',
            }}
          />
          Продано / недоступно
        </li>
      </ul>
    </section>
  );
}
