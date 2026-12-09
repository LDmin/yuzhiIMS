import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { ADMIN_TOOL_NAMES } from "@yuzhi/shared";
import { loadRootEnv } from "../common/load-env";
import { WRITE_TOOLS, buildToolSchemas } from "../ai/tools";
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
import { TransfersService } from "./transfers.service";
import { replenishmentGap } from "./money";
import { num } from "../common/numbers";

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
const transfers = new TransfersService(prisma as never, audit);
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

async function seedBase() {
  const day = new Date();
  await ledger.ensureAccounts();
  const company = await prisma.company.create({
    data: {
      code: "TEST",
      name: "测试公司",
      plan: "trial",
      enabled: true,
      expiresAt: new Date(Date.now() + 30 * 24 * 3600 * 1000),
    },
  });
  const scope = { companyId: company.id, warehouseIds: [] as string[] };
  await ledger.openPeriod(day.getFullYear(), day.getMonth() + 1, scope);
  const user = await prisma.user.create({
    data: {
      phone: "13800009999",
      displayName: "测试员",
      role: "viewer",
      canQuery: true,
      canInbound: true,
      canOutbound: true,
      canPurchase: true,
      canSales: true,
      canFinance: true,
      accounts: {
        create: { provider: "credentials", providerAccountId: "tester", passwordHash: "x" },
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
  const wh1 = await prisma.warehouse.create({ data: { companyId: company.id, code: "WH-MAIN", name: "主仓" } });
  const wh2 = await prisma.warehouse.create({ data: { companyId: company.id, code: "WH-2", name: "分仓" } });
  const locMain = await prisma.$transaction((tx) => ensureDefaultLocation(tx, wh1.id));
  const locAlt = await prisma.warehouseLocation.create({
    data: {
      warehouseId: wh1.id,
      code: "R01-01-1",
      kind: "rack_slot",
      bay: 1,
      level: 1,
      x: 10,
      y: 10,
      width: 40,
      height: 30,
    },
  });
  await prisma.$transaction((tx) => ensureDefaultLocation(tx, wh2.id));
  const supplier = await prisma.supplier.create({
    data: { companyId: company.id, code: "SUP-01", name: "供应商一", paymentTermDays: 30 },
  });
  await customers.create({ code: "CUS-01", name: "现结客户", paymentTermDays: 0 }, scope);
  await customers.create({ code: "CUS-02", name: "账期客户", paymentTermDays: 30 }, scope);
  const item = await prisma.item.create({
    data: {
      companyId: company.id,
      sku: "SKU-1",
      name: "测试物料",
      abcClass: "A",
      unitCost: 10,
      listPrice: 20,
      policy: {
        create: {
          serviceLevel: 0.95,
          orderCycleDays: 28,
          leadTimeDays: 7,
          forecastInterval: "week",
          forecastMethod: "moving_average",
          alpha: 0.3,
          beta: 0.4,
          movingWindow: 3,
          orderCost: 50,
          carryingCostRate: 0.2,
        },
      },
      suppliers: { create: { supplierId: supplier.id, leadTimeDays: 7, moq: 1, price: 10, isPrimary: true } },
      balances: { create: { warehouseId: wh1.id, onHand: 100 } },
      locationBalances: { create: { warehouseId: wh1.id, locationId: locMain.id, onHand: 100 } },
    },
  });
  return { user, company, scope, wh1, wh2, supplier, item, locMain, locAlt };
}

describe("ERP trade flow", () => {
  before(async () => {
    await prisma.$connect();
  });

  after(async () => {
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await reset();
  });

  it("采购确认增加在途，部分收货更新现存和移动平均", async () => {
    const { item, scope } = await seedBase();
    const order = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 40, price: 12 }],
      scope,
    });
    await purchasing.confirm(order.id, undefined, scope);
    let balance = await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(balance.inTransit), 40);

    const received = await purchasing.receive(order.id, [{ lineId: order.lines[0].id, qty: 10 }], undefined, scope);
    balance = await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(balance.inTransit), 30);
    assert.equal(num(balance.onHand), 110);
    const updated = await prisma.item.findUniqueOrThrow({ where: { id: item.id } });
    assert.ok(Math.abs(num(updated.unitCost) - (100 * 10 + 10 * 12) / 110) < 1e-6);
    assert.equal(received.order.status, "partial");
  });

  it("销售确认占用库存，可用不足时失败，发货同时减少占用和现存", async () => {
    const { item, scope } = await seedBase();
    await assert.rejects(
      () =>
        sales.create({ customerCode: "CUS-02", lines: [{ sku: "SKU-1", qty: 200 }], scope }).then(async (order) => {
          await sales.confirm(order.id, undefined, scope);
        }),
      /可用库存不足/,
    );

    const order = await sales.create({ customerCode: "CUS-02", lines: [{ sku: "SKU-1", qty: 30, price: 20 }], scope });
    await sales.confirm(order.id, undefined, scope);
    let balance = await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(balance.allocated), 30);

    await sales.ship(order.id, [{ lineId: order.lines[0].id, qty: 10 }], undefined, scope);
    balance = await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(balance.allocated), 20);
    assert.equal(num(balance.onHand), 90);
  });

  it("调拨后两仓现存之和不变", async () => {
    const { item, wh1, wh2, scope } = await seedBase();
    await transfers.create("WH-MAIN", "WH-2", [{ sku: "SKU-1", qty: 25 }], undefined, undefined, scope);
    const a = await prisma.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_itemId: { warehouseId: wh1.id, itemId: item.id } },
    });
    const b = await prisma.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_itemId: { warehouseId: wh2.id, itemId: item.id } },
    });
    assert.equal(num(a.onHand) + num(b.onHand), 100);
  });

  it("收货到指定库位、发货扣库位，仓级合计与库位一致", async () => {
    const { item, wh1, locMain, locAlt, scope } = await seedBase();
    const order = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 20, price: 12 }],
      scope,
    });
    await purchasing.confirm(order.id, undefined, scope);
    await purchasing.receive(order.id, [{ lineId: order.lines[0].id, qty: 20, locationId: locAlt.id }], undefined, scope);

    const altBal = await prisma.inventoryLocationBalance.findUniqueOrThrow({
      where: { locationId_itemId: { locationId: locAlt.id, itemId: item.id } },
    });
    assert.equal(num(altBal.onHand), 20);

    const so = await sales.create({ customerCode: "CUS-01", lines: [{ sku: "SKU-1", qty: 15, price: 20 }], scope });
    await sales.confirm(so.id, undefined, scope);
    await sales.ship(so.id, [{ lineId: so.lines[0].id, qty: 15, locationId: locMain.id }], undefined, scope);

    const mainBal = await prisma.inventoryLocationBalance.findUniqueOrThrow({
      where: { locationId_itemId: { locationId: locMain.id, itemId: item.id } },
    });
    assert.equal(num(mainBal.onHand), 85);

    const warehouseBal = await prisma.inventoryBalance.findUniqueOrThrow({
      where: { warehouseId_itemId: { warehouseId: wh1.id, itemId: item.id } },
    });
    const locSum = await prisma.inventoryLocationBalance.findMany({
      where: { warehouseId: wh1.id, itemId: item.id },
    });
    const sumOnHand = locSum.reduce((acc, row) => acc + num(row.onHand), 0);
    assert.equal(num(warehouseBal.onHand), 105);
    assert.equal(sumOnHand, num(warehouseBal.onHand));
  });

  it("销售出库回写需求，缺货期不被覆盖", async () => {
    const { item, scope } = await seedBase();
    const start = new Date();
    const monday = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate()));
    const weekday = monday.getUTCDay();
    monday.setUTCDate(monday.getUTCDate() - (weekday === 0 ? 6 : weekday - 1));
    await prisma.demandPeriod.create({
      data: {
        itemId: item.id,
        periodStart: monday,
        actualDemand: 5,
        salesQty: 5,
        stockoutFlag: true,
      },
    });
    const order = await sales.create({ customerCode: "CUS-01", lines: [{ sku: "SKU-1", qty: 8, price: 20 }], scope });
    await sales.confirm(order.id, undefined, scope);
    await sales.ship(order.id, undefined, undefined, scope);
    const demand = await prisma.demandPeriod.findUniqueOrThrow({
      where: { itemId_periodStart: { itemId: item.id, periodStart: monday } },
    });
    assert.equal(num(demand.actualDemand), 5);
  });

  it("补货缺口含占用，AI 草稿采购单停在 draft", async () => {
    assert.equal(replenishmentGap(50, 10, 5, 20), 55);
    const tools = buildToolSchemas("admin", "viewer").map((row) =>
      row.type === "function" ? row.function.name : "",
    );
    for (const name of [
      "create_purchase_draft",
      "list_purchase_orders",
      "list_sales_orders",
      "list_customer_aging",
      "list_supplier_aging",
    ]) {
      assert.ok(tools.includes(name), name);
      assert.ok((ADMIN_TOOL_NAMES as readonly string[]).includes(name), name);
    }
    assert.ok((WRITE_TOOLS as readonly string[]).includes("create_purchase_draft"));

    const { scope } = await seedBase();
    const draft = await purchasing.createDraftFromSuggestion("SUP-01", [{ sku: "SKU-1", qty: 15 }], undefined, scope);
    assert.equal(draft.status, "draft");
  });

  it("采购退货回冲数量，销售退货按原成本入库", async () => {
    const { item, scope } = await seedBase();
    const po = await purchasing.create({ supplierCode: "SUP-01", lines: [{ sku: "SKU-1", qty: 20, price: 15 }], scope });
    await purchasing.confirm(po.id, undefined, scope);
    const receipt = await purchasing.receive(po.id, undefined, undefined, scope);
    const stockLineId = receipt.document.lines[0].id;
    await purchasing.returnGoods(receipt.document.id, [{ stockLineId, qty: 5 }], undefined, scope);
    const balance = await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(balance.onHand), 115);

    const so = await sales.create({ customerCode: "CUS-01", lines: [{ sku: "SKU-1", qty: 10, price: 25 }], scope });
    await sales.confirm(so.id, undefined, scope);
    const ship = await sales.ship(so.id, undefined, undefined, scope);
    const outLine = ship.document.lines[0];
    const costBefore = num((await prisma.item.findUniqueOrThrow({ where: { id: item.id } })).unitCost);
    await sales.returnGoods(ship.document.id, [{ stockLineId: outLine.id, qty: 4 }], undefined, scope);
    const after = await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(after.onHand), 109);
    const costAfter = num((await prisma.item.findUniqueOrThrow({ where: { id: item.id } })).unitCost);
    assert.ok(Math.abs(costBefore - costAfter) < 1e-6);
  });

  it("发票部分核销、账龄和关闭期间拒绝过账", async () => {
    const { scope } = await seedBase();
    const po = await purchasing.create({ supplierCode: "SUP-01", lines: [{ sku: "SKU-1", qty: 10, price: 10 }], scope });
    await purchasing.confirm(po.id, undefined, scope);
    const receipt = await purchasing.receive(po.id, undefined, undefined, scope);
    const invoice = await finance.createPurchaseInvoice(
      "SUP-01",
      [{ stockLineId: receipt.document.lines[0].id, qty: 10, price: 10 }],
      undefined,
      scope,
    );
    assert.equal(invoice.total, 113);
    await finance.paySupplier("SUP-01", 50, [{ invoiceId: invoice.id, amount: 50 }], undefined, scope);
    const listed = await finance.listPurchaseInvoices(scope);
    assert.equal(listed[0].status, "partial");
    assert.equal(listed[0].open, 63);

    const so = await sales.create({ customerCode: "CUS-02", lines: [{ sku: "SKU-1", qty: 5, price: 20 }], scope });
    await sales.confirm(so.id, undefined, scope);
    const ship = await sales.ship(so.id, undefined, undefined, scope);
    const salesInvoice = await finance.createSalesInvoice(
      "CUS-02",
      [{ stockLineId: ship.document.lines[0].id, qty: 5, price: 20 }],
      undefined,
      scope,
    );
    const aging = await finance.customerAging(scope);
    assert.ok(aging.some((row) => row.docNo === salesInvoice.docNo));

    const day = new Date();
    await ledger.closePeriod(day.getFullYear(), day.getMonth() + 1, scope);
    await assert.rejects(
      () =>
        purchasing.create({ supplierCode: "SUP-01", lines: [{ sku: "SKU-1", qty: 1, price: 10 }], scope }).then(async (order) => {
          await purchasing.confirm(order.id, undefined, scope);
          await purchasing.receive(order.id, undefined, undefined, scope);
        }),
      /会计期间未打开/,
    );
    // 关账后调拨 / 盘点也应拒绝（存货过账统一拦期间）
    await assert.rejects(
      () => transfers.create("WH-MAIN", "WH-2", [{ sku: "SKU-1", qty: 1 }], undefined, undefined, scope),
      /会计期间未打开/,
    );

    const trial = await ledger.trialBalance();
    for (const row of trial) {
      // 逐科目不强制借贷相等，整表在关账前业务过账应保持凭证内平衡
      assert.ok(row.debit >= 0);
      assert.ok(row.credit >= 0);
    }
  });

  it("盘点按差异调整现存，对账能发现仓级与库位不一致", async () => {
    const { item, wh1, scope } = await seedBase();
    const clean = await reconcile.balances(wh1.id, scope);
    assert.equal(clean.mismatches.length, 0);

    const sheet = await stocktakes.create({ warehouseId: wh1.id, scope });
    assert.equal(sheet.lines.length, 1);
    assert.equal(sheet.lines[0].bookQty, 100);
    const counting = await stocktakes.updateLines(sheet.id, [{ id: sheet.lines[0].id, countedQty: 90 }], scope);
    assert.equal(counting.status, "counting");
    const posted = await stocktakes.post(sheet.id, undefined, scope);
    assert.equal(posted.status, "posted");
    assert.equal(posted.lines[0].varianceQty, -10);

    const balance = await prisma.inventoryBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(balance.onHand), 90);
    const location = await prisma.inventoryLocationBalance.findFirstOrThrow({ where: { itemId: item.id } });
    assert.equal(num(location.onHand), 90);
    const document = await prisma.stockDocument.findFirstOrThrow({ where: { sourceType: "stocktake" } });
    assert.equal(document.type, "adjust");
    assert.equal(document.sourceId, sheet.id);

    await prisma.inventoryBalance.update({ where: { id: balance.id }, data: { onHand: 95 } });
    const dirty = await reconcile.balances(wh1.id, scope);
    const gap = dirty.mismatches.find((row) => row.sku === "SKU-1");
    assert.ok(gap);
    assert.ok(Math.abs(gap.locationGap - 5) < 1e-6);
  });

  it("草稿采购可取消并留下审计，销售确认生成拣货建议", async () => {
    const { user, scope } = await seedBase();
    const order = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 4, price: 10 }],
      userId: user.id,
      scope,
    });
    const cancelled = await purchasing.cancel(order.id, user.id, scope);
    assert.equal(cancelled.status, "cancelled");
    const logs = await audit.list("purchase_order", scope);
    assert.ok(logs.some((row) => row.action === "cancel" && row.entityId === order.id));

    const salesOrder = await sales.create({ customerCode: "CUS-01", lines: [{ sku: "SKU-1", qty: 12, price: 20 }], scope });
    await sales.confirm(salesOrder.id, user.id, scope);
    const picks = await sales.picks(salesOrder.id, scope);
    assert.ok(picks);
    assert.equal(
      picks.lines.reduce((sum, line) => sum + line.qty, 0),
      12,
    );
  });

  it("采购反确认与关闭释放在途，退货后订单状态可再收", async () => {
    const { item, wh1, scope } = await seedBase();
    const draft = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 10, price: 10 }],
      scope,
    });
    await purchasing.confirm(draft.id, undefined, scope);
    let balance = await prisma.inventoryBalance.findFirstOrThrow({
      where: { warehouseId: wh1.id, itemId: item.id },
    });
    assert.equal(num(balance.inTransit), 10);
    const undone = await purchasing.unconfirm(draft.id, undefined, scope);
    assert.equal(undone.status, "draft");
    balance = await prisma.inventoryBalance.findFirstOrThrow({
      where: { warehouseId: wh1.id, itemId: item.id },
    });
    assert.equal(num(balance.inTransit), 0);

    await purchasing.confirm(draft.id, undefined, scope);
    await purchasing.receive(draft.id, [{ lineId: draft.lines[0].id, qty: 4 }], undefined, scope);
    const closed = await purchasing.close(draft.id, undefined, scope);
    assert.equal(closed.status, "closed");
    balance = await prisma.inventoryBalance.findFirstOrThrow({
      where: { warehouseId: wh1.id, itemId: item.id },
    });
    assert.equal(num(balance.inTransit), 0);

    const po2 = await purchasing.create({
      supplierCode: "SUP-01",
      lines: [{ sku: "SKU-1", qty: 8, price: 10 }],
      scope,
    });
    await purchasing.confirm(po2.id, undefined, scope);
    const receipt = await purchasing.receive(po2.id, undefined, undefined, scope);
    assert.equal(receipt.order.status, "received");
    await purchasing.returnGoods(
      receipt.document.id,
      [{ stockLineId: receipt.document.lines[0].id, qty: 3 }],
      undefined,
      scope,
    );
    const afterReturn = await purchasing.get(po2.id, scope);
    assert.equal(afterReturn.status, "partial");
    assert.equal(afterReturn.lines[0].receivedQty, 5);
    balance = await prisma.inventoryBalance.findFirstOrThrow({
      where: { warehouseId: wh1.id, itemId: item.id },
    });
    assert.equal(num(balance.inTransit), 3);
    const again = await purchasing.receive(po2.id, [{ lineId: afterReturn.lines[0].id, qty: 3 }], undefined, scope);
    assert.equal(again.order.status, "received");
  });

  it("未核销发票可以作废并红冲凭证", async () => {
    const { scope } = await seedBase();
    const po = await purchasing.create({ supplierCode: "SUP-01", lines: [{ sku: "SKU-1", qty: 6, price: 10 }], scope });
    await purchasing.confirm(po.id, undefined, scope);
    const receipt = await purchasing.receive(po.id, undefined, undefined, scope);
    const invoice = await finance.createPurchaseInvoice(
      "SUP-01",
      [{ stockLineId: receipt.document.lines[0].id, qty: 6, price: 10 }],
      undefined,
      scope,
    );
    const voided = await finance.voidPurchaseInvoice(invoice.id, scope);
    assert.equal(voided.status, "voided");
    const stockLine = await prisma.stockDocumentLine.findUniqueOrThrow({ where: { id: receipt.document.lines[0].id } });
    assert.equal(num(stockLine.invoicedQty), 0);
    const reversed = await prisma.journalEntry.findFirst({
      where: { sourceType: "purchase_invoice_reverse", sourceId: invoice.id },
    });
    assert.ok(reversed);
    const aging = await finance.supplierAging(scope);
    assert.equal(aging.some((row) => row.docNo === invoice.docNo), false);
  });
});
