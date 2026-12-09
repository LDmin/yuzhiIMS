import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { ForbiddenException } from "@nestjs/common";
import { loadRootEnv } from "../common/load-env";
import { createPrismaClient } from "../prisma/create-client";
import { AuditService } from "./audit.service";
import { ensureDefaultLocation } from "./balance";
import { CustomersService } from "./customers.service";
import { FinanceService } from "./finance.service";
import { LedgerService } from "./ledger.service";
import { PurchasingService } from "./purchasing.service";
import { ReconcileService } from "./reconcile.service";
import { SalesService } from "./sales.service";
import { StocktakeService } from "./stocktake.service";

loadRootEnv();
process.env.DATABASE_URL = process.env.DATABASE_URL?.includes("yuzhi_test")
  ? process.env.DATABASE_URL
  : "postgresql://root:password@127.0.0.1:5432/yuzhi_test";

const prisma = createPrismaClient();
const audit = new AuditService(prisma as never);
const ledger = new LedgerService(prisma as never, audit);
const customers = new CustomersService(prisma as never);
const purchasing = new PurchasingService(prisma as never, ledger, audit);
const sales = new SalesService(prisma as never, ledger, audit);
const stocktakes = new StocktakeService(prisma as never, audit);
const reconcile = new ReconcileService(prisma as never);
const finance = new FinanceService(prisma as never, ledger, audit);

async function reset() {
  await prisma.auditLog.deleteMany();
  await prisma.pickListLine.deleteMany();
  await prisma.pickList.deleteMany();
  await prisma.stocktakeLine.deleteMany();
  await prisma.stocktake.deleteMany();
  await prisma.journalLine.deleteMany();
  await prisma.journalEntry.deleteMany();
  await prisma.fiscalPeriod.deleteMany();
  await prisma.glAccount.deleteMany();
  await prisma.paymentAllocation.deleteMany();
  await prisma.receiptAllocation.deleteMany();
  await prisma.supplierPayment.deleteMany();
  await prisma.customerReceipt.deleteMany();
  await prisma.purchaseInvoiceLine.deleteMany();
  await prisma.salesInvoiceLine.deleteMany();
  await prisma.purchaseInvoice.deleteMany();
  await prisma.salesInvoice.deleteMany();
  await prisma.stockReturnLine.deleteMany();
  await prisma.stockReturn.deleteMany();
  await prisma.transferOrderLine.deleteMany();
  await prisma.transferOrder.deleteMany();
  await prisma.purchaseOrderLine.deleteMany();
  await prisma.salesOrderLine.deleteMany();
  await prisma.purchaseOrder.deleteMany();
  await prisma.salesOrder.deleteMany();
  await prisma.docSequence.deleteMany();
  await prisma.inventoryTransaction.deleteMany();
  await prisma.stockDocumentLine.deleteMany();
  await prisma.stockDocument.deleteMany();
  await prisma.inventoryLocationBalance.deleteMany();
  await prisma.inventoryBalance.deleteMany();
  await prisma.demandPeriod.deleteMany();
  await prisma.planningPolicy.deleteMany();
  await prisma.itemSupplier.deleteMany();
  await prisma.item.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.warehouseLocation.deleteMany();
  await prisma.warehouseRack.deleteMany();
  await prisma.warehouseZone.deleteMany();
  await prisma.warehouseLayout.deleteMany();
  await prisma.memberWarehouse.deleteMany();
  await prisma.companyMember.deleteMany();
  await prisma.department.deleteMany();
  await prisma.warehouse.deleteMany();
  await prisma.company.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();
}

async function seedCompany(code: string, phone: string) {
  const day = new Date();
  await ledger.ensureAccounts();
  const company = await prisma.company.create({
    data: {
      code,
      name: `公司${code}`,
      plan: "trial",
      enabled: true,
      expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
    },
  });
  const scope = { companyId: company.id, warehouseIds: [] as string[] };
  await ledger.openPeriod(day.getFullYear(), day.getMonth() + 1, scope);
  const user = await prisma.user.create({
    data: {
      phone,
      displayName: `用户${code}`,
      role: "viewer",
      canQuery: true,
      accounts: {
        create: { provider: "credentials", providerAccountId: phone, passwordHash: "x" },
      },
      membership: {
        create: {
          companyId: company.id,
          kind: "owner",
          canQuery: true,
          canInbound: true,
          canOutbound: true,
          canPurchase: true,
          canSales: true,
          canFinance: true,
          canManageOrg: true,
        },
      },
    },
  });
  const warehouse = await prisma.warehouse.create({
    data: { companyId: company.id, code: "WH-MAIN", name: "主仓" },
  });
  const location = await prisma.$transaction((tx) => ensureDefaultLocation(tx, warehouse.id));
  const supplier = await prisma.supplier.create({
    data: { companyId: company.id, code: "SUP-01", name: "供应商", paymentTermDays: 30 },
  });
  await customers.create({ code: "CUS-01", name: "客户", paymentTermDays: 0 }, scope);
  const item = await prisma.item.create({
    data: {
      companyId: company.id,
      sku: "SKU-1",
      name: "物料",
      abcClass: "A",
      unitCost: 10,
      listPrice: 20,
      balances: { create: { warehouseId: warehouse.id, onHand: 50 } },
      locationBalances: {
        create: {
          warehouseId: warehouse.id,
          locationId: location.id,
          onHand: 50,
        },
      },
      suppliers: { create: { supplierId: supplier.id, leadTimeDays: 7, moq: 1, price: 10, isPrimary: true } },
    },
  });
  return { company, user, scope, warehouse, item };
}

async function expectForbidden(fn: () => Promise<unknown>) {
  await assert.rejects(fn, (error: unknown) => error instanceof ForbiddenException || (error as { status?: number }).status === 403);
}

describe("ERP tenant isolation", () => {
  before(async () => {
    await prisma.$connect();
  });

  after(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await reset();
  });

  it("跨公司取消采购、退货、作废发票、盘点与对账审计均拒绝", async () => {
    const a = await seedCompany("COA", "13800001111");
    const b = await seedCompany("COB", "13800002222");

    const draft = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 5, price: 10 }],
      userId: a.user.id,
      scope: a.scope,
    });
    await expectForbidden(() => purchasing.cancel(draft.id, b.user.id, b.scope));

    const po = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 8, price: 10 }],
      scope: a.scope,
    });
    await purchasing.confirm(po.id, undefined, a.scope);
    const receipt = await purchasing.receive(po.id, undefined, undefined, a.scope);
    await expectForbidden(() =>
      purchasing.returnGoods(receipt.document.id, [{ stockLineId: receipt.document.lines[0].id, qty: 1 }], b.user.id, b.scope),
    );

    const invoice = await finance.createPurchaseInvoice(
      "SUP-01",
      [{ stockLineId: receipt.document.lines[0].id, qty: 2, price: 10 }],
      undefined,
      a.scope,
    );
    await expectForbidden(() => finance.voidPurchaseInvoice(invoice.id, b.scope));

    const so = await sales.create({ customerCode: "CUS-01", lines: [{ sku: "SKU-1", qty: 3, price: 20 }], scope: a.scope });
    await sales.confirm(so.id, a.user.id, a.scope);
    await expectForbidden(() => sales.picks(so.id, b.scope));
    const ship = await sales.ship(so.id, undefined, undefined, a.scope);
    await expectForbidden(() =>
      sales.returnGoods(ship.document.id, [{ stockLineId: ship.document.lines[0].id, qty: 1 }], b.user.id, b.scope),
    );

    const sheet = await stocktakes.create({ warehouseId: a.warehouse.id, scope: a.scope });
    await expectForbidden(() => stocktakes.updateLines(sheet.id, [{ id: sheet.lines[0].id, countedQty: 1 }], b.scope));
    await expectForbidden(() => stocktakes.post(sheet.id, b.user.id, b.scope));
    await expectForbidden(() => stocktakes.cancel(sheet.id, b.scope));
    await expectForbidden(() => reconcile.balances(a.warehouse.id, b.scope));

    await purchasing.cancel(draft.id, a.user.id, a.scope);
    const foreignLogs = await audit.list("purchase_order", b.scope);
    assert.equal(foreignLogs.some((row) => row.entityId === draft.id), false);
    const ownLogs = await audit.list("purchase_order", a.scope);
    assert.ok(ownLogs.some((row) => row.entityId === draft.id));
  });

  it("公司 A 关账不影响公司 B 过账", async () => {
    const a = await seedCompany("COA", "13800001111");
    const b = await seedCompany("COB", "13800002222");
    const day = new Date();
    await ledger.closePeriod(day.getFullYear(), day.getMonth() + 1, a.scope);

    await assert.rejects(
      () =>
        purchasing
          .create({ supplierCode: "SUP-01", lines: [{ sku: "SKU-1", qty: 1, price: 10 }], scope: a.scope })
          .then(async (order) => {
            await purchasing.confirm(order.id, undefined, a.scope);
            await purchasing.receive(order.id, undefined, undefined, a.scope);
          }),
      /会计期间未打开/,
    );

    const po = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 2, price: 10 }],
      scope: b.scope,
    });
    await purchasing.confirm(po.id, undefined, b.scope);
    const receipt = await purchasing.receive(po.id, undefined, undefined, b.scope);
    assert.equal(receipt.order.status, "received");
  });
});
