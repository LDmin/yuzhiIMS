import type Konva from "konva";
import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, Group, Layer, Line, Rect, Stage, Text, Transformer } from "react-konva";
import type { LayoutLocation, LayoutOverlay, LayoutRack, LayoutZone } from "../services/erp";
import type { FocusTarget } from "./focusTypes";
import { rackSlotColor, snap } from "./layoutMath";

export type CanvasSelection =
  | { type: "rack"; code: string }
  | { type: "zone"; code: string }
  | { type: "location"; code: string }
  | { type: "overlay"; id: string }
  | null;

export type CanvasViewOptions = {
  showRulers: boolean;
  showGrid: boolean;
  showLocationLabels: boolean;
};

/** 顶部 / 左侧标尺厚度（屏幕像素）。 */
const RULER = 28;

interface Props {
  width: number;
  height: number;
  gridSize: number;
  racks: LayoutRack[];
  zones: LayoutZone[];
  locations: LayoutLocation[];
  overlays: LayoutOverlay[];
  selection: CanvasSelection;
  focus: FocusTarget | null;
  /** 编辑模式才可移动/专注/改装饰层。 */
  editable: boolean;
  view: CanvasViewOptions;
  onSelect: (selection: CanvasSelection) => void;
  onFocus: (focus: FocusTarget | null) => void;
  onMoveRack: (code: string, x: number, y: number) => void;
  onMoveZone: (code: string, x: number, y: number) => void;
  onMoveOverlay: (id: string, next: LayoutOverlay) => void;
  onEditAnnotation?: (id: string) => void;
  onRotateRack: (code: string, rotation: number) => void;
  onRotateZone: (code: string, rotation: number) => void;
}

/** 按当前缩放选主刻度步长，保证标签不太挤。 */
function majorStep(gridSize: number, scale: number) {
  const minPx = 56;
  let step = Math.max(1, gridSize);
  while (step * scale < minPx) step *= 2;
  return step;
}

/**
 * 仓库俯视：双击名称专注；长拖名称移动；专注时用 Konva Transformer 旋转。
 */
export function WarehouseCanvas(props: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trRef = useRef<Konva.Transformer>(null);
  const nodeRefs = useRef<Record<string, Konva.Group | null>>({});
  const [stageSize, setStageSize] = useState({ width: 960, height: 640 });
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: RULER + 16, y: RULER + 16 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const resize = () => {
      setStageSize({ width: el.clientWidth || 960, height: Math.max(480, el.clientHeight || 640) });
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const tr = trRef.current;
    if (!tr) return;
    if (!props.editable || !props.focus) {
      tr.nodes([]);
      tr.getLayer()?.batchDraw();
      return;
    }
    const key = `${props.focus.type}:${props.focus.code}`;
    const node = nodeRefs.current[key];
    if (node) {
      tr.nodes([node]);
      tr.getLayer()?.batchDraw();
    }
  }, [props.editable, props.focus, props.racks, props.zones]);

  const gridLines = useMemo(() => {
    const lines: number[][] = [];
    for (let x = 0; x <= props.width; x += props.gridSize) lines.push([x, 0, x, props.height]);
    for (let y = 0; y <= props.height; y += props.gridSize) lines.push([0, y, props.width, y]);
    return lines;
  }, [props.width, props.height, props.gridSize]);

  const locationsByRack = useMemo(() => {
    const map = new Map<string, LayoutLocation[]>();
    for (const loc of props.locations) {
      if (loc.kind !== "rack_slot" || !loc.rackCode) continue;
      const list = map.get(loc.rackCode) ?? [];
      list.push(loc);
      map.set(loc.rackCode, list);
    }
    return map;
  }, [props.locations]);

  const locationsByZone = useMemo(() => {
    const map = new Map<string, LayoutLocation[]>();
    for (const loc of props.locations) {
      if (loc.kind !== "floor_pallet" || !loc.zoneCode) continue;
      const list = map.get(loc.zoneCode) ?? [];
      list.push(loc);
      map.set(loc.zoneCode, list);
    }
    return map;
  }, [props.locations]);

  function isFocused(type: "rack" | "zone", code: string) {
    return props.focus?.type === type && props.focus.code === code;
  }

  function isDimmed(type: "rack" | "zone", code: string) {
    return Boolean(props.focus) && !isFocused(type, code);
  }

  function canInteract(type: "rack" | "zone", code: string) {
    return !props.focus || isFocused(type, code);
  }

  function enterFocus(type: "rack" | "zone", code: string) {
    props.onSelect({ type, code });
    if (props.editable) props.onFocus({ type, code });
  }

  function exitFocus() {
    props.onFocus(null);
  }

  function normalizeRotation(value: number) {
    return ((value % 360) + 360) % 360;
  }

  return (
    <div ref={containerRef} style={{ position: "relative", width: "100%", height: "100%", minHeight: 520, background: "#eef2f0", overflow: "hidden" }}>
      {props.view.showRulers ? (
        <CanvasRulers
          stageWidth={stageSize.width}
          stageHeight={stageSize.height}
          worldWidth={props.width}
          worldHeight={props.height}
          gridSize={props.gridSize}
          scale={scale}
          offset={offset}
        />
      ) : null}
      <Stage
        width={stageSize.width}
        height={stageSize.height}
        scaleX={scale}
        scaleY={scale}
        x={offset.x}
        y={offset.y}
        draggable={!props.focus && (!props.editable || props.selection == null)}
        onDragMove={(event) => {
          if (event.target === event.target.getStage()) {
            setOffset({ x: event.target.x(), y: event.target.y() });
          }
        }}
        onDragEnd={(event) => {
          if (event.target === event.target.getStage()) {
            setOffset({ x: event.target.x(), y: event.target.y() });
          }
        }}
        onWheel={(event) => {
          event.evt.preventDefault();
          const stage = event.target.getStage();
          if (!stage) return;
          const oldScale = stage.scaleX();
          const pointer = stage.getPointerPosition();
          if (!pointer) return;
          const direction = event.evt.deltaY > 0 ? -1 : 1;
          const next = Math.min(2.5, Math.max(0.35, oldScale + direction * 0.08));
          const mousePointTo = {
            x: (pointer.x - stage.x()) / oldScale,
            y: (pointer.y - stage.y()) / oldScale,
          };
          setScale(next);
          setOffset({
            x: pointer.x - mousePointTo.x * next,
            y: pointer.y - mousePointTo.y * next,
          });
        }}
        onMouseDown={(event) => {
          if (event.target !== event.target.getStage()) return;
          if (props.focus) exitFocus();
          else props.onSelect(null);
        }}
      >
        <Layer>
          <Rect x={0} y={0} width={props.width} height={props.height} fill="#f7f5f0" stroke="#c5cdc8" listening={false} />
          {props.view.showGrid
            ? gridLines.map((points, index) => (
                <Line key={index} points={points} stroke="#dde3df" strokeWidth={1} listening={false} />
              ))
            : null}

          {props.overlays.map((overlay) => {
            const selected = props.selection?.type === "overlay" && props.selection.id === overlay.id;
            if (overlay.type === "line") {
              return (
                <Group
                  key={overlay.id}
                  onClick={(event) => {
                    event.cancelBubble = true;
                    props.onSelect({ type: "overlay", id: overlay.id });
                  }}
                >
                  <Line
                    points={[overlay.x1, overlay.y1, overlay.x2, overlay.y2]}
                    stroke={selected ? "#2563eb" : overlay.stroke ?? "#64748b"}
                    strokeWidth={selected ? 3 : 2}
                    hitStrokeWidth={12}
                  />
                </Group>
              );
            }
            if (overlay.type === "circle") {
              return (
                <Group
                  key={overlay.id}
                  x={overlay.x}
                  y={overlay.y}
                  draggable={props.editable && !props.focus}
                  onClick={(event) => {
                    event.cancelBubble = true;
                    props.onSelect({ type: "overlay", id: overlay.id });
                  }}
                  onDragEnd={(event) => {
                    if (!props.editable) return;
                    props.onMoveOverlay(overlay.id, {
                      type: "circle",
                      id: overlay.id,
                      x: snap(event.target.x(), props.gridSize),
                      y: snap(event.target.y(), props.gridSize),
                      radius: overlay.radius,
                      stroke: overlay.stroke,
                      fill: overlay.fill,
                    });
                  }}
                >
                  <Circle
                    radius={overlay.radius}
                    stroke={selected ? "#2563eb" : overlay.stroke ?? "#64748b"}
                    fill={overlay.fill ?? "#94a3b833"}
                    strokeWidth={selected ? 2.5 : 1.5}
                  />
                </Group>
              );
            }
            if (overlay.type === "forbidden") {
              const minX = Math.min(...overlay.points.map((p) => p.x));
              const minY = Math.min(...overlay.points.map((p) => p.y));
              const localFlat = overlay.points.flatMap((p) => [p.x - minX, p.y - minY]);
              return (
                <Group
                  key={overlay.id}
                  x={minX}
                  y={minY}
                  draggable={props.editable && !props.focus}
                  onClick={(event) => {
                    event.cancelBubble = true;
                    props.onSelect({ type: "overlay", id: overlay.id });
                  }}
                  onDragEnd={(event) => {
                    if (!props.editable) return;
                    const nextX = snap(event.target.x(), props.gridSize);
                    const nextY = snap(event.target.y(), props.gridSize);
                    const dx = nextX - minX;
                    const dy = nextY - minY;
                    event.target.position({ x: nextX, y: nextY });
                    props.onMoveOverlay(overlay.id, {
                      type: "forbidden",
                      id: overlay.id,
                      label: overlay.label,
                      points: overlay.points.map((p) => ({
                        x: snap(p.x + dx, props.gridSize),
                        y: snap(p.y + dy, props.gridSize),
                      })),
                    });
                  }}
                >
                  <Line
                    points={localFlat}
                    closed
                    fill={selected ? "#ef444455" : "#ef444433"}
                    stroke={selected ? "#b91c1c" : "#dc2626"}
                    strokeWidth={selected ? 2.5 : 1.5}
                    dash={[8, 4]}
                  />
                  <Text text={overlay.label ?? overlay.id} x={6} y={6} fontSize={12} fill="#991b1b" fontStyle="bold" />
                </Group>
              );
            }
            return (
              <Text
                key={overlay.id}
                text={`? ${overlay.text}`}
                x={overlay.x}
                y={overlay.y}
                fontSize={14}
                fill={selected ? "#2563eb" : "#2563eb"}
                fontStyle="bold"
                draggable={props.editable && !props.focus}
                onClick={(event) => {
                  event.cancelBubble = true;
                  props.onSelect({ type: "overlay", id: overlay.id });
                }}
                onDblClick={(event) => {
                  event.cancelBubble = true;
                  props.onSelect({ type: "overlay", id: overlay.id });
                  if (props.editable) props.onEditAnnotation?.(overlay.id);
                }}
                onDblTap={(event) => {
                  event.cancelBubble = true;
                  props.onSelect({ type: "overlay", id: overlay.id });
                  if (props.editable) props.onEditAnnotation?.(overlay.id);
                }}
                onDragEnd={(event) => {
                  if (!props.editable) return;
                  props.onMoveOverlay(overlay.id, {
                    type: "annotation",
                    id: overlay.id,
                    x: snap(event.target.x(), props.gridSize),
                    y: snap(event.target.y(), props.gridSize),
                    text: overlay.text,
                    detail: overlay.detail,
                  });
                }}
              />
            );
          })}

          {props.zones.map((zone) => {
            const selected = props.selection?.type === "zone" && props.selection.code === zone.code;
            const focused = isFocused("zone", zone.code);
            const dimmed = isDimmed("zone", zone.code);
            const interactive = canInteract("zone", zone.code);
            const slots = locationsByZone.get(zone.code) ?? [];
            const rotation = zone.rotation ?? 0;
            const key = `zone:${zone.code}`;
            return (
              <Group
                key={key}
                ref={(node) => {
                  nodeRefs.current[key] = node;
                }}
                x={zone.x + zone.width / 2}
                y={zone.y + zone.height / 2}
                offsetX={zone.width / 2}
                offsetY={zone.height / 2}
                rotation={rotation}
                opacity={dimmed ? 0.28 : 1}
                listening={interactive}
                draggable={false}
                onClick={(event) => {
                  if (!interactive) return;
                  event.cancelBubble = true;
                  props.onSelect({ type: "zone", code: zone.code });
                }}
                onTransformEnd={(event) => {
                  const node = event.target;
                  const rotation = normalizeRotation(node.rotation());
                  node.scaleX(1);
                  node.scaleY(1);
                  props.onMoveZone(
                    zone.code,
                    snap(node.x() - zone.width / 2, props.gridSize),
                    snap(node.y() - zone.height / 2, props.gridSize),
                  );
                  props.onRotateZone(zone.code, rotation);
                }}
              >
                <Rect
                  width={zone.width}
                  height={zone.height}
                  fill={dimmed ? "#d1d5db55" : `${zone.color}33`}
                  stroke={focused ? "#2563eb" : selected ? "#111827" : dimmed ? "#9ca3af" : zone.color}
                  strokeWidth={focused || selected ? 2.5 : 1.5}
                />
                <NameLabel
                  text={`${zone.name} (${zone.code})`}
                  x={4}
                  y={-18}
                  dimmed={dimmed}
                  strong={selected || focused}
                  interactive={interactive}
                  movable={props.editable}
                  objectWidth={zone.width}
                  objectHeight={zone.height}
                  gridSize={props.gridSize}
                  bold
                  onSelect={() => props.onSelect({ type: "zone", code: zone.code })}
                  onFocus={() => enterFocus("zone", zone.code)}
                  onMove={(x, y) => props.onMoveZone(zone.code, x, y)}
                />
                {slots.map((slot) => {
                  const locSelected = props.selection?.type === "location" && props.selection.code === slot.code;
                  return (
                    <Group
                      key={slot.code}
                      x={slot.x - zone.x}
                      y={slot.y - zone.y}
                      listening={interactive && !props.focus}
                      onClick={(event) => {
                        if (!interactive || props.focus) return;
                        event.cancelBubble = true;
                        props.onSelect({ type: "location", code: slot.code });
                      }}
                    >
                      <Rect
                        width={slot.width}
                        height={slot.height}
                        fill={dimmed ? "#d1d5db" : "#c49a6c"}
                        stroke={locSelected ? "#111827" : "#8d6e4c"}
                        strokeWidth={locSelected ? 2.5 : 1}
                        cornerRadius={2}
                      />
                      {props.view.showLocationLabels ? (
                        <Text
                          text={slot.code}
                          width={slot.width}
                          height={slot.height}
                          align="center"
                          verticalAlign="middle"
                          fontSize={10}
                          fill={dimmed ? "#9ca3af" : "#2c2118"}
                        />
                      ) : null}
                    </Group>
                  );
                })}
              </Group>
            );
          })}

          {props.racks.map((rack) => {
            const selected = props.selection?.type === "rack" && props.selection.code === rack.code;
            const focused = isFocused("rack", rack.code);
            const dimmed = isDimmed("rack", rack.code);
            const interactive = canInteract("rack", rack.code);
            const slots = locationsByRack.get(rack.code) ?? [];
            const key = `rack:${rack.code}`;
            return (
              <Group
                key={key}
                ref={(node) => {
                  nodeRefs.current[key] = node;
                }}
                x={rack.x + rack.width / 2}
                y={rack.y + rack.height / 2}
                offsetX={rack.width / 2}
                offsetY={rack.height / 2}
                rotation={rack.rotation ?? 0}
                opacity={dimmed ? 0.28 : 1}
                listening={interactive}
                draggable={false}
                onClick={(event) => {
                  if (!interactive) return;
                  event.cancelBubble = true;
                  props.onSelect({ type: "rack", code: rack.code });
                }}
                onTransformEnd={(event) => {
                  const node = event.target;
                  const rotation = normalizeRotation(node.rotation());
                  node.scaleX(1);
                  node.scaleY(1);
                  props.onMoveRack(
                    rack.code,
                    snap(node.x() - rack.width / 2, props.gridSize),
                    snap(node.y() - rack.height / 2, props.gridSize),
                  );
                  props.onRotateRack(rack.code, rotation);
                }}
              >
                <Rect
                  width={rack.width}
                  height={rack.height}
                  fill={dimmed ? "#e5e7ebaa" : "#ffffffaa"}
                  stroke={focused ? "#2563eb" : selected ? "#111827" : dimmed ? "#9ca3af" : "#555"}
                  strokeWidth={focused || selected ? 2.5 : 1}
                />
                {slots.map((slot) => {
                  const locSelected = props.selection?.type === "location" && props.selection.code === slot.code;
                  return (
                    <Group
                      key={slot.code}
                      x={slot.x - rack.x}
                      y={slot.y - rack.y}
                      listening={interactive && !props.focus}
                      onClick={(event) => {
                        if (!interactive || props.focus) return;
                        event.cancelBubble = true;
                        props.onSelect({ type: "location", code: slot.code });
                      }}
                    >
                      <Rect
                        width={slot.width}
                        height={slot.height}
                        fill={dimmed ? "#cbd5e1" : rackSlotColor(slot.bay ?? 1, slot.level ?? 1)}
                        stroke={locSelected ? "#111827" : "#fff"}
                        strokeWidth={locSelected ? 2.5 : 0.5}
                      />
                      {props.view.showLocationLabels ? (
                        <Text
                          text={slot.code.replace(`${rack.code}-`, "")}
                          width={slot.width}
                          height={slot.height}
                          align="center"
                          verticalAlign="middle"
                          fontSize={9}
                          fill={dimmed ? "#94a3b8" : "#fff"}
                        />
                      ) : null}
                    </Group>
                  );
                })}
                <NameLabel
                  text={rack.code}
                  x={4}
                  y={-18}
                  dimmed={dimmed}
                  strong={selected || focused}
                  interactive={interactive}
                  movable={props.editable}
                  objectWidth={rack.width}
                  objectHeight={rack.height}
                  gridSize={props.gridSize}
                  bold
                  onSelect={() => props.onSelect({ type: "rack", code: rack.code })}
                  onFocus={() => enterFocus("rack", rack.code)}
                  onMove={(x, y) => props.onMoveRack(rack.code, x, y)}
                />
              </Group>
            );
          })}

          <Transformer
            ref={trRef}
            rotateEnabled
            resizeEnabled={false}
            enabledAnchors={[]}
            borderStroke="#2563eb"
            anchorStroke="#2563eb"
            anchorFill="#fff"
            rotateAnchorOffset={28}
            rotationSnaps={[0, 90, 180, 270]}
            rotationSnapTolerance={12}
            boundBoxFunc={(oldBox, newBox) => newBox}
          />
        </Layer>
      </Stage>
    </div>
  );
}

/**
 * 固定在屏幕边缘的标尺，随缩放/平移更新刻度。
 */
function CanvasRulers({
  stageWidth,
  stageHeight,
  worldWidth,
  worldHeight,
  gridSize,
  scale,
  offset,
}: {
  stageWidth: number;
  stageHeight: number;
  worldWidth: number;
  worldHeight: number;
  gridSize: number;
  scale: number;
  offset: { x: number; y: number };
}) {
  const step = majorStep(gridSize, scale);
  const minor = gridSize;

  const xTicks = useMemo(() => {
    const ticks: Array<{ world: number; screen: number; major: boolean }> = [];
    for (let world = 0; world <= worldWidth; world += minor) {
      const screen = offset.x + world * scale;
      if (screen < RULER - 1 || screen > stageWidth + 1) continue;
      ticks.push({ world, screen, major: world % step === 0 });
    }
    return ticks;
  }, [worldWidth, minor, step, offset.x, scale, stageWidth]);

  const yTicks = useMemo(() => {
    const ticks: Array<{ world: number; screen: number; major: boolean }> = [];
    for (let world = 0; world <= worldHeight; world += minor) {
      const screen = offset.y + world * scale;
      if (screen < RULER - 1 || screen > stageHeight + 1) continue;
      ticks.push({ world, screen, major: world % step === 0 });
    }
    return ticks;
  }, [worldHeight, minor, step, offset.y, scale, stageHeight]);

  return (
    <>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: 0,
          width: RULER,
          height: RULER,
          background: "#e8ece9",
          borderRight: "1px solid #c5cdc8",
          borderBottom: "1px solid #c5cdc8",
          zIndex: 2,
          pointerEvents: "none",
        }}
      />
      <div
        style={{
          position: "absolute",
          left: RULER,
          top: 0,
          right: 0,
          height: RULER,
          background: "#f3f5f4",
          borderBottom: "1px solid #c5cdc8",
          zIndex: 2,
          pointerEvents: "none",
          overflow: "hidden",
        }}
      >
        <svg width={stageWidth} height={RULER} style={{ display: "block", marginLeft: -RULER }}>
          {xTicks.map((tick) => (
            <g key={`x-${tick.world}`}>
              <line
                x1={tick.screen}
                y1={tick.major ? 10 : 18}
                x2={tick.screen}
                y2={RULER}
                stroke="#8a948d"
                strokeWidth={1}
              />
              {tick.major ? (
                <text x={tick.screen + 3} y={12} fill="#5b6560" fontSize={10} fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace">
                  {tick.world}
                </text>
              ) : null}
            </g>
          ))}
        </svg>
      </div>
      <div
        style={{
          position: "absolute",
          left: 0,
          top: RULER,
          bottom: 0,
          width: RULER,
          background: "#f3f5f4",
          borderRight: "1px solid #c5cdc8",
          zIndex: 2,
          pointerEvents: "none",
          overflow: "hidden",
        }}
      >
        <svg width={RULER} height={stageHeight} style={{ display: "block", marginTop: -RULER }}>
          {yTicks.map((tick) => (
            <g key={`y-${tick.world}`}>
              <line
                x1={tick.major ? 10 : 18}
                y1={tick.screen}
                x2={RULER}
                y2={tick.screen}
                stroke="#8a948d"
                strokeWidth={1}
              />
              {tick.major ? (
                <text
                  x={2}
                  y={tick.screen - 3}
                  fill="#5b6560"
                  fontSize={10}
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                >
                  {tick.world}
                </text>
              ) : null}
            </g>
          ))}
        </svg>
      </div>
    </>
  );
}

/**
 * 名称：单击选中、双击专注；长按拖动移动整架/整区（相对父 Group 左上角坐标）。
 */
function NameLabel({
  text,
  x,
  y,
  dimmed,
  strong,
  interactive,
  movable,
  objectWidth,
  objectHeight,
  gridSize,
  bold,
  onSelect,
  onFocus,
  onMove,
}: {
  text: string;
  x: number;
  y: number;
  dimmed: boolean;
  strong: boolean;
  interactive: boolean;
  movable: boolean;
  objectWidth: number;
  objectHeight: number;
  gridSize: number;
  bold?: boolean;
  onSelect: () => void;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
}) {
  const LONG_PRESS_MS = 220;
  const pressTimer = useRef<number | null>(null);
  const dragging = useRef(false);
  const start = useRef<{ pointerX: number; pointerY: number; originX: number; originY: number } | null>(null);
  const stageRef = useRef<Konva.Stage | null>(null);
  const parentRef = useRef<Konva.Node | null>(null);

  function clearTimer() {
    if (pressTimer.current != null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  }

  function detachWindow() {
    window.removeEventListener("mousemove", onWindowMove);
    window.removeEventListener("mouseup", onWindowUp);
  }

  function onWindowMove(event: MouseEvent) {
    if (!dragging.current || !start.current || !stageRef.current || !parentRef.current) return;
    event.preventDefault();
    const stage = stageRef.current;
    const parent = parentRef.current;
    const rect = stage.container().getBoundingClientRect();
    const pointer = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    const transform = stage.getAbsoluteTransform().copy().invert();
    const local = transform.point(pointer);
    const dx = local.x - start.current.pointerX;
    const dy = local.y - start.current.pointerY;
    const nextX = snap(start.current.originX + dx, gridSize);
    const nextY = snap(start.current.originY + dy, gridSize);
    parent.position({ x: nextX + objectWidth / 2, y: nextY + objectHeight / 2 });
    parent.getLayer()?.batchDraw();
  }

  function onWindowUp() {
    clearTimer();
    detachWindow();
    if (dragging.current && parentRef.current) {
      const parent = parentRef.current;
      onMove(snap(parent.x() - objectWidth / 2, gridSize), snap(parent.y() - objectHeight / 2, gridSize));
    }
    dragging.current = false;
    start.current = null;
    stageRef.current = null;
    parentRef.current = null;
  }

  useEffect(() => () => {
    clearTimer();
    detachWindow();
  }, []);

  return (
    <Text
      text={text}
      x={x}
      y={y}
      fontSize={bold ? 13 : 12}
      fontStyle={strong || bold ? "bold" : "normal"}
      fill={dimmed ? "#9ca3af" : strong ? "#111827" : "#222"}
      draggable={false}
      onClick={(event) => {
        if (!interactive || dragging.current) return;
        event.cancelBubble = true;
        onSelect();
      }}
      onDblClick={(event) => {
        event.cancelBubble = true;
        if (movable) onFocus();
      }}
      onDblTap={(event) => {
        event.cancelBubble = true;
        if (movable) onFocus();
      }}
      onMouseDown={(event) => {
        if (!interactive) return;
        event.cancelBubble = true;
        onSelect();
        if (!movable) return;
        const stage = event.target.getStage();
        const parent = event.target.getParent();
        if (!stage || !parent) return;
        const pointer = stage.getPointerPosition();
        if (!pointer) return;
        const transform = stage.getAbsoluteTransform().copy().invert();
        const local = transform.point(pointer);
        dragging.current = false;
        stageRef.current = stage;
        parentRef.current = parent;
        start.current = {
          pointerX: local.x,
          pointerY: local.y,
          originX: parent.x() - objectWidth / 2,
          originY: parent.y() - objectHeight / 2,
        };
        clearTimer();
        detachWindow();
        window.addEventListener("mousemove", onWindowMove);
        window.addEventListener("mouseup", onWindowUp);
        pressTimer.current = window.setTimeout(() => {
          dragging.current = true;
        }, LONG_PRESS_MS);
      }}
    />
  );
}
