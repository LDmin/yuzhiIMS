import type { ForecastMethod } from "@yuzhi/shared";
import { api } from "../api";

export interface ItemListRow {
  id: string;
  sku: string;
  name: string;
  productId?: string | null;
  product?: { id: string; code: string; name: string; status: string } | null;
  color?: string | null;
  size?: string | null;
  abcClass: "A" | "B" | "C";
  unitCost: number;
  uom: string;
  status: "active" | "discontinued";
  onHand: number;
  allocated: number;
  available: number;
  inTransit: number;
  gap: number | null;
  suggestedQty: number | null;
  leadTimeDemand?: number | null;
  belowReorder: boolean;
  warehouseBalances?: Array<{
    warehouseId: string;
    warehouseCode: string;
    onHand: number;
    allocated: number;
    inTransit: number;
    available: number;
    gap: number | null;
    suggestedQty: number | null;
  }>;
  category: { id: string; code: string; name: string } | null;
  images: Array<{ id: string; url: string }>;
  snapshot: { reorderPoint: number; eoq: number; leadTimeDemand?: number } | null;
  supplier?: {
    code: string;
    name: string;
    leadTimeDays: number;
    moq: number;
    price: number;
  } | null;
}

export interface ProductListRow {
  id: string;
  code: string;
  name: string;
  status: "active" | "discontinued";
  category: { id: string; code: string; name: string } | null;
  images: Array<{ id: string; url: string }>;
  onHand: number;
  available: number;
  inTransit: number;
  belowReorderCount: number;
  variantCount: number;
  skus: ItemListRow[];
}

export interface CreateItemInput {
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  categoryGroupId?: string;
  productId?: string;
  productCode?: string;
  productName?: string;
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
  product?: { id: string; code: string; name: string; status: string } | null;
  status: "active" | "discontinued";
  variants?: ItemListRow[];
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

export type ListItemsQuery = {
  q?: string;
  status?: "active" | "discontinued" | "";
  category?: string[];
  categoryOp?: "is" | "isNot";
  stock?: "ok" | "low" | "zero" | "";
  sort?: string;
  dir?: "asc" | "desc";
  page?: number;
  pageSize?: number;
  /** true 时扁平 SKU（选品器）；默认按产品聚合 */
  flat?: boolean;
};

export type ListItemsResult = {
  products: ProductListRow[];
  items: ItemListRow[];
  total: number;
  counts: { all: number; active: number; discontinued: number };
};

/**
 * 按关键字与筛选条件查询。默认产品视图；`flat: true` 返回扁平 SKU。
 */
export function listItems(input: string | ListItemsQuery = {}) {
  const query = typeof input === "string" ? { q: input, flat: true } : input;
  const params = new URLSearchParams();
  if (query.q?.trim()) params.set("q", query.q.trim());
  if (query.status === "active" || query.status === "discontinued") params.set("status", query.status);
  if (query.category?.length) params.set("category", query.category.join(","));
  if (query.category?.length && query.categoryOp === "isNot") params.set("categoryOp", "isNot");
  if (query.stock === "ok" || query.stock === "low" || query.stock === "zero") params.set("stock", query.stock);
  if (query.sort) params.set("sort", query.sort);
  if (query.dir === "desc" || query.dir === "asc") params.set("dir", query.dir);
  if (query.page != null) params.set("page", String(query.page));
  if (query.pageSize != null) params.set("pageSize", String(query.pageSize));
  if (query.flat) params.set("flat", "1");
  const qs = params.toString();
  return api<ListItemsResult>(`/api/items${qs ? `?${qs}` : ""}`);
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

export interface ProductSkuInput {
  id?: string;
  sku: string;
  name: string;
  abcClass: string;
  unitCost: number;
  categoryGroupId?: string;
}

export interface ProductDetail {
  id: string;
  code: string;
  name: string;
  skus: Array<ProductSkuInput & { id: string; unitCost: number; uom: string; categoryGroupId: string }>;
}

/** 新建产品，一次写入多条规格。 */
export function createProduct(body: { code?: string; name?: string; skus: ProductSkuInput[] }) {
  return api<{ id: string; code: string; name: string }>("/api/items/products", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

/** 读取产品及规格基本资料。 */
export function getProduct(id: string) {
  return api<ProductDetail>(`/api/items/products/${id}`);
}

/** 修改产品，并更新或追加规格。 */
export function updateProduct(id: string, body: { code?: string; name?: string; skus?: ProductSkuInput[] }) {
  return api<ProductDetail>(`/api/items/products/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

/** 修改单条规格的基本资料。 */
export function updateItem(
  id: string,
  body: {
    sku?: string;
    name?: string;
    abcClass?: string;
    unitCost?: number;
    categoryGroupId?: string | null;
  },
) {
  return api<ItemDetail>(`/api/items/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

/**
 * 设置物料所属分类。传 null 表示不分类。
 */
export function updateItemCategory(id: string, categoryGroupId: string | null) {
  return api(`/api/items/${id}/category`, { method: "PATCH", body: JSON.stringify({ categoryGroupId }) });
}

/**
 * 单个规格上下架。
 */
export function setItemListing(id: string, status: "active" | "discontinued") {
  return api(`/api/items/${id}/listing`, { method: "PATCH", body: JSON.stringify({ status }) });
}

/**
 * 整款上下架，产品和全部规格一起改。
 */
export function setProductListing(id: string, status: "active" | "discontinued") {
  return api(`/api/items/products/${id}/listing`, { method: "PATCH", body: JSON.stringify({ status }) });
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
