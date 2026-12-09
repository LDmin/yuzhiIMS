import { api } from "../api";

export interface DocumentLine {
  sku: string;
  name: string;
  qty: number;
}

export interface DocumentRow {
  id: string;
  docNo: string;
  type: string;
  source: string;
  sourceType?: string;
  sourceId?: string | null;
  note: string | null;
  createdAt: string;
  lines: DocumentLine[];
}

export interface PostDocumentInput {
  type: string;
  warehouseCode?: string;
  note?: string;
  lines: Array<{ sku: string; qty: number; locationId?: string; locationCode?: string }>;
}

export interface Suggestion {
  id: string;
  sku: string;
  name: string;
  abcClass: string;
  onHand: number;
  inTransit: number;
  reorderPoint: number | null;
  eoq: number | null;
  gap: number;
}

export interface FeedItem {
  id: string;
  docNo: string;
  type: "inbound" | "outbound" | "adjust";
  source: "manual" | "ai";
  createdAt: string;
  createdBy: string;
  qty: number;
  lines: Array<{ itemId: string; sku: string; name: string; qty: number }>;
}

export interface Dashboard {
  generatedAt: string;
  scope: {
    query: boolean;
    inbound: boolean;
    outbound: boolean;
    adjust: boolean;
    admin: boolean;
    finance?: boolean;
    showStockValue?: boolean;
    superAdmin: boolean;
  };
  stock: {
    skuCount: number;
    onHandValue: number | null;
    inTransitValue: number | null;
    belowReorder: number;
    zeroStock: number;
    unplanned: number;
    health: Array<{ key: string; label: string; count: number }>;
    abc: Array<{ abcClass: string; count: number; value: number | null }>;
    top: Array<{ sku: string; name: string; value: number }>;
    methods: Array<{ method: string; label: string; count: number }>;
    demand: Array<{ label: string; demand: number }>;
    suggestions: Suggestion[];
  } | null;
  movement: {
    todayInbound: number;
    todayOutbound: number;
    todayInboundDocs: number;
    todayOutboundDocs: number;
    todayAdjustDocs: number;
    periodInbound: number;
    periodOutbound: number;
    periodInboundDocs: number;
    periodOutboundDocs: number;
    trend: Array<{ label: string; inboundQty?: number; outboundQty?: number; adjustQty?: number }>;
    sources: Array<{ source: string; label: string; count: number }>;
    operators: Array<{ name: string; count: number }>;
  };
  ai: { conversations: number; documents: number } | null;
  people: { total: number; enabled: number; bars: Array<{ name: string; count: number }> } | null;
  feed: FeedItem[];
}

/**
 * 读取出入库单据。
 */
export function listDocuments() {
  return api<DocumentRow[]>("/api/inventory/documents");
}

/**
 * 办理一张入库、出库或调整单。
 */
export function postDocument(body: PostDocumentInput) {
  return api<{ docNo: string }>("/api/inventory/documents", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 读取总览图表和实时单据。
 */
export function getDashboard() {
  return api<Dashboard>("/api/inventory/dashboard");
}
