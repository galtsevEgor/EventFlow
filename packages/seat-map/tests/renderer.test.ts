import { afterEach, expect, it, vi } from 'vitest';
import type { SceneState } from '../src/draw.js';
import { createGridMap, fitViewport, zoomViewport } from '../src/geometry.js';
import { createRenderer } from '../src/renderer.js';

const { init, render, resize, paint, destroyScene } = vi.hoisted(() => ({
  init: vi.fn(),
  render: vi.fn(),
  resize: vi.fn(),
  paint: vi.fn<(state: SceneState, amount: number) => boolean>(),
  destroyScene: vi.fn(),
}));

vi.mock('pixi.js', () => ({
  isWebGLSupported: () => true,
  Application: class {
    stage = {};
    canvas = Object.assign(new EventTarget(), { setAttribute: vi.fn(), style: {} });
    renderer = { resize };
    init = init;
    render = render;
    destroy = vi.fn();
  },
}));
vi.mock('../src/draw.js', () => ({ createScene: () => ({ paint, destroy: destroyScene }) }));

const cleanup: (() => void)[] = [];
afterEach(() => {
  for (const destroy of cleanup.splice(0)) destroy();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function setup(reducedMotion = false) {
  const frames = new Map<number, FrameRequestCallback>();
  let frameId = 0;
  let timestamp = 0;
  let onResize = () => {};
  const motion = Object.assign(new EventTarget(), { matches: reducedMotion });
  vi.stubGlobal('window', {
    matchMedia: () => motion,
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      frames.set(++frameId, callback);
      return frameId;
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        onResize = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  const host = Object.assign(new EventTarget(), {
    clientWidth: 400,
    clientHeight: 300,
    appendChild: vi.fn<(canvas: EventTarget) => void>(),
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const map = createGridMap(1, 2);
  const contextLost = vi.fn();
  const renderer = await createRenderer(
    host as unknown as HTMLElement,
    { map, seats: [], selectedIds: [], onSelect: vi.fn() },
    vi.fn(),
    contextLost,
    new AbortController().signal,
  );
  cleanup.push(renderer.destroy);
  const tick = () => {
    timestamp += 1000 / 60;
    const pending = [...frames.values()];
    frames.clear();
    for (const callback of pending) callback(timestamp);
  };
  return {
    renderer,
    frames,
    tick,
    host,
    motion,
    onResize,
    canvas: host.appendChild.mock.calls[0]![0],
    contextLost,
    initial: fitViewport(map, 400, 300),
    view: () => paint.mock.lastCall![0].view,
  };
}

it('coalesces zooms, settles without idle frames, and respects reduced motion for fit', async () => {
  const { renderer, frames, tick, initial, view, motion } = await setup();
  expect(init).toHaveBeenCalledWith(expect.objectContaining({ autoStart: false }));
  tick();
  expect(frames.size).toBe(0);
  renderer.zoom(1.25);
  renderer.zoom(1.25);
  expect(frames.size).toBe(1);
  const anchor = { x: 200, y: 150 };
  const target = zoomViewport(zoomViewport(initial, 1.25, anchor), 1.25, anchor);
  tick();
  expect(view().scale).toBeGreaterThan(initial.scale);
  expect(view().scale).toBeLessThan(target.scale);
  for (let i = 0; i < 30 && frames.size; i++) tick();
  expect(view()).toEqual(target);
  expect(frames.size).toBe(0);

  renderer.fit();
  tick();
  expect(view().scale).toBeGreaterThan(initial.scale);
  motion.matches = true;
  motion.dispatchEvent(new Event('change'));
  tick();
  expect(view()).toEqual(initial);
  expect(frames.size).toBe(0);
});

it('keeps the camera when hidden and resumes rendering after context restoration', async () => {
  const { renderer, frames, tick, view, host, onResize, canvas, contextLost } = await setup(true);
  renderer.zoom(1.25);
  tick();
  const zoomed = view();
  host.clientWidth = host.clientHeight = 0;
  onResize();
  expect(resize).not.toHaveBeenCalled();
  expect(frames.size).toBe(0);
  host.clientWidth = 400;
  host.clientHeight = 300;
  onResize();
  tick();
  expect(view()).toEqual(zoomed);

  const lost = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(lost);
  expect(lost.defaultPrevented).toBe(true);
  expect(contextLost).toHaveBeenLastCalledWith(true);
  renderer.zoom(1.25);
  expect(frames.size).toBe(0);
  canvas.dispatchEvent(new Event('webglcontextrestored'));
  expect(contextLost).toHaveBeenLastCalledWith(false);
  tick();
  expect(view().scale).toBeCloseTo(zoomed.scale * 1.25);
  expect(frames.size).toBe(0);

  renderer.zoom(1.25);
  renderer.destroy();
  expect(frames.size).toBe(0);
  expect(destroyScene).toHaveBeenCalledTimes(1);
  canvas.dispatchEvent(new Event('webglcontextlost'));
  expect(contextLost).toHaveBeenCalledTimes(2);
});
