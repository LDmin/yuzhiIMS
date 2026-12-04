import { mkdirSync, writeFileSync } from "fs";
import { join } from "path";
import { AbcClass } from "../src/generated/prisma/client";
import bcrypt from "bcryptjs";
import { planItem } from "@yuzhi/planning";
import { DEFAULT_AI_PROMPTS } from "../src/ai/prompts";
import { CHART } from "../src/erp/ledger.service";
import { shanghaiDay } from "../src/erp/dates";
import { createPrismaClient } from "../src/prisma/create-client";

const prisma = createPrismaClient();

const basic = [270, 235, 286, 270, 301, 295, 280, 310, 260, 290, 305, 275, 288, 312, 298, 284];
const mid = [42, 38, 55, 47, 51, 44, 60, 49, 46, 53, 41, 58];
const slow = [8, 6, 11, 7, 9, 5, 12, 8, 7, 10];

const catalog: Array<{
  sku: string;
  name: string;
  abc: AbcClass;
  cost: number;
  group: "TOP" | "PANTS" | "HAT" | "SCARF";
  color: string;
  size: string;
  onHand: number;
  demand: number[];
  stockoutAt?: number;
  oneTimeAt?: number;
}> = [
  { sku: "TEE-White", name: "纯棉 T 恤 白色", abc: "A", cost: 39, group: "TOP", color: "白色", size: "M", onHand: 800, demand: basic },
  { sku: "TEE-Black", name: "纯棉 T 恤 黑色", abc: "A", cost: 39, group: "TOP", color: "黑色", size: "M", onHand: 40, demand: basic.map((value) => Math.round(value * 0.72)) },
  { sku: "SHIRT-Blue", name: "牛津纺衬衫 蓝色", abc: "B", cost: 89, group: "TOP", color: "蓝色", size: "L", onHand: 120, demand: mid },
  { sku: "KNIT-Gray", name: "圆领毛衣 灰色", abc: "B", cost: 129, group: "TOP", color: "灰色", size: "M", onHand: 60, demand: mid.slice(0, 8) },
  { sku: "JACKET-Khaki", name: "工装外套 卡其", abc: "A", cost: 259, group: "TOP", color: "卡其", size: "L", onHand: 25, demand: mid.slice(0, 10) },
  { sku: "JEAN-Blue", name: "直筒牛仔裤 蓝色", abc: "A", cost: 159, group: "PANTS", color: "蓝色", size: "32", onHand: 220, demand: basic.slice(0, 12) },
  { sku: "JEAN-Black", name: "修身牛仔裤 黑色", abc: "B", cost: 169, group: "PANTS", color: "黑色", size: "31", onHand: 18, demand: basic.slice(0, 10).map((value) => Math.round(value * 0.45)) },
  { sku: "CHINO-Khaki", name: "休闲长裤 卡其", abc: "B", cost: 139, group: "PANTS", color: "卡其", size: "32", onHand: 90, demand: mid.slice(0, 10) },
  { sku: "SWEAT-Gray", name: "运动卫裤 灰色", abc: "C", cost: 99, group: "PANTS", color: "灰色", size: "M", onHand: 150, demand: mid.slice(1, 9), oneTimeAt: 4 },
  { sku: "CAP-Black", name: "棒球帽 黑色", abc: "B", cost: 49, group: "HAT", color: "黑色", size: "均码", onHand: 30, demand: mid.slice(0, 8) },
  { sku: "CAP-Beige", name: "棒球帽 米色", abc: "C", cost: 49, group: "HAT", color: "米色", size: "均码", onHand: 80, demand: slow },
  { sku: "BEANIE-Navy", name: "针织冷帽 藏青", abc: "C", cost: 39, group: "HAT", color: "藏青", size: "均码", onHand: 12, demand: slow, stockoutAt: 4 },
  { sku: "SCARF-Camel", name: "羊绒围巾 驼色", abc: "A", cost: 199, group: "SCARF", color: "驼色", size: "均码", onHand: 16, demand: mid.slice(0, 8) },
  { sku: "SCARF-Gray", name: "羊毛围巾 灰色", abc: "B", cost: 89, group: "SCARF", color: "灰色", size: "均码", onHand: 70, demand: slow },
  { sku: "SCARF-Red", name: "格纹围巾 红色", abc: "C", cost: 69, group: "SCARF", color: "红色", size: "均码", onHand: 40, demand: slow.slice(0, 8) },
];

/**
 * 从起始周起，按 7 天一步生成需求期间。
 * @param start 第一期起始日，格式 YYYY-MM-DD
 * @param values 各周需求
 * @returns 期间起始日和需求
 */
function weeks(start: string, values: number[]) {
  const [year, month, day] = start.split("-").map(Number);
  return values.map((demand, index) => {
    const date = new Date(Date.UTC(year, month - 1, day + index * 7));
    return { periodStart: date.toISOString().slice(0, 10), demand };
  });
}

const SWATCH: Record<string, string> = {
  白色: "#f4f1ea",
  黑色: "#2c3136",
  蓝色: "#3d6ea8",
  灰色: "#9aa0a6",
  卡其: "#c4a46a",
  藏青: "#243e66",
  米色: "#e4d2b0",
  驼色: "#b08a62",
  红色: "#9a3e3e",
};

/**
 * 画出一件示意服装，并写成两张可访问的 SVG。
 * @param sku 物料编码，用作文件名
 * @param name 展示名称
 * @param group 上衣、裤子、帽子或围巾
 * @param color 颜色名称
 * @returns 两张图片的访问地址
 */
function productPhotos(sku: string, name: string, group: "TOP" | "PANTS" | "HAT" | "SCARF", color: string) {
  const fill = SWATCH[color] ?? "#8d9399";
  const shapes: Record<typeof group, string> = {
    TOP: `<path d="M250 210 340 150h120l90 60 70 50-46 70-54-28v430H280V302l-54 28z" fill="${fill}"/>`,
    PANTS: `<path d="M300 160h200l24 250-40 430h-90l-24-250-24 250h-90l-40-430z" fill="${fill}"/>`,
    HAT: `<path d="M300 430h200l-24-70h-40l-20-90h-56l-20 90h-40z" fill="${fill}"/><ellipse cx="400" cy="450" rx="190" ry="28" fill="${fill}"/>`,
    SCARF: `<path d="M330 150h150v520l70 80-46 36-70-78V150z" fill="${fill}"/>`,
  };
  const dir = join(__dirname, "..", "uploads");
  mkdirSync(dir, { recursive: true });
  return [0, 1].map((index) => {
    const file = `${sku}-${index + 1}.svg`;
    const background = index === 0 ? "#f7f5f0" : "#efe8dc";
    const caption = index === 0 ? name : `${name} · 细节`;
    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000">
  <rect width="1600" height="1000" fill="${background}"/>
  <g transform="translate(400 0)">${shapes[group]}</g>
  <text x="800" y="930" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="28" fill="#5c675f">${caption}</text>
</svg>`;
    writeFileSync(join(dir, file), svg);
    return `/api/uploads/${file}`;
  });
}

/**
 * 清空业务表后写入演示账号、物料、需求和计划快照。
 */
async function main() {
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
  await prisma.aiToolCall.deleteMany();
  await prisma.aiPrompt.deleteMany();
  await prisma.aiFile.deleteMany();
  await prisma.aiMessage.deleteMany();
  await prisma.aiConversation.deleteMany();
  await prisma.inventoryTransaction.deleteMany();
  await prisma.stockDocumentLine.deleteMany();
  await prisma.stockDocument.deleteMany();
  await prisma.inventoryBalance.deleteMany();
  await prisma.forecastPoint.deleteMany();
  await prisma.planningSnapshot.deleteMany();
  await prisma.forecastRun.deleteMany();
  await prisma.demandPeriod.deleteMany();
  await prisma.eventIndex.deleteMany();
  await prisma.seasonalIndex.deleteMany();
  await prisma.planningPolicy.deleteMany();
  await prisma.itemGroupMember.deleteMany();
  await prisma.itemSupplier.deleteMany();
  await prisma.metadataValue.deleteMany();
  await prisma.itemImage.deleteMany();
  await prisma.item.deleteMany();
  await prisma.itemGroup.deleteMany();
  await prisma.customer.deleteMany();
  await prisma.supplier.deleteMany();
  await prisma.warehouse.deleteMany();
  await prisma.metadataField.deleteMany();
  await prisma.ssoTicket.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();

  await prisma.aiPrompt.createMany({ data: DEFAULT_AI_PROMPTS.map((item) => ({ ...item })) });
  for (const account of CHART) {
    await prisma.glAccount.create({
      data: { code: account.code, name: account.name, category: account.category },
    });
  }
  const now = new Date();
  const day = shanghaiDay(now);
  await prisma.fiscalPeriod.create({
    data: { year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)), status: "open" },
  });

  const seedUsers: Array<{
    username: string;
    password: string;
    displayName: string;
    role: "admin" | "viewer" | "super_admin";
    canQuery: boolean;
    canInbound: boolean;
    canOutbound: boolean;
    canPurchase: boolean;
    canSales: boolean;
    canFinance: boolean;
  }> = [
    {
      username: "admin",
      password: "admin123",
      displayName: "管理员",
      role: "admin",
      canQuery: true,
      canInbound: true,
      canOutbound: true,
      canPurchase: true,
      canSales: true,
      canFinance: true,
    },
    {
      username: "viewer",
      password: "viewer123",
      displayName: "查询员",
      role: "viewer",
      canQuery: true,
      canInbound: false,
      canOutbound: false,
      canPurchase: false,
      canSales: false,
      canFinance: false,
    },
    {
      username: "superadmin",
      password: "super123",
      displayName: "超级管理员",
      role: "super_admin",
      canQuery: true,
      canInbound: true,
      canOutbound: true,
      canPurchase: true,
      canSales: true,
      canFinance: true,
    },
  ];
  for (const item of seedUsers) {
    await prisma.user.create({
      data: {
        username: item.username,
        displayName: item.displayName,
        role: item.role,
        canQuery: item.canQuery,
        canInbound: item.canInbound,
        canOutbound: item.canOutbound,
        canPurchase: item.canPurchase,
        canSales: item.canSales,
        canFinance: item.canFinance,
        accounts: {
          create: {
            provider: "credentials",
            providerAccountId: item.username,
            passwordHash: await bcrypt.hash(item.password, 10),
          },
        },
      },
    });
  }
  await prisma.metadataField.createMany({
    data: [
      { target: "item", code: "color", label: "颜色", fieldType: "text", sortOrder: 10 },
      {
        target: "item",
        code: "size",
        label: "尺码",
        fieldType: "select",
        sortOrder: 20,
        options: ["S", "M", "L", "XL", "31", "32", "均码"],
      },
      { target: "item", code: "brand", label: "品牌", fieldType: "text", sortOrder: 30 },
    ],
  });
  const admin = await prisma.user.findUniqueOrThrow({ where: { username: "admin" } });
  const warehouse = await prisma.warehouse.create({ data: { code: "WH-MAIN", name: "主仓库" } });
  await prisma.warehouse.create({ data: { code: "WH-2", name: "分仓" } });
  const supplier = await prisma.supplier.create({
    data: { code: "SUP-01", name: "江南服饰", contact: "陈经理", paymentTermDays: 30 },
  });
  const customerCash = await prisma.customer.create({
    data: { code: "CUS-01", name: "现结零售店", contact: "前台", paymentTermDays: 0 },
  });
  const customerCredit = await prisma.customer.create({
    data: { code: "CUS-02", name: "城南批发", contact: "王采购", paymentTermDays: 30 },
  });
  const fields = {
    color: await prisma.metadataField.findUniqueOrThrow({ where: { target_code: { target: "item", code: "color" } } }),
    size: await prisma.metadataField.findUniqueOrThrow({ where: { target_code: { target: "item", code: "size" } } }),
    brand: await prisma.metadataField.findUniqueOrThrow({ where: { target_code: { target: "item", code: "brand" } } }),
  };
  const groups = {
    TOP: await prisma.itemGroup.create({ data: { code: "TOP", name: "上衣", type: "seasonal" } }),
    PANTS: await prisma.itemGroup.create({ data: { code: "PANTS", name: "裤子", type: "seasonal" } }),
    HAT: await prisma.itemGroup.create({ data: { code: "HAT", name: "帽子", type: "seasonal" } }),
    SCARF: await prisma.itemGroup.create({ data: { code: "SCARF", name: "围巾", type: "seasonal" } }),
  };
  const configGroup = await prisma.itemGroup.create({
    data: { code: "WEEKLY", name: "常规周预测", type: "forecast_config" },
  });
  for (const group of Object.values(groups)) {
    await prisma.seasonalIndex.createMany({
      data: Array.from({ length: 53 }, (_, index) => ({
        groupId: group.id,
        seasonKey: index + 1,
        indexValue: 1,
      })),
    });
  }

  for (const entry of catalog) {
    const serviceLevel = entry.abc === "A" ? 0.99 : entry.abc === "B" ? 0.95 : 0.9;
    const history = weeks("2026-06-01", entry.demand);
    const item = await prisma.item.create({
      data: {
        sku: entry.sku,
        name: entry.name,
        abcClass: entry.abc,
        unitCost: entry.cost,
        listPrice: Math.round(entry.cost * 1.8),
        policy: {
          create: {
            serviceLevel,
            orderCycleDays: 28,
            leadTimeDays: 7,
            forecastInterval: "week",
            forecastMethod: "eight_step",
            alpha: 0.3,
            beta: 0.4,
            movingWindow: 3,
            orderCost: 50,
            carryingCostRate: 0.2,
          },
        },
        suppliers: {
          create: { supplierId: supplier.id, leadTimeDays: 14, moq: 50, price: entry.cost, isPrimary: true },
        },
        groups: { create: [{ groupId: groups[entry.group].id }, { groupId: configGroup.id }] },
        demands: {
          create: history.map((row, index) => ({
            periodStart: new Date(`${row.periodStart}T00:00:00.000Z`),
            actualDemand: row.demand,
            salesQty: row.demand,
            stockoutFlag: entry.stockoutAt === index,
            oneTimeFlag: entry.oneTimeAt === index,
          })),
        },
      },
    });
    await prisma.stockDocument.create({
      data: {
        docNo: `IN-OPEN-${entry.sku}`,
        type: "inbound",
        source: "manual",
        warehouseId: warehouse.id,
        note: "期初入库",
        createdById: admin.id,
        lines: { create: { itemId: item.id, qty: entry.onHand } },
        transactions: {
          create: { itemId: item.id, warehouseId: warehouse.id, qtyDelta: entry.onHand, onHandAfter: entry.onHand },
        },
      },
    });
    await prisma.inventoryBalance.create({
      data: { warehouseId: warehouse.id, itemId: item.id, onHand: entry.onHand },
    });
    await prisma.metadataValue.createMany({
      data: [
        { fieldId: fields.color.id, itemId: item.id, value: entry.color },
        { fieldId: fields.size.id, itemId: item.id, value: entry.size },
        { fieldId: fields.brand.id, itemId: item.id, value: "素织" },
      ],
    });
    const photos = productPhotos(entry.sku, entry.name, entry.group, entry.color);
    await prisma.itemImage.createMany({
      data: photos.map((url, index) => ({ itemId: item.id, url, sortOrder: index })),
    });

    const usable = history.filter((_, index) => entry.stockoutAt !== index && entry.oneTimeAt !== index);
    const seasonal: Record<number, number> = {};
    for (let week = 1; week <= 53; week += 1) seasonal[week] = 1;
    const result = planItem({
      history: usable,
      horizon: 8,
      interval: "week",
      method: "eight_step",
      alpha: 0.3,
      beta: 0.4,
      movingWindow: 3,
      seasonal,
      events: {},
      serviceLevel,
      leadTimeDays: 7,
      orderCycleDays: 28,
      orderCost: 50,
      unitCost: entry.cost,
      carryingCostRate: 0.2,
    });
    await prisma.forecastRun.create({
      data: {
        itemId: item.id,
        method: "eight_step",
        points: {
          create: result.points.map((row) => ({
            periodStart: new Date(`${row.periodStart}T00:00:00.000Z`),
            isFuture: row.isFuture,
            actualD: row.actualD,
            n: row.n,
            b: row.b,
            g: row.g,
            t: row.t,
            a: row.a,
            s: row.s,
            e: row.e,
            f: row.f,
            errorPct: row.errorPct,
          })),
        },
        snapshot: {
          create: {
            itemId: item.id,
            sigma: result.sigma,
            serviceLevel: result.serviceLevel,
            asl: result.asl,
            z: result.z,
            safetyStock: result.safetyStock,
            leadTimeDemand: result.leadTimeDemand,
            reorderPoint: result.reorderPoint,
            annualDemand: result.annualDemand,
            orderCost: result.orderCost,
            carryingCost: result.carryingCost,
            eoq: result.eoq,
          },
        },
      },
    });
  }

  const tee = await prisma.item.findUniqueOrThrow({ where: { sku: "TEE-White" } });
  const shirt = await prisma.item.findUniqueOrThrow({ where: { sku: "SHIRT-Blue" } });
  await prisma.purchaseOrder.create({
    data: {
      docNo: "PO-DEMO-0001",
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      status: "partial",
      note: "演示采购：已部分收货",
      createdById: admin.id,
      lines: {
        create: [
          { itemId: tee.id, qty: 100, receivedQty: 40, price: 39, taxRate: 0.13 },
          { itemId: shirt.id, qty: 50, receivedQty: 0, price: 89, taxRate: 0.13 },
        ],
      },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: warehouse.id, itemId: tee.id } },
    data: { inTransit: 60 },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: warehouse.id, itemId: shirt.id } },
    data: { inTransit: 50 },
  });

  await prisma.salesOrder.create({
    data: {
      docNo: "SO-DEMO-0001",
      customerId: customerCredit.id,
      warehouseId: warehouse.id,
      status: "partial",
      note: "演示销售：已部分发货",
      createdById: admin.id,
      lines: {
        create: [
          { itemId: tee.id, qty: 30, shippedQty: 10, price: 70, taxRate: 0.13 },
          { itemId: shirt.id, qty: 20, shippedQty: 0, price: 160, taxRate: 0.13 },
        ],
      },
    },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: warehouse.id, itemId: tee.id } },
    data: { allocated: 20 },
  });
  await prisma.inventoryBalance.update({
    where: { warehouseId_itemId: { warehouseId: warehouse.id, itemId: shirt.id } },
    data: { allocated: 20 },
  });
  void customerCash;
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
