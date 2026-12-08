import type { LayoutLocation, LayoutOverlay, LayoutPoint, LayoutRack, LayoutZone } from "../services/erp";

const BAY1 = "#e67e22";
const BAY2 = "#3498db";
const LEVEL_SHADES = ["#1a5276", "#2980b9", "#85c1e9"];

export type RectBox = { x: number; y: number; width: number; height: number };

/**
 * 按货架 bay×level 生成库位矩形。
 */
export function buildRackLocations(rack: LayoutRack): LayoutLocation[] {
  const bayCount = Math.max(1, rack.bayCount);
  const levelCount = Math.max(1, rack.levelCount);
  const bayW = rack.width / bayCount;
  const levelH = rack.height / levelCount;
  const locations: LayoutLocation[] = [];
  for (let bay = 1; bay <= bayCount; bay += 1) {
    for (let level = 1; level <= levelCount; level += 1) {
      locations.push({
        code: `${rack.code}-B${bay}-L${level}`,
        kind: "rack_slot",
        rackCode: rack.code,
        bay,
        level,
        x: rack.x + (bay - 1) * bayW,
        y: rack.y + (levelCount - level) * levelH,
        width: bayW,
        height: levelH,
      });
    }
  }
  return locations;
}

/**
 * 按分区行列生成地堆托盘位。
 */
export function buildZoneLocations(zone: LayoutZone): LayoutLocation[] {
  const cols = Math.max(1, zone.cols);
  const rows = Math.max(1, zone.rows);
  const cellW = zone.width / cols;
  const cellH = zone.height / rows;
  const pad = Math.min(cellW, cellH) * 0.08;
  const locations: LayoutLocation[] = [];
  let index = 1;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      locations.push({
        code: `P${zone.code}-${String(index).padStart(2, "0")}`,
        kind: "floor_pallet",
        zoneCode: zone.code,
        x: zone.x + col * cellW + pad,
        y: zone.y + row * cellH + pad,
        width: cellW - pad * 2,
        height: cellH - pad * 2,
      });
      index += 1;
    }
  }
  return locations;
}

/**
 * 根据当前货架与分区重算全部库位。
 */
export function rebuildLocations(racks: LayoutRack[], zones: LayoutZone[]): LayoutLocation[] {
  return [...racks.flatMap(buildRackLocations), ...zones.flatMap(buildZoneLocations)];
}

/**
 * 货架槽位填充色：Bay1 橙、Bay2 蓝，其余按层深浅。
 */
export function rackSlotColor(bay: number, level: number) {
  if (bay === 1) return BAY1;
  if (bay === 2) return BAY2;
  return LEVEL_SHADES[(level - 1) % LEVEL_SHADES.length] ?? LEVEL_SHADES[0];
}

/**
 * 吸附到网格。
 */
export function snap(value: number, grid: number) {
  return Math.round(value / grid) * grid;
}

/**
 * 生成下一个货架编码。
 */
export function nextRackCode(racks: LayoutRack[]) {
  let max = 0;
  for (const rack of racks) {
    const match = /^R(\d+)$/i.exec(rack.code);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `R${String(max + 1).padStart(2, "0")}`;
}

/**
 * 生成下一个分区编码（A、B、C…）。
 */
export function nextZoneCode(zones: LayoutZone[]) {
  const used = new Set(zones.map((zone) => zone.code.toUpperCase()));
  for (let i = 0; i < 26; i += 1) {
    const code = String.fromCharCode(65 + i);
    if (!used.has(code)) return code;
  }
  return `Z${zones.length + 1}`;
}

/**
 * 生成装饰层唯一 id。
 */
export function nextOverlayId(overlays: LayoutOverlay[], prefix: string) {
  let max = 0;
  const re = new RegExp(`^${prefix}(\\d+)$`, "i");
  for (const row of overlays) {
    const match = re.exec(row.id);
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(2, "0")}`;
}

/**
 * 将矩形限制在画布内（宽高保持不变）。
 */
export function clampRectToCanvas(box: RectBox, canvasWidth: number, canvasHeight: number): RectBox {
  const width = Math.min(box.width, canvasWidth);
  const height = Math.min(box.height, canvasHeight);
  return {
    x: Math.min(Math.max(0, box.x), Math.max(0, canvasWidth - width)),
    y: Math.min(Math.max(0, box.y), Math.max(0, canvasHeight - height)),
    width,
    height,
  };
}

/**
 * 点是否在多边形内（射线法）。
 */
export function pointInPolygon(point: LayoutPoint, polygon: LayoutPoint[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    const intersect =
      a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y + Number.EPSILON) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

function segmentsIntersect(a1: LayoutPoint, a2: LayoutPoint, b1: LayoutPoint, b2: LayoutPoint) {
  const cross = (p: LayoutPoint, q: LayoutPoint, r: LayoutPoint) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = cross(a1, a2, b1);
  const d2 = cross(a1, a2, b2);
  const d3 = cross(b1, b2, a1);
  const d4 = cross(b1, b2, a2);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  return false;
}

/**
 * 轴对齐矩形是否与多边形相交或覆盖。
 */
export function rectHitsPolygon(box: RectBox, polygon: LayoutPoint[]) {
  if (polygon.length < 3) return false;
  const corners: LayoutPoint[] = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ];
  if (corners.some((p) => pointInPolygon(p, polygon))) return true;
  if (polygon.some((p) => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height)) {
    return true;
  }
  const edges: Array<[LayoutPoint, LayoutPoint]> = [
    [corners[0]!, corners[1]!],
    [corners[1]!, corners[2]!],
    [corners[2]!, corners[3]!],
    [corners[3]!, corners[0]!],
  ];
  for (let i = 0; i < polygon.length; i += 1) {
    const a = polygon[i]!;
    const b = polygon[(i + 1) % polygon.length]!;
    for (const [c, d] of edges) {
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

/**
 * 矩形是否命中任一禁区。
 */
export function rectHitsForbidden(box: RectBox, overlays: LayoutOverlay[]) {
  return overlays.some((row) => row.type === "forbidden" && rectHitsPolygon(box, row.points));
}

/**
 * 默认矩形禁区（四顶点多边形）。
 */
export function defaultForbiddenPolygon(x: number, y: number, width: number, height: number): LayoutPoint[] {
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}
