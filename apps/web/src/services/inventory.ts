import { api } from "../api";

export interface PostDocumentInput {
  type: "inbound" | "outbound";
  note?: string;
  lines: Array<{ sku: string; qty: number }>;
}

/**
 * 办理一张入库或出库单。
 */
export function postDocument(body: PostDocumentInput) {
  return api<{ docNo: string }>("/api/inventory/documents", { method: "POST", body: JSON.stringify(body) });
}
