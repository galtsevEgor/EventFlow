import { Application, isWebGLSupported } from 'pixi.js';
import { createScene, type SceneState } from './draw.js';
import { fitViewport, indexSeatPositions, zoomViewport } from './geometry.js';
import { bindInteractions } from './interactions.js';
import { indexDisabledIds, indexSeats } from './presentation.js';
import type { Point, VenueMapViewProps, Viewport } from './types.js';

export type MapRenderer = {
  update: (props: VenueMapViewProps) => void;
  fit: () => void;
  zoom: (factor: number) => void;
  destroy: () => void;
};

export async function createRenderer(
  host: HTMLElement,
  initial: VenueMapViewProps,
  hover: (id: string | undefined) => void,
  setContextLost: (lost: boolean) => void,
  signal: AbortSignal,
): Promise<MapRenderer> {
  if (!isWebGLSupported()) throw new Error('WebGL недоступен');
  const app = new Application();
  let width = Math.max(1, host.clientWidth);
  let height = Math.max(1, host.clientHeight);
  const dispose = () => {
    // Initialization may fail before all plugins have been created.
    try {
      app.destroy(true, { children: true, context: true, style: true });
    } catch {
      try {
        app.renderer?.destroy(true);
      } catch {
        /* Partially initialized renderer. */
      }
    }
  };
  try {
    await app.init({
      width,
      height,
      preference: 'webgl',
      resolution: Math.min(2, window.devicePixelRatio || 1),
      autoDensity: true,
      autoStart: false,
      sharedTicker: false,
      antialias: true,
      background: 0x0a0a0a,
    });
  } catch (error) {
    dispose();
    throw error;
  }
  if (signal.aborted) {
    dispose();
    throw new Error('Unmounted');
  }
  let destroyed = false;
  let contextLost = false;
  let visible = host.clientWidth > 0 && host.clientHeight > 0;
  let needsFit = !visible;
  const state: SceneState = {
    props: initial,
    view: fitViewport(initial.map, width, height),
  };
  const scene = createScene(app.stage);
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let targetView = state.view;
  let frame: number | undefined;
  let previousTime: number | undefined;
  let input: ReturnType<typeof bindInteractions> | undefined;
  let resize: ResizeObserver | undefined;
  // Native host handlers own input; Pixi must not hit-test the same scene again.
  app.stage.eventMode = 'none';

  const setView = (view: Viewport) => {
    state.view = targetView = view;
  };
  const draw = () => {
    if (frame === undefined && !destroyed && !contextLost && visible)
      frame = window.requestAnimationFrame(render);
  };
  const stop = () => {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    frame = previousTime = undefined;
  };
  const render = (time: number) => {
    frame = undefined;
    const elapsed = previousTime === undefined ? 1000 / 60 : time - previousTime;
    // A 40ms time constant covers over 99% of the distance in about 200ms.
    const amount = motion.matches ? 1 : 1 - Math.exp(-elapsed / 40);
    if (state.view !== targetView) {
      const { x, y, scale } = state.view;
      const dx = targetView.x - x;
      const dy = targetView.y - y;
      const ds = targetView.scale - scale;
      const extent = Math.max(state.props.map.width, state.props.map.height);
      state.view =
        amount === 1 || Math.max(Math.abs(dx), Math.abs(dy), Math.abs(ds) * extent) < 0.25
          ? targetView
          : { x: x + dx * amount, y: y + dy * amount, scale: scale + ds * amount };
    }
    input?.refreshHover();
    const animating = scene.paint(state, amount);
    app.render();
    previousTime = undefined;
    if (state.view !== targetView || animating) {
      previousTime = time;
      draw();
    }
  };
  const animateTo = (view: Viewport) => {
    targetView = view;
    if (motion.matches) setView(view);
    draw();
  };
  const fit = () => {
    if (visible) animateTo(fitViewport(state.props.map, width, height));
    else needsFit = true;
  };
  const zoom = (factor: number, anchor: Point) => {
    const next = zoomViewport(targetView, factor, anchor);
    if (next.scale !== targetView.scale) animateTo(next);
  };
  const resizeHost = () => {
    if (destroyed) return;
    input?.refreshBounds();
    const nextWidth = host.clientWidth;
    const nextHeight = host.clientHeight;
    visible = nextWidth > 0 && nextHeight > 0;
    if (!visible || contextLost) {
      stop();
      return;
    }
    if (nextWidth !== width || nextHeight !== height) {
      width = nextWidth;
      height = nextHeight;
      app.renderer.resize(width, height);
      needsFit = true;
    }
    if (needsFit) {
      needsFit = false;
      fit();
    }
    draw();
  };
  const onMotionChange = () => {
    if (motion.matches) {
      setView(targetView);
      draw();
    }
  };
  const canvas = app.canvas;
  const onLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    stop();
    setContextLost(true);
  };
  const onRestored = () => {
    contextLost = false;
    setContextLost(false);
    resizeHost();
  };
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    stop();
    resize?.disconnect();
    input?.destroy();
    motion.removeEventListener('change', onMotionChange);
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    scene.destroy();
    dispose();
  };
  const indexInput = (props: VenueMapViewProps) => {
    indexSeatPositions(props.map);
    indexSeats(props.seats);
    indexDisabledIds(props.disabledIds);
  };
  try {
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.addEventListener('webglcontextlost', onLost);
    canvas.addEventListener('webglcontextrestored', onRestored);
    motion.addEventListener('change', onMotionChange);
    host.appendChild(canvas);
    indexInput(initial);
    input = bindInteractions(host, { get: () => state, draw, hover, setView, zoom });
    resize = new ResizeObserver(resizeHost);
    resize.observe(host);
    resizeHost();
    return {
      update(props) {
        indexInput(props);
        const resized =
          props.map.width !== state.props.map.width || props.map.height !== state.props.map.height;
        state.props = props;
        if (resized) fit();
        else draw();
      },
      fit,
      zoom(factor) {
        zoom(factor, { x: width / 2, y: height / 2 });
      },
      destroy,
    };
  } catch (error) {
    destroy();
    throw error;
  }
}
