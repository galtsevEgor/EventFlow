import { Container, Graphics, Text } from 'pixi.js';
import { expect, it, vi } from 'vitest';
import { createScene, type SceneState } from '../src/draw.js';
import { createGridMap, moveSeats } from '../src/geometry.js';

it('preserves seat objects through selection and inventory updates, then releases their resources', () => {
  const stage = new Container();
  const scene = createScene(stage);
  const map = createGridMap(1, 2);
  const state: SceneState = {
    props: {
      map,
      seats: map.seats.map(({ seatId }, i) => ({
        seatId,
        row: 1,
        number: i + 1,
        categoryId: 'main',
        categoryName: 'Main',
        priceMinor: 1500,
        state: 'AVAILABLE',
      })),
      selectedIds: [],
      onSelect: vi.fn(),
    },
    view: { x: 0, y: 0, scale: 1 },
  };
  scene.paint(state, 1);
  const world = stage.children[0]!;
  const firstSeat = map.seats[0]!;
  const secondSeat = map.seats[1]!;
  const first = world.children.find((child) => child.x === firstSeat.x && child.y === firstSeat.y)!;
  const second = world.children.find(
    (child) => child.x === secondSeat.x && child.y === secondSeat.y,
  )!;
  const body = first.getChildAt<Graphics>(0);
  const number = first.getChildAt<Text>(1);
  const available = body.context;
  expect(second.getChildAt<Graphics>(0).context).toBe(available);
  const destroyContext = vi.spyOn(available, 'destroy');
  const destroyStyle = vi.spyOn(number.style, 'destroy');

  state.props = { ...state.props, selectedIds: [firstSeat.seatId] };
  expect(scene.paint(state, 0.5)).toBe(true);
  expect(first.scale.x).toBeCloseTo(1.04);
  expect(body.context).not.toBe(available);
  expect(second.getChildAt<Graphics>(0).context).toBe(available);
  expect(scene.paint(state, 1)).toBe(false);
  expect(first.scale.x).toBe(1.08);

  state.hoveredId = firstSeat.seatId;
  expect(scene.paint(state, 0.5)).toBe(true);
  const halo = first.getChildAt<Graphics>(0);
  expect(halo.alpha).toBeCloseTo(0.5);
  delete state.hoveredId;
  expect(scene.paint(state, 1)).toBe(false);
  expect(halo.visible).toBe(false);
  expect(first.scale.x).toBe(1.08);

  const [old, next] = state.props.seats;
  state.props = {
    ...state.props,
    map: structuredClone(map),
    seats: [{ ...old!, state: 'SOLD' }, next!],
  };
  const selected = body.context;
  scene.paint(state, 1);
  expect(stage.children[0]).toBe(world);
  expect(body.context).not.toBe(selected);
  expect(number.text).toBe('');
  expect(destroyContext).not.toHaveBeenCalled();
  expect(destroyStyle).not.toHaveBeenCalled();

  state.props = { ...state.props, map: moveSeats(map, [firstSeat.seatId], -10, 0) };
  scene.paint(state, 1);
  expect(stage.children[0]).not.toBe(world);
  expect(first.destroyed).toBe(true);
  expect(destroyContext).toHaveBeenCalledTimes(1);
  expect(destroyStyle).toHaveBeenCalledTimes(1);
  scene.destroy();
  expect(stage.children).toHaveLength(0);
});
