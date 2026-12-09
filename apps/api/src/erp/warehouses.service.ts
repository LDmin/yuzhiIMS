import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client";
import { num } from "../common/numbers";
import { PrismaService } from "../prisma/prisma.module";
import { DEFAULT_LOCATION_CODE, ensureDefaultLocation } from "./balance";
import { assertTenantWarehouse, requireCompanyId, type TenantScope } from "../company/tenant";

type LayoutPoint = { x: number; y: number };
type LayoutOverlay =
  | { id: string; type: "line"; x1: number; y1: number; x2: number; y2: number; stroke?: string }
  | { id: string; type: "circle"; x: number; y: number; radius: number; stroke?: string; fill?: string }
  | { id: string; type: "forbidden"; points: LayoutPoint[]; label?: string }
  | { id: string; type: "annotation"; x: number; y: number; text: string; detail?: string };

function asOverlays(value: unknown): LayoutOverlay[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is LayoutOverlay => Boolean(row && typeof row === "object" && "type" in row && "id" in row));
}

function pointInPolygon(point: LayoutPoint, polygon: LayoutPoint[]) {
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
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function rectHitsPolygon(box: { x: number; y: number; width: number; height: number }, polygon: LayoutPoint[]) {
  if (polygon.length < 3) return false;
  const corners: LayoutPoint[] = [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ];
  if (corners.some((p) => pointInPolygon(p, polygon))) return true;
  if (polygon.some((p) => p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height)) return true;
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

export interface WarehouseInput {
  code: string;
  name: string;
}

export interface LayoutRackInput {
  id?: string;
  code: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  bayCount?: number;
  levelCount?: number;
}

export interface LayoutZoneInput {
  id?: string;
  code: string;
  name: string;
  color?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  cols?: number;
  rows?: number;
}

export interface LayoutLocationInput {
  id?: string;
  code: string;
  kind: "rack_slot" | "floor_pallet";
  rackCode?: string | null;
  zoneCode?: string | null;
  bay?: number | null;
  level?: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutSaveInput {
  width?: number;
  height?: number;
  gridSize?: number;
  allowOutside?: boolean;
  defaultRackWidth?: number;
  defaultRackHeight?: number;
  defaultZoneWidth?: number;
  defaultZoneHeight?: number;
  overlays?: LayoutOverlay[];
  racks: LayoutRackInput[];
  zones: LayoutZoneInput[];
  locations: LayoutLocationInput[];
}

const BAY1 = "#e67e22";
const BAY2 = "#3498db";
const LEVEL_SHADES = ["#1a5276", "#2980b9", "#85c1e9"];

/**
 * 按货架 bay/level 生成库位矩形坐标。
 */
export function buildRackLocations(rack: {
  code: string;
  x: number;
  y: number;
  width: number;
  height: number;
  bayCount: number;
  levelCount: number;
}) {
  const bayCount = Math.max(1, rack.bayCount);
  const levelCount = Math.max(1, rack.levelCount);
  const bayW = rack.width / bayCount;
  const levelH = rack.height / levelCount;
  const locations: Array<{
    code: string;
    kind: "rack_slot";
    bay: number;
    level: number;
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
  }> = [];
  for (let bay = 1; bay <= bayCount; bay += 1) {
    for (let level = 1; level <= levelCount; level += 1) {
      const shade = LEVEL_SHADES[(level - 1) % LEVEL_SHADES.length] ?? LEVEL_SHADES[0];
      locations.push({
        code: `${rack.code}-B${bay}-L${level}`,
        kind: "rack_slot",
        bay,
        level,
        x: rack.x + (bay - 1) * bayW,
        y: rack.y + (levelCount - level) * levelH,
        width: bayW,
        height: levelH,
        color: bay === 1 ? BAY1 : bay === 2 ? BAY2 : shade,
      });
    }
  }
  return locations;
}

/**
 * 按分区行列生成地堆托盘位。
 */
export function buildZoneLocations(zone: {
  code: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
}) {
  const cols = Math.max(1, zone.cols);
  const rows = Math.max(1, zone.rows);
  const cellW = zone.width / cols;
  const cellH = zone.height / rows;
  const pad = Math.min(cellW, cellH) * 0.08;
  const locations: Array<{
    code: string;
    kind: "floor_pallet";
    x: number;
    y: number;
    width: number;
    height: number;
  }> = [];
  let index = 1;
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      locations.push({
        code: `P${zone.code}-${String(index).padStart(2, "0")}`,
        kind: "floor_pallet",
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
 * 仓库档案与平面布局。
 */
@Injectable()
export class WarehousesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出仓库。
   */
  async list(scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const rows = await this.prisma.warehouse.findMany({
      where: {
        companyId,
        ...(scope!.warehouseIds.length ? { id: { in: scope!.warehouseIds } } : {}),
      },
      orderBy: { code: "asc" },
      include: {
        _count: { select: { locations: true, racks: true, zones: true } },
        layout: { select: { updatedAt: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      name: row.name,
      locationCount: row._count.locations,
      rackCount: row._count.racks,
      zoneCount: row._count.zones,
      layoutUpdatedAt: row.layout?.updatedAt?.toISOString() ?? null,
    }));
  }

  /**
   * 新建仓库并初始化空白布局与 DEFAULT 库位。
   */
  async create(input: WarehouseInput, scope?: TenantScope) {
    const companyId = requireCompanyId(scope);
    const code = input.code.trim();
    const existing = await this.prisma.warehouse.findUnique({
      where: { companyId_code: { companyId, code } },
    });
    if (existing) throw new ConflictException("仓库编码已存在");
    const row = await this.prisma.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.create({
        data: {
          code,
          name: input.name.trim(),
          companyId,
          layout: { create: { width: 1200, height: 800, gridSize: 20 } },
        },
      });
      await ensureDefaultLocation(tx, warehouse.id);
      return warehouse;
    });
    return { id: row.id, code: row.code, name: row.name, locationCount: 1, rackCount: 0, zoneCount: 0, layoutUpdatedAt: null };
  }

  /**
   * 列出仓库库位；可带 itemId 看该物料在各库位现存。
   */
  async listLocations(warehouseId: string, itemId?: string, scope?: TenantScope) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(scope, warehouse);
    await this.prisma.$transaction((tx) => ensureDefaultLocation(tx, warehouseId));
    const rows = await this.prisma.warehouseLocation.findMany({
      where: { warehouseId },
      orderBy: { code: "asc" },
      include: {
        rack: { select: { id: true, code: true } },
        zone: { select: { id: true, code: true, name: true } },
        ...(itemId
          ? { balances: { where: { itemId }, take: 1 } }
          : { balances: { where: { onHand: { not: 0 } }, select: { onHand: true } } }),
      },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      kind: row.kind,
      rackId: row.rackId,
      rackCode: row.rack?.code ?? null,
      zoneId: row.zoneId,
      zoneCode: row.zone?.code ?? null,
      zoneName: row.zone?.name ?? null,
      bay: row.bay,
      level: row.level,
      x: row.x,
      y: row.y,
      width: row.width,
      height: row.height,
      onHand: itemId ? num(row.balances[0]?.onHand ?? 0) : undefined,
      occupiedSkus: itemId ? undefined : row.balances.length,
    }));
  }

  /**
   * 按库位展开现存（可按 sku 过滤）。
   */
  async stockByLocation(warehouseId: string, sku?: string, scope?: TenantScope) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(scope, warehouse);
    const item = sku
      ? await this.prisma.item.findUnique({
          where: { companyId_sku: { companyId: warehouse.companyId, sku } },
        })
      : null;
    if (sku && !item) throw new NotFoundException(`物料不存在：${sku}`);
    const rows = await this.prisma.inventoryLocationBalance.findMany({
      where: {
        warehouseId,
        ...(item ? { itemId: item.id } : { onHand: { not: 0 } }),
      },
      include: { location: true, item: true },
      orderBy: [{ location: { code: "asc" } }, { item: { sku: "asc" } }],
    });
    return rows.map((row) => ({
      locationId: row.locationId,
      locationCode: row.location.code,
      sku: row.item.sku,
      name: row.item.name,
      onHand: num(row.onHand),
    }));
  }

  /**
   * 更新仓库名称。
   */
  async update(id: string, patch: Partial<WarehouseInput>, scope?: TenantScope) {
    const existing = await this.prisma.warehouse.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(scope, existing);
    const row = await this.prisma.warehouse.update({
      where: { id },
      data: { name: patch.name?.trim(), code: patch.code?.trim() },
      include: {
        _count: { select: { locations: true, racks: true, zones: true } },
        layout: { select: { updatedAt: true } },
      },
    });
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      locationCount: row._count.locations,
      rackCount: row._count.racks,
      zoneCount: row._count.zones,
      layoutUpdatedAt: row.layout?.updatedAt?.toISOString() ?? null,
    };
  }

  /**
   * 读取仓库平面布局。
   */
  async getLayout(warehouseId: string, scope?: TenantScope) {
    const warehouse = await this.prisma.warehouse.findUnique({
      where: { id: warehouseId },
      include: {
        layout: true,
        racks: { orderBy: { code: "asc" } },
        zones: { orderBy: { code: "asc" } },
        locations: {
          orderBy: { code: "asc" },
          include: { rack: { select: { code: true } }, zone: { select: { code: true } } },
        },
      },
    });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(scope, warehouse);
    const layout = warehouse.layout ?? {
      width: 1200,
      height: 800,
      gridSize: 20,
      allowOutside: false,
      defaultRackWidth: 200,
      defaultRackHeight: 90,
      defaultZoneWidth: 160,
      defaultZoneHeight: 140,
      overlays: [],
      updatedAt: null,
    };
    return {
      warehouse: { id: warehouse.id, code: warehouse.code, name: warehouse.name },
      width: layout.width,
      height: layout.height,
      gridSize: layout.gridSize,
      allowOutside: "allowOutside" in layout ? Boolean(layout.allowOutside) : false,
      defaultRackWidth: "defaultRackWidth" in layout ? Number(layout.defaultRackWidth) || 200 : 200,
      defaultRackHeight: "defaultRackHeight" in layout ? Number(layout.defaultRackHeight) || 90 : 90,
      defaultZoneWidth: "defaultZoneWidth" in layout ? Number(layout.defaultZoneWidth) || 160 : 160,
      defaultZoneHeight: "defaultZoneHeight" in layout ? Number(layout.defaultZoneHeight) || 140 : 140,
      overlays: asOverlays("overlays" in layout ? layout.overlays : []),
      updatedAt: layout.updatedAt ? layout.updatedAt.toISOString() : null,
      racks: warehouse.racks.map((row) => ({
        id: row.id,
        code: row.code,
        x: row.x,
        y: row.y,
        width: row.width,
        height: row.height,
        rotation: row.rotation,
        bayCount: row.bayCount,
        levelCount: row.levelCount,
      })),
      zones: warehouse.zones.map((row) => ({
        id: row.id,
        code: row.code,
        name: row.name,
        color: row.color,
        x: row.x,
        y: row.y,
        width: row.width,
        height: row.height,
        rotation: row.rotation,
        cols: row.cols,
        rows: row.rows,
      })),
      locations: warehouse.locations.map((row) => ({
        id: row.id,
        code: row.code,
        kind: row.kind,
        rackId: row.rackId,
        zoneId: row.zoneId,
        rackCode: row.rack?.code ?? null,
        zoneCode: row.zone?.code ?? null,
        bay: row.bay,
        level: row.level,
        x: row.x,
        y: row.y,
        width: row.width,
        height: row.height,
      })),
    };
  }

  /**
   * 整图保存：按编码 upsert 货架/分区/库位；删除的库位现存并入 DEFAULT。
   * 库位用批量 create/分块 update，避免逐条 upsert 拖垮事务。
   */
  async saveLayout(warehouseId: string, input: LayoutSaveInput, scope?: TenantScope) {
    const warehouse = await this.prisma.warehouse.findUnique({ where: { id: warehouseId } });
    if (!warehouse) throw new NotFoundException("仓库不存在");
    assertTenantWarehouse(scope, warehouse);

    const overlays = asOverlays(input.overlays ?? []);
    const forbidden = overlays.filter((row) => row.type === "forbidden");
    for (const rack of input.racks) {
      const box = { x: rack.x, y: rack.y, width: rack.width, height: rack.height };
      if (forbidden.some((zone) => rectHitsPolygon(box, zone.points))) {
        throw new BadRequestException(`货架 ${rack.code} 不能覆盖禁区`);
      }
    }
    for (const zone of input.zones) {
      const box = { x: zone.x, y: zone.y, width: zone.width, height: zone.height };
      if (forbidden.some((row) => rectHitsPolygon(box, row.points))) {
        throw new BadRequestException(`地堆区 ${zone.code} 不能覆盖禁区`);
      }
    }

    const layoutFields = {
      width: input.width ?? 1200,
      height: input.height ?? 800,
      gridSize: input.gridSize ?? 20,
      allowOutside: input.allowOutside ?? false,
      defaultRackWidth: input.defaultRackWidth ?? 200,
      defaultRackHeight: input.defaultRackHeight ?? 90,
      defaultZoneWidth: input.defaultZoneWidth ?? 160,
      defaultZoneHeight: input.defaultZoneHeight ?? 140,
      overlays: overlays as unknown as Prisma.InputJsonValue,
    };

    await this.prisma.$transaction(
      async (tx) => {
        await tx.warehouseLayout.upsert({
          where: { warehouseId },
          create: {
            warehouseId,
            ...layoutFields,
          },
          update: layoutFields,
        });

        const rackIdByCode = new Map<string, string>();
        const rackCodes = new Set(input.racks.map((row) => row.code.trim()).filter(Boolean));
        await Promise.all(
          input.racks.map(async (rack) => {
            const code = rack.code.trim();
            if (!code) return;
            const row = await tx.warehouseRack.upsert({
              where: { warehouseId_code: { warehouseId, code } },
              create: {
                warehouseId,
                code,
                x: rack.x,
                y: rack.y,
                width: rack.width,
                height: rack.height,
                rotation: rack.rotation ?? 0,
                bayCount: rack.bayCount ?? 2,
                levelCount: rack.levelCount ?? 3,
              },
              update: {
                x: rack.x,
                y: rack.y,
                width: rack.width,
                height: rack.height,
                rotation: rack.rotation ?? 0,
                bayCount: rack.bayCount ?? 2,
                levelCount: rack.levelCount ?? 3,
              },
            });
            rackIdByCode.set(code, row.id);
          }),
        );
        await tx.warehouseRack.deleteMany({
          where: { warehouseId, code: { notIn: [...rackCodes] } },
        });

        const zoneIdByCode = new Map<string, string>();
        const zoneCodes = new Set(input.zones.map((row) => row.code.trim()).filter(Boolean));
        await Promise.all(
          input.zones.map(async (zone) => {
            const code = zone.code.trim();
            if (!code) return;
            const row = await tx.warehouseZone.upsert({
              where: { warehouseId_code: { warehouseId, code } },
              create: {
                warehouseId,
                code,
                name: zone.name.trim(),
                color: zone.color?.trim() || "#f5c542",
                x: zone.x,
                y: zone.y,
                width: zone.width,
                height: zone.height,
                rotation: zone.rotation ?? 0,
                cols: zone.cols ?? 2,
                rows: zone.rows ?? 2,
              },
              update: {
                name: zone.name.trim(),
                color: zone.color?.trim() || "#f5c542",
                x: zone.x,
                y: zone.y,
                width: zone.width,
                height: zone.height,
                rotation: zone.rotation ?? 0,
                cols: zone.cols ?? 2,
                rows: zone.rows ?? 2,
              },
            });
            zoneIdByCode.set(code, row.id);
          }),
        );
        await tx.warehouseZone.deleteMany({
          where: { warehouseId, code: { notIn: [...zoneCodes] } },
        });

        const keepCodes = new Set(
          input.locations.map((loc) => loc.code.trim()).filter((code) => code && code !== DEFAULT_LOCATION_CODE),
        );
        keepCodes.add(DEFAULT_LOCATION_CODE);
        const defaultLoc = await ensureDefaultLocation(tx, warehouseId);

        const existingLocations = await tx.warehouseLocation.findMany({
          where: { warehouseId },
          select: { id: true, code: true },
        });
        const existingByCode = new Map(existingLocations.map((row) => [row.code, row.id]));

        const toCreate: Prisma.WarehouseLocationCreateManyInput[] = [];
        const toUpdate: Array<{
          id: string;
          kind: LayoutLocationInput["kind"];
          rackId: string | null;
          zoneId: string | null;
          bay: number | null;
          level: number | null;
          x: number;
          y: number;
          width: number;
          height: number;
        }> = [];

        for (const loc of input.locations) {
          const code = loc.code.trim();
          if (!code || code === DEFAULT_LOCATION_CODE) continue;
          const payload = {
            kind: loc.kind,
            rackId: loc.rackCode ? rackIdByCode.get(loc.rackCode) ?? null : null,
            zoneId: loc.zoneCode ? zoneIdByCode.get(loc.zoneCode) ?? null : null,
            bay: loc.bay ?? null,
            level: loc.level ?? null,
            x: loc.x,
            y: loc.y,
            width: loc.width,
            height: loc.height,
          };
          const existingId = existingByCode.get(code);
          if (existingId) {
            toUpdate.push({ id: existingId, ...payload });
          } else {
            toCreate.push({ warehouseId, code, ...payload });
          }
        }

        if (toCreate.length) {
          await tx.warehouseLocation.createMany({ data: toCreate });
        }

        const chunkSize = 40;
        for (let i = 0; i < toUpdate.length; i += chunkSize) {
          const chunk = toUpdate.slice(i, i + chunkSize);
          await Promise.all(
            chunk.map((row) =>
              tx.warehouseLocation.update({
                where: { id: row.id },
                data: {
                  kind: row.kind,
                  rackId: row.rackId,
                  zoneId: row.zoneId,
                  bay: row.bay,
                  level: row.level,
                  x: row.x,
                  y: row.y,
                  width: row.width,
                  height: row.height,
                },
              }),
            ),
          );
        }

        const obsolete = await tx.warehouseLocation.findMany({
          where: { warehouseId, code: { notIn: [...keepCodes] } },
          select: { id: true },
        });
        if (obsolete.length) {
          const obsoleteIds = obsolete.map((row) => row.id);
          const balances = await tx.inventoryLocationBalance.findMany({
            where: { locationId: { in: obsoleteIds } },
          });
          const zeroIds: string[] = [];
          const mergeByItem = new Map<string, number>();
          const mergeSourceIds: string[] = [];
          for (const bal of balances) {
            const qty = num(bal.onHand);
            if (qty === 0) {
              zeroIds.push(bal.id);
              continue;
            }
            mergeByItem.set(bal.itemId, (mergeByItem.get(bal.itemId) ?? 0) + qty);
            mergeSourceIds.push(bal.id);
          }
          if (zeroIds.length) {
            await tx.inventoryLocationBalance.deleteMany({ where: { id: { in: zeroIds } } });
          }
          for (const [itemId, qty] of mergeByItem) {
            await tx.inventoryLocationBalance.upsert({
              where: { locationId_itemId: { locationId: defaultLoc.id, itemId } },
              create: { warehouseId, locationId: defaultLoc.id, itemId, onHand: qty },
              update: { onHand: { increment: qty } },
            });
          }
          if (mergeSourceIds.length) {
            await tx.inventoryLocationBalance.deleteMany({ where: { id: { in: mergeSourceIds } } });
          }
          await tx.stockDocumentLine.updateMany({
            where: { locationId: { in: obsoleteIds } },
            data: { locationId: defaultLoc.id },
          });
          await tx.inventoryTransaction.updateMany({
            where: { locationId: { in: obsoleteIds } },
            data: { locationId: defaultLoc.id },
          });
          await tx.warehouseLocation.deleteMany({ where: { id: { in: obsoleteIds } } });
        }
      },
      { timeout: 30_000, maxWait: 10_000 },
    );

    return this.getLayout(warehouseId, scope);
  }

  /**
   * 给演示主仓写入一份示意布局。
   */
  async seedDemoLayout(warehouseId: string, scope?: TenantScope) {
    const racks: LayoutRackInput[] = [
      { code: "R01", x: 40, y: 40, width: 200, height: 90, bayCount: 2, levelCount: 3 },
      { code: "R02", x: 40, y: 160, width: 200, height: 90, bayCount: 2, levelCount: 3 },
      { code: "R03", x: 280, y: 40, width: 90, height: 210, bayCount: 2, levelCount: 3, rotation: 0 },
      { code: "R04", x: 420, y: 40, width: 220, height: 90, bayCount: 2, levelCount: 3 },
    ];
    const zones: LayoutZoneInput[] = [
      { code: "A", name: "轻抛暂存区", color: "#f1c40f", x: 420, y: 180, width: 160, height: 140, cols: 2, rows: 2 },
      { code: "B", name: "大件地堆区", color: "#5dade2", x: 620, y: 40, width: 280, height: 200, cols: 4, rows: 3 },
      { code: "C", name: "退货待检区", color: "#e67e22", x: 620, y: 280, width: 180, height: 120, cols: 3, rows: 2 },
    ];
    const locations: LayoutLocationInput[] = [];
    for (const rack of racks) {
      for (const loc of buildRackLocations({
        code: rack.code,
        x: rack.x,
        y: rack.y,
        width: rack.width,
        height: rack.height,
        bayCount: rack.bayCount ?? 2,
        levelCount: rack.levelCount ?? 3,
      })) {
        locations.push({
          code: loc.code,
          kind: "rack_slot",
          rackCode: rack.code,
          bay: loc.bay,
          level: loc.level,
          x: loc.x,
          y: loc.y,
          width: loc.width,
          height: loc.height,
        });
      }
    }
    for (const zone of zones) {
      for (const loc of buildZoneLocations({
        code: zone.code,
        x: zone.x,
        y: zone.y,
        width: zone.width,
        height: zone.height,
        cols: zone.cols ?? 2,
        rows: zone.rows ?? 2,
      })) {
        locations.push({
          code: loc.code,
          kind: "floor_pallet",
          zoneCode: zone.code,
          x: loc.x,
          y: loc.y,
          width: loc.width,
          height: loc.height,
        });
      }
    }
    return this.saveLayout(
      warehouseId,
      {
        width: 1200,
        height: 800,
        gridSize: 20,
        racks,
        zones,
        locations,
      },
      scope,
    );
  }
}
