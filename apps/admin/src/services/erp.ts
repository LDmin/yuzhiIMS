import { api } from "../api";

export interface PartnerRow {
  id: string;
  code: string;
  name: string;
  contact: string | null;
  paymentTermDays: number;
}

export type CustomerRow = PartnerRow;
export type SupplierRow = PartnerRow;

export interface WarehouseRow {
  id: string;
  code: string;
  name: string;
  locationCount?: number;
  rackCount?: number;
  zoneCount?: number;
  layoutUpdatedAt?: string | null;
}

export interface LayoutRack {
  id?: string;
  code: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  bayCount: number;
  levelCount: number;
}

export interface LayoutZone {
  id?: string;
  code: string;
  name: string;
  color: string;
  x: number;
  y: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
  /** 俯视旋转角（度），前端专注模式使用；未落库时默认 0。 */
  rotation?: number;
}

export interface LayoutLocation {
  id?: string;
  code: string;
  kind: "rack_slot" | "floor_pallet";
  rackId?: string | null;
  zoneId?: string | null;
  rackCode?: string | null;
  zoneCode?: string | null;
  bay?: number | null;
  level?: number | null;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface LayoutPoint {
  x: number;
  y: number;
}

export type LayoutOverlay =
  | { id: string; type: "line"; x1: number; y1: number; x2: number; y2: number; stroke?: string }
  | { id: string; type: "circle"; x: number; y: number; radius: number; stroke?: string; fill?: string }
  | { id: string; type: "forbidden"; points: LayoutPoint[]; label?: string }
  | { id: string; type: "annotation"; x: number; y: number; text: string; detail?: string };

export interface WarehouseLayoutData {
  warehouse: { id: string; code: string; name: string };
  width: number;
  height: number;
  gridSize: number;
  allowOutside: boolean;
  defaultRackWidth: number;
  defaultRackHeight: number;
  defaultZoneWidth: number;
  defaultZoneHeight: number;
  overlays: LayoutOverlay[];
  updatedAt: string | null;
  racks: LayoutRack[];
  zones: LayoutZone[];
  locations: LayoutLocation[];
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
  warehouse: { id: string; code: string; name: string };
  lines: OrderLine[];
}

export interface SalesOrderRow {
  id: string;
  docNo: string;
  status: string;
  note: string | null;
  createdAt: string;
  customer: { code: string; name: string };
  warehouse: { id: string; code: string; name: string };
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

export interface UninvoicedLine {
  stockLineId: string;
  docNo: string;
  warehouseCode: string;
  partnerCode: string;
  sku: string;
  name: string;
  openQty: number;
  price: number;
  taxRate: number;
}

export interface ReturnableLine {
  stockLineId: string;
  stockDocumentId: string;
  docNo: string;
  createdAt: string;
  sku: string;
  name: string;
  openQty: number;
  price: number;
}

export interface TransferRow {
  id: string;
  docNo: string;
  status: string;
  note: string | null;
  createdAt: string;
  fromWarehouse: { code: string; name: string };
  toWarehouse: { code: string; name: string };
  lines: Array<{ sku: string; name: string; qty: number }>;
}

export interface PeriodRow {
  id: string;
  year: number;
  month: number;
  status: string;
}

export function listCustomers() {
  return api<CustomerRow[]>("/api/customers");
}

export function createCustomer(body: { code: string; name: string; contact?: string; paymentTermDays?: number }) {
  return api<CustomerRow>("/api/customers", { method: "POST", body: JSON.stringify(body) });
}

export function listSuppliers() {
  return api<SupplierRow[]>("/api/suppliers");
}

export function createSupplier(body: { code: string; name: string; contact?: string; paymentTermDays?: number }) {
  return api<SupplierRow>("/api/suppliers", { method: "POST", body: JSON.stringify(body) });
}

export function listWarehouses() {
  return api<WarehouseRow[]>("/api/warehouses");
}

export function createWarehouse(body: { code: string; name: string }) {
  return api<WarehouseRow>("/api/warehouses", { method: "POST", body: JSON.stringify(body) });
}

export function updateWarehouse(id: string, body: { code?: string; name?: string }) {
  return api<WarehouseRow>(`/api/warehouses/${id}`, { method: "PATCH", body: JSON.stringify(body) });
}

export function getWarehouseLayout(id: string) {
  return api<WarehouseLayoutData>(`/api/warehouses/${id}/layout`);
}

export function saveWarehouseLayout(
  id: string,
  body: {
    width?: number;
    height?: number;
    gridSize?: number;
    allowOutside?: boolean;
    defaultRackWidth?: number;
    defaultRackHeight?: number;
    defaultZoneWidth?: number;
    defaultZoneHeight?: number;
    overlays?: LayoutOverlay[];
    racks: Array<Omit<LayoutRack, "id" | "rotation"> & { id?: string; rotation?: number }>;
    zones: Array<Omit<LayoutZone, "id"> & { id?: string }>;
    locations: Array<{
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
    }>;
  },
) {
  return api<WarehouseLayoutData>(`/api/warehouses/${id}/layout`, { method: "POST", body: JSON.stringify(body) });
}

export function listPurchaseOrders() {
  return api<PurchaseOrderRow[]>("/api/purchase-orders");
}

export function getPurchaseOrder(id: string) {
  return api<PurchaseOrderRow>(`/api/purchase-orders/${id}`);
}

export function createPurchaseOrder(body: {
  supplierCode: string;
  warehouseCode?: string;
  note?: string;
  lines: Array<{ sku: string; qty: number; price?: number }>;
}) {
  return api<PurchaseOrderRow>("/api/purchase-orders", { method: "POST", body: JSON.stringify(body) });
}

export function confirmPurchaseOrder(id: string) {
  return api<PurchaseOrderRow>(`/api/purchase-orders/${id}/confirm`, { method: "POST", body: "{}" });
}

export function cancelPurchaseOrder(id: string) {
  return api<PurchaseOrderRow>(`/api/purchase-orders/${id}/cancel`, { method: "POST", body: "{}" });
}

export function unconfirmPurchaseOrder(id: string) {
  return api<PurchaseOrderRow>(`/api/purchase-orders/${id}/unconfirm`, { method: "POST", body: "{}" });
}

export function closePurchaseOrder(id: string) {
  return api<PurchaseOrderRow>(`/api/purchase-orders/${id}/close`, { method: "POST", body: "{}" });
}

export function receivePurchaseOrder(
  id: string,
  lines?: Array<{ lineId: string; qty: number; locationId?: string; locationCode?: string }>,
) {
  return api<{ order: PurchaseOrderRow }>(`/api/purchase-orders/${id}/receive`, {
    method: "POST",
    body: JSON.stringify({ lines }),
  });
}

export function listSalesOrders() {
  return api<SalesOrderRow[]>("/api/sales-orders");
}

export function createSalesOrder(body: {
  customerCode: string;
  warehouseCode?: string;
  note?: string;
  lines: Array<{ sku: string; qty: number; price?: number }>;
}) {
  return api<SalesOrderRow>("/api/sales-orders", { method: "POST", body: JSON.stringify(body) });
}

export function confirmSalesOrder(id: string) {
  return api<SalesOrderRow>(`/api/sales-orders/${id}/confirm`, { method: "POST", body: "{}" });
}

export function cancelSalesOrder(id: string) {
  return api<SalesOrderRow>(`/api/sales-orders/${id}/cancel`, { method: "POST", body: "{}" });
}

export function unconfirmSalesOrder(id: string) {
  return api<SalesOrderRow>(`/api/sales-orders/${id}/unconfirm`, { method: "POST", body: "{}" });
}

export function closeSalesOrder(id: string) {
  return api<SalesOrderRow>(`/api/sales-orders/${id}/close`, { method: "POST", body: "{}" });
}

export interface PickLine {
  id: string;
  orderLineId: string;
  sku: string;
  name: string;
  locationId: string;
  locationCode: string;
  qty: number;
}

export interface PickListRow {
  id: string;
  status: string;
  salesOrderId: string;
  lines: PickLine[];
}

export function getSalesPicks(id: string) {
  return api<PickListRow | null>(`/api/sales-orders/${id}/picks`);
}

export function rebuildSalesPicks(id: string) {
  return api<PickListRow>(`/api/sales-orders/${id}/picks`, { method: "POST", body: "{}" });
}

export function shipSalesOrder(
  id: string,
  lines?: Array<{ lineId: string; qty: number; locationId?: string; locationCode?: string }>,
) {
  return api<{ order: SalesOrderRow }>(`/api/sales-orders/${id}/ship`, {
    method: "POST",
    body: JSON.stringify({ lines }),
  });
}

export interface WarehouseLocationOption {
  id: string;
  code: string;
  kind: string;
  rackId?: string | null;
  rackCode?: string | null;
  zoneId?: string | null;
  zoneCode?: string | null;
  zoneName?: string | null;
  onHand?: number;
  occupiedSkus?: number;
}

export function listWarehouseLocations(warehouseId: string, itemId?: string) {
  const query = itemId ? `?itemId=${encodeURIComponent(itemId)}` : "";
  return api<WarehouseLocationOption[]>(`/api/warehouses/${warehouseId}/locations${query}`);
}

export function listWarehouseStockByLocation(warehouseId: string, sku?: string) {
  const query = sku ? `?sku=${encodeURIComponent(sku)}` : "";
  return api<
    Array<{ locationId: string; locationCode: string; sku: string; name: string; onHand: number }>
  >(`/api/warehouses/${warehouseId}/stock-by-location${query}`);
}

export function createLocationTransfer(body: {
  warehouseCode: string;
  fromLocationId: string;
  toLocationId: string;
  sku: string;
  qty: number;
  note?: string;
}) {
  return api("/api/location-transfers", { method: "POST", body: JSON.stringify(body) });
}

export function listPurchaseInvoices() {
  return api<InvoiceRow[]>("/api/finance/purchase-invoices");
}

export function listSalesInvoices() {
  return api<InvoiceRow[]>("/api/finance/sales-invoices");
}

export function listUninvoicedPurchases() {
  return api<UninvoicedLine[]>("/api/finance/uninvoiced-purchases");
}

export function listUninvoicedSales() {
  return api<UninvoicedLine[]>("/api/finance/uninvoiced-sales");
}

export function createPurchaseInvoice(body: {
  supplierCode: string;
  lines: Array<{ stockLineId: string; qty: number; price?: number }>;
}) {
  return api("/api/finance/purchase-invoices", { method: "POST", body: JSON.stringify(body) });
}

export function createSalesInvoice(body: {
  customerCode: string;
  lines: Array<{ stockLineId: string; qty: number; price?: number }>;
}) {
  return api("/api/finance/sales-invoices", { method: "POST", body: JSON.stringify(body) });
}

export function paySupplier(body: {
  supplierCode: string;
  amount: number;
  allocations: Array<{ invoiceId: string; amount: number }>;
}) {
  return api("/api/finance/payments", { method: "POST", body: JSON.stringify(body) });
}

export function receiveCustomer(body: {
  customerCode: string;
  amount: number;
  allocations: Array<{ invoiceId: string; amount: number }>;
}) {
  return api("/api/finance/receipts", { method: "POST", body: JSON.stringify(body) });
}

export function listPeriods() {
  return api<PeriodRow[]>("/api/finance/periods");
}

export function openPeriod(year: number, month: number) {
  return api("/api/finance/periods/open", { method: "POST", body: JSON.stringify({ year, month }) });
}

export function closePeriod(year: number, month: number) {
  return api("/api/finance/periods/close", { method: "POST", body: JSON.stringify({ year, month }) });
}

export function getTrialBalance() {
  return api<Array<{ code: string; name: string; debit: number; credit: number }>>("/api/finance/reports/trial-balance");
}

export function listTransfers() {
  return api<TransferRow[]>("/api/transfers");
}

export function createTransfer(body: {
  fromWarehouseCode: string;
  toWarehouseCode: string;
  note?: string;
  lines: Array<{
    sku: string;
    qty: number;
    fromLocationId?: string;
    toLocationId?: string;
    fromLocationCode?: string;
    toLocationCode?: string;
  }>;
}) {
  return api("/api/transfers", { method: "POST", body: JSON.stringify(body) });
}

export function listReturnablePurchases() {
  return api<ReturnableLine[]>("/api/finance/returnable-purchases");
}

export function listReturnableSales() {
  return api<ReturnableLine[]>("/api/finance/returnable-sales");
}

export function purchaseReturn(body: {
  stockDocumentId: string;
  lines: Array<{ stockLineId: string; qty: number }>;
}) {
  return api("/api/purchase-returns", { method: "POST", body: JSON.stringify(body) });
}

export function salesReturn(body: {
  stockDocumentId: string;
  lines: Array<{ stockLineId: string; qty: number }>;
}) {
  return api("/api/sales-returns", { method: "POST", body: JSON.stringify(body) });
}

export interface StatementLine {
  code: string;
  name: string;
  balance?: number;
  amount?: number;
}

export function getBalanceSheet() {
  return api<{
    assets: StatementLine[];
    liabilities: StatementLine[];
    profit: number;
    assetTotal: number;
    liabilityTotal: number;
    balanced: boolean;
  }>("/api/finance/reports/balance-sheet");
}

export function getIncomeStatement() {
  return api<{
    income: StatementLine[];
    expense: StatementLine[];
    incomeTotal: number;
    expenseTotal: number;
    profit: number;
  }>("/api/finance/reports/income");
}

export interface AgingRow {
  invoiceId: string;
  docNo: string;
  open: number;
  dueDate: string;
  overdueDays: number;
  customer?: { code: string; name: string };
  supplier?: { code: string; name: string };
}

export function listCustomerAging() {
  return api<AgingRow[]>("/api/finance/aging/customers");
}

export function listSupplierAging() {
  return api<AgingRow[]>("/api/finance/aging/suppliers");
}

export interface JournalRow {
  id: string;
  docNo: string;
  entryDate: string;
  sourceType: string;
  memo: string;
  lines: Array<{ code: string; name: string; debit: number; credit: number }>;
}

export function listJournals() {
  return api<JournalRow[]>("/api/finance/journals");
}

export function voidPurchaseInvoice(id: string) {
  return api<{ id: string; docNo: string; status: string }>(`/api/finance/purchase-invoices/${id}/void`, {
    method: "POST",
    body: "{}",
  });
}

export function voidSalesInvoice(id: string) {
  return api<{ id: string; docNo: string; status: string }>(`/api/finance/sales-invoices/${id}/void`, {
    method: "POST",
    body: "{}",
  });
}

export interface StocktakeLineRow {
  id: string;
  sku: string;
  name: string;
  locationId: string;
  locationCode: string;
  bookQty: number;
  countedQty: number | null;
  varianceQty: number;
}

export interface StocktakeRow {
  id: string;
  docNo: string;
  status: string;
  note: string | null;
  createdAt: string;
  postedDocNo: string | null;
  warehouse: { id: string; code: string; name: string };
  lines: StocktakeLineRow[];
}

export function listStocktakes() {
  return api<StocktakeRow[]>("/api/stocktakes");
}

export function getStocktake(id: string) {
  return api<StocktakeRow>(`/api/stocktakes/${id}`);
}

export function createStocktake(body: { warehouseId: string; note?: string }) {
  return api<StocktakeRow>("/api/stocktakes", { method: "POST", body: JSON.stringify(body) });
}

export function updateStocktakeLines(id: string, lines: Array<{ id: string; countedQty: number }>) {
  return api<StocktakeRow>(`/api/stocktakes/${id}/lines`, { method: "PATCH", body: JSON.stringify({ lines }) });
}

export function postStocktake(id: string) {
  return api<StocktakeRow>(`/api/stocktakes/${id}/post`, { method: "POST", body: "{}" });
}

export function cancelStocktake(id: string) {
  return api<StocktakeRow>(`/api/stocktakes/${id}/cancel`, { method: "POST", body: "{}" });
}

export interface ReconcileMismatch {
  warehouseId: string;
  warehouseCode: string;
  sku: string;
  name: string;
  warehouseOnHand: number;
  locationOnHand: number;
  transactionOnHand: number;
  locationGap: number;
  transactionGap: number;
}

export function reconcileBalances(warehouseId?: string) {
  const query = warehouseId ? `?warehouseId=${encodeURIComponent(warehouseId)}` : "";
  return api<{ checked: number; mismatches: ReconcileMismatch[] }>(`/api/reconcile/balances${query}`);
}

export interface AuditLogRow {
  id: string;
  action: string;
  entityType: string;
  entityId: string;
  createdAt: string;
  actor: { id: string; phone: string; displayName: string } | null;
}

export function listAuditLogs() {
  return api<AuditLogRow[]>("/api/audit-logs");
}
