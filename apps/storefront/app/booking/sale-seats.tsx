'use client';
import { useMemo } from 'react';
import type { Schemas } from '@eventflow/api-client';
import { VenueMapView } from '@eventflow/seat-map';
import { formatPrice } from '../format';

export function SaleSeats({
  sale,
  selectedIds,
  disabled,
  onSelect,
}: {
  sale: Schemas['PublicSale'];
  selectedIds: string[];
  disabled: boolean;
  onSelect: (id: string) => void;
}) {
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const unavailable = useMemo(
    () =>
      selectedIds.length >= 6
        ? sale.seats.filter((s) => !selectedSet.has(s.seatId)).map((s) => s.seatId)
        : [],
    [sale.seats, selectedIds.length, selectedSet],
  );
  const unavailableSet = useMemo(() => new Set(unavailable), [unavailable]);

  if (sale.seatMap)
    return (
      <div className="buyer-venue-map">
        <VenueMapView
          map={sale.seatMap}
          seats={sale.seats}
          selectedIds={selectedIds}
          disabled={disabled}
          disabledIds={unavailable}
          onSelect={onSelect}
          currency={sale.currency}
        />
      </div>
    );

  const columns = Math.max(1, ...sale.seats.map((seat) => seat.number));
  const rows = [...new Set(sale.seats.map((seat) => seat.row))];
  const positions = new Map(sale.seats.map((seat) => [`${seat.row}:${seat.number}`, seat]));

  return (
    <div className="seat-fallback-stage">
      <p className="seat-legend">
        <span>Свободно</span>
        <span>Выбрано</span>
        <span>Занято</span>
      </p>
      <div
        className="seat-map"
        role="region"
        aria-label="Схема мест, прокрутка по горизонтали"
        tabIndex={0}
      >
        <div className="stage">СЦЕНА</div>
        {rows.map((row) => (
          <div
            className="seat-row"
            key={row}
            style={{ gridTemplateColumns: `44px repeat(${columns}, 44px)` }}
          >
            <span className="row-label">Ряд {row}</span>
            {Array.from({ length: columns }, (_, i) => {
              const seat = positions.get(`${row}:${i + 1}`);
              if (!seat) return <span key={i} aria-hidden="true" />;
              const pressed = selectedSet.has(seat.seatId);
              return (
                <button
                  key={i}
                  type="button"
                  className="seat"
                  aria-pressed={pressed}
                  aria-label={`Ряд ${row}, место ${seat.number}, ${seat.categoryName}, ${formatPrice(seat.priceMinor)}${seat.state !== 'AVAILABLE' ? ', занято' : ''}`}
                  disabled={
                    disabled || seat.state !== 'AVAILABLE' || unavailableSet.has(seat.seatId)
                  }
                  onClick={() => onSelect(seat.seatId)}
                >
                  {seat.number}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
