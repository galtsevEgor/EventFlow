import type { MapSeat, VenueMapViewProps } from './types.js';

const colors = [0xd48c46, 0x8ea885, 0x9aa4b8, 0xc77d6b, 0xb8a378, 0x739e98];
const seatsById = new WeakMap<MapSeat[], Map<string, MapSeat>>();
const disabledIdSets = new WeakMap<string[], Set<string>>();
const currencyFormats = new Map<string, Intl.NumberFormat>();
export const stateLabels: Record<MapSeat['state'], string> = {
  AVAILABLE: 'Доступно',
  HELD: 'Временно забронировано',
  SOLD: 'Продано',
  DISABLED: 'Недоступно',
};
export function categoryColor(id: string): number {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length]!;
}
export function indexSeats(seats: MapSeat[]): ReadonlyMap<string, MapSeat> {
  let index = seatsById.get(seats);
  if (!index) {
    index = new Map(seats.map((seat) => [seat.seatId, seat]));
    seatsById.set(seats, index);
  }
  return index;
}

export function indexDisabledIds(
  disabledIds: string[] | undefined,
): ReadonlySet<string> | undefined {
  if (!disabledIds) return undefined;
  let ids = disabledIdSets.get(disabledIds);
  if (!ids) {
    ids = new Set(disabledIds);
    disabledIdSets.set(disabledIds, ids);
  }
  return ids;
}

export function canSelect(seat: MapSeat, props: VenueMapViewProps): boolean {
  return (
    !props.disabled &&
    (!!props.edit ||
      (seat.state === 'AVAILABLE' && !indexDisabledIds(props.disabledIds)?.has(seat.seatId)))
  );
}
export function describeSeat(seat: MapSeat, currency = 'EUR'): string {
  let format = currencyFormats.get(currency);
  if (!format) {
    format = new Intl.NumberFormat('ru', { style: 'currency', currency });
    currencyFormats.set(currency, format);
  }
  const price = format.format(seat.priceMinor / 100);
  return `Ряд ${seat.row}, место ${seat.number} · ${seat.categoryName} · ${price} · ${stateLabels[seat.state]}`;
}
