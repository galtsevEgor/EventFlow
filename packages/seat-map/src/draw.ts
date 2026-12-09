import { Container, Graphics, Text } from 'pixi.js';
import { seatRadius } from '@eventflow/event-contracts';
import { categoryColor } from './presentation.js';
import type { Point, Rect, VenueMapViewProps, Viewport } from './types.js';

export type SceneState = {
  props: VenueMapViewProps;
  view: Viewport;
  preview?: { ids: string[]; delta: Point };
  box?: Rect;
};

function buildWorld(props: VenueMapViewProps): {
  world: Container;
  nodes: Map<string, Container>;
  box: Graphics;
} {
  // Pan/zoom changes one GPU transform instead of every seat's world transform.
  const world = new Container({ isRenderGroup: true });
  const nodes = new Map<string, Container>();
  const background = new Graphics()
    .rect(0, 0, props.map.width, props.map.height)
    .fill(0xfffcff)
    .stroke({ color: 0xd5c8e4, width: 1 });
  world.addChild(background);
  for (const feature of props.map.features) {
    const graphic = new Graphics()
      .roundRect(feature.x, feature.y, feature.width, feature.height, 5)
      .fill({
        color: feature.kind === 'stage' ? 0x492276 : feature.kind === 'aisle' ? 0xeae0f4 : 0xd8b9ee,
        alpha: feature.kind === 'sector' ? 0.35 : 1,
      })
      .stroke({ color: 0x917ca5, width: 1 });
    world.addChild(graphic);
    const label = new Text({
      text: feature.label,
      style: {
        fontFamily: 'sans-serif',
        fontSize: 14,
        fill: feature.kind === 'stage' ? 0xffffff : 0x251734,
        wordWrap: true,
        wordWrapWidth: Math.max(20, feature.width - 8),
      },
    });
    label.anchor.set(0.5);
    label.position.set(feature.x + feature.width / 2, feature.y + feature.height / 2);
    world.addChild(label);
  }
  const metadata = new Map(props.seats.map((seat) => [seat.seatId, seat]));
  const selected = new Set(props.selectedIds);
  for (const seat of props.map.seats) {
    const info = metadata.get(seat.seatId);
    const group = new Container();
    group.position.set(seat.x, seat.y);
    group.rotation = (seat.rotation * Math.PI) / 180;
    const available = info?.state === 'AVAILABLE';
    const color = available
      ? categoryColor(info.categoryId)
      : info?.state === 'HELD'
        ? 0xf59e0b
        : info?.state === 'SOLD'
          ? 0x64748b
          : 0xcbd5e1;
    const marked = selected.has(seat.seatId);
    const graphic = new Graphics()
      .roundRect(-seatRadius, -seatRadius * 0.84, seatRadius * 2, seatRadius * 1.68, 5)
      .fill(color)
      .stroke({
        color: marked ? 0x251734 : 0xffffff,
        width: marked ? 4 : 1,
      });
    graphic.moveTo(-8, 6).lineTo(8, 6).stroke({ color: 0xffffff, alpha: 0.65, width: 1.5 });
    if (info?.state === 'SOLD' || info?.state === 'DISABLED')
      graphic
        .moveTo(-5, -6)
        .lineTo(5, 3)
        .moveTo(5, -6)
        .lineTo(-5, 3)
        .stroke({ color: 0xffffff, width: 1.5 });
    group.addChild(graphic);
    const number = new Text({
      text:
        info?.state === 'SOLD' || info?.state === 'DISABLED'
          ? ''
          : String(info?.number ?? seat.seatId.split('-s')[1]),
      style: {
        fontFamily: 'sans-serif',
        fontSize: 10,
        fontWeight: 'bold',
        fill: available ? 0xffffff : 0x0f172a,
      },
    });
    number.anchor.set(0.5);
    number.y = -2;
    group.addChild(number);
    world.addChild(group);
    nodes.set(seat.seatId, group);
  }
  const box = new Graphics();
  world.addChild(box);
  return { world, nodes, box };
}

/** Reuse seat/text objects while panning, zooming and previewing a group drag. */
export function createScene(stage: Container): (state: SceneState) => void {
  let scene: ReturnType<typeof buildWorld> | undefined;
  let previous: VenueMapViewProps | undefined;
  let previousMoving = new Set<string>();
  let hadBox = false;
  return (state) => {
    const { props, view } = state;
    if (
      !scene ||
      previous?.map !== props.map ||
      previous.seats !== props.seats ||
      previous.selectedIds !== props.selectedIds
    ) {
      for (const child of stage.removeChildren()) child.destroy({ children: true });
      scene = buildWorld(props);
      stage.addChild(scene.world);
      previous = props;
      previousMoving = new Set();
      hadBox = false;
    }
    scene.world.position.set(view.x, view.y);
    scene.world.scale.set(view.scale);
    const moving = new Set(state.preview?.ids);
    if (moving.size || previousMoving.size) {
      for (const seat of props.map.seats) {
        if (!moving.has(seat.seatId) && !previousMoving.has(seat.seatId)) continue;
        const delta = moving.has(seat.seatId) ? state.preview?.delta : undefined;
        scene.nodes
          .get(seat.seatId)
          ?.position.set(seat.x + (delta?.x ?? 0), seat.y + (delta?.y ?? 0));
      }
    }
    previousMoving = moving;
    // Clearing even an empty Graphics invalidates its group's cached render instructions.
    if (state.box || hadBox) scene.box.clear();
    if (state.box)
      scene.box
        .rect(state.box.x, state.box.y, state.box.width, state.box.height)
        .fill({ color: 0x572897, alpha: 0.1 })
        .stroke({ color: 0x572897, width: 1.5 / view.scale });
    hadBox = Boolean(state.box);
  };
}
