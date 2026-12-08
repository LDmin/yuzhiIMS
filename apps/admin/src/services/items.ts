import type { ForecastMethod } from "@yuzhi/shared";
import { api } from "../api";

export interface ItemListRow {
  id: string;
  sku: string;
  name: string;
  abcClass: "A" | "B" | "C";
  unitCost: number;
  uom: string;
  status: "active" | "discontinued";
  onHand: number;
  allocated: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  category: { id: string; code: string; name: string } | null;
  images: Array<{ id: string; url: string }>;
  snapshot: { reorderPoint: number; eoq: number } | null;
}

export interface CreateItemInput {
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  categoryGroupId?: string;
}

export interface ItemMetadataValue {
  code: string;
  label: string;
  fieldType: "text" | "number" | "date" | "boolean" | "select";
  required: boolean;
  options: string[];
  description: string | null;
  value: string | null;
}

export interface ItemDetail {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  listPrice: number;
  onHand: number;
  available: number;
  allocated: number;
  inTransit: number;
  openPurchaseQty?: number;
  openSalesQty?: number;
  locationBalances?: Array<{
    warehouseCode: string;
    warehouseName: string;
    locationId: string;
    locationCode: string;
    onHand: number;
  }>;
  belowReorder: boolean;
  groups: Array<{ id: string; name: string; type: string }>;
  category: { id: string; code: string; name: string } | null;
  images: Array<{ id: string; url: string }>;
  policy: {
    serviceLevel: number;
    orderCycleDays: number;
    leadTimeDays: number;
    forecastInterval: "week" | "month";
    forecastMethod: ForecastMethod;
    alpha: number;
    beta: number;
    movingWindow: number;
    orderCost: number;
    carryingCostRate: number;
    annualDemandOverride: number | null;
  } | null;
  snapshot: {
    sigma: number;
    asl: number;
    z: number;
    safetyStock: number;
    leadTimeDemand: number;
    reorderPoint: number;
    annualDemand: number;
    eoq: number;
    carryingCost: number;
  } | null;
  demands: Array<{ periodStart: string; actualDemand: number; stockoutFlag: boolean; oneTimeFlag: boolean }>;
  forecast: Array<{
    periodStart: string;
    isFuture: boolean;
    actualD: number | null;
    f: number | null;
    errorPct: number | null;
    b: number | null;
    t: number | null;
  }>;
  transactions: Array<{
    id: string;
    docNo: string;
    type: string;
    source: string;
    qtyDelta: number;
    onHandAfter: number;
    createdAt: string;
  }>;
  metadata: ItemMetadataValue[];
}

export interface ItemPolicyInput {
  forecastMethod: ForecastMethod;
  forecastInterval: "week" | "month";
  serviceLevel: number;
  leadTimeDays: number;
  orderCycleDays: number;
  alpha: number;
  beta: number;
  movingWindow: number;
  orderCost: number;
  carryingCostRate: number;
}

/**
 * 按关键字查询物料。空关键字返回全部。
 */
export function listItems(q = "") {
  return api<ItemListRow[]>(`/api/items${q ? `?q=${encodeURIComponent(q)}` : ""}`);
}

/**
 * 读取一条物料的计划、预测和流水。
 */
export function getItem(id: string) {
  return api<ItemDetail>(`/api/items/${id}`);
}

/**
 * 新建物料。
 */
export function createItem(body: CreateItemInput) {
  return api<ItemListRow>("/api/items", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 设置物料所属分类。传 null 表示不分类。
 */
export function updateItemCategory(id: string, categoryGroupId: string | null) {
  return api(`/api/items/${id}/category`, { method: "PATCH", body: JSON.stringify({ categoryGroupId }) });
}

/**
 * 保存物料的预测和补货参数。
 */
export function updateItemPolicy(id: string, body: ItemPolicyInput) {
  return api(`/api/items/${id}/policy`, { method: "PATCH", body: JSON.stringify(body) });
}

/**
 * 保存物料的自定义字段值。
 */
export function updateItemMetadata(id: string, values: Record<string, unknown>) {
  return api(`/api/items/${id}/metadata`, { method: "PATCH", body: JSON.stringify({ values }) });
}

/**
 * 给物料追加一张图片。dataUrl 是浏览器读出的 Data URL。
 */
export function addItemImage(id: string, dataUrl: string) {
  return api(`/api/items/${id}/images`, { method: "POST", body: JSON.stringify({ dataUrl }) });
}

/**
 * 删除物料的一张图片。
 */
export function deleteItemImage(id: string, imageId: string) {
  return api(`/api/items/${id}/images/${imageId}`, { method: "DELETE" });
}
