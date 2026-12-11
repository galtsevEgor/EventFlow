import { memo, useMemo } from 'react';
import { Field, Select } from '@eventflow/ui';
import { localTimeChoices } from './event-time';

export const dateLabels = {
  startsAt: 'Начало мероприятия',
  endsAt: 'Окончание мероприятия',
  salesStartsAt: 'Начало продаж',
  salesEndsAt: 'Окончание продаж',
  admissionStartsAt: 'Открытие входа',
  admissionEndsAt: 'Закрытие входа',
} as const;
export type DateField = keyof typeof dateLabels;
export type LocalDate = { value: string; offset: string };
export type Schedule = Record<DateField, LocalDate>;

export function EventSchedule({
  zone,
  schedule,
  onChange,
}: {
  zone: string;
  schedule: Schedule;
  onChange: (field: DateField, value: LocalDate) => void;
}) {
  return (
    <div className="schedule-fields">
      {(Object.keys(dateLabels) as DateField[]).map((field) => (
        <LocalDateField
          key={field}
          field={field}
          label={dateLabels[field]}
          date={schedule[field]}
          zone={zone}
          onChange={onChange}
        />
      ))}
    </div>
  );
}

const LocalDateField = memo(function LocalDateField({
  field,
  label,
  date,
  zone,
  onChange,
}: {
  field: DateField;
  label: string;
  date: LocalDate;
  zone: string;
  onChange: (field: DateField, value: LocalDate) => void;
}) {
  const { choices, error } = useMemo(() => {
    if (!date.value) {
      return { choices: [] as ReturnType<typeof localTimeChoices>, error: undefined };
    }
    try {
      const resolved = localTimeChoices(date.value, zone);
      return {
        choices: resolved,
        error: resolved.length === 0 ? 'Этого времени нет из-за перевода часов.' : undefined,
      };
    } catch {
      return {
        choices: [] as ReturnType<typeof localTimeChoices>,
        error: 'Проверьте дату и часовой пояс.',
      };
    }
  }, [date.value, zone]);

  return (
    <div>
      <Field
        label={label}
        type="datetime-local"
        required
        value={date.value}
        error={error}
        onChange={(event) => onChange(field, { value: event.target.value, offset: '' })}
      />
      {choices.length > 1 && (
        <Select
          label={`${label}: смещение UTC`}
          required
          value={date.offset}
          onChange={(event) => onChange(field, { ...date, offset: event.target.value })}
        >
          <option value="">Время встречается дважды — выберите</option>
          {choices.map((choice) => (
            <option key={choice.offset} value={choice.offset}>
              UTC{choice.offset}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
});
