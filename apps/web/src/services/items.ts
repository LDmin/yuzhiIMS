import { api } from "../api";

export interface ItemListRow {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  uom?: string;
  images: Array<{ id: string; url: string }>;
  groups: Array<{ name: string; type: string }>;
  snapshot: { reorderPoint: number; safetyStock: number; eoq?: number } | null;
}

export interface ItemDetail {
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  uom: string;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorder: boolean;
  images: Array<{ id: string; url: string }>;
  groups: Array<{ name: string; type: string }>;
  policy: { forecastMethodLabel: string; serviceLevel: number; leadTimeDays: number } | null;
  snapshot: {
    safetyStock: number;
    leadTimeDemand: number;
    reorderPoint: number;
    eoq: number;
    asl: number;
    z: number;
  } | null;
  forecast: Array<{ periodStart: string; isFuture: boolean; f: number | null; actualD: number | null }>;
  metadata: Array<{ code: string; label: string; fieldType: string; value: string | null }>;
}

/**
 * 按关键字查询物料。空关键字返回全部。
 */
export async function listItems(q = "") {
  const qs = new URLSearchParams({ flat: "1" });
  if (q) qs.set("q", q);
  const result = await api<{ items: ItemListRow[] }>(`/api/items?${qs}`);
  return result.items;
}

/**
 * 读取一条物料。商品页和库存详情共用这个接口。
 */
export function getItem(id: string) {
  return api<ItemDetail>(`/api/items/${id}`);
}
