import { Html, OrbitControls, TransformControls } from "@react-three/drei";
import { Canvas, useThree } from "@react-three/fiber";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Group as ThreeGroup, Plane, Raycaster, Vector2, Vector3 } from "three";
import type { LayoutLocation, LayoutOverlay, LayoutRack, LayoutZone } from "../services/erp";
import type { FocusTarget } from "./focusTypes";
import { rackSlotColor, snap } from "./layoutMath";
import type { CanvasSelection } from "./WarehouseCanvas";

/** 平面像素 → 3D 米（示意比例）。 */
const SCALE = 0.02;
/** 货架每层净高（米）。 */
const LEVEL_H = 0.55;
/** 货架立柱厚度（米）。 */
const POST = 0.06;
/** 地堆托盘高度（米）。 */
const PALLET_H = 0.18;
/** 长按进入拖动的阈值。 */
const LONG_PRESS_MS = 220;

interface Props {
  floorWidth: number;
  floorHeight: number;
  gridSize: number;
  racks: LayoutRack[];
  zones: LayoutZone[];
  locations: LayoutLocation[];
  overlays?: LayoutOverlay[];
  selection: CanvasSelection;
  focus: FocusTarget | null;
  editable?: boolean;
  onSelect: (selection: CanvasSelection) => void;
  onFocus: (focus: FocusTarget | null) => void;
  onMoveRack: (code: string, x: number, y: number) => void;
  onMoveZone: (code: string, x: number, y: number) => void;
  onRotateRack: (code: string, rotation: number) => void;
  onRotateZone: (code: string, rotation: number) => void;
  stockByLocation?: Record<string, number>;
}

type FloorPick = (
  clientX: number,
  clientY: number,
  objectWidth: number,
  objectHeight: number,
  gridSize: number,
  floorWidth: number,
  floorHeight: number,
) => { x: number; y: number } | null;

/**
 * 仓库 3D：双击名称专注；长拖名称移动；专注时用 TransformControls 旋转。
 */
export function WarehouseScene3D(props: Props) {
  return (
    <div style={{ position: "relative", width: "100%", height: "100%", minHeight: 520, background: "#dfe6e2", overflow: "hidden" }}>
      <Canvas camera={{ position: [8, 10, 12], fov: 42, near: 0.1, far: 500 }} style={{ width: "100%", height: "100%" }}>
        <SceneBody {...props} />
      </Canvas>
    </div>
  );
}

function SceneBody(props: Props) {
  const floorW = props.floorWidth * SCALE;
  const floorD = props.floorHeight * SCALE;
  const [dragging, setDragging] = useState(false);
  const [gizmoDragging, setGizmoDragging] = useState(false);
  const objectRefs = useRef<Record<string, ThreeGroup | null>>({});
  const camX = floorW * 0.55;
  const camY = Math.max(6, Math.max(floorW, floorD) * 0.55);
  const camZ = floorD * 0.9;
  const { camera, gl } = useThree();
  const raycaster = useMemo(() => new Raycaster(), []);
  const ndc = useMemo(() => new Vector2(), []);
  const plane = useMemo(() => new Plane(new Vector3(0, 1, 0), 0), []);
  const hit = useMemo(() => new Vector3(), []);

  useEffect(() => {
    camera.position.set(camX, camY, camZ);
    camera.lookAt(floorW / 2, 0.5, floorD / 2);
  }, [camera, camX, camY, camZ, floorW, floorD]);

  const pickFloor = useCallback<FloorPick>(
    (clientX, clientY, objectWidth, objectHeight, gridSize, floorWidth, floorHeight) => {
      const rect = gl.domElement.getBoundingClientRect();
      ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      if (!raycaster.ray.intersectPlane(plane, hit)) return null;
      const maxX = Math.max(0, floorWidth - objectWidth);
      const maxY = Math.max(0, floorHeight - objectHeight);
      const x = Math.min(maxX, Math.max(0, snap(hit.x / SCALE - objectWidth / 2, gridSize)));
      const y = Math.min(maxY, Math.max(0, snap(hit.z / SCALE - objectHeight / 2, gridSize)));
      return { x, y };
    },
    [camera, gl, hit, ndc, plane, raycaster],
  );

  function isFocused(type: "rack" | "zone", code: string) {
    return props.focus?.type === type && props.focus.code === code;
  }

  function isDimmed(type: "rack" | "zone", code: string) {
    return Boolean(props.focus) && !isFocused(type, code);
  }

  function canInteract(type: "rack" | "zone", code: string) {
    return !props.focus || isFocused(type, code);
  }

  function exitFocus() {
    props.onFocus(null);
  }

  const focusedKey = props.focus ? `${props.focus.type}:${props.focus.code}` : null;
  const focusedObject = focusedKey ? objectRefs.current[focusedKey] : null;

  return (
    <>
      <color attach="background" args={["#e8eee9"]} />
      <ambientLight intensity={0.7} />
      <directionalLight position={[floorW * 0.4, 12, floorD * 0.2]} intensity={1.1} />
      <hemisphereLight args={["#f5f7fa", "#b8c4bc", 0.35]} />

      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[floorW / 2, 0, floorD / 2]}
        onClick={(event) => {
          event.stopPropagation();
          if (dragging || gizmoDragging) return;
          if (props.focus) exitFocus();
          else props.onSelect(null);
        }}
      >
        <planeGeometry args={[floorW, floorD]} />
        <meshStandardMaterial color="#f4f1ea" />
      </mesh>
      <gridHelper
        args={[Math.max(floorW, floorD), Math.max(12, Math.round(Math.max(floorW, floorD) / 0.4)), "#c5cdc8", "#dde3df"]}
        position={[floorW / 2, 0.002, floorD / 2]}
      />

      {(props.overlays ?? [])
        .filter((row) => row.type === "forbidden")
        .map((row) => {
          if (row.type !== "forbidden" || row.points.length < 3) return null;
          const xs = row.points.map((p) => p.x);
          const ys = row.points.map((p) => p.y);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);
          const w = Math.max(0.2, (maxX - minX) * SCALE);
          const d = Math.max(0.2, (maxY - minY) * SCALE);
          return (
            <mesh
              key={row.id}
              rotation={[-Math.PI / 2, 0, 0]}
              position={[(minX + maxX) * 0.5 * SCALE, 0.02, (minY + maxY) * 0.5 * SCALE]}
            >
              <planeGeometry args={[w, d]} />
              <meshStandardMaterial color="#dc2626" transparent opacity={0.28} />
            </mesh>
          );
        })}

      {props.zones.map((zone) => {
        const focused = isFocused("zone", zone.code);
        const dimmed = isDimmed("zone", zone.code);
        const interactive = canInteract("zone", zone.code);
        const key = `zone:${zone.code}`;
        return (
          <ZoneMesh
            key={key}
            zone={zone}
            locations={props.locations.filter((loc) => loc.kind === "floor_pallet" && loc.zoneCode === zone.code)}
            selection={props.selection}
            stockByLocation={props.stockByLocation}
            selected={props.selection?.type === "zone" && props.selection.code === zone.code}
            focused={focused}
            dimmed={dimmed}
            interactive={interactive}
            gizmoDragging={gizmoDragging && focused}
            gridSize={props.gridSize}
            floorWidth={props.floorWidth}
            floorHeight={props.floorHeight}
            pickFloor={pickFloor}
            groupRef={(node) => {
              objectRefs.current[key] = node;
            }}
            onSelect={() => {
              if (!interactive) return;
              props.onSelect({ type: "zone", code: zone.code });
            }}
            onSelectLocation={(code) => {
              if (!interactive || props.focus) return;
              props.onSelect({ type: "location", code });
            }}
            editable={Boolean(props.editable)}
            onFocus={() => {
              props.onSelect({ type: "zone", code: zone.code });
              if (props.editable) props.onFocus({ type: "zone", code: zone.code });
            }}
            onMove={(x, y) => props.onMoveZone(zone.code, x, y)}
            onDragMode={setDragging}
          />
        );
      })}

      {props.racks.map((rack) => {
        const focused = isFocused("rack", rack.code);
        const dimmed = isDimmed("rack", rack.code);
        const interactive = canInteract("rack", rack.code);
        const key = `rack:${rack.code}`;
        return (
          <RackMesh
            key={key}
            rack={rack}
            locations={props.locations.filter((loc) => loc.rackCode === rack.code)}
            selection={props.selection}
            stockByLocation={props.stockByLocation}
            focused={focused}
            dimmed={dimmed}
            interactive={interactive}
            editable={Boolean(props.editable)}
            gizmoDragging={gizmoDragging && focused}
            gridSize={props.gridSize}
            floorWidth={props.floorWidth}
            floorHeight={props.floorHeight}
            pickFloor={pickFloor}
            groupRef={(node) => {
              objectRefs.current[key] = node;
            }}
            onSelectRack={() => {
              if (!interactive) return;
              props.onSelect({ type: "rack", code: rack.code });
            }}
            onSelectLocation={(code) => {
              if (props.focus) return;
              props.onSelect({ type: "location", code });
            }}
            onFocus={() => {
              props.onSelect({ type: "rack", code: rack.code });
              if (props.editable) props.onFocus({ type: "rack", code: rack.code });
            }}
            onMove={(x, y) => props.onMoveRack(rack.code, x, y)}
            onDragMode={setDragging}
          />
        );
      })}

      {props.editable && focusedObject ? (
        <TransformControls
          key={focusedKey ?? "none"}
          object={focusedObject}
          mode="rotate"
          showX={false}
          showZ={false}
          showY
          size={0.9}
          onMouseDown={() => setGizmoDragging(true)}
          onMouseUp={() => {
            setGizmoDragging(false);
            if (!props.focus) return;
            const obj = objectRefs.current[`${props.focus.type}:${props.focus.code}`];
            if (!obj) return;
            const deg = ((((obj.rotation.y * -180) / Math.PI) % 360) + 360) % 360;
            if (props.focus.type === "rack") props.onRotateRack(props.focus.code, deg);
            else props.onRotateZone(props.focus.code, deg);
          }}
        />
      ) : null}

      <OrbitControls
        makeDefault
        enabled={!dragging && !gizmoDragging}
        target={[floorW / 2, 0.5, floorD / 2]}
        zoomToCursor
        maxPolarAngle={Math.PI * 0.49}
        minDistance={2}
        maxDistance={Math.max(floorW, floorD) * 2.5}
      />
    </>
  );
}

function ZoneMesh({
  zone,
  locations,
  selection,
  stockByLocation,
  selected,
  focused,
  dimmed,
  interactive,
  editable,
  gizmoDragging,
  gridSize,
  floorWidth,
  floorHeight,
  pickFloor,
  groupRef,
  onSelect,
  onSelectLocation,
  onFocus,
  onMove,
  onDragMode,
}: {
  zone: LayoutZone;
  locations: LayoutLocation[];
  selection: CanvasSelection;
  stockByLocation?: Record<string, number>;
  selected: boolean;
  focused: boolean;
  dimmed: boolean;
  interactive: boolean;
  editable: boolean;
  gizmoDragging: boolean;
  gridSize: number;
  floorWidth: number;
  floorHeight: number;
  pickFloor: FloorPick;
  groupRef: (node: ThreeGroup | null) => void;
  onSelect: () => void;
  onSelectLocation: (code: string) => void;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onDragMode: (active: boolean) => void;
}) {
  const localRef = useRef<ThreeGroup | null>(null);
  const w = zone.width * SCALE;
  const d = zone.height * SCALE;
  const x = zone.x * SCALE + w / 2;
  const z = zone.y * SCALE + d / 2;
  const yaw = ((zone.rotation ?? 0) * Math.PI) / 180;
  const centerX = zone.x + zone.width / 2;
  const centerY = zone.y + zone.height / 2;

  useLayoutEffect(() => {
    const node = localRef.current;
    if (!node) return;
    node.position.set(x, 0.01, z);
    if (!gizmoDragging) node.rotation.set(0, -yaw, 0);
  }, [x, z, yaw, gizmoDragging]);

  return (
    <group
      ref={(node) => {
        localRef.current = node;
        groupRef(node);
      }}
    >
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        onClick={(event) => {
          event.stopPropagation();
          if (!interactive) return;
          onSelect();
        }}
      >
        <planeGeometry args={[w, d]} />
        <meshStandardMaterial color={dimmed ? "#9ca3af" : zone.color} transparent opacity={dimmed ? 0.12 : selected || focused ? 0.45 : 0.22} depthWrite={false} />
      </mesh>
      {locations.map((loc) => {
        const pw = Math.max(0.2, loc.width * SCALE);
        const pd = Math.max(0.2, loc.height * SCALE);
        const lx = (loc.x + loc.width / 2 - centerX) * SCALE;
        const lz = (loc.y + loc.height / 2 - centerY) * SCALE;
        const locSelected = selection?.type === "location" && selection.code === loc.code;
        const hasStock = (stockByLocation?.[loc.code] ?? 0) > 0;
        return (
          <mesh
            key={loc.code}
            position={[lx, PALLET_H / 2, lz]}
            onClick={(event) => {
              event.stopPropagation();
              if (!interactive || focused) return;
              onSelectLocation(loc.code);
            }}
          >
            <boxGeometry args={[pw, PALLET_H, pd]} />
            <meshStandardMaterial
              color={dimmed ? "#d1d5db" : locSelected ? "#111827" : "#c49a6c"}
              transparent
              opacity={dimmed ? 0.25 : hasStock ? 0.98 : 0.7}
              emissive={locSelected ? "#334155" : "#000000"}
              emissiveIntensity={locSelected ? 0.3 : 0}
            />
          </mesh>
        );
      })}
      <Html
        position={[0, 0.2, -d / 2 - 0.08]}
        center
        style={{ pointerEvents: interactive ? "auto" : "none" }}
        zIndexRange={[100000, 0]}
      >
        <NameBadge
          selected={selected || focused}
          focused={focused}
          label={`${zone.name} (${zone.code})`}
          objectWidth={zone.width}
          objectHeight={zone.height}
          gridSize={gridSize}
          floorWidth={floorWidth}
          floorHeight={floorHeight}
          pickFloor={pickFloor}
          movable={editable}
          onSelect={onSelect}
          onFocus={onFocus}
          onMove={onMove}
          onDragMode={onDragMode}
        />
      </Html>
    </group>
  );
}

function RackMesh({
  rack,
  locations,
  selection,
  stockByLocation,
  focused,
  dimmed,
  interactive,
  editable,
  gizmoDragging,
  gridSize,
  floorWidth,
  floorHeight,
  pickFloor,
  groupRef,
  onSelectRack,
  onSelectLocation,
  onFocus,
  onMove,
  onDragMode,
}: {
  rack: LayoutRack;
  locations: LayoutLocation[];
  selection: CanvasSelection;
  stockByLocation?: Record<string, number>;
  focused: boolean;
  dimmed: boolean;
  interactive: boolean;
  editable: boolean;
  gizmoDragging: boolean;
  gridSize: number;
  floorWidth: number;
  floorHeight: number;
  pickFloor: FloorPick;
  groupRef: (node: ThreeGroup | null) => void;
  onSelectRack: () => void;
  onSelectLocation: (code: string) => void;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onDragMode: (active: boolean) => void;
}) {
  const localRef = useRef<ThreeGroup | null>(null);
  const w = rack.width * SCALE;
  const d = Math.max(0.45, rack.height * SCALE * 0.35);
  const levels = Math.max(1, rack.levelCount);
  const bays = Math.max(1, rack.bayCount);
  const totalH = levels * LEVEL_H + 0.12;
  const x = rack.x * SCALE + w / 2;
  const z = rack.y * SCALE + (rack.height * SCALE) / 2;
  const selected = selection?.type === "rack" && selection.code === rack.code;
  const beamW = w / bays;
  const yaw = ((rack.rotation ?? 0) * Math.PI) / 180;

  const posts = useMemo(() => {
    const xs = [-w / 2 + POST / 2, w / 2 - POST / 2];
    const zs = [-d / 2 + POST / 2, d / 2 - POST / 2];
    const list: Array<[number, number]> = [];
    for (const px of xs) for (const pz of zs) list.push([px, pz]);
    return list;
  }, [w, d]);

  useLayoutEffect(() => {
    const node = localRef.current;
    if (!node) return;
    node.position.set(x, 0, z);
    if (!gizmoDragging) node.rotation.set(0, -yaw, 0);
  }, [x, z, yaw, gizmoDragging]);

  return (
    <group
      ref={(node) => {
        localRef.current = node;
        groupRef(node);
      }}
    >
      {posts.map(([px, pz], index) => (
        <mesh
          key={index}
          position={[px, totalH / 2, pz]}
          onClick={(event) => {
            event.stopPropagation();
            if (!interactive) return;
            onSelectRack();
          }}
        >
          <boxGeometry args={[POST, totalH, POST]} />
          <meshStandardMaterial color={dimmed ? "#d1d5db" : selected || focused ? "#111827" : "#6b7280"} transparent opacity={dimmed ? 0.35 : 1} />
        </mesh>
      ))}

      {Array.from({ length: levels + 1 }, (_, level) => (
        <mesh
          key={`beam-${level}`}
          position={[0, level * LEVEL_H, 0]}
          onClick={(event) => {
            event.stopPropagation();
            if (!interactive) return;
            onSelectRack();
          }}
        >
          <boxGeometry args={[w, 0.04, d]} />
          <meshStandardMaterial color={dimmed ? "#e5e7eb" : selected || focused ? "#1f2937" : "#9ca3af"} transparent opacity={dimmed ? 0.35 : 1} />
        </mesh>
      ))}

      {locations.map((loc) => {
        const bay = loc.bay ?? 1;
        const level = loc.level ?? 1;
        const locSelected = selection?.type === "location" && selection.code === loc.code;
        const hasStock = (stockByLocation?.[loc.code] ?? 0) > 0;
        const cx = -w / 2 + (bay - 0.5) * beamW;
        const cy = (level - 1) * LEVEL_H + LEVEL_H * 0.45;
        return (
          <mesh
            key={loc.code}
            position={[cx, cy, 0]}
            onClick={(event) => {
              event.stopPropagation();
              if (!interactive || focused) return;
              onSelectLocation(loc.code);
            }}
          >
            <boxGeometry args={[beamW * 0.82, LEVEL_H * 0.55, d * 0.72]} />
            <meshStandardMaterial
              color={dimmed ? "#cbd5e1" : locSelected ? "#111827" : rackSlotColor(bay, level)}
              transparent
              opacity={dimmed ? 0.25 : hasStock ? 0.95 : 0.55}
              emissive={locSelected ? "#334155" : "#000000"}
              emissiveIntensity={locSelected ? 0.35 : 0}
            />
          </mesh>
        );
      })}

      <Html position={[0, totalH + 0.35, 0]} center style={{ pointerEvents: interactive ? "auto" : "none" }} zIndexRange={[100000, 0]}>
        <NameBadge
          selected={selected || focused}
          focused={focused}
          label={rack.code}
          objectWidth={rack.width}
          objectHeight={rack.height}
          gridSize={gridSize}
          floorWidth={floorWidth}
          floorHeight={floorHeight}
          pickFloor={pickFloor}
          movable={editable}
          onSelect={onSelectRack}
          onFocus={onFocus}
          onMove={onMove}
          onDragMode={onDragMode}
          strong
        />
      </Html>
    </group>
  );
}

/**
 * 名称：单击选中、双击专注；长按拖动移动。
 */
function NameBadge({
  label,
  selected,
  focused,
  objectWidth,
  objectHeight,
  gridSize,
  floorWidth,
  floorHeight,
  pickFloor,
  movable,
  onSelect,
  onFocus,
  onMove,
  onDragMode,
  strong,
}: {
  label: string;
  selected: boolean;
  focused: boolean;
  objectWidth: number;
  objectHeight: number;
  gridSize: number;
  floorWidth: number;
  floorHeight: number;
  pickFloor: FloorPick;
  movable: boolean;
  onSelect: () => void;
  onFocus: () => void;
  onMove: (x: number, y: number) => void;
  onDragMode: (active: boolean) => void;
  strong?: boolean;
}) {
  const pressTimer = useRef<number | null>(null);
  const dragging = useRef(false);

  function clearTimer() {
    if (pressTimer.current != null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.stopPropagation();
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    onSelect();
    if (!movable) return;
    dragging.current = false;
    clearTimer();
    pressTimer.current = window.setTimeout(() => {
      dragging.current = true;
      onDragMode(true);
    }, LONG_PRESS_MS);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!movable || !dragging.current) return;
    event.stopPropagation();
    event.preventDefault();
    const next = pickFloor(event.clientX, event.clientY, objectWidth, objectHeight, gridSize, floorWidth, floorHeight);
    if (!next) return;
    onMove(next.x, next.y);
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    event.stopPropagation();
    clearTimer();
    if (dragging.current) {
      dragging.current = false;
      onDragMode(false);
    }
    try {
      (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
    } catch {
      /* already released */
    }
  }

  return (
    <div
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={(event) => {
        event.stopPropagation();
        event.preventDefault();
        if (movable) onFocus();
      }}
      style={{
        fontSize: 12,
        lineHeight: "16px",
        fontWeight: strong ? 700 : 600,
        color: selected ? "#fff" : "#111",
        whiteSpace: "nowrap",
        background: focused ? "#2563eb" : selected ? "#111827" : "rgba(255,255,255,0.92)",
        padding: "4px 8px",
        borderRadius: 4,
        border: focused ? "1px solid #1d4ed8" : selected ? "1px solid #111827" : "1px solid rgba(0,0,0,0.12)",
        cursor: movable ? "grab" : "pointer",
        userSelect: "none",
        touchAction: "none",
        boxShadow: "0 1px 4px rgba(0,0,0,0.18)",
      }}
      title={label}
    >
      {label}
    </div>
  );
}
