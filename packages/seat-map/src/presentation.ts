import type { MapSeat, VenueMapViewProps } from './types.js';

const colors = [0xd48c46, 0x8ea885, 0x9aa4b8, 0xc77d6b, 0xb8a378, 0x739e98];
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
export function canSelect(seat: MapSeat, props: VenueMapViewProps): boolean {
  return (
    !props.disabled &&
    (!!props.edit || (seat.state === 'AVAILABLE' && !props.disabledIds?.includes(seat.seatId)))
  );
}
export function describeSeat(seat: MapSeat, currency = 'EUR'): string {
  const price = new Intl.NumberFormat('ru', { style: 'currency', currency }).format(
    seat.priceMinor / 100,
  );
  return `Ряд ${seat.row}, место ${seat.number} · ${seat.categoryName} · ${price} · ${stateLabels[seat.state]}`;
}
