import { Container, Graphics, GraphicsContext, Text } from 'pixi.js';
import { seatRadius } from '@eventflow/event-contracts';
import { categoryColor, indexSeats } from './presentation.js';
import type { MapSeat, Point, Rect, VenueMapViewProps, Viewport } from './types.js';

export type SceneState = {
  props: VenueMapViewProps;
  view: Viewport;
  preview?: { ids: string[]; delta: Point };
  box?: Rect;
  hoveredId?: string;
};

type SeatNode = {
  seat: VenueMapViewProps['map']['seats'][number];
  group: Container;
  graphic: Graphics;
  number: Text;
  selected: boolean;
  hovered: boolean;
  halo?: Graphics;
};

function sameMapStructure(a: VenueMapViewProps['map'], b: VenueMapViewProps['map']): boolean {
  if (a === b) return true;
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.seats.length === b.seats.length &&
    a.features.length === b.features.length &&
    (a.seats === b.seats ||
      a.seats.every((seat, i) => {
        const other = b.seats[i]!;
        return (
          seat.seatId === other.seatId &&
          seat.x === other.x &&
          seat.y === other.y &&
          seat.rotation === other.rotation
        );
      })) &&
    (a.features === b.features ||
      a.features.every((feature, i) => {
        const other = b.features[i]!;
        return (
          feature.id === other.id &&
          feature.kind === other.kind &&
          feature.label === other.label &&
          feature.x === other.x &&
          feature.y === other.y &&
          feature.width === other.width &&
          feature.height === other.height
        );
      }))
  );
}

function buildWorld(props: VenueMapViewProps) {
  // Pan/zoom changes one GPU transform instead of every seat's world transform.
  const world = new Container({ isRenderGroup: true });
  const nodes = new Map<string, SeatNode>();
  const contexts = new Set<GraphicsContext>();
  const newContext = () => {
    const context = new GraphicsContext();
    contexts.add(context);
    return context;
  };
  const { width, height } = props.map;

  const background = new Graphics(newContext())
    .rect(0, 0, width, height)
    .fill(0x1a1917)
    .stroke({ color: 0x302d29, width: 1.5 });
  world.addChild(background);

  const grid = new Graphics(newContext());
  for (let gx = 24; gx < width; gx += 24) {
    grid.moveTo(gx, 0).lineTo(gx, height);
  }
  for (let gy = 24; gy < height; gy += 24) {
    grid.moveTo(0, gy).lineTo(width, gy);
  }
  grid.stroke({ color: 0x2d2b28, alpha: 0.4, width: 0.75 });
  world.addChild(grid);

  for (const feature of props.map.features) {
    const graphic = new Graphics(newContext());
    if (feature.kind === 'stage') {
      graphic
        .roundRect(feature.x, feature.y, feature.width, feature.height, 8)
        .fill(0x24221f)
        .stroke({ color: 0x3d3a35, width: 1 });
      graphic
        .moveTo(feature.x + 8, feature.y + feature.height - 1.5)
        .lineTo(feature.x + feature.width - 8, feature.y + feature.height - 1.5)
        .stroke({ color: 0xc94d2f, alpha: 0.95, width: 3 });
    } else if (feature.kind === 'aisle') {
      graphic
        .roundRect(feature.x, feature.y, feature.width, feature.height, 8)
        .fill({ color: 0x211f1c, alpha: 0.9 })
        .stroke({ color: 0x34312d, width: 1 });
    } else {
      graphic
        .roundRect(feature.x, feature.y, feature.width, feature.height, 8)
        .fill({ color: 0x211f1c, alpha: 0.78 })
        .stroke({ color: 0x34312d, width: 1 });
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
        letterSpacing: isStage ? 2.4 : isSectorHeader ? 1.4 : 0,
        fill: isStage ? 0xf7f5f0 : isAisle ? 0x9b958b : isSectorHeader ? 0xb5afa4 : 0xe4dfd6,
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

  const haloContext = newContext()
    .roundRect(
      -seatRadius - 3,
      -seatRadius * 0.86 - 3,
      (seatRadius + 3) * 2,
      (seatRadius * 0.86 + 3) * 2,
      7,
    )
    .stroke({ color: 0xffffff, alpha: 0.9, width: 1.5 })
    .fill({ color: 0xffffff, alpha: 0.1 });
  const seatContexts = new Map<string, GraphicsContext>();
  const seatContext = (info: MapSeat | undefined, selected: boolean) => {
    const available = info?.state === 'AVAILABLE';
    const held = info?.state === 'HELD';
    const crossed = info?.state === 'SOLD' || info?.state === 'DISABLED';
    const stroke = selected
      ? 0xffffff
      : available
        ? categoryColor(info.categoryId)
        : held
          ? 0xd49b42
          : 0x2e2c29;
    const appearance = selected ? 'selected' : available ? 'available' : held ? 'held' : 'closed';
    const key = `${appearance}:${stroke}:${crossed}`;
    const cached = seatContexts.get(key);
    if (cached) return cached;
    const context = newContext()
      .roundRect(-seatRadius, -seatRadius * 0.86, seatRadius * 2, seatRadius * 1.72, 5)
      .fill(selected ? 0xc94d2f : held ? 0x2f2518 : available ? 0x24221f : 0x161513)
      .stroke({
        color: stroke,
        alpha: selected ? 1 : available ? 0.92 : held ? 0.9 : 0.85,
        width: selected ? 2.2 : available ? 1.5 : 1,
      });
    if (crossed) {
      context
        .moveTo(-4, -4)
        .lineTo(4, 4)
        .moveTo(4, -4)
        .lineTo(-4, 4)
        .stroke({ color: 0x4d4944, width: 1.3 });
    }
    seatContexts.set(key, context);
    return context;
  };
  const seatLabel = (seat: SeatNode['seat'], info: MapSeat | undefined) =>
    info?.state === 'SOLD' || info?.state === 'DISABLED'
      ? ''
      : String(info?.number ?? seat.seatId.split('-s')[1]);
  const labelTint = (info: MapSeat | undefined, selected: boolean) =>
    selected ? 0xffffff : info?.state === 'AVAILABLE' ? 0xf7f5f0 : 0xe9d3a3;
  const setAppearance = (node: SeatNode, info: MapSeat | undefined) => {
    const context = seatContext(info, node.selected);
    if (node.graphic.context !== context) node.graphic.context = context;
    node.number.text = seatLabel(node.seat, info);
    node.number.tint = labelTint(info, node.selected);
  };

  const metadata = indexSeats(props.seats);
  const selected = new Set(props.selectedIds);
  for (const seat of props.map.seats) {
    const info = metadata.get(seat.seatId);
    const marked = selected.has(seat.seatId);
    const group = new Container();
    group.position.set(seat.x, seat.y);
    group.rotation = (seat.rotation * Math.PI) / 180;
    if (marked) group.scale.set(1.08);
    const graphic = new Graphics(seatContext(info, marked));
    group.addChild(graphic);
    const number = new Text({
      text: seatLabel(seat, info),
      tint: labelTint(info, marked),
      style: {
        fontFamily: 'monospace',
        fontSize: 10,
        fontWeight: 'bold',
        fill: 0xffffff,
      },
    });
    number.anchor.set(0.5);
    number.y = -0.5;
    group.addChild(number);
    world.addChild(group);
    nodes.set(seat.seatId, { seat, group, graphic, number, selected: marked, hovered: false });
  }
  const box = new Graphics(newContext());
  world.addChild(box);
  const destroy = () => {
    // Detach all graphics first, then release each shared context exactly once.
    world.destroy({ children: true, style: true });
    for (const context of contexts) context.destroy();
  };
  return { world, nodes, box, selected, haloContext, setAppearance, destroy };
}

const tween = (current: number, target: number, amount: number) =>
  Math.abs(current - target) < 0.002 ? target : current + (target - current) * amount;

/** Keep the display objects and graphics contexts for the life of the map structure. */
export function createScene(stage: Container) {
  let scene: ReturnType<typeof buildWorld> | undefined;
  let previous: VenueMapViewProps | undefined;
  let previousPreview: SceneState['preview'];
  let previousHoveredId: string | undefined;
  let previousBox: Rect | undefined;
  let previousBoxScale: number | undefined;
  const animating = new Set<SeatNode>();
  const changed = new Set<SeatNode>();
  const paint = (state: SceneState, amount: number): boolean => {
    const { props, view } = state;
    if (!scene || !previous || !sameMapStructure(previous.map, props.map)) {
      scene?.destroy();
      scene = buildWorld(props);
      stage.addChild(scene.world);
      previous = props;
      previousPreview = undefined;
      previousHoveredId = undefined;
      previousBox = undefined;
      animating.clear();
    }
    const { nodes, box, selected, setAppearance } = scene;
    if (previous.selectedIds !== props.selectedIds) {
      const next = new Set(props.selectedIds);
      const setSelected = (id: string, marked: boolean) => {
        const node = nodes.get(id);
        if (node) {
          node.selected = marked;
          changed.add(node);
          animating.add(node);
        }
      };
      for (const id of selected) if (!next.has(id)) setSelected(id, false);
      for (const id of next) if (!selected.has(id)) setSelected(id, true);
      scene.selected = next;
    }
    if (previous.seats !== props.seats) {
      const before = indexSeats(previous.seats);
      const after = indexSeats(props.seats);
      for (const [id, node] of nodes) {
        const old = before.get(id);
        const next = after.get(id);
        if (
          old?.state !== next?.state ||
          old?.categoryId !== next?.categoryId ||
          old?.number !== next?.number
        )
          changed.add(node);
      }
    }
    if (changed.size) {
      const metadata = indexSeats(props.seats);
      for (const node of changed) setAppearance(node, metadata.get(node.seat.seatId));
      changed.clear();
    }
    previous = props;

    scene.world.position.set(view.x, view.y);
    scene.world.scale.set(view.scale);
    if (state.hoveredId !== previousHoveredId) {
      const oldNode = previousHoveredId === undefined ? undefined : nodes.get(previousHoveredId);
      const nextNode = state.hoveredId === undefined ? undefined : nodes.get(state.hoveredId);
      if (oldNode) {
        oldNode.hovered = false;
        animating.add(oldNode);
      }
      if (nextNode) {
        nextNode.hovered = true;
        if (!nextNode.halo) {
          nextNode.halo = new Graphics(scene.haloContext);
          nextNode.halo.alpha = 0;
          nextNode.group.addChildAt(nextNode.halo, 0);
        }
        nextNode.halo.visible = true;
        animating.add(nextNode);
      }
      previousHoveredId = state.hoveredId;
    }
    for (const node of animating) {
      const targetScale = node.hovered ? 1.15 : node.selected ? 1.08 : 1;
      const targetAlpha = node.hovered ? 1 : 0;
      const scale = tween(node.group.scale.x, targetScale, amount);
      node.group.scale.set(scale);
      const alpha = node.halo ? tween(node.halo.alpha, targetAlpha, amount) : targetAlpha;
      if (node.halo) {
        node.halo.alpha = alpha;
        node.halo.visible = alpha > 0;
      }
      if (scale === targetScale && alpha === targetAlpha) animating.delete(node);
    }
    if (state.preview !== previousPreview) {
      if (state.preview?.ids !== previousPreview?.ids) {
        for (const id of previousPreview?.ids ?? []) {
          const node = nodes.get(id);
          if (node) node.group.position.set(node.seat.x, node.seat.y);
        }
      }
      if (state.preview) {
        const { ids, delta } = state.preview;
        for (const id of ids) {
          const node = nodes.get(id);
          if (node) node.group.position.set(node.seat.x + delta.x, node.seat.y + delta.y);
        }
      }
      previousPreview = state.preview;
    }
    if (state.box !== previousBox || (state.box && view.scale !== previousBoxScale)) {
      box.clear();
      if (state.box)
        box
          .roundRect(state.box.x, state.box.y, state.box.width, state.box.height, 6)
          .fill({ color: 0xc94d2f, alpha: 0.14 })
          .stroke({ color: 0xc94d2f, width: 1.5 / view.scale });
      previousBox = state.box;
      previousBoxScale = view.scale;
    }
    return animating.size > 0;
  };
  return {
    paint,
    destroy() {
      scene?.destroy();
      scene = undefined;
      animating.clear();
    },
  };
}
