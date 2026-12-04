import { Body, Controller, Get, Param, Patch, Post, UseGuards } from "@nestjs/common";
import { Type } from "class-transformer";
import {
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
  ValidateNested,
} from "class-validator";
import { AuthUser, CurrentUser, Staff } from "../auth/auth.decorators";
import { JwtAuthGuard, RolesGuard } from "../auth/auth.guards";
import { CustomersService } from "./customers.service";
import { FinanceService } from "./finance.service";
import { LedgerService } from "./ledger.service";
import { PurchasingService } from "./purchasing.service";
import { SalesService } from "./sales.service";
import { TransfersService } from "./transfers.service";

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
  @Type(() => LineQtyDto)
  lines: LineQtyDto[];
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
    private readonly purchasing: PurchasingService,
    private readonly sales: SalesService,
    private readonly transfers: TransfersService,
    private readonly finance: FinanceService,
    private readonly ledger: LedgerService,
  ) {}

  @Staff("query", "purchase", "sales", "finance")
  @Get("customers")
  listCustomers() {
    return this.customers.list();
  }

  @Staff("sales")
  @Post("customers")
  createCustomer(@Body() dto: CustomerDto) {
    return this.customers.create(dto);
  }

  @Staff("sales")
  @Patch("customers/:id")
  updateCustomer(@Param("id") id: string, @Body() dto: Partial<CustomerDto>) {
    return this.customers.update(id, dto);
  }

  @Staff("query", "purchase")
  @Get("purchase-orders")
  listPurchaseOrders() {
    return this.purchasing.list();
  }

  @Staff("query", "purchase")
  @Get("purchase-orders/:id")
  getPurchaseOrder(@Param("id") id: string) {
    return this.purchasing.get(id);
  }

  @Staff("purchase")
  @Post("purchase-orders")
  createPurchaseOrder(@Body() dto: CreatePurchaseDto, @CurrentUser() user: AuthUser) {
    return this.purchasing.create({ ...dto, userId: user.id });
  }

  @Staff("purchase")
  @Post("purchase-orders/:id/confirm")
  confirmPurchaseOrder(@Param("id") id: string) {
    return this.purchasing.confirm(id);
  }

  @Staff("purchase", "inbound")
  @Post("purchase-orders/:id/receive")
  receivePurchaseOrder(@Param("id") id: string, @Body() dto: ReceiveShipDto, @CurrentUser() user: AuthUser) {
    return this.purchasing.receive(id, dto.lines, user.id);
  }

  @Staff("purchase")
  @Post("purchase-returns")
  purchaseReturn(@Body() dto: StockReturnDto, @CurrentUser() user: AuthUser) {
    return this.purchasing.returnGoods(dto.stockDocumentId, dto.lines, user.id);
  }

  @Staff("query", "sales")
  @Get("sales-orders")
  listSalesOrders() {
    return this.sales.list();
  }

  @Staff("query", "sales")
  @Get("sales-orders/:id")
  getSalesOrder(@Param("id") id: string) {
    return this.sales.get(id);
  }

  @Staff("sales")
  @Post("sales-orders")
  createSalesOrder(@Body() dto: CreateSalesDto, @CurrentUser() user: AuthUser) {
    return this.sales.create({ ...dto, userId: user.id });
  }

  @Staff("sales")
  @Post("sales-orders/:id/confirm")
  confirmSalesOrder(@Param("id") id: string) {
    return this.sales.confirm(id);
  }

  @Staff("sales", "outbound")
  @Post("sales-orders/:id/ship")
  shipSalesOrder(@Param("id") id: string, @Body() dto: ReceiveShipDto, @CurrentUser() user: AuthUser) {
    return this.sales.ship(id, dto.lines, user.id);
  }

  @Staff("sales")
  @Post("sales-returns")
  salesReturn(@Body() dto: StockReturnDto, @CurrentUser() user: AuthUser) {
    return this.sales.returnGoods(dto.stockDocumentId, dto.lines, user.id);
  }

  @Staff("query", "inbound", "outbound")
  @Get("transfers")
  listTransfers() {
    return this.transfers.list();
  }

  @Staff("inbound", "outbound")
  @Post("transfers")
  createTransfer(@Body() dto: TransferDto, @CurrentUser() user: AuthUser) {
    return this.transfers.create(dto.fromWarehouseCode, dto.toWarehouseCode, dto.lines, dto.note, user.id);
  }

  @Staff("query", "finance")
  @Get("finance/purchase-invoices")
  listPurchaseInvoices() {
    return this.finance.listPurchaseInvoices();
  }

  @Staff("finance")
  @Post("finance/purchase-invoices")
  createPurchaseInvoice(@Body() dto: PurchaseInvoiceDto) {
    return this.finance.createPurchaseInvoice(dto.supplierCode, dto.lines);
  }

  @Staff("query", "finance")
  @Get("finance/sales-invoices")
  listSalesInvoices() {
    return this.finance.listSalesInvoices();
  }

  @Staff("finance")
  @Post("finance/sales-invoices")
  createSalesInvoice(@Body() dto: SalesInvoiceDto) {
    return this.finance.createSalesInvoice(dto.customerCode, dto.lines);
  }

  @Staff("finance")
  @Post("finance/payments")
  paySupplier(@Body() dto: PaymentDto) {
    return this.finance.paySupplier(dto.supplierCode, dto.amount, dto.allocations);
  }

  @Staff("finance")
  @Post("finance/receipts")
  receiveCustomer(@Body() dto: ReceiptDto) {
    return this.finance.receiveCustomer(dto.customerCode, dto.amount, dto.allocations);
  }

  @Staff("query", "finance")
  @Get("finance/aging/customers")
  customerAging() {
    return this.finance.customerAging();
  }

  @Staff("query", "finance")
  @Get("finance/aging/suppliers")
  supplierAging() {
    return this.finance.supplierAging();
  }

  @Staff("query", "finance")
  @Get("finance/periods")
  periods() {
    return this.ledger.periods();
  }

  @Staff("finance")
  @Post("finance/periods/open")
  openPeriod(@Body() dto: PeriodDto) {
    return this.ledger.openPeriod(dto.year, dto.month);
  }

  @Staff("finance")
  @Post("finance/periods/close")
  closePeriod(@Body() dto: PeriodDto) {
    return this.ledger.closePeriod(dto.year, dto.month);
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

  @Staff("purchase")
  @Post("purchase-orders/from-suggestions")
  createFromSuggestions(
    @Body() dto: CreatePurchaseDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.purchasing.createDraftFromSuggestion(dto.supplierCode, dto.lines, user.id);
  }
}
