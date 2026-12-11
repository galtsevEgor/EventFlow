import type { Schemas } from '@eventflow/api-client';
import {
  COVER_MULTIPART_LIMITS,
  MAX_EVENT_DESCRIPTION_LENGTH,
  MAX_EVENT_TITLE_LENGTH,
  MAX_SEAT_PRICE_MINOR,
  MAX_SEATS_PER_ROW,
  MAX_VENUE_ROWS,
  MAX_VENUE_SEATS,
  parseVenueSeatId,
  venueMapSchema,
} from '@eventflow/event-contracts';

export class DemoValidationError extends Error {
  constructor(
    message: string,
    readonly code = 'VALIDATION_FAILED',
    readonly fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const CATEGORY_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
const TIMEZONE_PATTERN = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+.-]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function isIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string' || !value.includes('T')) return false;
  return !Number.isNaN(Date.parse(value));
}

export function isValidEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length >= 3 &&
    value.length <= 254 &&
    EMAIL_PATTERN.test(value)
  );
}

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 100) return false;
  if (!TIMEZONE_PATTERN.test(value)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export function validateDraftInput(raw: unknown): { title: string; description: string } {
  if (!raw || typeof raw !== 'object') {
    throw new DemoValidationError('Проверьте название и описание мероприятия.');
  }
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const description = typeof obj.description === 'string' ? obj.description.trim() : '';
  if (title.length < 2 || title.length > MAX_EVENT_TITLE_LENGTH) {
    throw new DemoValidationError(
      'Название должно содержать от 2 до 160 символов.',
      'VALIDATION_FAILED',
      {
        title: ['Укажите от 2 до 160 символов.'],
      },
    );
  }
  if (description.length > MAX_EVENT_DESCRIPTION_LENGTH) {
    throw new DemoValidationError('Описание слишком длинное.', 'VALIDATION_FAILED', {
      description: ['Максимум 5000 символов.'],
    });
  }
  return { title, description };
}

export function validateOrganizationName(raw: unknown): string {
  if (!raw || typeof raw !== 'object') {
    throw new DemoValidationError('Укажите название организации.');
  }
  const name =
    typeof (raw as Record<string, unknown>).name === 'string'
      ? (raw as Record<string, unknown>).name!.toString().trim()
      : '';
  if (name.length < 2 || name.length > 100) {
    throw new DemoValidationError(
      'Название организации должно содержать от 2 до 100 символов.',
      'VALIDATION_FAILED',
      {
        name: ['Укажите от 2 до 100 символов.'],
      },
    );
  }
  return name;
}

export function validateEventConfiguration(raw: unknown): Schemas['EventConfiguration'] {
  if (!raw || typeof raw !== 'object') {
    throw new DemoValidationError('Передайте настройки мероприятия.');
  }
  const obj = raw as Record<string, unknown>;
  const city = typeof obj.city === 'string' ? obj.city.trim() : '';
  const address = typeof obj.address === 'string' ? obj.address.trim() : '';
  const timeZone = obj.timeZone;

  if (city.length < 2 || city.length > 100) {
    throw new DemoValidationError('Город должен содержать от 2 до 100 символов.');
  }
  if (address.length < 5 || address.length > 250) {
    throw new DemoValidationError('Адрес площадки должен содержать от 5 до 250 символов.');
  }
  if (!isValidTimeZone(timeZone)) {
    throw new DemoValidationError('Укажите существующий часовой пояс IANA.');
  }

  const instantFields = [
    'startsAt',
    'endsAt',
    'salesStartsAt',
    'salesEndsAt',
    'admissionStartsAt',
    'admissionEndsAt',
  ] as const;
  for (const field of instantFields) {
    if (!isIsoDateTime(obj[field])) {
      throw new DemoValidationError(`Проверьте дату в поле ${field}.`);
    }
  }
  const startsAt = obj.startsAt as string;
  const endsAt = obj.endsAt as string;
  const salesStartsAt = obj.salesStartsAt as string;
  const salesEndsAt = obj.salesEndsAt as string;
  const admissionStartsAt = obj.admissionStartsAt as string;
  const admissionEndsAt = obj.admissionEndsAt as string;

  if (Date.parse(startsAt) >= Date.parse(endsAt)) {
    throw new DemoValidationError('Окончание должно быть позже начала события.');
  }
  if (
    Date.parse(salesStartsAt) >= Date.parse(salesEndsAt) ||
    Date.parse(salesEndsAt) > Date.parse(startsAt)
  ) {
    throw new DemoValidationError(
      'Продажи должны закончиться после своего начала и не позже начала события.',
    );
  }
  if (
    Date.parse(admissionStartsAt) > Date.parse(startsAt) ||
    Date.parse(admissionEndsAt) < Date.parse(startsAt) ||
    Date.parse(admissionEndsAt) > Date.parse(endsAt) ||
    Date.parse(admissionStartsAt) >= Date.parse(admissionEndsAt)
  ) {
    throw new DemoValidationError(
      'Проверьте окно допуска: оно должно включать начало события и заканчиваться не позже его окончания.',
    );
  }
  if (obj.currency !== 'EUR') {
    throw new DemoValidationError('Поддерживается только валюта EUR.');
  }

  if (!Array.isArray(obj.categories) || obj.categories.length < 1 || obj.categories.length > 20) {
    throw new DemoValidationError('Добавьте от 1 до 20 ценовых категорий.');
  }
  const categoryIds = new Set<string>();
  const categories: Schemas['EventConfiguration']['categories'] = [];
  for (const rawCat of obj.categories) {
    if (!rawCat || typeof rawCat !== 'object') {
      throw new DemoValidationError('Некорректная категория цены.');
    }
    const cat = rawCat as Record<string, unknown>;
    if (typeof cat.id !== 'string' || !CATEGORY_ID_PATTERN.test(cat.id)) {
      throw new DemoValidationError('Некорректный идентификатор категории.');
    }
    if (categoryIds.has(cat.id)) {
      throw new DemoValidationError('Идентификаторы категорий должны быть уникальны.');
    }
    const name = typeof cat.name === 'string' ? cat.name.trim() : '';
    if (name.length < 1 || name.length > 60) {
      throw new DemoValidationError('Название категории должно содержать от 1 до 60 символов.');
    }
    if (
      typeof cat.priceMinor !== 'number' ||
      !Number.isSafeInteger(cat.priceMinor) ||
      cat.priceMinor <= 0 ||
      cat.priceMinor > MAX_SEAT_PRICE_MINOR
    ) {
      throw new DemoValidationError('Цена категории должна быть положительной.');
    }
    categoryIds.add(cat.id);
    categories.push({ id: cat.id, name, priceMinor: cat.priceMinor });
  }

  if (!obj.layout || typeof obj.layout !== 'object') {
    throw new DemoValidationError('Укажите схему мест.');
  }
  const layoutObj = obj.layout as Record<string, unknown>;
  const rows = layoutObj.rows;
  const columns = layoutObj.columns;
  const defaultCategoryId = layoutObj.defaultCategoryId;
  if (
    typeof rows !== 'number' ||
    !Number.isSafeInteger(rows) ||
    rows < 1 ||
    rows > MAX_VENUE_ROWS ||
    typeof columns !== 'number' ||
    !Number.isSafeInteger(columns) ||
    columns < 1 ||
    columns > MAX_SEATS_PER_ROW
  ) {
    throw new DemoValidationError('Некорректные размеры схемы мест.');
  }
  const gridSeatCount = rows * columns;
  if (gridSeatCount > MAX_VENUE_SEATS) {
    throw new DemoValidationError(`Максимум ${MAX_VENUE_SEATS} мест в схеме.`);
  }
  if (typeof defaultCategoryId !== 'string' || !categoryIds.has(defaultCategoryId)) {
    throw new DemoValidationError('Категория по умолчанию не найдена.');
  }

  const rawOverrides = layoutObj.overrides;
  if (!Array.isArray(rawOverrides) || rawOverrides.length > MAX_VENUE_SEATS) {
    throw new DemoValidationError('Некорректный список исключений мест.');
  }
  const seenOverrideKeys = new Set<string>();
  const overrides: Schemas['EventConfiguration']['layout']['overrides'] = [];
  let disabledCount = 0;
  for (const rawOv of rawOverrides) {
    if (!rawOv || typeof rawOv !== 'object') {
      throw new DemoValidationError('Некорректное место в настройках схемы.');
    }
    const ov = rawOv as Record<string, unknown>;
    if (
      typeof ov.row !== 'number' ||
      !Number.isSafeInteger(ov.row) ||
      ov.row < 1 ||
      ov.row > rows ||
      typeof ov.number !== 'number' ||
      !Number.isSafeInteger(ov.number) ||
      ov.number < 1 ||
      ov.number > columns
    ) {
      throw new DemoValidationError('Место выходит за границы схемы.');
    }
    const key = `${ov.row}:${ov.number}`;
    if (seenOverrideKeys.has(key)) {
      throw new DemoValidationError('Место указано повторно.');
    }
    seenOverrideKeys.add(key);
    if (typeof ov.categoryId !== 'string' || !categoryIds.has(ov.categoryId)) {
      throw new DemoValidationError('Категория места не найдена.');
    }
    if (typeof ov.disabled !== 'boolean') {
      throw new DemoValidationError('Некорректный флаг доступности места.');
    }
    if (ov.disabled) disabledCount++;
    overrides.push({
      row: ov.row,
      number: ov.number,
      categoryId: ov.categoryId,
      disabled: ov.disabled,
    });
  }
  if (disabledCount >= gridSeatCount) {
    throw new DemoValidationError('Оставьте хотя бы одно доступное место.');
  }

  let map: Schemas['VenueMap'] | undefined;
  if (layoutObj.map !== undefined) {
    const parsedMap = venueMapSchema.safeParse(layoutObj.map);
    if (!parsedMap.success) {
      throw new DemoValidationError(
        parsedMap.error.issues[0]?.message ?? 'Некорректная схема зала.',
      );
    }
    if (
      parsedMap.data.seats.length !== gridSeatCount ||
      parsedMap.data.seats.some((seat) => {
        const pos = parseVenueSeatId(seat.seatId);
        return !pos || pos.row > rows || pos.number > columns;
      })
    ) {
      throw new DemoValidationError(
        'Схема должна содержать все места сетки с исходными идентификаторами.',
      );
    }
    map = parsedMap.data;
  }

  return {
    city,
    address,
    timeZone,
    startsAt,
    endsAt,
    salesStartsAt,
    salesEndsAt,
    admissionStartsAt,
    admissionEndsAt,
    currency: 'EUR',
    categories,
    layout: {
      rows,
      columns,
      defaultCategoryId,
      overrides,
      ...(map ? { map } : {}),
    },
  };
}

export function detectCoverImageMime(
  bytes: Uint8Array,
): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (bytes.length === 0 || bytes.length > COVER_MULTIPART_LIMITS.fileSize) return null;
  if (
    bytes.length >= 8 &&
    bytes[0] === 137 &&
    bytes[1] === 80 &&
    bytes[2] === 78 &&
    bytes[3] === 71 &&
    bytes[4] === 13 &&
    bytes[5] === 10 &&
    bytes[6] === 26 &&
    bytes[7] === 10
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}
