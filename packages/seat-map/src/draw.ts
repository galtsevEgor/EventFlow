import { Container, Graphics, Text } from 'pixi.js';
import { seatRadius } from '@eventflow/event-contracts';
import { categoryColor } from './presentation.js';
import type { Point, Rect, VenueMapViewProps, Viewport } from './types.js';

export type SceneState = {
  props: VenueMapViewProps;
  view: Viewport;
  preview?: { ids: string[]; delta: Point };
  box?: Rect;
  hoveredId?: string;
};

function buildWorld(props: VenueMapViewProps): {
  world: Container;
  nodes: Map<string, Container>;
  box: Graphics;
  hoverHalo: Graphics;
  selectedSet: Set<string>;
} {
  // Pan/zoom changes one GPU transform instead of every seat's world transform.
  const world = new Container({ isRenderGroup: true });
  const nodes = new Map<string, Container>();
  const { width, height } = props.map;

  const mask = new Graphics().rect(0, 0, width, height).fill(0xffffff);
  world.addChild(mask);

  const hallLayer = new Container();
  hallLayer.mask = mask;
  const background = new Graphics()
    .rect(0, 0, width, height)
    .fill(0x0a0a0a)
    .stroke({ color: 0x262626, width: 1.5 });
  hallLayer.addChild(background);

  // Subtle architectural drafting grid clipped cleanly inside the hall
  const grid = new Graphics();
  for (let gx = 24; gx < width; gx += 24) {
    grid.moveTo(gx, 0).lineTo(gx, height);
  }
  for (let gy = 24; gy < height; gy += 24) {
    grid.moveTo(0, gy).lineTo(width, gy);
  }
  grid.stroke({ color: 0x242424, alpha: 0.45, width: 0.75 });
  hallLayer.addChild(grid);
  world.addChild(hallLayer);

  for (const feature of props.map.features) {
    const graphic = new Graphics();
    if (feature.kind === 'stage') {
      graphic
        .rect(feature.x, feature.y, feature.width, feature.height)
        .fill(0x141414)
        .stroke({ color: 0x353535, width: 1 });
      graphic
        .moveTo(feature.x, feature.y + feature.height - 1.5)
        .lineTo(feature.x + feature.width, feature.y + feature.height - 1.5)
        .stroke({ color: 0xe03e1a, alpha: 0.95, width: 3 });
    } else if (feature.kind === 'aisle') {
      graphic
        .rect(feature.x, feature.y, feature.width, feature.height)
        .fill({ color: 0x101010, alpha: 0.9 })
        .stroke({ color: 0x242424, width: 1 });
    } else {
      graphic
        .rect(feature.x, feature.y, feature.width, feature.height)
        .fill({ color: 0x111111, alpha: 0.72 })
        .stroke({ color: 0x2b2b2b, width: 1 });
    }
    world.addChild(graphic);
    const isStage = feature.kind === 'stage';
    const isAisle = feature.kind === 'aisle';
    const isSectorHeader = !isStage && !isAisle && feature.height > 44;
    const label = new Text({
      text: isStage || isSectorHeader ? feature.label.toUpperCase() : feature.label,
      style: {
        fontFamily: 'sans-serif',
        fontSize: isStage ? 12 : isSectorHeader ? 10 : 12,
        fontWeight: isStage || isSectorHeader ? 'bold' : 'normal',
        letterSpacing: isStage ? 3 : isSectorHeader ? 1.8 : 0,
        fill: isStage ? 0xf5f2eb : isAisle ? 0x8b869e : isSectorHeader ? 0x9b95b3 : 0xdad5e8,
        wordWrap: true,
        wordWrapWidth: Math.max(20, feature.width - 12),
      },
    });
    label.anchor.set(0.5);
    label.position.set(
      feature.x + feature.width / 2,
      isSectorHeader ? feature.y + 10 : feature.y + feature.height / 2,
    );
    world.addChild(label);
  }

  const hoverHalo = new Graphics()
    .rect(
      -seatRadius - 3,
      -seatRadius * 0.84 - 3,
      (seatRadius + 3) * 2,
      (seatRadius * 0.84 + 3) * 2,
    )
    .stroke({ color: 0xffffff, alpha: 0.95, width: 1.5 })
    .fill({ color: 0xffffff, alpha: 0.1 });
  hoverHalo.visible = false;
  world.addChild(hoverHalo);

  const metadata = new Map(props.seats.map((seat) => [seat.seatId, seat]));
  const selected = new Set(props.selectedIds);
  for (const seat of props.map.seats) {
    const info = metadata.get(seat.seatId);
    const group = new Container();
    group.position.set(seat.x, seat.y);
    group.rotation = (seat.rotation * Math.PI) / 180;
    const available = info?.state === 'AVAILABLE';
    const held = info?.state === 'HELD';
    const marked = selected.has(seat.seatId);
    const strokeHex = available ? categoryColor(info.categoryId) : held ? 0xd9a441 : 0x252525;
    if (marked) group.scale.set(1.06);
    const graphic = new Graphics()
      .roundRect(-seatRadius, -seatRadius * 0.84, seatRadius * 2, seatRadius * 1.68, 1.5)
      .fill(marked ? 0xe03e1a : held ? 0x24190e : available ? 0x141414 : 0x0f0f0f)
      .stroke({
        color: marked ? 0xffffff : strokeHex,
        alpha: marked ? 1 : available ? 0.88 : held ? 0.85 : 0.85,
        width: marked ? 2.2 : available ? 1.5 : 1,
      });
    if (info?.state === 'SOLD' || info?.state === 'DISABLED') {
      graphic
        .moveTo(-4, -4)
        .lineTo(4, 4)
        .moveTo(4, -4)
        .lineTo(-4, 4)
        .stroke({ color: 0x3f3f3f, width: 1.3 });
    }
    group.addChild(graphic);
    const number = new Text({
      text:
        info?.state === 'SOLD' || info?.state === 'DISABLED'
          ? ''
          : String(info?.number ?? seat.seatId.split('-s')[1]),
      style: {
        fontFamily: 'monospace',
        fontSize: 10,
        fontWeight: 'bold',
        fill: marked ? 0xffffff : available ? 0xf5f3ee : 0xe9d3a3,
      },
    });
    number.anchor.set(0.5);
    number.y = -0.5;
    group.addChild(number);
    world.addChild(group);
    nodes.set(seat.seatId, group);
  }
  const box = new Graphics();
  world.addChild(box);
  return { world, nodes, box, hoverHalo, selectedSet: selected };
}

/** Reuse seat/text objects while panning, zooming and previewing a group drag. */
export function createScene(stage: Container): (state: SceneState) => void {
  let scene: ReturnType<typeof buildWorld> | undefined;
  let previous: VenueMapViewProps | undefined;
  let previousMoving = new Set<string>();
  let previousHoveredId: string | undefined;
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
      previousHoveredId = undefined;
      hadBox = false;
    }
    scene.world.position.set(view.x, view.y);
    scene.world.scale.set(view.scale);
    if (state.hoveredId !== previousHoveredId) {
      if (previousHoveredId) {
        const oldNode = scene.nodes.get(previousHoveredId);
        if (oldNode) oldNode.scale.set(scene.selectedSet.has(previousHoveredId) ? 1.08 : 1);
      }
      if (state.hoveredId) {
        const seat = props.map.seats.find((item) => item.seatId === state.hoveredId);
        const nextNode = scene.nodes.get(state.hoveredId);
        if (seat && nextNode) {
          nextNode.scale.set(1.15);
          scene.hoverHalo.position.set(seat.x, seat.y);
          scene.hoverHalo.rotation = (seat.rotation * Math.PI) / 180;
          scene.hoverHalo.visible = true;
        } else {
          scene.hoverHalo.visible = false;
        }
      } else {
        scene.hoverHalo.visible = false;
      }
      previousHoveredId = state.hoveredId;
    }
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
        .fill({ color: 0xe03e1a, alpha: 0.14 })
        .stroke({ color: 0xe03e1a, width: 1.5 / view.scale });
    hadBox = Boolean(state.box);
  };
}
