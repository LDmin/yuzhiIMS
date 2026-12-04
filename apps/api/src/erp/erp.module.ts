import { Module } from "@nestjs/common";
import { CustomersService } from "./customers.service";
import { ErpController } from "./erp.controller";
import { FinanceService } from "./finance.service";
import { LedgerService } from "./ledger.service";
import { PurchasingService } from "./purchasing.service";
import { SalesService } from "./sales.service";
import { TransfersService } from "./transfers.service";

@Module({
  controllers: [ErpController],
  providers: [
    CustomersService,
    PurchasingService,
    SalesService,
    TransfersService,
    FinanceService,
    LedgerService,
  ],
  exports: [
    CustomersService,
    PurchasingService,
    SalesService,
    TransfersService,
    FinanceService,
    LedgerService,
  ],
})
export class ErpModule {}
