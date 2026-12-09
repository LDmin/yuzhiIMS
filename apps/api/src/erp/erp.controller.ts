import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import {
  IsArray,
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { AuthUser, CurrentUser, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { AuditService } from "./audit.service";
import { CustomersService } from "./customers.service";
import { FinanceService } from "./finance.service";
import { LedgerService } from "./ledger.service";
import { PurchasingService } from "./purchasing.service";
import { ReconcileService } from "./reconcile.service";
import { SalesService } from "./sales.service";
import { StocktakeService } from "./stocktake.service";
import { SuppliersService } from "./suppliers.service";
import { TransfersService } from "./transfers.service";
import { WarehousesService, type LayoutSaveInput } from "./warehouses.service";
import { PrismaService } from "../prisma/prisma.module";
import { tenantScope } from "../company/tenant";

class WarehouseDto {
  @IsString()
  @MinLength(1)
  code: string;

  @IsString()
  @MinLength(1)
  name: string;
}

class LayoutRackDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MinLength(1)
  code: string;

  @Type(() => Number)
  @IsNumber()
  x: number;

  @Type(() => Number)
  @IsNumber()
  y: number;

  @Type(() => Number)
  @IsNumber()
  width: number;

  @Type(() => Number)
  @IsNumber()
  height: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  rotation?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  bayCount?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  levelCount?: number;
}

class LayoutZoneDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MinLength(1)
  code: string;

  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  color?: string;

  @Type(() => Number)
  @IsNumber()
  x: number;

  @Type(() => Number)
  @IsNumber()
  y: number;

  @Type(() => Number)
  @IsNumber()
  width: number;

  @Type(() => Number)
  @IsNumber()
  height: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  rotation?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  cols?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  rows?: number;
}

class LayoutLocationDto {
  @IsOptional()
  @IsString()
  id?: string;

  @IsString()
  @MinLength(1)
  code: string;

  @IsString()
  kind: "rack_slot" | "floor_pallet";

  @IsOptional()
  @IsString()
  rackCode?: string;

  @IsOptional()
  @IsString()
  zoneCode?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  bay?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  level?: number;

  @Type(() => Number)
  @IsNumber()
  x: number;

  @Type(() => Number)
  @IsNumber()
  y: number;

  @Type(() => Number)
  @IsNumber()
  width: number;

  @Type(() => Number)
  @IsNumber()
  height: number;
}

class LayoutSaveDto {
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  width?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  height?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  gridSize?: number;

  @IsOptional()
  @IsBoolean()
  allowOutside?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  defaultRackWidth?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  defaultRackHeight?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  defaultZoneWidth?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  defaultZoneHeight?: number;

  @IsOptional()
  @IsArray()
  @IsObject({ each: true })
  overlays?: Record<string, unknown>[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LayoutRackDto)
  racks: LayoutRackDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LayoutZoneDto)
  zones: LayoutZoneDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LayoutLocationDto)
  locations: LayoutLocationDto[];
}

class LineQtyDto {
  @IsString()
  @MinLength(1)
  sku: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  price?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  taxRate?: number;
}

class CreatePurchaseDto {
  @IsString()
  @MinLength(1)
  supplierCode: string;

  @IsOptional()
  @IsString()
  warehouseCode?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineQtyDto)
  lines: LineQtyDto[];
}

class CreateSalesDto {
  @IsString()
  @MinLength(1)
  customerCode: string;

  @IsOptional()
  @IsString()
  warehouseCode?: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineQtyDto)
  lines: LineQtyDto[];
}

class PartialLineDto {
  @IsString()
  lineId: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsString()
  locationId?: string;

  @IsOptional()
  @IsString()
  locationCode?: string;
}

class ReceiveShipDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PartialLineDto)
  lines?: PartialLineDto[];
}

class CustomerDto {
  @IsString()
  @MinLength(1)
  code: string;

  @IsString()
  @MinLength(1)
  name: string;

  @IsOptional()
  @IsString()
  contact?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  paymentTermDays?: number;
}

class TransferLineDto {
  @IsString()
  @MinLength(1)
  sku: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsString()
  fromLocationId?: string;

  @IsOptional()
  @IsString()
  toLocationId?: string;

  @IsOptional()
  @IsString()
  fromLocationCode?: string;

  @IsOptional()
  @IsString()
  toLocationCode?: string;
}

class TransferDto {
  @IsString()
  fromWarehouseCode: string;

  @IsString()
  toWarehouseCode: string;

  @IsOptional()
  @IsString()
  note?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TransferLineDto)
  lines: TransferLineDto[];
}

class LocationTransferDto {
  @IsString()
  warehouseCode: string;

  @IsString()
  fromLocationId: string;

  @IsString()
  toLocationId: string;

  @IsString()
  @MinLength(1)
  sku: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @IsString()
  note?: string;
}

class StockReturnLineDto {
  @IsString()
  stockLineId: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  qty: number;
}

class StockReturnDto {
  @IsString()
  stockDocumentId: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StockReturnLineDto)
  lines: StockReturnLineDto[];
}

class InvoiceLineDto {
  @IsString()
  stockLineId: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.000001)
  qty: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  price?: number;
}

class PurchaseInvoiceDto {
  @IsString()
  supplierCode: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines: InvoiceLineDto[];
}

class SalesInvoiceDto {
  @IsString()
  customerCode: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => InvoiceLineDto)
  lines: InvoiceLineDto[];
}

class AllocationDto {
  @IsString()
  invoiceId: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount: number;
}

class PaymentDto {
  @IsString()
  supplierCode: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations: AllocationDto[];
}

class ReceiptDto {
  @IsString()
  customerCode: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0.01)
  amount: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AllocationDto)
  allocations: AllocationDto[];
}

class CreateStocktakeDto {
  @IsString()
  @MinLength(1)
  warehouseId: string;

  @IsOptional()
  @IsString()
  zoneId?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  locationIds?: string[];

  @IsOptional()
  @IsString()
  note?: string;
}

class StocktakeCountDto {
  @IsString()
  id: string;

  @Type(() => Number)
  @IsNumber()
  @Min(0)
  countedQty: number;
}

class UpdateStocktakeLinesDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => StocktakeCountDto)
  lines: StocktakeCountDto[];
}

class PeriodDto {
  @Type(() => Number)
  @IsNumber()
  year: number;

  @Type(() => Number)
  @IsNumber()
  month: number;
}

@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class ErpController {
  /**
   * 注入进销存和财务服务。
   */
  constructor(
    private readonly customers: CustomersService,
    private readonly suppliers: SuppliersService,
    private readonly purchasing: PurchasingService,
    private readonly sales: SalesService,
    private readonly transfers: TransfersService,
    private readonly finance: FinanceService,
    private readonly ledger: LedgerService,
    private readonly warehouses: WarehousesService,
    private readonly stocktakes: StocktakeService,
    private readonly reconcile: ReconcileService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
  ) {}

  @Staff("query", "purchase", "sales", "finance", "inbound", "outbound", "stocktake", "transfer", "org")
  @Get("warehouses")
  listWarehouses(@CurrentUser() user: AuthUser) {
    return this.warehouses.list(tenantScope(user));
  }

  @Staff("inbound", "outbound")
  @Post("warehouses")
  createWarehouse(@Body() dto: WarehouseDto, @CurrentUser() user: AuthUser) {
    return this.warehouses.create(dto, tenantScope(user));
  }

  @Staff("inbound", "outbound")
  @Patch("warehouses/:id")
  updateWarehouse(@Param("id") id: string, @Body() dto: Partial<WarehouseDto>, @CurrentUser() user: AuthUser) {
    return this.warehouses.update(id, dto, tenantScope(user));
  }

  @Staff("query", "purchase", "sales", "finance", "inbound", "outbound", "stocktake", "transfer", "org")
  @Get("warehouses/:id/layout")
  getWarehouseLayout(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.warehouses.getLayout(id, tenantScope(user));
  }

  @Staff("inbound", "outbound")
  @Post("warehouses/:id/layout")
  saveWarehouseLayout(@Param("id") id: string, @Body() dto: LayoutSaveDto, @CurrentUser() user: AuthUser) {
    return this.warehouses.saveLayout(id, {
      ...dto,
      overlays: dto.overlays as LayoutSaveInput["overlays"],
    }, tenantScope(user));
  }

  @Staff("query", "purchase", "sales", "finance", "inbound", "outbound", "stocktake", "transfer", "org")
  @Get("warehouses/:id/locations")
  listWarehouseLocations(@Param("id") id: string, @Query("itemId") itemId: string | undefined, @CurrentUser() user: AuthUser) {
    return this.warehouses.listLocations(id, itemId, tenantScope(user));
  }

  @Staff("query", "purchase", "sales", "finance", "inbound", "outbound", "stocktake", "transfer", "org")
  @Get("warehouses/:id/stock-by-location")
  warehouseStockByLocation(@Param("id") id: string, @Query("sku") sku: string | undefined, @CurrentUser() user: AuthUser) {
    return this.warehouses.stockByLocation(id, sku, tenantScope(user));
  }

  @Staff("transfer", "inbound", "outbound")
  @Post("location-transfers")
  locationTransfer(@Body() dto: LocationTransferDto, @CurrentUser() user: AuthUser) {
    return this.transfers.moveWithinWarehouse({ ...dto, userId: user.id, scope: tenantScope(user) });
  }

  @Staff("query", "purchase", "sales", "finance")
  @Get("customers")
  listCustomers(@CurrentUser() user: AuthUser) {
    return this.customers.list(tenantScope(user));
  }

  @Staff("sales")
  @Post("customers")
  createCustomer(@Body() dto: CustomerDto, @CurrentUser() user: AuthUser) {
    return this.customers.create(dto, tenantScope(user));
  }

  @Staff("sales")
  @Patch("customers/:id")
  updateCustomer(@Param("id") id: string, @Body() dto: Partial<CustomerDto>, @CurrentUser() user: AuthUser) {
    return this.customers.update(id, dto, tenantScope(user));
  }

  @Staff("query", "purchase", "finance")
  @Get("suppliers")
  listSuppliers(@CurrentUser() user: AuthUser) {
    return this.suppliers.list(tenantScope(user));
  }

  @Staff("purchase")
  @Post("suppliers")
  createSupplier(@Body() dto: CustomerDto, @CurrentUser() user: AuthUser) {
    return this.suppliers.create(dto, tenantScope(user));
  }

  @Staff("purchase")
  @Patch("suppliers/:id")
  updateSupplier(@Param("id") id: string, @Body() dto: Partial<CustomerDto>, @CurrentUser() user: AuthUser) {
    return this.suppliers.update(id, dto, tenantScope(user));
  }

  @Staff("query", "purchase", "approve_purchase", "inbound")
  @Get("purchase-orders")
  listPurchaseOrders(@CurrentUser() user: AuthUser) {
    return this.purchasing.list(tenantScope(user));
  }

  @Staff("purchase")
  @Post("purchase-orders/from-suggestions")
  createFromSuggestions(@Body() dto: CreatePurchaseDto, @CurrentUser() user: AuthUser) {
    return this.purchasing.createDraftFromSuggestion(dto.supplierCode, dto.lines, user.id, tenantScope(user));
  }

  @Staff("query", "purchase", "approve_purchase", "inbound")
  @Get("purchase-orders/:id")
  getPurchaseOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.purchasing.get(id, tenantScope(user));
  }

  @Staff("purchase")
  @Post("purchase-orders")
  createPurchaseOrder(@Body() dto: CreatePurchaseDto, @CurrentUser() user: AuthUser) {
    return this.purchasing.create({ ...dto, userId: user.id, scope: tenantScope(user) });
  }

  @Staff("approve_purchase")
  @Post("purchase-orders/:id/confirm")
  confirmPurchaseOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.purchasing.confirm(id, user.id, tenantScope(user));
  }

  @Staff("purchase")
  @Post("purchase-orders/:id/cancel")
  cancelPurchaseOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.purchasing.cancel(id, user.id, tenantScope(user));
  }

  @Staff("approve_purchase")
  @Post("purchase-orders/:id/unconfirm")
  unconfirmPurchaseOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.purchasing.unconfirm(id, user.id, tenantScope(user));
  }

  @Staff("approve_purchase")
  @Post("purchase-orders/:id/close")
  closePurchaseOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.purchasing.close(id, user.id, tenantScope(user));
  }

  @Staff("purchase", "inbound")
  @Post("purchase-orders/:id/receive")
  receivePurchaseOrder(@Param("id") id: string, @Body() dto: ReceiveShipDto, @CurrentUser() user: AuthUser) {
    return this.purchasing.receive(id, dto.lines, user.id, tenantScope(user));
  }

  @Staff("purchase")
  @Post("purchase-returns")
  purchaseReturn(@Body() dto: StockReturnDto, @CurrentUser() user: AuthUser) {
    return this.purchasing.returnGoods(dto.stockDocumentId, dto.lines, user.id, tenantScope(user));
  }

  @Staff("query", "sales", "approve_sales", "outbound")
  @Get("sales-orders")
  listSalesOrders(@CurrentUser() user: AuthUser) {
    return this.sales.list(tenantScope(user));
  }

  @Staff("query", "sales", "approve_sales", "outbound")
  @Get("sales-orders/:id")
  getSalesOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.sales.get(id, tenantScope(user));
  }

  @Staff("sales")
  @Post("sales-orders")
  createSalesOrder(@Body() dto: CreateSalesDto, @CurrentUser() user: AuthUser) {
    return this.sales.create({ ...dto, userId: user.id, scope: tenantScope(user) });
  }

  @Staff("approve_sales")
  @Post("sales-orders/:id/confirm")
  confirmSalesOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.sales.confirm(id, user.id, tenantScope(user));
  }

  @Staff("sales")
  @Post("sales-orders/:id/cancel")
  cancelSalesOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.sales.cancel(id, user.id, tenantScope(user));
  }

  @Staff("approve_sales")
  @Post("sales-orders/:id/unconfirm")
  unconfirmSalesOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.sales.unconfirm(id, user.id, tenantScope(user));
  }

  @Staff("approve_sales")
  @Post("sales-orders/:id/close")
  closeSalesOrder(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.sales.close(id, user.id, tenantScope(user));
  }

  @Staff("query", "sales", "outbound")
  @Get("sales-orders/:id/picks")
  salesPicks(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.sales.picks(id, tenantScope(user));
  }

  @Staff("sales", "outbound")
  @Post("sales-orders/:id/picks")
  rebuildSalesPicks(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.sales.rebuildPicks(id, tenantScope(user));
  }

  @Staff("sales", "outbound")
  @Post("sales-orders/:id/ship")
  shipSalesOrder(@Param("id") id: string, @Body() dto: ReceiveShipDto, @CurrentUser() user: AuthUser) {
    return this.sales.ship(id, dto.lines, user.id, tenantScope(user));
  }

  @Staff("sales")
  @Post("sales-returns")
  salesReturn(@Body() dto: StockReturnDto, @CurrentUser() user: AuthUser) {
    return this.sales.returnGoods(dto.stockDocumentId, dto.lines, user.id, tenantScope(user));
  }

  @Staff("query", "inbound", "outbound")
  @Get("transfers")
  listTransfers(@CurrentUser() user: AuthUser) {
    return this.transfers.list(tenantScope(user));
  }

  @Staff("transfer")
  @Post("transfers")
  createTransfer(@Body() dto: TransferDto, @CurrentUser() user: AuthUser) {
    return this.transfers.create(dto.fromWarehouseCode, dto.toWarehouseCode, dto.lines, dto.note, user.id, tenantScope(user));
  }

  @Staff("query", "finance")
  @Get("finance/uninvoiced-purchases")
  uninvoicedPurchases(@CurrentUser() user: AuthUser) {
    return this.finance.uninvoicedPurchases(tenantScope(user));
  }

  @Staff("query", "finance")
  @Get("finance/uninvoiced-sales")
  uninvoicedSales(@CurrentUser() user: AuthUser) {
    return this.finance.uninvoicedSales(tenantScope(user));
  }

  @Staff("query", "purchase")
  @Get("finance/returnable-purchases")
  returnablePurchases(@CurrentUser() user: AuthUser) {
    return this.finance.returnablePurchases(tenantScope(user));
  }

  @Staff("query", "sales")
  @Get("finance/returnable-sales")
  returnableSales(@CurrentUser() user: AuthUser) {
    return this.finance.returnableSales(tenantScope(user));
  }

  @Staff("query", "finance")
  @Get("finance/purchase-invoices")
  listPurchaseInvoices(@CurrentUser() user: AuthUser) {
    return this.finance.listPurchaseInvoices(tenantScope(user));
  }

  @Staff("finance")
  @Post("finance/purchase-invoices")
  createPurchaseInvoice(@Body() dto: PurchaseInvoiceDto, @CurrentUser() user: AuthUser) {
    return this.finance.createPurchaseInvoice(dto.supplierCode, dto.lines, undefined, tenantScope(user));
  }

  @Staff("query", "finance")
  @Get("finance/sales-invoices")
  listSalesInvoices(@CurrentUser() user: AuthUser) {
    return this.finance.listSalesInvoices(tenantScope(user));
  }

  @Staff("finance")
  @Post("finance/sales-invoices")
  createSalesInvoice(@Body() dto: SalesInvoiceDto, @CurrentUser() user: AuthUser) {
    return this.finance.createSalesInvoice(dto.customerCode, dto.lines, undefined, tenantScope(user));
  }

  @Staff("finance")
  @Post("finance/payments")
  paySupplier(@Body() dto: PaymentDto, @CurrentUser() user: AuthUser) {
    return this.finance.paySupplier(dto.supplierCode, dto.amount, dto.allocations, undefined, tenantScope(user));
  }

  @Staff("finance")
  @Post("finance/receipts")
  receiveCustomer(@Body() dto: ReceiptDto, @CurrentUser() user: AuthUser) {
    return this.finance.receiveCustomer(dto.customerCode, dto.amount, dto.allocations, undefined, tenantScope(user));
  }

  @Staff("query", "finance")
  @Get("finance/aging/customers")
  customerAging(@CurrentUser() user: AuthUser) {
    return this.finance.customerAging(tenantScope(user));
  }

  @Staff("query", "finance")
  @Get("finance/aging/suppliers")
  supplierAging(@CurrentUser() user: AuthUser) {
    return this.finance.supplierAging(tenantScope(user));
  }

  @Staff("query", "finance")
  @Get("finance/periods")
  periods(@CurrentUser() user: AuthUser) {
    return this.ledger.periods(tenantScope(user));
  }

  @Staff("finance")
  @Post("finance/periods/open")
  openPeriod(@Body() dto: PeriodDto, @CurrentUser() user: AuthUser) {
    return this.ledger.openPeriod(dto.year, dto.month, tenantScope(user), user.id);
  }

  @Staff("finance")
  @Post("finance/periods/close")
  closePeriod(@Body() dto: PeriodDto, @CurrentUser() user: AuthUser) {
    return this.ledger.closePeriod(dto.year, dto.month, tenantScope(user), user.id);
  }

  @Staff("query", "finance")
  @Get("finance/reports/trial-balance")
  trialBalance() {
    return this.ledger.trialBalance();
  }

  @Staff("query", "finance")
  @Get("finance/reports/balance-sheet")
  balanceSheet() {
    return this.ledger.balanceSheet();
  }

  @Staff("query", "finance")
  @Get("finance/reports/income")
  incomeStatement() {
    return this.ledger.incomeStatement();
  }

  @Staff("query", "finance")
  @Get("finance/journals")
  journals() {
    return this.ledger.journals();
  }

  @Staff("finance")
  @Post("finance/purchase-invoices/:id/void")
  voidPurchaseInvoice(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.finance.voidPurchaseInvoice(id, tenantScope(user), user.id);
  }

  @Staff("finance")
  @Post("finance/sales-invoices/:id/void")
  voidSalesInvoice(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.finance.voidSalesInvoice(id, tenantScope(user), user.id);
  }

  @Staff("query", "inbound", "outbound")
  @Get("stocktakes")
  listStocktakes(@CurrentUser() user: AuthUser) {
    return this.stocktakes.list(tenantScope(user));
  }

  @Staff("query", "inbound", "outbound")
  @Get("stocktakes/:id")
  getStocktake(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.stocktakes.get(id, tenantScope(user));
  }

  @Staff("inbound", "outbound")
  @Post("stocktakes")
  createStocktake(@Body() dto: CreateStocktakeDto, @CurrentUser() user: AuthUser) {
    return this.stocktakes.create({ ...dto, userId: user.id, scope: tenantScope(user) });
  }

  @Staff("inbound", "outbound")
  @Patch("stocktakes/:id/lines")
  updateStocktakeLines(@Param("id") id: string, @Body() dto: UpdateStocktakeLinesDto, @CurrentUser() user: AuthUser) {
    return this.stocktakes.updateLines(id, dto.lines, tenantScope(user));
  }

  @Staff("stocktake", "inbound", "outbound")
  @Post("stocktakes/:id/post")
  postStocktake(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.stocktakes.post(id, user.id, tenantScope(user));
  }

  @Staff("inbound", "outbound")
  @Post("stocktakes/:id/cancel")
  cancelStocktake(@Param("id") id: string, @CurrentUser() user: AuthUser) {
    return this.stocktakes.cancel(id, tenantScope(user));
  }

  @Staff("query", "inbound", "outbound", "finance")
  @Get("reconcile/balances")
  reconcileBalances(@Query("warehouseId") warehouseId: string | undefined, @CurrentUser() user: AuthUser) {
    return this.reconcile.balances(warehouseId || undefined, tenantScope(user));
  }

  @Staff("query")
  @Get("audit-logs")
  auditLogs(@Query("entityType") entityType: string | undefined, @CurrentUser() user: AuthUser) {
    return this.audit.list(entityType || undefined, tenantScope(user));
  }

}
