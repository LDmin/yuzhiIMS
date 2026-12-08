import {
  ActionList,
  Banner,
  BlockStack,
  Box,
  Button,
  ButtonGroup,
  Card,
  Checkbox,
  FormLayout,
  InlineStack,
  Modal,
  Page,
  Popover,
  Text,
  TextField,
} from "@shopify/polaris";
import {
  MaximizeIcon,
  MinimizeIcon,
  PlusIcon,
  QuestionCircleIcon,
  RedoIcon,
  SettingsIcon,
  UndoIcon,
  ViewIcon,
} from "@shopify/polaris-icons";
import { isAdminRole } from "@yuzhi/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { currentUser, qty } from "../api";
import { useI18n } from "../i18n";
import { useLoadError } from "../query";
import {
  getWarehouseLayout,
  listWarehouseStockByLocation,
  saveWarehouseLayout,
  type LayoutOverlay,
  type LayoutRack,
  type LayoutZone,
} from "../services/erp";
import { queryKeys } from "../services/keys";
import { useToast } from "../toast";
import { WarehouseCanvas, type CanvasSelection, type CanvasViewOptions } from "../warehouse/WarehouseCanvas";
import type { FocusTarget } from "../warehouse/focusTypes";
import { WarehouseScene3D } from "../warehouse/WarehouseScene3D";
import {
  clampRectToCanvas,
  defaultForbiddenPolygon,
  nextOverlayId,
  nextRackCode,
  nextZoneCode,
  rebuildLocations,
  rectHitsForbidden,
  snap,
} from "../warehouse/layoutMath";

type ViewMode = "2d" | "3d";

/** 编辑历史快照：覆盖可撤销的布局草稿字段。 */
type LayoutSnapshot = {
  width: number;
  height: number;
  gridSize: number;
  allowOutside: boolean;
  defaultRackWidth: number;
  defaultRackHeight: number;
  defaultZoneWidth: number;
  defaultZoneHeight: number;
  racks: LayoutRack[];
  zones: LayoutZone[];
  overlays: LayoutOverlay[];
};

const HISTORY_LIMIT = 80;
const ZONE_COLORS = ["#f1c40f", "#5dade2", "#e67e22", "#58d68d", "#af7ac5"];

function cloneSnapshot(snap: LayoutSnapshot): LayoutSnapshot {
  return structuredClone(snap);
}

const HELP_SECTIONS = [
  {
    titleKey: "admin.warehouses.help.commonTitle",
    itemKeys: [
      "admin.warehouses.help.common.1",
      "admin.warehouses.help.common.2",
      "admin.warehouses.help.common.3",
      "admin.warehouses.help.common.4",
      "admin.warehouses.help.common.5",
    ],
  },
  {
    titleKey: "admin.warehouses.help.2dTitle",
    itemKeys: [
      "admin.warehouses.help.2d.1",
      "admin.warehouses.help.2d.2",
      "admin.warehouses.help.2d.3",
    ],
  },
  {
    titleKey: "admin.warehouses.help.3dTitle",
    itemKeys: [
      "admin.warehouses.help.3d.1",
      "admin.warehouses.help.3d.2",
      "admin.warehouses.help.3d.3",
      "admin.warehouses.help.3d.4",
      "admin.warehouses.help.3d.5",
    ],
  },
  {
    titleKey: "admin.warehouses.help.shortcutTitle",
    itemKeys: [
      "admin.warehouses.help.shortcut.1",
      "admin.warehouses.help.shortcut.2",
      "admin.warehouses.help.shortcut.3",
      "admin.warehouses.help.shortcut.4",
    ],
  },
] as const;

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

/**
 * 仓库平面布局编辑：货架、地堆区与库位。
 */
export function WarehouseLayoutPage() {
  const { id = "" } = useParams();
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const user = currentUser();
  /** 管理员或仓管（入库/出库权限）可编辑地图。 */
  const canEditLayout = Boolean(
    user && (isAdminRole(user.role) || user.canInbound || user.canOutbound),
  );
  const query = useQuery({
    queryKey: queryKeys.warehouseLayout(id),
    queryFn: () => getWarehouseLayout(id),
    enabled: Boolean(id),
  });
  const stockQuery = useQuery({
    queryKey: queryKeys.warehouseStock(id),
    queryFn: () => listWarehouseStockByLocation(id),
    enabled: Boolean(id),
  });
  useLoadError(query.error ?? stockQuery.error, query.errorUpdatedAt || stockQuery.errorUpdatedAt, t("common.loadFailed"));

  const [width, setWidth] = useState(1200);
  const [height, setHeight] = useState(800);
  const [gridSize, setGridSize] = useState(20);
  const [allowOutside, setAllowOutside] = useState(false);
  const [defaultRackWidth, setDefaultRackWidth] = useState(200);
  const [defaultRackHeight, setDefaultRackHeight] = useState(90);
  const [defaultZoneWidth, setDefaultZoneWidth] = useState(160);
  const [defaultZoneHeight, setDefaultZoneHeight] = useState(140);
  const [overlays, setOverlays] = useState<LayoutOverlay[]>([]);
  const [racks, setRacks] = useState<LayoutRack[]>([]);
  const [zones, setZones] = useState<LayoutZone[]>([]);
  const [selection, setSelection] = useState<CanvasSelection>(null);
  const [dirty, setDirty] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("2d");
  const [codeDraft, setCodeDraft] = useState("");
  const [focus, setFocus] = useState<FocusTarget | null>(null);
  const [layoutEditing, setLayoutEditing] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [propsOpen, setPropsOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [annotationEditId, setAnnotationEditId] = useState<string | null>(null);
  const [annotationDraft, setAnnotationDraft] = useState({ text: "", detail: "" });
  const [viewOptions, setViewOptions] = useState<CanvasViewOptions>({
    showRulers: false,
    showGrid: true,
    showLocationLabels: true,
  });
  const historyRef = useRef<LayoutSnapshot[]>([]);
  const historyIndexRef = useRef(-1);
  const suppressHistoryRef = useRef(false);
  const [historyVersion, setHistoryVersion] = useState(0);

  function takeSnapshot(): LayoutSnapshot {
    return cloneSnapshot({
      width,
      height,
      gridSize,
      allowOutside,
      defaultRackWidth,
      defaultRackHeight,
      defaultZoneWidth,
      defaultZoneHeight,
      racks,
      zones,
      overlays,
    });
  }

  function applySnapshot(snap: LayoutSnapshot) {
    suppressHistoryRef.current = true;
    setWidth(snap.width);
    setHeight(snap.height);
    setGridSize(snap.gridSize);
    setAllowOutside(snap.allowOutside);
    setDefaultRackWidth(snap.defaultRackWidth);
    setDefaultRackHeight(snap.defaultRackHeight);
    setDefaultZoneWidth(snap.defaultZoneWidth);
    setDefaultZoneHeight(snap.defaultZoneHeight);
    setRacks(snap.racks);
    setZones(snap.zones);
    setOverlays(snap.overlays);
    setFocus(null);
  }

  function clearHistory() {
    historyRef.current = [];
    historyIndexRef.current = -1;
    setHistoryVersion((v) => v + 1);
  }

  function seedHistory(snap: LayoutSnapshot) {
    historyRef.current = [cloneSnapshot(snap)];
    historyIndexRef.current = 0;
    setHistoryVersion((v) => v + 1);
  }

  const canUndo = layoutEditing && historyIndexRef.current > 0;
  const canRedo = layoutEditing && historyIndexRef.current >= 0 && historyIndexRef.current < historyRef.current.length - 1;
  void historyVersion;

  function undoLayout() {
    if (historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    const snap = historyRef.current[historyIndexRef.current];
    if (!snap) return;
    applySnapshot(snap);
    setDirty(historyIndexRef.current > 0);
    setHistoryVersion((v) => v + 1);
  }

  function redoLayout() {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const snap = historyRef.current[historyIndexRef.current];
    if (!snap) return;
    applySnapshot(snap);
    setDirty(true);
    setHistoryVersion((v) => v + 1);
  }

  useEffect(() => {
    if (!query.data) return;
    suppressHistoryRef.current = true;
    setWidth(query.data.width);
    setHeight(query.data.height);
    setGridSize(query.data.gridSize);
    setAllowOutside(query.data.allowOutside ?? false);
    setDefaultRackWidth(query.data.defaultRackWidth ?? 200);
    setDefaultRackHeight(query.data.defaultRackHeight ?? 90);
    setDefaultZoneWidth(query.data.defaultZoneWidth ?? 160);
    setDefaultZoneHeight(query.data.defaultZoneHeight ?? 140);
    setOverlays(query.data.overlays ?? []);
    setRacks(
      query.data.racks.map((row) => ({
        ...row,
        rotation: row.rotation ?? 0,
      })),
    );
    setZones(query.data.zones.map((row) => ({ ...row, rotation: row.rotation ?? 0 })));
    setSelection(null);
    setFocus(null);
    setDirty(false);
    setLayoutEditing(false);
    clearHistory();
  }, [query.data]);

  useLayoutEffect(() => {
    if (!layoutEditing || suppressHistoryRef.current) {
      suppressHistoryRef.current = false;
      return;
    }
    if (!dirty) return;
    const snap = takeSnapshot();
    const current = historyRef.current[historyIndexRef.current];
    if (current && JSON.stringify(current) === JSON.stringify(snap)) return;
    const next = historyRef.current.slice(0, historyIndexRef.current + 1);
    next.push(cloneSnapshot(snap));
    while (next.length > HISTORY_LIMIT) next.shift();
    historyRef.current = next;
    historyIndexRef.current = next.length - 1;
    setHistoryVersion((v) => v + 1);
  }, [
    layoutEditing,
    dirty,
    width,
    height,
    gridSize,
    allowOutside,
    defaultRackWidth,
    defaultRackHeight,
    defaultZoneWidth,
    defaultZoneHeight,
    racks,
    zones,
    overlays,
  ]);

  function enterEditMode() {
    if (!canEditLayout) {
      toast.error(t("admin.warehouses.editDenied"));
      return;
    }
    suppressHistoryRef.current = true;
    seedHistory(takeSnapshot());
    setLayoutEditing(true);
  }

  function resetLayoutFromServer() {
    if (!query.data) return;
    suppressHistoryRef.current = true;
    setWidth(query.data.width);
    setHeight(query.data.height);
    setGridSize(query.data.gridSize);
    setAllowOutside(query.data.allowOutside ?? false);
    setDefaultRackWidth(query.data.defaultRackWidth ?? 200);
    setDefaultRackHeight(query.data.defaultRackHeight ?? 90);
    setDefaultZoneWidth(query.data.defaultZoneWidth ?? 160);
    setDefaultZoneHeight(query.data.defaultZoneHeight ?? 140);
    setOverlays(query.data.overlays ?? []);
    setRacks(query.data.racks.map((row) => ({ ...row, rotation: row.rotation ?? 0 })));
    setZones(query.data.zones.map((row) => ({ ...row, rotation: row.rotation ?? 0 })));
    setSelection(null);
    setFocus(null);
    setDirty(false);
    clearHistory();
  }

  /** 取消编辑：丢弃草稿，恢复为服务端初始数据并回到查看模式。 */
  function cancelEditMode() {
    resetLayoutFromServer();
    setLayoutEditing(false);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        if (annotationEditId) {
          setAnnotationEditId(null);
          return;
        }
        if (helpOpen) {
          setHelpOpen(false);
          return;
        }
        if (propsOpen) {
          setPropsOpen(false);
          return;
        }
        if (focus) {
          setFocus(null);
          return;
        }
        if (fullscreen) setFullscreen(false);
        return;
      }
      if (isTypingTarget(event.target)) return;
      const meta = event.metaKey || event.ctrlKey;
      if (layoutEditing && meta && event.key.toLowerCase() === "z" && !event.shiftKey) {
        event.preventDefault();
        undoLayout();
        return;
      }
      if (layoutEditing && meta && (event.key.toLowerCase() === "y" || (event.key.toLowerCase() === "z" && event.shiftKey))) {
        event.preventDefault();
        redoLayout();
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        setFullscreen((open) => !open);
        return;
      }
      if (event.key === "?" || event.key === "h" || event.key === "H") {
        event.preventDefault();
        setHelpOpen(true);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [focus, fullscreen, helpOpen, propsOpen, annotationEditId, layoutEditing, historyVersion]);

  const locations = useMemo(() => rebuildLocations(racks, zones), [racks, zones]);
  const selectedRack = selection?.type === "rack" ? racks.find((row) => row.code === selection.code) : null;
  const selectedZone = selection?.type === "zone" ? zones.find((row) => row.code === selection.code) : null;
  const selectedLocationCode = selection?.type === "location" ? selection.code : null;

  useEffect(() => {
    if (selectedRack) setCodeDraft(selectedRack.code);
    else if (selectedZone) setCodeDraft(selectedZone.code);
    else setCodeDraft("");
  }, [selectedRack?.code, selectedZone?.code]);
  const filteredStock = useMemo(() => {
    const rows = stockQuery.data ?? [];
    if (selectedLocationCode) return rows.filter((row) => row.locationCode === selectedLocationCode);
    if (selectedRack) {
      const codes = new Set(locations.filter((loc) => loc.rackCode === selectedRack.code).map((loc) => loc.code));
      return rows.filter((row) => codes.has(row.locationCode));
    }
    if (selectedZone) {
      const codes = new Set(locations.filter((loc) => loc.zoneCode === selectedZone.code).map((loc) => loc.code));
      return rows.filter((row) => codes.has(row.locationCode));
    }
    return rows.slice(0, 40);
  }, [stockQuery.data, selectedLocationCode, selectedRack, selectedZone, locations]);
  const stockTitle = selectedLocationCode
    ? t("admin.warehouses.stockAtLocation", { code: selectedLocationCode })
    : selectedRack
      ? t("admin.warehouses.stockAtRack", { code: selectedRack.code })
      : selectedZone
        ? t("admin.warehouses.stockAtZone", { code: selectedZone.code })
        : t("admin.warehouses.stockOverview");
  const stockByLocation = useMemo(() => {
    const map: Record<string, number> = {};
    for (const row of stockQuery.data ?? []) {
      map[row.locationCode] = (map[row.locationCode] ?? 0) + row.onHand;
    }
    return map;
  }, [stockQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () =>
      saveWarehouseLayout(id, {
        width,
        height,
        gridSize,
        allowOutside,
        defaultRackWidth,
        defaultRackHeight,
        defaultZoneWidth,
        defaultZoneHeight,
        overlays,
        racks: racks.map(({ id: _id, ...row }) => row),
        zones: zones.map(({ id: _id, ...row }) => row),
        locations: locations.map((loc) => ({
          code: loc.code,
          kind: loc.kind,
          rackCode: loc.rackCode,
          zoneCode: loc.zoneCode,
          bay: loc.bay,
          level: loc.level,
          x: loc.x,
          y: loc.y,
          width: loc.width,
          height: loc.height,
        })),
      }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.warehouseLayout(id), data);
      void queryClient.invalidateQueries({ queryKey: queryKeys.warehouses });
      setDirty(false);
      setFocus(null);
      setLayoutEditing(false);
      clearHistory();
      toast.success(t("common.saved"));
    },
  });

  function markDirty() {
    setDirty(true);
  }

  function placeBox(box: { x: number; y: number; width: number; height: number }) {
    const snapped = {
      ...box,
      x: snap(box.x, gridSize),
      y: snap(box.y, gridSize),
    };
    const bounded = allowOutside ? snapped : clampRectToCanvas(snapped, width, height);
    if (rectHitsForbidden(bounded, overlays)) {
      toast.error(t("admin.warehouses.forbiddenHit"));
      return null;
    }
    return bounded;
  }

  function addRack() {
    const code = nextRackCode(racks);
    const placed = placeBox({
      x: 40 + racks.length * 20,
      y: 40 + racks.length * 20,
      width: defaultRackWidth,
      height: defaultRackHeight,
    });
    if (!placed) return;
    setRacks((prev) => [
      ...prev,
      {
        code,
        x: placed.x,
        y: placed.y,
        width: placed.width,
        height: placed.height,
        rotation: 0,
        bayCount: 2,
        levelCount: 3,
      },
    ]);
    setSelection({ type: "rack", code });
    setFocus(null);
    markDirty();
  }

  function addZone() {
    const code = nextZoneCode(zones);
    const placed = placeBox({
      x: 420 + zones.length * 20,
      y: 180 + zones.length * 20,
      width: defaultZoneWidth,
      height: defaultZoneHeight,
    });
    if (!placed) return;
    setZones((prev) => [
      ...prev,
      {
        code,
        name: `Zone ${code}`,
        color: ZONE_COLORS[prev.length % ZONE_COLORS.length] ?? "#f1c40f",
        x: placed.x,
        y: placed.y,
        width: placed.width,
        height: placed.height,
        cols: 2,
        rows: 2,
        rotation: 0,
      },
    ]);
    setSelection({ type: "zone", code });
    setFocus(null);
    markDirty();
  }

  function addLine() {
    const id = nextOverlayId(overlays, "LN");
    const x1 = snap(80, gridSize);
    const y1 = snap(80, gridSize);
    const next: LayoutOverlay = { id, type: "line", x1, y1, x2: x1 + 160, y2: y1, stroke: "#64748b" };
    setOverlays((prev) => [...prev, next]);
    setSelection({ type: "overlay", id });
    markDirty();
  }

  function addCircle() {
    const id = nextOverlayId(overlays, "CR");
    const placed = placeBox({ x: 120, y: 120, width: 80, height: 80 });
    if (!placed) return;
    const next: LayoutOverlay = {
      id,
      type: "circle",
      x: placed.x + placed.width / 2,
      y: placed.y + placed.height / 2,
      radius: Math.min(placed.width, placed.height) / 2,
      stroke: "#64748b",
      fill: "#94a3b833",
    };
    setOverlays((prev) => [...prev, next]);
    setSelection({ type: "overlay", id });
    markDirty();
  }

  function addForbidden() {
    const id = nextOverlayId(overlays, "FZ");
    const box = allowOutside
      ? { x: snap(200, gridSize), y: snap(200, gridSize), width: 120, height: 100 }
      : clampRectToCanvas({ x: 200, y: 200, width: 120, height: 100 }, width, height);
    const next: LayoutOverlay = {
      id,
      type: "forbidden",
      label: `${t("admin.warehouses.forbiddenLabel")} ${id}`,
      points: defaultForbiddenPolygon(box.x, box.y, box.width, box.height),
    };
    setOverlays((prev) => [...prev, next]);
    setSelection({ type: "overlay", id });
    markDirty();
  }

  function openAnnotationEditor(id: string) {
    const row = overlays.find((item) => item.id === id && item.type === "annotation");
    if (!row || row.type !== "annotation") return;
    setAnnotationEditId(id);
    setAnnotationDraft({ text: row.text, detail: row.detail ?? "" });
  }

  function saveAnnotationEditor() {
    if (!annotationEditId) return;
    const row = overlays.find((item) => item.id === annotationEditId && item.type === "annotation");
    if (!row || row.type !== "annotation") {
      setAnnotationEditId(null);
      return;
    }
    const text = annotationDraft.text.trim() || t("admin.warehouses.annotationDefault");
    replaceOverlay(annotationEditId, {
      ...row,
      text,
      detail: annotationDraft.detail.trim(),
    });
    setAnnotationEditId(null);
  }

  function addAnnotation() {
    const id = nextOverlayId(overlays, "AN");
    const next: LayoutOverlay = {
      id,
      type: "annotation",
      x: snap(60 + overlays.length * 12, gridSize),
      y: snap(60 + overlays.length * 12, gridSize),
      text: t("admin.warehouses.annotationDefault"),
      detail: "",
    };
    setOverlays((prev) => [...prev, next]);
    setSelection({ type: "overlay", id });
    setAnnotationEditId(id);
    setAnnotationDraft({ text: next.text, detail: "" });
    markDirty();
  }

  function patchRack(code: string, patch: Partial<LayoutRack>) {
    setRacks((prev) =>
      prev.map((row) => {
        if (row.code !== code) return row;
        const merged = { ...row, ...patch };
        const boxed = placeBox({ x: merged.x, y: merged.y, width: merged.width, height: merged.height });
        if (!boxed) return row;
        return { ...merged, x: boxed.x, y: boxed.y, width: boxed.width, height: boxed.height };
      }),
    );
    markDirty();
  }

  function patchZone(code: string, patch: Partial<LayoutZone>) {
    setZones((prev) =>
      prev.map((row) => {
        if (row.code !== code) return row;
        const merged = { ...row, ...patch };
        const boxed = placeBox({ x: merged.x, y: merged.y, width: merged.width, height: merged.height });
        if (!boxed) return row;
        return { ...merged, x: boxed.x, y: boxed.y, width: boxed.width, height: boxed.height };
      }),
    );
    markDirty();
  }

  function replaceOverlay(id: string, next: LayoutOverlay) {
    if (next.type === "circle") {
      const box = {
        x: next.x - next.radius,
        y: next.y - next.radius,
        width: next.radius * 2,
        height: next.radius * 2,
      };
      if (!allowOutside) {
        const clamped = clampRectToCanvas(box, width, height);
        next = {
          ...next,
          x: clamped.x + clamped.width / 2,
          y: clamped.y + clamped.height / 2,
          radius: Math.min(clamped.width, clamped.height) / 2,
        };
      }
    }
    setOverlays((prev) => prev.map((row) => (row.id === id ? next : row)));
    markDirty();
  }

  function renameRack(oldCode: string, nextRaw: string) {
    const next = nextRaw.trim().toUpperCase();
    if (!next || next === oldCode) {
      setCodeDraft(oldCode);
      return;
    }
    if (next === "DEFAULT") {
      toast.error(t("admin.warehouses.renameReserved"));
      setCodeDraft(oldCode);
      return;
    }
    if (racks.some((row) => row.code.toUpperCase() === next)) {
      toast.error(t("admin.warehouses.renameDuplicate"));
      setCodeDraft(oldCode);
      return;
    }
    setRacks((prev) => prev.map((row) => (row.code === oldCode ? { ...row, code: next } : row)));
    setSelection({ type: "rack", code: next });
    if (focus?.type === "rack" && focus.code === oldCode) setFocus({ type: "rack", code: next });
    setCodeDraft(next);
    markDirty();
  }

  function renameZone(oldCode: string, nextRaw: string) {
    const next = nextRaw.trim().toUpperCase();
    if (!next || next === oldCode) {
      setCodeDraft(oldCode);
      return;
    }
    if (next === "DEFAULT") {
      toast.error(t("admin.warehouses.renameReserved"));
      setCodeDraft(oldCode);
      return;
    }
    if (zones.some((row) => row.code.toUpperCase() === next)) {
      toast.error(t("admin.warehouses.renameDuplicate"));
      setCodeDraft(oldCode);
      return;
    }
    setZones((prev) => prev.map((row) => (row.code === oldCode ? { ...row, code: next } : row)));
    setSelection({ type: "zone", code: next });
    if (focus?.type === "zone" && focus.code === oldCode) setFocus({ type: "zone", code: next });
    setCodeDraft(next);
    markDirty();
  }

  function removeSelected() {
    if (!selection) return;
    if (selection.type === "rack") setRacks((prev) => prev.filter((row) => row.code !== selection.code));
    else if (selection.type === "zone") setZones((prev) => prev.filter((row) => row.code !== selection.code));
    else if (selection.type === "overlay") setOverlays((prev) => prev.filter((row) => row.id !== selection.id));
    else return;
    setSelection(null);
    setFocus(null);
    markDirty();
  }

  const selectedOverlay =
    selection?.type === "overlay" ? overlays.find((row) => row.id === selection.id) ?? null : null;

  function rotateRack(code: string, rotation: number) {
    patchRack(code, { rotation });
  }

  function rotateZone(code: string, rotation: number) {
    patchZone(code, { rotation });
  }

  return (
    <Page
      fullWidth
      title={query.data ? `${query.data.warehouse.code} · ${query.data.warehouse.name}` : t("admin.warehouses.layout")}
      backAction={{ content: t("admin.menu.warehouses"), onAction: () => navigate("/warehouses") }}
      primaryAction={
        layoutEditing
          ? {
              content: t("common.save"),
              onAction: () => void saveMutation.mutateAsync().catch((error: Error) => toast.error(error.message)),
              loading: saveMutation.isPending,
              disabled: !dirty && !saveMutation.isPending,
            }
          : canEditLayout
            ? {
                content: t("admin.warehouses.enterEdit"),
                onAction: enterEditMode,
              }
            : undefined
      }
      secondaryActions={
        layoutEditing
          ? [{ content: t("admin.warehouses.cancelEdit"), onAction: cancelEditMode }]
          : undefined
      }
    >
      <BlockStack gap="400">
        {dirty ? <Banner tone="info">{t("admin.warehouses.unsaved")}</Banner> : null}
        <div
          style={
            fullscreen
              ? {
                  position: "fixed",
                  inset: 0,
                  zIndex: 520,
                  display: "grid",
                  gridTemplateColumns: "minmax(0, 1fr) 300px",
                  gridTemplateRows: "minmax(0, 1fr)",
                  gap: 16,
                  padding: 16,
                  boxSizing: "border-box",
                  background: "var(--p-color-bg-surface, #fff)",
                  alignItems: "stretch",
                }
              : { display: "grid", gridTemplateColumns: "minmax(0, 1fr) 300px", gap: 16, alignItems: "start" }
          }
        >
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              minHeight: 0,
              minWidth: 0,
              height: fullscreen ? "100%" : undefined,
              background: "var(--p-color-bg-surface, #fff)",
              border: "1px solid var(--p-color-border-secondary, #e3e3e3)",
              borderRadius: 12,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                flex: "0 0 auto",
                padding: "10px 12px",
                borderBottom: "1px solid var(--p-color-border-secondary, #e3e3e3)",
                background: "var(--p-color-bg-surface, #fff)",
                zIndex: 1,
              }}
            >
              <InlineStack align="space-between" blockAlign="center" wrap={false} gap="300">
                <InlineStack gap="200" wrap={false} blockAlign="center">
                  {layoutEditing ? (
                    <ButtonGroup variant="segmented">
                      <Button
                        icon={UndoIcon}
                        disabled={!canUndo}
                        onClick={undoLayout}
                        accessibilityLabel={t("admin.warehouses.undo")}
                      />
                      <Button
                        icon={RedoIcon}
                        disabled={!canRedo}
                        onClick={redoLayout}
                        accessibilityLabel={t("admin.warehouses.redo")}
                      />
                    </ButtonGroup>
                  ) : null}
                  <ButtonGroup variant="segmented">
                    <Button
                      pressed={viewMode === "2d"}
                      onClick={() => {
                        setViewMode("2d");
                        setFocus(null);
                      }}
                    >
                      {t("admin.warehouses.view2d")}
                    </Button>
                    <Button
                      pressed={viewMode === "3d"}
                      onClick={() => {
                        setViewMode("3d");
                        setFocus(null);
                      }}
                    >
                      {t("admin.warehouses.view3d")}
                    </Button>
                  </ButtonGroup>
                </InlineStack>
                <InlineStack gap="200" wrap={false}>
                  {layoutEditing ? (
                    <Button icon={SettingsIcon} onClick={() => setPropsOpen(true)}>
                      {t("admin.warehouses.props")}
                    </Button>
                  ) : null}
                  <Popover
                    active={displayOpen}
                    preferredAlignment="right"
                    onClose={() => setDisplayOpen(false)}
                    activator={
                      <Button icon={ViewIcon} onClick={() => setDisplayOpen((open) => !open)} disclosure>
                        {t("admin.warehouses.display")}
                      </Button>
                    }
                  >
                    <Box padding="300" minWidth="220px">
                      <BlockStack gap="200">
                        <Text as="h3" variant="headingSm">
                          {t("admin.warehouses.displayTitle")}
                        </Text>
                        <Checkbox
                          label={t("admin.warehouses.showRulers")}
                          checked={viewOptions.showRulers}
                          onChange={(checked) => setViewOptions((prev) => ({ ...prev, showRulers: checked }))}
                        />
                        <Checkbox
                          label={t("admin.warehouses.showGrid")}
                          checked={viewOptions.showGrid}
                          onChange={(checked) => setViewOptions((prev) => ({ ...prev, showGrid: checked }))}
                        />
                        <Checkbox
                          label={t("admin.warehouses.showLocationLabels")}
                          checked={viewOptions.showLocationLabels}
                          onChange={(checked) => setViewOptions((prev) => ({ ...prev, showLocationLabels: checked }))}
                        />
                      </BlockStack>
                    </Box>
                  </Popover>
                  {layoutEditing ? (
                  <Popover
                    active={addOpen}
                    preferredAlignment="right"
                    onClose={() => setAddOpen(false)}
                    activator={
                      <Button icon={PlusIcon} onClick={() => setAddOpen((open) => !open)} disclosure>
                        {t("admin.warehouses.addUnit")}
                      </Button>
                    }
                  >
                    <ActionList
                      actionRole="menuitem"
                      sections={[
                        {
                          title: t("admin.warehouses.addMenu"),
                          items: [
                            {
                              content: t("admin.warehouses.addRack"),
                              onAction: () => {
                                setAddOpen(false);
                                addRack();
                              },
                            },
                            {
                              content: t("admin.warehouses.addZone"),
                              onAction: () => {
                                setAddOpen(false);
                                addZone();
                              },
                            },
                            {
                              content: t("admin.warehouses.addLine"),
                              onAction: () => {
                                setAddOpen(false);
                                addLine();
                              },
                            },
                            {
                              content: t("admin.warehouses.addCircle"),
                              onAction: () => {
                                setAddOpen(false);
                                addCircle();
                              },
                            },
                            {
                              content: t("admin.warehouses.addForbidden"),
                              onAction: () => {
                                setAddOpen(false);
                                addForbidden();
                              },
                            },
                            {
                              content: t("admin.warehouses.addAnnotation"),
                              onAction: () => {
                                setAddOpen(false);
                                addAnnotation();
                              },
                            },
                          ],
                        },
                      ]}
                    />
                  </Popover>
                  ) : null}
                  <Button icon={QuestionCircleIcon} onClick={() => setHelpOpen(true)}>
                    {t("admin.warehouses.help")}
                  </Button>
                  <Button
                    icon={fullscreen ? MinimizeIcon : MaximizeIcon}
                    onClick={() => setFullscreen((open) => !open)}
                  >
                    {fullscreen ? t("admin.warehouses.exitFullscreen") : t("admin.warehouses.fullscreen")}
                  </Button>
                </InlineStack>
              </InlineStack>
            </div>
            <div
              style={{
                flex: "1 1 auto",
                minHeight: fullscreen ? 0 : 520,
                height: fullscreen ? undefined : "calc(100vh - 270px)",
              }}
            >
              {viewMode === "2d" ? (
                <WarehouseCanvas
                  width={width}
                  height={height}
                  gridSize={gridSize}
                  racks={racks}
                  zones={zones}
                  locations={locations}
                  overlays={overlays}
                  selection={selection}
                  focus={focus}
                  editable={layoutEditing}
                  view={viewOptions}
                  onSelect={setSelection}
                  onFocus={setFocus}
                  onMoveRack={(code, x, y) => patchRack(code, { x, y })}
                  onMoveZone={(code, x, y) => patchZone(code, { x, y })}
                  onMoveOverlay={replaceOverlay}
                  onEditAnnotation={openAnnotationEditor}
                  onRotateRack={rotateRack}
                  onRotateZone={rotateZone}
                />
              ) : (
                <Suspense
                  fallback={
                    <div style={{ display: "grid", placeItems: "center", height: "100%" }}>
                      <Text as="p" tone="subdued">
                        {t("admin.warehouses.preview3dLoading")}
                      </Text>
                    </div>
                  }
                >
                  <WarehouseScene3D
                    floorWidth={width}
                    floorHeight={height}
                    gridSize={gridSize}
                    racks={racks}
                    zones={zones}
                    locations={locations}
                    overlays={overlays}
                    selection={selection}
                    focus={focus}
                    editable={layoutEditing}
                    onSelect={setSelection}
                    onFocus={setFocus}
                    onMoveRack={(code, x, y) => patchRack(code, { x, y })}
                    onMoveZone={(code, x, y) => patchZone(code, { x, y })}
                    onRotateRack={rotateRack}
                    onRotateZone={rotateZone}
                    stockByLocation={stockByLocation}
                  />
                </Suspense>
              )}
            </div>
          </div>
          <div
            style={
              fullscreen
                ? { maxHeight: "100%", overflow: "auto", minHeight: 0 }
                : undefined
            }
          >
          <BlockStack gap="400">
            {!selection ? (
              <Card>
                <BlockStack gap="200">
                  <Text as="h2" variant="headingSm">
                    {t("admin.warehouses.infoTitle")}
                  </Text>
                  <Text as="p" tone="subdued">
                    {t("admin.warehouses.noSelection")}
                  </Text>
                </BlockStack>
              </Card>
            ) : null}

            {layoutEditing && selectedRack ? (
              <Card>
                <BlockStack gap="300">
                  <Text as="h2" variant="headingSm">
                    {t("admin.warehouses.rack")} · {selectedRack.code}
                  </Text>
                  <FormLayout>
                    <TextField
                      label={t("admin.warehouses.code")}
                      value={codeDraft}
                      onChange={setCodeDraft}
                      onBlur={() => renameRack(selectedRack.code, codeDraft)}
                      autoComplete="off"
                      helpText={t("admin.warehouses.codeHelp")}
                    />
                    <TextField
                      label={t("admin.warehouses.bayCount")}
                      type="number"
                      value={String(selectedRack.bayCount)}
                      onChange={(value) => patchRack(selectedRack.code, { bayCount: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.levelCount")}
                      type="number"
                      value={String(selectedRack.levelCount)}
                      onChange={(value) => patchRack(selectedRack.code, { levelCount: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.width")}
                      type="number"
                      min={1}
                      value={String(selectedRack.width)}
                      onChange={(value) => patchRack(selectedRack.code, { width: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.height")}
                      type="number"
                      min={1}
                      value={String(selectedRack.height)}
                      onChange={(value) => patchRack(selectedRack.code, { height: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.rotation")}
                      type="number"
                      step={1}
                      suffix="°"
                      value={String(Math.round((selectedRack.rotation ?? 0) * 100) / 100)}
                      onChange={(value) => {
                        const next = Number(value);
                        if (!Number.isFinite(next)) return;
                        patchRack(selectedRack.code, { rotation: ((next % 360) + 360) % 360 });
                      }}
                      autoComplete="off"
                      helpText={t("admin.warehouses.rotationHelp")}
                    />
                  </FormLayout>
                  <Button tone="critical" onClick={removeSelected}>
                    {t("common.delete")}
                  </Button>
                </BlockStack>
              </Card>
            ) : null}

            {!layoutEditing && selectedRack ? (
              <Card>
                <BlockStack gap="200">
                  <Text as="h2" variant="headingSm">
                    {t("admin.warehouses.rack")} · {selectedRack.code}
                  </Text>
                  <Text as="p" tone="subdued">
                    {t("admin.warehouses.bayCount")}: {selectedRack.bayCount} · {t("admin.warehouses.levelCount")}:{" "}
                    {selectedRack.levelCount}
                  </Text>
                  <Text as="p" tone="subdued">
                    {t("admin.warehouses.locationCount", {
                      count: locations.filter((loc) => loc.rackCode === selectedRack.code).length,
                    })}
                  </Text>
                </BlockStack>
              </Card>
            ) : null}

            {layoutEditing && selectedZone ? (
              <Card>
                <BlockStack gap="300">
                  <Text as="h2" variant="headingSm">
                    {t("admin.warehouses.zone")} · {selectedZone.code}
                  </Text>
                  <FormLayout>
                    <TextField
                      label={t("admin.warehouses.code")}
                      value={codeDraft}
                      onChange={setCodeDraft}
                      onBlur={() => renameZone(selectedZone.code, codeDraft)}
                      autoComplete="off"
                      helpText={t("admin.warehouses.codeHelp")}
                    />
                    <TextField
                      label={t("admin.customers.col.name")}
                      value={selectedZone.name}
                      onChange={(value) => patchZone(selectedZone.code, { name: value })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.cols")}
                      type="number"
                      value={String(selectedZone.cols)}
                      onChange={(value) => patchZone(selectedZone.code, { cols: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.rows")}
                      type="number"
                      value={String(selectedZone.rows)}
                      onChange={(value) => patchZone(selectedZone.code, { rows: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.width")}
                      type="number"
                      min={1}
                      value={String(selectedZone.width)}
                      onChange={(value) => patchZone(selectedZone.code, { width: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.height")}
                      type="number"
                      min={1}
                      value={String(selectedZone.height)}
                      onChange={(value) => patchZone(selectedZone.code, { height: Math.max(1, Number(value) || 1) })}
                      autoComplete="off"
                    />
                    <TextField
                      label={t("admin.warehouses.rotation")}
                      type="number"
                      step={1}
                      suffix="°"
                      value={String(Math.round((selectedZone.rotation ?? 0) * 100) / 100)}
                      onChange={(value) => {
                        const next = Number(value);
                        if (!Number.isFinite(next)) return;
                        patchZone(selectedZone.code, { rotation: ((next % 360) + 360) % 360 });
                      }}
                      autoComplete="off"
                      helpText={t("admin.warehouses.rotationHelp")}
                    />
                  </FormLayout>
                  <Button tone="critical" onClick={removeSelected}>
                    {t("common.delete")}
                  </Button>
                </BlockStack>
              </Card>
            ) : null}

            {!layoutEditing && selectedZone ? (
              <Card>
                <BlockStack gap="200">
                  <Text as="h2" variant="headingSm">
                    {t("admin.warehouses.zone")} · {selectedZone.code}
                  </Text>
                  <Text as="p">{selectedZone.name}</Text>
                  <Text as="p" tone="subdued">
                    {t("admin.warehouses.cols")}: {selectedZone.cols} · {t("admin.warehouses.rows")}: {selectedZone.rows}
                  </Text>
                  <Text as="p" tone="subdued">
                    {t("admin.warehouses.locationCount", {
                      count: locations.filter((loc) => loc.zoneCode === selectedZone.code).length,
                    })}
                  </Text>
                </BlockStack>
              </Card>
            ) : null}

            {selectedOverlay ? (
              <Card>
                <BlockStack gap="300">
                  <Text as="h2" variant="headingSm">
                    {t("admin.warehouses.overlay")} · {selectedOverlay.id}
                  </Text>
                  {selectedOverlay.type === "annotation" ? (
                    <BlockStack gap="200">
                      <Text as="p" variant="bodyMd">
                        ? {selectedOverlay.text}
                      </Text>
                      {selectedOverlay.detail ? (
                        <Text as="p" tone="subdued" variant="bodySm">
                          {selectedOverlay.detail}
                        </Text>
                      ) : null}
                      {layoutEditing ? (
                        <Button onClick={() => openAnnotationEditor(selectedOverlay.id)}>
                          {t("admin.warehouses.annotationEditTitle")}
                        </Button>
                      ) : null}
                    </BlockStack>
                  ) : null}
                  {layoutEditing && selectedOverlay.type === "forbidden" ? (
                    <TextField
                      label={t("admin.warehouses.addForbidden")}
                      value={selectedOverlay.label ?? ""}
                      onChange={(value) => replaceOverlay(selectedOverlay.id, { ...selectedOverlay, label: value })}
                      autoComplete="off"
                    />
                  ) : null}
                  {!layoutEditing && selectedOverlay.type === "forbidden" ? (
                    <Text as="p">{selectedOverlay.label ?? selectedOverlay.id}</Text>
                  ) : null}
                  {layoutEditing && selectedOverlay.type === "circle" ? (
                    <TextField
                      label="R"
                      type="number"
                      min={1}
                      value={String(selectedOverlay.radius)}
                      onChange={(value) =>
                        replaceOverlay(selectedOverlay.id, {
                          ...selectedOverlay,
                          radius: Math.max(1, Number(value) || 1),
                        })
                      }
                      autoComplete="off"
                    />
                  ) : null}
                  <Text as="p" tone="subdued" variant="bodySm">
                    {selectedOverlay.type}
                  </Text>
                  {layoutEditing ? (
                    <Button tone="critical" onClick={removeSelected}>
                      {t("common.delete")}
                    </Button>
                  ) : null}
                </BlockStack>
              </Card>
            ) : null}

            {selectedLocationCode ? (
              <Card>
                <BlockStack gap="200">
                  <Text as="h2" variant="headingSm">
                    {t("admin.orders.location")} · {selectedLocationCode}
                  </Text>
                  {layoutEditing ? (
                    <Text as="p" tone="subdued">
                      {t("admin.warehouses.locationCodeHint")}
                    </Text>
                  ) : null}
                </BlockStack>
              </Card>
            ) : null}

            {!layoutEditing ? (
              <Card>
                <BlockStack gap="300">
                  <Text as="h2" variant="headingSm">
                    {selection ? t("admin.warehouses.stockProducts") : stockTitle}
                  </Text>
                  {filteredStock.length ? (
                    filteredStock.map((row) => (
                      <InlineStack key={`${row.locationId}-${row.sku}`} gap="200" align="space-between">
                        <Text as="span" variant="bodySm">
                          {selectedLocationCode
                            ? `${row.sku} ${row.name}`
                            : `${row.locationCode} · ${row.sku} ${row.name}`}
                        </Text>
                        <Text as="span" variant="bodySm" fontWeight="semibold">
                          {qty(row.onHand)}
                        </Text>
                      </InlineStack>
                    ))
                  ) : (
                    <Text as="p" tone="subdued">
                      {t("admin.warehouses.stockEmpty")}
                    </Text>
                  )}
                </BlockStack>
              </Card>
            ) : null}
          </BlockStack>
          </div>
        </div>
      </BlockStack>

      <Modal
        open={Boolean(annotationEditId)}
        onClose={() => setAnnotationEditId(null)}
        title={t("admin.warehouses.annotationEditTitle")}
        primaryAction={{ content: t("common.save"), onAction: saveAnnotationEditor }}
        secondaryActions={[{ content: t("admin.warehouses.helpClose"), onAction: () => setAnnotationEditId(null) }]}
      >
        <Modal.Section>
          <FormLayout>
            <TextField
              label={t("admin.warehouses.annotationTitle")}
              value={annotationDraft.text}
              onChange={(value) => setAnnotationDraft((prev) => ({ ...prev, text: value }))}
              autoComplete="off"
              prefix="?"
            />
            <TextField
              label={t("admin.warehouses.annotationDetail")}
              value={annotationDraft.detail}
              onChange={(value) => setAnnotationDraft((prev) => ({ ...prev, detail: value }))}
              multiline={4}
              autoComplete="off"
              helpText={t("admin.warehouses.annotationDetailHelp")}
            />
          </FormLayout>
        </Modal.Section>
      </Modal>

      <Modal
        open={propsOpen}
        onClose={() => setPropsOpen(false)}
        title={t("admin.warehouses.propsTitle")}
        primaryAction={{
          content: t("common.save"),
          onAction: () => {
            setPropsOpen(false);
            markDirty();
          },
        }}
        secondaryActions={[{ content: t("admin.warehouses.helpClose"), onAction: () => setPropsOpen(false) }]}
      >
        <Modal.Section>
          <FormLayout>
            <FormLayout.Group>
              <TextField
                label={t("admin.warehouses.width")}
                type="number"
                min={100}
                value={String(width)}
                onChange={(value) => setWidth(Math.max(100, Number(value) || 100))}
                autoComplete="off"
              />
              <TextField
                label={t("admin.warehouses.height")}
                type="number"
                min={100}
                value={String(height)}
                onChange={(value) => setHeight(Math.max(100, Number(value) || 100))}
                autoComplete="off"
              />
            </FormLayout.Group>
            <TextField
              label={t("admin.warehouses.gridSize")}
              type="number"
              min={5}
              value={String(gridSize)}
              onChange={(value) => setGridSize(Math.max(5, Number(value) || 5))}
              autoComplete="off"
            />
            <FormLayout.Group>
              <TextField
                label={`${t("admin.warehouses.defaultRackSize")} W`}
                type="number"
                min={20}
                value={String(defaultRackWidth)}
                onChange={(value) => setDefaultRackWidth(Math.max(20, Number(value) || 20))}
                autoComplete="off"
              />
              <TextField
                label={`${t("admin.warehouses.defaultRackSize")} H`}
                type="number"
                min={20}
                value={String(defaultRackHeight)}
                onChange={(value) => setDefaultRackHeight(Math.max(20, Number(value) || 20))}
                autoComplete="off"
              />
            </FormLayout.Group>
            <FormLayout.Group>
              <TextField
                label={`${t("admin.warehouses.defaultZoneSize")} W`}
                type="number"
                min={20}
                value={String(defaultZoneWidth)}
                onChange={(value) => setDefaultZoneWidth(Math.max(20, Number(value) || 20))}
                autoComplete="off"
              />
              <TextField
                label={`${t("admin.warehouses.defaultZoneSize")} H`}
                type="number"
                min={20}
                value={String(defaultZoneHeight)}
                onChange={(value) => setDefaultZoneHeight(Math.max(20, Number(value) || 20))}
                autoComplete="off"
              />
            </FormLayout.Group>
            <Checkbox
              label={t("admin.warehouses.allowOutside")}
              helpText={t("admin.warehouses.allowOutsideHelp")}
              checked={allowOutside}
              onChange={setAllowOutside}
            />
          </FormLayout>
        </Modal.Section>
      </Modal>

      <Modal
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title={t("admin.warehouses.helpTitle")}
        primaryAction={{ content: t("admin.warehouses.helpClose"), onAction: () => setHelpOpen(false) }}
      >
        <Modal.Section>
          <BlockStack gap="400">
            {HELP_SECTIONS.map((section) => (
              <BlockStack key={section.titleKey} gap="200">
                <Text as="h3" variant="headingSm">
                  {t(section.titleKey)}
                </Text>
                <BlockStack gap="100">
                  {section.itemKeys.map((key) => (
                    <Text as="p" key={key} variant="bodyMd">
                      · {t(key)}
                    </Text>
                  ))}
                </BlockStack>
              </BlockStack>
            ))}
          </BlockStack>
        </Modal.Section>
      </Modal>
    </Page>
  );
}
