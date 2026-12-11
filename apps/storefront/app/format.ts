import { EVENT_CURRENCY } from '@eventflow/event-contracts';
import { DISPLAY_LOCALE, formatMoney } from '@eventflow/ui/format';

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const shortDateFormatters = new Map<string, Intl.DateTimeFormat>();
const dateOptions = { dateStyle: 'long', timeStyle: 'short' } as const;
const maximumCachedTimeZones = 32;
const plurals = new Intl.PluralRules('ru');

function dateFormatter(
  timeZone: string,
  options: Intl.DateTimeFormatOptions,
  cache: Map<string, Intl.DateTimeFormat>,
) {
  let formatter = cache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(DISPLAY_LOCALE, { ...options, timeZone });
    if (cache.size === maximumCachedTimeZones) cache.clear();
    cache.set(timeZone, formatter);
  }
  return formatter;
}

export function formatEventDateTime(instant: string, timeZone: string) {
  return dateFormatter(timeZone, dateOptions, dateFormatters).format(new Date(instant));
}

export function publicEventTimeZone(timeZone: string) {
  try {
    dateFormatter(timeZone, dateOptions, dateFormatters);
    return timeZone;
  } catch (error) {
    if (error instanceof RangeError) return 'UTC';
    throw error;
  }
}

export function formatPublicEventDateTime(instant: string, timeZone: string) {
  return formatEventDateTime(instant, publicEventTimeZone(timeZone));
}

export function formatShortEventDate(instant: string, timeZone: string) {
  return dateFormatter(
    publicEventTimeZone(timeZone),
    { day: 'numeric', month: 'short' },
    shortDateFormatters,
  )
    .format(new Date(instant))
    .replace('.', '');
}

export function formatPrice(minor: number, currency: string = EVENT_CURRENCY) {
  return formatMoney(minor, currency);
}

export function formatEventCount(count: number) {
  return count + ' ' + plural(count, { one: 'событие', few: 'события', many: 'событий' });
}

export function formatCapacity(count: number) {
  return count + ' ' + plural(count, { one: 'место', few: 'места', many: 'мест' });
}

function plural(count: number, forms: { one: string; few: string; many: string }) {
  const category = plurals.select(count);
  return category === 'one' || category === 'few' ? forms[category] : forms.many;
}
