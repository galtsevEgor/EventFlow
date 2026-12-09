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
    .fill(0x0c0c14)
    .stroke({ color: 0x262638, width: 1.5 });
  hallLayer.addChild(background);

  const stageFeature = props.map.features.find((feature) => feature.kind === 'stage');
  if (stageFeature) {
    const cx = stageFeature.x + stageFeature.width / 2;
    const cy = stageFeature.y + stageFeature.height;
    const acoustics = new Graphics();
    const maxRadius = Math.hypot(width, height);
    for (let r = 70; r < maxRadius; r += 64) {
      acoustics.circle(cx, cy - 10, r).stroke({ color: 0xf5a623, alpha: 0.055, width: 1 });
    }
    // Soft amber stage spill across front rows
    acoustics
      .poly([
        stageFeature.x + 12,
        cy,
        stageFeature.x + stageFeature.width - 12,
        cy,
        Math.min(width, stageFeature.x + stageFeature.width + 95),
        Math.min(height, cy + 210),
        Math.max(0, stageFeature.x - 95),
        Math.min(height, cy + 210),
      ])
      .fill({ color: 0xf5a623, alpha: 0.045 });
    hallLayer.addChild(acoustics);
  }
  world.addChild(hallLayer);

  for (const feature of props.map.features) {
    const graphic = new Graphics();
    if (feature.kind === 'stage') {
      graphic
        .roundRect(feature.x, feature.y, feature.width, feature.height, 8)
        .fill(0x171522)
        .stroke({ color: 0x3b334f, width: 1.2 });
      graphic
        .moveTo(feature.x + 10, feature.y + feature.height - 1.5)
        .lineTo(feature.x + feature.width - 10, feature.y + feature.height - 1.5)
        .stroke({ color: 0xf5a623, alpha: 0.85, width: 3 });
    } else if (feature.kind === 'aisle') {
      graphic
        .roundRect(feature.x, feature.y, feature.width, feature.height, 5)
        .fill({ color: 0x13131e, alpha: 0.9 })
        .stroke({ color: 0x262638, width: 1 });
    } else {
      graphic
        .roundRect(feature.x, feature.y, feature.width, feature.height, 8)
        .fill({ color: 0x1d1b2c, alpha: 0.55 })
        .stroke({ color: 0x36324f, width: 1 });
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
    .roundRect(
      -seatRadius - 4,
      -seatRadius * 0.84 - 4,
      (seatRadius + 4) * 2,
      (seatRadius * 0.84 + 4) * 2,
      8,
    )
    .stroke({ color: 0xffd17a, alpha: 0.85, width: 2 })
    .fill({ color: 0xf5a623, alpha: 0.14 });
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
    const color = available ? categoryColor(info.categoryId) : held ? 0x92400e : 0x1b1b27;
    const marked = selected.has(seat.seatId);
    if (marked) {
      group.scale.set(1.08);
      const aura = new Graphics()
        .roundRect(
          -seatRadius - 3.5,
          -seatRadius * 0.84 - 3.5,
          (seatRadius + 3.5) * 2,
          (seatRadius * 0.84 + 3.5) * 2,
          7,
        )
        .fill({ color: 0xf5a623, alpha: 0.24 });
      group.addChild(aura);
    }
    const graphic = new Graphics()
      .roundRect(-seatRadius, -seatRadius * 0.84, seatRadius * 2, seatRadius * 1.68, 6)
      .fill(color)
      .stroke({
        color: marked ? 0xfff6e5 : available ? 0xffffff : held ? 0xf59e0b : 0x313144,
        alpha: marked ? 1 : available ? 0.28 : held ? 0.8 : 0.7,
        width: marked ? 2.5 : 1,
      });
    if (available || held) {
      graphic
        .moveTo(-7, 6)
        .lineTo(7, 6)
        .stroke({
          color: available ? 0x0a0804 : 0xfef3c7,
          alpha: available ? 0.45 : 0.6,
          width: 1.6,
        });
    }
    if (info?.state === 'SOLD' || info?.state === 'DISABLED') {
      graphic
        .moveTo(-4.5, -4.5)
        .lineTo(4.5, 4.5)
        .moveTo(4.5, -4.5)
        .lineTo(-4.5, 4.5)
        .stroke({ color: 0x525068, width: 1.4 });
    }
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
        fill: available ? 0x090806 : 0xfef3c7,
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
        .fill({ color: 0xf5a623, alpha: 0.12 })
        .stroke({ color: 0xf5a623, width: 1.5 / view.scale });
    hadBox = Boolean(state.box);
  };
}
