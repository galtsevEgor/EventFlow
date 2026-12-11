import { useMemo, useState, type KeyboardEvent } from 'react';
import { Alert, Button, Field, Select } from '@eventflow/ui';
import { createGridMap, moveSeats, rotateSeats, VenueMapView } from '@eventflow/seat-map';
import { venueMapSchema, type VenueMap } from '@eventflow/event-contracts';
import {
  changeSeats,
  editorSeats,
  emptyHistory,
  remember,
  travel,
  type Category,
  type Layout,
} from './model';
import { MapDimensions, VenueFeatures } from './features';

type ErrorZone = 'canvas' | 'selection' | 'dimensions' | 'features' | 'rebuild';

export function VenueEditor({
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
  const map = layout.map!;
  const [selected, setSelected] = useState<string[]>([]),
    [history, setHistory] = useState(emptyHistory);
  const [error, setError] = useState<{ zone: ErrorZone; message: string } | null>(null),
    [tool, setTool] = useState<'pan' | 'select'>('select');
  const [category, setCategory] = useState(layout.defaultCategoryId),
    [row, setRow] = useState(1);
  const [rows, setRows] = useState(layout.rows),
    [columns, setColumns] = useState(layout.columns);

  const activeCategory = categories.some((c) => c.id === category)
    ? category
    : (categories[0]?.id ?? layout.defaultCategoryId);

  const seats = useMemo(() => editorSeats(layout, categories), [layout, categories]);

  function commit(next: Layout, zone: ErrorZone): boolean {
    if (disabled) return false;
    if (JSON.stringify(next) === JSON.stringify(layout)) {
      setError(null);
      return true;
    }
    const parsed = venueMapSchema.safeParse(next.map);
    if (!parsed.success) {
      setError({ zone, message: parsed.error.issues[0]?.message ?? 'Проверьте план зала.' });
      return false;
    }
    setHistory(remember(history, layout));
    onChange(next);
    setError(null);
    return true;
  }

  const changeMap = (next: VenueMap, zone: ErrorZone = 'canvas') =>
    commit({ ...layout, map: next }, zone);

  function navigate(direction: 'undo' | 'redo') {
    if (disabled) return;
    const result = travel(history, layout, direction);
    if (!result) return;
    setHistory(result.history);
    const ids = new Set(result.value.map?.seats.map((seat) => seat.seatId));
    setSelected((current) => current.filter((id) => ids.has(id)));
    onChange(result.value);
    setError(null);
  }

  function select(id: string, additive: boolean) {
    if (disabled) return;
    setSelected((current) =>
      additive
        ? current.includes(id)
          ? current.filter((value) => value !== id)
          : [...current, id]
        : [id],
    );
  }

  function keyboard(event: KeyboardEvent<HTMLElement>) {
    if ((event.target as HTMLElement).closest('input,select,textarea,[contenteditable]')) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
      event.preventDefault();
      navigate(event.shiftKey ? 'redo' : 'undo');
    }
    if (event.key === 'Escape') setSelected([]);
  }

  const validGrid =
    Number.isInteger(rows) &&
    Number.isInteger(columns) &&
    rows > 0 &&
    columns > 0 &&
    rows <= 50 &&
    columns <= 50 &&
    rows * columns <= 1000;

  return (
    <section className="venue-editor" onKeyDown={keyboard} aria-label="Конструктор зала">
      <p className="muted">
        Выделите места щелчком или рамкой. Shift добавляет места к выделению. Перетащите группу или
        используйте кнопки. Правки сохраняются кнопкой «Сохранить настройки».
      </p>
      <div className="grid-tools">
        <Button
          type="button"
          variant="secondary"
          disabled={!history.past.length}
          onClick={() => navigate('undo')}
        >
          Отменить действие
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={!history.future.length}
          onClick={() => navigate('redo')}
        >
          Повторить действие
        </Button>
        <Select
          label="Инструмент плана"
          value={tool}
          onChange={(e) => setTool(e.target.value as 'pan' | 'select')}
        >
          <option value="select">Выбор и перемещение мест</option>
          <option value="pan">Перемещение плана</option>
        </Select>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setSelected(map.seats.map((s) => s.seatId))}
        >
          Выделить все
        </Button>
        <Button type="button" variant="secondary" onClick={() => setSelected([])}>
          Снять выделение
        </Button>
      </div>
      <div className="grid-tools">
        <Field
          label="Выбираемый ряд"
          type="number"
          min={1}
          max={layout.rows}
          value={row}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (Number.isInteger(next) && next >= 1) setRow(next);
          }}
        />
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            setSelected(
              map.seats.filter((s) => s.seatId.startsWith(`r${row}-`)).map((s) => s.seatId),
            )
          }
        >
          Выбрать ряд
        </Button>
      </div>
      <p role="status">Выделено мест: {selected.length}</p>
      {error?.zone === 'canvas' && <Alert>{error.message}</Alert>}
      <VenueMapView
        map={map}
        seats={seats}
        selectedIds={selected}
        onSelect={select}
        edit
        disabled={disabled}
        tool={tool}
        onMove={(ids, dx, dy) => changeMap(moveSeats(map, ids, dx, dy), 'canvas')}
        onBoxSelect={(ids, additive) =>
          setSelected((current) => (additive ? [...new Set([...current, ...ids])] : ids))
        }
      />
      <fieldset disabled={!selected.length} className="configuration-section">
        <legend>Выделенные места</legend>
        <div className="grid-tools">
          {(
            [
              [-10, 0, 'Сдвинуть влево'],
              [10, 0, 'Сдвинуть вправо'],
              [0, -10, 'Сдвинуть вверх'],
              [0, 10, 'Сдвинуть вниз'],
            ] as const
          ).map(([dx, dy, label]) => (
            <Button
              key={label}
              type="button"
              variant="secondary"
              onClick={() => changeMap(moveSeats(map, selected, dx, dy), 'selection')}
            >
              {label}
            </Button>
          ))}
          <Button
            type="button"
            variant="secondary"
            onClick={() => changeMap(rotateSeats(map, selected, -15), 'selection')}
          >
            Повернуть −15°
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => changeMap(rotateSeats(map, selected, 15), 'selection')}
          >
            Повернуть +15°
          </Button>
        </div>
        <div className="grid-tools">
          <Select
            label="Категория выделенных мест"
            value={activeCategory}
            onChange={(e) => setCategory(e.target.value)}
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
          <Button
            type="button"
            onClick={() =>
              commit(changeSeats(layout, selected, { categoryId: activeCategory }), 'selection')
            }
          >
            Назначить категорию группе
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => commit(changeSeats(layout, selected, { disabled: true }), 'selection')}
          >
            Отключить места
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => commit(changeSeats(layout, selected, { disabled: false }), 'selection')}
          >
            Включить места
          </Button>
        </div>
        {error?.zone === 'selection' && <Alert>{error.message}</Alert>}
      </fieldset>
      <MapDimensions
        key={`${map.width}:${map.height}`}
        map={map}
        error={error?.zone === 'dimensions' ? error.message : ''}
        onChange={(next) => changeMap(next, 'dimensions')}
      />
      <VenueFeatures
        map={map}
        error={error?.zone === 'features' ? error.message : ''}
        onChange={(next) => changeMap(next, 'features')}
      />
      <fieldset className="configuration-section">
        <legend>Построить ряды заново</legend>
        <p className="muted">
          Заменяет расположение и объекты плана. Категории сохранённых мест остаются. Действие можно
          отменить.
        </p>
        <div className="grid-tools">
          <Field
            label="Рядов в новом плане"
            type="number"
            min={1}
            max={50}
            value={rows}
            onChange={(e) => {
              const raw = e.target.value;
              setRows(raw === '' ? 0 : Number(raw));
            }}
          />
          <Field
            label="Мест в новом ряду"
            type="number"
            min={1}
            max={50}
            value={columns}
            onChange={(e) => {
              const raw = e.target.value;
              setColumns(raw === '' ? 0 : Number(raw));
            }}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={!validGrid}
            onClick={() => {
              const committed = commit(
                {
                  ...layout,
                  rows,
                  columns,
                  map: createGridMap(rows, columns),
                  overrides: layout.overrides.filter((s) => s.row <= rows && s.number <= columns),
                },
                'rebuild',
              );
              if (committed) setSelected([]);
            }}
          >
            Построить ряды
          </Button>
        </div>
        {!validGrid && <p role="alert">От 1 до 50 рядов и мест, суммарно не более 1 000.</p>}
        {error?.zone === 'rebuild' && <Alert>{error.message}</Alert>}
      </fieldset>
    </section>
  );
}
