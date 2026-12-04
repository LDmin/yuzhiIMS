import { api } from "../api";

export interface CustomerRow {
  id: string;
  code: string;
  name: string;
  contact: string | null;
  paymentTermDays: number;
}

export interface OrderLine {
  id: string;
  sku: string;
  name: string;
  qty: number;
  receivedQty?: number;
  shippedQty?: number;
  openQty: number;
  price: number;
  taxRate: number;
}

export interface PurchaseOrderRow {
  id: string;
  docNo: string;
  status: string;
  note: string | null;
  createdAt: string;
  supplier: { code: string; name: string };
  warehouse: { code: string; name: string };
  lines: OrderLine[];
}

export interface SalesOrderRow {
  id: string;
  docNo: string;
  status: string;
  note: string | null;
  createdAt: string;
  customer: { code: string; name: string };
  warehouse: { code: string; name: string };
  lines: OrderLine[];
}

export interface InvoiceRow {
  id: string;
  docNo: string;
  status: string;
  total: number;
  paid: number;
  open: number;
  invoiceDate: string;
  dueDate: string;
  supplier?: { code: string; name: string };
  customer?: { code: string; name: string };
}

/**
 * 客户列表。
 */
export function listCustomers() {
  return api<CustomerRow[]>("/api/customers");
}

/**
 * 新建客户。
 */
export function createCustomer(body: { code: string; name: string; contact?: string; paymentTermDays?: number }) {
  return api<CustomerRow>("/api/customers", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 采购订单列表。
 */
export function listPurchaseOrders() {
  return api<PurchaseOrderRow[]>("/api/purchase-orders");
}

/**
 * 新建采购订单。
 */
export function createPurchaseOrder(body: {
  supplierCode: string;
  note?: string;
  lines: Array<{ sku: string; qty: number; price?: number }>;
}) {
  return api<PurchaseOrderRow>("/api/purchase-orders", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 确认采购订单。
 */
export function confirmPurchaseOrder(id: string) {
  return api<PurchaseOrderRow>(`/api/purchase-orders/${id}/confirm`, { method: "POST", body: "{}" });
}

/**
 * 采购收货。
 */
export function receivePurchaseOrder(id: string) {
  return api<{ order: PurchaseOrderRow }>(`/api/purchase-orders/${id}/receive`, { method: "POST", body: "{}" });
}

/**
 * 销售订单列表。
 */
export function listSalesOrders() {
  return api<SalesOrderRow[]>("/api/sales-orders");
}

/**
 * 新建销售订单。
 */
export function createSalesOrder(body: {
  customerCode: string;
  note?: string;
  lines: Array<{ sku: string; qty: number; price?: number }>;
}) {
  return api<SalesOrderRow>("/api/sales-orders", { method: "POST", body: JSON.stringify(body) });
}

/**
 * 确认销售订单。
 */
export function confirmSalesOrder(id: string) {
  return api<SalesOrderRow>(`/api/sales-orders/${id}/confirm`, { method: "POST", body: "{}" });
}

/**
 * 销售发货。
 */
export function shipSalesOrder(id: string) {
  return api<{ order: SalesOrderRow }>(`/api/sales-orders/${id}/ship`, { method: "POST", body: "{}" });
}

/**
 * 采购发票列表。
 */
export function listPurchaseInvoices() {
  return api<InvoiceRow[]>("/api/finance/purchase-invoices");
}

/**
 * 销售发票列表。
 */
export function listSalesInvoices() {
  return api<InvoiceRow[]>("/api/finance/sales-invoices");
}

/**
 * 科目余额表。
 */
export function getTrialBalance() {
  return api<Array<{ code: string; name: string; debit: number; credit: number }>>("/api/finance/reports/trial-balance");
}
