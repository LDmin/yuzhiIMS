import { Module } from "@nestjs/common";
import { AuditService } from "./audit.service";
import { CustomersService } from "./customers.service";
import { ErpController } from "./erp.controller";
import { FinanceService } from "./finance.service";
import { LedgerService } from "./ledger.service";
import { PurchasingService } from "./purchasing.service";
import { ReconcileService } from "./reconcile.service";
import { SalesService } from "./sales.service";
import { StocktakeService } from "./stocktake.service";
import { SuppliersService } from "./suppliers.service";
import { TransfersService } from "./transfers.service";
import { WarehousesService } from "./warehouses.service";

@Module({
  controllers: [ErpController],
  providers: [
    CustomersService,
    SuppliersService,
    WarehousesService,
    PurchasingService,
    SalesService,
    TransfersService,
    FinanceService,
    LedgerService,
    StocktakeService,
    ReconcileService,
    AuditService,
  ],
  exports: [
    CustomersService,
    SuppliersService,
    WarehousesService,
    PurchasingService,
    SalesService,
    TransfersService,
    FinanceService,
    LedgerService,
    StocktakeService,
    ReconcileService,
    AuditService,
  ],
})
export class ErpModule {}
