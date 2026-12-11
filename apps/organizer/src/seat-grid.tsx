import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button, Field, Select } from '@eventflow/ui';
import type { Schemas } from './api';
import { createGridMap } from '@eventflow/seat-map';
import { VenueEditor } from './venue/editor';

type Layout = Schemas['EventConfiguration']['layout'];
type Category = { id: string; name: string; price: string };

export function SeatGrid({
  layout,
  categories,
  onChange,
  disabled = false,
}: {
  layout: Layout;
  categories: Category[];
  onChange: (layout: Layout) => void;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState('category');
  const [visual, setVisual] = useState(Boolean(layout.map));
  const [categoryId, setCategoryId] = useState(layout.defaultCategoryId);
  const [rowsInput, setRowsInput] = useState(() => String(layout.rows));
  const [columnsInput, setColumnsInput] = useState(() => String(layout.columns));

  useEffect(() => {
    setRowsInput(String(layout.rows));
  }, [layout.rows]);

  useEffect(() => {
    setColumnsInput(String(layout.columns));
  }, [layout.columns]);

  const overrides = useMemo(
    () => new Map(layout.overrides.map((seat) => [`${seat.row}:${seat.number}`, seat])),
    [layout.overrides],
  );

  const categoryIndexById = useMemo(
    () =>
      new Map(categories.map((category, index) => [category.id, { index, name: category.name }])),
    [categories],
  );

  const validSize =
    Number.isInteger(layout.rows) &&
    Number.isInteger(layout.columns) &&
    layout.rows > 0 &&
    layout.columns > 0 &&
    layout.rows <= 50 &&
    layout.columns <= 50 &&
    layout.rows * layout.columns <= 1000;

  function resize(rows: number, columns: number) {
    if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows < 1 || columns < 1) {
      return;
    }
    onChange({
      ...layout,
      rows,
      columns,
      overrides: layout.overrides.filter((seat) => seat.row <= rows && seat.number <= columns),
    });
  }

  function handleDimensionChange(axis: 'rows' | 'columns', raw: string) {
    if (axis === 'rows') setRowsInput(raw);
    else setColumnsInput(raw);

    if (raw.trim() === '') return;
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 1) return;
    if (axis === 'rows') resize(parsed, layout.columns);
    else resize(layout.rows, parsed);
  }

  const changeSeat = useCallback(
    (row: number, number: number) => {
      const previous = overrides.get(`${row}:${number}`) ?? {
        row,
        number,
        categoryId: layout.defaultCategoryId,
        disabled: false,
      };
      const selected = categories.some((category) => category.id === categoryId)
        ? categoryId
        : layout.defaultCategoryId;
      const seat =
        mode === 'availability'
          ? { ...previous, disabled: !previous.disabled }
          : { ...previous, categoryId: selected };
      onChange({
        ...layout,
        overrides: [
          ...layout.overrides.filter((item) => item.row !== row || item.number !== number),
          seat,
        ],
      });
    },
    [overrides, layout, categories, categoryId, mode, onChange],
  );

  const cells = useMemo(() => {
    if (!validSize) return [];
    return Array.from({ length: layout.rows * layout.columns }, (_, index) => {
      const row = Math.floor(index / layout.columns) + 1;
      const number = (index % layout.columns) + 1;
      const change = overrides.get(`${row}:${number}`);
      const selectedCategory = change?.categoryId ?? layout.defaultCategoryId;
      const matched = categoryIndexById.get(selectedCategory);
      const categoryIndex = matched?.index ?? -1;
      const name = matched?.name ?? 'Без категории';
      const isDisabled = Boolean(change?.disabled);
      return {
        key: `${row}:${number}`,
        row,
        number,
        tone: Math.max(categoryIndex, 0) % 4,
        disabled: isDisabled,
        label: `Ряд ${row}, место ${number}, ${name}${isDisabled ? ', отключено' : ''}`,
        title: `Ряд ${row}, место ${number} · ${name}`,
      };
    });
  }, [
    validSize,
    layout.rows,
    layout.columns,
    layout.defaultCategoryId,
    overrides,
    categoryIndexById,
  ]);

  const activeSeatCount = useMemo(
    () =>
      Math.max(
        0,
        layout.rows * layout.columns - layout.overrides.filter((seat) => seat.disabled).length,
      ),
    [layout.rows, layout.columns, layout.overrides],
  );

  return (
    <fieldset className="configuration-section">
      <legend>Схема мест</legend>
      <div className="seat-mode-toggle">
        <Button
          type="button"
          variant="secondary"
          onClick={() => {
            if (!visual && !layout.map && validSize)
              onChange({ ...layout, map: createGridMap(layout.rows, layout.columns) });
            setVisual(!visual);
          }}
          disabled={!validSize}
        >
          {visual ? 'Открыть сетку мест' : 'Открыть конструктор зала'}
        </Button>
      </div>
      {visual && layout.map ? (
        <VenueEditor
          layout={layout}
          categories={categories}
          onChange={onChange}
          disabled={disabled}
        />
      ) : (
        <>
          <div className="grid-tools">
            <Field
              label="Рядов"
              type="number"
              min={1}
              max={50}
              required
              disabled={Boolean(layout.map)}
              value={rowsInput}
              onChange={(event) => handleDimensionChange('rows', event.target.value)}
              onBlur={() => {
                const parsed = Number(rowsInput);
                if (!rowsInput.trim() || !Number.isInteger(parsed) || parsed < 1) {
                  setRowsInput(String(layout.rows));
                }
              }}
            />
            <Field
              label="Мест в ряду"
              type="number"
              min={1}
              max={50}
              required
              disabled={Boolean(layout.map)}
              value={columnsInput}
              onChange={(event) => handleDimensionChange('columns', event.target.value)}
              onBlur={() => {
                const parsed = Number(columnsInput);
                if (!columnsInput.trim() || !Number.isInteger(parsed) || parsed < 1) {
                  setColumnsInput(String(layout.columns));
                }
              }}
            />
            <Select
              label="Категория по умолчанию"
              value={layout.defaultCategoryId}
              onChange={(event) => onChange({ ...layout, defaultCategoryId: event.target.value })}
            >
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </div>
          <p className="muted">
            До 1 000 мест. Выберите действие, затем нажмите на место. Кнопки доступны с клавиатуры;
            × означает отключённое место.
          </p>
          {layout.map && (
            <p className="muted">Размеры и расположение меняются в конструкторе зала.</p>
          )}
          <div className="grid-tools">
            <Select
              label="Действие с местом"
              value={mode}
              onChange={(event) => setMode(event.target.value)}
            >
              <option value="category">Назначить категорию</option>
              <option value="availability">Включить или отключить</option>
            </Select>
            {mode === 'category' && (
              <Select
                label="Назначаемая категория"
                value={
                  categories.some((category) => category.id === categoryId)
                    ? categoryId
                    : layout.defaultCategoryId
                }
                onChange={(event) => setCategoryId(event.target.value)}
              >
                {categories.map((category) => (
                  <option key={category.id} value={category.id}>
                    {category.name}
                  </option>
                ))}
              </Select>
            )}
          </div>
          {!validSize ? (
            <p role="alert">
              Укажите от 1 до 50 рядов и мест в ряду, суммарно не более 1 000 мест.
            </p>
          ) : (
            <div
              className="seat-scroll"
              role="region"
              aria-label="Редактор схемы мест"
              tabIndex={0}
            >
              <div
                className="seat-editor"
                style={{ gridTemplateColumns: `repeat(${layout.columns}, 42px)` }}
              >
                {cells.map((cell) => (
                  <button
                    type="button"
                    className={`seat-cell tone-${cell.tone}`}
                    key={cell.key}
                    aria-pressed={cell.disabled}
                    aria-label={cell.label}
                    title={cell.title}
                    onClick={() => changeSeat(cell.row, cell.number)}
                  >
                    {cell.disabled ? '×' : `${cell.row}.${cell.number}`}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p role="status" className="muted">
            Активных мест: {activeSeatCount}
          </p>
        </>
      )}
    </fieldset>
  );
}
