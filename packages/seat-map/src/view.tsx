'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { List, Map as MapIcon, Maximize2, Minus, Plus } from 'lucide-react';
import { attachAsync } from './lifecycle.js';
import { canSelect, categoryColor, describeSeat, indexSeats } from './presentation.js';
import type { MapRenderer } from './renderer.js';
import type { VenueMapViewProps } from './types.js';

const PAGE_SIZE = 50;
const toolbarStyle = { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' as const };

export function VenueMapView(props: VenueMapViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const renderer = useRef<MapRenderer | undefined>(undefined);
  const { onSelect, onMove, onBoxSelect } = props;
  const callbacks = useRef({ onSelect, onMove, onBoxSelect });
  useEffect(() => {
    callbacks.current = { onSelect, onMove, onBoxSelect };
  }, [onSelect, onMove, onBoxSelect]);
  const { map, seats: mapSeats, selectedIds, disabledIds, disabled, edit, tool, currency } = props;
  const canMove = Boolean(onMove);
  const canBoxSelect = Boolean(onBoxSelect);
  const input = useMemo<VenueMapViewProps>(
    () => ({
      map,
      seats: mapSeats,
      selectedIds,
      ...(disabledIds === undefined ? {} : { disabledIds }),
      ...(disabled === undefined ? {} : { disabled }),
      ...(edit === undefined ? {} : { edit }),
      ...(tool === undefined ? {} : { tool }),
      ...(currency === undefined ? {} : { currency }),
      onSelect: (id, additive) => callbacks.current.onSelect(id, additive),
      ...(canMove && {
        onMove: (ids, dx, dy) => callbacks.current.onMove?.(ids, dx, dy),
      }),
      ...(canBoxSelect && {
        onBoxSelect: (ids, additive) => callbacks.current.onBoxSelect?.(ids, additive),
      }),
    }),
    [
      map,
      mapSeats,
      selectedIds,
      disabledIds,
      disabled,
      edit,
      tool,
      currency,
      canMove,
      canBoxSelect,
    ],
  );
  const latest = useRef(input);
  useEffect(() => {
    latest.current = input;
    renderer.current?.update(input);
  }, [input]);
  const [failed, setFailed] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [ready, setReady] = useState(false);
  const [showList, setShowList] = useState(false);
  const [hoveredId, setHoveredId] = useState<string>();
  const [page, setPage] = useState(0);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const detach = attachAsync(
      async (signal) => {
        const module = await import('./renderer.js');
        if (signal.aborted) throw new Error('Unmounted');
        return module.createRenderer(element, latest.current, setHoveredId, setContextLost, signal);
      },
      (value) => {
        renderer.current = value;
        value.update(latest.current);
        setReady(true);
      },
      () => {
        renderer.current = undefined;
        setFailed(true);
      },
    );
    return () => {
      detach();
      renderer.current = undefined;
    };
  }, []);
  const ids = useMemo(() => new Set(map.seats.map((seat) => seat.seatId)), [map.seats]);
  const seats = useMemo(() => mapSeats.filter((seat) => ids.has(seat.seatId)), [mapSeats, ids]);
  const categories = useMemo(
    () => [
      ...new Map(
        seats.map((seat) => [seat.categoryId, { id: seat.categoryId, name: seat.categoryName }]),
      ).values(),
    ],
    [seats],
  );
  const tooltip = useMemo(() => {
    if (hoveredId === undefined || !ids.has(hoveredId)) return '';
    const seat = indexSeats(mapSeats).get(hoveredId);
    return seat ? describeSeat(seat, currency) : '';
  }, [hoveredId, ids, mapSeats, currency]);
  const pageCount = Math.max(1, Math.ceil(seats.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const fallback = failed || contextLost;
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
        role="region"
        aria-label="План зала. Для выбора с клавиатуры откройте список мест."
        style={{
          height: 'var(--ef-venue-map-height, clamp(280px, 55vh, 580px))',
          width: '100%',
          display: listVisible ? 'none' : 'block',
          touchAction: 'none',
          overflow: 'hidden',
          background: '#1a1917',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          borderRadius: 14,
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
          fontSize: 12,
          fontFamily: 'var(--ef-font, sans-serif)',
          color: '#b5afa4',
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
                width: 11,
                height: 11,
                borderRadius: 3,
                background: '#24221f',
                border: `1.5px solid #${categoryColor(category.id).toString(16).padStart(6, '0')}`,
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
              width: 11,
              height: 11,
              borderRadius: 3,
              border: '1.5px solid #ffffff',
              background: '#c94d2f',
            }}
          />
          Выбрано
        </li>
        <li style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 11,
              height: 11,
              borderRadius: 3,
              background: '#2f2518',
              border: '1px solid #d49b42',
            }}
          />
          Забронировано
        </li>
        <li style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <span
            aria-hidden="true"
            style={{
              display: 'inline-block',
              width: 11,
              height: 11,
              borderRadius: 3,
              background: '#161513',
              border: '1px solid #2e2c29',
            }}
          />
          Продано / недоступно
        </li>
      </ul>
    </section>
  );
}
